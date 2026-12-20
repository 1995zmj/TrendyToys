SELECT TABLE_NAME, ENGINE
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN (
    'game_players', 'game_player_identities', 'game_point_accounts',
    'game_items', 'game_inventory', 'game_reward_rules', 'game_sessions',
    'game_admins', 'game_operations', 'game_point_ledger', 'game_asset_ledger'
  )
ORDER BY TABLE_NAME;
