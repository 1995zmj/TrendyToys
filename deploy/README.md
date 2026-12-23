# 私有测试服部署与维护

## 在当前电脑打开测试服

1. 确认 Workbench CLI 已登录。在 Windows 双击 [start-test.cmd](start-test.cmd)，看到 `Private test ready` 后保持窗口开启。已经启动时直接使用下方链接。按 Ctrl+C 关闭前台预览。
2. 打开[玩家客户端](http://127.0.0.1:17890/trendytoys/app/)或[管理后台](http://127.0.0.1:17890/admin/)。后台账号为 `test-admin`。在已登录测试主机的私人终端中用 `sudo cat /etc/trendytoys/admin-password` 查看首次部署生成的密码。不要录屏、转发或提交密码。
3. [检查云端数据库连接](http://127.0.0.1:17890/game-api/readyz)。成功时看到 `"db":"ok"`。本机开发服独立使用 `127.0.0.1:9000` 和 `game_dev`。本机预览入口的操作会写入云端 `game_test`。

首次在另一台开发机使用时，安装 Node.js 22 和 Workbench CLI，在仓库根目录复制 `deploy/.env.example` 为 `deploy/.env.local`，填写轻量应用服务器实例 ID、地域、已授权的 CLI 配置名称。该文件不存放密码。启动命令为 `node --env-file=deploy/.env.local deploy/preview.mjs`。浏览器仅使用上方 127.0.0.1 地址，关闭该地址的 HTTP 代理。

[preview.mjs](preview.mjs) 只监听本机回环地址。启动时比对本机与云端管理后台、客户端、热更新文件的 SHA-256 汇总值。从本机读取一致的静态文件，业务请求通过 Workbench CLI 在远端访问 Nginx。更换发布版本后要用相同版本的静态文件重新启动预览。在其他云上可以用已有的私有网络转发工具连接主机回环端口 17880。初始化和发布脚本不依赖阿里云。

- CLI 会话串行处理请求，适合少量联调。使用 CLI 部署时暂停网页操作。遇到 502 先确认 CLI 登录和就绪检查，确认没有其他命令占用同一会话。写操作超时后先查流水，勿直接重新发放。登录令牌和请求内容不会以明文放入命令参数。
- 使用私人电脑运行。预览进程不向局域网提供服务，电脑上的其他本地进程也可访问回环端口。浏览器关闭后可按需关闭预览。
- 云端 Nginx、Node.js、PostgreSQL 分别监听 `127.0.0.1:17880`、`127.0.0.1:9000`、`127.0.0.1:5432`。无需打开这些公网端口或申请证书。

## 换一台云主机

目标为干净的 Ubuntu 24.04 专用虚拟机，使用 systemd、sudo 和可创建 Swap 文件的磁盘。当前验证过 x86_64。初始化脚本也识别 Debian 和 arm64，其他组合需在目标系统验证。需要能下载系统软件包、PostgreSQL 17、Node.js 22 和 npm 依赖。不要直接在共用数据库主机上运行。

### 本地打包

按 [Web 测试部署](../client/docs/Web测试部署.md) 构建 Cocos Web 测试包，随后在仓库根目录执行以下命令。需要 Node.js 和 tar。

```powershell
node deploy/package.mjs
Get-Content deploy/dist/SHA256SUMS
```

将同一批次的 `release.tar.gz`、`assets.tar.gz`、`SHA256SUMS` 用云平台已有的文件上传功能传到服务器上仅部署者可写的新目录，核对清单与本机输出一致。可用 Workbench CLI 的 `workbench upload`。发布包按白名单收集运行代码、数据库脚本、前端和运维脚本，不上传本机 .env 或开发数据库。

### 远程初始化和发布

在服务器上传目录中运行，先核对本机生成的两个校验值，校验通过后再解压。首次部署包括初始化。后续更新在新目录中解压对应的发布包，跳过 initialize.sh 即可。

```bash
set -e
sha256sum -c SHA256SUMS
tar --no-same-owner -xzf release.tar.gz
sudo bash deploy/linux/initialize.sh
sudo bash deploy/linux/deploy.sh "$PWD/assets.tar.gz"
sudo /opt/trendytoys/node/bin/node /opt/trendytoys/current/deploy/linux/smoke.mjs
```

- [initialize.sh](linux/initialize.sh) 检查主机与磁盘。无 Swap 时创建 2 GiB 文件并写入 fstab。安装 PostgreSQL 17、pgBackRest、Nginx、Node.js 22 和无交互登录权限的服务账号。若使用 PGDG 镜像，可设置 `PG_APT_URL`。若已上传当前 Node 22 安装包可设置 `NODE_ARCHIVE` 为绝对路径，仍需从官方获取版本清单进行校验。
- [deploy.sh](linux/deploy.sh) 验证资源完整性、安装锁定依赖、调用 [database.sh](linux/database.sh) 创建角色和表、检查备份、切换 `/opt/trendytoys/current`，再检查数据库和网页。服务密钥保留在 `/etc/trendytoys`。再次发布不会重置数据库、账户或密码。建表脚本不负责升级结构不兼容的旧库。
- [smoke.mjs](linux/smoke.mjs) 仅在测试服使用。通过回环 Nginx 验证后台、客户端、热更、角色权限、积分、内部备注隔离、祈愿和库存。会新建临时游客，完成后核验身份并删除。若中断，请按输出的测试标识核对后处理。
- 站点配置或就绪检查失败时，发布脚本尝试恢复上一版本和服务配置。数据库变更不会自动回退。手工回退时在新目录使用保留的上一个兼容版本的发布包重新发布。旧版本位于 `/opt/trendytoys/releases/`，需要定期核对磁盘空间并留出回退所需版本。

## 自动备份与恢复演练

[定时器](linux/backups-setup.sh) 每天北京时间 03:15 执行 [backup.sh](linux/backup.sh)。主机停机错过时，systemd 启动后补跑。备份目录为 `/var/backups/trendytoys`。

| 内容 | 周期与保留 |
| --- | --- |
| pg_dump 逻辑备份 | 每天及再次发布前生成，保留约 7 天，最新文件为 latest.dump |
| pgBackRest 物理备份 | 首次及每周一北京时间全量，其余天差异，保留 4 份全量和最多 14 份差异 |
| WAL 日志 | 持续归档，archive_timeout 为 240 秒。实际恢复点取决于归档成功情况 |
| 逻辑恢复检查 | 每次发布及每周一将最新备份恢复至临时库，检查 11 张表、道具和管理员，再删除临时库 |

在服务器执行以下检查。最后一行只操作新建的临时库。

```bash
swapon --show
sudo systemctl list-timers --all trendytoys-backup.timer
sudo systemctl is-active postgresql@17-main trendytoys nginx trendytoys-backup.timer
sudo journalctl -u trendytoys-backup.service -n 20 --no-pager
sudo -u postgres pgbackrest --config=/etc/trendytoys-backup.conf --stanza=trendytoys info
sudo -u postgres psql -d game_test -c 'SELECT archived_count, failed_count, last_archived_time FROM pg_stat_archiver'
df -h /
sudo -u postgres /opt/trendytoys/bin/backup verify
```

立即执行一次定时任务可用 `sudo systemctl start trendytoys-backup.service`。异机恢复时先准备 PostgreSQL 17 和对应角色，将逻辑备份恢复到新的空数据库中，核对业务记录、授权和应用配置后再切换连接。切勿对运行中的数据目录直接还原物理备份。

**当前备份和数据库在同一块云盘。** 整机或磁盘丢失时无法依靠这些备份恢复。正式使用前需配置独立存储、监控归档失败和剩余空间，并另行安全保管服务配置和密钥。备份不包含前端构建包或 `/etc/trendytoys`。
