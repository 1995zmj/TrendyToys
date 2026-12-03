const cfg = window.ADMIN_CONFIG || {};
const TOKEN_KEY = "admin_game_token";

const state = {
  token: sessionStorage.getItem(TOKEN_KEY) || "",
  admin: null,
  players: [],
  selectedPlayerId: "",
  pendingGrantKey: "",
  pendingGrantFingerprint: "",
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}

function formatTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function roleLabel(role) {
  return (
    {
      owner: "所有者",
      operator: "运营",
      viewer: "只读",
    }[role] || role
  );
}

function statusLabel(status) {
  return (
    {
      active: "正常",
      blocked: "已封禁",
    }[status] || status
  );
}

function setMessage(text, type = "") {
  const el = $("message");
  if (!el) return;
  el.textContent = text || "";
  el.className = `message${type ? ` ${type}` : ""}`;
}

function setToken(token) {
  state.token = token;
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

async function api(path, options = {}) {
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(`${cfg.apiBase || ""}${path}`, {
    ...options,
    headers,
  });

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok || !payload || payload.ok === false) {
    if (res.status === 401) {
      setToken("");
    }
    const err = new Error(
      (payload && payload.error && payload.error.message) ||
        `请求失败 (${res.status})`
    );
    err.code = payload && payload.error && payload.error.code;
    err.status = res.status;
    throw err;
  }

  return payload.data;
}

function showLogin(message = "") {
  $("login-view").hidden = false;
  $("dashboard-view").hidden = true;
  $("topbar").hidden = true;
  setMessage(message);
  initLoginUi();
}

function showDashboard() {
  $("login-view").hidden = true;
  $("dashboard-view").hidden = false;
  $("topbar").hidden = false;
  setMessage("");
}

function initLoginUi() {
  const devButton = $("dev-login-btn");
  const cloudbaseForm = $("cloudbase-login-form");
  const hint = $("login-hint");

  devButton.hidden = !cfg.devLogin;
  cloudbaseForm.hidden = !cfg.publishableKey;

  if (cfg.publishableKey) {
    hint.textContent = "使用 CloudBase 管理员账号登录。";
  } else if (cfg.devLogin) {
    hint.textContent =
      "本地开发使用开发登录；生产环境请先在 config.js 配置 publishableKey。";
  } else {
    hint.textContent =
      "未配置登录方式，请在 admin-web/config.js 中填写 publishableKey。";
  }
}

async function loginDev() {
  setMessage("正在登录...");
  try {
    const data = await api("/v1/auth/dev", {
      method: "POST",
      body: JSON.stringify({ subject: "dev-admin" }),
    });
    setToken(data.game_token);
    await loadMe();
  } catch (err) {
    setMessage(err.message || "登录失败", "error");
  }
}

async function loginCloudBase(event) {
  event.preventDefault();
  if (!cfg.publishableKey) {
    setMessage("未配置 publishableKey，无法使用 CloudBase 登录。", "error");
    return;
  }

  const username = $("username").value.trim();
  const password = $("password").value;
  if (!username || !password) {
    setMessage("请输入用户名和密码。", "error");
    return;
  }

  setMessage("正在登录...");
  try {
    const { default: cloudbase } = await import(
      "https://esm.sh/@cloudbase/js-sdk@latest"
    );
    const app = cloudbase.init({
      env: cfg.envId,
      region: cfg.region,
      accessKey: cfg.publishableKey,
      auth: { detectSessionInUrl: true },
    });

    const { error } = await app.auth.signInWithPassword({ username, password });
    if (error) {
      throw new Error(error.message || "用户名或密码错误");
    }

    const result = await app.callFunction({
      name: "auth-exchange",
      data: { platform: "web-password" },
    });
    const payload = result && result.result;
    if (!payload || payload.ok === false) {
      throw new Error(
        (payload && payload.error && payload.error.message) ||
          "换取 game_token 失败"
      );
    }

    setToken(payload.data.game_token);
    await loadMe();
  } catch (err) {
    setMessage(err.message || "登录失败", "error");
  }
}

async function loadMe() {
  const me = await api("/v1/admin/me");
  state.admin = me;
  $("admin-summary").textContent = `${me.display_name || "管理员"} · ${roleLabel(
    me.role
  )}`;
  renderStats(me);
  showDashboard();
}

function renderStats(me) {
  const remaining = Math.max(0, me.daily_grant_limit - me.daily_granted);
  $("admin-stats").innerHTML = `
    <div class="stat">
      <div class="label">当前角色</div>
      <div class="value">${escapeHtml(roleLabel(me.role))}</div>
    </div>
    <div class="stat">
      <div class="label">今日已发放</div>
      <div class="value">${me.daily_granted}</div>
    </div>
    <div class="stat">
      <div class="label">今日发放上限</div>
      <div class="value">${me.daily_grant_limit}</div>
    </div>
    <div class="stat">
      <div class="label">今日剩余额度</div>
      <div class="value">${remaining}</div>
    </div>
    <div class="stat">
      <div class="label">单次上限</div>
      <div class="value">${me.per_grant_limit}</div>
    </div>
  `;
}

async function searchPlayers() {
  const query = $("search-input").value.trim();
  const data = await api(
    `/v1/admin/players?q=${encodeURIComponent(query)}&limit=20`
  );
  state.players = data.items || [];
  renderPlayers();
}

function renderPlayers() {
  const container = $("players-list");
  if (!state.players.length) {
    container.innerHTML = `<p class="muted">没有找到玩家。</p>`;
    return;
  }

  container.innerHTML = state.players
    .map(
      (player) => `
      <div class="player-row">
        <div>
          <div class="name">${escapeHtml(
            player.display_name || "(未命名)"
          )}</div>
          <div class="sub">${escapeHtml(player.player_id)}</div>
        </div>
        <div>${player.balance} 积分</div>
        <button type="button" data-player-id="${escapeHtml(
          player.player_id
        )}">查看</button>
      </div>
    `
    )
    .join("");
}

async function selectPlayer(playerId) {
  state.selectedPlayerId = playerId;
  $("player-detail").innerHTML = `<p class="muted">加载中...</p>`;
  try {
    const detail = await api(
      `/v1/admin/players/${encodeURIComponent(playerId)}`
    );
    renderPlayerDetail(detail);
  } catch (err) {
    $("player-detail").innerHTML = `<p class="message error">${escapeHtml(
      err.message || "加载失败"
    )}</p>`;
  }
}

function renderPlayerDetail(detail) {
  const canGrant =
    state.admin && (state.admin.role === "owner" || state.admin.role === "operator");
  const canDelete = state.admin && state.admin.role === "owner";
  const remaining = state.admin
    ? Math.max(0, state.admin.daily_grant_limit - state.admin.daily_granted)
    : 0;

  const ledgerRows = (detail.recent_ledger || [])
    .map(
      (row) => `
      <tr>
        <td>${formatTime(row.created_at)}</td>
        <td>${row.delta > 0 ? "+" : ""}${row.delta}</td>
        <td>${row.balance_before}</td>
        <td>${row.balance_after}</td>
      </tr>`
    )
    .join("");

  const operationRows = (detail.recent_operations || [])
    .map(
      (op) => `
      <tr>
        <td>${formatTime(op.created_at)}</td>
        <td>${escapeHtml(op.kind)}</td>
        <td>${op.points_delta > 0 ? "+" : ""}${op.points_delta}</td>
        <td>${escapeHtml(op.reason || "-")}</td>
        <td>${escapeHtml(op.status)}</td>
      </tr>`
    )
    .join("");

  $("player-detail").innerHTML = `
    <div class="detail-head">
      <h3>${escapeHtml(detail.display_name || "(未命名)")}</h3>
      <span class="badge ${detail.status === "blocked" ? "blocked" : ""}">
        ${escapeHtml(statusLabel(detail.status))}
      </span>
      <span class="muted">${escapeHtml(detail.player_id)}</span>
    </div>

    <div class="kv">
      <div class="item">
        <div class="label">当前余额</div>
        <div class="value">${detail.balance} 积分</div>
      </div>
      <div class="item">
        <div class="label">今日游玩已获</div>
        <div class="value">${detail.daily_awarded} 积分</div>
      </div>
      <div class="item">
        <div class="label">创建时间</div>
        <div class="value">${formatTime(detail.created_at)}</div>
      </div>
    </div>

    ${
      canDelete
        ? `
      <div class="grant-form danger-zone">
        <h3>GM 操作</h3>
        <p class="hint">
          删除账号会同时删除玩家、身份、余额、流水、会话和库存，且不可恢复，仅用于测试。
        </p>
        <button type="button" class="danger" id="delete-player-btn">删除账号</button>
      </div>
    `
        : ""
    }

    ${
      canGrant
        ? `
      <form id="grant-form" class="grant-form">
        <h3>发放积分</h3>
        <label>
          积分数量
          <input id="grant-points" type="number" min="1" step="1" required />
        </label>
        <label>
          发放原因
          <textarea id="grant-reason" maxlength="500" required></textarea>
        </label>
        <p class="hint">
          单次上限 ${state.admin.per_grant_limit}；今日剩余 ${remaining}。
        </p>
        <button type="submit">确认发放</button>
      </form>
    `
        : `<p class="hint">当前角色只读，不能发放积分。</p>`
    }

    <div class="grant-form">
      <h3>最近流水</h3>
      ${
        ledgerRows
          ? `<table>
              <thead><tr><th>时间</th><th>变动</th><th>变动前</th><th>变动后</th></tr></thead>
              <tbody>${ledgerRows}</tbody>
            </table>`
          : `<p class="empty">暂无流水。</p>`
      }
    </div>

    <div class="grant-form">
      <h3>最近操作</h3>
      ${
        operationRows
          ? `<table>
              <thead><tr><th>时间</th><th>类型</th><th>积分</th><th>原因</th><th>状态</th></tr></thead>
              <tbody>${operationRows}</tbody>
            </table>`
          : `<p class="empty">暂无操作。</p>`
      }
    </div>
  `;

  if (canGrant) {
    const form = $("grant-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await submitGrant(form);
    });
  }

  if (canDelete) {
    const deleteButton = $("delete-player-btn");
    if (deleteButton) {
      deleteButton.addEventListener("click", () => {
        void deletePlayerAccount(detail);
      });
    }
  }
}

async function deletePlayerAccount(detail) {
  const typed = window.prompt(
    `删除账号不可恢复。\n请输入玩家 ID 确认：\n${detail.player_id}`,
    ""
  );
  if (typed === null) return;
  if (typed.trim() !== detail.player_id) {
    setMessage("玩家 ID 不匹配，已取消删除。", "error");
    return;
  }

  try {
    const data = await api(
      `/v1/admin/players/${encodeURIComponent(detail.player_id)}/delete`,
      {
        method: "POST",
        body: JSON.stringify({ confirm_player_id: detail.player_id }),
      }
    );
    setMessage(
      `已删除账号 ${data.display_name || detail.display_name}。`,
      "success"
    );
    state.selectedPlayerId = "";
    $("player-detail").innerHTML =
      '<p class="muted">账号已删除，选择一个玩家查看详情。</p>';
    await searchPlayers();
    await loadOperations();
  } catch (err) {
    setMessage(err.message || "删除失败", "error");
  }
}

async function submitGrant(form) {
  const points = Number($("grant-points").value);
  const reason = $("grant-reason").value.trim();

  if (!Number.isInteger(points) || points <= 0) {
    setMessage("积分数量必须是正整数。", "error");
    return;
  }
  if (!reason) {
    setMessage("发放原因不能为空。", "error");
    return;
  }

  const fingerprint = `${state.selectedPlayerId}|${points}|${reason}`;
  if (state.pendingGrantFingerprint !== fingerprint) {
    state.pendingGrantFingerprint = fingerprint;
    state.pendingGrantKey = crypto.randomUUID();
  }

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = await api("/v1/admin/grants", {
      method: "POST",
      body: JSON.stringify({
        request_key: state.pendingGrantKey,
        player_id: state.selectedPlayerId,
        points,
        reason,
      }),
    });
    setMessage(
      `已发放 ${data.points} 积分，玩家当前余额 ${data.balance_after}。`,
      "success"
    );
    state.pendingGrantKey = "";
    state.pendingGrantFingerprint = "";
    await loadMe();
    await selectPlayer(state.selectedPlayerId);
    await loadOperations();
  } catch (err) {
    setMessage(err.message || "发放失败", "error");
  } finally {
    button.disabled = false;
  }
}

async function loadOperations() {
  const data = await api("/v1/admin/operations?limit=50");
  const items = data.items || [];
  const container = $("operations-list");

  if (!items.length) {
    container.innerHTML = `<p class="muted">暂无发放记录。</p>`;
    return;
  }

  container.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>时间</th>
          <th>玩家</th>
          <th>积分</th>
          <th>原因</th>
          <th>操作者</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map(
            (op) => `
          <tr>
            <td>${formatTime(op.created_at)}</td>
            <td>
              ${escapeHtml(op.player_display_name || "(未命名)")}
              <div class="sub">${escapeHtml(op.player_id)}</div>
            </td>
            <td>+${op.points_delta}</td>
            <td>${escapeHtml(op.reason || "-")}</td>
            <td>${escapeHtml(op.admin_id || "-")}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>
  `;
}

function logout() {
  setToken("");
  state.admin = null;
  state.players = [];
  state.selectedPlayerId = "";
  state.pendingGrantKey = "";
  state.pendingGrantFingerprint = "";
  showLogin("已退出登录。");
}

function bindEvents() {
  $("dev-login-btn").addEventListener("click", loginDev);
  $("cloudbase-login-form").addEventListener("submit", loginCloudBase);
  $("search-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await searchPlayers();
    } catch (err) {
      setMessage(err.message || "搜索失败", "error");
    }
  });
  $("players-list").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-player-id]");
    if (button) {
      selectPlayer(button.dataset.playerId);
    }
  });
  $("logout-btn").addEventListener("click", logout);
}

async function init() {
  initLoginUi();
  bindEvents();

  if (!state.token) {
    showLogin();
    return;
  }

  try {
    await loadMe();
    try {
      await Promise.all([searchPlayers(), loadOperations()]);
    } catch (err) {
      setMessage(err.message || "加载数据失败", "error");
    }
  } catch (err) {
    setToken("");
    showLogin(err.message || "登录已过期，请重新登录。");
  }
}

init();
