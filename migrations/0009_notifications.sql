-- In-app notifications (SPEC-notifications §5, T26): IDs and enums only, labels resolved when shown.
-- Kept 90 days after the last update, and at most 500 per person.
CREATE TABLE `notifications` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`type` varchar(64) NOT NULL,
	`subject_kind` varchar(32) NOT NULL,
	`subject_id` varchar(36) NOT NULL,
	`actor_user_id` varchar(36),
	`count` int NOT NULL DEFAULT 1,
	`params` text NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`read_at` datetime(3),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `notifications_recipient_idx` ON `notifications` (`company_id`,`user_id`,`read_at`,`updated_at`);--> statement-breakpoint
CREATE INDEX `notifications_updated_at_idx` ON `notifications` (`updated_at`);