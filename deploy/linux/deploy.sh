#!/usr/bin/env bash
# Called inside a verified bundle. Pass the independent asset tarball for a split release.
set -Eeuo pipefail
[[ $EUID == 0 ]] || { echo 'Run as root'; exit 1; }
exec 9>/run/lock/trendytoys-deploy.lock
flock -n 9 || exit 75
base=/opt/trendytoys
export PATH="$base/node/bin:$PATH"
src=$(cd "$(dirname "$0")/../.." && pwd)
assets=$(realpath -m "${1:-$src/assets.tar.gz}")
prev=''
if [[ -L $base/current ]]; then
    prev=$(readlink -e "$base/current")
    [[ $prev == "$base/releases/"* && -f $prev/backend/src/index.js ]] || exit 1
elif [[ -e $base/current || -e /etc/systemd/system/trendytoys.service ||
        -e /etc/nginx/sites-available/trendytoys || -L /etc/nginx/sites-enabled/trendytoys ]]; then
    echo 'Unmanaged service or site exists. Check it before installing.' >&2
    exit 1
fi
release=$(mktemp -d "$base/releases/$(date -u +%Y%m%d-%H%M%S)-XXXXXX")
chmod 0755 "$release"
cd "$release"
cp -r "$src"/{deploy,backend,site} .
chown -R root:root .
chmod -R u+rwX,go+rX,go-w .
read -r digest < "$src/assets.sha256"
[[ $digest =~ ^[A-Fa-f0-9]{64}$ ]]
printf '%s  %s\n' "$digest" "$assets" | sha256sum -c -
tar -xzf "$assets" --no-same-owner -C site
read -r expected < "$src/site.sha256"
actual=$(node --input-type=module -e '
    import { fingerprint } from "./deploy/linux/preview-api.mjs";
    console.log(fingerprint(["admin","trendytoys"].map(name => [name, "site/" + name])));
')
[[ $actual == "$expected" ]] || { echo 'Mismatched web assets. Rebuild both archives.' >&2; exit 1; }
test -s site/trendytoys/app/index.html
test -s site/trendytoys/version.json
test -s site/admin/index.html
node -e 'const v = require("./site/trendytoys/version.json");
  if (v.game.baseUrl !== "/trendytoys/remote/game/" ||
    !require("fs").existsSync("./site/trendytoys/remote/game/config." + v.game.version + ".json")) throw Error("Inconsistent client assets");'
# npm is run as a non-root user in a fresh directory, without install scripts.
if [[ ! -d backend/node_modules ]]; then
    staging=$(mktemp -d)
    trap 'rm -rf -- "$staging"' EXIT
    cp backend/package{,-lock}.json "$staging/"
    chown trendytoys:trendytoys "$staging"
    (cd "$staging"; runuser -u trendytoys -- env PATH="$PATH" npm ci --omit=dev --ignore-scripts --no-fund --no-audit)
    mv "$staging/node_modules" backend/
    chown -R root:root backend/node_modules
fi
(cd backend; node -e 'require("pg"); require("jsonwebtoken")')
if [[ -e /var/backups/trendytoys/.full ]]; then
    runuser -u postgres -- "$base/bin/backup" logical
fi
bash deploy/linux/database.sh
bash deploy/linux/backups-setup.sh
configure() {
    install -m 0644 "$1/deploy/linux/trendytoys.service" /etc/systemd/system/trendytoys.service
    install -m 0644 "$1/deploy/linux/nginx.conf" /etc/nginx/sites-available/trendytoys
    ln -sfn ../sites-available/trendytoys /etc/nginx/sites-enabled/trendytoys
    nginx -t
    systemctl daemon-reload
    systemctl enable trendytoys nginx
}
activate() {
    ln -sfn "$1" "$base/.next"
    mv -Tf "$base/.next" "$base/current"
    systemctl restart trendytoys
    systemctl reload-or-restart nginx
}
rollback() {
    trap - ERR
    if [[ -n $prev ]]; then
        echo 'Readiness failed, restoring previous release' >&2
        configure "$prev"
        activate "$prev"
    else
        systemctl disable --now trendytoys || :
        if [[ $(readlink "$base/current" || :) == "$release" ]]; then unlink "$base/current"; fi
        rm -f /etc/nginx/sites-enabled/trendytoys /etc/nginx/sites-available/trendytoys /etc/systemd/system/trendytoys.service
        systemctl daemon-reload
        systemctl try-reload-or-restart nginx || :
    fi
    exit 1
}
trap rollback ERR
configure "$release"
activate "$release"
for _ in {1..25}; do
    if curl -fsS http://127.0.0.1:17880/game-api/readyz 2>/dev/null | grep -q '"db":"ok"'; then
        curl -fsS -o /dev/null http://127.0.0.1:17880/admin/
        curl -fsS -o /dev/null http://127.0.0.1:17880/trendytoys/app/
        curl -fsS -o /dev/null http://127.0.0.1:17880/trendytoys/version.json
        echo "Healthy release: $release"
        exit 0
    fi
    sleep 1
done
rollback
