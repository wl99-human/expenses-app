CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text,
	`color` text,
	`is_system` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE TABLE `category_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`pattern` text NOT NULL,
	`match_type` text DEFAULT 'contains' NOT NULL,
	`category_id` text NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_rules_pattern_type_uidx` ON `category_rules` (`pattern`,`match_type`);--> statement-breakpoint
CREATE INDEX `category_rules_priority_idx` ON `category_rules` (`priority`);--> statement-breakpoint
CREATE TABLE `review_items` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`source_message_id` text NOT NULL,
	`provider_id` text,
	`received_at` text NOT NULL,
	`subject` text NOT NULL,
	`body_text` text NOT NULL,
	`reason` text NOT NULL,
	`partial_json` text,
	`status` text NOT NULL,
	`resolved_transaction_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`resolved_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_items_source_msg_uidx` ON `review_items` (`source_id`,`source_message_id`);--> statement-breakpoint
CREATE INDEX `review_items_status_idx` ON `review_items` (`status`,`received_at`);--> statement-breakpoint
CREATE TABLE `sync_state` (
	`source_id` text PRIMARY KEY NOT NULL,
	`cursor` text,
	`status` text NOT NULL,
	`last_sync_at` text,
	`last_success_at` text,
	`last_error_code` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`source_message_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`provider_ref` text,
	`kind` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`counterparty` text NOT NULL,
	`occurred_at` text NOT NULL,
	`parser_version` text NOT NULL,
	`counts_toward_spend` integer NOT NULL,
	`is_excluded` integer DEFAULT false NOT NULL,
	`category_id` text,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_provider_ref_uidx` ON `transactions` (`provider_id`,`provider_ref`) WHERE "transactions"."provider_ref" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_source_msg_uidx` ON `transactions` (`source_id`,`source_message_id`);--> statement-breakpoint
CREATE INDEX `transactions_occurred_at_idx` ON `transactions` (`occurred_at`);