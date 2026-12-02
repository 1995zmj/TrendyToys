CREATE TABLE IF NOT EXISTS game_reward_rules (
    rule_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    version INT UNSIGNED NOT NULL,
    level_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    reward_points INT UNSIGNED NOT NULL,
    daily_cap INT UNSIGNED NOT NULL,
    min_duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    max_duration_seconds INT UNSIGNED NOT NULL DEFAULT 3600,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (rule_id, version),
    KEY idx_rule_level (level_id, enabled),
    CONSTRAINT chk_rule_version CHECK (version > 0),
    CONSTRAINT chk_rule_reward CHECK (reward_points > 0),
    CONSTRAINT chk_rule_cap CHECK (daily_cap >= reward_points),
    CONSTRAINT chk_rule_duration CHECK (
        max_duration_seconds > 0 AND
        max_duration_seconds >= min_duration_seconds
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
