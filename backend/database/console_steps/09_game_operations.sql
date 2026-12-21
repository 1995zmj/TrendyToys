CREATE TABLE IF NOT EXISTS game_operations (
    operation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_type ENUM('player', 'admin') NOT NULL,
    actor_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind ENUM('game_reward', 'item_exchange', 'item_use', 'admin_grant', 'admin_deduct') NOT NULL,
    session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
    quantity INT UNSIGNED NULL,
    unit_price INT UNSIGNED NULL,
    points_delta BIGINT NOT NULL DEFAULT 0,
    admin_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    reason VARCHAR(500) NOT NULL DEFAULT '',
    internal_note VARCHAR(500) NULL DEFAULT NULL,
    status ENUM('pending', 'completed') NOT NULL DEFAULT 'pending',
    result_json JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (operation_id),
    UNIQUE KEY uq_operation_request (actor_type, actor_id, request_key),
    UNIQUE KEY uq_operation_session (session_id),
    KEY idx_operation_player (player_id, created_at),
    KEY idx_operation_admin (admin_id, created_at),
    CONSTRAINT fk_operation_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT fk_operation_session FOREIGN KEY (session_id)
        REFERENCES game_sessions (session_id),
    CONSTRAINT fk_operation_item FOREIGN KEY (item_id)
        REFERENCES game_items (item_id),
    CONSTRAINT fk_operation_admin FOREIGN KEY (admin_id)
        REFERENCES game_admins (admin_id),
    CONSTRAINT chk_operation_kind CHECK (
        (kind = 'game_reward' AND actor_type = 'player' AND actor_id = player_id
            AND session_id IS NOT NULL AND item_id IS NULL AND admin_id IS NULL
            AND points_delta >= 0)
        OR (kind = 'item_exchange' AND actor_type = 'player' AND actor_id = player_id
            AND session_id IS NULL AND item_id IS NOT NULL AND admin_id IS NULL
            AND quantity IS NOT NULL AND quantity > 0
            AND unit_price IS NOT NULL AND unit_price > 0
            AND points_delta = -(CAST(quantity AS DECIMAL(20,0)) * unit_price))
        OR (kind = 'item_use' AND actor_type = 'player' AND actor_id = player_id
            AND session_id IS NULL AND item_id IS NOT NULL AND admin_id IS NULL
            AND quantity IS NOT NULL AND quantity > 0 AND points_delta = 0)
        OR (kind = 'admin_grant' AND actor_type = 'admin' AND actor_id = admin_id
            AND admin_id IS NOT NULL AND session_id IS NULL AND item_id IS NULL
            AND points_delta > 0 AND CHAR_LENGTH(TRIM(reason)) > 0)
        OR (kind = 'admin_deduct' AND actor_type = 'admin' AND actor_id = admin_id
            AND admin_id IS NOT NULL AND session_id IS NULL AND item_id IS NULL
            AND points_delta < 0 AND CHAR_LENGTH(TRIM(reason)) > 0)
    ),
    CONSTRAINT chk_operation_result CHECK (
        status <> 'completed' OR result_json IS NOT NULL
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
