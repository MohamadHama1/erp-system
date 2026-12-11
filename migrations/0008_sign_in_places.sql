-- Where each Owner signs in from (SPEC-identity "T24: design", part 3): known devices, by the hash
-- of their cookie, and countries, so a new one can alert the Owner (LOG-3). Also the language each
-- person last used, for the alerts that others' actions send them.
CREATE TABLE `known_devices` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`last_seen_at` datetime(3) NOT NULL,
	CONSTRAINT `known_devices_id` PRIMARY KEY(`id`),
	CONSTRAINT `known_devices_user_token_unique` UNIQUE(`user_id`,`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `owner_countries` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`country` char(2) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`last_seen_at` datetime(3) NOT NULL,
	CONSTRAINT `owner_countries_id` PRIMARY KEY(`id`),
	CONSTRAINT `owner_countries_user_country_unique` UNIQUE(`user_id`,`country`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `email_language` enum('en','sv','de','ar') DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `known_devices` ADD CONSTRAINT `known_devices_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `owner_countries` ADD CONSTRAINT `owner_countries_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `known_devices_last_seen_idx` ON `known_devices` (`last_seen_at`);--> statement-breakpoint
CREATE INDEX `owner_countries_last_seen_idx` ON `owner_countries` (`last_seen_at`);