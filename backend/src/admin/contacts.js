const { badRequest, conflict, notFound } = require("../lib/errors");

// 后台代绑仅用于联系玩家。不能写入登录身份表或改变游客登录资格。
function normalizePhone(value) {
  if (value === null) return null;
  const number = typeof value === "string" ? value.trim().replace(/[ ()-]/g, "") : "";
  if (/^1[3-9]\d{9}$/.test(number)) return "+86" + number;
  if (/^\+[1-9]\d{7,14}$/.test(number) &&
      (!number.startsWith("+86") || /^\+861[3-9]\d{9}$/.test(number))) return number;
  throw badRequest("INVALID_PHONE", "请填写 11 位大陆手机号或带 + 和国家区号的国际号码");
}

function normalizeEmail(value) {
  if (value === null) return null;
  const email = typeof value === "string" ? value.trim() : "";
  const [local, domain, extra] = email.split("@", 3);
  const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  if (email.length > 254 || extra !== undefined || !domain || local.length > 64 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local) || local.startsWith(".") ||
      local.endsWith(".") || local.includes("..") || !/\.[a-z]{2,63}$/i.test(domain) ||
      !domain.split(".").every(label => labelPattern.test(label))) {
    throw badRequest("INVALID_EMAIL", "请填写有效的邮箱地址");
  }
  return email.toLowerCase();
}

function readContacts(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw badRequest("INVALID_REQUEST", "联系方式必须是 JSON 对象");
  }
  const { expected_version, phone, email } = input;
  if (!Number.isInteger(expected_version) || expected_version < 0 || expected_version > 0xffffffff ||
      (phone === undefined && email === undefined) ||
      Object.keys(input).some(key => !["expected_version", "phone", "email"].includes(key))) {
    throw badRequest("INVALID_REQUEST", "请提供联系方式版本号和需要更改的手机号或邮箱");
  }
  const patch = { expected_version };
  if (phone !== undefined) patch.phone = normalizePhone(phone);
  if (email !== undefined) patch.email = normalizeEmail(email);
  return patch;
}

function resolveContacts(player, patch) {
  if (!player) throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  const { contact_phone: phone = null, contact_email: email = null, contact_version: version = 0 } = player;
  if (version !== patch.expected_version) {
    throw conflict("CONTACTS_CHANGED", "联系方式已变更，请核对最新绑定后重新操作");
  }
  // 缺省时保留原值，只有显式传 null 才能解绑。
  const nextPhone = patch.phone === undefined ? phone : patch.phone;
  const nextEmail = patch.email === undefined ? email : patch.email;
  return {
    contact_phone: nextPhone,
    contact_email: nextEmail,
    contact_version: version + Number(nextPhone !== phone || nextEmail !== email),
  };
}

function contactInUse(field) {
  return field === "phone"
    ? conflict("PHONE_IN_USE", "该手机号已绑定其他玩家")
    : conflict("EMAIL_IN_USE", "该邮箱已绑定其他玩家");
}

function maskContacts({ contact_phone, contact_email, contact_version }) {
  const [local, domain] = contact_email ? contact_email.split("@") : [];
  const prefix = contact_phone?.startsWith("+86") ? contact_phone.slice(3, 6) : "+";
  return {
    phone: contact_phone ? prefix + "****" + contact_phone.slice(-4) : null,
    email: contact_email ? (local.length > 1 ? local[0] : "") + "***@" + domain : null,
    version: contact_version ?? 0,
  };
}

module.exports = { readContacts, resolveContacts, contactInUse, maskContacts };
