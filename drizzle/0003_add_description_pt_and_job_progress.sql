ALTER TABLE catalog_skills ADD COLUMN description_pt TEXT;
--> statement-breakpoint
ALTER TABLE installed_skills ADD COLUMN description_pt TEXT;
--> statement-breakpoint
ALTER TABLE jobs ADD COLUMN progress INTEGER NOT NULL DEFAULT 0;
