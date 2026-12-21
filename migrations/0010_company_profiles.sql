-- The company profile (SPEC-company §9, T27): one row per company. ID numbers and bank accounts are
-- encrypted in the app before they reach these columns (DB-3).
CREATE TABLE `company_profiles` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`street` varchar(100),
	`street2` varchar(100),
	`postal_code` varchar(10),
	`city` varchar(60),
	`payment_terms_days` int NOT NULL,
	`privacy_contact` varchar(254),
	`quote_numbering` varchar(30) NOT NULL,
	`invoice_numbering` varchar(30) NOT NULL,
	`tax_number` varchar(255),
	`vat_number` varchar(255),
	`small_business_exempt` boolean NOT NULL,
	`f_skatt` boolean NOT NULL,
	`state` enum('BW','BY','BE','BB','HB','HH','HE','MV','NI','NW','RP','SL','SN','ST','SH','TH'),
	`legal_form` enum('sole-trader','gbr','gmbh','ug','other'),
	`seat` varchar(60),
	`register_court` varchar(100),
	`register_number` varchar(40),
	`directors` text NOT NULL,
	`supervisory_chair` varchar(100),
	`bankgiro` varchar(255),
	`plusgiro` varchar(255),
	`iban` varchar(255),
	`bic` varchar(11),
	`logo_file` varchar(64),
	`logo_type` enum('png','jpeg'),
	`logo_hash` varchar(64),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `company_profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `company_profiles_company_unique` UNIQUE(`company_id`)
);
--> statement-breakpoint
ALTER TABLE `company_profiles` ADD CONSTRAINT `company_profiles_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;