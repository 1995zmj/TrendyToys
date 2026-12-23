-- Run as owner after creating a dedicated, unprivileged login named game_app.
-- RLS permits the backend role to access all players. Table grants limit the operations.
DO $grant$
DECLARE
    target text;
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO game_app', current_schema());
    FOREACH target IN ARRAY ARRAY[
        'game_players', 'game_player_identities', 'game_point_accounts', 'game_items',
        'game_inventory', 'game_reward_rules', 'game_sessions', 'game_admins',
        'game_operations', 'game_point_ledger', 'game_asset_ledger'
    ] LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM game_app', target);
        EXECUTE format('DROP POLICY IF EXISTS game_app_access ON %I', target);
        EXECUTE format('CREATE POLICY game_app_access ON %I TO game_app USING (true) WITH CHECK (%s)',
                       target, CASE WHEN target = 'game_admins' THEN 'false' ELSE 'true' END);
    END LOOP;
END;
$grant$;

GRANT SELECT, INSERT, UPDATE ON game_players TO game_app;
GRANT SELECT, INSERT ON game_player_identities TO game_app;
GRANT SELECT, INSERT, UPDATE ON game_point_accounts TO game_app;
GRANT SELECT ON game_items TO game_app;
GRANT SELECT, INSERT, UPDATE ON game_inventory TO game_app;
GRANT SELECT ON game_reward_rules TO game_app;
GRANT SELECT, INSERT, UPDATE ON game_sessions TO game_app;
-- SELECT FOR UPDATE needs UPDATE on at least one column. RLS rejects actual edits.
GRANT SELECT, UPDATE (created_at) ON game_admins TO game_app;
GRANT SELECT, INSERT ON game_operations TO game_app;
GRANT SELECT, INSERT ON game_point_ledger TO game_app;
GRANT SELECT, INSERT ON game_asset_ledger TO game_app;
