-- 仅开发环境：配合 /v1/auth/dev 使用。
-- 生产环境不要执行这条，也不要让 DEV_LOGIN_ENABLED=true。
--
-- 两个账号：
--   dev-admin  -> owner，可发放
--   dev-viewer -> viewer，只读

INSERT INTO game_admins (
  admin_id, auth_uid, display_name, role, enabled,
  per_grant_limit, daily_grant_limit
) VALUES
  (gen_random_uuid()::text, 'dev-admin',  '开发管理员', 'owner',  TRUE, 10000, 100000),
  (gen_random_uuid()::text, 'dev-viewer', '只读管理员', 'viewer', TRUE, 0,     0)
ON CONFLICT (auth_uid) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  role = EXCLUDED.role,
  enabled = EXCLUDED.enabled,
  per_grant_limit = EXCLUDED.per_grant_limit,
  daily_grant_limit = EXCLUDED.daily_grant_limit;
