DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE catalog_skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  origin TEXT NOT NULL,
  installed INTEGER NOT NULL DEFAULT 0,
  installed_folder TEXT,
  blocked_reason TEXT,
  needed_by TEXT,
  missing_deps TEXT
);
--> statement-breakpoint
CREATE INDEX catalog_skills_category_idx ON catalog_skills (category);
--> statement-breakpoint
CREATE INDEX catalog_skills_name_idx ON catalog_skills (name);
--> statement-breakpoint
CREATE TABLE installed_skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'outras',
  description TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'outras',
  catalog_name TEXT,
  caveat TEXT,
  mode TEXT NOT NULL DEFAULT 'manual',
  uninstall_status TEXT NOT NULL DEFAULT 'none',
  uninstall_note TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  folder TEXT,
  catalog_id INTEGER,
  status TEXT NOT NULL DEFAULT 'queued',
  note TEXT,
  task_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX jobs_status_idx ON jobs (status);
