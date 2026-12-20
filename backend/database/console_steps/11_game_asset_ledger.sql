CREATE TABLE IF NOT EXISTS game_asset_ledger (
    ledger_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    reason VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    changes_json JSON NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (ledger_id),
    UNIQUE KEY uq_asset_ledger_operation (operation_id),
    UNIQUE KEY uq_asset_ledger_request (player_id, request_key),
    KEY idx_asset_ledger_player (player_id, ledger_id),
    CONSTRAINT fk_asset_ledger_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
