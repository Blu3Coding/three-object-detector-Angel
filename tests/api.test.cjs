// Run with: npm test   (uses a temporary local database file, never your real one)
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
process.env.LOCAL_DB_FILE = path.join(os.tmpdir(), "detector-test-" + Date.now() + ".json");
process.env.SESSION_SECRET = "test-secret";
delete process.env.ADMIN_EMAIL;
const handler = require("../api/index.js");

let server, base;
test.before(async () => { server = http.createServer(handler); await new Promise(r => server.listen(0, "127.0.0.1", r)); base = "http://127.0.0.1:" + server.address().port; });
test.after(() => server.close());

async function call(method, p, body, cookie) {
  const res = await fetch(base + "/api/" + p, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie");
  return { status: res.status, data: await res.json().catch(() => ({})), cookie: set ? set.split(";")[0] : null };
}
const box = (label = "Coins", score = 0.9) => ({ label, score, left: 10, top: 10, right: 60, bottom: 60 });
const rec = (extra = {}) => ({ model_id: "coins", source_name: "t.jpg", threshold: 0.25, inference_ms: 55.55, width: 640, height: 480, detections: [box(), box("Coins", 0.5)], ...extra });
let admin, user, recordId;

test("models are public and the 3 graded models are listed", async () => {
  const r = await call("GET", "models");
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.filter(m => !m.fallback).map(m => m.code), ["M1", "M2", "M3"]);
});
test("protected routes need a login", async () => {
  for (const p of ["detections", "feedback", "users", "auth/me"]) assert.equal((await call("GET", p)).status, 401, p);
});
test("register: first account is admin, second is a regular user; validation works", async () => {
  const a = await call("POST", "auth/register", { name: "Admin", email: "Admin@Test.com", password: "password123" });
  assert.equal(a.status, 201); assert.equal(a.data.user.role, "admin"); admin = a.cookie;
  const u = await call("POST", "auth/register", { name: "User", email: "user@test.com", password: "password123" });
  assert.equal(u.data.user.role, "user"); user = u.cookie;
  assert.equal((await call("POST", "auth/register", { name: "X", email: "user@test.com", password: "password123" })).status, 409);
  assert.equal((await call("POST", "auth/register", { name: "X", email: "bad", password: "password123" })).status, 400);
  assert.equal((await call("POST", "auth/register", { name: "X", email: "x@test.com", password: "short" })).status, 400);
});
test("login, wrong password, logout cookie", async () => {
  assert.equal((await call("POST", "auth/login", { email: "user@test.com", password: "nope" })).status, 401);
  const ok = await call("POST", "auth/login", { email: "USER@test.com", password: "password123" });
  assert.equal(ok.status, 200);
  assert.equal((await call("GET", "auth/me", null, ok.cookie)).data.user.email, "user@test.com");
  assert.match((await fetch(base + "/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).headers.get("set-cookie"), /Max-Age=0/);
});
test("a tampered session cookie is rejected", async () => {
  assert.equal((await call("GET", "auth/me", null, user.slice(0, -3) + "abc")).status, 401);
});
test("user management is admin-only", async () => {
  assert.equal((await call("GET", "users", null, user)).status, 403);
  const list = (await call("GET", "users", null, admin)).data.users;
  assert.equal(list.length, 2); assert.ok(!("password_hash" in list[0]));
  const target = list.find(x => x.email === "user@test.com");
  assert.equal((await call("PATCH", "users/" + target.id, { role: "admin" }, user)).status, 403);
  assert.equal((await call("PATCH", "users/" + target.id, { role: "root" }, admin)).status, 400);
});
test("save, list and reopen a detection; counts are computed on the server", async () => {
  const c = await call("POST", "detections", rec(), user);
  assert.equal(c.status, 201); recordId = c.data.record.id;
  assert.equal(c.data.record.total, 2); assert.deepEqual(c.data.record.counts, { Coins: 2 }); assert.equal(c.data.record.inference_ms, 55.6);
  const l = await call("GET", "detections", null, user);
  assert.equal(l.data.records.length, 1); assert.ok(!("detections" in l.data.records[0]));
  const g = await call("GET", "detections/" + recordId, null, user);
  assert.equal(g.data.record.detections.length, 2);
});
test("zero-detection runs can be saved", async () => {
  const c = await call("POST", "detections", rec({ detections: [] }), user);
  assert.equal(c.status, 201); assert.equal(c.data.record.total, 0);
});
test("bad detection input is rejected", async () => {
  assert.equal((await call("POST", "detections", rec({ model_id: "nope" }), user)).status, 400);
  assert.equal((await call("POST", "detections", rec({ detections: [box("Wallet")] }), user)).status, 400); // wrong class for coins
  assert.equal((await call("POST", "detections", rec({ threshold: 5 }), user)).status, 400);
  assert.equal((await call("POST", "detections", rec({ detections: "x" }), user)).status, 400);
  assert.equal((await call("POST", "detections", rec({ model_id: "all", detections: [box("Wallet"), box("Rubiks")] }), user)).status, 201);
});
test("users only see their own records; admin can see all", async () => {
  const [, , third] = [0, 0, (await call("POST", "auth/register", { name: "Third", email: "third@test.com", password: "password123" }))];
  assert.equal((await call("GET", "detections", null, third.cookie)).data.records.length, 0);
  assert.equal((await call("GET", "detections/" + recordId, null, third.cookie)).status, 404);
  assert.equal((await call("DELETE", "detections/" + recordId, null, third.cookie)).status, 404);
  const all = await call("GET", "detections?scope=all", null, admin);
  assert.ok(all.data.records.length >= 3); assert.ok(all.data.records[0].owner);
  assert.equal((await call("GET", "detections?scope=all", null, third.cookie)).data.records.length, 0);
});
test("feedback links to its detection record", async () => {
  assert.equal((await call("POST", "feedback", { detection_id: recordId, type: "weird" }, user)).status, 400);
  assert.equal((await call("POST", "feedback", { detection_id: "not-a-uuid", type: "wrong_label" }, user)).status, 404);
  const f = await call("POST", "feedback", { detection_id: recordId, type: "false_detection", note: "No coin here" }, user);
  assert.equal(f.status, 201);
  const g = await call("GET", "detections/" + recordId, null, user);
  assert.equal(g.data.feedback.length, 1); assert.equal(g.data.feedback[0].detection_id, recordId);
  assert.equal((await call("GET", "feedback", null, admin)).data.feedback[0].user_name, "User");
});
test("non-JSON writes are refused", async () => {
  const res = await fetch(base + "/api/detections", { method: "POST", headers: { "Content-Type": "text/plain", Cookie: user }, body: "{}" });
  assert.equal(res.status, 415);
});
test("admin changes a role, then deletes the account and its data", async () => {
  const target = (await call("GET", "users", null, admin)).data.users.find(x => x.email === "user@test.com");
  assert.equal((await call("PATCH", "users/" + target.id, { role: "admin" }, admin)).data.user.role, "admin");
  assert.equal((await call("PATCH", "users/" + target.id, { role: "user" }, admin)).data.user.role, "user");
  const self = (await call("GET", "auth/me", null, admin)).data.user;
  assert.equal((await call("DELETE", "users/" + self.id, null, admin)).status, 400);
  assert.equal((await call("DELETE", "users/" + target.id, null, admin)).status, 200);
  assert.equal((await call("GET", "auth/me", null, user)).status, 401);
  assert.equal((await call("GET", "detections/" + recordId, null, admin)).status, 404);
});
