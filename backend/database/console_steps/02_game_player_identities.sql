CREATE TABLE IF NOT EXISTS game_player_identities (
    issuer VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (issuer, subject),
    KEY idx_identity_player (player_id),
    CONSTRAINT fk_identity_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
