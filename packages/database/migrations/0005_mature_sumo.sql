CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`relationship` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`my_tone` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `people_user_updated` ON `people` (`user_id`,`updated_at`);--> statement-breakpoint
ALTER TABLE `conversations` ADD `person_id` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `thread_id` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `purpose` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `conversations` ADD `must_include` text DEFAULT '' NOT NULL;