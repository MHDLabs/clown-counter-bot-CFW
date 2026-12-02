DELETE FROM `bot_settings` WHERE `key` IN ('group_whitelist_enabled', 'group_whitelist_epoch') OR `key` LIKE 'group_whitelist_notice:%';--> statement-breakpoint
DROP TABLE `allowed_groups`;--> statement-breakpoint
ALTER TABLE `groups` DROP COLUMN `bot_member_status`;
