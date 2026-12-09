// Ghost Toolbox — Awesome Skills: schema.
//
// catalog_skills: as 3.461 entradas do catálogo Awesome Muse (snapshot do
// commit 0101241a), importadas uma única vez pela ação seedCatalog.
// installed_skills: as skills custom instaladas em ~/workspace/custom-skills/
// (snapshot inicial de 252) + as instaladas depois pelo app, cada uma com o
// modo Automática/Manual persistido.
// jobs: trabalhos de instalação/desinstalação com status, etapa e progresso
// real — cada clique do usuário vira uma linha aqui e dispara na hora uma
// tarefa de agente que faz o trabalho real e reporta cada etapa.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const catalogSkills = sqliteTable("catalog_skills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  descriptionPt: text("description_pt"),
  // Tradução só do trecho curto exibido no card da grade — a descrição
  // completa (description_pt) só é traduzida/buscada ao abrir o detalhe.
  descriptionExcerptPt: text("description_excerpt_pt"),
  origin: text("origin", { enum: ["original", "importada"] }).notNull(),
  installed: integer("installed", { mode: "boolean" }).notNull().default(false),
  installedFolder: text("installed_folder"),
  blockedReason: text("blocked_reason"),
  neededBy: text("needed_by"),
  missingDeps: text("missing_deps"), // JSON array de nomes, quando houver
  // Ocultada pelo dono: some da lista de instalar (busca e contadores
  // ignoram), sem desinstalar — continua instalada se já estava.
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
});

export const installedSkills = sqliteTable("installed_skills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  folder: text("folder").notNull().unique(),
  category: text("category").notNull().default("outras"),
  description: text("description").notNull().default(""),
  descriptionPt: text("description_pt"),
  descriptionExcerptPt: text("description_excerpt_pt"),
  source: text("source", { enum: ["awesome", "outras"] }).notNull().default("outras"),
  catalogName: text("catalog_name"),
  caveat: text("caveat"),
  mode: text("mode", { enum: ["auto", "manual"] }).notNull().default("manual"),
  uninstallStatus: text("uninstall_status", {
    enum: ["none", "queued", "removing", "failed"],
  })
    .notNull()
    .default("none"),
  uninstallNote: text("uninstall_note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Instalação de uma categoria inteira ("Instalar todas desta categoria"):
// cada clique do dono cria UMA run com um item por skill da categoria. A
// fila vive nestas duas tabelas — sobrevive a recarregar a página. Os itens
// avançam em lotes: cada lote vira jobs normais (tabela jobs) instalados
// pela mesma tarefa do instalar por card; quando um lote termina, o
// próximo é disparado. Itens pulados (já instalada, oculta, bloqueada de
// catálogo) já nascem terminais, com o motivo gravado.
export const categoryInstallRuns = sqliteTable("category_install_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category").notNull(),
  status: text("status", { enum: ["running", "done", "cancelled"] })
    .notNull()
    .default("running"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const categoryInstallItems = sqliteTable("category_install_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: integer("run_id").notNull(),
  catalogId: integer("catalog_id").notNull(),
  skillName: text("skill_name").notNull(),
  status: text("status", {
    enum: [
      "pending",
      "active",
      "done",
      "blocked_catalog",
      "blocked_security",
      "failed",
      "skipped_installed",
      "skipped_hidden",
      "cancelled",
    ],
  })
    .notNull()
    .default("pending"),
  jobId: integer("job_id"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Detecção de skills já instaladas (2026-12-08): linha única (id = 1) com
// o estado da varredura de ~/workspace/custom-skills/ — roda uma vez na
// primeira abertura do app num perfil e de novo quando o dono toca em
// "Detectar instaladas". A detecção só MARCA o que já existe no perfil
// (catálogo installed + installedFolder e linhas em installed_skills);
// nunca instala, desinstala ou baixa nada. O seed continua limpo: quem
// clona o app começa com status "never" e a detecção preenche o estado
// localmente, no perfil de quem abriu.
export const detectionState = sqliteTable("detection_state", {
  id: integer("id").primaryKey(),
  status: text("status", { enum: ["never", "running", "done", "failed"] })
    .notNull()
    .default("never"),
  // Skills do catálogo marcadas como instaladas na última detecção.
  detectedCount: integer("detected_count"),
  // Pastas com SKILL.md encontradas em ~/workspace/custom-skills/.
  foldersScanned: integer("folders_scanned"),
  // Dessas, quantas não têm entrada no catálogo (entram em Instaladas
  // como "outras" — ex.: as camadas always-on locais).
  outsideCatalogCount: integer("outside_catalog_count"),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  note: text("note"),
});

export const jobs = sqliteTable("jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["install", "uninstall"] }).notNull(),
  skillName: text("skill_name").notNull(),
  folder: text("folder"),
  catalogId: integer("catalog_id"),
  status: text("status", {
    enum: ["queued", "installing", "done", "blocked", "failed"],
  })
    .notNull()
    .default("queued"),
  note: text("note"),
  step: text("step"),
  progress: integer("progress").notNull().default(0),
  taskId: text("task_id"),
  // Autorização do dono registrada no app ("Autorizar e instalar"): quando
  // um job de instalação trava na verificação de segurança do sistema
  // (risco de execução), o dono pode autorizar ali mesmo — a data/hora fica
  // gravada aqui, no job bloqueado E no job da nova tentativa
  // (authorizedFromJobId aponta para o job bloqueado original).
  authorizedAt: integer("authorized_at", { mode: "timestamp_ms" }),
  authorizedFromJobId: integer("authorized_from_job_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
