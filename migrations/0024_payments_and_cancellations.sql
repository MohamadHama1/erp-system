-- Payments, and the invoices that cancel others (SPEC-sales §6, §13, T45). Every invoice there is so far
-- is a plain one, not paid.
ALTER TABLE `invoices` ADD `kind` enum('invoice','cancellation') DEFAULT 'invoice' NOT NULL;--> statement-breakpoint
ALTER TABLE `invoices` ADD `cancels_invoice_id` varchar(36);--> statement-breakpoint
ALTER TABLE `invoices` ADD `cancels_number` varchar(40);--> statement-breakpoint
ALTER TABLE `invoices` ADD `cancels_dated_on` date;--> statement-breakpoint
ALTER TABLE `invoices` ADD `paid_on` date;--> statement-breakpoint
ALTER TABLE `invoices` ADD `repaid_on` date;--> statement-breakpoint
ALTER TABLE `invoices` ADD `overdue_notified_at` datetime(3);--> statement-breakpoint
ALTER TABLE `invoices` ADD `paid_by` varchar(36);--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_cancels_unique` UNIQUE(`cancels_invoice_id`);--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_cancels_invoice_id_invoices_id_fk` FOREIGN KEY (`cancels_invoice_id`) REFERENCES `invoices`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_paid_by_users_id_fk` FOREIGN KEY (`paid_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The lock of 0022 and 0023, with what a cancellation prints of the invoice it cancels. The link to that
-- one can only be emptied, as the others can. When it was paid, who said so and when people were told
-- it's overdue isn't printed, so that can still change.
DROP TRIGGER `invoices_issued_stay`;--> statement-breakpoint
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
    AND (OLD.`pdf_file` IS NULL OR BINARY NEW.`pdf_file` <=> BINARY OLD.`pdf_file`)
    AND (OLD.`pdf_sha256` IS NULL OR BINARY NEW.`pdf_sha256` <=> BINARY OLD.`pdf_sha256`)
    AND BINARY NEW.`cancels_number` <=> BINARY OLD.`cancels_number`
    AND NEW.`cancels_dated_on` <=> OLD.`cancels_dated_on`
    AND NEW.`kind` <=> OLD.`kind`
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
    AND (NEW.`cancels_invoice_id` IS NULL OR NEW.`cancels_invoice_id` <=> OLD.`cancels_invoice_id`)
    AND (NEW.`created_by` IS NULL OR NEW.`created_by` <=> OLD.`created_by`)
    AND (NEW.`issued_by` IS NULL OR NEW.`issued_by` <=> OLD.`issued_by`)
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an issued invoice never changes (SPEC-sales §8)';
  END IF;
END;
