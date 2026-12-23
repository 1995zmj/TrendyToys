#!/usr/bin/env bash
# Run as postgres. Keep a rolling logical copy independent of pgBackRest.
set -Eeuo pipefail
[[ $(id -un) == postgres ]]
umask 077
export PATH=/usr/lib/postgresql/17/bin:/usr/bin:/bin
cd /var/backups/trendytoys
exec 9>.backup.lock
flock -n 9 || exit 75
repo=(pgbackrest --config=/etc/trendytoys-backup.conf --stanza=trendytoys)
logical() {
    local file
    file=logical/game_test-$(date -u +%Y%m%dT%H%M%SZ).dump
    pg_dump -Fc --no-owner --file="$file.part" game_test
    pg_restore --list "$file.part" >/dev/null
    mv "$file.part" "$file"
    ln -sfn "$file" latest.dump
    find logical -type f -name 'game_test-*.dump' -mtime +6 -delete
    find logical -type f -name 'game_test-*.dump.part' -mtime +1 -delete
    echo "Validated archive directory: $file"
}
verify() {
    local db
    db="tt_restore_$(date +%s)_$$"
    createdb -T template0 "$db"
    trap 'dropdb --if-exists "$db"' EXIT
    pg_restore --exit-on-error --single-transaction --dbname="$db" latest.dump
    psql -X -q -v ON_ERROR_STOP=1 -d "$db" <<'SQL'
DO $check$ BEGIN
    IF (SELECT count(*) FROM pg_tables WHERE schemaname='game_private' AND tablename LIKE 'game_%') < 11
       OR NOT EXISTS (SELECT FROM game_private.game_items)
       OR NOT EXISTS (SELECT FROM game_private.game_admins)
    THEN RAISE EXCEPTION 'Restored database did not pass sanity checks'; END IF;
END $check$;
SELECT count(*) AS restored_tables FROM pg_tables WHERE schemaname='game_private';
SELECT count(*) AS restored_items FROM game_private.game_items;
SQL
    dropdb "$db"
    trap - EXIT
    echo "Temporary restore checked and removed"
}
case "${1:-scheduled}" in
    verify) verify ;;
    logical) logical ;;
    full|scheduled)
        logical
        type=diff
        if [[ ${1:-} == full || $(date -u +%u) == 7 || ! -f .full ]] ||
           [[ -n $(find .full -mtime +6 -print) ]]; then type=full; fi
        "${repo[@]}" check
        "${repo[@]}" --type="$type" backup
        if [[ $type == full ]]; then touch .full; fi
        "${repo[@]}" info
        if [[ $(date -u +%u) == 7 ]]; then verify; fi
        ;;
    *) echo 'Use scheduled, full, logical or verify' >&2; exit 2 ;;
esac
