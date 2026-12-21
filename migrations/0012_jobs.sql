CREATE TABLE `job_runs` (
	`id` varchar(36) NOT NULL,
	`name` varchar(40) NOT NULL,
	`started_at` datetime(3) NOT NULL,
	`finished_at` datetime(3),
	`outcome` enum('running','succeeded','failed') NOT NULL,
	`steps` json NOT NULL,
	CONSTRAINT `job_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `job_runs_name_started_at_idx` ON `job_runs` (`name`,`started_at`);