CREATE TABLE `retired_workspaces` (
	`slug_skeleton` varchar(40) NOT NULL,
	`free_from` datetime(3) NOT NULL,
	CONSTRAINT `retired_workspaces_slug_skeleton` PRIMARY KEY(`slug_skeleton`)
);
--> statement-breakpoint
ALTER TABLE `invitations` DROP FOREIGN KEY `invitations_invited_by_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `invitations` MODIFY COLUMN `invited_by` varchar(36);--> statement-breakpoint
CREATE INDEX `retired_workspaces_free_from_idx` ON `retired_workspaces` (`free_from`);--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_invited_by_users_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;