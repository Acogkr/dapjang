CREATE TABLE `judge_analyses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`raw_source` text DEFAULT '' NOT NULL,
	`relationship` text DEFAULT '' NOT NULL,
	`report_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `judge_analyses_user_created` ON `judge_analyses` (`user_id`,`created_at`);