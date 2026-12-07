ALTER TABLE `jobs` ADD COLUMN `authorized_at` integer;
--> statement-breakpoint
ALTER TABLE `jobs` ADD COLUMN `authorized_from_job_id` integer;
