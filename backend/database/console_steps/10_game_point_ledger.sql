CREATE TABLE IF NOT EXISTS game_point_ledger (
    ledger_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    delta BIGINT NOT NULL,
    balance_before INT UNSIGNED NOT NULL,
    balance_after INT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (ledger_id),
    UNIQUE KEY uq_ledger_operation (operation_id),
    KEY idx_ledger_player (player_id, created_at, ledger_id),
    CONSTRAINT fk_ledger_operation FOREIGN KEY (operation_id)
        REFERENCES game_operations (operation_id),
    CONSTRAINT fk_ledger_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT chk_ledger_delta CHECK (delta <> 0),
    CONSTRAINT chk_ledger_balance CHECK (
        CAST(balance_before AS SIGNED) + delta = CAST(balance_after AS SIGNED)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
