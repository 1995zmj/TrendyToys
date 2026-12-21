import {
  adjustmentCap, canManagePlayers, displayName, icon, identity, number, overview,
  operationDetail, placeholder, playerDetail, playersTable, recordsTable,
} from "./views.js";

const cfg = window.ADMIN_CONFIG || {};
const TOKEN_KEY = "admin_game_token";
const $ = id => document.getElementById(id);
const playerPath = id => "/v1/admin/players/" + encodeURIComponent(id);
const roles = { owner: "所有者", operator: "运营", viewer: "只读" };
const contactLabels = { phone: "手机号", email: "邮箱" };
const adjustments = {
  grant: { label: "发放", path: "/v1/admin/grants", reasons: ["活动奖励", "维护补偿", "客服补发"] },
  deduct: { label: "扣除", path: "/v1/admin/deductions", reasons: ["误发追回", "重复发放", "违规扣除"] },
};
let token = sessionStorage.getItem(TOKEN_KEY) || "";
let admin, players, records, detail, editing, recipient, action;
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
  admin = players = records = detail = editing = recipient = null;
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
    error.code = result?.error?.code;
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
  $("create-player-btn").hidden = !canManagePlayers(admin);
  $("edit-player-btn").hidden = !detail || !canManagePlayers(admin);
  if (!canManagePlayers(admin) && $("player-editor").open) $("player-editor").close();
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

function openOperation(button) {
  const fromLedger = button.closest("#ledger");
  const fromPlayer = fromLedger || button.closest("#operations");
  const source = fromLedger ? detail?.recent_ledger : fromPlayer ? detail?.recent_operations : records;
  const operation = source?.find(item => item.operation_id === button.dataset.operation);
  if (!operation) return notify("未找到该操作，请刷新后再试。");
  $("operation-content").innerHTML = operationDetail(operation, admin, fromPlayer ? detail : operation);
  $("operation-detail").showModal();
  $("operation-detail").scrollTop = 0;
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
  $("record-title").textContent = preview ? "最近调整" : "积分调整记录";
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
    const updateDetail = detail && $("detail").open && (admin.role !== data.role ||
      Object.keys(adjustments).some(key => adjustmentCap(admin, detail, key) !== adjustmentCap(data, detail, key)));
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
  $("edit-player-btn").hidden = true;
  $("player-detail").innerHTML = placeholder("加载中…");
  if (!$("detail").open) $("detail").showModal();
  read("detail", playerPath(id), player => {
    detail = player;
    $("edit-player-btn").hidden = !canManagePlayers(admin);
    $("player-detail").innerHTML = playerDetail(player, admin);
  }, error => {
    $("player-detail").innerHTML = error.status === 404 ? placeholder("玩家不存在") : retry("detail");
    $("player-detail").dataset.retryId = id;
  });
}

// Only remember an unconfirmed request ID. Never persist the returned guest credential.
function creationKey(name) {
  return `admin_create:${admin.admin_id}:${name}`;
}

function openPlayerEditor(player) {
  if (!canManagePlayers(admin)) return;
  editing = player;
  $("editor-title").textContent = player ? "编辑资料" : "创建用户";
  $("create-hint").hidden = Boolean(player);
  $("edit-recipient").hidden = !player;
  $("edit-recipient").innerHTML = player ? identity(player, true) : "";
  $("player-name").value = player?.display_name || "";
  $("status-field").hidden = !player || admin.role !== "owner";
  $("player-status").disabled = $("status-field").hidden;
  $("player-status").value = player?.status || "active";
  resetContactFields(player?.contacts);
  updateEditor();
  $("player-editor").showModal();
}

function updateEditor() {
  const name = $("player-name").value.trim();
  const length = Array.from(name).length;
  const status = $("player-status").value;
  const changed = editing && admin.role === "owner" && status !== editing.status;
  const retrying = !editing && name && sessionStorage.getItem(creationKey(name));
  $("name-counter").textContent = `${length} / 24`;
  $("editor-error").textContent = length > 24 ? "昵称不能超过 24 个字符。" :
    retrying ? "上次创建结果待确认。重试将沿用原请求，不会重复创建用户。" : "";
  $("status-warning").textContent = !changed ? "" : status === "blocked"
    ? "保存后将封禁该账号，玩家将无法登录，后台也无法调整其积分。"
    : "保存后将解除封禁，允许玩家登录并恢复后台积分调整。";
  const changes = contactChanges();
  if (editing?.contacts) showContactChanges(changes);
  const destructive = (changed && status === "blocked") || Object.values(changes).includes(null);
  $("save-player").className = destructive ? "danger" : "primary";
  $("save-player").textContent = !editing ? (retrying ? "重试创建" : "确认创建") :
    !changed ? "保存修改" : status === "blocked" ? "确认封禁并保存" : "确认解封并保存";
}

async function submitPlayer(event) {
  event.preventDefault();
  const modal = $("player-editor");
  if (!modal.open || modal.hasAttribute("aria-busy") || !canManagePlayers(admin)) return;
  const raw = $("player-name").value;
  const name = raw.trim();
  if (Array.from(name).length > 24 || !/[^\s\p{Cf}\p{M}]/u.test(name) ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(raw)) {
    $("editor-error").textContent = "请填写 1–24 个字符的昵称，不能仅有空白或包含控制字符。";
    $("player-name").focus();
    return;
  }

  const player = editing;
  const key = creationKey(name);
  const body = { display_name: name };
  if (player) {
    body.expected_display_name = player.display_name;
    body.expected_status = player.status;
    if (admin.role === "owner" && !$("player-status").disabled) body.status = $("player-status").value;
    const changes = contactChanges();
    if (Object.keys(changes).length) body.contacts = { expected_version: player.contacts.version, ...changes };
  } else {
    body.request_key = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, body.request_key);
  }
  busy(modal, true);
  $("save-player").textContent = player ? "保存中…" : "创建中…";
  let result;
  try {
    result = await api(player ? playerPath(player.player_id) + "/profile" : "/v1/admin/players", body);
  } catch (error) {
    if (!modal.open) return;
    if (player && (error.code === "PLAYER_CHANGED" || error.code === "CONTACTS_CHANGED")) {
      modal.close();
      openDetail(player.player_id);
      refresh();
      notify("资料已被其他操作修改，请核对最新资料后重新编辑。");
      return;
    }
    const rejected = error.status && error.status < 500;
    if (!player && rejected) sessionStorage.removeItem(key);
    updateEditor();
    if (error.code === "NOT_FOUND") $("editor-error").textContent = "用户管理接口暂不可用，请确认服务已更新后刷新页面。";
    else if (rejected) $("editor-error").textContent = error.message;
    else if (player) $("editor-error").textContent = "保存结果待确认，请重新打开玩家详情核对。";
    return;
  } finally {
    busy(modal, false);
  }
  if (!modal.open) return;
  modal.close();
  if (player) {
    openDetail(player.player_id);
    notify("已保存玩家资料");
  } else {
    sessionStorage.removeItem(key);
    $("created-identity").innerHTML = identity(result, true);
    $("created-detail").dataset.playerId = result.player_id;
    $("guest-key").value = result.guest_key;
    $("created-player").showModal();
  }
  refresh();
}

function maskGuestKey(masked) {
  $("guest-key").type = masked ? "password" : "text";
  $("show-guest-key").textContent = masked ? "显示凭证" : "隐藏凭证";
}

function clearGuestKey() {
  $("guest-key").value = "";
  maskGuestKey(true);
  $("created-identity").innerHTML = "";
  delete $("created-detail").dataset.playerId;
}

function resetContactFields(contacts) {
  $("contact-fields").hidden = !contacts;
  $("contacts-warning").textContent = "";
  for (const field in contactLabels) {
    const current = contacts?.[field];
    $("current-" + field).textContent = current || "未绑定";
    $("unlink-" + field).hidden = !current;
    $("contact-" + field).value = "";
    $("contact-" + field).disabled = !contacts;
  }
}

// Only an explicit unlink sends null. Blank fields never replace the original values.
function contactChanges() {
  const changes = {};
  if (!editing?.contacts) return changes;
  for (const field in contactLabels) {
    const input = $("contact-" + field);
    if (input.disabled) changes[field] = null;
    else if (input.value.trim()) changes[field] = input.value.trim();
  }
  return changes;
}

function showContactChanges(changes) {
  const warnings = [];
  for (const [field, label] of Object.entries(contactLabels)) {
    const unlink = changes[field] === null;
    $("unlink-" + field).textContent = unlink ? "撤销解绑" : "解绑" + label;
    $("contact-" + field).placeholder = unlink ? "保存后将解除绑定" :
      (editing.contacts[field] ? "输入新" : "输入") + label;
    if (unlink) warnings.push("解绑" + label);
    else if (editing.contacts[field] && changes[field]) warnings.push("换绑" + label);
  }
  $("contacts-warning").textContent = warnings.length ? `将${warnings.join("、")}，保存后会移除原绑定。` : "";
}

function openAdjustment(id, type) {
  const player = $("detail").open ? detail : players?.find(p => p.player_id === id);
  if (!player || player.player_id !== id) return;
  const cap = adjustmentCap(admin, player, type);
  if (!cap) return;
  recipient = player;
  action = type;
  const { label, reasons } = adjustments[action];
  $("grant-form").reset();
  $("grant").dataset.action = action;
  $("grant-title").textContent = `${label}积分`;
  $("reason-label").textContent = `${label}原因（必填，玩家可见）`;
  $("reasons").innerHTML = reasons.map(reason => `<button type="button">${reason}</button>`).join("");
  const submit = $("grant-form").querySelector('[type="submit"]');
  submit.textContent = `确认${label}`;
  submit.className = action === "deduct" ? "danger" : "primary";
  $("recipient").innerHTML = identity(player, true);
  $("grant-error").textContent = "";
  $("grant-cap").textContent = `最多可${label} ${number(cap)} 积分`;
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
  if (action === "deduct" && amount() > recipient.balance) return "玩家积分不足，扣除数量不能超过当前余额。";
  const cap = adjustmentCap(admin, recipient, action);
  return amount() > cap ? `本次最多可${adjustments[action].label} ${number(cap)} 积分。` : "";
}

function adjustmentPayload() {
  return {
    player_id: recipient.player_id, points: amount(), reason: $("grant-reason").value.trim(),
    internal_note: $("grant-internal-note").value.trim(),
  };
}

// 与服务端一致，按去除首尾空白后的 Unicode 码点计数。
function textError({ reason, internal_note }, submitting = false) {
  if (submitting && !reason) return ["grant-reason", `请填写${adjustments[action].label}原因。`];
  if (Array.from(reason).length > 500) return ["grant-reason", "积分调整原因不能超过 500 字。"];
  if (Array.from(internal_note).length > 500) return ["grant-internal-note", "内部备注不能超过 500 字。"];
}

function adjustmentKey(payload) {
  return JSON.stringify([action, payload]);
}

function updatePreview() {
  const payload = adjustmentPayload();
  const { points, reason, internal_note } = payload;
  const delta = action === "deduct" ? -points : points;
  const error = amountError();
  $("counter").textContent = `${Array.from(reason).length} / 500`;
  $("note-counter").textContent = `${Array.from(internal_note).length} / 500`;
  $("balance-preview").innerHTML = `${number(recipient.balance)} ${icon("arrow")}
      <span>${error ? "—" : number(Number(recipient.balance) + delta)}</span>`;
  $("grant-error").textContent = pending.has(adjustmentKey(payload))
    ? `上次${adjustments[action].label}结果待核对。再次提交将重试原单，不会重复操作。`
    : ($("grant-points").value && error) || textError(payload)?.[1] || "";
  document.querySelectorAll("#amounts button").forEach(button =>
    button.setAttribute("aria-pressed", String(Number(button.dataset.amount) === points)));
  document.querySelectorAll("#reasons button").forEach(button =>
    button.setAttribute("aria-pressed", String(button.textContent === reason)));
}

function busy(dialog, value) {
  dialog.toggleAttribute("aria-busy", value);
  dialog.querySelector("form").inert = value;
}

async function submitAdjustment(event) {
  event.preventDefault();
  const modal = $("grant");
  if (!recipient || modal.hasAttribute("aria-busy")) return;
  const { label, path } = adjustments[action];
  const payload = adjustmentPayload();
  const { points } = payload;
  const invalidAmount = amountError();
  const error = invalidAmount ? ["grant-points", invalidAmount] : textError(payload, true);
  if (error) {
    const [field, message] = error;
    $("grant-error").textContent = message;
    $(field).focus();
    return;
  }

  // Preserve the idempotency key if the response is lost, including across dialog reopens.
  const player = recipient;
  const signature = adjustmentKey(payload);
  if (!pending.has(signature)) pending.set(signature, crypto.randomUUID());
  busy(modal, true);
  const button = modal.querySelector('[type="submit"]');
  button.textContent = `${label}中…`;
  let result;
  try {
    result = await api(path, { ...payload, request_key: pending.get(signature) });
  } catch (error) {
    const rejected = error.status && error.status < 500;
    if (rejected) pending.delete(signature);
    $("grant-error").textContent = rejected ? error.message
      : `暂未确认${label}结果。请核对记录，或保持内容不变重试。`;
    return;
  } finally {
    busy(modal, false);
    button.textContent = `确认${label}`;
  }
  pending.delete(signature);
  if (!admin) return;
  modal.close();
  recipient = null;
  // Commit the receipt before refetching so a failed refresh cannot look like a failed adjustment.
  admin.daily_granted = result.admin_daily_granted;
  admin.daily_deducted = result.admin_daily_deducted;
  const listed = players?.find(p => p.player_id === player.player_id);
  if (listed) listed.balance = result.balance_after;
  renderAdmin();
  renderPlayers();
  if ($("detail").open) openDetail(player.player_id);
  notify(`${displayName(player)} 已${label} ${number(points)} 积分，余额 ${number(result.balance_after)}`);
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
  else if (data.operation) openOperation(button);
  else if (data.grant) openAdjustment(data.grant, "grant");
  else if (data.deduct) openAdjustment(data.deduct, "deduct");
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
    else if (copy || button.id === "copy-guest-key") {
      try {
        await navigator.clipboard.writeText(copy || $("guest-key").value);
        notify(copy ? "ID 已复制" : "游客凭证已复制");
      } catch {
        notify(copy ? "复制失败，请手动复制详情中的 ID" : "复制失败，请显示凭证后手动复制。");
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
    } else if (button.id === "create-player-btn") openPlayerEditor(null);
    else if (button.id === "edit-player-btn" && detail) openPlayerEditor(detail);
    else if (button.id === "show-guest-key") maskGuestKey($("guest-key").type === "text");
    else if (button.id === "created-detail") {
      const id = button.dataset.playerId;
      $("created-player").close();
      openDetail(id);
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
  $("player-form").oninput = updateEditor;
  $("player-form").onsubmit = submitPlayer;
  $("player-editor").onclose = () => resetContactFields();
  for (const field in contactLabels) {
    $("unlink-" + field).onclick = () => {
      const input = $("contact-" + field);
      input.value = "";
      input.disabled = !input.disabled;
      updateEditor();
    };
  }
  $("created-player").onclose = clearGuestKey;
  $("operation-detail").onclose = () => {
    if (!$("operation-detail").open) $("operation-content").replaceChildren();
  };
  window.addEventListener("pagehide", () => {
    $("player-editor").close();
    resetContactFields();
    $("created-player").close();
    clearGuestKey();
  });
  $("grant-form").oninput = updatePreview;
  $("grant-form").onsubmit = submitAdjustment;
  $("grant").onclose = () => {
    if (!$("grant").open) $("grant-form").reset();
  };
  $("confirm-id").oninput = event => {
    $("delete-form").querySelector(".danger").disabled = event.target.value.trim() !== detail?.player_id;
  };
  $("delete-form").onsubmit = submitDelete;
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.oncancel = event => {
      if (dialog.hasAttribute("aria-busy")) event.preventDefault();
    };
    dialog.onclick = event => {
      if (event.target !== dialog || dialog.hasAttribute("aria-busy") || dialog === $("created-player")) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    };
  });
}

bindEvents();
if (token) login();
else showLogin();
