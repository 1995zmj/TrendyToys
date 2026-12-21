// Render API content as text, including player names, IDs and operator notes.
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

export function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
}

const names = new Intl.NumberFormat("zh-CN");
export const number = value => names.format(value);
const time = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function date(value) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return "—";
  const [day, clock] = time.format(d).replaceAll("/", "-").split(" ");
  return `<time title="北京时间">${day} <span>${clock}</span></time>`;
}

export const displayName = player => player.display_name || player.player_display_name || "未命名玩家";
export const canManagePlayers = admin => ["owner", "operator"].includes(admin.role);
const remaining = (admin, action) => Math.max(0, admin.daily_grant_limit -
  (action === "deduct" ? admin.daily_deducted : admin.daily_granted));

export function adjustmentCap(admin, player, action) {
  if (!canManagePlayers(admin) || player.status !== "active") return 0;
  const available = action === "deduct" ? player.balance : 4294967295 - player.balance;
  return Math.max(0, Math.min(admin.per_grant_limit, remaining(admin, action), available));
}

export function overview(admin) {
  if (!canManagePlayers(admin)) {
    return `<div class="readonly">${icon("shield")}<h2>只读模式</h2><p>可查看玩家信息和积分调整记录</p></div>`;
  }
  function quota(action, label, used) {
    const left = remaining(admin, action);
    return `<div class="quota">
      <div class="stat-label"><img src="coin.svg" alt="" />今日可${label}</div>
      <div class="quota-value">${number(left)}<span>积分</span></div>
      <div class="quota-track">
        <progress aria-label="今日可${label}" value="${left}" max="${admin.daily_grant_limit || 1}"></progress>
        <span>已${label} ${number(used)}</span>
      </div>
    </div>`;
  }
  return `${quota("grant", "发放", admin.daily_granted)}
    ${quota("deduct", "扣除", admin.daily_deducted)}
    <div class="stat"><div class="stat-label">${icon("limit")}单次上限</div>
      <strong>${number(admin.per_grant_limit)}</strong>
      <div>每日各限 ${number(admin.daily_grant_limit)}</div></div>`;
}

const statusLabels = { active: "正常", blocked: "已封禁", completed: "已完成", pending: "处理中" };
function badge(status) {
  if (!Object.hasOwn(statusLabels, status)) return "未知";
  return `<span class="badge ${status}">${statusLabels[status]}</span>`;
}

function identifier(value, label, full = false) {
  if (!value) return "—";
  const id = escapeHtml(value);
  const short = full ? id : escapeHtml(value.slice(0, 8) + "…" + value.slice(-4));
  return `<div class="identifier">
      <span title="${id}">${short}</span>
      <button type="button" data-copy="${id}" aria-label="复制${label}" title="复制${label}">${icon("copy")}</button>
    </div>`;
}

export function identity(player, full = false) {
  const id = player.player_id;
  const variant = (parseInt(id[0], 16) + 3) % 4;
  const name = escapeHtml(displayName(player));
  return `<div class="identity">
      <span class="avatar avatar-${variant}" aria-hidden="true"></span>
      <div class="who">
        ${full ? `<strong>${name}</strong> ${badge(player.status)}`
          : `<button class="player-name" title="${name}" data-detail="${escapeHtml(id)}">${name}</button>`}
        ${identifier(id, "玩家 ID", full)}
      </div>
    </div>`;
}

export function placeholder(text, action = "") {
  return `<div class="empty">${icon("empty")}<span>${escapeHtml(text)}</span>${action}</div>`;
}

function adjustmentButtons(player, admin) {
  if (!canManagePlayers(admin)) return "";
  function button(action, label, symbol, limitReason) {
    const disabled = adjustmentCap(admin, player, action) < 1;
    const reason = player.status !== "active" ? "当前账号状态无法调整积分" : limitReason;
    return `<button class="adjust-button ${action}" data-${action}="${escapeHtml(player.player_id)}"
      aria-label="${label}积分" ${disabled ? `disabled title="${reason}"` : ""}>
      ${icon(symbol)}<span>${label}<span>积分</span></span></button>`;
  }
  return button("grant", "发放", "plus", "没有可用发放额度或玩家余额已达上限") +
    button("deduct", "扣除", "minus", player.balance > 0 ? "没有可用扣除额度" : "玩家当前没有积分");
}

const pageSize = 10;
function paginate(items, page, target, limitNote) {
  const last = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, last);
  const control = (n, content, label) => `<button data-pager="${target}" data-index="${n}" aria-label="${label}"
    ${n === current ? 'aria-current="page"' : ""} ${n < 1 || n > last ? "disabled" : ""}>${content}</button>`;
  const controls = last > 1 ? `<div class="pager">
    ${control(current - 1, icon("prev"), "上一页")}
    <span>${current} / ${last}</span>${control(current + 1, icon("next"), "下一页")}</div>` : "";
  return {
    rows: items.slice((current - 1) * pageSize, current * pageSize),
    footer: controls || limitNote ? `<div class="pager-bar"><small>${limitNote}</small>${controls}</div>` : "",
  };
}

export function playersTable(players, admin, { page, status, sortKey, direction }) {
  const items = players.filter(p => !status || p.status === status);
  const note = players.length >= 100 ? "仅显示前 100 条搜索结果，筛选和排序限于这些玩家" : "";
  if (sortKey) {
    const get = p => sortKey === "balance" ? Number(p.balance) : Date.parse(p.created_at);
    items.sort((a, b) => direction * (get(a) - get(b)));
  }
  function heading(key, label) {
    const sorted = sortKey === key;
    const order = direction === 1 ? "ascending" : "descending";
    return `<th aria-sort="${sorted ? order : "none"}"><button data-sort="${key}">
      ${label}${icon(sorted ? "up" : "sort")}</button></th>`;
  }
  const { rows, footer } = paginate(items, page, "players", note);
  return {
    count: items.length,
    html: !rows.length ? placeholder("没有符合条件的玩家", '<button class="link" data-reset>清除筛选</button>') + footer
      : `<table class="players">
        <thead><tr><th>玩家信息</th><th>账号状态</th>${heading("balance", "积分余额")}
          ${heading("created_at", "注册时间")}<th>操作</th></tr></thead>
        <tbody>${rows.map(p => `<tr>
          <td>${identity(p)}</td>
          <td>${badge(p.status)}</td>
          <td><span class="points"><img src="coin.svg" alt="" />${number(p.balance)}</span></td>
          <td>${date(p.created_at)}</td>
          <td><div class="row-actions">
            <button class="link" data-detail="${escapeHtml(p.player_id)}"><span>查看</span>详情</button>
            ${adjustmentButtons(p, admin)}</div></td>
        </tr>`).join("")}</tbody>
      </table>${footer}`,
  };
}

function delta(value) {
  return `<strong class="delta ${value > 0 ? "gain" : value < 0 ? "loss" : ""}">${value > 0 ? "+" : ""}${number(value)}</strong>`;
}

const kinds = {
  game_reward: "游玩奖励", item_exchange: "物品兑换", item_use: "物品使用",
  admin_grant: "后台发放", admin_deduct: "后台扣除",
};

function operationButton(record) {
  return `<button type="button" class="link" data-operation="${escapeHtml(record.operation_id)}" aria-haspopup="dialog">详情</button>`;
}

export function operationDetail(record, admin, player) {
  const { admin_id, kind, points_delta, balance_before, balance_after } = record;
  const adjustment = kind === "admin_grant" || kind === "admin_deduct";
  const ledger = record.ledger_id != null;
  const balance = amount => amount == null ? "—" : number(amount);
  const actor = admin_id === admin.admin_id ? escapeHtml(admin.display_name || "我") : "";
  return `<div class="operation-summary">
      <strong>${escapeHtml(kinds[kind] || kind || "积分变动")}</strong>${delta(ledger ? record.delta : points_delta)}${badge(record.status)}
    </div>
    <dl class="operation-facts">
      <dt>玩家</dt><dd>${escapeHtml(displayName(player))}${identifier(player.player_id, "玩家 ID", true)}</dd>
      <dt>积分余额</dt><dd class="operation-balance">${balance(balance_before)} ${icon("arrow")} ${balance(balance_after)}</dd>
      ${ledger ? `<dt>流水号</dt><dd>${escapeHtml(record.ledger_id)}</dd>` : ""}
      <dt>操作人</dt><dd>${admin_id ? actor + identifier(admin_id, "管理员 ID", true) : adjustment || !kind ? "—" : "玩家本人"}</dd>
      <dt>操作时间</dt><dd>${date(record.created_at)}</dd>
      <dt>操作编号</dt><dd>${identifier(record.operation_id, "操作编号", true)}</dd>
    </dl>
    <section class="operation-text">
      <h3>${adjustment ? "调整原因（玩家可见）" : "操作原因"}</h3>
      <p>${escapeHtml(record.reason || "未填写")}</p>
      <h3>内部备注（仅后台可见）</h3>
      <p>${escapeHtml(record.internal_note || "未填写")}</p>
    </section>`;
}

export function recordsTable(records, admin, { query, page }, preview) {
  const actor = r => r.admin_id === admin.admin_id ? (admin.display_name || "我") : r.admin_id;
  const keyword = query.trim().toLowerCase();
  const items = preview ? records.slice(0, 5) : records.filter(r =>
    [displayName(r), r.player_id, kinds[r.kind], r.reason, r.internal_note, actor(r), r.admin_id, r.operation_id].some(value =>
      String(value || "").toLowerCase().includes(keyword)));
  if (!items.length) {
    return placeholder(records.length >= 100 ? "最近 100 条中未找到匹配记录" :
      records.length ? "未找到匹配的积分调整记录" : "暂无积分调整记录");
  }
  const { rows, footer } = paginate(items, preview ? 1 : page, "records", !preview && records.length >= 100
    ? "仅显示最近 100 条积分调整记录，搜索限于这些记录" : "");
  return `<table class="records">
    <thead><tr><th>玩家信息</th><th>积分变动</th><th>调整类型</th><th>操作时间</th><th>操作</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td>${identity(r)}</td>
      <td>${delta(r.points_delta)}</td>
      <td>${escapeHtml(kinds[r.kind] || r.kind)}</td>
      <td>${date(r.created_at)}</td>
      <td>${operationButton(r)}</td>
    </tr>`).join("")}</tbody>
  </table>${footer}`;
}

export function playerDetail(p, admin) {
  const ledger = p.recent_ledger || [];
  const operations = p.recent_operations || [];
  const contacts = canManagePlayers(admin) && p.contacts;
  return `<div class="detail-body">
    ${identity(p, true)}
    <div class="balance-block">
      <div><small>当前余额</small><strong class="points"><img src="coin.svg" alt="" />${number(p.balance)}</strong></div>
      <div class="row-actions">${adjustmentButtons(p, admin)}</div>
    </div>
    <div class="row"><span>今日游玩获得</span><strong>${number(p.daily_awarded)} 积分</strong></div>
    <div class="row"><span>注册时间</span>${date(p.created_at)}</div>
    ${contacts ? `<dl class="contact-summary" aria-label="联系方式">
      <dt>手机号</dt><dd>${escapeHtml(contacts.phone || "未绑定")}</dd>
      <dt>邮箱</dt><dd>${escapeHtml(contacts.email || "未绑定")}</dd>
    </dl>` : ""}
    <div class="tabs">
      <button aria-pressed="true" data-tab="ledger">积分流水</button>
      <button aria-pressed="false" data-tab="operations">最近操作</button>
    </div>
    <div id="ledger">${ledger.length ? `<table>
      <thead><tr><th>时间</th><th>变动</th><th>操作</th></tr></thead>
      <tbody>${ledger.map(r => `<tr><td>${date(r.created_at)}</td><td>${delta(r.delta)}</td>
        <td>${operationButton(r)}</td></tr>`).join("")}</tbody>
    </table>` : placeholder("暂无积分流水")}</div>
    <div id="operations" hidden>${operations.length ? operations.map(r => `<div class="operation">
      <div><strong>${escapeHtml(kinds[r.kind] || r.kind)}</strong>${date(r.created_at)}</div>
      ${delta(r.points_delta)}${operationButton(r)}
    </div>`).join("") : placeholder("暂无操作记录")}</div>
    ${admin.role === "owner" ? `<details>
      <summary>更多操作</summary>
      <button id="delete-player-btn">${icon("delete")}删除账号</button>
    </details>` : ""}
  </div>`;
}
