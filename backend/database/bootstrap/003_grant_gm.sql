-- Optional dedicated login for owner-authorized test account removal.
DO $grant$
DECLARE
    target text;
BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO game_gm', current_schema());
    FOREACH target IN ARRAY ARRAY[
        'game_point_ledger', 'game_asset_ledger', 'game_operations', 'game_sessions',
        'game_inventory', 'game_point_accounts', 'game_player_identities', 'game_players'
    ] LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM game_gm', target);
        EXECUTE format('DROP POLICY IF EXISTS game_gm_access ON %I', target);
        EXECUTE format('CREATE POLICY game_gm_access ON %I TO game_gm USING (true) WITH CHECK (false)', target);
        EXECUTE format('GRANT SELECT, DELETE ON TABLE %I TO game_gm', target);
    END LOOP;
END;
$grant$;

-- The player row must be locked before deleting its dependent records.
GRANT UPDATE (updated_at) ON game_players TO game_gm;
