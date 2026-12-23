-- PostgreSQL 13+. Run as the schema owner in one transaction with a single target schema in search_path.
-- Reapplying this script preserves existing data and does not upgrade incompatible tables.

CREATE TABLE IF NOT EXISTS game_players (
    player_id VARCHAR(36) NOT NULL,
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    contact_phone VARCHAR(16) NULL,
    contact_email VARCHAR(254) NULL,
    contact_version BIGINT NOT NULL DEFAULT 0 CHECK (contact_version BETWEEN 0 AND 4294967295),
    PRIMARY KEY (player_id),
    CONSTRAINT uq_player_contact_phone UNIQUE (contact_phone),
    CONSTRAINT uq_player_contact_email UNIQUE (contact_email)
);

-- Identity is verified by the server. No plain passwords or tokens stored here.
-- issuer distinguishes providers AND app IDs, e.g. wechat:<appid>.
-- Only use immutable subjects verified by the issuing provider.
CREATE TABLE IF NOT EXISTS game_player_identities (
    issuer VARCHAR(128) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    player_id VARCHAR(36) NOT NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (issuer, subject),
    CONSTRAINT fk_identity_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
);
CREATE INDEX IF NOT EXISTS idx_identity_player ON game_player_identities (player_id);

CREATE TABLE IF NOT EXISTS game_point_accounts (
    player_id VARCHAR(36) NOT NULL,
    balance BIGINT NOT NULL DEFAULT 0 CHECK (balance BETWEEN 0 AND 4294967295),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (player_id),
    CONSTRAINT fk_account_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
);

CREATE TABLE IF NOT EXISTS game_items (
    item_id VARCHAR(64) NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(1000) NOT NULL DEFAULT '',
    icon_url VARCHAR(1024) NOT NULL DEFAULT '',
    point_price BIGINT NOT NULL CHECK (point_price BETWEEN 0 AND 4294967295),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    max_per_exchange BIGINT NOT NULL DEFAULT 1 CHECK (max_per_exchange BETWEEN 0 AND 4294967295),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (item_id),
    CONSTRAINT chk_item_price CHECK (point_price > 0),
    CONSTRAINT chk_item_limit CHECK (max_per_exchange > 0)
);

CREATE TABLE IF NOT EXISTS game_inventory (
    player_id VARCHAR(36) NOT NULL,
    item_id VARCHAR(64) NOT NULL,
    quantity BIGINT NOT NULL DEFAULT 0 CHECK (quantity BETWEEN 0 AND 4294967295),
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (player_id, item_id),
    CONSTRAINT fk_inventory_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT fk_inventory_item FOREIGN KEY (item_id)
        REFERENCES game_items (item_id)
);

-- Rules are versioned. Backend must select the intended enabled version.
-- daily_cap is the total gameplay award cap per player per Asia/Shanghai day,
-- not a per-level allowance. Administratively granted points do not count.
CREATE TABLE IF NOT EXISTS game_reward_rules (
    rule_id VARCHAR(64) NOT NULL,
    version BIGINT NOT NULL CHECK (version BETWEEN 0 AND 4294967295),
    level_id VARCHAR(64) NOT NULL,
    reward_points BIGINT NOT NULL CHECK (reward_points BETWEEN 0 AND 4294967295),
    daily_cap BIGINT NOT NULL CHECK (daily_cap BETWEEN 0 AND 4294967295),
    min_duration_seconds BIGINT NOT NULL DEFAULT 0 CHECK (min_duration_seconds BETWEEN 0 AND 4294967295),
    max_duration_seconds BIGINT NOT NULL DEFAULT 3600 CHECK (max_duration_seconds BETWEEN 0 AND 4294967295),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (rule_id, version),
    CONSTRAINT chk_rule_version CHECK (version > 0),
    CONSTRAINT chk_rule_reward CHECK (reward_points > 0),
    CONSTRAINT chk_rule_cap CHECK (daily_cap >= reward_points),
    CONSTRAINT chk_rule_duration CHECK (
        max_duration_seconds > 0 AND
        max_duration_seconds >= min_duration_seconds
    )
);
CREATE INDEX IF NOT EXISTS idx_rule_level ON game_reward_rules (level_id, enabled);

-- Random server-generated session ID. Rule snapshot fixed at session start.
-- Backend must enforce one active session per player when awarding by duration.
-- A session is not proof of honest gameplay; validate the actual game result.
CREATE TABLE IF NOT EXISTS game_sessions (
    session_id VARCHAR(36) NOT NULL,
    player_id VARCHAR(36) NOT NULL,
    rule_id VARCHAR(64) NOT NULL,
    rule_version BIGINT NOT NULL CHECK (rule_version BETWEEN 0 AND 4294967295),
    rule_snapshot JSONB NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled', 'rejected', 'expired')),
    started_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    expires_at TIMESTAMPTZ(3) NOT NULL,
    settled_at TIMESTAMPTZ(3) NULL,
    awarded_points BIGINT NOT NULL DEFAULT 0 CHECK (awarded_points BETWEEN 0 AND 4294967295),
    submitted_result JSONB NULL,
    PRIMARY KEY (session_id),
    CONSTRAINT fk_session_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT fk_session_rule FOREIGN KEY (rule_id, rule_version)
        REFERENCES game_reward_rules (rule_id, version),
    CONSTRAINT chk_session_expiry CHECK (expires_at > started_at)
);
CREATE INDEX IF NOT EXISTS idx_session_player ON game_sessions (player_id, status, started_at);

CREATE TABLE IF NOT EXISTS game_admins (
    admin_id VARCHAR(36) NOT NULL,
    auth_uid VARCHAR(255) NOT NULL,
    display_name VARCHAR(64) NOT NULL DEFAULT '',
    role VARCHAR(32) NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner', 'operator', 'viewer')),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    per_grant_limit BIGINT NOT NULL DEFAULT 0 CHECK (per_grant_limit BETWEEN 0 AND 4294967295),
    daily_grant_limit BIGINT NOT NULL DEFAULT 0 CHECK (daily_grant_limit BETWEEN 0 AND 4294967295),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (admin_id),
    CONSTRAINT uq_admin_auth UNIQUE (auth_uid),
    CONSTRAINT chk_admin_limits CHECK (daily_grant_limit >= per_grant_limit)
);

-- Durable operation receipt and idempotency record.
-- actor_id is derived from verified identity, NEVER trusted from request body.
-- request_hash = SHA-256 of canonical business parameters. Reject reuse of a
-- request key with different parameters. Retry returns the saved result_json.
-- Insert/update receipt, wallet, inventory and ledger within ONE transaction.
-- pending must never be committed: a failure rolls the whole transaction back.
-- Distinct keys for one session are additionally blocked by uq_operation_session.
CREATE TABLE IF NOT EXISTS game_operations (
    operation_id VARCHAR(36) NOT NULL,
    actor_type VARCHAR(32) NOT NULL CHECK (actor_type IN ('player', 'admin')),
    actor_id VARCHAR(36) NOT NULL,
    request_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    player_id VARCHAR(36) NOT NULL,
    kind VARCHAR(32) NOT NULL CONSTRAINT chk_operation_type CHECK (kind IN ('game_reward', 'item_exchange', 'item_use', 'admin_grant', 'admin_deduct')),
    session_id VARCHAR(36) NULL,
    item_id VARCHAR(64) NULL,
    quantity BIGINT NULL CHECK (quantity BETWEEN 0 AND 4294967295),
    unit_price BIGINT NULL CHECK (unit_price BETWEEN 0 AND 4294967295),
    points_delta BIGINT NOT NULL DEFAULT 0,
    admin_id VARCHAR(36) NULL,
    reason VARCHAR(500) NOT NULL DEFAULT '',
    internal_note VARCHAR(500) NULL DEFAULT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    result_json JSONB NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (operation_id),
    CONSTRAINT uq_operation_request UNIQUE (actor_type, actor_id, request_key),
    CONSTRAINT uq_operation_session UNIQUE (session_id),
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
            AND points_delta = -(quantity::numeric * unit_price))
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
);
CREATE INDEX IF NOT EXISTS idx_operation_player ON game_operations (player_id, created_at);
CREATE INDEX IF NOT EXISTS idx_operation_admin ON game_operations (admin_id, created_at);

-- Append-only ledger: no UPDATE/DELETE in the normal backend DB role.
-- Backend locks game_point_accounts before calculating reward limits or
-- updating balance; it also locks game_admins when enforcing grant limits.
-- Rewards: count today's game_reward operations under the wallet lock using
-- UTC boundaries corresponding to the Asia/Shanghai calendar day.
-- Ledger and operation agree on delta, player and balance: enforce in backend.
CREATE TABLE IF NOT EXISTS game_point_ledger (
    ledger_id BIGINT GENERATED ALWAYS AS IDENTITY,
    operation_id VARCHAR(36) NOT NULL,
    player_id VARCHAR(36) NOT NULL,
    delta BIGINT NOT NULL,
    balance_before BIGINT NOT NULL CHECK (balance_before BETWEEN 0 AND 4294967295),
    balance_after BIGINT NOT NULL CHECK (balance_after BETWEEN 0 AND 4294967295),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (ledger_id),
    CONSTRAINT uq_ledger_operation UNIQUE (operation_id),
    CONSTRAINT fk_ledger_operation FOREIGN KEY (operation_id)
        REFERENCES game_operations (operation_id),
    CONSTRAINT fk_ledger_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id),
    CONSTRAINT chk_ledger_delta CHECK (delta <> 0),
    CONSTRAINT chk_ledger_balance CHECK (
        balance_after - balance_before = delta
    )
);
CREATE INDEX IF NOT EXISTS idx_ledger_player ON game_point_ledger (player_id, created_at, ledger_id);
CREATE INDEX IF NOT EXISTS idx_ledger_history ON game_point_ledger (player_id, ledger_id);

-- Each operation records all inventory changes in one append-only entry.
-- An asset operation may exist without a separate game_operations receipt.
CREATE TABLE IF NOT EXISTS game_asset_ledger (
    ledger_id BIGINT GENERATED ALWAYS AS IDENTITY,
    operation_id VARCHAR(36) NOT NULL,
    player_id VARCHAR(36) NOT NULL,
    request_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    reason VARCHAR(64) NOT NULL,
    changes_json JSONB NOT NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (ledger_id),
    CONSTRAINT uq_asset_ledger_operation UNIQUE (operation_id),
    CONSTRAINT uq_asset_ledger_request UNIQUE (player_id, request_key),
    CONSTRAINT fk_asset_ledger_player FOREIGN KEY (player_id)
        REFERENCES game_players (player_id)
);
CREATE INDEX IF NOT EXISTS idx_asset_ledger_player ON game_asset_ledger (player_id, ledger_id);

-- The owner runs setup and seeds. Runtime logins receive policies and grants separately.
CREATE OR REPLACE FUNCTION game_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    NEW.updated_at := statement_timestamp();
    RETURN NEW;
END;
$$;

DO $setup$
DECLARE
    target text;
    client_role text;
    recipients text := 'PUBLIC';
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        recipients := recipients || format(', %I', client_role);
    END LOOP;
    FOREACH target IN ARRAY ARRAY[
        'game_players', 'game_player_identities', 'game_point_accounts', 'game_items',
        'game_inventory', 'game_reward_rules', 'game_sessions', 'game_admins',
        'game_operations', 'game_point_ledger', 'game_asset_ledger'
    ] LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %s', target, recipients);
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    END LOOP;
    EXECUTE format('REVOKE ALL ON SEQUENCE game_point_ledger_ledger_id_seq, game_asset_ledger_ledger_id_seq FROM %s', recipients);
    EXECUTE format('REVOKE ALL ON FUNCTION game_touch_updated_at() FROM %s', recipients);

    FOREACH target IN ARRAY ARRAY['game_players', 'game_point_accounts', 'game_items', 'game_inventory'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS game_updated_at ON %I', target);
        EXECUTE format('CREATE TRIGGER game_updated_at BEFORE UPDATE ON %I FOR EACH ROW
                        WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION game_touch_updated_at()', target);
    END LOOP;
END;
$setup$;
