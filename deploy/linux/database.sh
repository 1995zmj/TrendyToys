#!/usr/bin/env bash
# Dedicated cluster prepared by initialize.sh. No credentials in command lines or SQL files.
set -Eeuo pipefail
[[ $EUID == 0 && -e /etc/trendytoys/managed-db ]]
cd "$(dirname "$0")"
conf=/etc/trendytoys
pg=(runuser -u postgres -- /usr/lib/postgresql/17/bin/psql -X -v ON_ERROR_STOP=1)
umask 077
if [[ ! -s $conf/server.env ]]; then
    if [[ $("${pg[@]}" -At -c "SELECT count(*) FROM pg_roles WHERE rolname IN ('game_app','game_gm')") != 0 ]] ||
       [[ $("${pg[@]}" -At -c "SELECT count(*) FROM pg_database WHERE datname = 'game_test'") != 0 ]]; then
        echo 'Existing database/roles found. Reuse the original server.env, do not reset credentials.' >&2; exit 1
    fi
    if [[ ! -s $conf/admin-password ]]; then openssl rand -hex 32 > "$conf/admin-password"; fi
    admin_hash=$(tr -d '\r\n' < "$conf/admin-password" | sha256sum | cut -d' ' -f1)
    cat > "$conf/server.env.tmp" <<ENV
NODE_ENV=production
LISTEN_HOST=127.0.0.1
PORT=9000
DB_DRIVER=postgres
DB_HOST=127.0.0.1
DB_PORT=5432
DB_NAME=game_test
DB_SCHEMA=game_private
DB_USER=game_app
DB_PASSWORD=$(openssl rand -hex 32)
GM_DB_USER=game_gm
GM_DB_PASSWORD=$(openssl rand -hex 32)
DB_POOL_SIZE=5
GAME_JWT_SECRET=$(openssl rand -hex 48)
ADMIN_LOGIN_USER=test-admin
ADMIN_LOGIN_SHA256=$admin_hash
DEV_LOGIN_ENABLED=false
SERVE_ADMIN_WEB=false
GM_SELF_DELETE_ENABLED=false
WECHAT_LOGIN_MOCK=false
DOUYIN_LOGIN_MOCK=false
ENV
    mv "$conf/server.env.tmp" "$conf/server.env"
fi
chmod 0600 "$conf/server.env"
# Only read the two known, hex-encoded fields. Do not source the service configuration as root.
app=$(sed -n 's/^DB_PASSWORD=//p' "$conf/server.env")
gm=$(sed -n 's/^GM_DB_PASSWORD=//p' "$conf/server.env")
[[ $app =~ ^[0-9a-f]{64}$ && $gm =~ ^[0-9a-f]{64}$ ]]
"${pg[@]}" -d postgres <<SQL
SET password_encryption='scram-sha-256';
SELECT 'CREATE ROLE game_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ''$app''' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='game_app') \gexec
SELECT 'CREATE ROLE game_gm LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ''$gm''' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='game_gm') \gexec
SELECT 'CREATE DATABASE game_test' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='game_test') \gexec
REVOKE ALL ON DATABASE game_test FROM PUBLIC;
GRANT CONNECT ON DATABASE game_test TO game_app,game_gm;
SQL
unset app gm
db=../../backend/database
for f in 001_init_postgres.sql bootstrap/002_grant_app.sql bootstrap/003_grant_gm.sql seeds/003_player_resources.sql; do
    test -s "$db/$f"
done
{
    echo 'CREATE SCHEMA IF NOT EXISTS game_private; SET LOCAL search_path = game_private;'
    for f in 001_init_postgres.sql bootstrap/002_grant_app.sql bootstrap/003_grant_gm.sql seeds/003_player_resources.sql; do
        cat "$db/$f"
        echo
    done
    cat <<'SQL'
INSERT INTO game_admins (admin_id,auth_uid,display_name,role,enabled,per_grant_limit,daily_grant_limit)
    VALUES (gen_random_uuid()::text,'test-admin','测试管理员','owner',TRUE,10000,100000)
    ON CONFLICT (auth_uid) DO NOTHING;
SQL
} | "${pg[@]}" -q -d game_test -1 -f -
