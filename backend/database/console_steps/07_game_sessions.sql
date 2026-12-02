CREATE TABLE IF NOT EXISTS game_sessions (
    session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    rule_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    rule_version INT UNSIGNED NOT NULL,
    rule_snapshot JSON NOT NULL,
    status ENUM('active', 'settled', 'rejected', 'expired') NOT NULL DEFAULT 'active',
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    settled_at DATETIME(3) NULL,
    awarded_points INT UNSIGNED NOT NULL DEFAULT 0,
    submitted_result JSON NULL,
    PRIMARY KEY (session_id),
    KEY idx_session_player (player_id, status, started_at),
    CONSTRAINT fk_session_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT fk_session_rule FOREIGN KEY (rule_id, rule_version)
        REFERENCES game_reward_rules (rule_id, version),
    CONSTRAINT chk_session_expiry CHECK (expires_at > started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
