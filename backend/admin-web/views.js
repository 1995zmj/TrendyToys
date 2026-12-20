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
export const canGrant = admin => ["owner", "operator"].includes(admin.role);
const remaining = admin => Math.max(0, admin.daily_grant_limit - admin.daily_granted);

export function grantCap(admin, player) {
  if (!canGrant(admin) || player.status !== "active") return 0;
  return Math.max(0, Math.min(admin.per_grant_limit, remaining(admin), 4294967295 - player.balance));
}

export function overview(admin) {
  if (!canGrant(admin)) {
    return `<div class="readonly">${icon("shield")}<h2>只读模式</h2><p>可查看玩家信息和发放记录</p></div>`;
  }
  const left = remaining(admin);
  return `<div class="quota">
      <div class="stat-label"><img src="coin.svg" alt="" />今日剩余额度</div>
      <div class="quota-value">${number(left)}<span>积分</span></div>
      <div class="quota-track">
        <progress aria-label="今日剩余额度" value="${left}" max="${admin.daily_grant_limit || 1}"></progress>
        <span>每日上限 ${number(admin.daily_grant_limit)}</span>
      </div>
    </div>
    <div class="stat"><div class="stat-label">${icon("send")}今日已发放</div>
      <strong>${number(admin.daily_granted)}</strong></div>
    <div class="stat"><div class="stat-label">${icon("limit")}单次上限</div>
      <strong>${number(admin.per_grant_limit)}</strong></div>`;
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

function grantButton(player, admin) {
  if (!canGrant(admin)) return "";
  const disabled = grantCap(admin, player) < 1;
  const reason = player.status !== "active" ? "当前账号状态无法发放" : "没有可用发放额度或玩家余额已达上限";
  return `<button class="grant-button" data-grant="${escapeHtml(player.player_id)}"
      ${disabled ? `disabled title="${reason}"` : ""}>${icon("plus")}发放积分</button>`;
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
            ${grantButton(p, admin)}</div></td>
        </tr>`).join("")}</tbody>
      </table>${footer}`,
  };
}

function delta(value) {
  return `<strong class="delta ${value > 0 ? "gain" : ""}">${value > 0 ? "+" : ""}${number(value)}</strong>`;
}

export function recordsTable(records, admin, { query, page }, preview) {
  const actor = r => r.admin_id === admin.admin_id ? (admin.display_name || "我") : r.admin_id;
  const keyword = query.trim().toLowerCase();
  const items = preview ? records.slice(0, 5) : records.filter(r =>
    [displayName(r), r.player_id, r.reason, actor(r), r.admin_id].some(value =>
      String(value || "").toLowerCase().includes(keyword)));
  if (!items.length) {
    return placeholder(records.length >= 100 ? "最近 100 条中未找到匹配记录" :
      records.length ? "未找到匹配的发放记录" : "暂无发放记录");
  }
  const { rows, footer } = paginate(items, preview ? 1 : page, "records", !preview && records.length >= 100
    ? "仅显示最近 100 条发放记录，搜索限于这些记录" : "");
  return `<table class="records">
    <thead><tr><th>玩家信息</th><th>发放积分</th><th>发放原因</th><th>操作人</th><th>发放时间</th><th>状态</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td>${identity(r)}</td>
      <td>${delta(r.points_delta)}</td>
      <td>${escapeHtml(r.reason || "—")}</td>
      <td>${r.admin_id === admin.admin_id ? escapeHtml(actor(r)) : identifier(r.admin_id, "管理员 ID")}</td>
      <td>${date(r.created_at)}</td>
      <td>${badge(r.status)}</td>
    </tr>`).join("")}</tbody>
  </table>${footer}`;
}

const kinds = { game_reward: "游玩奖励", item_exchange: "物品兑换", item_use: "物品使用", admin_grant: "后台发放" };

export function playerDetail(p, admin) {
  const ledger = p.recent_ledger || [];
  const operations = p.recent_operations || [];
  return `<div class="detail-body">
    ${identity(p, true)}
    <div class="balance-block">
      <div><small>当前余额</small><strong class="points"><img src="coin.svg" alt="" />${number(p.balance)}</strong></div>
      ${grantButton(p, admin)}
    </div>
    <div class="row"><span>今日游玩获得</span><strong>${number(p.daily_awarded)} 积分</strong></div>
    <div class="row"><span>注册时间</span>${date(p.created_at)}</div>
    <div class="tabs">
      <button aria-pressed="true" data-tab="ledger">积分流水</button>
      <button aria-pressed="false" data-tab="operations">最近操作</button>
    </div>
    <div id="ledger">${ledger.length ? `<table>
      <thead><tr><th>时间</th><th>变动</th><th>变动前</th><th>变动后</th></tr></thead>
      <tbody>${ledger.map(r => `<tr><td>${date(r.created_at)}</td><td>${delta(r.delta)}</td>
        <td>${number(r.balance_before)}</td><td>${number(r.balance_after)}</td></tr>`).join("")}</tbody>
    </table>` : placeholder("暂无积分流水")}</div>
    <div id="operations" hidden>${operations.length ? operations.map(r => `<div class="operation">
      <div class="row"><strong>${escapeHtml(kinds[r.kind] || r.kind)}</strong>${delta(r.points_delta)}</div>
      <p>${escapeHtml(r.reason || "—")}</p>
      <div class="row">${date(r.created_at)}${badge(r.status)}</div>
    </div>`).join("") : placeholder("暂无操作记录")}</div>
    ${admin.role === "owner" ? `<details>
      <summary>更多操作</summary>
      <button id="delete-player-btn">${icon("delete")}删除账号</button>
    </details>` : ""}
  </div>`;
}
