import {
  displayName, grantCap, icon, identity, number, overview,
  placeholder, playerDetail, playersTable, recordsTable,
} from "./views.js";

const cfg = window.ADMIN_CONFIG || {};
const TOKEN_KEY = "admin_game_token";
const $ = id => document.getElementById(id);
const playerPath = id => "/v1/admin/players/" + encodeURIComponent(id);
const roles = { owner: "所有者", operator: "运营", viewer: "只读" };
let token = sessionStorage.getItem(TOKEN_KEY) || "";
let admin, players, records, detail, recipient;
let section = "players";
let filters, historyFilters;
let searchTimer, noticeTimer;
const pending = new Map();
const requests = {};

function notify(text) {
  clearTimeout(noticeTimer);
  const notice = $("notice");
  const dialogs = document.querySelectorAll("dialog[open]");
  (dialogs[dialogs.length - 1] || document.body).append(notice);
  notice.textContent = text;
  noticeTimer = setTimeout(() => { notice.textContent = ""; }, 4200);
}

function setMenu(open) {
  $("account-menu").hidden = !open;
  $("profile").setAttribute("aria-expanded", String(open));
}

function showLogin(message = "") {
  token = "";
  sessionStorage.removeItem(TOKEN_KEY);
  clearTimeout(searchTimer);
  for (const key in requests) requests[key]++;
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
  document.body.append($("notice"));
  $("notice").textContent = "";
  pending.clear();
  admin = players = records = detail = recipient = null;
  setMenu(false);
  $("dashboard-view").hidden = true;
  $("login-view").hidden = false;
  $("login-error").textContent = message;
  $("dev-login-btn").hidden = !cfg.devLogin;
  $("cloudbase-login-form").hidden = !cfg.publishableKey;
  $("login-hint").textContent = cfg.publishableKey ? "请使用管理员账号登录" :
    cfg.devLogin ? "本地开发环境 · 使用开发管理员身份登录" : "请先在配置文件中设置登录方式";
}

async function api(path, body) {
  const currentToken = token;
  const response = await fetch((cfg.apiBase || "") + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(currentToken && { Authorization: "Bearer " + currentToken }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401 && currentToken && currentToken === token) {
    showLogin("登录已过期，请重新登录。");
  }
  const result = await response.json();
  if (!response.ok || !result?.ok) {
    const error = new Error(result?.error?.message || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return result.data;
}

async function cloudLogin() {
  const { default: cloudbase } = await import("https://esm.sh/@cloudbase/js-sdk@latest");
  const app = cloudbase.init({
    env: cfg.envId, region: cfg.region, accessKey: cfg.publishableKey,
    auth: { detectSessionInUrl: true },
  });
  const { error } = await app.auth.signInWithPassword({
    username: $("username").value.trim(), password: $("password").value,
  });
  if (error) throw new Error(error.message || "用户名或密码错误");
  const { result } = await app.callFunction({
    name: "auth-exchange", data: { platform: "web-password" },
  });
  if (!result?.ok) throw new Error(result?.error?.message || "获取管理员登录凭证失败");
  return result.data;
}

function renderAdmin() {
  $("admin-summary").textContent = admin.display_name || "管理员";
  $("admin-role").textContent = `${admin.display_name || "管理员"} · ${roles[admin.role] || "未知角色"}`;
  $("dev-env").hidden = !cfg.devLogin;
  $("admin-stats").innerHTML = overview(admin);
  $("quota-error").textContent = "";
}

async function login(authenticate) {
  const buttons = document.querySelectorAll("#login-view button");
  buttons.forEach(button => { button.disabled = true; });
  $("login-error").textContent = "";
  try {
    if (authenticate) token = (await authenticate()).game_token;
    admin = await api("/v1/admin/me");
    sessionStorage.setItem(TOKEN_KEY, token);
    $("password").value = "";
    filters = { page: 1, status: "", sortKey: "", direction: -1 };
    historyFilters = { query: "", page: 1 };
    $("search-form").reset();
    $("record-form").reset();
    $("player-count").textContent = "";
    $("players-list").innerHTML = $("operations-list").innerHTML = placeholder("加载中…");
    renderAdmin();
    $("login-view").hidden = true;
    $("dashboard-view").hidden = false;
    switchSection("players");
    loadPlayers();
    loadRecords();
  } catch (error) {
    showLogin(error.message || "登录失败，请重试。");
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

function renderPlayers() {
  if (!players) return;
  $("sort-order").value = filters.sortKey ? `${filters.sortKey}:${filters.direction}` : "";
  const result = playersTable(players, admin, filters);
  $("player-count").textContent = result.count;
  $("players-list").innerHTML = result.html;
}

function renderRecords() {
  if (records) {
    $("operations-list").innerHTML = recordsTable(records, admin, historyFilters, section === "players");
  }
}

function switchSection(page) {
  section = page;
  document.querySelectorAll("nav button").forEach(button => {
    if (button.dataset.page === page) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const preview = page === "players";
  $("player-panel").hidden = !preview;
  $("all-records").hidden = !preview;
  $("record-form").hidden = preview;
  $("record-title").textContent = preview ? "最近发放" : "发放记录";
  renderRecords();
  window.scrollTo(0, 0);
}

// Only the most recent read for each view may update it, even on error.
async function read(key, path, success, failure) {
  const request = requests[key] = (requests[key] || 0) + 1;
  try {
    const data = await api(path);
    if (request === requests[key]) success(data);
  } catch (error) {
    if (request === requests[key]) failure(error);
  }
}

function retry(target) {
  return placeholder("加载失败，请检查网络", `<button class="link" data-retry="${target}">重试</button>`);
}

function loadPlayers() {
  clearTimeout(searchTimer);
  const q = encodeURIComponent($("search-input").value.trim());
  $("players-list").setAttribute("aria-busy", "true");
  return read("players", `/v1/admin/players?q=${q}&limit=100`, data => {
    players = data.items;
    renderPlayers();
    $("players-list").removeAttribute("aria-busy");
  }, () => {
    players = null;
    $("player-count").textContent = "";
    $("players-list").innerHTML = retry("players");
    $("players-list").removeAttribute("aria-busy");
  });
}

function loadRecords() {
  return read("records", "/v1/admin/operations?limit=100", data => {
    records = data.items;
    renderRecords();
  }, () => {
    records = null;
    $("operations-list").innerHTML = retry("records");
  });
}

function loadQuota() {
  return read("admin", "/v1/admin/me", data => {
    const updateDetail = detail && $("detail").open &&
      (admin.role !== data.role || grantCap(admin, detail) !== grantCap(data, detail));
    admin = data;
    renderAdmin();
    renderPlayers();
    if (updateDetail) $("player-detail").innerHTML = playerDetail(detail, admin);
  }, () => {
    $("quota-error").textContent = "额度刷新失败，当前显示的是上次获取的数据。请重新刷新。";
  });
}

function refresh() {
  loadPlayers();
  loadRecords();
  loadQuota();
}

function openDetail(id) {
  detail = null;
  $("player-detail").innerHTML = placeholder("加载中…");
  if (!$("detail").open) $("detail").showModal();
  read("detail", playerPath(id), player => {
    detail = player;
    $("player-detail").innerHTML = playerDetail(player, admin);
  }, error => {
    $("player-detail").innerHTML = error.status === 404 ? placeholder("玩家不存在") : retry("detail");
    $("player-detail").dataset.retryId = id;
  });
}

function openGrant(id) {
  const player = $("detail").open ? detail : players?.find(p => p.player_id === id);
  if (!player || player.player_id !== id || !grantCap(admin, player)) return;
  recipient = player;
  $("grant-form").reset();
  $("recipient").innerHTML = identity(player, true);
  $("grant-error").textContent = "";
  const cap = grantCap(admin, player);
  $("grant-cap").textContent = `本次最多 ${number(cap)} 积分`;
  $("amounts").innerHTML = [50, 100, 500, 1000].map(amount =>
    `<button type="button" data-amount="${amount}" ${amount > cap ? "disabled" : ""}>${number(amount)}</button>`
  ).join("");
  updatePreview();
  $("grant").showModal();
}

function amount() {
  const raw = $("grant-points").value.trim();
  return /^\d+$/.test(raw) ? Number(raw) : 0;
}

function amountError() {
  if (!amount()) return "积分数量必须是正整数。";
  const cap = grantCap(admin, recipient);
  return amount() > cap ? `本次最多可发放 ${number(cap)} 积分。` : "";
}

function grantPayload() {
  return {
    player_id: recipient.player_id, points: amount(), reason: $("grant-reason").value.trim(),
  };
}

function updatePreview() {
  const points = amount();
  const reason = $("grant-reason").value;
  const error = amountError();
  $("counter").textContent = `${reason.length} / 500`;
  $("balance-preview").innerHTML = `${number(recipient.balance)} ${icon("arrow")}
      <span>${error ? "—" : number(Number(recipient.balance) + points)}</span>`;
  $("grant-error").textContent = pending.has(JSON.stringify(grantPayload()))
    ? "上次发放结果待核对。再次提交将重试原单，不会重复发放。"
    : $("grant-points").value ? error : "";
  document.querySelectorAll("#amounts button").forEach(button =>
    button.setAttribute("aria-pressed", String(Number(button.dataset.amount) === points)));
  document.querySelectorAll("#reasons button").forEach(button =>
    button.setAttribute("aria-pressed", String(button.textContent === reason)));
}

function busy(dialog, value) {
  dialog.toggleAttribute("aria-busy", value);
  dialog.querySelector("form").inert = value;
}

async function submitGrant(event) {
  event.preventDefault();
  const modal = $("grant");
  if (!recipient || modal.hasAttribute("aria-busy")) return;
  const payload = grantPayload();
  const { points, reason } = payload;
  const error = amountError() || (!reason && "请填写发放原因。");
  if (error) {
    $("grant-error").textContent = error;
    $(amountError() ? "grant-points" : "grant-reason").focus();
    return;
  }

  // Preserve the idempotency key if the response is lost, including across dialog reopens.
  const player = recipient;
  const signature = JSON.stringify(payload);
  if (!pending.has(signature)) pending.set(signature, crypto.randomUUID());
  busy(modal, true);
  const button = modal.querySelector('[type="submit"]');
  button.textContent = "发放中…";
  let result;
  try {
    result = await api("/v1/admin/grants", { ...payload, request_key: pending.get(signature) });
  } catch (error) {
    const rejected = error.status && error.status < 500;
    if (rejected) pending.delete(signature);
    $("grant-error").textContent = rejected ? error.message
      : "暂未确认发放结果。请核对记录，或保持内容不变重试。";
    return;
  } finally {
    busy(modal, false);
    button.textContent = "确认发放";
  }
  pending.delete(signature);
  if (!admin) return;
  modal.close();
  recipient = null;
  // Commit the receipt before refetching. A failed refresh must never look like a failed grant.
  admin.daily_granted = result.admin_daily_granted;
  const listed = players?.find(p => p.player_id === player.player_id);
  if (listed) listed.balance = result.balance_after;
  renderAdmin();
  renderPlayers();
  if ($("detail").open) openDetail(player.player_id);
  notify(`已向 ${displayName(player)} 发放 ${number(points)} 积分，余额 ${number(result.balance_after)}`);
  refresh();
}

function openDelete() {
  if (!detail || admin.role !== "owner") return;
  $("delete-error").textContent = "";
  $("delete-form").reset();
  $("delete-recipient").innerHTML = identity(detail, true);
  $("delete-form").querySelector(".danger").disabled = true;
  $("deletion").showModal();
}

async function submitDelete(event) {
  event.preventDefault();
  const dialog = $("deletion");
  const typed = $("confirm-id").value.trim();
  if (dialog.hasAttribute("aria-busy") || admin.role !== "owner" || typed !== detail?.player_id) return;
  busy(dialog, true);
  try {
    await api(playerPath(typed) + "/delete", { confirm_player_id: typed });
  } catch (error) {
    $("delete-error").textContent = error.status ? error.message : "无法确认删除结果，请刷新列表核对。";
    return;
  } finally {
    busy(dialog, false);
  }
  const name = displayName(detail);
  dialog.close();
  $("detail").close();
  notify(`已删除账号 ${name}`);
  refresh();
}

function resetSearch() {
  $("search-form").reset();
  filters.status = "";
  filters.page = 1;
  loadPlayers();
}

function handleListAction(button) {
  const data = button.dataset;
  if (data.page) {
    switchSection(data.page);
    refresh();
  } else if (data.detail) openDetail(data.detail);
  else if (data.grant) openGrant(data.grant);
  else if (data.sort) {
    filters.direction = filters.sortKey === data.sort ? -filters.direction : -1;
    filters.sortKey = data.sort;
    filters.page = 1;
    renderPlayers();
    $("players-list").querySelector(`[data-sort="${data.sort}"]`).focus();
  } else if (data.pager) {
    const isPlayer = data.pager === "players";
    (isPlayer ? filters : historyFilters).page = Number(data.index);
    if (isPlayer) renderPlayers();
    else renderRecords();
    $(isPlayer ? "player-panel" : "record-panel").scrollIntoView({ block: "start" });
  } else if (data.retry === "detail") openDetail($("player-detail").dataset.retryId);
  else if (data.retry) refresh();
  else if (button.hasAttribute("data-reset")) resetSearch();
}

function bindEvents() {
  $("dev-login-btn").onclick = () => login(() => api("/v1/auth/dev", { subject: "dev-admin" }));
  $("cloudbase-login-form").onsubmit = event => {
    event.preventDefault();
    login(cloudLogin);
  };
  $("profile").onclick = () => setMenu($("account-menu").hidden);
  $("logout-btn").onclick = () => showLogin();
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("account-menu").hidden) {
      setMenu(false);
      $("profile").focus();
    }
  });
  document.addEventListener("click", async event => {
    if (!event.target.closest(".account")) setMenu(false);
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const { copy, tab, amount } = button.dataset;
    if (button.hasAttribute("data-close")) button.closest("dialog").close();
    else if (copy) {
      try {
        await navigator.clipboard.writeText(copy);
        notify("ID 已复制");
      } catch {
        notify("复制失败，请手动复制详情中的 ID");
      }
    } else if (tab) {
      for (const name of ["ledger", "operations"]) $(name).hidden = name !== tab;
      document.querySelectorAll(".tabs button").forEach(item =>
        item.setAttribute("aria-pressed", String(item === button)));
    } else if (amount || button.closest("#reasons")) {
      const input = $(amount ? "grant-points" : "grant-reason");
      input.value = amount || button.textContent;
      updatePreview();
      input.focus();
    } else if (button.id === "delete-player-btn") openDelete();
    else handleListAction(button);
  });

  $("search-form").onsubmit = $("record-form").onsubmit = event => {
    event.preventDefault();
    refresh();
  };
  $("search-input").oninput = $("search-input").oncompositionend = event => {
    clearTimeout(searchTimer);
    requests.players++;
    filters.page = 1;
    if (!event.isComposing) searchTimer = setTimeout(loadPlayers, 220);
  };
  $("status-filter").onchange = event => {
    filters.status = event.target.value;
    filters.page = 1;
    renderPlayers();
  };
  $("sort-order").onchange = event => {
    const [key, direction] = event.target.value.split(":");
    filters.sortKey = key;
    filters.direction = Number(direction) || -1;
    filters.page = 1;
    renderPlayers();
  };
  $("record-search").oninput = event => {
    historyFilters.query = event.target.value;
    historyFilters.page = 1;
    renderRecords();
  };
  $("grant-form").oninput = updatePreview;
  $("grant-form").onsubmit = submitGrant;
  $("confirm-id").oninput = event => {
    $("delete-form").querySelector(".danger").disabled = event.target.value.trim() !== detail?.player_id;
  };
  $("delete-form").onsubmit = submitDelete;
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.oncancel = event => {
      if (dialog.hasAttribute("aria-busy")) event.preventDefault();
    };
    dialog.onclick = event => {
      if (event.target !== dialog || dialog.hasAttribute("aria-busy")) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    };
  });
}

bindEvents();
if (token) login();
else showLogin();
