CREATE TABLE IF NOT EXISTS game_inventory (
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    quantity INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (player_id, item_id),
    CONSTRAINT fk_inventory_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT fk_inventory_item FOREIGN KEY (item_id)
        REFERENCES game_items (item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
