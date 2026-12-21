CREATE TABLE IF NOT EXISTS game_players (
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    status ENUM('active', 'blocked') NOT NULL DEFAULT 'active',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
    contact_phone VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
    contact_email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NULL,
    contact_version INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id),
    UNIQUE KEY uq_player_contact_phone (contact_phone),
    UNIQUE KEY uq_player_contact_email (contact_email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
