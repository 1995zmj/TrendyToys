#!/usr/bin/env bash
set -Eeuo pipefail
[[ $EUID == 0 && -f /etc/trendytoys/managed-db ]]
cd "$(dirname "$0")"
install -m 0755 backup.sh /opt/trendytoys/bin/backup
repo=/var/backups/trendytoys
install -d -o postgres -g postgres -m 0700 "$repo" "$repo/cluster" "$repo/logical"
config=/etc/trendytoys-backup.conf
install -m 0640 -o root -g postgres /dev/null "$config.new"
cat >"$config.new" <<CONF
[global]
repo1-path=$repo/cluster
repo1-retention-full=4
repo1-retention-diff=14
process-max=1
compress-type=gz
compress-level=3
start-fast=y
log-level-console=warn
[trendytoys]
pg1-path=/var/lib/postgresql/17/main
CONF
mv "$config.new" "$config"
runuser -u postgres -- pgbackrest --config="$config" --stanza=trendytoys stanza-create
pgconf=/etc/postgresql/17/main/conf.d/75-trendytoys.conf
cat >"$pgconf.new" <<'PG'
listen_addresses = '127.0.0.1'
max_connections = 32
shared_buffers = '64MB'
work_mem = '2MB'
maintenance_work_mem = '32MB'
effective_cache_size = '256MB'
max_parallel_workers_per_gather = 0
wal_level = replica
archive_mode = on
archive_timeout = '240s'
archive_command = 'pgbackrest --config=/etc/trendytoys-backup.conf --stanza=trendytoys archive-push %p'
PG
if ! cmp -s "$pgconf.new" "$pgconf"; then
    mv "$pgconf.new" "$pgconf"
    systemctl restart postgresql@17-main
else
    rm "$pgconf.new"
fi
cat >/etc/systemd/system/trendytoys-backup.service <<'UNIT'
[Unit]
Description=TrendyToys PostgreSQL logical and physical backup
After=postgresql@17-main.service
Requires=postgresql@17-main.service
[Service]
Type=oneshot
User=postgres
UMask=0077
Nice=10
ExecStart=/opt/trendytoys/bin/backup scheduled
UNIT
cat >/etc/systemd/system/trendytoys-backup.timer <<'UNIT'
[Unit]
Description=Back up TrendyToys daily at 03:15 China standard time
[Timer]
OnCalendar=*-*-* 19:15:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
if [[ ! -e "$repo/.full" ]]; then
    systemctl start trendytoys-backup.service
fi
runuser -u postgres -- /opt/trendytoys/bin/backup verify
systemctl enable --now trendytoys-backup.timer
systemctl list-timers --no-pager trendytoys-backup.timer
