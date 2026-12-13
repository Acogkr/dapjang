CREATE TABLE `text_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`original` text NOT NULL,
	`feeling` text DEFAULT '' NOT NULL,
	`tone` text DEFAULT '' NOT NULL,
	`result_text` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `text_revisions_user_created` ON `text_revisions` (`user_id`,`created_at`);