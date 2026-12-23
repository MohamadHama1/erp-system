CREATE TABLE `task_comments` (
	`id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`task_id` varchar(36) NOT NULL,
	`author_user_id` varchar(36),
	`body` varchar(2000) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`edited_at` datetime(3),
	CONSTRAINT `task_comments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `task_comments` ADD CONSTRAINT `task_comments_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `task_comments` ADD CONSTRAINT `task_comments_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `task_comments` ADD CONSTRAINT `task_comments_author_user_id_users_id_fk` FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `task_comments_task_idx` ON `task_comments` (`task_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `task_comments_company_idx` ON `task_comments` (`company_id`,`author_user_id`);