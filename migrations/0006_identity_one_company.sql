-- An account belongs to one company only (SPEC-identity §2, T23a). The unique key comes first: the
-- foreign key on user_id needs an index, so the old one can go only once the new one exists. A
-- database where an account is already in two companies stops here with a duplicate-key error.
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_user_unique` UNIQUE(`user_id`);--> statement-breakpoint
DROP INDEX `memberships_user_id_idx` ON `memberships`;
