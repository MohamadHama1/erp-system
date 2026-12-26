CREATE TABLE `expenses` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`spent_on` date NOT NULL,
	`supplier` varchar(200) NOT NULL,
	`description` varchar(500) NOT NULL,
	`amount` int NOT NULL,
	`vat_rate` int,
	`vat_amount` int,
	`paid_by` enum('company','person') NOT NULL,
	`paid_by_user_id` varchar(36),
	`status` enum('waiting','approved','rejected','cancelled') NOT NULL,
	`reason` varchar(300),
	`created_by` varchar(36),
	`decided_by` varchar(36),
	`decided_at` datetime(3),
	`cancelled_by` varchar(36),
	`cancelled_at` datetime(3),
	`repaid_on` date,
	`repaid_by` varchar(36),
	`receipt_file` varchar(40),
	`receipt_type` enum('jpeg','pdf'),
	`receipt_bytes` int,
	`receipt_sha256` char(64),
	`receipt_added_by` varchar(36),
	`receipt_added_at` datetime(3),
	`keep_until` date,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `expenses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_paid_by_user_id_users_id_fk` FOREIGN KEY (`paid_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_cancelled_by_users_id_fk` FOREIGN KEY (`cancelled_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_repaid_by_users_id_fk` FOREIGN KEY (`repaid_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_receipt_added_by_users_id_fk` FOREIGN KEY (`receipt_added_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `expenses_company_idx` ON `expenses` (`company_id`,`spent_on`);--> statement-breakpoint
CREATE INDEX `expenses_status_idx` ON `expenses` (`company_id`,`status`,`spent_on`);--> statement-breakpoint
CREATE INDEX `expenses_keep_until_idx` ON `expenses` (`keep_until`);