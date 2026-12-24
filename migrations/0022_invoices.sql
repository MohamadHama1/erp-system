-- Invoices and their lines (SPEC-sales §5, §8, §13, T43), and whether a Swedish company is an
-- aktiebolag. The four triggers at the end are the lock on issued invoices: the database refuses every
-- change to what one prints and to its lines, whichever user asks. The links to the customer, the
-- quote and the staff can only be emptied, which is what deleting one of those does.
-- - Text is compared as bytes: the database's own comparison takes "a" and "A" for the same.
-- - An invoice can still be deleted, when its time is over or with the whole company. Its lines then
--   go through the foreign key, which starts no trigger.
CREATE TABLE `invoice_lines` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`position` int NOT NULL,
	`description` varchar(500) NOT NULL,
	`quantity` int NOT NULL,
	`unit` enum('piece','hour','day','week','month','km','m','m2','kg','litre','flat') NOT NULL,
	`unit_price` int NOT NULL,
	`vat_rate` enum('standard','reduced','reduced-low','food','exempt'),
	`exempt_reason` varchar(200),
	`basis_points` int,
	`net` bigint,
	CONSTRAINT `invoice_lines_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoice_lines_position_unique` UNIQUE(`invoice_id`,`position`)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`customer_id` varchar(36),
	`quote_id` varchar(36),
	`dated_on` date NOT NULL,
	`supply_from` date,
	`supply_to` date,
	`payment_terms_days` int NOT NULL,
	`due_on` date,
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
	`confirmed` enum('foreign-vat','e-invoice'),
	`keep_until` date,
	`created_by` varchar(36),
	`issued_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_number_unique` UNIQUE(`company_id`,`number`),
	CONSTRAINT `invoices_quote_unique` UNIQUE(`quote_id`)
);
--> statement-breakpoint
ALTER TABLE `company_profiles` ADD `aktiebolag` boolean;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_quote_id_quotes_id_fk` FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_issued_by_users_id_fk` FOREIGN KEY (`issued_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `invoice_lines_company_idx` ON `invoice_lines` (`company_id`);--> statement-breakpoint
CREATE INDEX `invoices_company_idx` ON `invoices` (`company_id`,`dated_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `invoices_due_idx` ON `invoices` (`company_id`,`due_on`,`dated_on`);--> statement-breakpoint
CREATE TRIGGER `invoices_issued_stay` BEFORE UPDATE ON `invoices` FOR EACH ROW
BEGIN
  IF OLD.`number` IS NOT NULL AND NOT (
    BINARY NEW.`number` <=> BINARY OLD.`number`
    AND BINARY NEW.`seller` <=> BINARY OLD.`seller`
    AND BINARY NEW.`buyer_name` <=> BINARY OLD.`buyer_name`
    AND BINARY NEW.`buyer_address` <=> BINARY OLD.`buyer_address`
    AND BINARY NEW.`notes` <=> BINARY OLD.`notes`
    AND BINARY NEW.`vat_per_rate` <=> BINARY OLD.`vat_per_rate`
    AND BINARY NEW.`reference` <=> BINARY OLD.`reference`
    AND BINARY NEW.`text` <=> BINARY OLD.`text`
    AND NEW.`id` <=> OLD.`id`
    AND NEW.`company_id` <=> OLD.`company_id`
    AND NEW.`dated_on` <=> OLD.`dated_on`
    AND NEW.`supply_from` <=> OLD.`supply_from`
    AND NEW.`supply_to` <=> OLD.`supply_to`
    AND NEW.`payment_terms_days` <=> OLD.`payment_terms_days`
    AND NEW.`due_on` <=> OLD.`due_on`
    AND NEW.`language` <=> OLD.`language`
    AND NEW.`small_business_exempt` <=> OLD.`small_business_exempt`
    AND NEW.`net` <=> OLD.`net`
    AND NEW.`vat` <=> OLD.`vat`
    AND NEW.`total` <=> OLD.`total`
    AND NEW.`confirmed` <=> OLD.`confirmed`
    AND NEW.`keep_until` <=> OLD.`keep_until`
    AND NEW.`created_at` <=> OLD.`created_at`
    AND (NEW.`customer_id` IS NULL OR NEW.`customer_id` <=> OLD.`customer_id`)
    AND (NEW.`quote_id` IS NULL OR NEW.`quote_id` <=> OLD.`quote_id`)
    AND (NEW.`created_by` IS NULL OR NEW.`created_by` <=> OLD.`created_by`)
    AND (NEW.`issued_by` IS NULL OR NEW.`issued_by` <=> OLD.`issued_by`)
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an issued invoice never changes (SPEC-sales §8)';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER `invoice_lines_issued_no_more` BEFORE INSERT ON `invoice_lines` FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM `invoices` WHERE `id` = NEW.`invoice_id` AND `number` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an issued invoice never changes (SPEC-sales §8)';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER `invoice_lines_issued_stay` BEFORE UPDATE ON `invoice_lines` FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM `invoices` WHERE (`id` = OLD.`invoice_id` OR `id` = NEW.`invoice_id`) AND `number` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an issued invoice never changes (SPEC-sales §8)';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER `invoice_lines_issued_no_fewer` BEFORE DELETE ON `invoice_lines` FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM `invoices` WHERE `id` = OLD.`invoice_id` AND `number` IS NOT NULL) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an issued invoice never changes (SPEC-sales §8)';
  END IF;
END;
