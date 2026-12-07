ALTER TABLE jobs ADD COLUMN step TEXT;
--> statement-breakpoint
UPDATE jobs SET status = 'installing', step = 'instalando', progress = 0 WHERE status = 'reviewing';
