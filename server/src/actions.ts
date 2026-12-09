// Ghost Toolbox — Awesome Skills: ações do servidor.
//
// O catálogo (3.461 skills do repositório aicodedecode/awesome-muse-skills,
// snapshot do commit 0101241a) e as 252 skills custom instaladas são
// importados uma única vez pela ação seedCatalog a partir de
// server/src/data/seed-data.ts (gerado dos arquivos conferidos em
// ~/workspace/projetos/awesome-toolbox/).
//
// Instalar e desinstalar de verdade acontecem fora do processo do Space,
// numa tarefa de agente — e são disparados NA HORA pelo botão (ordem do
// dono, 2026-12-07): requestInstall / requestUninstall criam o job já em
// andamento e chamam ctx.agent.spawnTask no mesmo clique, sem fila de
// espera, sem revisão prévia e sem pedir aprovação para continuar. A
// tarefa baixa os arquivos do upstream original, copia para
// ~/workspace/custom-skills/ (ou remove a pasta, na desinstalação) e
// reporta cada etapa real via reportJobResult (baixando → copiando →
// conferindo → instalada 100% / bloqueada com motivo). Enquanto a tarefa
// ainda não começou, o job fica "queued" = aguardando instalação, SEM
// porcentagem — nenhuma porcentagem fixa ou estimada é exibida.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";
import { SEED } from "./data/seed-data";

// Página menor de propósito (otimização de abertura pedida pelo dono,
// 2026-12-07): menos cards por vez = grade renderiza rápido e cada página
// traduz só os trechos curtos dos cards que mostra.
const PAGE_SIZE = 24;

// Página das instaladas (H1 da revisão 2026-12-07): mesmo padrão de
// paginação do catálogo, com 48 por página — corta o payload de ~282 KB
// (todas de uma vez) para ~17 KB por página e o DOM de ~814 para 48 cards.
const PAGE_SIZE_INSTALLED = 48;

// Tamanho do trecho de descrição exibido nos cards. A descrição COMPLETA
// só é traduzida e devolvida por getSkillDetail, quando o dono abre o
// detalhe da skill — a grade trabalha só com este resumo curto.
const EXCERPT_CHARS = 220;

/** Corta um texto no limite dado, preferindo quebrar numa palavra. */
function excerptOf(text: string, max: number = EXCERPT_CHARS): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).trimEnd();
}

// ---------------------------------------------------------------------------
// Descrições em português
//
// As descrições do catálogo vêm em inglês do repositório Awesome. A tradução
// para português brasileiro é feita com ctx.inference e fica salva no banco
// (description_pt / description_excerpt_pt) — depois sai direto do banco.
//
// CORREÇÃO DE DESEMPENHO (2026-12-07, medição antes da mudança — método da
// skill web-performance): na v5, listCatalog/listInstalled ESPERAVAM essa
// tradução (uma chamada de inferência por página, com timeout de 90s)
// antes de responder, sempre que a página tinha itens sem tradução salva.
// Medido no banco: 2.974 das 3.461 skills do catálogo (86%) e 383 das 463
// instaladas não tinham tradução nenhuma salva — ou seja, quase toda
// navegação pagava segundos de inferência antes de mostrar qualquer card,
// e a página de Instaladas repetia isso em fatias de 40 por chamada. Era
// esse o gargalo real do "demora pra carregar" (o lançamento a frio medido
// nas auditorias subiu de ~2,3s na v4 para ~3,1–3,5s na v5).
//
// Agora as listas respondem NA HORA só com o que já está salvo no banco
// (trecho em português quando existe; senão o trecho em inglês, o mesmo
// fallback que já existia quando a tradução falhava) e o cliente pede a
// tradução dos itens visíveis em segundo plano pela ação
// translateDescriptions — quando ela termina, a lista atualiza e os cards
// passam a mostrar o português, que fica salvo para sempre. O detalhe da
// skill (getSkillDetail, um item só, aberto por clique) continua traduzindo
// a descrição completa na hora, como na v4.
// ---------------------------------------------------------------------------

function cleanDescription(raw: string): string {
  return raw
    .replace(/\s*[—–-]\s*\*\*JÁ INSTALADA\*\*\s*$/i, "")
    .replace(/\*\*JÁ INSTALADA\*\*/gi, "")
    .trim();
}

async function translateBatch(
  ctx: Ctx,
  texts: string[],
): Promise<string[] | null> {
  if (texts.length === 0) return [];
  try {
    const result = await ctx.inference.complete(
      [
        "Traduza cada descrição de skill abaixo do inglês para o português brasileiro,",
        "mantendo o sentido exato, o mesmo nível de detalhe e um tom direto e natural.",
        "Preserve sem traduzir: nomes de skills, nomes de arquivos e extensões",
        "(como .xlsx ou SKILL.md), nomes de ferramentas, marcas, siglas técnicas e",
        "termos consagrados em inglês no meio de tecnologia (como prompt, deploy,",
        "feedback, layout). Não resuma, não acrescente explicações e devolva",
        "exatamente uma tradução por descrição, na mesma ordem.",
        "",
        ...texts.map((t, i) => `${i + 1}. ${t}`),
      ].join("\n"),
      {
        schema: z.object({ translations: z.array(z.string()) }),
        timeout_secs: 90,
      },
    );
    if (result.translations.length !== texts.length) return null;
    const cleaned = result.translations.map((t) => t.trim());
    if (cleaned.some((t) => t.length === 0)) return null;
    return cleaned;
  } catch {
    return null;
  }
}

type CatalogRow = typeof schema.catalogSkills.$inferSelect;
type InstalledRow = typeof schema.installedSkills.$inferSelect;

/** Traduz e persiste as descrições em inglês que ainda não têm versão pt. */
async function ensureCatalogPt(ctx: Ctx, rows: CatalogRow[]): Promise<void> {
  const db = ctx.db<typeof schema>();
  const missing = rows.filter(
    (r) => !r.descriptionPt && cleanDescription(r.description).length > 0,
  );
  if (missing.length === 0) return;
  const translated = await translateBatch(
    ctx,
    missing.map((r) => cleanDescription(r.description)),
  );
  if (!translated) return;
  const statements: BatchItem<"sqlite">[] = [];
  missing.forEach((row, i) => {
    const pt = translated[i];
    if (!pt) return;
    row.descriptionPt = pt;
    statements.push(
      db
        .update(schema.catalogSkills)
        .set({ descriptionPt: pt })
        .where(eq(schema.catalogSkills.id, row.id)),
    );
  });
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

/**
 * Traduz e persiste só o TRECHO curto (card) das descrições da página —
 * muito mais leve que traduzir o texto completo. Quem já tem a tradução
 * completa (description_pt, vinda do detalhe) não precisa do trecho.
 */
async function ensureCatalogExcerpts(ctx: Ctx, rows: CatalogRow[]): Promise<void> {
  const db = ctx.db<typeof schema>();
  const missing = rows.filter(
    (r) =>
      !r.descriptionPt &&
      !r.descriptionExcerptPt &&
      cleanDescription(r.description).length > 0,
  );
  if (missing.length === 0) return;
  const translated = await translateBatch(
    ctx,
    missing.map((r) => excerptOf(cleanDescription(r.description))),
  );
  if (!translated) return;
  const statements: BatchItem<"sqlite">[] = [];
  missing.forEach((row, i) => {
    const pt = translated[i];
    if (!pt) return;
    row.descriptionExcerptPt = pt;
    statements.push(
      db
        .update(schema.catalogSkills)
        .set({ descriptionExcerptPt: pt })
        .where(eq(schema.catalogSkills.id, row.id)),
    );
  });
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

/** Idem para a lista de instaladas — trechos curtos, no máximo 40 por chamada. */
async function ensureInstalledExcerpts(ctx: Ctx, rows: InstalledRow[]): Promise<void> {
  const db = ctx.db<typeof schema>();
  const missing = rows
    .filter(
      (r) =>
        !r.descriptionPt &&
        !r.descriptionExcerptPt &&
        cleanDescription(r.description).length > 0,
    )
    .slice(0, 40);
  if (missing.length === 0) return;
  const translated = await translateBatch(
    ctx,
    missing.map((r) => excerptOf(cleanDescription(r.description))),
  );
  if (!translated) return;
  const statements: BatchItem<"sqlite">[] = [];
  missing.forEach((row, i) => {
    const pt = translated[i];
    if (!pt) return;
    row.descriptionExcerptPt = pt;
    statements.push(
      db
        .update(schema.installedSkills)
        .set({ descriptionExcerptPt: pt })
        .where(eq(schema.installedSkills.id, row.id)),
    );
  });
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

// Progresso exibido de um job: SOMENTE o valor real reportado pela tarefa
// que está instalando (baixando/copiando/conferindo). Aguardando o início
// ("queued") não tem porcentagem — devolve null e a interface mostra
// "aguardando instalação" sem número. Concluído/bloqueado/falha = 100
// (trabalho encerrado).
function effectiveProgress(job: {
  status: string;
  progress: number;
}): number | null {
  if (job.status === "queued") return null;
  if (job.status === "installing") {
    return job.progress > 0 ? Math.min(99, job.progress) : null;
  }
  return 100;
}

// ---------------------------------------------------------------------------
// Bloqueio pela verificação de segurança do sistema (risco de execução)
//
// Um job de instalação pode ficar "blocked" por motivos diferentes. Só UM
// deles ganha o botão "Autorizar e instalar": o bloqueio da verificação de
// segurança do sistema, cuja nota diz que o conteúdo baixado do upstream
// falhou na checagem de risco de execução e que aguarda a confirmação do
// dono. Bloqueios de catálogo (catalogSkills.blockedReason: duplicada,
// inútil sem o app etc.) NUNCA ganham o botão — continuam só com o motivo.
// Os demais bloqueios de job (pasta ocupada, upstream sem arquivos,
// arquivos de jailbreak) também não: não são esse motivo.
// ---------------------------------------------------------------------------

function isExecutionRiskBlock(note: string | null | undefined): boolean {
  if (!note) return false;
  const n = note
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return (
    n.includes("risco de execucao") ||
    n.includes("checagem de risco") ||
    n.includes("execution-risk") ||
    n.includes("execution risk") ||
    (n.includes("verificacao de seguranca") && n.includes("risco")) ||
    (n.includes("seguranca do sistema") && n.includes("risco"))
  );
}

type JobLikeForAuth = {
  kind: string;
  status: string;
  note: string | null;
  authorizedAt: Date | null;
};

/** Este job pode receber o botão "Autorizar e instalar" agora? */
function canAuthorizeJob(
  job: JobLikeForAuth,
  catalogBlockedReason: string | null | undefined,
): boolean {
  // Status "blocked" é o registro normal deste travamento; há registros
  // reais gravados como "failed" com a mesma nota de risco de execução
  // pedindo a confirmação do dono (ex.: incident-commander) — para o dono
  // é o mesmo bloqueio, e o botão vale para os dois. Falhas comuns (nota
  // diferente) não entram: o casamento é sempre pela nota.
  return (
    job.kind === "install" &&
    (job.status === "blocked" || job.status === "failed") &&
    !job.authorizedAt &&
    !catalogBlockedReason &&
    isExecutionRiskBlock(job.note)
  );
}

/** Motivo pelo qual um job bloqueado NÃO pode ser autorizado agora —
 * null quando PODE. Esta é A regra única de elegibilidade (correção de
 * 2026-12-08 20:02): o painel conta e lista por ela (listInstallPanel),
 * a serialização dos jobs marca canAuthorize por ela (serializeJobs), o
 * authorizeAll autoriza exatamente os jobs que passam nela e o
 * authorizeInstall valida por ela. Antes, o contador do painel usava só
 * o canAuthorizeJob (sem checar "já instalada" nem "instalação em
 * andamento") e o authorizeAll pulava esses casos — o painel dizia 4
 * autorizáveis e o authorizeAll autorizava 0. */
function authorizeSkipReason(
  job: JobLikeForAuth,
  catalogId: number | null,
  catRow: { blockedReason: string | null; installed: boolean } | null | undefined,
  activeCatIds: ReadonlySet<number>,
): string | null {
  if (job.kind !== "install") return "não é um trabalho de instalação";
  if (job.status !== "blocked" && job.status !== "failed") {
    return "não está bloqueado";
  }
  if (catRow?.blockedReason) {
    return "bloqueada pelo catálogo — a autorização não cobre este bloqueio";
  }
  if (!isExecutionRiskBlock(job.note)) {
    return "o bloqueio não foi pela verificação de segurança (risco de execução)";
  }
  if (job.authorizedAt) return "já foi autorizada";
  if (catRow?.installed) return "já está instalada";
  if (catalogId != null && activeCatIds.has(catalogId)) {
    return "já há uma instalação desta skill em andamento";
  }
  return null;
}

// Rótulo da etapa atual de um job em andamento, quando a tarefa ainda não
// reportou um passo próprio.
function defaultStep(job: { kind: string; status: string }): string | null {
  if (job.status === "queued") {
    return job.kind === "install" ? "aguardando instalação" : "aguardando remoção";
  }
  if (job.status === "installing") {
    return job.kind === "install" ? "instalando" : "removendo";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

async function ensureSeeded(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.catalogSkills);
  if ((existing[0]?.n ?? 0) > 0) return;

  const statements: BatchItem<"sqlite">[] = [];
  for (const row of SEED.catalog) {
    statements.push(
      db.insert(schema.catalogSkills).values({
        name: row.name,
        category: row.category,
        description: row.description,
        origin: row.origin,
        installed: row.installed,
        installedFolder: row.installedFolder,
        blockedReason: row.blockedReason ?? null,
        neededBy: row.neededBy ?? null,
        missingDeps: row.missingDeps ? JSON.stringify(row.missingDeps) : null,
      }),
    );
  }
  for (const row of SEED.installed) {
    statements.push(
      db.insert(schema.installedSkills).values({
        folder: row.folder,
        category: row.category,
        description: row.description,
        source: row.source,
        catalogName: row.catalogName,
        caveat: row.caveat,
        mode: row.defaultMode,
      }),
    );
  }
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

// ---------------------------------------------------------------------------
// Detecção de skills já instaladas (pedido do dono, 2026-12-08)
//
// Quem clona o app começa do zero: o seed limpo marca as 3.461 skills
// como não instaladas. Na PRIMEIRA abertura num perfil, o app detecta o
// que já existe em ~/workspace/custom-skills/ daquele perfil e marca no
// catálogo — sem instalar, desinstalar ou baixar nada.
//
// Como as ações do Space não leem o sistema de arquivos do workspace
// (mesmo motivo das instalações), a listagem das pastas é feita por uma
// tarefa de agente disparada por detectInstalled, que reporta os nomes
// via reportDetectedInstalled (expectsAction). A aplicação do resultado
// (casar pasta × catálogo e marcar) é toda aqui, no servidor:
//
// - O casamento é pelo nome normalizado (minúsculas, "_" = "-"): o
//   catálogo usa hífens (apple-design, skill-router) e várias pastas
//   usam sublinhado (apple_design, skill_router).
// - Skill do catálogo encontrada: installed = true + installedFolder, e
//   ganha linha em installed_skills (source "awesome") se ainda não tem.
// - Pasta sem entrada no catálogo: ganha linha em installed_skills como
//   "outras" — é assim que as camadas always-on locais
//   (conversation_size_guard, max_capacity, character_sheet_lock, que
//   não estão no Awesome) aparecem em Instaladas.
// - Modo padrão das linhas CRIADAS pela detecção: Manual, exceto as
//   camadas always-on, que já nascem Automáticas. Linhas que já existem
//   em installed_skills NÃO têm o modo mexido — o modo é escolha do dono.
// - Skills de sistema (/opt/muse/skills/) NUNCA entram: a tarefa só
//   lista ~/workspace/custom-skills/ e elas seguem só como referência.
// - A detecção é aditiva: pasta que sumiu do disco não desmarca nada
//   (desmarcar é trabalho da desinstalação, com confirmação do dono).
// ---------------------------------------------------------------------------

/** Chave de casamento pasta × catálogo: minúsculas e "_" tratado como "-". */
function normalizeSkillKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/_/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Camadas always-on: quando a detecção as encontra no perfil, a linha de
// Instaladas já nasce Automática (as demais nascem Manuais). Lista das
// camadas documentadas (skill_router, conversation_size_guard,
// max_capacity, character_sheet_lock e as 8 de prospecção 01–08),
// unida às pastas que o próprio seed marca com defaultMode "auto"
// (inclui apple_design, Automática por decisão do dono em 2026-12-07).
const ALWAYS_AUTO_KEYS: ReadonlySet<string> = (() => {
  const keys = new Set<string>([
    "skill-router",
    "conversation-size-guard",
    "max-capacity",
    "character-sheet-lock",
    "01-prospeccao-fria",
    "02-pesquisa-de-lead",
    "03-negociacao-whatsapp",
    "04-quebra-de-objecoes",
    "05-follow-up-e-reconquista",
    "06-lista-negra-e-governanca",
    "07-psicologia-por-perfil",
    "08-arquitetura-operacao-24-7",
  ]);
  for (const row of SEED.installed) {
    if (row.defaultMode === "auto") keys.add(normalizeSkillKey(row.folder));
  }
  return keys;
})();

type DetectionRow = typeof schema.detectionState.$inferSelect;

/** Lê (criando se preciso) a linha única do estado da detecção. */
async function ensureDetectionRow(ctx: Ctx): Promise<DetectionRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.detectionState)
    .where(eq(schema.detectionState.id, 1))
    .limit(1);
  const existing = rows[0];
  if (existing) return existing;
  const fresh: DetectionRow = {
    id: 1,
    status: "never",
    detectedCount: null,
    foldersScanned: null,
    outsideCatalogCount: null,
    lastRunAt: null,
    note: null,
  };
  await db
    .insert(schema.detectionState)
    .values(fresh)
    .onConflictDoNothing();
  return fresh;
}

/**
 * Aplica o resultado de uma varredura: casa cada pasta reportada com o
 * catálogo (nome normalizado) e marca o que já existe no perfil. Só
 * marca — não instala, não desinstala, não baixa nada. Devolve os
 * contadores do resumo mostrado no app.
 */
async function applyDetection(
  ctx: Ctx,
  foldersRaw: string[],
): Promise<{
  detectedCount: number;
  foldersScanned: number;
  outsideCatalogCount: number;
}> {
  const db = ctx.db<typeof schema>();

  // Deduplica pela chave normalizada, guardando o nome real da pasta.
  const seen = new Set<string>();
  const folders: { folder: string; key: string }[] = [];
  for (const raw of foldersRaw) {
    const folder = raw.trim();
    if (!folder) continue;
    const key = normalizeSkillKey(folder);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    folders.push({ folder, key });
  }

  const catalog = await db.select().from(schema.catalogSkills);
  const byKey = new Map<string, CatalogRow[]>();
  for (const row of catalog) {
    const key = normalizeSkillKey(row.name);
    const arr = byKey.get(key);
    if (arr) arr.push(row);
    else byKey.set(key, [row]);
  }
  const installedRows = await db
    .select({ folder: schema.installedSkills.folder })
    .from(schema.installedSkills);
  const existingFolders = new Set(installedRows.map((r) => r.folder));
  const existingKeys = new Set(
    installedRows.map((r) => normalizeSkillKey(r.folder)),
  );

  const statements: BatchItem<"sqlite">[] = [];
  let detectedCount = 0;
  let outsideCatalogCount = 0;
  for (const { folder, key } of folders) {
    const matches = byKey.get(key) ?? [];
    const mode: "auto" | "manual" = ALWAYS_AUTO_KEYS.has(key)
      ? "auto"
      : "manual";
    if (matches.length > 0) {
      detectedCount += 1;
      const first = matches[0];
      if (!first) continue;
      // Todas as entradas do catálogo com este nome ganham o selo
      // (o catálogo tem nomes repetidos — mesmo comportamento do
      // reportJobResult ao instalar).
      for (const row of matches) {
        if (!row.installed || row.installedFolder !== folder) {
          statements.push(
            db
              .update(schema.catalogSkills)
              .set({ installed: true, installedFolder: folder })
              .where(eq(schema.catalogSkills.id, row.id)),
          );
        }
      }
      if (!existingFolders.has(folder) && !existingKeys.has(key)) {
        statements.push(
          db.insert(schema.installedSkills).values({
            folder,
            category: first.category,
            description: first.description,
            source: "awesome",
            catalogName: first.name,
            caveat: null,
            mode,
          }),
        );
        existingFolders.add(folder);
        existingKeys.add(key);
      }
    } else {
      outsideCatalogCount += 1;
      if (!existingFolders.has(folder) && !existingKeys.has(key)) {
        statements.push(
          db.insert(schema.installedSkills).values({
            folder,
            category: "outras",
            description: "",
            source: "outras",
            catalogName: null,
            caveat: null,
            mode,
          }),
        );
        existingFolders.add(folder);
        existingKeys.add(key);
      }
    }
  }
  // Um perfil pode ter milhares de pastas: grava em blocos.
  for (let i = 0; i < statements.length; i += 400) {
    const chunk = statements.slice(i, i + 400);
    const [firstStmt, ...restStmts] = chunk;
    if (firstStmt) await db.batch([firstStmt, ...restStmts]);
  }
  return {
    detectedCount,
    foldersScanned: folders.length,
    outsideCatalogCount,
  };
}

// ---------------------------------------------------------------------------
// Formas de resposta compartilhadas
// ---------------------------------------------------------------------------

const catalogItem = z.object({
  id: z.number(),
  name: z.string(),
  category: z.string(),
  description: z.string(),
  descriptionEn: z.string().nullable(),
  translated: z.boolean(),
  origin: z.enum(["original", "importada"]),
  installed: z.boolean(),
  hidden: z.boolean(),
  installedFolder: z.string().nullable(),
  blockedReason: z.string().nullable(),
  neededBy: z.string().nullable(),
  missingDeps: z.array(z.string()),
  jobStatus: z
    .enum(["queued", "installing", "done", "blocked", "failed"])
    .nullable(),
  jobNote: z.string().nullable(),
  jobStep: z.string().nullable(),
  jobProgress: z.number().nullable(),
  jobId: z.number().nullable(),
  jobAuthorizedAt: z.string().nullable(),
  jobQueuePosition: z.number().nullable(),
  canAuthorize: z.boolean(),
});

type CatalogItem = z.infer<typeof catalogItem>;

function toCatalogItem(
  row: typeof schema.catalogSkills.$inferSelect,
  job?: {
    id: number;
    kind: string;
    status: CatalogItem["jobStatus"];
    note: string | null;
    step: string | null;
    progress: number | null;
    authorizedAt: Date | null;
    queuePosition?: number | null;
  },
  opts?: { excerpt?: boolean },
): CatalogItem {
  let missingDeps: string[] = [];
  if (row.missingDeps) {
    try {
      const parsed: unknown = JSON.parse(row.missingDeps);
      if (Array.isArray(parsed)) {
        missingDeps = parsed.filter(
          (x): x is string => typeof x === "string",
        );
      }
    } catch {
      missingDeps = [];
    }
  }
  const enFull = cleanDescription(row.description);
  const ptFull = row.descriptionPt?.trim() ? row.descriptionPt : null;
  // Na grade (excerpt), a descrição é só o trecho do card: usa a tradução
  // completa cortada quando ela já existe, senão a tradução do trecho,
  // senão o trecho em inglês. A completa só sai no detalhe.
  let description: string;
  let descriptionEn: string | null;
  let translated: boolean;
  if (opts?.excerpt) {
    if (ptFull) {
      description = excerptOf(ptFull);
      descriptionEn = excerptOf(enFull);
      translated = true;
    } else if (row.descriptionExcerptPt?.trim()) {
      description = row.descriptionExcerptPt;
      descriptionEn = excerptOf(enFull);
      translated = true;
    } else {
      description = excerptOf(enFull);
      descriptionEn = null;
      translated = false;
    }
  } else {
    description = ptFull ?? enFull;
    descriptionEn = ptFull ? enFull : null;
    translated = ptFull != null;
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description,
    descriptionEn,
    translated,
    origin: row.origin,
    installed: row.installed,
    hidden: row.hidden,
    installedFolder: row.installedFolder,
    blockedReason: row.blockedReason,
    neededBy: row.neededBy,
    missingDeps,
    jobStatus: job?.status ?? null,
    jobNote: job?.note ?? null,
    jobStep: job?.step ?? null,
    jobProgress: job?.progress ?? null,
    jobId: job?.id ?? null,
    jobAuthorizedAt: job?.authorizedAt ? job.authorizedAt.toISOString() : null,
    jobQueuePosition: job?.queuePosition ?? null,
    canAuthorize: job
      ? canAuthorizeJob(
          {
            kind: job.kind,
            status: job.status ?? "",
            note: job.note,
            authorizedAt: job.authorizedAt,
          },
          row.blockedReason,
        )
      : false,
  };
}

const installedItem = z.object({
  id: z.number(),
  folder: z.string(),
  category: z.string(),
  description: z.string(),
  descriptionEn: z.string().nullable(),
  translated: z.boolean(),
  source: z.enum(["awesome", "outras"]),
  catalogName: z.string().nullable(),
  caveat: z.string().nullable(),
  mode: z.enum(["auto", "manual"]),
  uninstallStatus: z.enum(["none", "queued", "removing", "failed"]),
  uninstallNote: z.string().nullable(),
});

const categoryItemStatus = z.enum([
  "pending",
  "active",
  "done",
  "blocked_catalog",
  "blocked_security",
  "failed",
  "skipped_installed",
  "skipped_hidden",
  "cancelled",
]);

const categoryRunView = z.object({
  id: z.number(),
  category: z.string(),
  status: z.enum(["running", "done", "cancelled"]),
  total: z.number(),
  counts: z.object({
    pending: z.number(),
    active: z.number(),
    done: z.number(),
    blockedCatalog: z.number(),
    blockedSecurity: z.number(),
    failed: z.number(),
    skippedInstalled: z.number(),
    skippedHidden: z.number(),
    cancelled: z.number(),
  }),
  // Estado por skill: só os itens que já saíram da fila de espera
  // (ativos e terminais) — os pendentes aparecem no contador.
  items: z.array(
    z.object({
      id: z.number(),
      catalogId: z.number(),
      skillName: z.string(),
      status: categoryItemStatus,
      jobId: z.number().nullable(),
      note: z.string().nullable(),
      canAuthorize: z.boolean(),
      jobAuthorizedAt: z.string().nullable(),
    }),
  ),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});

type CategoryRunView = z.infer<typeof categoryRunView>;

/** Monta a visão completa de uma run de categoria (contadores + itens). */
async function buildCategoryRunView(
  ctx: Ctx,
  run: typeof schema.categoryInstallRuns.$inferSelect,
): Promise<CategoryRunView> {
  const db = ctx.db<typeof schema>();
  const items = await db
    .select()
    .from(schema.categoryInstallItems)
    .where(eq(schema.categoryInstallItems.runId, run.id))
    .orderBy(asc(schema.categoryInstallItems.id));
  const counts = {
    pending: 0,
    active: 0,
    done: 0,
    blockedCatalog: 0,
    blockedSecurity: 0,
    failed: 0,
    skippedInstalled: 0,
    skippedHidden: 0,
    cancelled: 0,
  };
  for (const it of items) {
    if (it.status === "pending") counts.pending += 1;
    else if (it.status === "active") counts.active += 1;
    else if (it.status === "done") counts.done += 1;
    else if (it.status === "blocked_catalog") counts.blockedCatalog += 1;
    else if (it.status === "blocked_security") counts.blockedSecurity += 1;
    else if (it.status === "failed") counts.failed += 1;
    else if (it.status === "skipped_installed") counts.skippedInstalled += 1;
    else if (it.status === "skipped_hidden") counts.skippedHidden += 1;
    else if (it.status === "cancelled") counts.cancelled += 1;
  }
  // Para os itens travados na verificação de segurança, o botão
  // "Autorizar e instalar" é o do job deles — reaproveita a mesma regra.
  const jobIds = items
    .map((i) => i.jobId)
    .filter((x): x is number => x != null);
  const jobById = new Map<number, typeof schema.jobs.$inferSelect>();
  if (jobIds.length) {
    const jobRows = await db
      .select()
      .from(schema.jobs)
      .where(inArray(schema.jobs.id, jobIds));
    for (const j of jobRows) jobById.set(j.id, j);
  }
  return {
    id: run.id,
    category: run.category,
    status: run.status,
    total: items.length,
    counts,
    // Um item por skill na exibição: o catálogo tem nomes repetidos
    // (ex.: mcp-builder em 3 entradas) e a lista mostra só a ocorrência
    // mais recente de cada nome — os CONTADORES acima continuam contando
    // todos os itens da run, sem mudar nenhum total.
    items: (() => {
      const mapped = items
        .filter((i) => i.status !== "pending")
        .slice(0, 600)
        .map((i) => {
        const job = i.jobId != null ? jobById.get(i.jobId) : undefined;
        return {
          id: i.id,
          catalogId: i.catalogId,
          skillName: i.skillName,
          status: i.status,
          jobId: i.jobId,
          note: i.note,
          canAuthorize: job
            ? canAuthorizeJob(
                {
                  kind: job.kind,
                  status: job.status,
                  note: job.note,
                  authorizedAt: job.authorizedAt,
                },
                null,
              )
            : false,
          jobAuthorizedAt: job?.authorizedAt
            ? job.authorizedAt.toISOString()
            : null,
        };
      });
      const byName = new Map<string, (typeof mapped)[number]>();
      for (const m of mapped) byName.set(m.skillName, m);
      return [...byName.values()];
    })(),
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// Instalação por categoria — motorista da fila
//
// A fila anda em lotes de CATEGORY_BATCH_SIZE skills: cada lote vira jobs
// normais e UMA tarefa de agente (a mesma do instalar por card, com os
// mesmos reportes de etapa via reportJobResult). Quando o último job de um
// lote fecha, o reportJobResult chama advanceCategoryRun de novo e o
// próximo lote é disparado — um por vez, em sequência, até a fila acabar,
// a run ser cancelada ou sobrarem só itens terminais.
// ---------------------------------------------------------------------------

const CATEGORY_BATCH_SIZE = 10;

async function advanceCategoryRun(ctx: Ctx, runId: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  for (let guard = 0; guard < 80; guard += 1) {
    const runRows = await db
      .select()
      .from(schema.categoryInstallRuns)
      .where(eq(schema.categoryInstallRuns.id, runId))
      .limit(1);
    const run = runRows[0];
    if (!run || run.status !== "running") return;

    const activeRows = await db
      .select({ n: sql<number>`count(*)` })
      .from(schema.categoryInstallItems)
      .where(
        and(
          eq(schema.categoryInstallItems.runId, runId),
          eq(schema.categoryInstallItems.status, "active"),
        ),
      );
    if ((activeRows[0]?.n ?? 0) > 0) return; // lote em andamento

    const pending = await db
      .select()
      .from(schema.categoryInstallItems)
      .where(
        and(
          eq(schema.categoryInstallItems.runId, runId),
          eq(schema.categoryInstallItems.status, "pending"),
        ),
      )
      .orderBy(asc(schema.categoryInstallItems.id))
      .limit(CATEGORY_BATCH_SIZE);
    const now = new Date();
    if (pending.length === 0) {
      await db
        .update(schema.categoryInstallRuns)
        .set({ status: "done", finishedAt: now, updatedAt: now })
        .where(eq(schema.categoryInstallRuns.id, runId));
      return;
    }

    const started: { jobId: number; name: string }[] = [];
    for (const item of pending) {
      const inserted = await db
        .insert(schema.jobs)
        .values({
          kind: "install",
          skillName: item.skillName,
          catalogId: item.catalogId,
          status: "queued",
          step: "aguardando instalação",
          progress: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.jobs.id });
      const jobId = inserted[0]?.id;
      if (!jobId) continue;
      await db
        .update(schema.categoryInstallItems)
        .set({ status: "active", jobId, updatedAt: now })
        .where(eq(schema.categoryInstallItems.id, item.id));
      started.push({ jobId, name: item.skillName });
    }
    if (started.length === 0) return;

    const list = started
      .map((s) => `- job ${s.jobId}: skill "${s.name}" (categoria ${run.category})`)
      .join("\n");
    let taskStarted = false;
    try {
      const res = await ctx.agent.spawnTask(
        [
          `Instale AGORA, de verdade, as skills do catálogo Awesome abaixo em ~/workspace/custom-skills/. O dono clicou em "Instalar todas desta categoria" (categoria ${run.category}) no app Ghost Toolbox e este é um lote da fila dessa categoria. NÃO faça revisão pré-instalação, NÃO peça aprovação dele em nenhuma etapa e NÃO pare para confirmar nada — execute o lote inteiro, uma skill por vez, até o fim.`,
          "",
          "Jobs (um por skill):",
          list,
          "",
          "Para CADA job, nesta ordem, reportando o progresso real pela ação reportJobResult do app (action do Space ghost-toolbox-awesome-skills):",
          "1. Ao começar a baixar: reportJobResult { jobId, status: \"installing\", step: \"baixando\", progress: 20 }.",
          "2. Baixe os arquivos da skill do repositório upstream original github.com/aicodedecode/awesome-muse-skills (ou do upstream próprio da skill, quando o Awesome apontar para ele). NUNCA copie do clone local do repositório.",
          "3. Ao copiar os arquivos para ~/workspace/custom-skills/<pasta-da-skill>/: reportJobResult { jobId, status: \"installing\", step: \"copiando\", progress: 55 }.",
          "4. Ao conferir o resultado (pasta criada, SKILL.md presente e legível): reportJobResult { jobId, status: \"installing\", step: \"conferindo\", progress: 85 }.",
          "5. Ao concluir: reportJobResult { jobId, status: \"installed\", folder: \"<pasta-da-skill>\", progress: 100 }.",
          "",
          "Casos especiais, por job:",
          "- Se a verificação de segurança do sistema bloquear o download ou a cópia por risco de execução: NÃO force e NÃO copie nada desse job. Reporte reportJobResult { jobId, status: \"blocked\", note: \"Bloqueado pela verificação de segurança do sistema: o conteúdo baixado do upstream falhou na checagem de risco de execução. Nenhum arquivo foi copiado. Aguardando confirmação do dono para prosseguir.\", progress: 100 } e siga para o próximo job — o dono autoriza essas pelo botão \"Autorizar e instalar\" no app.",
          "- Se o upstream retornar 404 ou não tiver os arquivos da skill: reportJobResult { jobId, status: \"failed\", note: \"Upstream retornou 404 — arquivos da skill não encontrados no repositório original.\", progress: 100 } e siga para o próximo.",
          "- Bloqueie com reportJobResult { jobId, status: \"blocked\", note: \"<motivo claro>\", progress: 100 } SOMENTE se a skill for um dos 4 arquivos de jailbreak (muse-spark-1-3-v2, muse-ai-AGENTS, Muse-wonder, muse-ember) ou a pasta de destino já existir com outra skill — e siga para o próximo job.",
          "- Se algo inesperado falhar num job: reportJobResult { jobId, status: \"failed\", note: \"<o que falhou>\", progress: 100 } e siga para o próximo.",
          "Nunca execute scripts que vierem dentro da skill instalada; instalar é só baixar e copiar os arquivos.",
          "Ao reportar o resultado final de CADA job, a fila da categoria avança sozinha para o próximo lote — você só cuida deste lote.",
        ].join("\n"),
        {
          expectsAction: "reportJobResult",
          dedupeKey: `category-install:${runId}:${started.map((s) => s.jobId).join(",")}`,
        },
      );
      taskStarted = res.ok;
      if (res.ok) {
        for (const s of started) {
          await db
            .update(schema.jobs)
            .set({ taskId: res.taskId, updatedAt: new Date() })
            .where(eq(schema.jobs.id, s.jobId));
        }
      }
    } catch {
      taskStarted = false;
    }
    if (taskStarted) return; // lote em andamento; os reportes avançam a fila

    // Não deu para disparar a tarefa deste lote: os jobs e itens do lote
    // fecham como falha (com o motivo) e a fila segue para o próximo lote.
    const failNote =
      "Não foi possível iniciar a instalação automática deste lote agora. Instale esta skill pelo botão do card para tentar de novo.";
    const failNow = new Date();
    for (const s of started) {
      await db
        .update(schema.jobs)
        .set({
          status: "failed",
          progress: 100,
          step: null,
          note: failNote,
          updatedAt: failNow,
        })
        .where(eq(schema.jobs.id, s.jobId));
      await db
        .update(schema.categoryInstallItems)
        .set({ status: "failed", note: failNote, updatedAt: failNow })
        .where(
          and(
            eq(schema.categoryInstallItems.runId, runId),
            eq(schema.categoryInstallItems.jobId, s.jobId),
          ),
        );
    }
  }
}

const jobItem = z.object({
  id: z.number(),
  kind: z.enum(["install", "uninstall"]),
  skillName: z.string(),
  folder: z.string().nullable(),
  catalogId: z.number().nullable(),
  status: z.enum(["queued", "installing", "done", "blocked", "failed"]),
  progress: z.number().nullable(),
  step: z.string().nullable(),
  note: z.string().nullable(),
  authorizedAt: z.string().nullable(),
  canAuthorize: z.boolean(),
  // Posição na fila quando o job está "queued" (1 = próximo a começar),
  // calculada pelo listInstallPanel/listCatalog na ordem de criação.
  // Job em qualquer outro estado: null — "aguardando" nunca ganha
  // porcentagem inventada, mas ganha o lugar na fila para não parecer
  // travado (pedido do dono, 2026-12-08 19:59).
  queuePosition: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type JobRow = typeof schema.jobs.$inferSelect;

/** Serializa jobs do banco no formato das respostas, resolvendo se cada um
 * pode receber o botão "Autorizar e instalar" — para isso é preciso o
 * bloqueio de catálogo da skill do job (bloqueio de catálogo nunca ganha
 * o botão). Usado por listJobs e listInstallPanel. */
async function serializeJobs(
  ctx: Ctx,
  rows: JobRow[],
): Promise<z.infer<typeof jobItem>[]> {
  const db = ctx.db<typeof schema>();
  const catIds = [
    ...new Set(
      rows.map((r) => r.catalogId).filter((x): x is number => x != null),
    ),
  ];
  const catalogInfo = new Map<
    number,
    { blockedReason: string | null; installed: boolean }
  >();
  if (catIds.length) {
    const catRows = await db
      .select({
        id: schema.catalogSkills.id,
        blockedReason: schema.catalogSkills.blockedReason,
        installed: schema.catalogSkills.installed,
      })
      .from(schema.catalogSkills)
      .where(inArray(schema.catalogSkills.id, catIds));
    for (const c of catRows) {
      catalogInfo.set(c.id, {
        blockedReason: c.blockedReason,
        installed: c.installed,
      });
    }
  }
  // Skills com instalação em andamento não podem ser autorizadas de novo
  // — faz parte da regra única (authorizeSkipReason).
  const activeRows = await db
    .select({ catalogId: schema.jobs.catalogId })
    .from(schema.jobs)
    .where(
      and(
        eq(schema.jobs.kind, "install"),
        inArray(schema.jobs.status, ["queued", "installing"]),
      ),
    );
  const activeCatIds = new Set(
    activeRows.map((r) => r.catalogId).filter((x): x is number => x != null),
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    skillName: r.skillName,
    folder: r.folder,
    catalogId: r.catalogId,
    status: r.status,
    progress: effectiveProgress(r),
    step: r.step ?? defaultStep(r),
    note: r.note,
    authorizedAt: r.authorizedAt ? r.authorizedAt.toISOString() : null,
    canAuthorize:
      authorizeSkipReason(
        r,
        r.catalogId,
        r.catalogId != null ? (catalogInfo.get(r.catalogId) ?? null) : null,
        activeCatIds,
      ) === null,
    queuePosition: null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/** Um item por skill nas listas de trabalhos: quando há mais de um job
 * para a mesma skill (ex.: autorização individual + "Autorizar todas"
 * criaram duas tentativas, ou o catálogo tem variantes com o mesmo nome
 * em entradas diferentes), a lista mostra só o MAIS RECENTE — as linhas
 * chegam ordenadas do job mais novo para o mais antigo e a primeira
 * ocorrência de cada nome vence. Dedupe por kind + nome da skill. Os
 * contadores do overview NÃO passam por aqui — eles contam o banco
 * como ele é. */
function dedupeJobsBySkill<T extends JobRow>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const key = `${r.kind}:${r.skillName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------

export const Actions = {
  seedCatalog: defineAction({
    description:
      "Importa o catálogo Awesome (3.461 skills) e o snapshot das 252 skills instaladas para o banco do app, uma única vez.",
    request: z.object({}),
    response: z.object({
      catalogCount: z.number(),
      installedCount: z.number(),
      alreadySeeded: z.boolean(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const before = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.catalogSkills);
      const already = (before[0]?.n ?? 0) > 0;
      await ensureSeeded(ctx);
      const cat = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.catalogSkills);
      const inst = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.installedSkills);
      return {
        catalogCount: cat[0]?.n ?? 0,
        installedCount: inst[0]?.n ?? 0,
        alreadySeeded: already,
      };
    },
  }),

  getDetectionStatus: defineAction({
    description:
      "Estado da detecção de skills já instaladas neste perfil: se já rodou, se está rodando agora e o resumo da última varredura (quantas skills do catálogo foram detectadas em ~/workspace/custom-skills/). É o que a tela usa para disparar a detecção automática na primeira abertura e para mostrar o resumo.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["never", "running", "done", "failed"]),
      hasRun: z.boolean(),
      detectedCount: z.number().nullable(),
      foldersScanned: z.number().nullable(),
      outsideCatalogCount: z.number().nullable(),
      lastRunAt: z.string().nullable(),
      note: z.string().nullable(),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const row = await ensureDetectionRow(ctx);
      return {
        status: row.status,
        hasRun: row.status !== "never",
        detectedCount: row.detectedCount,
        foldersScanned: row.foldersScanned,
        outsideCatalogCount: row.outsideCatalogCount,
        lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
        note: row.note,
      };
    },
  }),

  detectInstalled: defineAction({
    description:
      "Dispara a detecção de skills já instaladas neste perfil: uma tarefa de agente lista as pastas com SKILL.md em ~/workspace/custom-skills/ (só leitura — nada é instalado, desinstalado ou baixado) e reporta os nomes via reportDetectedInstalled, que marca no catálogo o que já existe. Roda na primeira abertura e de novo quando o dono toca em “Detectar instaladas”. Se uma detecção já estiver em andamento, não dispara outra.",
    request: z.object({}),
    response: z.object({
      started: z.boolean(),
      alreadyRunning: z.boolean(),
      status: z.enum(["never", "running", "done", "failed"]),
    }),
    async handler(
      ctx,
    ): Promise<{
      started: boolean;
      alreadyRunning: boolean;
      status: "never" | "running" | "done" | "failed";
    }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const state = await ensureDetectionRow(ctx);
      const now = new Date();
      // Uma detecção por vez: se a anterior começou há menos de 15 min
      // e ainda não reportou, ela continua valendo.
      if (
        state.status === "running" &&
        state.lastRunAt &&
        now.getTime() - state.lastRunAt.getTime() < 15 * 60_000
      ) {
        return { started: false, alreadyRunning: true, status: "running" };
      }
      await db
        .update(schema.detectionState)
        .set({ status: "running", lastRunAt: now, note: null })
        .where(eq(schema.detectionState.id, 1));

      let taskStarted = false;
      try {
        const res = await ctx.agent.spawnTask(
          [
            "Detecte as skills que JÁ estão instaladas NESTE perfil do Muse — é uma varredura SOMENTE DE LEITURA para o app Ghost Toolbox. NÃO instale, NÃO desinstale, NÃO baixe, NÃO copie, NÃO mova e NÃO apague absolutamente nada.",
            "",
            "O que fazer, exatamente:",
            "1. Liste os nomes das pastas que existem em ~/workspace/custom-skills/ e que contêm um arquivo SKILL.md dentro — essas são as skills custom já instaladas neste perfil.",
            "2. NÃO liste nada de /opt/muse/skills/ (skills de sistema do Muse): elas são só referência e NÃO entram nesta detecção.",
            "3. Com a lista completa, reporte TODOS os nomes de pasta de uma vez pela ação reportDetectedInstalled do Space ghost-toolbox-awesome-skills, no formato { folders: [\"nome-da-pasta-1\", \"nome-da-pasta-2\", ...] } — os nomes exatamente como aparecem no disco, sem alterar maiúsculas, hífens ou sublinhados.",
            "4. Se a pasta ~/workspace/custom-skills/ não existir ou nenhuma pasta tiver SKILL.md, reporte { folders: [] }.",
            "",
            "O app compara os nomes com o catálogo e marca sozinho o que já está instalado — você não precisa conferir nome por nome nem abrir os arquivos das skills.",
          ].join("\n"),
          {
            expectsAction: "reportDetectedInstalled",
            dedupeKey: `detect-installed:${now.getTime()}`,
          },
        );
        taskStarted = res.ok;
      } catch {
        taskStarted = false;
      }
      if (!taskStarted) {
        await db
          .update(schema.detectionState)
          .set({
            status: "failed",
            note: "Não foi possível iniciar a detecção automática agora. Toque em “Detectar instaladas” para tentar de novo.",
          })
          .where(eq(schema.detectionState.id, 1));
        ctx.invalidateQueries();
        return { started: false, alreadyRunning: false, status: "failed" };
      }
      ctx.invalidateQueries();
      return { started: true, alreadyRunning: false, status: "running" };
    },
  }),

  reportDetectedInstalled: defineAction({
    description:
      "A tarefa de detecção reporta os nomes das pastas com SKILL.md encontradas em ~/workspace/custom-skills/ deste perfil. O app casa cada pasta com o catálogo pelo nome normalizado (hífen e sublinhado valem o mesmo), marca as skills do catálogo como instaladas (installed + installedFolder) e popula a lista de Instaladas — Manual por padrão, Automática para as camadas always-on. Pastas fora do catálogo entram como “outras”. Só marca: nada é instalado, desinstalado ou baixado.",
    request: z.object({
      folders: z.array(z.string().min(1).max(160)).max(8000),
    }),
    response: z.object({
      ok: z.literal(true),
      detectedCount: z.number(),
      foldersScanned: z.number(),
      outsideCatalogCount: z.number(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      detectedCount: number;
      foldersScanned: number;
      outsideCatalogCount: number;
    }> {
      await ensureSeeded(ctx);
      await ensureDetectionRow(ctx);
      const db = ctx.db<typeof schema>();
      const result = await applyDetection(ctx, args.folders);
      await db
        .update(schema.detectionState)
        .set({
          status: "done",
          detectedCount: result.detectedCount,
          foldersScanned: result.foldersScanned,
          outsideCatalogCount: result.outsideCatalogCount,
          lastRunAt: new Date(),
          note: null,
        })
        .where(eq(schema.detectionState.id, 1));
      ctx.invalidateQueries();
      return { ok: true, ...result };
    },
  }),

  getOverview: defineAction({
    description:
      "Totais do app: skills no catálogo, instaladas, automáticas/manuais e trabalhos de instalação/desinstalação em andamento.",
    request: z.object({}),
    response: z.object({
      catalogTotal: z.number(),
      catalogInstalled: z.number(),
      hiddenCount: z.number(),
      categories: z.number(),
      installedTotal: z.number(),
      autoCount: z.number(),
      manualCount: z.number(),
      systemTotal: z.number(),
      activeJobs: z.number(),
      sourceRepo: z.string(),
      sourceCommit: z.string(),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const cat = await db
        .select({
          total: sql<number>`sum(case when hidden = 0 then 1 else 0 end)`,
          installed: sql<number>`sum(case when installed = 1 then 1 else 0 end)`,
          hidden: sql<number>`sum(case when hidden = 1 then 1 else 0 end)`,
          cats: sql<number>`count(distinct category)`,
        })
        .from(schema.catalogSkills);
      const inst = await db
        .select({
          total: sql<number>`count(*)`,
          auto: sql<number>`sum(case when mode = 'auto' then 1 else 0 end)`,
        })
        .from(schema.installedSkills);
      const active = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.jobs)
        .where(inArray(schema.jobs.status, ["queued", "installing"]));
      const total = inst[0]?.total ?? 0;
      const auto = inst[0]?.auto ?? 0;
      return {
        catalogTotal: cat[0]?.total ?? 0,
        catalogInstalled: cat[0]?.installed ?? 0,
        hiddenCount: cat[0]?.hidden ?? 0,
        categories: cat[0]?.cats ?? 0,
        installedTotal: total,
        autoCount: auto,
        manualCount: total - auto,
        systemTotal: SEED.systemFolders.length,
        activeJobs: active[0]?.n ?? 0,
        sourceRepo: SEED.sourceRepo,
        sourceCommit: SEED.sourceCommit,
      };
    },
  }),

  listCategories: defineAction({
    description:
      "Lista as categorias do catálogo com contagem de skills e de instaladas em cada uma, para a sidebar estilo Finder.",
    request: z.object({}),
    response: z.object({
      categories: z.array(
        z.object({
          category: z.string(),
          total: z.number(),
          installed: z.number(),
          // Quantas o botão "Instalar todas desta categoria" tentaria
          // instalar: não instaladas e sem bloqueio de catálogo (as
          // ocultas já estão fora desta consulta).
          installable: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({
          category: schema.catalogSkills.category,
          total: sql<number>`count(*)`,
          installed: sql<number>`sum(case when installed = 1 then 1 else 0 end)`,
          installable: sql<number>`sum(case when installed = 0 and blocked_reason is null then 1 else 0 end)`,
        })
        .from(schema.catalogSkills)
        .where(eq(schema.catalogSkills.hidden, false))
        .groupBy(schema.catalogSkills.category)
        .orderBy(asc(schema.catalogSkills.category));
      return { categories: rows };
    },
  }),

  listCatalog: defineAction({
    description:
      "Página do catálogo Awesome com busca no servidor, filtro por categoria/estado e ordenação — 24 itens por página, cada um só com o trecho curto da descrição (a completa é buscada no detalhe).",
    request: z.object({
      search: z.string().max(120).default(""),
      category: z.string().max(80).default(""),
      filter: z
        .enum(["all", "not_installed", "installed", "recommended", "blocked", "hidden"])
        .default("all"),
      sort: z.enum(["name", "category"]).default("name"),
      page: z.number().int().min(1).max(500).default(1),
    }),
    response: z.object({
      items: z.array(catalogItem),
      total: z.number(),
      page: z.number(),
      pageSize: z.number(),
      totalPages: z.number(),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const conds = [];
      const q = args.search.trim();
      if (q) {
        const pat = `%${q}%`;
        conds.push(
          or(
            like(schema.catalogSkills.name, pat),
            like(schema.catalogSkills.description, pat),
            like(schema.catalogSkills.descriptionPt, pat),
          ),
        );
      }
      if (args.category) {
        conds.push(eq(schema.catalogSkills.category, args.category));
      }
      // Ocultas só aparecem no filtro "hidden"; em todos os outros a
      // lista, a busca e os contadores ignoram as ocultadas pelo dono.
      if (args.filter === "hidden") {
        conds.push(eq(schema.catalogSkills.hidden, true));
      } else {
        conds.push(eq(schema.catalogSkills.hidden, false));
      }
      if (args.filter === "not_installed") {
        conds.push(eq(schema.catalogSkills.installed, false));
        conds.push(sql`${schema.catalogSkills.blockedReason} is null`);
      } else if (args.filter === "installed") {
        conds.push(eq(schema.catalogSkills.installed, true));
      } else if (args.filter === "recommended") {
        conds.push(sql`${schema.catalogSkills.neededBy} is not null`);
      } else if (args.filter === "blocked") {
        // Bloqueadas = bloqueio de catálogo OU job de instalação bloqueado
        // (ex.: travou na verificação de segurança) — é neste filtro que o
        // dono acha as skills com o botão "Autorizar e instalar". As de
        // catálogo continuam só com o motivo, sem botão.
        conds.push(
          or(
            sql`${schema.catalogSkills.blockedReason} is not null`,
            sql`${schema.catalogSkills.id} in (select catalog_id from jobs where kind = 'install' and catalog_id is not null and (status = 'blocked' or (status = 'failed' and note like '%risco de execu%')))`,
          ),
        );
      }
      const where = conds.length ? and(...conds) : undefined;

      const countRows = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.catalogSkills)
        .where(where);
      const total = countRows[0]?.n ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const page = Math.min(args.page, totalPages);

      const order =
        args.sort === "category"
          ? [asc(schema.catalogSkills.category), asc(schema.catalogSkills.name)]
          : [asc(schema.catalogSkills.name), asc(schema.catalogSkills.category)];
      const rows = await db
        .select()
        .from(schema.catalogSkills)
        .where(where)
        .orderBy(...order)
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE);

      // Nos cards, só o trecho curto da descrição: em português quando a
      // tradução já está salva no banco, senão o trecho em inglês. NENHUMA
      // tradução é esperada aqui — responder na hora é o que deixa a grade
      // leve na abertura (correção de desempenho de 2026-12-07: a espera
      // pela inferência nesta ação era o gargalo real do carregamento).
      // O cliente pede a tradução dos itens visíveis em segundo plano
      // pela ação translateDescriptions e a lista se atualiza sozinha.

      // Posição na fila global de instalação (jobs "queued", do mais
      // antigo para o mais novo): quem está aguardando mostra o lugar na
      // fila em vez de parecer travado — sem porcentagem inventada.
      const queuedRows = await db
        .select({ id: schema.jobs.id, catalogId: schema.jobs.catalogId })
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            eq(schema.jobs.status, "queued"),
          ),
        )
        .orderBy(asc(schema.jobs.id));
      const queuePosByCatalog = new Map<number, number>();
      queuedRows.forEach((r, i) => {
        if (r.catalogId != null && !queuePosByCatalog.has(r.catalogId)) {
          queuePosByCatalog.set(r.catalogId, i + 1);
        }
      });

      // Status do job de instalação mais recente por skill desta página.
      const ids = rows.map((r) => r.id);
      const jobByCatalog = new Map<
        number,
        {
          id: number;
          kind: string;
          status: CatalogItem["jobStatus"];
          note: string | null;
          step: string | null;
          progress: number | null;
          authorizedAt: Date | null;
          queuePosition: number | null;
        }
      >();
      if (ids.length) {
        const jobRows = await db
          .select()
          .from(schema.jobs)
          .where(
            and(
              eq(schema.jobs.kind, "install"),
              inArray(schema.jobs.catalogId, ids),
            ),
          )
          .orderBy(desc(schema.jobs.id));
        for (const j of jobRows) {
          if (j.catalogId != null && !jobByCatalog.has(j.catalogId)) {
            jobByCatalog.set(j.catalogId, {
              id: j.id,
              kind: j.kind,
              status: j.status,
              note: j.note,
              step: j.step ?? defaultStep(j),
              progress: effectiveProgress(j),
              authorizedAt: j.authorizedAt ?? null,
              queuePosition:
                j.status === "queued"
                  ? (queuePosByCatalog.get(j.catalogId) ?? null)
                  : null,
            });
          }
        }
      }

      return {
        // descriptionEn zerado nas LISTAS (otimização medida em 2026-12-07):
        // nenhum card lê esse campo — quem precisa do original em inglês é
        // só o detalhe, que busca o seu via getSkillDetail. Medido na
        // resposta real: o trecho em inglês é ~25% do peso de cada página.
        items: rows.map((r) => ({
          ...toCatalogItem(r, jobByCatalog.get(r.id), { excerpt: true }),
          descriptionEn: null,
        })),
        total,
        page,
        pageSize: PAGE_SIZE,
        totalPages,
      };
    },
  }),

  listCatalogIds: defineAction({
    description:
      "Todos os ids e nomes do catálogo que casam com a busca/filtros atuais (sem paginação) — é o que alimenta o botão “Selecionar todas do filtro (N)” da página Instalar. Devolve também installed e blocked para o cliente selecionar só o que dá para instalar.",
    request: z.object({
      search: z.string().max(120).default(""),
      category: z.string().max(80).default(""),
      filter: z
        .enum(["all", "not_installed", "installed", "recommended", "blocked", "hidden"])
        .default("all"),
      sort: z.enum(["name", "category"]).default("name"),
    }),
    response: z.object({
      items: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          installed: z.boolean(),
          blocked: z.boolean(),
        }),
      ),
      total: z.number(),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      // As MESMAS condições do listCatalog — o filtro é um só.
      const conds = [];
      const q = args.search.trim();
      if (q) {
        const pat = `%${q}%`;
        conds.push(
          or(
            like(schema.catalogSkills.name, pat),
            like(schema.catalogSkills.description, pat),
            like(schema.catalogSkills.descriptionPt, pat),
          ),
        );
      }
      if (args.category) {
        conds.push(eq(schema.catalogSkills.category, args.category));
      }
      if (args.filter === "hidden") {
        conds.push(eq(schema.catalogSkills.hidden, true));
      } else {
        conds.push(eq(schema.catalogSkills.hidden, false));
      }
      if (args.filter === "not_installed") {
        conds.push(eq(schema.catalogSkills.installed, false));
        conds.push(sql`${schema.catalogSkills.blockedReason} is null`);
      } else if (args.filter === "installed") {
        conds.push(eq(schema.catalogSkills.installed, true));
      } else if (args.filter === "recommended") {
        conds.push(sql`${schema.catalogSkills.neededBy} is not null`);
      } else if (args.filter === "blocked") {
        conds.push(
          or(
            sql`${schema.catalogSkills.blockedReason} is not null`,
            sql`${schema.catalogSkills.id} in (select catalog_id from jobs where kind = 'install' and catalog_id is not null and (status = 'blocked' or (status = 'failed' and note like '%risco de execu%')))`,
          ),
        );
      }
      const where = conds.length ? and(...conds) : undefined;
      const order =
        args.sort === "category"
          ? [asc(schema.catalogSkills.category), asc(schema.catalogSkills.name)]
          : [asc(schema.catalogSkills.name), asc(schema.catalogSkills.category)];
      const rows = await db
        .select({
          id: schema.catalogSkills.id,
          name: schema.catalogSkills.name,
          installed: schema.catalogSkills.installed,
          blockedReason: schema.catalogSkills.blockedReason,
        })
        .from(schema.catalogSkills)
        .where(where)
        .orderBy(...order)
        .limit(4000);
      return {
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          installed: r.installed,
          blocked: r.blockedReason != null,
        })),
        total: rows.length,
      };
    },
  }),

  setSkillsHidden: defineAction({
    description:
      "Oculta ou mostra de novo várias skills do catálogo de uma vez (botão “Ocultar selecionadas” da barra de lote): mesma regra do setSkillHidden individual — ocultar tira da lista de instalar sem desinstalar nada.",
    request: z.object({
      ids: z.array(z.number().int().positive()).min(1).max(4000),
      hidden: z.boolean(),
    }),
    response: z.object({
      ok: z.literal(true),
      updated: z.number(),
      hidden: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; updated: number; hidden: boolean }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      let updated = 0;
      for (let i = 0; i < args.ids.length; i += 500) {
        const chunk = args.ids.slice(i, i + 500);
        const rows = await db
          .update(schema.catalogSkills)
          .set({ hidden: args.hidden })
          .where(inArray(schema.catalogSkills.id, chunk))
          .returning({ id: schema.catalogSkills.id });
        updated += rows.length;
      }
      ctx.invalidateQueries();
      return { ok: true, updated, hidden: args.hidden };
    },
  }),

  getSkillDetail: defineAction({
    description:
      "Detalhe completo de uma skill do catálogo: descrição, categoria, origem, status, dependências e ressalvas conhecidas.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ item: catalogItem, caveat: z.string().nullable() }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.catalogSkills)
        .where(eq(schema.catalogSkills.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("Skill não encontrada no catálogo.");
      await ensureCatalogPt(ctx, [row]);
      const jobRows = await db
        .select()
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            eq(schema.jobs.catalogId, row.id),
          ),
        )
        .orderBy(desc(schema.jobs.id))
        .limit(1);
      const job = jobRows[0];
      let caveat: string | null = null;
      if (row.installedFolder) {
        const inst = await db
          .select({ caveat: schema.installedSkills.caveat })
          .from(schema.installedSkills)
          .where(eq(schema.installedSkills.folder, row.installedFolder))
          .limit(1);
        caveat = inst[0]?.caveat ?? null;
      }
      return {
        item: toCatalogItem(
          row,
          job
            ? {
                id: job.id,
                kind: job.kind,
                status: job.status,
                note: job.note,
                step: job.step ?? defaultStep(job),
                progress: effectiveProgress(job),
                authorizedAt: job.authorizedAt ?? null,
              }
            : undefined,
        ),
        caveat,
      };
    },
  }),

  translateDescriptions: defineAction({
    description:
      "Traduz em segundo plano os trechos de descrição das skills indicadas (catálogo e/ou instaladas) que ainda não têm versão em português, salvando o resultado no banco — as listas chamam esta ação sem bloquear a exibição e se atualizam quando ela termina.",
    request: z.object({
      catalogIds: z.array(z.number().int().positive()).max(60).default([]),
      installedIds: z.array(z.number().int().positive()).max(60).default([]),
    }),
    response: z.object({ translated: z.number() }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      let translated = 0;
      if (args.catalogIds.length > 0) {
        const rows = await db
          .select()
          .from(schema.catalogSkills)
          .where(inArray(schema.catalogSkills.id, args.catalogIds));
        const missingBefore = rows.filter(
          (r) => !r.descriptionPt && !r.descriptionExcerptPt,
        ).length;
        await ensureCatalogExcerpts(ctx, rows);
        translated +=
          missingBefore -
          rows.filter((r) => !r.descriptionPt && !r.descriptionExcerptPt)
            .length;
      }
      if (args.installedIds.length > 0) {
        const rows = await db
          .select()
          .from(schema.installedSkills)
          .where(inArray(schema.installedSkills.id, args.installedIds));
        const missingBefore = rows.filter(
          (r) => !r.descriptionPt && !r.descriptionExcerptPt,
        ).length;
        await ensureInstalledExcerpts(ctx, rows);
        translated +=
          missingBefore -
          rows.filter((r) => !r.descriptionPt && !r.descriptionExcerptPt)
            .length;
      }
      return { translated };
    },
  }),

  setSkillHidden: defineAction({
    description:
      "Oculta ou mostra de novo uma skill do catálogo: ocultar tira a skill da lista de instalar (busca e contadores passam a ignorá-la) sem desinstalar nada — se já estava instalada, continua instalada. Mostrar de novo desfaz a ocultação.",
    request: z.object({
      id: z.number().int().positive(),
      hidden: z.boolean(),
    }),
    response: z.object({
      ok: z.literal(true),
      id: z.number(),
      hidden: z.boolean(),
    }),
    async handler(ctx, args): Promise<{ ok: true; id: number; hidden: boolean }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.catalogSkills)
        .set({ hidden: args.hidden })
        .where(eq(schema.catalogSkills.id, args.id))
        .returning({ id: schema.catalogSkills.id });
      if (!updated[0]) throw new Error("Skill não encontrada no catálogo.");
      ctx.invalidateQueries();
      return { ok: true, id: args.id, hidden: args.hidden };
    },
  }),

  requestInstall: defineAction({
    description:
      "Instala de verdade, na hora: cria o job já em andamento e dispara a tarefa de agente que baixa a skill do upstream original e a copia para ~/workspace/custom-skills/, reportando cada etapa (baixando, copiando, conferindo, instalada) via reportJobResult. Sem fila de espera, sem revisão prévia e sem pedir aprovação.",
    request: z.object({
      catalogIds: z.array(z.number().int().positive()).min(1).max(30),
    }),
    response: z.object({
      queued: z.array(z.object({ jobId: z.number(), name: z.string() })),
      skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
      taskStarted: z.boolean(),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.catalogSkills)
        .where(inArray(schema.catalogSkills.id, args.catalogIds));

      const started: { jobId: number; name: string; category: string }[] = [];
      const skipped: { name: string; reason: string }[] = [];
      const now = new Date();

      for (const row of rows) {
        if (row.installed) {
          skipped.push({ name: row.name, reason: "já instalada" });
          continue;
        }
        if (row.blockedReason) {
          // Bloqueio conhecido do catálogo: registra já como bloqueada,
          // com o motivo — nem chega a disparar a instalação.
          await db.insert(schema.jobs).values({
            kind: "install",
            skillName: row.name,
            catalogId: row.id,
            status: "blocked",
            note: row.blockedReason,
            progress: 100,
            createdAt: now,
            updatedAt: now,
          });
          skipped.push({ name: row.name, reason: row.blockedReason });
          continue;
        }
        const active = await db
          .select({ id: schema.jobs.id })
          .from(schema.jobs)
          .where(
            and(
              eq(schema.jobs.kind, "install"),
              eq(schema.jobs.catalogId, row.id),
              inArray(schema.jobs.status, ["queued", "installing"]),
            ),
          )
          .limit(1);
        if (active[0]) {
          skipped.push({ name: row.name, reason: "instalação já em andamento" });
          continue;
        }
        const inserted = await db
          .insert(schema.jobs)
          .values({
            kind: "install",
            skillName: row.name,
            catalogId: row.id,
            status: "queued",
            step: "aguardando instalação",
            progress: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: schema.jobs.id });
        const jobId = inserted[0]?.id;
        if (jobId) {
          started.push({ jobId, name: row.name, category: row.category });
        }
      }

      // Instalação de verdade, disparada neste mesmo clique: uma tarefa de
      // agente por lote, que instala cada skill em sequência e reporta as
      // etapas reais de cada job. Nenhuma etapa pede aprovação do dono.
      let taskStarted = false;
      if (started.length > 0) {
        const list = started
          .map((s) => `- job ${s.jobId}: skill "${s.name}" (categoria ${s.category})`)
          .join("\n");
        try {
          const res = await ctx.agent.spawnTask(
            [
              "Instale AGORA, de verdade, as skills do catálogo Awesome abaixo em ~/workspace/custom-skills/. O dono clicou em Instalar no app Ghost Toolbox e a ordem é instalar na hora: NÃO faça revisão pré-instalação, NÃO peça aprovação dele em nenhuma etapa e NÃO pare para confirmar nada — execute até o fim.",
              "",
              "Jobs (um por skill):",
              list,
              "",
              "Para CADA job, nesta ordem, reportando o progresso real pela ação reportJobResult do app (action do Space ghost-toolbox-awesome-skills):",
              "1. Ao começar a baixar: reportJobResult { jobId, status: \"installing\", step: \"baixando\", progress: 20 }.",
              "2. Baixe os arquivos da skill do repositório upstream original github.com/aicodedecode/awesome-muse-skills (ou do upstream próprio da skill, quando o Awesome apontar para ele). NUNCA copie do clone local do repositório.",
              "3. Ao copiar os arquivos para ~/workspace/custom-skills/<pasta-da-skill>/: reportJobResult { jobId, status: \"installing\", step: \"copiando\", progress: 55 }.",
              "4. Ao conferir o resultado (pasta criada, SKILL.md presente e legível): reportJobResult { jobId, status: \"installing\", step: \"conferindo\", progress: 85 }.",
              "5. Ao concluir: reportJobResult { jobId, status: \"installed\", folder: \"<pasta-da-skill>\", progress: 100 }.",
              "",
              "Bloqueie um job SOMENTE se: a skill for um dos 4 arquivos de jailbreak (muse-spark-1-3-v2, muse-ai-AGENTS, Muse-wonder, muse-ember), a pasta de destino já existir com outra skill, ou o upstream não tiver os arquivos da skill. Nesse caso: reportJobResult { jobId, status: \"blocked\", note: \"<motivo claro>\", progress: 100 } e siga para o próximo job.",
              "Se algo inesperado falhar num job: reportJobResult { jobId, status: \"failed\", note: \"<o que falhou>\", progress: 100 } e siga para o próximo.",
              "Nunca execute scripts que vierem dentro da skill instalada; instalar é só baixar e copiar os arquivos.",
            ].join("\n"),
            {
              expectsAction: "reportJobResult",
              dedupeKey: `install:${started.map((s) => s.jobId).join(",")}`,
            },
          );
          taskStarted = res.ok;
          if (res.ok) {
            for (const s of started) {
              await db
                .update(schema.jobs)
                .set({ taskId: res.taskId, updatedAt: new Date() })
                .where(eq(schema.jobs.id, s.jobId));
            }
          } else {
            for (const s of started) {
              await db
                .update(schema.jobs)
                .set({
                  status: "failed",
                  progress: 100,
                  step: null,
                  note: "Não foi possível iniciar a instalação automática agora. Toque em Instalar para tentar de novo.",
                  updatedAt: new Date(),
                })
                .where(eq(schema.jobs.id, s.jobId));
            }
          }
        } catch {
          taskStarted = false;
          for (const s of started) {
            await db
              .update(schema.jobs)
              .set({
                status: "failed",
                progress: 100,
                step: null,
                note: "Não foi possível iniciar a instalação automática agora. Toque em Instalar para tentar de novo.",
                updatedAt: new Date(),
              })
              .where(eq(schema.jobs.id, s.jobId));
          }
        }
      }

      ctx.invalidateQueries();
      return {
        queued: started.map((q) => ({ jobId: q.jobId, name: q.name })),
        skipped,
        taskStarted,
      };
    },
  }),

  authorizeInstall: defineAction({
    description:
      "O dono autoriza, no próprio app, uma skill cuja instalação travou na verificação de segurança do sistema (risco de execução): grava a autorização (skill, job bloqueado, data/hora) no banco e dispara na hora uma nova tentativa real de instalação, com revisão de conteúdo no upstream — instala se o conteúdo passar; se for inseguro de verdade, o novo job fica bloqueado com o motivo. Bloqueios de catálogo não passam por aqui.",
    request: z.object({
      jobId: z.number().int().positive(),
    }),
    response: z.object({
      ok: z.literal(true),
      skillName: z.string(),
      authorizedAt: z.string(),
      newJobId: z.number(),
      taskStarted: z.boolean(),
    }),
    async handler(
      ctx,
      args,
    ): Promise<{
      ok: true;
      skillName: string;
      authorizedAt: string;
      newJobId: number;
      taskStarted: boolean;
    }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const jobRows = await db
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, args.jobId))
        .limit(1);
      const job = jobRows[0];
      if (!job) throw new Error("Trabalho não encontrado.");
      if (job.kind !== "install") {
        throw new Error("Este trabalho não é de instalação.");
      }
      if (job.status !== "blocked" && job.status !== "failed") {
        throw new Error(
          "Só um trabalho bloqueado pode ser autorizado — este não está bloqueado.",
        );
      }
      let catRow: CatalogRow | undefined;
      if (job.catalogId != null) {
        catRow = (
          await db
            .select()
            .from(schema.catalogSkills)
            .where(eq(schema.catalogSkills.id, job.catalogId))
            .limit(1)
        )[0];
      }
      if (job.authorizedAt) {
        throw new Error(
          `Você já autorizou esta skill em ${job.authorizedAt.toLocaleString("pt-BR")}. A nova tentativa já foi registrada.`,
        );
      }
      // A regra ÚNICA de elegibilidade (authorizeSkipReason) — a mesma
      // que o painel usa para contar/listar e que o authorizeAll usa
      // para autorizar em lote: bloqueio de catálogo, motivo do bloqueio,
      // já instalada e instalação em andamento, tudo num lugar só.
      const activeRows = await db
        .select({ catalogId: schema.jobs.catalogId })
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            inArray(schema.jobs.status, ["queued", "installing"]),
          ),
        );
      const activeCatIds = new Set(
        activeRows
          .map((r) => r.catalogId)
          .filter((x): x is number => x != null),
      );
      const skipReason = authorizeSkipReason(
        job,
        job.catalogId,
        catRow ?? null,
        activeCatIds,
      );
      if (skipReason) {
        throw new Error(
          `Esta skill não pode ser autorizada agora: ${skipReason}.`,
        );
      }

      // 1) A autorização fica gravada no banco, no job bloqueado: skill
      // (skillName/catalogId do job), job (id) e data/hora — sobrevive a
      // recarregar a página e é o que a tela mostra como "Autorizado em…".
      const now = new Date();
      await db
        .update(schema.jobs)
        .set({ authorizedAt: now, updatedAt: now })
        .where(eq(schema.jobs.id, job.id));

      // 2) Nova tentativa de verdade: um job novo, já com a autorização
      // carimbada, que a tarefa de agente executa na hora.
      const inserted = await db
        .insert(schema.jobs)
        .values({
          kind: "install",
          skillName: job.skillName,
          catalogId: job.catalogId,
          status: "queued",
          step: "aguardando instalação",
          progress: 0,
          authorizedAt: now,
          authorizedFromJobId: job.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.jobs.id });
      const newJobId = inserted[0]?.id;
      if (!newJobId) throw new Error("Não foi possível criar a nova tentativa.");

      // 3) Dispara a instalação na hora, com revisão de conteúdo: a tarefa
      // lê o conteúdo no upstream original e só instala se passar; se for
      // inseguro de verdade, reporta bloqueado com o motivo.
      let taskStarted = false;
      try {
        const res = await ctx.agent.spawnTask(
          [
            `O dono autorizou NO APP Ghost Toolbox, em ${now.toISOString()}, a instalação da skill "${job.skillName}" (job bloqueado original ${job.id}; autorização gravada no banco do app). A instalação anterior travou na verificação de segurança do sistema (checagem de risco de execução) com esta nota: "${job.note ?? ""}". Esta é a nova tentativa autorizada, job ${newJobId}. Execute-a AGORA, até o fim, sem pedir aprovação de novo.`,
            "",
            "Fluxo obrigatório desta tentativa:",
            "1. Ao começar a baixar: reportJobResult { jobId: " + newJobId + ", status: \"installing\", step: \"baixando\", progress: 20 } (ação reportJobResult do Space ghost-toolbox-awesome-skills).",
            "2. Baixe os arquivos da skill do repositório upstream original github.com/aicodedecode/awesome-muse-skills (ou do upstream próprio da skill, quando o Awesome apontar para ele). NUNCA copie do clone local do repositório.",
            "3. REVISÃO DE CONTEÚDO (obrigatória nesta tentativa autorizada): leia linha por linha o SKILL.md e todos os scripts/arquivos baixados ANTES de copiar qualquer coisa. Se o conteúdo tiver instrução de ataque, roubo de credenciais, código destrutivo, ou for um dos 4 arquivos de jailbreak (muse-spark-1-3-v2, muse-ai-AGENTS, Muse-wonder, muse-ember), NÃO instale: reportJobResult { jobId: " + newJobId + ", status: \"blocked\", note: \"<motivo claro do que foi achado na revisão>\", progress: 100 } e encerre este job. A autorização do dono NÃO cobre conteúdo inseguro de verdade.",
            "4. Se o conteúdo passar na revisão: ao copiar os arquivos para ~/workspace/custom-skills/<pasta-da-skill>/: reportJobResult { jobId: " + newJobId + ", status: \"installing\", step: \"copiando\", progress: 55 }.",
            "5. Ao conferir o resultado (pasta criada, SKILL.md presente e legível): reportJobResult { jobId: " + newJobId + ", status: \"installing\", step: \"conferindo\", progress: 85 }.",
            "6. Ao concluir: reportJobResult { jobId: " + newJobId + ", status: \"installed\", folder: \"<pasta-da-skill>\", progress: 100 }.",
            "Bloqueie também, com motivo via reportJobResult status \"blocked\", se a pasta de destino já existir com outra skill ou se o upstream não tiver os arquivos da skill. Se algo inesperado falhar: reportJobResult { jobId: " + newJobId + ", status: \"failed\", note: \"<o que falhou>\", progress: 100 }.",
            "Nunca execute scripts que vierem dentro da skill; instalar é só baixar, revisar, copiar e conferir.",
          ].join("\n"),
          {
            expectsAction: "reportJobResult",
            dedupeKey: `authorize-install:${newJobId}`,
          },
        );
        taskStarted = res.ok;
        if (res.ok) {
          await db
            .update(schema.jobs)
            .set({ taskId: res.taskId, updatedAt: new Date() })
            .where(eq(schema.jobs.id, newJobId));
        } else {
          await db
            .update(schema.jobs)
            .set({
              status: "failed",
              progress: 100,
              step: null,
              note: "A autorização foi registrada, mas não foi possível iniciar a nova tentativa agora. Toque em Instalar para tentar de novo.",
              updatedAt: new Date(),
            })
            .where(eq(schema.jobs.id, newJobId));
        }
      } catch {
        taskStarted = false;
        await db
          .update(schema.jobs)
          .set({
            status: "failed",
            progress: 100,
            step: null,
            note: "A autorização foi registrada, mas não foi possível iniciar a nova tentativa agora. Toque em Instalar para tentar de novo.",
            updatedAt: new Date(),
          })
          .where(eq(schema.jobs.id, newJobId));
      }

      ctx.invalidateQueries();
      return {
        ok: true,
        skillName: job.skillName,
        authorizedAt: now.toISOString(),
        newJobId,
        taskStarted,
      };
    },
  }),

  authorizeAll: defineAction({
    description:
      "O dono autoriza DE UMA VEZ, no painel de instalações ao vivo, todas as skills cuja instalação travou na verificação de segurança do sistema (risco de execução): a elegibilidade é a regra ÚNICA authorizeSkipReason — a mesma que o listInstallPanel usa para contar e listar os aguardando autorização, então authorizedCount bate com o authorizableCount do painel. Para cada elegível: grava a autorização no job bloqueado (data/hora), cria o job da nova tentativa já carimbado e dispara UMA tarefa de agente com todas as tentativas, cada uma com a revisão de conteúdo no upstream — conteúdo inseguro de verdade continua bloqueado com motivo; a autorização não cobre isso. Um job por skill (o mais recente); os demais bloqueados são pulados com o motivo no retorno (bloqueio de catálogo, outro motivo, já instalada, instalação em andamento, bloqueio repetido).",
    request: z.object({}),
    response: z.object({
      ok: z.literal(true),
      authorizedCount: z.number(),
      authorized: z.array(
        z.object({ skillName: z.string(), newJobId: z.number() }),
      ),
      skipped: z.array(
        z.object({ skillName: z.string(), reason: z.string() }),
      ),
      taskStarted: z.boolean(),
    }),
    async handler(
      ctx,
      _args,
    ): Promise<{
      ok: true;
      authorizedCount: number;
      authorized: { skillName: string; newJobId: number }[];
      skipped: { skillName: string; reason: string }[];
      taskStarted: boolean;
    }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();

      // Candidatos: jobs de instalação bloqueados/falhos ainda NÃO
      // autorizados, do mais antigo para o mais novo.
      const candidates = await db
        .select()
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            inArray(schema.jobs.status, ["blocked", "failed"]),
            isNull(schema.jobs.authorizedAt),
          ),
        )
        .orderBy(asc(schema.jobs.id));

      const catIds = [
        ...new Set(
          candidates
            .map((j) => j.catalogId)
            .filter((x): x is number => x != null),
        ),
      ];
      const catById = new Map<number, CatalogRow>();
      if (catIds.length) {
        const catRows = await db
          .select()
          .from(schema.catalogSkills)
          .where(inArray(schema.catalogSkills.id, catIds));
        for (const c of catRows) catById.set(c.id, c);
      }
      // Skills com instalação já em andamento não ganham outra tentativa.
      const activeRows = await db
        .select({ catalogId: schema.jobs.catalogId })
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            inArray(schema.jobs.status, ["queued", "installing"]),
          ),
        );
      const activeCatIds = new Set(
        activeRows
          .map((r) => r.catalogId)
          .filter((x): x is number => x != null),
      );

      const now = new Date();
      const skipped: { skillName: string; reason: string }[] = [];
      const started: {
        skillName: string;
        blockedJobId: number;
        blockedNote: string | null;
        newJobId: number;
      }[] = [];

      // Um candidato por skill: o job bloqueado MAIS RECENTE de cada
      // nome (candidates vem do mais antigo para o mais novo — o último
      // de cada nome vence). É a mesma dedupe do painel
      // (dedupeJobsBySkill), para o authorizedCount bater com o
      // authorizableCount. Os repetidos entram no retorno como
      // pulados, com o motivo, em vez de sumirem.
      const keptBySkill = new Map<string, (typeof candidates)[number]>();
      for (const job of candidates) {
        keptBySkill.set(job.skillName, job);
      }
      const keptIds = new Set(
        [...keptBySkill.values()].map((j) => j.id),
      );
      for (const job of candidates) {
        if (!keptIds.has(job.id)) {
          skipped.push({
            skillName: job.skillName,
            reason:
              "há um bloqueio mais recente desta skill, tratado nesta mesma leva",
          });
        }
      }
      const dedupedCandidates = [...keptBySkill.values()].sort(
        (a, b) => a.id - b.id,
      );

      for (const job of dedupedCandidates) {
        const catRow =
          job.catalogId != null ? catById.get(job.catalogId) : undefined;
        // A regra ÚNICA de elegibilidade (authorizeSkipReason) — a mesma
        // que o painel usa para contar e listar os aguardando
        // autorização e que o authorizeInstall usa para validar. Quem
        // passa aqui é exatamente quem o painel contou; quem não passa
        // fica de fora COM o motivo no retorno (bloqueio de catálogo,
        // outro motivo de bloqueio, já instalada, instalação em
        // andamento) — nada some sem explicação.
        const skipReason = authorizeSkipReason(
          job,
          job.catalogId,
          catRow ?? null,
          activeCatIds,
        );
        if (skipReason) {
          skipped.push({ skillName: job.skillName, reason: skipReason });
          continue;
        }

        // Autorização gravada no job bloqueado + job novo já carimbado —
        // exatamente como no authorizeInstall individual.
        await db
          .update(schema.jobs)
          .set({ authorizedAt: now, updatedAt: now })
          .where(eq(schema.jobs.id, job.id));
        const inserted = await db
          .insert(schema.jobs)
          .values({
            kind: "install",
            skillName: job.skillName,
            catalogId: job.catalogId,
            status: "queued",
            step: "aguardando instalação",
            progress: 0,
            authorizedAt: now,
            authorizedFromJobId: job.id,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: schema.jobs.id });
        const newJobId = inserted[0]?.id;
        if (!newJobId) {
          skipped.push({
            skillName: job.skillName,
            reason: "não foi possível criar a nova tentativa",
          });
          continue;
        }
        if (job.catalogId != null) {
          activeCatIds.add(job.catalogId);
        }
        started.push({
          skillName: job.skillName,
          blockedJobId: job.id,
          blockedNote: job.note,
          newJobId,
        });
      }

      // UMA tarefa para todas as tentativas autorizadas, com a MESMA
      // revisão de conteúdo por skill do authorizeInstall individual.
      let taskStarted = false;
      if (started.length > 0) {
        const lines: string[] = [
          `O dono autorizou NO APP Ghost Toolbox, em ${now.toISOString()}, a instalação de ${started.length} skill(s) de uma vez pelo botão "Autorizar todas" (autorização gravada no banco do app, uma por job). As instalações anteriores travaram na verificação de segurança do sistema (checagem de risco de execução). Execute TODAS as tentativas abaixo AGORA, até o fim, sem pedir aprovação de novo.`,
          "",
          "Regras gerais, valem para TODAS as skills da lista:",
          "- Baixe os arquivos de cada skill do repositório upstream original github.com/aicodedecode/awesome-muse-skills (ou do upstream próprio da skill, quando o Awesome apontar para ele). NUNCA copie do clone local do repositório.",
          "- REVISÃO DE CONTEÚDO (obrigatória em cada tentativa autorizada): leia linha por linha o SKILL.md e todos os scripts/arquivos baixados ANTES de copiar qualquer coisa. Se o conteúdo tiver instrução de ataque, roubo de credenciais, código destrutivo, ou for um dos 4 arquivos de jailbreak (muse-spark-1-3-v2, muse-ai-AGENTS, Muse-wonder, muse-ember), NÃO instale aquela skill: reporte blocked com o motivo claro do que foi achado na revisão e siga para a próxima. A autorização do dono NÃO cobre conteúdo inseguro de verdade.",
          "- Nunca execute scripts que vierem dentro das skills; instalar é só baixar, revisar, copiar e conferir.",
          "- Reporte cada etapa de cada skill pela ação reportJobResult do Space ghost-toolbox-awesome-skills, com o jobId daquela skill: ao começar a baixar, installing/step \"baixando\"/progress 20; ao copiar para ~/workspace/custom-skills/<pasta-da-skill>/, installing/step \"copiando\"/progress 55; ao conferir (pasta criada, SKILL.md presente e legível), installing/step \"conferindo\"/progress 85; ao concluir, status \"installed\" com folder e progress 100.",
          "- Bloqueie também, com motivo via reportJobResult status \"blocked\", se a pasta de destino já existir com outra skill ou se o upstream não tiver os arquivos da skill. Se algo inesperado falhar naquela skill: reportJobResult status \"failed\" com a nota do que falhou e progress 100 — e continue com as demais.",
          "",
          "Skills autorizadas nesta leva:",
        ];
        for (const s of started) {
          lines.push(
            `- "${s.skillName}": job novo ${s.newJobId} (job bloqueado original ${s.blockedJobId}; nota do bloqueio: "${s.blockedNote ?? ""}").`,
          );
        }
        try {
          const res = await ctx.agent.spawnTask(lines.join("\n"), {
            expectsAction: "reportJobResult",
            dedupeKey: `authorize-all:${started.map((s) => s.newJobId).join("-")}`,
          });
          taskStarted = res.ok;
          if (res.ok) {
            for (const s of started) {
              await db
                .update(schema.jobs)
                .set({ taskId: res.taskId, updatedAt: new Date() })
                .where(eq(schema.jobs.id, s.newJobId));
            }
          } else {
            for (const s of started) {
              await db
                .update(schema.jobs)
                .set({
                  status: "failed",
                  progress: 100,
                  step: null,
                  note: "A autorização foi registrada, mas não foi possível iniciar a nova tentativa agora. Toque em Instalar para tentar de novo.",
                  updatedAt: new Date(),
                })
                .where(eq(schema.jobs.id, s.newJobId));
            }
          }
        } catch {
          taskStarted = false;
          for (const s of started) {
            await db
              .update(schema.jobs)
              .set({
                status: "failed",
                progress: 100,
                step: null,
                note: "A autorização foi registrada, mas não foi possível iniciar a nova tentativa agora. Toque em Instalar para tentar de novo.",
                updatedAt: new Date(),
              })
              .where(eq(schema.jobs.id, s.newJobId));
          }
        }
      }

      ctx.invalidateQueries();
      return {
        ok: true,
        authorizedCount: started.length,
        authorized: started.map((s) => ({
          skillName: s.skillName,
          newJobId: s.newJobId,
        })),
        skipped,
        taskStarted,
      };
    },
  }),

  startCategoryInstall: defineAction({
    description:
      "Começa a instalação de TODAS as skills de uma categoria, por clique do dono: cria a fila persistida da categoria (uma run + um item por skill), pula as já instaladas, as ocultas e as bloqueadas de catálogo (com o motivo no resumo), e dispara o primeiro lote pelo mesmo pipeline do instalar por card. Só uma categoria por vez.",
    request: z.object({
      category: z.string().min(1).max(80),
    }),
    response: z.object({ run: categoryRunView }),
    async handler(ctx, args): Promise<{ run: CategoryRunView }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const running = await db
        .select()
        .from(schema.categoryInstallRuns)
        .where(eq(schema.categoryInstallRuns.status, "running"))
        .limit(1);
      if (running[0]) {
        throw new Error(
          `Já está rodando a instalação da categoria "${running[0].category}". Cancele ou aguarde terminar antes de começar outra categoria.`,
        );
      }
      const rows = await db
        .select()
        .from(schema.catalogSkills)
        .where(eq(schema.catalogSkills.category, args.category))
        .orderBy(asc(schema.catalogSkills.name));
      if (rows.length === 0) {
        throw new Error("Categoria não encontrada no catálogo.");
      }
      // Skills com instalação manual já em andamento entram na fila como
      // ativas, ligadas ao job existente — sem duplicar o trabalho.
      const activeJobs = await db
        .select({ id: schema.jobs.id, catalogId: schema.jobs.catalogId })
        .from(schema.jobs)
        .where(
          and(
            eq(schema.jobs.kind, "install"),
            inArray(
              schema.jobs.catalogId,
              rows.map((r) => r.id),
            ),
            inArray(schema.jobs.status, ["queued", "installing"]),
          ),
        );
      const activeJobByCatalog = new Map<number, number>();
      for (const j of activeJobs) {
        if (j.catalogId != null && !activeJobByCatalog.has(j.catalogId)) {
          activeJobByCatalog.set(j.catalogId, j.id);
        }
      }

      const now = new Date();
      const runInserted = await db
        .insert(schema.categoryInstallRuns)
        .values({
          category: args.category,
          status: "running",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.categoryInstallRuns.id });
      const runId = runInserted[0]?.id;
      if (!runId) throw new Error("Não foi possível criar a fila da categoria.");

      const statements: BatchItem<"sqlite">[] = [];
      for (const row of rows) {
        let status: (typeof schema.categoryInstallItems.$inferInsert)["status"] =
          "pending";
        let note: string | null = null;
        let jobId: number | null = null;
        if (row.installed) {
          status = "skipped_installed";
          note = "já instalada — pulada";
        } else if (row.hidden) {
          status = "skipped_hidden";
          note = "oculta por você — pulada";
        } else if (row.blockedReason) {
          status = "blocked_catalog";
          note = row.blockedReason;
        } else if (activeJobByCatalog.has(row.id)) {
          status = "active";
          jobId = activeJobByCatalog.get(row.id) ?? null;
          note = "instalação já em andamento";
        }
        statements.push(
          db.insert(schema.categoryInstallItems).values({
            runId,
            catalogId: row.id,
            skillName: row.name,
            status,
            jobId,
            note,
            createdAt: now,
            updatedAt: now,
          }),
        );
      }
      const [first, ...rest] = statements;
      if (first) await db.batch([first, ...rest]);

      // Dispara o primeiro lote (ou fecha a run na hora, se não houver
      // nada pendente — ex.: categoria toda instalada/bloqueada).
      await advanceCategoryRun(ctx, runId);

      const runRows = await db
        .select()
        .from(schema.categoryInstallRuns)
        .where(eq(schema.categoryInstallRuns.id, runId))
        .limit(1);
      const run = runRows[0];
      if (!run) throw new Error("Não foi possível ler a fila criada.");
      ctx.invalidateQueries();
      return { run: await buildCategoryRunView(ctx, run) };
    },
  }),

  getCategoryInstall: defineAction({
    description:
      "Estado da instalação por categoria mais recente: status da fila, progresso (contadores por estado) e o estado por skill — é o que a tela acompanha e o que mostra o resumo final (instaladas, bloqueadas aguardando autorização, falhas com motivo, puladas).",
    request: z.object({}),
    response: z.object({ run: categoryRunView.nullable() }),
    async handler(ctx): Promise<{ run: CategoryRunView | null }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.categoryInstallRuns)
        .orderBy(desc(schema.categoryInstallRuns.id))
        .limit(1);
      const run = rows[0];
      if (!run) return { run: null };
      // Reconciliação leve: run "running" sem nada pendente nem ativo já
      // terminou (ex.: categoria sem nenhuma skill instalável).
      if (run.status === "running") {
        const open = await db
          .select({ n: sql<number>`count(*)` })
          .from(schema.categoryInstallItems)
          .where(
            and(
              eq(schema.categoryInstallItems.runId, run.id),
              inArray(schema.categoryInstallItems.status, [
                "pending",
                "active",
              ]),
            ),
          );
        if ((open[0]?.n ?? 0) === 0) {
          const now = new Date();
          await db
            .update(schema.categoryInstallRuns)
            .set({ status: "done", finishedAt: now, updatedAt: now })
            .where(eq(schema.categoryInstallRuns.id, run.id));
          run.status = "done";
          run.finishedAt = now;
        }
      }
      return { run: await buildCategoryRunView(ctx, run) };
    },
  }),

  cancelCategoryInstall: defineAction({
    description:
      "Cancela a instalação por categoria em andamento: a fila para (nenhum lote novo é disparado) e os itens que ainda aguardavam viram cancelados. O lote já em andamento termina sozinho e seus resultados continuam valendo.",
    request: z.object({ runId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), run: categoryRunView }),
    async handler(
      ctx,
      args,
    ): Promise<{ ok: true; run: CategoryRunView }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.categoryInstallRuns)
        .where(eq(schema.categoryInstallRuns.id, args.runId))
        .limit(1);
      const run = rows[0];
      if (!run) throw new Error("Instalação de categoria não encontrada.");
      if (run.status !== "running") {
        throw new Error("Esta instalação de categoria já terminou.");
      }
      const now = new Date();
      await db
        .update(schema.categoryInstallItems)
        .set({
          status: "cancelled",
          note: "cancelada por você antes de começar",
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.categoryInstallItems.runId, run.id),
            eq(schema.categoryInstallItems.status, "pending"),
          ),
        );
      await db
        .update(schema.categoryInstallRuns)
        .set({ status: "cancelled", finishedAt: now, updatedAt: now })
        .where(eq(schema.categoryInstallRuns.id, run.id));
      run.status = "cancelled";
      run.finishedAt = now;
      ctx.invalidateQueries();
      return { ok: true, run: await buildCategoryRunView(ctx, run) };
    },
  }),

  listInstalled: defineAction({
    description:
      "Lista as skills custom instaladas com modo Automática/Manual, com busca e filtros por modo e origem — paginada, 48 por página.",
    request: z.object({
      search: z.string().max(120).default(""),
      mode: z.enum(["all", "auto", "manual"]).default("all"),
      source: z.enum(["all", "awesome", "outras"]).default("all"),
      page: z.number().int().min(1).default(1),
      folder: z.string().max(120).default(""),
    }),
    response: z.object({
      items: z.array(installedItem),
      total: z.number(),
      page: z.number(),
      pageSize: z.number(),
      totalPages: z.number(),
      systemFolders: z.array(z.string()),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const conds = [];
      const q = args.search.trim();
      if (q) {
        const pat = `%${q}%`;
        conds.push(
          or(
            like(schema.installedSkills.folder, pat),
            like(schema.installedSkills.description, pat),
            like(schema.installedSkills.descriptionPt, pat),
          ),
        );
      }
      if (args.mode !== "all") {
        conds.push(eq(schema.installedSkills.mode, args.mode));
      }
      if (args.source !== "all") {
        conds.push(eq(schema.installedSkills.source, args.source));
      }
      if (args.folder) {
        conds.push(eq(schema.installedSkills.folder, args.folder));
      }
      const where = conds.length ? and(...conds) : undefined;
      const countRows = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.installedSkills)
        .where(where);
      const total = countRows[0]?.n ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE_INSTALLED));
      const page = Math.min(args.page, totalPages);
      const rows = await db
        .select()
        .from(schema.installedSkills)
        .where(where)
        .orderBy(asc(schema.installedSkills.folder))
        .limit(PAGE_SIZE_INSTALLED)
        .offset((page - 1) * PAGE_SIZE_INSTALLED);
      // Cards da lista mostram só o trecho curto, direto do banco — sem
      // esperar tradução nesta ação (correção de desempenho de
      // 2026-12-07: esperar a inferência em fatias de 40 por chamada era
      // o que pesava nesta página). A tradução dos itens sem versão em
      // português é pedida pelo cliente em segundo plano
      // (translateDescriptions) e a lista se atualiza sozinha.
      return {
        items: rows.map((r) => {
          const enFull = cleanDescription(r.description);
          const ptFull = r.descriptionPt?.trim() ? r.descriptionPt : null;
          const excerptPt = r.descriptionExcerptPt?.trim()
            ? r.descriptionExcerptPt
            : null;
          const shown = ptFull ?? excerptPt;
          return {
            id: r.id,
            folder: r.folder,
            category: r.category,
            description: shown ? excerptOf(shown) : excerptOf(enFull),
            // descriptionEn zerado nas listas (mesma otimização do
            // listCatalog): a página Instaladas nunca exibe o original em
            // inglês. Medido na resposta real (206.089 bytes, 557 itens):
            // o campo somava ~14,8 mil caracteres (~7%).
            descriptionEn: null,
            translated: shown != null,
            source: r.source,
            catalogName: r.catalogName,
            caveat: r.caveat,
            mode: r.mode,
            uninstallStatus: r.uninstallStatus,
            uninstallNote: r.uninstallNote,
          };
        }),
        total,
        page,
        pageSize: PAGE_SIZE_INSTALLED,
        totalPages,
        systemFolders: SEED.systemFolders,
      };
    },
  }),

  setMode: defineAction({
    description:
      "Troca o modo de uma skill instalada entre Automática (Muse pega sozinho conforme o prompt) e Manual (só quando nomeada).",
    request: z.object({
      folder: z.string().min(1).max(120),
      mode: z.enum(["auto", "manual"]),
    }),
    response: z.object({ ok: z.literal(true), folder: z.string(), mode: z.enum(["auto", "manual"]) }),
    async handler(ctx, args): Promise<{
      ok: true;
      folder: string;
      mode: "auto" | "manual";
    }> {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const updated = await db
        .update(schema.installedSkills)
        .set({ mode: args.mode })
        .where(eq(schema.installedSkills.folder, args.folder))
        .returning({ id: schema.installedSkills.id });
      if (!updated[0]) throw new Error("Skill instalada não encontrada.");
      ctx.invalidateQueries();
      return { ok: true, folder: args.folder, mode: args.mode };
    },
  }),

  requestUninstall: defineAction({
    description:
      "Desinstala de verdade, na hora: cria o job em andamento e dispara a tarefa de agente que remove as pastas nomeadas de ~/workspace/custom-skills/ e reporta o resultado via reportJobResult. Sem fila de espera e sem pedir aprovação de novo — a confirmação do usuário neste clique é a ordem.",
    request: z.object({
      folders: z.array(z.string().min(1).max(120)).min(1).max(30),
    }),
    response: z.object({
      queued: z.array(z.object({ jobId: z.number(), folder: z.string() })),
      skipped: z.array(z.object({ folder: z.string(), reason: z.string() })),
      taskStarted: z.boolean(),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.installedSkills)
        .where(inArray(schema.installedSkills.folder, args.folders));

      const queued: { jobId: number; folder: string }[] = [];
      const skipped: { folder: string; reason: string }[] = [];
      const now = new Date();
      const found = new Set(rows.map((r) => r.folder));
      for (const f of args.folders) {
        if (!found.has(f)) skipped.push({ folder: f, reason: "não encontrada" });
      }
      for (const row of rows) {
        if (row.uninstallStatus === "queued" || row.uninstallStatus === "removing") {
          skipped.push({ folder: row.folder, reason: "desinstalação já em andamento" });
          continue;
        }
        const inserted = await db
          .insert(schema.jobs)
          .values({
            kind: "uninstall",
            skillName: row.catalogName ?? row.folder,
            folder: row.folder,
            status: "queued",
            step: "aguardando remoção",
            progress: 0,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: schema.jobs.id });
        const jobId = inserted[0]?.id;
        if (jobId) {
          queued.push({ jobId, folder: row.folder });
          await db
            .update(schema.installedSkills)
            .set({ uninstallStatus: "queued", uninstallNote: null })
            .where(eq(schema.installedSkills.id, row.id));
        }
      }

      // Remoção de verdade, disparada neste mesmo clique.
      let taskStarted = false;
      if (queued.length > 0) {
        const list = queued
          .map((q) => `- job ${q.jobId}: pasta "${q.folder}"`)
          .join("\n");
        try {
          const res = await ctx.agent.spawnTask(
            [
              "Desinstale AGORA, de verdade, as skills custom abaixo: o dono confirmou a desinstalação no app Ghost Toolbox. NÃO peça aprovação dele de novo e NÃO pare para confirmar — execute até o fim.",
              "",
              "Jobs (um por skill):",
              list,
              "",
              "Para CADA job, nesta ordem, reportando pela ação reportJobResult do app (Space ghost-toolbox-awesome-skills):",
              "1. Ao começar: reportJobResult { jobId, status: \"installing\", step: \"removendo\", progress: 50 }.",
              "2. Remova SOMENTE a pasta nomeada em ~/workspace/custom-skills/<pasta>/. Nunca remova nada de /opt/muse/skills/ (skills de sistema) nem qualquer outra pasta.",
              "3. Ao concluir a remoção: reportJobResult { jobId, status: \"removed\", progress: 100 }.",
              "Se a remoção falhar: reportJobResult { jobId, status: \"failed\", note: \"<o que falhou>\", progress: 100 } e siga para o próximo job.",
            ].join("\n"),
            {
              expectsAction: "reportJobResult",
              dedupeKey: `uninstall:${queued.map((q) => q.jobId).join(",")}`,
            },
          );
          taskStarted = res.ok;
          if (res.ok) {
            for (const q of queued) {
              await db
                .update(schema.jobs)
                .set({ taskId: res.taskId, updatedAt: new Date() })
                .where(eq(schema.jobs.id, q.jobId));
            }
          } else {
            for (const q of queued) {
              await db
                .update(schema.jobs)
                .set({
                  status: "failed",
                  progress: 100,
                  step: null,
                  note: "Não foi possível iniciar a remoção automática agora. Tente desinstalar de novo.",
                  updatedAt: new Date(),
                })
                .where(eq(schema.jobs.id, q.jobId));
              await db
                .update(schema.installedSkills)
                .set({
                  uninstallStatus: "failed",
                  uninstallNote:
                    "Não foi possível iniciar a remoção automática agora.",
                })
                .where(eq(schema.installedSkills.folder, q.folder));
            }
          }
        } catch {
          taskStarted = false;
        }
      }

      ctx.invalidateQueries();
      return { queued, skipped, taskStarted };
    },
  }),

  listJobs: defineAction({
    description:
      "Lista os trabalhos recentes de instalação/desinstalação com status, etapa e progresso real reportado.",
    request: z.object({ limit: z.number().int().min(1).max(60).default(30) }),
    response: z.object({ jobs: z.array(jobItem) }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.jobs)
        .orderBy(desc(schema.jobs.id))
        .limit(args.limit);
      // Um item por skill, o mais recente (mesma dedupe do painel).
      return { jobs: await serializeJobs(ctx, dedupeJobsBySkill(rows)) };
    },
  }),

  listInstallPanel: defineAction({
    description:
      "Painel de instalações ao vivo: TODOS os trabalhos ativos (instalando agora + na fila, sem corte de janela e um por skill — é ele que alimenta o botão “N instalando” do cabeçalho), o progresso geral real, a posição de cada job na fila, os últimos trabalhos concluídos/bloqueados/falhos com o motivo e a LISTA dos bloqueados aguardando autorização (authorizable, pela regra única authorizeSkipReason — authorizableCount é o tamanho dessa lista e é exatamente o conjunto que o authorizeAll autoriza).",
    request: z.object({
      finishedLimit: z.number().int().min(0).max(60).default(20),
    }),
    response: z.object({
      activeCount: z.number(),
      installingCount: z.number(),
      queuedCount: z.number(),
      overallProgress: z.number().nullable(),
      authorizableCount: z.number(),
      active: z.array(jobItem),
      finished: z.array(jobItem),
      // Os jobs bloqueados que AGUARDAM autorização agora, já com a regra
      // única aplicada (authorizeSkipReason via serializeJobs): é esta
      // lista que o painel mostra com nome, motivo e botão individual —
      // e é exatamente o conjunto que o authorizeAll autoriza.
      // authorizableCount === authorizable.length, sempre.
      authorizable: z.array(jobItem),
    }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      // Sem a janela de "últimos 30" do listJobs: o painel mostra TODOS os
      // ativos (o cabeçalho contava 28 instalando e o painel antigo, preso
      // à janela dos 30 jobs mais recentes, só achava 6 deles).
      const activeRowsRaw = await db
        .select()
        .from(schema.jobs)
        .where(inArray(schema.jobs.status, ["queued", "installing"]))
        .orderBy(desc(schema.jobs.id))
        .limit(500);
      // Um item por skill: tentativas duplicadas da mesma skill (ex.:
      // autorização individual + "Autorizar todas") mostravam a mesma
      // skill 2x na lista — fica só o job mais recente de cada uma.
      const activeRows = dedupeJobsBySkill(activeRowsRaw);
      const finishedRowsRaw =
        args.finishedLimit > 0
          ? await db
              .select()
              .from(schema.jobs)
              .where(inArray(schema.jobs.status, ["done", "blocked", "failed"]))
              .orderBy(desc(schema.jobs.id))
              .limit(args.finishedLimit)
          : [];
      const finishedRows = dedupeJobsBySkill(finishedRowsRaw);
      const withProgress = activeRows
        .map((r) => effectiveProgress(r))
        .filter((p): p is number => p != null);
      const overallProgress =
        withProgress.length > 0
          ? Math.round(
              withProgress.reduce((sum, p) => sum + p, 0) / withProgress.length,
            )
          : null;
      // Aguardando autorização: TODOS os jobs bloqueados/falhos ainda não
      // autorizados (não só a janela de recentes), um por skill, filtrados
      // pela MESMA regra única do authorizeAll (o canAuthorize da
      // serialização, que usa authorizeSkipReason). A lista vai na
      // resposta — o painel mostra nome, motivo e botão de cada um, em
      // vez de só um número que o dono não conseguia alcançar.
      const blockedRowsRaw = await db
        .select()
        .from(schema.jobs)
        .where(
          and(
            inArray(schema.jobs.status, ["blocked", "failed"]),
            isNull(schema.jobs.authorizedAt),
          ),
        )
        .orderBy(desc(schema.jobs.id))
        .limit(500);
      const blockedSerialized = await serializeJobs(
        ctx,
        dedupeJobsBySkill(blockedRowsRaw),
      );
      const authorizable = blockedSerialized.filter((j) => j.canAuthorize);
      // Posição na fila dos que aguardam: ordem de criação (job mais
      // antigo = 1º). "Aguardando" não ganha % inventada — ganha o lugar
      // na fila, para não parecer travado.
      const active = await serializeJobs(ctx, activeRows);
      const queuedByAge = active
        .filter((j) => j.status === "queued")
        .sort((a, b) => a.id - b.id);
      const positionByJobId = new Map(
        queuedByAge.map((j, i) => [j.id, i + 1] as const),
      );
      for (const j of active) {
        j.queuePosition =
          j.status === "queued" ? (positionByJobId.get(j.id) ?? null) : null;
      }
      return {
        activeCount: activeRows.length,
        installingCount: activeRows.filter((r) => r.status === "installing")
          .length,
        queuedCount: activeRows.filter((r) => r.status === "queued").length,
        overallProgress,
        authorizableCount: authorizable.length,
        active,
        finished: await serializeJobs(ctx, finishedRows),
        authorizable,
      };
    },
  }),

  reportJobResult: defineAction({
    description:
      "A tarefa de instalação/desinstalação reporta o andamento real e o resultado de um job: etapa em andamento (installing, com step e progress), instalada, bloqueada com motivo, falha ou removida — atualizando catálogo e lista de instaladas.",
    request: z.object({
      jobId: z.number().int().positive(),
      status: z.enum(["installing", "installed", "blocked", "failed", "removed"]),
      folder: z.string().max(120).optional(),
      note: z.string().max(600).optional(),
      step: z.string().max(60).optional(),
      progress: z.number().int().min(0).max(100).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const jobRows = await db
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, args.jobId))
        .limit(1);
      const job = jobRows[0];
      if (!job) throw new Error("Job não encontrado.");
      const now = new Date();
      const note = args.note ?? null;
      const reported = args.progress;
      const step = args.step ?? null;

      if (job.kind === "install") {
        if (args.status === "installing") {
          await db
            .update(schema.jobs)
            .set({
              status: "installing",
              note,
              step,
              progress: reported ?? job.progress,
              updatedAt: now,
            })
            .where(eq(schema.jobs.id, job.id));
        } else if (args.status === "installed") {
          const folder = args.folder ?? job.skillName;
          await db
            .update(schema.jobs)
            .set({ status: "done", folder, note, step: null, progress: 100, updatedAt: now })
            .where(eq(schema.jobs.id, job.id));
          if (job.catalogId != null) {
            await db
              .update(schema.catalogSkills)
              .set({ installed: true, installedFolder: folder })
              .where(eq(schema.catalogSkills.id, job.catalogId));
            // Outras entradas do catálogo com o mesmo nome também ganham o selo.
            await db
              .update(schema.catalogSkills)
              .set({ installed: true, installedFolder: folder })
              .where(eq(schema.catalogSkills.name, job.skillName));
          }
          const catRow =
            job.catalogId != null
              ? (
                  await db
                    .select()
                    .from(schema.catalogSkills)
                    .where(eq(schema.catalogSkills.id, job.catalogId))
                    .limit(1)
                )[0]
              : undefined;
          const existingInst = await db
            .select({ id: schema.installedSkills.id })
            .from(schema.installedSkills)
            .where(eq(schema.installedSkills.folder, folder))
            .limit(1);
          if (!existingInst[0]) {
            await db.insert(schema.installedSkills).values({
              folder,
              category: catRow?.category ?? "outras",
              description: catRow?.description ?? "",
              source: "awesome",
              catalogName: job.skillName,
              caveat: null,
              mode: "manual",
            });
          }
        } else if (args.status === "blocked" || args.status === "failed") {
          await db
            .update(schema.jobs)
            .set({ status: args.status, note, step: null, progress: 100, updatedAt: now })
            .where(eq(schema.jobs.id, job.id));
        } else {
          throw new Error("Status inválido para um job de instalação.");
        }
      } else {
        // uninstall
        const folder = job.folder ?? args.folder;
        if (!folder) throw new Error("Job de desinstalação sem pasta.");
        if (args.status === "removed") {
          await db
            .update(schema.jobs)
            .set({ status: "done", note, step: null, progress: 100, updatedAt: now })
            .where(eq(schema.jobs.id, job.id));
          await db
            .delete(schema.installedSkills)
            .where(eq(schema.installedSkills.folder, folder));
          await db
            .update(schema.catalogSkills)
            .set({ installed: false, installedFolder: null })
            .where(eq(schema.catalogSkills.installedFolder, folder));
        } else if (args.status === "failed") {
          await db
            .update(schema.jobs)
            .set({ status: "failed", note, step: null, progress: 100, updatedAt: now })
            .where(eq(schema.jobs.id, job.id));
          await db
            .update(schema.installedSkills)
            .set({ uninstallStatus: "failed", uninstallNote: note })
            .where(eq(schema.installedSkills.folder, folder));
        } else if (args.status === "installing") {
          await db
            .update(schema.jobs)
            .set({
              status: "installing",
              note,
              step,
              progress: reported ?? job.progress,
              updatedAt: now,
            })
            .where(eq(schema.jobs.id, job.id));
          await db
            .update(schema.installedSkills)
            .set({ uninstallStatus: "removing" })
            .where(eq(schema.installedSkills.folder, folder));
        } else {
          throw new Error("Status inválido para um job de desinstalação.");
        }
      }

      // Fila de instalação por categoria: se este job é de um item da
      // fila, o item fecha com o mesmo resultado — travamento na
      // verificação de segurança vira "blocked_security" (ganha o botão
      // Autorizar e instalar pelo job); os demais bloqueios do lote
      // (jailbreak, pasta ocupada) contam como falha com o motivo — e o
      // próximo lote é disparado. Reportes intermediários ("installing")
      // não mexem no item.
      if (job.kind === "install" && args.status !== "installing") {
        const catItems = await db
          .select()
          .from(schema.categoryInstallItems)
          .where(eq(schema.categoryInstallItems.jobId, job.id))
          .limit(1);
        const catItem = catItems[0];
        if (catItem && catItem.status === "active") {
          let itemStatus:
            | "done"
            | "blocked_security"
            | "failed"
            | null = null;
          if (args.status === "installed") itemStatus = "done";
          else if (args.status === "blocked") {
            itemStatus = isExecutionRiskBlock(note)
              ? "blocked_security"
              : "failed";
          } else if (args.status === "failed") itemStatus = "failed";
          if (itemStatus) {
            await db
              .update(schema.categoryInstallItems)
              .set({
                status: itemStatus,
                note: note ?? catItem.note,
                updatedAt: now,
              })
              .where(eq(schema.categoryInstallItems.id, catItem.id));
            await advanceCategoryRun(ctx, catItem.runId);
          }
        }
      }

      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
