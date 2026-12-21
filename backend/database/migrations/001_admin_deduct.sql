-- 仅用于已有 game_operations 且尚未支持积分扣除的 MySQL 8 库。
ALTER TABLE game_operations
    DROP CHECK chk_operation_kind,
    MODIFY COLUMN kind ENUM('game_reward', 'item_exchange', 'item_use', 'admin_grant', 'admin_deduct') NOT NULL,
    ADD CONSTRAINT chk_operation_kind CHECK (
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
    );
