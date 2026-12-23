const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const read = file => readFileSync(join(__dirname, "../admin-web", file), "utf8");
const html = read("index.html");
// 在同一上下文执行浏览器模块，用本地表单和丢失响应的请求替身检查重试。
const script = new vm.Script(read("views.js").replace(/^export /gm, "") + "\n" +
  read("app.js").replace(/^import [^;]+;/, "") + "\nadmin = account; players = [player]; records = [record]; detail = player;");

const account = { admin_id: "aa", display_name: "运营甲", role: "operator",
  daily_granted: 0, daily_deducted: 0, daily_grant_limit: 500, per_grant_limit: 100 };
const record = { operation_id: "op-1", player_id: "f1", player_display_name: "旅人", admin_id: "aa",
  kind: "admin_deduct", points_delta: -100, balance_before: 100, balance_after: 0,
  reason: "重复发放 <b>核查</b>\n" + "长".repeat(450), internal_note: '内部工单 <img src="x"> & A',
  status: "completed", created_at: "2026-01-01T00:00:00Z" };
const player = { player_id: "f1", display_name: "旅人", balance: 100, daily_awarded: 0, status: "active",
  recent_ledger: [{ ...record, ledger_id: 87, operation_id: "op-ledger", delta: -100, reason: "调整差额", internal_note: "已对账" }],
  recent_operations: [{ ...record, operation_id: "op-2", reason: "", internal_note: "历史说明" }] };

function setup(deployed = false, secure = true) {
  const requests = [], fields = {};
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    fields[id] = {
      value: "", dataset: {}, setAttribute() {}, toggleAttribute() {}, hasAttribute: () => false,
      querySelector: () => ({}), reset() {}, showModal() { this.open = true; },
      replaceChildren() { this.innerHTML = ""; }, focus() { fields.focus = id; },
    };
  }
  const app = {
    account, player, record, clearTimeout, AbortSignal, crypto: require("node:crypto"),
    window: { isSecureContext: secure, addEventListener() {} }, sessionStorage: { getItem() {}, removeItem() {} },
    document: { body: { append() {} }, getElementById: id => fields[id], querySelectorAll: () => [], addEventListener() {} },
    async fetch(path, options) {
      requests.push({ path, ...JSON.parse(options.body) });
      throw Error("response lost");
    },
  };
  if (deployed) vm.runInNewContext(read("config.js"), app);
  script.runInNewContext(app);
  return { app, fields, requests };
}

test("独立部署的后台仅通过同源安全上下文提交登录，失败后不保留密码", async () => {
  const { fields, requests } = setup(true);
  assert.equal(fields["dev-login-btn"].hidden, true);
  assert.equal(fields["admin-login-form"].hidden, false);
  fields.username.value = " test-admin ";
  fields.password.value = "example";
  await fields["admin-login-form"].onsubmit({ preventDefault() {} });
  assert.deepEqual(requests, [{ path: "/game-api/v1/auth/admin", username: "test-admin", password: "example" }]);
  assert.equal(fields.password.value, "");
  assert.equal(fields["dashboard-view"].hidden, true);

  const unsafe = setup(true, false);
  assert.equal(unsafe.fields["admin-login-form"].hidden, true);
  assert.match(unsafe.fields["login-hint"].textContent, /HTTPS/);
  await unsafe.fields["admin-login-form"].onsubmit({ preventDefault() {} });
  assert.equal(unsafe.requests.length, 0);
});

for (const action of ["grant", "deduct"]) {
  test(action + " 分开校验两份说明，同内容重试原单，修改备注后生成新单", async () => {
    const { app, fields, requests } = setup();
    app.openAdjustment(player.player_id, action);
    const submit = () => fields["grant-form"].onsubmit({ preventDefault() {} });
    const reason = fields["grant-reason"], note = fields["grant-internal-note"];
    fields["grant-points"].value = "50";
    reason.value = "   ";
    note.value = "工单";
    await submit();
    assert.equal(fields.focus, "grant-reason");
    reason.value = "星".repeat(501);
    await submit();
    assert.match(fields["grant-error"].textContent, /500/);
    reason.value = "🐻".repeat(500);
    note.value = "字".repeat(501);
    await submit();
    assert.equal(fields.focus, "grant-internal-note");
    assert.equal(requests.length, 0);
    note.value = " 工单 " + "字".repeat(497) + " ";
    fields["grant-form"].oninput();
    assert.equal(fields.counter.textContent, "500 / 500");
    assert.equal(fields["note-counter"].textContent, "500 / 500");
    await submit();
    fields["grant-form"].oninput();
    assert.match(fields["grant-error"].textContent, /重试原单/);
    await submit();
    assert.deepEqual(requests[0], requests[1]);
    assert.ok(requests[0].request_key);
    assert.equal(requests[0].path, action === "grant" ? "/v1/admin/grants" : "/v1/admin/deductions");
    assert.equal(requests[0].reason, reason.value);
    assert.equal(requests[0].internal_note, note.value.trim());
    note.value = "";
    await submit();
    assert.equal(requests[2].internal_note, "");
    assert.notEqual(requests[2].request_key, requests[0].request_key);
  });
}

test("概览、搜索结果和最近操作仅渲染摘要，详情按操作编号查找并转义长文本", () => {
  const { app, fields } = setup();
  const table = (query, preview) => app.recordsTable([record], account, { query, page: 1 }, preview);
  for (const summary of [table("", true), table("重复发放"), table("内部工单"), table("运营甲"), app.playerDetail(player, account)]) {
    assert.match(summary, /data-operation="op-[12]"[^>]*>详情/);
    assert.match(summary, /后台扣除/);
    assert.match(summary, /-100/);
    assert.doesNotMatch(summary, /重复发放|内部工单|历史说明|调整差额|已对账|运营甲|已完成/);
  }
  assert.match(table("不存在"), /未找到/);
  const content = fields["operation-content"];
  app.handleListAction({ dataset: { operation: "op-1" }, closest: () => null });
  assert.equal(fields["operation-detail"].open, true);
  assert.match(content.innerHTML, /100 .*?0<\/dd>/);
  assert.match(content.innerHTML, /已完成/);
  assert.match(content.innerHTML, /运营甲/);
  assert.match(content.innerHTML, /重复发放 &lt;b&gt;核查&lt;\/b&gt;\n/);
  assert.ok(content.innerHTML.includes("长".repeat(450)));
  assert.match(content.innerHTML, /内部工单 &lt;img src=&quot;x&quot;&gt; &amp; A/);
  fields["operation-detail"].open = false;
  fields["operation-detail"].onclose();
  assert.equal(content.innerHTML, "");
  app.handleListAction({ dataset: { operation: "op-2" }, closest: selector => selector === "#operations" });
  assert.match(content.innerHTML, /玩家可见）<\/h3>\s*<p>未填写<\/p>/);
  assert.match(content.innerHTML, /仅后台可见）<\/h3>\s*<p>历史说明<\/p>/);
});

test("玩家积分流水单独按操作编号查看详情，未列入最近操作时仍能打开", () => {
  const { app, fields } = setup();
  const summary = app.playerDetail(player, account).split('id="ledger"')[1].split('id="operations"')[0];
  assert.match(summary, /data-operation="op-ledger"[^>]*>详情/);
  assert.doesNotMatch(summary, /变动前|变动后|调整差额|已对账|流水号/);
  app.handleListAction({ dataset: { operation: "op-ledger" }, closest: selector => selector === "#ledger" });
  const content = fields["operation-content"].innerHTML;
  assert.match(content, /流水号<\/dt><dd>87<\/dd>/);
  assert.match(content, /100 .*?0<\/dd>/);
  assert.match(content, /调整差额/);
  assert.match(content, /已对账/);
});
