-- Game backend: points and inventory.
-- IMPORTANT: do NOT paste this complete file into the CloudBase SQL editor.
-- That execution path rejected multiple statements in the observed environment.
-- For the console, run 01_game_players.sql through 11_game_asset_ledger.sql
-- individually in console_steps/, then 11_verify.sql.
-- This combined file is for a SQL client that executes statements sequentially.
-- Target: MySQL 8.0.30 / CynosDB. Execute in the selected application database.
-- Creates 11 empty tables. Does not create users, grant points or delete data.
-- IF NOT EXISTS supports retry after partial DDL completion; it does NOT migrate
-- or validate an existing table. Stop on errors and inspect SHOW CREATE TABLE.
-- MySQL DDL auto-commits: this entire file is not one atomic transaction.
-- All application timestamps are UTC; backend connections must set UTC too.
-- Configure CloudBase client data permissions to "no access" for these tables.
-- Only trusted backend code may write them; never expose database credentials.
-- Use mysql2/promise on ONE connection per transaction. CloudBase model SDK
-- raw SQL calls do not support multi-statement business transactions.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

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

-- Identity is verified by the server. No plain passwords or tokens stored here.
-- issuer distinguishes providers AND app IDs, e.g. wechat:<appid>.
-- Use an immutable CloudBase auth UID as subject for web accounts.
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

CREATE TABLE IF NOT EXISTS game_point_accounts (
    player_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    balance INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (player_id),
    CONSTRAINT fk_account_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS game_items (
    item_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(1000) NOT NULL DEFAULT '',
    icon_url VARCHAR(1024) NOT NULL DEFAULT '',
    point_price INT UNSIGNED NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    max_per_exchange INT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (item_id),
    CONSTRAINT chk_item_price CHECK (point_price > 0),
    CONSTRAINT chk_item_limit CHECK (max_per_exchange > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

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

-- Rules are versioned. Backend must select the intended enabled version.
-- daily_cap is the total gameplay award cap per player per Asia/Shanghai day,
-- not a per-level allowance. Administratively granted points do not count.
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

-- Random server-generated session ID. Rule snapshot fixed at session start.
-- Backend must enforce one active session per player when awarding by duration.
-- A session is not proof of honest gameplay; validate the actual game result.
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

CREATE TABLE IF NOT EXISTS game_admins (
    admin_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    auth_uid VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    role ENUM('owner', 'operator', 'viewer') NOT NULL DEFAULT 'viewer',
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    per_grant_limit INT UNSIGNED NOT NULL DEFAULT 0,
    daily_grant_limit INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (admin_id),
    UNIQUE KEY uq_admin_auth (auth_uid),
    CONSTRAINT chk_admin_limits CHECK (daily_grant_limit >= per_grant_limit)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Durable operation receipt and idempotency record.
-- actor_id is derived from verified identity, NEVER trusted from request body.
-- request_hash = SHA-256 of canonical business parameters. Reject reuse of a
-- request key with different parameters. Retry returns the saved result_json.
-- Insert/update receipt, wallet, inventory and ledger within ONE transaction.
-- pending must never be committed: a failure rolls the whole transaction back.
-- Distinct keys for one session are additionally blocked by uq_operation_session.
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

-- Append-only ledger: no UPDATE/DELETE in the normal backend DB role.
-- Backend locks game_point_accounts before calculating reward limits or
-- updating balance; it also locks game_admins when enforcing grant limits.
-- Rewards: count today's game_reward operations under the wallet lock using
-- UTC boundaries corresponding to the Asia/Shanghai calendar day.
-- Ledger and operation agree on delta, player and balance: enforce in backend.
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

-- Each operation records all inventory changes in one append-only entry.
-- An asset operation may exist without a separate game_operations receipt.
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

-- Expected result: the 11 table names created above.
SELECT TABLE_NAME, ENGINE
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN (
    'game_players', 'game_player_identities', 'game_point_accounts',
    'game_items', 'game_inventory', 'game_reward_rules', 'game_sessions',
    'game_admins', 'game_operations', 'game_point_ledger', 'game_asset_ledger'
  )
ORDER BY TABLE_NAME;
