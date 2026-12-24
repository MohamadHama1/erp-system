CREATE TABLE `document_counters` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`kind` enum('quote','invoice') NOT NULL,
	`year` int NOT NULL,
	`last` int NOT NULL,
	CONSTRAINT `document_counters_id` PRIMARY KEY(`id`),
	CONSTRAINT `document_counters_series_unique` UNIQUE(`company_id`,`kind`,`year`)
);
--> statement-breakpoint
CREATE TABLE `quote_lines` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`quote_id` varchar(36) NOT NULL,
	`position` int NOT NULL,
	`description` varchar(500) NOT NULL,
	`quantity` int NOT NULL,
	`unit` enum('piece','hour','day','week','month','km','m','m2','kg','litre','flat') NOT NULL,
	`unit_price` int NOT NULL,
	`vat_rate` enum('standard','reduced','reduced-low','food','exempt'),
	`exempt_reason` varchar(200),
	`basis_points` int,
	`net` bigint,
	CONSTRAINT `quote_lines_id` PRIMARY KEY(`id`),
	CONSTRAINT `quote_lines_position_unique` UNIQUE(`quote_id`,`position`)
);
--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`status` enum('draft','sent','accepted','rejected') NOT NULL,
	`customer_id` varchar(36),
	`dated_on` date NOT NULL,
	`valid_until` date,
	`reference` varchar(100),
	`text` varchar(2000),
	`language` enum('en','sv','de') NOT NULL,
	`number` varchar(40),
	`seller` text,
	`buyer_name` varchar(100),
	`buyer_address` text,
	`notes` text,
	`small_business_exempt` boolean,
	`vat_per_rate` text,
	`net` bigint,
	`vat` bigint,
	`total` bigint,
	`answered_on` date,
	`keep_until` date,
	`created_by` varchar(36),
	`sent_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `quotes_id` PRIMARY KEY(`id`),
	CONSTRAINT `quotes_number_unique` UNIQUE(`company_id`,`number`)
);
--> statement-breakpoint
ALTER TABLE `document_counters` ADD CONSTRAINT `document_counters_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quote_lines` ADD CONSTRAINT `quote_lines_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quote_lines` ADD CONSTRAINT `quote_lines_quote_id_quotes_id_fk` FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotes` ADD CONSTRAINT `quotes_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotes` ADD CONSTRAINT `quotes_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotes` ADD CONSTRAINT `quotes_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `quotes` ADD CONSTRAINT `quotes_sent_by_users_id_fk` FOREIGN KEY (`sent_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `quote_lines_company_idx` ON `quote_lines` (`company_id`);--> statement-breakpoint
CREATE INDEX `quotes_company_idx` ON `quotes` (`company_id`,`dated_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `quotes_status_idx` ON `quotes` (`company_id`,`status`,`dated_on`);