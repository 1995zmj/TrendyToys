#!/usr/bin/env bash
# Dedicated Debian/Ubuntu systemd host. Re-running must not reformat swap or reset data.
set -Eeuo pipefail
trap 'echo "initialize failed at line $LINENO" >&2' ERR
[[ $EUID == 0 ]] || { echo "Run with sudo" >&2; exit 1; }
cd "$(dirname "$0")"
exec 9>/run/lock/trendytoys-init.lock
flock -n 9 || exit 75
. /etc/os-release
[[ $ID == ubuntu || $ID == debian ]] && [[ -n $VERSION_CODENAME ]] || exit 1
case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) exit 1 ;; esac
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
swapfile=/swap-trendytoys
if ! swapon --noheadings --show=NAME | grep -qx "$swapfile"; then
    if [[ -e $swapfile || -L $swapfile ]]; then
        [[ -f $swapfile && ! -L $swapfile && $(blkid -o value -s TYPE "$swapfile") == swap ]] || exit 1
    elif [[ -z $(swapon --noheadings --show=NAME) ]]; then
        [[ $(df -Pm / | awk 'NR==2 {print $4}') -gt 4096 ]] || { echo 'Not enough free disk space'; exit 1; }
        (umask 077; dd if=/dev/zero of="$swapfile" bs=1M count=2048 conv=excl status=none)
        mkswap "$swapfile"
    fi
    if [[ -f $swapfile ]]; then
        chmod 600 "$swapfile"
        swapon "$swapfile"
    fi
fi
if [[ -f $swapfile ]] && ! grep -Eq "^$swapfile[[:space:]]" /etc/fstab; then
    printf '\n%s none swap sw,nofail 0 0\n' "$swapfile" >>/etc/fstab
    systemctl daemon-reload
fi
swapon --show
install -d -m 0755 /opt/trendytoys/{releases,bin}
install -d -m 0700 /etc/trendytoys
if [[ ! -e /etc/trendytoys/managed-db ]]; then
    if [[ -e /etc/postgresql/17/main ]] || ss -ltnH 'sport = :5432' | grep -q .; then
        echo 'Existing unmanaged PostgreSQL. Use a dedicated host.' >&2; exit 1
    fi
    touch /etc/trendytoys/managed-db
fi
if ! command -v nginx >/dev/null; then
    # Prevent Ubuntu's postinst from starting its default public site.
    systemctl mask --runtime nginx.service
    touch /etc/trendytoys/new-nginx
fi
apt_opts=(-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o DPkg::Lock::Timeout=120)
apt-get "${apt_opts[@]}" -q update
apt-get "${apt_opts[@]}" install -y --no-install-recommends curl ca-certificates gpg xz-utils openssl nginx
if [[ -e /etc/trendytoys/new-nginx ]]; then
    if [[ $(readlink -f /etc/nginx/sites-enabled/default || :) == /etc/nginx/sites-available/default ]]; then
        unlink /etc/nginx/sites-enabled/default
    fi
    systemctl unmask --runtime nginx.service
    rm -f /etc/trendytoys/new-nginx
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
get() { curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 15 --max-time 240 "$1" -o "$2"; }
if ! command -v /usr/lib/postgresql/17/bin/pg_ctl >/dev/null; then
    get https://www.postgresql.org/media/keys/ACCC4CF8.asc "$scratch/pgdg.asc"
    gpg --batch --show-keys --with-colons "$scratch/pgdg.asc" | grep -q '^fpr:::::::::B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8:'
    install -m 0644 "$scratch/pgdg.asc" /usr/share/keyrings/trendytoys-pgdg.asc
    repo=${PG_APT_URL:-https://apt.postgresql.org/pub/repos/apt}
    [[ $repo =~ ^https://[A-Za-z0-9./_-]+$ ]] || exit 1
    echo "deb [signed-by=/usr/share/keyrings/trendytoys-pgdg.asc] $repo $VERSION_CODENAME-pgdg main" >/etc/apt/sources.list.d/trendytoys-pgdg.list
    apt-get "${apt_opts[@]}" -q update
fi
apt-get "${apt_opts[@]}" install -y --no-install-recommends postgresql-17 postgresql-client-17 pgbackrest
if ! [[ -x /opt/trendytoys/node/bin/node ]]; then
    node_url=https://nodejs.org/dist/latest-v22.x
    get "$node_url/SHASUMS256.txt" "$scratch/SHA256SUMS"
    filename=$(awk -v suffix="-linux-$arch.tar.xz" 'index($2, suffix) {print $2;exit}' "$scratch/SHA256SUMS")
    [[ $filename =~ ^node-v22\.[0-9]+\.[0-9]+-linux-(x64|arm64)\.tar\.xz$ ]] || exit 1
    if [[ -n ${NODE_ARCHIVE:-} ]]; then
        cp "$NODE_ARCHIVE" "$scratch/$filename"
    else
        get "$node_url/$filename" "$scratch/$filename"
    fi
    (cd "$scratch"; grep -F "  $filename" SHA256SUMS | sha256sum -c -)
    mkdir "$scratch/node"
    tar -xJf "$scratch/$filename" --strip-components=1 --no-same-owner -C "$scratch/node"
    mv -T "$scratch/node" /opt/trendytoys/node
fi
/opt/trendytoys/node/bin/node --version
if ! id trendytoys >/dev/null 2>&1; then
    useradd --system --home-dir /var/lib/trendytoys --create-home --shell /usr/sbin/nologin trendytoys
fi
systemctl enable --now postgresql@17-main
pg_lsclusters
echo 'Base ready. Run deploy.sh next.'
