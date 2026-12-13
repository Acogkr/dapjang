ALTER TABLE `conversations` ADD `checked_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `conversations` ADD `checks_json` text DEFAULT '[]' NOT NULL;