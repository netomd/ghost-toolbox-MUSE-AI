CREATE TABLE `category_install_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE TABLE `category_install_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer NOT NULL,
	`catalog_id` integer NOT NULL,
	`skill_name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`job_id` integer,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cat_items_run_idx` ON `category_install_items` (`run_id`);
--> statement-breakpoint
CREATE INDEX `cat_items_job_idx` ON `category_install_items` (`job_id`);
