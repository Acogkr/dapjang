CREATE TABLE `style_analyses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`target` text NOT NULL,
	`relationship` text DEFAULT '' NOT NULL,
	`report_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `style_analyses_user_created` ON `style_analyses` (`user_id`,`created_at`);