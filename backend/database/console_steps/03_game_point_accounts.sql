CREATE TABLE IF NOT EXISTS game_point_accounts (
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    balance INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (player_id),
    CONSTRAINT fk_account_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
