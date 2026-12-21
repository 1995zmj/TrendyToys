# TrendyToys 游戏服务端

## 本地跑起来（不需要 MySQL）

安装 Node.js 24（含 npm，本地服务最低 20.6）。首次拉取和日常启动都可以双击 Windows 的 [start.bat](start.bat)，或在仓库根目录执行以下命令。

```sh
npm --prefix backend run dev
```

保持终端运行。打开 [就绪检查](http://127.0.0.1:9000/readyz)，看到 `ready` 后即可在 Creator 预览。打开 [管理后台](http://127.0.0.1:9000/admin/)，点击“开发环境登录”即可用 `dev-admin` 进入。按 `Ctrl+C` 停止服务。

只需初始化时，在仓库根目录执行 `npm --prefix backend run init`、双击 [init.bat](init.bat) 或运行 `sh backend/init.sh`。启动前也会自动执行同一流程。

- [初始化脚本](scripts/init.js) 在依赖缺失或版本不匹配时按锁文件执行 `npm ci`。首次安装需要能够访问 npm 包源或已有缓存。
- 缺少 `backend/.env` 时，从 [.env.example](.env.example) 创建并生成随机签名密钥。已有配置和密钥原样保留。不要提交 `.env`。
- 检查依赖、配置、资源、奖池和建表 SQL。初始化不连接数据库，也不执行建表、授权或导表。微信和抖音凭证缺失的提示不影响游客或开发管理员登录。
- 新建配置仅监听 `127.0.0.1:9000`。旧版 `.env` 未指定监听地址时仍监听所有网卡，建议在本机开发配置中加入 `LISTEN_HOST=127.0.0.1`。

默认使用内存数据，重启后清空。内置管理员 `dev-admin`（owner，单次 10000，每日 100000）、`dev-viewer`（只读）、测试玩家 A/B/C 和一个已封禁玩家。需要保留数据时另行配置[本地 MySQL](#本地-mysql推荐开发使用)。

Creator 预览默认连接 `http://127.0.0.1:9000`，无需启动 CDN。端口已被占用时先确认是否已启动服务，若更改 `PORT`，需同步修改[客户端配置](../client/assets/resources/config.json)的 `config.dev.httpServer`。`NODE_ENV=development` 且 `CORS_ORIGIN` 留空时，仅允许同一台电脑通过 `localhost` 或 `127.0.0.1` 等回环地址跨域预览。调试包和正式包的选服见[客户端说明](../client/README.md#自动选择游戏服务器)。

## 服务端现状

当前阶段：管理后台（管理员登录、玩家查询、发放积分、发放记录）已上线；
玩家侧微信、抖音登录后端已实现并部署（`POST /v1/auth/wechat`、`POST /v1/auth/douyin`），
两端均已完成真实登录联调。游玩得积分、兑换仍保留设计，暂不实现。

客户端已接入[统一资产系统](#统一资产系统)和[皮肤祈愿](#皮肤祈愿)，游客、微信和抖音登录均使用服务端库存。云端使用前请确认目标环境部署了对应接口。已有数据库先按[升级说明](database/README.md#已有-10-张表的环境升级)安装资产流水表并授予权限。

当前结构和调用流程见 [服务端架构](ARCHITECTURE.md)。[早期设计方案](后台设计方案.md) 另有未上线的玩法规划。

## 腾讯云测试服 et-dev 部署记录（2026-12-02 至 12-03）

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
> [core/database.js](src/core/database.js) 提供 `ASCII` 表达式处理这类参数。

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
    core/                  # 连接池、事务、玩家身份与请求参数
    repositories/          # 组装 memory 或 mysql 版本的模块
    modules/account/       # 账号、登录、绑定
    modules/inventory/     # 资产规则、库存写入、查询、流水
    modules/points/        # 玩家查看自己的积分余额和变动明细
    modules/wish/          # 祈愿与订单
    admin/                 # 管理后台和 GM
  functions/auth-exchange/ # Event Function：CloudBase 登录换 game_token
  admin-web/               # 管理后台静态页
  database/seeds/          # 管理员引导、开发管理员、测试玩家
  test/                    # node:test 测试
  admin-web/config.js      # 前端 API 地址、登录方式配置
```

## 数据库初始化流程

完整流程见 [database/README.md](./database/README.md)。

### 本地 MySQL（推荐开发使用）

本项目在 MySQL 8.0.30 上验证。确认目标是本机开发库，`db:local` 会重设应用账号密码并写入开发数据。

```bash
cd backend
npm run init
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
curl http://127.0.0.1:9000/readyz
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

健康检查和登录接口无需令牌。绑定接口需要当前游客令牌，管理接口需要管理员令牌。

```http
Authorization: Bearer <game_token>
```

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v1/auth/dev` | 仅开发环境，`{"subject":"dev-admin"}` 换 token |
| POST | `/v1/auth/guest` | 首次传 `{}`，续登传 `{"guest_key":"..."}` |
| POST | `/v1/auth/bind/wechat` | 游客令牌和 `{"code":"wx.login code"}` 绑定当前微信 |
| POST | `/v1/auth/bind/douyin` | 游客令牌和 `{"code":"tt.login code"}` 绑定已登录的抖音 |
| POST | `/v1/auth/wechat` | 微信小游戏登录：`{"code":"wx.login code"}` 换玩家 token |
| POST | `/v1/auth/douyin` | 抖音小游戏登录：`{"code":"tt.login code"}` 或 `{"anonymous_code":"..."}` 换玩家 token |
| GET | `/v1/inventory` | 玩家令牌，查询自己的账号库存 |
| GET | `/v1/inventory/history` | 玩家令牌，查询自己的资产流水 |
| GET | `/v1/wish/pools` | 公开查询所有开放的奖池 |
| GET | `/v1/wish/pool?pool_id=moon` | 公开查询单池价格、开放时间、星级、概率和保底规则 |
| POST | `/v1/wish/draw` | 玩家令牌，单抽或十连 |
| GET | `/v1/wish/history` | 玩家令牌，查询自己的抽奖记录、当前库存和指定奖池的保底进度 |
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

2. **初始化物品目录和环境数据**
   - 所有环境先执行 `database/seeds/003_player_resources.sql` 导入物品目录。以下两个开发脚本仅用于开发库。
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
- 积分发放写 `game_operations` 和 `game_point_ledger`。账号库存变化写 `game_asset_ledger`，祈愿同时保存抽奖订单。
- 测试玩家只用于联调，不要写入真实用户数据。

## 统一资产系统

正式库存由 [inventory](src/modules/inventory/) 管理。服务端从 [Resource.json](src/config/tables/Resource.json) 读取普通资源，从 [WishSkin.json](src/config/tables/WishSkin.json) 读取皮肤。两张表共同定义物品目录。新玩家没有获赠的物品，仍可在后续玩法中获得和消耗。运营积分单独记账，发放积分不会增加金币和星钻。

新增普通资源时，在 [Resource.xlsx](../config/tables/Resource.xlsx) 第 6 行起填写编号和名称。编号以英文字母开头，最多 55 个字符，可含字母、数字、下划线和连字符，例如 `event_ticket`。导表会自动添加数据库前缀 `resource.`。请避开 `points`、`char` 加六位数字的皮肤编号和对象内置属性名。新增皮肤只在 [WishSkin.xlsx](../config/tables/WishSkin.xlsx) 登记物品信息。

### 查询接口

使用 `Authorization: Bearer <game_token>`，支持已登录的游客、微信和抖音玩家。接口从令牌确定角色，并在数据库里复核身份和状态。不能传入 `player_id` 代查。

- 登录和绑定响应中的 `data.player.balance` 是积分余额。`GET /v1/inventory` 返回最新的 `data.balance` 和 `data.inventory`，积分为 0 时仍返回余额，数量为 0 的物品省略。
- `GET /v1/inventory/history?limit=20` 返回 `data.items`，从新到旧排列。默认 20 笔，可选 1 到 50 笔。使用 `?request_key=wish-123456` 可查单笔。升级前的抽奖记录仍走 `/v1/wish/history`。
- 每笔流水包含 `operation_id`、`player_id`、`request_key`、`reason`、`created_at` 和 `changes`。后者按资源汇总净变动，例如 `{"id":"gem","before":1600,"after":1440,"delta":-160}`。祈愿流水和订单的 `operation_id` 相同。

### 玩家积分明细

使用玩家令牌请求 `GET /v1/points/history`。每页默认 5 笔，`limit` 可选 1 到 50。响应中的 `data.balance` 始终是当前余额，`data.items` 按流水号从大到小排列。每笔包含流水号 `ledger_id`、带正负号的变动量 `delta`、变动前后余额 `balance_before` 和 `balance_after`、发放或扣除原因 `reason` 和 UTC 时间 `created_at`。升级前未区分公开原因和内部备注、缺少匹配操作或原因空白时，`reason` 返回空字符串。接口不返回内部备注、操作员身份或内部操作编号。

有下一页时，`data.next_before` 为本页最后一笔流水号。将它原样传给 `before`，例如 `GET /v1/points/history?limit=5&before=123`，只查询流水号小于 123 的记录。`next_before` 为 `null` 时已到末页。流水号使用无前导零的十进制正整数字符串，请保留字符串以免丢失精度。

### 其他玩法如何使用

服务端调用 `repo.changeInventory` 一次完成一笔业务的全部扣减和发放。下例展示配方结算。实际消耗、奖励和可领取资格由相应业务模块决定。没有面向玩家的通用增减接口。

```js
// identity 由 core/player.js 的 playerIdentity(req, cfg) 解析。
const { result, inventory } = await repo.changeInventory(identity, {
  reason: "craft",
  requestKey: orderId,
  costs: { energy: 5 },
  rewards: { toys: 1 },
});
```

- 纯发放可以省略 `costs`，纯消耗可以省略 `rewards`。数量须为正整数，结算后的持有量范围为 0 到 4294967295。即使本次也会发放同一资源，操作前仍须付得起全部费用。没有净变化的请求会被拒绝。
- `reason` 使用小写字母开头，最多 64 个字符。`player_init` 和 `wish` 由对应模块保留。请求编号在同一玩家所有资产业务间共享，建议带业务前缀。相同请求重试返回原流水和当前库存，改参数复用编号会得到 `409 REQUEST_KEY_REUSED`。
- 涉及抽取、领取状态或订单落库的业务可参考 [祈愿事务](src/modules/wish/mysql.js)，让业务写入与资产流水共用同一连接和事务。避免分两次调用分别扣费、发放。

## 新玩家初始资源

在 [PlayerInit.xlsx](../config/tables/PlayerInit.xlsx) 中只填建号时赠送的物品，操作见[配表说明](../client/README.md#新玩家初始资源)。编号引用 [Resource.xlsx](../config/tables/Resource.xlsx) 中的普通资源或 [WishSkin.xlsx](../config/tables/WishSkin.xlsx) 中已启用的皮肤。服务端从 [PlayerInit.json](src/config/tables/PlayerInit.json) 读取数量，忽略客户端传入的库存。数量填 0 或删行可取消赠送，清空数据行可让新玩家以空库存开始。积分单独建账，初始余额仍为 0。

1. 首次接入 MySQL 或新增物品编号时，用建库账号在目标库执行 [003_player_resources.sql](database/seeds/003_player_resources.sql)。这份 SQL 由 `Resource.xlsx` 和 `WishSkin.xlsx` 生成，只向 `game_items` 补充缺失的 `resource.` 目录项，默认关闭积分兑换，可重复执行。只改新手赠送清单无需再导入 SQL。
2. 在 `backend` 运行 `npm run build:function`。在可访问目标库且设置了 MySQL 环境变量的环境运行 `npm run check:setup`，核对完整物品目录、初始赠送和祈愿所需的编号。发布更新后的 `game-api`。若使用本地内存模式，重新启动服务即可加载新配置。
3. 用全新游客或平台身份验证登录结果。登录及绑定响应中的 `data.player.inventory` 是账号当前库存，例如 `{"energy":80,"coin":10000,"gem":1600,"packs":3}`。未持有的项目省略，空库存为 `{}`。

服务端只在创建新玩家时发放一次。MySQL 在同一事务内写入玩家、身份、积分账户及 `game_inventory`。缺少物品目录时返回 `INITIAL_INVENTORY_UNAVAILABLE` 并回滚建号。重新登录、绑定、换设备和改表均不补发，老玩家保留原库存。

## 皮肤祈愿

默认奖池 `moon`「月下星愿」每抽消耗 160 星钻，十连消耗 1600 星钻。**每 10 抽内至少有一件 4 星或 5 星皮肤**。前 9 抽都没达到 4 星时，第 10 抽只从 4 星和 5 星皮肤中按权重抽取。提前命中也会立即清零，十连中剩余的抽数从头累计。

当前 8 套皮肤等权，普通抽取每套概率 12.5%。触发保底时，4 星的 `char001006`、`char003604` 和 5 星的 `char001092` 各占三分之一。重复皮肤累计数量。游客和平台账号都按奖池配置扣除账号库存。

### 调用流程

1. 无需登录即可请求 `GET /v1/wish/pools`，`data.items` 按配表顺序列出当前开放的奖池。`GET /v1/wish/pool?pool_id=moon` 查询单池，省略 `pool_id` 时选第一个开放池。
2. 展示 `pool_id`、`name`、`cost_id`、`unit_cost`、`counts`、`start_at`、`end_at`、`pity_count`、`pity_stars` 和 `rewards`。每项奖品含皮肤编号 `id`、星级 `stars`、权重 `weight`，以及以 0 到 1 表示的普通抽取概率 `probability` 和保底抽取概率 `pity_probability`。保底关闭时后者均为 0。
3. 使用登录取得的玩家令牌发起单抽或十连。每次点击生成新的 `request_key`，可用 1 到 128 个英文字母、数字和 `_.:-`。**超时后按原请求体重试**。省略 `pool_id` 的旧客户端也可继续抽取首个开放池，重试时保持省略。

```http
POST /v1/wish/draw
Authorization: Bearer <game_token>
Content-Type: application/json

{"pool_id":"moon","count":10,"request_key":"wish-123456","pool_version":"<从奖池接口取得的版本>"}
```

成功响应包含 `data.result` 和 `data.inventory`。

| 字段 | 用途 |
|---|---|
| `result.operation_id`、`player_id`、`request_key`、`pool_id`、`pool_version`、`created_at` | 核对订单、归属、奖池和 UTC 抽取时间 |
| `result.count`、`cost_id`、`cost`、`cost_before`、`cost_after` | 抽取次数、消耗的资源编号、总费用和扣费前后余额 |
| `result.gem_before`、`gem_after` | 兼容旧客户端的星钻余额。消耗其他资源时两者相同 |
| `result.pity_before`、`pity_after` | 本次结算前后，连续未命中保底星级的抽数 |
| `result.pity_draws` | 本单强制保底的序号，从 1 开始。普通抽取提前命中不记录在此数组 |
| `result.rewards`、`new_skin_ids` | 按顺序排列的皮肤编号数组，保留重复项。后者仅含首次获得的编号并去重 |
| `inventory` | 当前库存，省略数量为零的物品。重试返回原订单和最新库存 |

`GET /v1/wish/history?limit=20` 从新到旧返回本人的 `data.items` 和 `data.inventory`，默认 20 笔，范围 1 到 50。可用 `request_key` 查单笔。省略 `pool_id` 时跨池查询，包括升级前的旧单。

`GET /v1/wish/history?pool_id=moon&limit=1` 只查该池，并返回 `data.pity_after`。即使同时指定旧请求编号，这个字段仍表示该池最新进度。没有记录时从 0 开始。进度按玩家和奖池编号分别累计，重登、绑定平台和同池调价都会保留。新活动需要独立进度时使用新池编号。

| HTTP 状态 | 错误码 | 处理方式 |
|---|---|---|
| 400 | `INVALID_REQUEST` | 检查字段和次数，次数必须为数字 1 或 10 |
| 401 / 403 | `UNAUTHENTICATED`、`GUEST_ALREADY_BOUND`、`PLAYER_BLOCKED` | 重新登录、改用已绑定的平台或提示账号受限 |
| 404 / 409 | `WISH_POOL_NOT_FOUND`、`WISH_POOL_CLOSED` | 奖池不存在或未开放，重新获取开放列表 |
| 409 | `INSUFFICIENT_GEMS`、`INSUFFICIENT_ASSET`、`INVENTORY_LIMIT` | 提示具体资源不足或库存已满 |
| 409 | `REQUEST_KEY_REUSED` | 同一玩家使用已有请求编号提交不同参数，先核对历史 |
| 409 | `WISH_POOL_CHANGED` | 重新拉取并展示奖池，待玩家确认后再发起新抽取 |
| 503 | `WISH_CATALOG_UNAVAILABLE` | 暂停新抽取，核对物品目录 |

### 配表和上线

| 工作簿 | 配置方法 |
|---|---|
| [WishPool.xlsx](../config/tables/WishPool.xlsx) | 每行一个池。编号以英文字母开头，可含字母、数字、下划线和连字符，最长 64 位。`enabled` 为 0 或 1。`costId` 引用普通资源编号，当前客户端支持 `energy`、`coin`、`gem`、`packs`、`toys`、`cards`。单价 `unitCost` 为 1 到 429496729 的整数 |
| [WishReward.xlsx](../config/tables/WishReward.xlsx) | 每个奖池编号和皮肤编号组成唯一一行，`weight` 为正数，可用小数。同一皮肤可在多个池中设置不同权重 |
| [WishSkin.xlsx](../config/tables/WishSkin.xlsx) | 奖品必须启用，`stars` 为 1 至 5 的整数。导表时皮肤编号自动进入物品目录。仅在建号时也要赠送该皮肤的情况下才填写 [PlayerInit.xlsx](../config/tables/PlayerInit.xlsx) |

`WishPool` 的 `startAt`、`endAt` 使用北京时间 UTC+8，格式为 `YYYY-MM-DD HH:mm:ss`，含开始时刻、不含结束时刻。任一端留空表示该端不限。`pityCount` 为 0 至 1000000 的整数，0 关闭保底。启用时 `pityStars` 填 1 至 5 的整数，奖池中至少要有一项达到该星级。停用的池也会校验。

1. 按[统一导表流程](../client/README.md#oops-通用配表)在仓库根目录运行 `npm --prefix client run table:sync`，或双击[导出配表.bat](../config/导出配表.bat)。普通资源、新手赠送、奖池、奖品和皮肤五张表统一导出到 [src/config/tables/](src/config/tables/)，沿用 Excel 文件名，仅将扩展名改为 `.json`。新增物品编号后，在目标库执行[物品目录 SQL](database/seeds/003_player_resources.sql)。
2. 在 `backend` 运行 `npm run table:wish` 校验已导出的表，再运行 `npm test` 和 `npm run build:function`。后端构建独立校验随包配置，发布新包后生效。发布前在目标数据库环境运行 `npm run check:setup`，检查消耗和所有奖品编号。
3. 服务端按[祈愿事务](src/modules/wish/mysql.js)锁定玩家、复核身份并检查旧单。新请求校验奖池版本、开放时间、物品目录和余额，再扣费并发奖。订单为 `item_use`，物品为 `resource.<cost_id>`，数量为本次费用，`reason` 为 `wish`。保底进度随订单保存在 `game_operations.result_json`，与 `game_asset_ledger`、库存一起提交或回滚。

## 游客账号登录与绑定

`POST /v1/auth/guest`：首次发送 `{}`，服务端在玩家表创建账号，返回
`game_token`、`expires_at`、`player` 和 `guest_key`。后续发送
`{"guest_key":"首次返回的凭证"}`，复用玩家并签发新的登录 token。
游客同样遵守账号封禁检查；无效凭证返回 401，不自动创建替代账号。

`guest_key` 是长期登录凭证，应只保存在客户端本机，不写日志、不公开；数据库
身份表仅保存其 SHA-256 摘要（issuer 为 `guest:device`）。使用现有玩家与身份表，无需迁移表结构。
未绑定时退出登录保留凭证，清除本机存储后再次游客登录将创建新账号。
旧版客户端生成的 guest id 不能用作游客凭证。游客退出后登录同一角色，库存、收藏和保底进度都会保留。
Creator 本机预览可直接使用开发模式的回环跨域支持。其他 Web 跨域请求需要在对应后端设置 `CORS_ORIGIN` 允许页面来源。先部署后端新接口，再发布客户端。

### 从游客升级为平台账号

玩家在小游戏大厅点头像或设置，选择「绑定微信」或「绑定抖音」，确认当前平台账号是本人所有。
入口参考 [Free Fire 的游客账号保护](https://ffsupport.garena.com/hc/en-us/articles/8959458809370-Account-Protection-How-To-Protect-Your-Account)。
冲突处理参考 [Unity 的外部身份关联规则](https://docs.unity.com/en-us/authentication/identity-management)。
本项目首版只允许游客升级一次，不支持换绑、解绑、合并或同时绑定两个平台。

1. 客户端保留游客会话，重新调用当前宿主的登录接口。向对应绑定接口提交 `Authorization: Bearer <游客 game_token>` 和 `{"code":"新授权码"}`，每次重试都重新取码。服务端拒绝匿名码、玩家 ID 和其他自报身份字段。平台登录凭证由服务端核验，见 [腾讯云微信登录说明](https://docs.cloudbase.net/recipes/migrate-wxcloud-to-cloudbase) 与 [抖音小游戏 code2Session](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/log-in/code-2-session/)。
2. 服务端从游客令牌定位玩家，锁住 `game_players` 对应行，在事务中检查玩家状态和已有绑定。仅向 `game_player_identities` 新增平台身份，沿用原 `player_id`、昵称、积分账户、流水和服务端库存。平台身份由 `(issuer, subject)` 主键保证唯一，无需改表或增加数据库权限。
3. 成功时返回普通平台登录格式，`player.is_new=false`，不返回 `guest_key`。客户端核对玩家 ID 和平台后立即使用返回的令牌和库存，移除本机旧游客凭证。服务端保留游客摘要用于核对重试，拒绝旧游客续登和旧游客令牌的玩家操作。
4. 换设备后在同一个小游戏、同一 AppID 下用原平台账号一键登录即可恢复原角色。登录和绑定分开，普通微信或抖音登录遇到新身份会创建独立角色。

| 情况 | 服务端行为 | 客户端处理 |
|---|---|---|
| 已有独立的平台角色 | 409 `PLATFORM_ALREADY_BOUND` | 两个角色保持独立，可继续使用游客账号或退出后登录平台角色 |
| 绑定已提交，响应丢失 | 同一有效游客令牌和同一平台身份重新验真可返回原玩家 | 重试绑定或直接用该平台登录 |
| 已绑定后尝试改绑或游客续登 | 409 或 401 `GUEST_ALREADY_BOUND` | 提示用原平台登录，续登时只清理对应旧凭证 |
| 令牌过期、来源错误或账号被封禁 | 401 `UNAUTHENTICATED`、403 `GUEST_REQUIRED` 或 403 `PLAYER_BLOCKED` | 不修改身份映射 |

### 发布和验收

先部署包含绑定路由的 `game-api`，再发布小游戏客户端。已有平台登录配置可复用。所有云函数实例均需使用含游客失效检查的版本，避免旧版本继续接受已升级游客凭证。
新版玩家令牌包含 `player_id`。测试环境的 GM 自助接口也会核对该字段，持旧版令牌的测试玩家需重新登录，防止删号前的令牌操作后来绑定的角色。

用两个测试账号验收。先用未注册的微信或抖音绑定游客，在另一台设备登录，核对两次响应的 `player.player_id` 和管理后台余额。再让另一个游客绑定同一平台账号，应提示冲突且双方仍可分别登录。验证过程不记录令牌、授权码或游客凭证。

## 部署前依赖与初始化检查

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
11 张表及所需列/SELECT 权限、游客身份唯一键、资产流水索引、物品目录，以及启用的 owner 管理员。
输出 `OK / WARN / FAIL / SKIP`，存在 `FAIL` 时退出码为 1，否则为 0。
退出码 0 不代表完整业务联调成功，尤其是 `--skip-db` 或 memory 模式。
脚本不打印密码或 token，也不安装依赖、建表、修改权限或写入种子。
检查不覆盖全部类型、索引、外键与写权限；仍需云端验证游客建号和重复登录。
缺依赖按提示执行 `npm ci --omit=dev`；缺表或初始管理员按
[数据库说明](database/README.md) 和 `database/console_steps/` 中步骤补齐。
