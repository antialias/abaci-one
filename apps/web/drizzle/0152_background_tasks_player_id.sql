-- The student a task is about (worksheet parses), so the monthly scanning
-- allowance can be counted per student without reading `input` (the image)
ALTER TABLE `background_tasks` ADD COLUMN `player_id` text;
--> statement-breakpoint
CREATE INDEX `background_tasks_type_player_created_idx` ON `background_tasks` (`type`,`player_id`,`created_at`);
