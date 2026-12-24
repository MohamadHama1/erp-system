ALTER TABLE `invoices` ADD `pdf_file` varchar(40);--> statement-breakpoint
ALTER TABLE `invoices` ADD `pdf_sha256` varchar(64);--> statement-breakpoint
ALTER TABLE `quotes` ADD `pdf_file` varchar(40);--> statement-breakpoint
ALTER TABLE `quotes` ADD `pdf_sha256` varchar(64);--> statement-breakpoint
-- An issued invoice's PDF is made right after it's issued (SPEC-sales §9, T44). So the lock of 0022 lets
-- its file and checksum be written once, and refuses every change after that.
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
END;
