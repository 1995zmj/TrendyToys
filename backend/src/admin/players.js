const { createHmac } = require("node:crypto");
const { requireAdminWrite } = require("../auth");
const { badRequest, conflict, forbidden, notFound } = require("../lib/errors");
const { log } = require("../lib/logger");
const { GUEST_ISSUER, guestSubject } = require("../modules/account/binding");
const { readContacts } = require("./contacts");

const CREATE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PLAYER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validStatus = value => value === "active" || value === "blocked";

function requirePlayerId(value) {
  if (typeof value !== "string" || !PLAYER_ID.test(value)) {
    throw badRequest("INVALID_REQUEST", "player_id 格式不正确");
  }
}

function readName(input, permitted) {
  if (Object.keys(input).some(key => !permitted.includes(key))) {
    throw badRequest("INVALID_REQUEST", "包含不允许的用户信息字段");
  }
  const raw = input.display_name;
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > 48 || Array.from(name).length > 24 ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(raw) ||
      !/[^\s\p{Cf}\p{M}]/u.test(name)) {
    throw badRequest("INVALID_DISPLAY_NAME", "昵称须为 1 至 24 个字符，不能包含控制字符或仅含空白");
  }
  return name;
}

async function createPlayer(repo, admin, input, cfg) {
  requireAdminWrite(admin);
  const displayName = readName(input, ["display_name", "request_key"]);
  if (typeof input.request_key !== "string" || !CREATE_KEY.test(input.request_key)) {
    throw badRequest("INVALID_REQUEST", "创建用户需要 UUID v4 请求编号");
  }

  // 同一管理员重试时命中同一游客身份的唯一键。库中只保存凭证摘要。
  const guestKey = createHmac("sha256", cfg.jwtSecret)
    .update(`admin-create-guest:v1:${admin.admin_id}:${input.request_key.toLowerCase()}`)
    .digest("hex");
  const player = await repo.provisionPlayer({
    issuer: GUEST_ISSUER, subject: guestSubject(guestKey), displayName,
  });
  if (player.display_name !== displayName) {
    throw conflict("REQUEST_KEY_REUSED", "该请求编号已创建过用户，请核对原账号");
  }
  const { player_id, display_name, status, balance } = player;
  log("info", "admin_player_created", { admin_id: admin.admin_id, player_id, replay: !player.is_new });
  return { player_id, display_name, status, balance, guest_key: guestKey };
}

async function updatePlayerProfile(repo, admin, playerId, input) {
  requireAdminWrite(admin);
  requirePlayerId(playerId);
  if (input.status !== undefined && admin.role !== "owner") {
    throw forbidden("FORBIDDEN", "只有所有者可以更改账号状态");
  }
  const displayName = readName(input, ["display_name", "status", "expected_display_name", "expected_status", "contacts"]);
  if (typeof input.expected_display_name !== "string" || !validStatus(input.expected_status) ||
      (input.status !== undefined && !validStatus(input.status))) {
    throw badRequest("INVALID_REQUEST", "请提供原昵称及有效的账号状态");
  }
  const patch = { ...input, display_name: displayName };
  if (input.contacts !== undefined) patch.contacts = readContacts(input.contacts);
  const updated = await repo.updatePlayerProfile(admin, playerId, patch);
  log("info", "admin_player_updated", {
    admin_id: admin.admin_id, player_id: playerId, renamed: input.expected_display_name !== displayName,
    previous_status: input.expected_status, status: updated.status,
  });
  if (patch.contacts) logContactUpdate(admin, playerId, patch.contacts, updated.contacts);
  return updated;
}

function logContactUpdate(admin, playerId, patch, contacts) {
  log("info", "admin_player_contacts_updated", {
    admin_id: admin.admin_id, player_id: playerId, version: contacts.version,
    fields: Object.keys(patch).filter(key => key !== "expected_version"),
  });
}

// 保留旧版管理页单独修改联系方式的接口。
async function updatePlayerContacts(repo, admin, playerId, input) {
  requireAdminWrite(admin);
  requirePlayerId(playerId);
  const patch = readContacts(input);
  const contacts = await repo.updatePlayerContacts(admin, playerId, patch);
  logContactUpdate(admin, playerId, patch, contacts);
  return { player_id: playerId, contacts };
}

// 对比管理员打开编辑窗口时看到的值，避免覆盖别人刚修改的昵称或封禁状态。
function resolveProfile(admin, player, input) {
  if (!player) throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  if (input.status !== undefined && admin.role !== "owner") {
    throw forbidden("FORBIDDEN", "只有所有者可以更改账号状态");
  }
  if (player.display_name !== input.expected_display_name || player.status !== input.expected_status) {
    throw conflict("PLAYER_CHANGED", "玩家资料已经变更，请重新打开编辑窗口核对");
  }
  return { player_id: player.player_id, display_name: input.display_name, status: input.status ?? player.status };
}

module.exports = { requirePlayerId, createPlayer, updatePlayerProfile, updatePlayerContacts, resolveProfile };
