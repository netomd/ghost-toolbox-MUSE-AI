CREATE TABLE `detection_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'never' NOT NULL,
	`detected_count` integer,
	`folders_scanned` integer,
	`outside_catalog_count` integer,
	`last_run_at` integer,
	`note` text
);
