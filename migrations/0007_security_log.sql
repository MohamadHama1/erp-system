-- The security log (LOG-1…4, SPEC-identity §11 and "T24: design"). The two triggers at the end are
-- its lock (LOG-4, the owner's decision of 2026-12-11): the database refuses every update, and every
-- delete of an event younger than 90 days, whichever user asks. The app's own 90-day cleanup is the
-- only delete they let through. The app's database user has no TRIGGER or DROP right, so it can't
-- remove them or empty the table.
CREATE TABLE `security_events` (
	`id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`event` varchar(64) NOT NULL,
	`outcome` varchar(16) NOT NULL,
	`company_id` varchar(36),
	`user_id` varchar(36),
	`target_user_id` varchar(36),
	`ip` varchar(45) NOT NULL,
	`user_agent` varchar(200) NOT NULL,
	`request_id` varchar(36) NOT NULL,
	`method` varchar(10) NOT NULL,
	`path` varchar(200) NOT NULL,
	`details` text NOT NULL,
	CONSTRAINT `security_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `security_events_company_idx` ON `security_events` (`company_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `security_events_company_user_idx` ON `security_events` (`company_id`,`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `security_events_company_target_idx` ON `security_events` (`company_id`,`target_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `security_events_company_event_idx` ON `security_events` (`company_id`,`event`,`created_at`);--> statement-breakpoint
CREATE INDEX `security_events_created_at_idx` ON `security_events` (`created_at`);--> statement-breakpoint
CREATE TRIGGER `security_events_no_update` BEFORE UPDATE ON `security_events` FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'security_events is append-only (LOG-4)';--> statement-breakpoint
CREATE TRIGGER `security_events_keep_90_days` BEFORE DELETE ON `security_events` FOR EACH ROW
BEGIN
  IF OLD.`created_at` > UTC_TIMESTAMP(3) - INTERVAL 90 DAY THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'security events are kept for 90 days (LOG-4)';
  END IF;
END;
