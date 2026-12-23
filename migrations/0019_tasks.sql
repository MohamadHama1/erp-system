CREATE TABLE `tasks` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`project_id` varchar(36),
	`title` varchar(200) NOT NULL,
	`description` varchar(5000),
	`assignee_user_id` varchar(36),
	`due_on` date,
	`priority` enum('low','normal','high','urgent') NOT NULL,
	`status` enum('todo','in_progress','done') NOT NULL,
	`done_at` datetime(3),
	`created_by` varchar(36),
	`updated_by` varchar(36),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignee_user_id_users_id_fk` FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `tasks_company_idx` ON `tasks` (`company_id`,`status`,`due_on`);--> statement-breakpoint
CREATE INDEX `tasks_assignee_idx` ON `tasks` (`company_id`,`assignee_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `tasks_project_idx` ON `tasks` (`company_id`,`project_id`,`status`);