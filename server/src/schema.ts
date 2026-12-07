// Ghost Toolbox — Awesome Skills: schema.
//
// catalog_skills: as 3.461 entradas do catálogo Awesome Muse (snapshot do
// commit 0101241a), importadas uma única vez pela ação seedCatalog.
// installed_skills: as skills custom instaladas em ~/workspace/custom-skills/
// (detectadas no perfil de quem usa o app + as instaladas depois pelo app),
// cada uma com o modo Automática/Manual persistido.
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
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const detectScans = sqliteTable("detect_scans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status", { enum: ["scanning", "done", "failed"] })
    .notNull()
    .default("scanning"),
  found: integer("found").notNull().default(0),
  added: integer("added").notNull().default(0),
  note: text("note"),
  systemFoldersJson: text("system_folders_json"),
  taskId: text("task_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
