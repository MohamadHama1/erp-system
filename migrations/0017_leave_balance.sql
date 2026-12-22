CREATE TABLE `leave_adjustments` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`year_start` date NOT NULL,
	`half_days` smallint NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `leave_adjustments_id` PRIMARY KEY(`id`),
	CONSTRAINT `leave_adjustments_person_year_unique` UNIQUE(`company_id`,`user_id`,`year_start`)
);
--> statement-breakpoint
ALTER TABLE `company_profiles` ADD `municipal_days` varchar(255) DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `leave_adjustments` ADD CONSTRAINT `leave_adjustments_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leave_adjustments` ADD CONSTRAINT `leave_adjustments_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;