# TrendyToys 服务端架构

游戏业务集中在一个 Node.js HTTP 服务 `game-api`。玩家和运营人员从不同入口登录，业务请求最终都由这个服务处理。玩家的正式资产由服务端按 `player_id` 读写。

## 一张图看清运行关系

```mermaid
flowchart TB
    game["Cocos 客户端<br/>游客、微信、抖音"] -->|构建包| gateway["对应环境 HTTP 网关"]
    game -->|Creator 预览| local["127.0.0.1:9000"]
    web["运营管理网页 admin-web"] -->|登录和管理请求| gateway
    web -->|本机开发| local
    gateway --> api["game-api HTTP 服务<br/>src/index.js"]
    local --> api
    api -->|平台授权码换身份| platform["微信、抖音平台接口"]
    config["随服务发布的 JSON<br/>物品目录、初始资源、奖池"] --> api
    api --> account["账号模块"]
    api --> wish["祈愿模块"]
    account -->|建号发放| inventory["统一资产模块"]
    wish -->|扣费与发奖| inventory
    inventory --> repo["仓储接口"]
    account --> repo
    api -->|运营积分| repo
    repo -->|TCP| tcp["pg 连接池"]
    tcp --> db[("当前环境 PostgreSQL<br/>game_private")]
```

[客户端自动选服](../client/README.md#自动选择游戏服务器)时，Creator 预览连接本机，常规调试构建连接测试网关，正式构建连接独立正式网关。各环境独立运行 `game-api`，玩家和管理后台使用相同的业务接口。数据库访问方式由服务端的 [config.js](src/config.js) 和 [repositories/index.js](src/repositories/index.js) 决定。

本机开发库 `game_dev` 与测试库 `game_test` 都使用 `DB_DRIVER=postgres` 和相同的 PostgreSQL 直连实现。各环境有独立的数据、用户密码和令牌签名密钥。本机开发服直接监听 `127.0.0.1:9000`。

[私有测试部署](../deploy/README.md)使用 [start-test.cmd](../deploy/start-test.cmd) 启动本机预览。启动时校验客户端、热更资源和管理后台文件与云端发布版本一致，随后在 `127.0.0.1:17890` 提供这些静态文件。预览脚本通过 Workbench CLI 将同源 `/game-api/` 请求送到测试服。云端预览程序访问仅监听 `127.0.0.1:17880` 的 Nginx，Nginx 去掉此前缀后转发到 Node.js。

- 服务端使用 `game_app` 操作 `game_private` 中的 11 张游戏表。表均启用行级安全（RLS）。删号由可选的 `game_gm` 登录单独执行，管理网页和客户端无法直接访问数据库。
- 以维护角色完成[建表、授权、物品目录与管理员初始化](database/README.md#tcp-直连部署)后，用应用角色预检再发布应用。数据库不可用时返回错误。非生产测试可显式启用 `DB_DRIVER=memory`。
- [管理后台](admin-web/app.js)使用 [管理员登录接口](src/admin/login.js) 获取短期令牌。所有管理请求通过 `game_admins` 复核权限。开发登录仅供本机使用。

## 读代码从哪里开始

| 关注点 | 主要入口 | 责任 |
|---|---|---|
| HTTP 服务 | [index.js](src/index.js) → [http.js](src/http.js) | 启动、请求编号、跨域、路由分发、统一响应和错误处理 |
| 公共能力 | [TCP 连接池](src/core/database.js)、[player.js](src/core/player.js)、[requests.js](src/core/requests.js) | 连接池和事务、玩家身份校验、请求编号与历史查询参数 |
| 玩家账号 | [路由](src/modules/account/routes.js)、[登录服务](src/modules/account/service.js)、[TCP](src/modules/account/postgres.js) | 游客凭证、平台身份验证、首次建号、绑定和签发令牌 |
| 统一资产 | [路由](src/modules/inventory/routes.js)、[结算规则](src/modules/inventory/service.js)、[TCP](src/modules/inventory/postgres.js)、[内存](src/modules/inventory/memory.js) | 校验资产、检查费用、合并变动、更新库存、记录流水和重试去重 |
| 玩家积分 | [路由](src/modules/points/routes.js)、[分页规则](src/modules/points/service.js)、[TCP](src/modules/points/postgres.js)、[内存](src/modules/points/memory.js) | 玩家按流水号分页查询自己的积分变动、原因及当前余额 |
| 皮肤祈愿 | [路由](src/modules/wish/routes.js)、[祈愿服务](src/modules/wish/service.js)、[奖池](src/lib/wishPool.js)、[TCP 订单](src/modules/wish/postgres.js) | 决定抽取价格、中奖皮肤、首次获得标记和订单内容 |
| 运营后台 | [admin-web/app.js](admin-web/app.js)、[后台认证](src/admin/login.js)、[auth.js](src/auth.js)、[管理路由](src/admin/routes.js)、[TCP](src/admin/postgres.js) | 管理员认证、查玩家、[创建游客及编辑资料](src/admin/players.js)、[代绑联系方式](src/admin/contacts.js)、发放和扣除积分、查询记录和删号 |
| 测试工具 | [gm.js](src/admin/gm.js) | `GM_SELF_DELETE_ENABLED` 同时控制自助删号和自助加积分。发布环境应显式关闭 |
| 模块组装 | [postgres.js](src/repositories/postgres.js)、[memory.js](src/repositories/memory.js) | 选择对应的账号、资产、祈愿和运营实现，组装服务端使用的仓库接口 |

代码按业务划分模块。路由解析请求，业务服务计算规则，PostgreSQL 和内存实现共用资产结算函数。账号模块和祈愿模块都通过资产模块写入库存。祈愿的抽取规则由 JS 统一实现，仓储负责一致性校验和结果持久化。

## 玩家身份和资产

**一名玩家可以有多个身份记录，所有资产归属同一个 `player_id`。**

1. 首次游客登录由服务端生成 `guest_key`，数据库保存摘要。首次平台登录则用平台返回的身份查找玩家。新角色、身份、积分账户和初始库存一起提交。
2. 登录成功返回短期 `game_token` 和库存快照。游客再次登录用原凭证查找原角色。续登、绑定和修改初始表都不会重新发放资源。
3. 绑定微信或抖音时，服务端验证游客令牌和平台授权，锁住原玩家，再关联平台身份。目前只支持绑定一个平台。已被其他玩家使用的平台身份会触发冲突，双方资产保持原样。
4. 绑定成功后，玩家用平台身份继续操作同一角色。旧游客凭证不能续登，旧游客令牌不能继续抽奖。绑定结果丢失时，使用相同平台身份可确认原绑定。

[数据库定义](database/001_init_postgres.sql) 中共有 11 张表。

| 数据归属 | 表 | 实际用途 |
|---|---|---|
| 角色与登录 | `game_players`、`game_player_identities` | 角色资料、状态及可选的联系方式保存在玩家表。登录身份按 `(issuer, subject)` 唯一定位玩家，后台登记的手机号和邮箱不参与认证 |
| 正式库存 | `game_items`、`game_inventory` | 物品目录、每名玩家的物品数量。星钻为 `resource.gem`，皮肤如 `resource.char001001` |
| 资产流水 | `game_asset_ledger` | 每笔资产操作保存一条流水，含来源、请求编号、操作编号和各项净变动。按玩家和请求编号唯一 |
| 运营积分 | `game_point_accounts`、`game_point_ledger` | 积分余额及变动前后明细，独立于星钻。管理后台发积分不会增加抽奖余额 |
| 审计与重试 | `game_operations` | 记录操作人、请求编号、请求摘要和结算结果。祈愿记为 `item_use`，积分发放记为 `admin_grant`，扣除记为 `admin_deduct` |
| 管理权限 | `game_admins` | 管理员 UID、启用状态、角色、单次和每日额度 |
| 预留玩法 | `game_sessions`、`game_reward_rules` | 已定义玩法会话和奖励规则表。当前路由尚未提供对局结算、积分兑换等接口 |

## 一次正式十连怎么结算

游客和平台账号在 [WishStage](../client/assets/script/game/view/WishStage.ts) 发起祈愿。[AccountWish](../client/assets/script/game/wish/AccountWish.ts) 按玩家编号保存待确认请求并核对订单，服务端负责抽取、扣费和发奖。

```mermaid
sequenceDiagram
    participant C as 游戏客户端
    participant A as game-api
    participant D as PostgreSQL
    C->>A: GET /v1/wish/pools
    A-->>C: 开放奖池、版本、价格、保底条件与概率
    C->>A: GET /v1/wish/history?pool_id=moon&limit=1
    A-->>C: 当前库存和该池保底进度
    C->>A: POST /v1/wish/draw，令牌、池编号、次数、版本、请求编号
    A->>D: BEGIN，锁定玩家并复核身份，加载请求回执和库存
    alt 已有匹配回执
        A->>A: 校验请求摘要并复用原订单
    else 新请求
        A->>D: 读取当前奖池保底进度，核验物品目录
        A->>A: JS 校验版本、开放时间和费用，逐抽计算奖励及保底
        A->>D: 在同一连接写入库存、流水和订单
    end
    alt 检查或写入失败
        A->>D: ROLLBACK
        A-->>C: 返回错误
    else 成功
        A->>D: COMMIT
        A-->>C: 返回订单结果和当前库存
    end
```

[祈愿仓储](src/modules/wish/postgres.js) 和 [资产仓储](src/modules/inventory/postgres.js) 在同一连接的事务内锁定玩家，避免并发重复扣费。奖池版本 `pool_version` 由 [JS 祈愿服务](src/modules/wish/service.js) 对照随服务发布的配置校验。开发与测试共用以下重试和保底规则。

- 同一笔操作超时后，保留原 `request_key`、池编号、次数和版本。重试优先返回原订单，换池、改价或活动结束不会重复扣费。省略 `pool_id` 的旧请求沿用原请求摘要。
- 默认池 `moon` 每抽消耗 160 星钻，10 抽内至少命中一次 4 星或 5 星。达到门槛立即清零，连续 9 抽未命中则第 10 抽按符合条件的奖品权重抽取。十连按抽取顺序逐次计算。重复皮肤叠加，数量为零的库存项省略。
- PostgreSQL 按玩家和 `pool_id` 查找最后一笔成功祈愿，由 `game_asset_ledger.ledger_id` 倒序确定先后，从 `game_operations.result_json` 取 `pity_after`。登录、平台绑定、同编号奖池调价都保留进度。旧单没有池编号，仍可查询和重试。`GET /v1/wish/history?pool_id=moon` 返回当前进度。

## 账号和运营积分

- **首次建号** 由[账号模块](src/modules/account/postgres.js)在同一事务写入角色、登录身份、积分账户，并调用 `grantInitial` 保存初始库存和对应的 `player_init` 流水。并发复登沿用已有角色。
- **资料和调分** 由[管理仓储](src/admin/postgres.js)在数据库事务中重新锁定管理员及相关玩家数据，使用 `resolveProfile`、`resolveContacts` 和 `settlePoints` 等规则校验。调分的回执、余额和流水在同一事务提交。每日额度按上海自然日计算。
- **积分原因** 通过[积分调整](src/admin/service.js)分开保存玩家可见的 `reason` 与后台专用的 `internal_note`。无备注时写入空字符串，非空备注参与请求去重校验。[积分查询](src/modules/points/postgres.js)按 `player_id` 和 `operation_id` 关联流水与操作记录，仅在 `internal_note IS NOT NULL` 时返回公开原因。缺少操作记录或公开原因与内部备注未分开的历史记录，玩家看到的原因留空。玩家接口不返回内部备注。
- **运营记录** 只列出积分发放和扣除。核查祈愿可用 `operation_id` 关联祈愿订单和资产流水。

## 从 Excel 到线上规则

| 调整内容 | 策划表或代码 | 服务端读取位置 |
|---|---|---|
| 普通资源编号和名称 | [Resource.xlsx](../config/tables/Resource.xlsx) | [Resource.json](src/config/tables/Resource.json) |
| 皮肤编号、启用状态和星级 | [WishSkin.xlsx](../config/tables/WishSkin.xlsx) | [WishSkin.json](src/config/tables/WishSkin.json) |
| 建号时赠送的物品和数量 | [PlayerInit.xlsx](../config/tables/PlayerInit.xlsx) | [PlayerInit.json](src/config/tables/PlayerInit.json)，目前发放 80 体力、10000 金币、1600 星钻、3 卡包 |
| 奖池、消耗、时间、保底次数和最低星级 | [WishPool.xlsx](../config/tables/WishPool.xlsx) | [WishPool.json](src/config/tables/WishPool.json) |
| 每个池内的皮肤和权重 | [WishReward.xlsx](../config/tables/WishReward.xlsx) | [WishReward.json](src/config/tables/WishReward.json) |

1. 从仓库根目录运行 `npm --prefix client run table:sync`。[统一导表脚本](../client/tools/run-excel-to-json.js) 使用 Oops 生成以上五张服务端表。后端的 `table:wish` 和服务启动都使用[同一套规则](src/lib/wishPool.js)独立校验祈愿配置。字段约束见[配表和上线](README.md#配表和上线)。
2. 首次初始化或新增物品编号时，在目标库的游戏 schema 下执行 [003_player_resources.sql](database/seeds/003_player_resources.sql) 补齐物品目录。脚本由 `Resource.xlsx` 和 `WishSkin.xlsx` 生成。`PlayerInit` 的赠送清单只在建号时生效，调整清单不改变目录和已有库存。
3. 在 `backend` 运行 `npm test`。在配置了本机专用开发库及 GM 清理角色时，运行 `npm run test:postgres` 进行真实写入测试。按目标环境配置运行只读的 `npm run check:setup`，核对表、权限、约束和目录。
4. 发布 `game-api` 后检查 `/healthz`、`/readyz` 和 `/v1/wish/pools`。三个地址分别验证进程响应、仓库连通性、业务路由与奖池版本。Git 推送、客户端热更新和服务端发布是三个独立步骤。

## 下一步建议

- **部署正式环境。** 正式服尚未部署。准备独立数据库和 HTTPS 网关后，在[客户端配置](../client/assets/resources/config.json)填写 `config.prod.httpServer`。正式包构建和启动均会拒绝空地址、非 HTTPS、回环地址和测试网关。
- **复用统一资产接口。** 后续商城、开包、任务先在服务端确定资格、消耗和奖励，再按[接入示例](README.md#其他玩法如何使用)结算。需要额外保存业务订单的玩法可参考祈愿模块。

详细接口和部署步骤见 [README](README.md) 与 [数据库说明](database/README.md)。
