# 游戏积分后台（管理后台优先）

当前阶段：管理后台（管理员登录、玩家查询、发放积分、发放记录）已上线；
玩家侧微信、抖音登录后端已实现并部署（`POST /v1/auth/wechat`、`POST /v1/auth/douyin`），
两端均已完成真实登录联调。游玩得积分、兑换仍保留设计，暂不实现。

完整方案见 [后台设计方案.md](./后台设计方案.md)。

## 当前部署状态（2026-12-02）

- `game-api` HTTP 函数已部署，`Active`，Nodejs18.15。
- VPC 已绑定：`vpc-8qc9qb6y` / `subnet-qukcbc2f`。
- 网关地址：`https://et-dev-d9g7yxk8kc3490b67-1256582811.ap-shanghai.app.tcloudbase.com/game-api`
- MySQL 已接通：`/readyz` 返回 `{"ok":true,"data":{"status":"ready","db":"ok"}}`。
- 后端数据库账号：`game_app`，已按表授予最小权限。
- 管理 API 已用真实 MySQL 验证：`/v1/admin/me`、玩家搜索、玩家详情、发放、发放记录。
- 验证发放写入了测试玩家 A 两条 1 分记录（余额 100 → 102），这是联调数据。
- `auth-exchange` Event Function 已部署，`Active`。
- 管理后台已部署：`https://et-dev-d9g7yxk8kc3490b67-1256582811.tcloudbaseapp.com/admin/`
- 管理员 UID `2128027692435578881` 已写入 `game_admins`（owner，单次 10000，每日 100000）。
- 网关路由已开启安全域名校验，静态托管域名已在 CORS 白名单中。
- 管理后台使用 CloudBase 用户名/密码登录；浏览器端 SDK 通过 `esm.sh` 动态加载。
- `POST /v1/auth/wechat` 已部署到 `game-api`，并完成真实微信登录联调：
  返回 `game_token`，玩家写入 `game_players` / `game_player_identities` /
  `game_point_accounts`。首次冷启动约 5s，后续会快很多。
- `POST /v1/auth/douyin` 已部署并配置 `DOUYIN_APPID` / `DOUYIN_SECRET`（2026-12-03），
  完成真实登录联调：`tt.login` code → code2Session → 创建玩家「抖音玩家72AF」→ `game_token`。
  首次冷启动曾遇到一次 MySQL `connect ETIMEDOUT`，重试即成功。
  未配置凭证时该接口返回 `503 DOUYIN_LOGIN_UNAVAILABLE`。

> MySQL 的 ID 列是 `ascii_bin`，连接参数是 `utf8mb4`，直接比较会报 collation 错误。
> `src/repositories/mysql.js` 已统一用 `CONVERT(? USING ascii) COLLATE ascii_bin` 处理。

## 目录

```
backend/
  src/                     # HTTP 云函数 game-api
    index.js               # HTTP server、路由、开发登录
    config.js              # 环境变量
    auth.js                # Bearer game_token 校验 + 管理员白名单
    http.js                # JSON 响应/请求解析
    static.js              # 本地托管 admin-web
    lib/                   # JWT、时间、哈希、错误、日志
    repositories/          # memory（本地） / mysql（生产）
    routes/admin.js        # /v1/admin/*
    services/admin.js      # 管理业务校验
  functions/auth-exchange/ # Event Function：CloudBase 登录换 game_token
  admin-web/               # 管理后台静态页
  database/seeds/          # 管理员引导、开发管理员、测试玩家
  test/                    # node:test 测试
  admin-web/config.js      # 前端 API 地址、登录方式配置
```

## 本地跑起来（不需要 MySQL）

```bash
cd backend
npm install
cp .env.example .env
# 编辑 .env，至少把 GAME_JWT_SECRET 改成随机串
npm run dev
```

打开：

```text
http://localhost:9000/admin/
```

点击“开发环境登录”，会以 `dev-admin` 身份进入。
本地内存数据包含：

- `dev-admin`：owner，单次 10000，每日 100000
- `dev-viewer`：viewer，只读
- 测试玩家 A/B/C，以及一个已封禁玩家

本地数据只存在进程内存里，重启就清空。

## 数据库初始化流程

完整流程见 [database/README.md](./database/README.md)。

### 本地 MySQL（推荐开发使用）

需要 MySQL 8.0+：

```bash
cp .env.local-db.example .env.local-db
# 编辑 .env.local-db，填 root 密码和本地后端账号密码
npm run db:local
```

它会建库、建表、建 `game_app` 账号、授权、跑开发种子并校验表。

然后修改 `.env`：

```text
DB_DRIVER=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=game_dev
DB_USER=game_app
DB_PASSWORD=<和 .env.local-db 一致>
```

```bash
npm run dev
curl http://localhost:9000/readyz
```

### CloudBase MySQL

按 [database/console_steps/执行顺序.txt](./database/console_steps/执行顺序.txt) 逐个文件执行，不要一次性粘贴合并文件。

### 新项目模板

见 [database/templates/](./database/templates/)。

## 测试

```bash
cd backend
npm test
```

覆盖：开发登录、鉴权、玩家查询、发放、幂等、单次上限、封禁玩家、viewer 只读；
微信/抖音登录 mock、同一 openid 复用玩家、code 校验、未配置凭证返回 503。

## 管理 API

除 `/healthz`、`/readyz`、`/v1/auth/dev`、`/v1/auth/wechat`、`/v1/auth/douyin` 外，都需要：

```http
Authorization: Bearer <game_token>
```

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v1/auth/dev` | 仅开发环境，`{"subject":"dev-admin"}` 换 token |
| POST | `/v1/auth/wechat` | 微信小游戏登录：`{"code":"wx.login code"}` 换玩家 token |
| POST | `/v1/auth/douyin` | 抖音小游戏登录：`{"code":"tt.login code"}` 或 `{"anonymous_code":"..."}` 换玩家 token |
| GET | `/v1/admin/me` | 当前管理员角色、单次/每日额度 |
| GET | `/v1/admin/players?q=&limit=20` | 玩家搜索 |
| GET | `/v1/admin/players/:playerId` | 玩家详情、流水、最近操作 |
| POST | `/v1/admin/grants` | 发放积分 |
| GET | `/v1/admin/operations?limit=50` | 发放记录 |
| POST | `/v1/admin/players/:playerId/delete` | GM 删除账号（仅 owner，需确认玩家 ID） |

### 微信登录

需要云函数环境变量：

```text
WECHAT_APPID=<小游戏 AppID>
WECHAT_SECRET=<AppSecret，只放环境变量>
```

仅非生产联调可临时使用：

```text
WECHAT_LOGIN_MOCK=true
```

生产环境启动时会拒绝 `WECHAT_LOGIN_MOCK=true`。

请求：

```json
{ "code": "wx.login 返回的 code" }
```

服务端用 `code2session` 换 `openid`，按 `issuer=wechat:<appid>`、`subject=openid`
事务性 provisioning 玩家（`game_players` / `game_player_identities` /
`game_point_accounts`），再签发 `game_token`。不返回 `openid` / `session_key`。

昵称规则：

- 只在**首次创建玩家**时命名：有 `nickname` 用昵称，没有则按平台生成匿名名
  （`wechat:* → 微信玩家xxxx`、`douyin:* → 抖音玩家xxxx`、`guest/dev → 匿名玩家xxxx`）。
- 已有玩家后续登录**不再修改** `display_name`，即使请求带了新昵称。
- 微信返回「微信用户」占位昵称时视为没有昵称。

返回：

```json
{
  "ok": true,
  "data": {
    "game_token": "<JWT>",
    "expires_at": "2026-12-04T00:00:00.000Z",
    "platform": "wechat",
    "player": {
      "player_id": "uuid",
      "display_name": "潮玩玩家A1B2",
      "status": "active",
      "is_new": true
    }
  }
}
```

未配置 AppID/Secret 时返回 `503 WECHAT_LOGIN_UNAVAILABLE`；微信凭证无效返回
`401 WECHAT_LOGIN_FAILED`；封禁玩家返回 `403 PLAYER_BLOCKED`。

### 抖音登录

需要云函数环境变量：

```text
DOUYIN_APPID=<小游戏 AppID，通常 tt 开头>
DOUYIN_SECRET=<AppSecret，只放环境变量>
```

仅非生产联调可临时使用 `DOUYIN_LOGIN_MOCK=true`；生产环境启动时会拒绝。

请求二选一：

```json
{ "code": "tt.login 返回的 code" }
{ "anonymous_code": "tt.login 返回的 anonymousCode" }
```

服务端调抖音 code2Session v2 换 `openid` / `anonymous_openid`，按
`issuer=douyin:<appid>` 做玩家 provisioning。同时有两个身份时优先 `openid`；
`anonymous_openid` 是设备维度的匿名身份，换设备可能变成新玩家。返回结构同微信，
`platform` 为 `douyin`。

未配置凭证返回 `503 DOUYIN_LOGIN_UNAVAILABLE`；凭证无效返回
`401 DOUYIN_LOGIN_FAILED`；上游不可用返回 `503 DOUYIN_SERVICE_UNAVAILABLE`。

### 客户端 GM 自助接口

`GM_SELF_DELETE_ENABLED=true` 时启用（et-dev 已开启，生产必须 false）。
只允许操作 token 对应的玩家，不接受 player_id：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v1/gm/self/delete` | 删除自己的玩家、身份、余额、流水、操作、会话、库存 |
| POST | `/v1/gm/self/points` | 给自己加积分，body `{"points":1000}`，1-10000 |

加积分通过 owner 管理员的 `admin_grant` 流程写余额、操作和流水，单次/每日上限仍生效。
删除使用 `game_gm` 专用数据库账号（`SELECT, DELETE`）。

### GM 删除账号

管理后台玩家详情页有「删除账号」按钮（仅 `owner`）。删除会硬删除玩家及其
身份、余额、流水、操作、会话、库存，用于重复测试首次登录：

```http
POST /v1/admin/players/:playerId/delete
Authorization: Bearer <admin game_token>
```

```json
{ "confirm_player_id": "<同一 player_id>" }
```

需要专用数据库账号（不要给业务账号 `game_app` 加 DELETE）：

1. 按 `database/bootstrap/003_create_gm_user.sql.example` 在 CloudBase SQL 控制台创建
   `game_gm`，只授 `SELECT, DELETE`；
2. 云函数 `game-api` 环境变量配置 `GM_DB_USER=game_gm`、`GM_DB_PASSWORD=<密码>`；
3. 未配置时接口返回 `503 GM_NOT_CONFIGURED`。

发放请求：

```json
{
  "request_key": "客户端生成的唯一 key",
  "player_id": "uuid",
  "points": 100,
  "reason": "活动补偿"
}
```

同一个 `request_key` 重试会返回第一次的结果；参数不同会返回 `409 REQUEST_KEY_REUSED`。

## 切到 MySQL

当前 MySQL 的网络信息：

```text
私网地址：172.17.0.12:3306
VPC：    vpc-8qc9qb6y
子网：   subnet-qukcbc2f
公网：   未开启
```

**本机连不上这个私网地址**（已实际测试），所以 MySQL 模式必须部署成绑定该 VPC 的云函数，不能靠本地 `npm run dev` 直连。

步骤：

1. **创建后端数据库账号**
   - 用 `database/bootstrap/002_create_app_user.sql.example`，把 `<YOUR_PASSWORD>` 换成强随机密码。
   - 在 CloudBase SQL 编辑器里逐条执行；不要把真实密码发到聊天或提交仓库。
   - 如果暂时不想建专用账号，也可以先用 `root`，但不推荐。

2. **执行开发数据 seeds**（已执行过一次，可重复）：
   - `database/seeds/001_dev_admin.sql`
   - `database/seeds/002_test_players.sql`
   - 生产管理员用 `database/bootstrap/001_admin_bootstrap.sql.example` 改完后执行。

3. **部署云函数 game-api**
   - `npm run build:function`
   - 函数类型 HTTP，运行时建议 Nodejs18.15。
   - VPC 绑定 `vpc-8qc9qb6y` / `subnet-qukcbc2f`。
   - 环境变量参考 `.env.mysql.example`，重点：
     - `DB_DRIVER=mysql`
     - `DB_HOST=172.17.0.12`
     - `DB_NAME=et-dev-d9g7yxk8kc3490b67`
     - `DB_USER=game_app`
     - `DB_PASSWORD=<第 1 步设置的密码>`
     - `GAME_JWT_SECRET=<强随机串>`
     - `DEV_LOGIN_ENABLED=false`

4. **验证**
   - `GET /healthz` 应返回 `{"ok":true}`。
   - `GET /readyz` 应返回 `{"ok":true,"data":{"status":"ready","db":"ok"}}`；如果 503，先看函数日志里的连接错误。
   - 管理端登录还需要 CloudBase publishable key 和管理员 `uid`。

本地 `.env` 保持 `DB_DRIVER=memory`，用于不依赖数据库的界面/接口联调；部署云函数时用 `.env.mysql.example` 作为模板。

## 生产登录（CloudBase 用户名/密码）

1. 在 CloudBase 控制台创建管理员用户名/密码账号。
2. 把该账号的 `uid` 写入 `game_admins.auth_uid`（见 seeds 示例）。
3. 生成 publishable key，填到 `admin-web/config.js` 的 `publishableKey`。
4. 把 `admin-web/config.js` 改成：

```js
window.ADMIN_CONFIG = {
  apiBase: "https://<gateway-domain>/game-api",
  devLogin: false,
  envId: "et-dev-d9g7yxk8kc3490b67",
  region: "ap-shanghai",
  publishableKey: "<publishable key>",
};
```

5. 部署 Event Function `functions/auth-exchange`，配置环境变量：
   - `TCB_ENV=et-dev-d9g7yxk8kc3490b67`
   - `GAME_JWT_SECRET=<和 game-api 相同>`
   - `TOKEN_TTL_SECONDS=43200`

6. 部署管理后台静态页到 CloudBase 静态托管，把域名加入安全域名白名单。

> 当前静态页为了方便本地联调，通过 `esm.sh` 动态加载 `@cloudbase/js-sdk`。
> 正式部署建议用 Vite 把 SDK 打包进静态产物，避免依赖第三方 CDN。

管理后台不依赖微信开放平台资质，也不需要 ICP 备案域名；使用 CloudBase 默认静态域名即可。

## 部署 HTTP 函数 game-api

先生成可部署目录：

```bash
cd backend
npm run build:function
```

产物在 `backend/dist/game-api`，里面已经包含 `src/`、`package.json`、`scf_bootstrap` 和 `node_modules`。
部署时把 `functionRootPath` 指向 `backend/dist`，函数名用 `game-api`。

- 类型：HTTP Function，监听 9000。
- 运行时：建议 Nodejs18.15；`scf_bootstrap` 里的 node 路径要与实际运行时一致。
- 环境变量：见 `.env.example`；生产必须设置 `GAME_JWT_SECRET`，关闭 `DEV_LOGIN_ENABLED`。
- VPC：`DB_DRIVER=mysql` 时必须绑定 MySQL 的 VPC/子网。
- 网关：`/v1/*` 路由公开访问，由函数校验 game_token；不要强制 CloudBase 登录态。

## 安全约束

- 不要提交 `.env`、`DB_PASSWORD`、`GAME_JWT_SECRET`。
- 生产环境启动时会拒绝 `DB_DRIVER=memory` 和 `DEV_LOGIN_ENABLED=true`。
- 管理接口每次请求都查 `game_admins`，不把角色缓存在 token 里。
- 发放必须带 `reason`，并受单次/每日上限约束。
- 所有余额变动写 `game_operations` + `game_point_ledger`。
- 玩家侧暂缓期间，测试玩家只用于管理后台联调，不要写入真实用户数据。

## 当前还缺的外部条件

- MySQL 私网地址、VPC ID、子网 ID（部署 MySQL 模式必需）。
- 一个 CloudBase 管理员账号及其 `uid`（生产登录必需）。
- CloudBase publishable key（生产 Web 登录必需）。
- 微信开放平台网站应用 + 已备案域名（玩家侧微信登录，后续阶段）。

### 游客账号登录

`POST /v1/auth/guest`：首次发送 `{}`，服务端在玩家表创建账号，返回
`game_token`、`expires_at`、`player` 和 `guest_key`。后续发送
`{"guest_key":"首次返回的凭证"}`，复用玩家并签发新的登录 token。
游客同样遵守账号封禁检查；无效凭证返回 401，不自动创建替代账号。

`guest_key` 是长期登录凭证，应只保存在客户端本机，不写日志、不公开；数据库
身份表仅保存其 SHA-256 摘要（issuer 为 `guest:device`）。使用现有玩家与身份表，无需迁移表结构。
退出登录保留凭证，清除本机存储会丢失账号访问凭证，再次试玩将创建新账号。
旧版离线 guest id 不作为服务端凭证。试玩玩法进度仍按现有逻辑在退出大厅后重置。
Web 预览需要配置后端 `CORS_ORIGIN` 允许预览域名。先部署后端新接口，再发布客户端。

### 部署前依赖与初始化检查

在 `backend` 或云函数部署目录内执行（无需先成功安装依赖）：

```bash
npm run check:setup
# 只检查依赖、配置和初始化 SQL，不连接数据库：
npm run check:setup -- --skip-db
```

脚本使用当前进程环境变量，云端应在带有 `game-api` 相同环境变量和 VPC 的运行环境执行。
本地需要 `.env` 时，Node.js 20.6+ 可用 `node --env-file=.env scripts/check-setup.js`；
云端 Node.js 18 使用已有环境变量，不使用 `--env-file`。
`npm run build:function` 会将脚本及数据库初始化 SQL 一同打包。

检查内容：Node.js、运行依赖能否加载、启动配置、示例签名密钥、平台配置、数据库连接、
10 张表及所需列/SELECT 权限、游客身份唯一键，以及启用的 owner 管理员。
输出 `OK / WARN / FAIL / SKIP`，存在 `FAIL` 时退出码为 1，否则为 0。
退出码 0 不代表完整业务联调成功，尤其是 `--skip-db` 或 memory 模式。
脚本不打印密码或 token，也不安装依赖、建表、修改权限或写入种子。
检查不覆盖全部类型、索引、外键与写权限；仍需云端验证游客建号和重复登录。
缺依赖按提示执行 `npm ci --omit=dev`；缺表或初始管理员按
[数据库说明](database/README.md) 和 `database/console_steps/` 中步骤补齐。
