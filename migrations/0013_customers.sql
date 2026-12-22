-- Customers and their tags (SPEC-customers §8, T32). VAT IDs are encrypted in the app before they
-- reach their column (DB-3). `tag_key` is compared byte by byte: "VIP" and "vip" have the same key.
CREATE TABLE `customer_tags` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`customer_id` varchar(36) NOT NULL,
	`tag` varchar(30) NOT NULL,
	`tag_key` varchar(90) character set utf8mb4 collate utf8mb4_bin NOT NULL,
	CONSTRAINT `customer_tags_id` PRIMARY KEY(`id`),
	CONSTRAINT `customer_tags_customer_unique` UNIQUE(`customer_id`,`tag_key`)
);
--> statement-breakpoint
CREATE TABLE `customers` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`kind` enum('person','company') NOT NULL,
	`name` varchar(100) NOT NULL,
	`contact_person` varchar(100),
	`email` varchar(254),
	`phone` varchar(30),
	`street` varchar(100),
	`street2` varchar(100),
	`postal_code` varchar(12),
	`city` varchar(60),
	`country` varchar(2) NOT NULL,
	`vat_id` varchar(255),
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `customers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `customer_tags` ADD CONSTRAINT `customer_tags_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_tags` ADD CONSTRAINT `customer_tags_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customers` ADD CONSTRAINT `customers_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customer_tags_company_idx` ON `customer_tags` (`company_id`,`tag_key`);--> statement-breakpoint
CREATE INDEX `customers_company_idx` ON `customers` (`company_id`,`archived_at`);