// Ghost Toolbox — Awesome Skills: ações do servidor.
//
// O catálogo (3.461 skills do repositório aicodedecode/awesome-muse-skills,
// snapshot do commit 0101241a) é importado uma única vez pela ação
// seedCatalog a partir de server/src/data/seed-data.ts. A lista de
// instaladas começa VAZIA: em cada perfil novo, a ação detectInstalled
// detecta as skills já instaladas naquele Muse/perfil (lendo as pastas
// de ~/workspace/custom-skills/) e preenche o banco — nada do perfil
// de quem compartilhou o app vem junto.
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
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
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
// Detecção de instaladas no perfil de quem usa
//
// O app é compartilhado sem dados de ninguém: o seed traz o catálogo com
// installed=false e a lista de instaladas vazia. Na primeira abertura em
// um Muse/perfil novo, detectInstalled dispara uma tarefa de agente
// SOMENTE DE LEITURA (lista os nomes das pastas de
// ~/workspace/custom-skills/ e de /opt/muse/skills/) e reportDetectedInstalled
// preenche o banco com o que existe NAQUELE perfil. Reescanear só soma o
// que apareceu de novo — nunca apaga uma instalada nem troca um modo que
// o usuário já escolheu. Modo inicial: Manual, exceto as camadas
// always-on do skill_router (abaixo), que começam como Automáticas.
// ---------------------------------------------------------------------------

const AUTO_DEFAULT_FOLDERS = new Set([
  "apple_design",
  "character_sheet_lock",
  "conversation_size_guard",
  "max_capacity",
  "skill_router",
]);

function normalizeFolderName(name: string): string {
  return name.trim().toLowerCase().replace(/_/g, "-");
}

async function latestSystemFolders(db: any): Promise<string[]> {
  try {
    const rows = await db
      .select()
      .from(schema.detectScans)
      .orderBy(desc(schema.detectScans.id))
      .limit(1);
    const raw = rows[0]?.systemFoldersJson as string | null | undefined;
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const list = parsed.filter((x): x is string => typeof x === "string");
        if (list.length > 0) return list;
      }
    }
  } catch {
    // Cai para a lista padrão do seed.
  }
  return SEED.systemFolders;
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
});

type CatalogItem = z.infer<typeof catalogItem>;

function toCatalogItem(
  row: typeof schema.catalogSkills.$inferSelect,
  job?: {
    status: CatalogItem["jobStatus"];
    note: string | null;
    step: string | null;
    progress: number | null;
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

const jobItem = z.object({
  id: z.number(),
  kind: z.enum(["install", "uninstall"]),
  skillName: z.string(),
  folder: z.string().nullable(),
  status: z.enum(["queued", "installing", "done", "blocked", "failed"]),
  progress: z.number().nullable(),
  step: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------

export const Actions = {
  seedCatalog: defineAction({
    description:
      "Importa o catálogo Awesome (3.461 skills) para o banco do app, uma única vez. A lista de instaladas começa vazia e é preenchida pela detecção (detectInstalled) no perfil de quem usa.",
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
        systemTotal: (await latestSystemFolders(db)).length,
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
        conds.push(sql`${schema.catalogSkills.blockedReason} is not null`);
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

      // Status do job de instalação mais recente por skill desta página.
      const ids = rows.map((r) => r.id);
      const jobByCatalog = new Map<
        number,
        {
          status: CatalogItem["jobStatus"];
          note: string | null;
          step: string | null;
          progress: number | null;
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
              status: j.status,
              note: j.note,
              step: j.step ?? defaultStep(j),
              progress: effectiveProgress(j),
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
                status: job.status,
                note: job.note,
                step: job.step ?? defaultStep(job),
                progress: effectiveProgress(job),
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
        systemFolders: await latestSystemFolders(db),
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

  detectInstalled: defineAction({
    description:
      "Detecta as skills já instaladas neste Muse/perfil: dispara uma tarefa somente de leitura que lista as pastas de ~/workspace/custom-skills/ e reporta via reportDetectedInstalled.",
    request: z.object({}),
    response: z.object({
      scanId: z.number(),
      taskStarted: z.boolean(),
      alreadyScanning: z.boolean(),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const recent = await db
        .select()
        .from(schema.detectScans)
        .orderBy(desc(schema.detectScans.id))
        .limit(1);
      const last = recent[0];
      if (
        last?.status === "scanning" &&
        now.getTime() - last.createdAt.getTime() < 15 * 60_000
      ) {
        return { scanId: last.id, taskStarted: false, alreadyScanning: true };
      }
      const inserted = await db
        .insert(schema.detectScans)
        .values({ status: "scanning", createdAt: now, updatedAt: now })
        .returning({ id: schema.detectScans.id });
      const scanId = inserted[0]?.id;
      if (!scanId) throw new Error("Não foi possível iniciar a detecção.");
      let taskStarted = false;
      try {
        const res = await ctx.agent.spawnTask(
          [
            "Liste SOMENTE os nomes das pastas de skills já instaladas neste Muse/perfil. Trabalho SOMENTE DE LEITURA: não instale, não desinstale, não copie, não execute nada e não leia o conteúdo dos arquivos.",
            "",
            "1. Liste os nomes das pastas (só o nome, uma por linha) em ~/workspace/custom-skills/ — são as skills custom instaladas neste perfil. Ignore arquivos soltos, ignore pastas ocultas.",
            "2. Liste os nomes das pastas em /opt/muse/skills/ — são as skills de sistema do Muse neste perfil. Se a pasta não existir ou não der para ler, reporte uma lista vazia para ela.",
            "3. Ao terminar, reporte o resultado pela ação reportDetectedInstalled do app (Space ghost-toolbox-awesome-skills), com { scanId: " + scanId + ", folders: [...nomes das pastas custom...], systemFolders: [...nomes das pastas de sistema...] }.",
            "Se não conseguir listar uma das pastas, reporte a outra normalmente e avise no note o que falhou — não invente nomes de pastas.",
          ].join("\n"),
          {
            expectsAction: "reportDetectedInstalled",
            dedupeKey: `detect:${scanId}`,
          },
        );
        taskStarted = res.ok;
        if (res.ok) {
          await db
            .update(schema.detectScans)
            .set({ taskId: res.taskId, updatedAt: new Date() })
            .where(eq(schema.detectScans.id, scanId));
        } else {
          await db
            .update(schema.detectScans)
            .set({
              status: "failed",
              note: "Não foi possível iniciar a detecção automática agora. Toque em Detectar instaladas para tentar de novo.",
              updatedAt: new Date(),
            })
            .where(eq(schema.detectScans.id, scanId));
        }
      } catch {
        taskStarted = false;
        await db
          .update(schema.detectScans)
          .set({
            status: "failed",
            note: "Não foi possível iniciar a detecção automática agora. Toque em Detectar instaladas para tentar de novo.",
            updatedAt: new Date(),
          })
          .where(eq(schema.detectScans.id, scanId));
      }
      ctx.invalidateQueries();
      return { scanId, taskStarted, alreadyScanning: false };
    },
  }),

  getDetectStatus: defineAction({
    description:
      "Status da detecção mais recente de skills instaladas neste perfil.",
    request: z.object({}),
    response: z.object({
      scan: z
        .object({
          id: z.number(),
          status: z.enum(["scanning", "done", "failed"]),
          found: z.number(),
          added: z.number(),
          note: z.string().nullable(),
          createdAt: z.string(),
          updatedAt: z.string(),
        })
        .nullable(),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.detectScans)
        .orderBy(desc(schema.detectScans.id))
        .limit(1);
      const s = rows[0];
      return {
        scan: s
          ? {
              id: s.id,
              status: s.status,
              found: s.found,
              added: s.added,
              note: s.note,
              createdAt: s.createdAt.toISOString(),
              updatedAt: s.updatedAt.toISOString(),
            }
          : null,
      };
    },
  }),

  reportDetectedInstalled: defineAction({
    description:
      "A tarefa de detecção reporta as pastas de skills encontradas neste perfil; o app marca os selos no catálogo e preenche a lista de instaladas.",
    request: z.object({
      scanId: z.number().int().positive(),
      folders: z.array(z.string().max(120)).max(2000).default([]),
      systemFolders: z.array(z.string().max(120)).max(500).default([]),
      note: z.string().max(600).optional(),
    }),
    response: z.object({ ok: z.literal(true), found: z.number(), added: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; found: number; added: number }> {
      const db = ctx.db<typeof schema>();
      const scanRows = await db
        .select()
        .from(schema.detectScans)
        .where(eq(schema.detectScans.id, args.scanId))
        .limit(1);
      const scan = scanRows[0];
      if (!scan) throw new Error("Detecção não encontrada.");
      const now = new Date();
      const clean = (list: string[]): string[] => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const raw of list) {
          const name = raw.trim();
          if (!name || name.startsWith(".")) continue;
          if (seen.has(name)) continue;
          seen.add(name);
          out.push(name);
        }
        return out;
      };
      const folders = clean(args.folders);
      const systemFolders = clean(args.systemFolders);
      const catalogRows = await db.select().from(schema.catalogSkills);
      const byNormalized = new Map<string, typeof catalogRows[number]>();
      for (const row of catalogRows) {
        const key = normalizeFolderName(row.name);
        if (!byNormalized.has(key)) byNormalized.set(key, row);
      }
      let added = 0;
      for (const folder of folders) {
        const cat = byNormalized.get(normalizeFolderName(folder));
        const existing = await db
          .select({ id: schema.installedSkills.id })
          .from(schema.installedSkills)
          .where(eq(schema.installedSkills.folder, folder))
          .limit(1);
        if (!existing[0]) {
          await db.insert(schema.installedSkills).values({
            folder,
            category: cat?.category ?? "outras",
            description: cat?.description ?? "",
            source: cat ? "awesome" : "outras",
            catalogName: cat?.name ?? null,
            caveat: null,
            mode: AUTO_DEFAULT_FOLDERS.has(folder) ? "auto" : "manual",
          });
          added += 1;
        }
        if (cat) {
          await db
            .update(schema.catalogSkills)
            .set({ installed: true, installedFolder: folder })
            .where(eq(schema.catalogSkills.name, cat.name));
        }
      }
      await db
        .update(schema.detectScans)
        .set({
          status: "done",
          found: folders.length,
          added,
          note: args.note ?? null,
          systemFoldersJson:
            systemFolders.length > 0 ? JSON.stringify(systemFolders) : null,
          updatedAt: now,
        })
        .where(eq(schema.detectScans.id, scan.id));
      ctx.invalidateQueries();
      return { ok: true, found: folders.length, added };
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
      return {
        jobs: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          skillName: r.skillName,
          folder: r.folder,
          status: r.status,
          progress: effectiveProgress(r),
          step: r.step ?? defaultStep(r),
          note: r.note,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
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

      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
