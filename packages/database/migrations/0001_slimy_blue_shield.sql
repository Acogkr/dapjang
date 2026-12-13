CREATE TABLE `temporary_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`pack_id` text NOT NULL,
	`credits` integer NOT NULL,
	`preview_amount` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `temporary_tickets_user_created` ON `temporary_tickets` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `temporary_credits` integer DEFAULT 0 NOT NULL;