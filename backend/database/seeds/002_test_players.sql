-- 仅开发环境。重复执行可恢复测试玩家的昵称和状态，保留调整后的余额。

INSERT INTO game_players (player_id, display_name, status)
VALUES
  ('11111111-1111-4111-8111-111111111111', '测试玩家A', 'active'),
  ('22222222-2222-4222-8222-222222222222', '测试玩家B', 'active'),
  ('33333333-3333-4333-8333-333333333333', '测试玩家C', 'active'),
  ('44444444-4444-4444-8444-444444444444', '已封禁玩家', 'blocked')
ON CONFLICT (player_id) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  status = EXCLUDED.status;

INSERT INTO game_point_accounts (player_id, balance)
VALUES
  ('11111111-1111-4111-8111-111111111111', 100),
  ('22222222-2222-4222-8222-222222222222', 0),
  ('33333333-3333-4333-8333-333333333333', 500),
  ('44444444-4444-4444-8444-444444444444', 0)
ON CONFLICT (player_id) DO NOTHING;
