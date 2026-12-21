-- 仅用于尚无联系方式字段的 game_players。已有玩家的手机号和邮箱均为空，版本从 0 开始。
ALTER TABLE game_players
    ADD COLUMN contact_phone VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD COLUMN contact_email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD COLUMN contact_version INT UNSIGNED NOT NULL DEFAULT 0,
    ADD UNIQUE KEY uq_player_contact_phone (contact_phone),
    ADD UNIQUE KEY uq_player_contact_email (contact_email);
