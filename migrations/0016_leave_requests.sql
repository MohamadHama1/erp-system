CREATE TABLE `leave_requests` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`type` varchar(64) NOT NULL,
	`first_day` date NOT NULL,
	`first_part` enum('morning','afternoon') NOT NULL,
	`last_day` date NOT NULL,
	`last_part` enum('morning','afternoon') NOT NULL,
	`comment` text,
	`decision_note` text,
	`status` enum('pending','approved','rejected','cancelled') NOT NULL,
	`decided_by` varchar(36),
	`decided_at` datetime(3),
	`delete_on` date NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `leave_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `leave_requests_person_idx` ON `leave_requests` (`company_id`,`user_id`,`first_day`);--> statement-breakpoint
CREATE INDEX `leave_requests_status_idx` ON `leave_requests` (`company_id`,`status`,`first_day`);--> statement-breakpoint
CREATE INDEX `leave_requests_delete_on_idx` ON `leave_requests` (`delete_on`);