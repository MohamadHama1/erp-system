CREATE TABLE `customer_notes` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`customer_id` varchar(36) NOT NULL,
	`author_user_id` varchar(36),
	`body` varchar(2000) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`edited_at` datetime(3),
	CONSTRAINT `customer_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_author_user_id_users_id_fk` FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customer_notes_customer_idx` ON `customer_notes` (`customer_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `customer_notes_company_idx` ON `customer_notes` (`company_id`,`author_user_id`);