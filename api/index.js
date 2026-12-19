"use strict";
// One serverless function that serves every /api/* route (see vercel.json rewrite).
const models = require("../models.json");
const db = require("../lib/db");
const auth = require("../lib/auth");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const MAIN = models.filter(m => !m.fallback);
const ALL_MODEL = { id: "all", title: "All three models", labels: [...new Set(MAIN.flatMap(m => m.labels))] };
const FEEDBACK_TYPES = ["wrong_label", "false_detection", "missed_object"];
const LIST_COLUMNS = ["id", "user_id", "model_id", "model_title", "source_name", "threshold", "total", "counts", "inference_ms", "width", "height", "batch_id", "created_at"];

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const num = (v, min, max, name) => {
  const n = Number(v);
  if (v === null || v === "" || !Number.isFinite(n) || n < min || n > max) fail(400, `${name} is missing or out of range.`);
  return n;
};
const str = (v, max, name, required = false) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) fail(400, `${name} is required.`);
  return s.slice(0, max);
};

function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}
async function readBody(req) {
  if (!/application\/json/i.test(req.headers["content-type"] || "")) fail(415, "Send the request as application/json.");
  let raw = req.body;
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) return raw; // already parsed (Vercel)
  if (raw === undefined || raw === null) {
    raw = await new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on("data", c => { size += c.length; if (size > 400000) { reject(new HttpError(413, "Request is too large.")); req.destroy(); } else chunks.push(c); });
      req.on("end", () => resolve(Buffer.concat(chunks).toString()));
      req.on("error", reject);
    });
  }
  try { return raw.length ? JSON.parse(String(raw)) : {}; } catch { return fail(400, "The request body is not valid JSON."); }
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, created_at: u.created_at });
const secure = req => (req.headers["x-forwarded-proto"] || "").split(",")[0] === "https";

async function currentUser(req) {
  const raw = (req.headers.cookie || "").split(";").map(s => s.trim()).find(s => s.startsWith("session="));
  const payload = raw ? auth.verify(raw.slice(8)) : null;
  if (!payload || !UUID.test(payload.uid)) return null;
  const [user] = await db.list("users", { id: payload.uid });
  return user || null;
}
const requireUser = async req => (await currentUser(req)) || fail(401, "Please log in to continue.");
const requireAdmin = async req => {
  const u = await requireUser(req);
  if (u.role !== "admin") fail(403, "Administrator access required. Your account is a regular user.");
  return u;
};
const withoutThumb = ({ thumb, ...rest }) => rest;
const idOf = s => UUID.test(s || "") ? s : fail(404, "Record not found.");

function cleanDetection(b) {
  const model = b.model_id === "all" ? ALL_MODEL : models.find(m => m.id === b.model_id) || fail(400, "Unknown model.");
  if (!Array.isArray(b.detections) || b.detections.length > 300) fail(400, "detections must be a list of at most 300 boxes.");
  const detections = b.detections.map(d => {
    if (!d || !model.labels.includes(d.label)) fail(400, "Unknown class label for this model.");
    return {
      label: d.label, score: num(d.score, 0, 1, "score"),
      left: num(d.left, 0, 20000, "left"), top: num(d.top, 0, 20000, "top"),
      right: num(d.right, 0, 20000, "right"), bottom: num(d.bottom, 0, 20000, "bottom"),
      ...(typeof d.model === "string" ? { model: d.model.slice(0, 60) } : {})
    };
  });
  const counts = {};
  for (const d of detections) counts[d.label] = (counts[d.label] || 0) + 1;
  const thumb = typeof b.thumb === "string" && b.thumb.length <= 200000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.thumb) ? b.thumb : null;
  return {
    model_id: model.id, model_title: model.title, source_name: str(b.source_name, 120, "source_name"),
    threshold: num(b.threshold, 0.05, 0.95, "threshold"), total: detections.length, counts, detections,
    inference_ms: Math.round(num(b.inference_ms, 0, 600000, "inference_ms") * 10) / 10,
    width: Math.round(num(b.width, 1, 20000, "width")), height: Math.round(num(b.height, 1, 20000, "height")),
    thumb, batch_id: str(b.batch_id, 40, "batch_id") || null
  };
}

async function deleteDetection(id) {
  await db.remove("feedback", { detection_id: id });
  await db.remove("detections", { id });
}

async function route(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.searchParams.get("route") ?? url.pathname.replace(/^\/api\/?/, "");
  const parts = path.split("/").filter(Boolean);
  const method = req.method;
  const [a, b] = parts;

  if (a === "models" && !b) {
    if (method !== "GET" && method !== "HEAD") fail(405, "Method not allowed.");
    return send(res, 200, models);
  }

  // ---- authentication
  if (a === "auth") {
    if (b === "me" && method === "GET") return send(res, 200, { user: publicUser(await requireUser(req)) });
    if (b === "logout" && method === "POST") return send(res, 200, { ok: true }, { "Set-Cookie": auth.cookie("", secure(req)) });
    if (b === "register" && method === "POST") {
      const body = await readBody(req);
      const name = str(body.name, 60, "Name", true), email = str(body.email, 320, "Email", true).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";
      if (!EMAIL.test(email)) fail(400, "Enter a valid email address.");
      if (password.length < 8 || password.length > 128) fail(400, "Password must be 8 to 128 characters.");
      const users = await db.list("users");
      if (users.some(u => u.email.toLowerCase() === email)) fail(409, "That email is already registered.");
      const isAdmin = !users.length || email === (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
      const user = await db.insert("users", { name, email, password_hash: auth.hashPassword(password), role: isAdmin ? "admin" : "user" });
      return send(res, 201, { user: publicUser(user) }, { "Set-Cookie": auth.cookie(auth.sign(user.id), secure(req)) });
    }
    if (b === "login" && method === "POST") {
      const body = await readBody(req);
      const email = str(body.email, 320, "Email").toLowerCase();
      const [user] = email ? await db.list("users", { email }) : []; // emails are stored lower-case
      if (!user || typeof body.password !== "string" || !auth.verifyPassword(body.password, user.password_hash)) fail(401, "Incorrect email or password.");
      return send(res, 200, { user: publicUser(user) }, { "Set-Cookie": auth.cookie(auth.sign(user.id), secure(req)) });
    }
    fail(404, "Not found.");
  }

  // ---- user management (administrator only)
  if (a === "users") {
    const admin = await requireAdmin(req);
    if (!b && method === "GET") return send(res, 200, { users: (await db.list("users")).reverse().map(publicUser) });
    const id = idOf(b);
    const [target] = await db.list("users", { id });
    if (!target) fail(404, "Account not found.");
    if (id === admin.id) fail(400, "Use another administrator account to change or delete your own account.");
    if (method === "PATCH") {
      const body = await readBody(req);
      if (!["user", "admin"].includes(body.role)) fail(400, "Role must be user or admin.");
      return send(res, 200, { user: publicUser(await db.update("users", id, { role: body.role })) });
    }
    if (method === "DELETE") {
      for (const d of await db.list("detections", { user_id: id }, ["id"])) await db.remove("feedback", { detection_id: d.id });
      await db.remove("feedback", { user_id: id });
      await db.remove("detections", { user_id: id });
      await db.remove("users", { id });
      return send(res, 200, { ok: true });
    }
    fail(405, "Method not allowed.");
  }

  // ---- detection records
  if (a === "detections") {
    const user = await requireUser(req);
    if (!b && method === "POST") {
      const row = await db.insert("detections", { user_id: user.id, ...cleanDetection(await readBody(req)) });
      return send(res, 201, { record: withoutThumb(row) });
    }
    if (!b && method === "GET") {
      const all = user.role === "admin" && url.searchParams.get("scope") === "all";
      const rows = await db.list("detections", all ? {} : { user_id: user.id }, LIST_COLUMNS);
      if (all) {
        const names = Object.fromEntries((await db.list("users")).map(u => [u.id, u.name]));
        rows.forEach(r => { r.owner = names[r.user_id] || "(deleted)"; });
      }
      return send(res, 200, { records: rows });
    }
    const id = idOf(b);
    const [row] = await db.list("detections", { id });
    if (!row || (row.user_id !== user.id && user.role !== "admin")) fail(404, "Record not found.");
    if (method === "GET") return send(res, 200, { record: row, feedback: await db.list("feedback", { detection_id: id }) });
    if (method === "DELETE") { await deleteDetection(id); return send(res, 200, { ok: true }); }
    fail(405, "Method not allowed.");
  }

  // ---- incorrect-detection feedback
  if (a === "feedback" && !b) {
    const user = await requireUser(req);
    if (method === "POST") {
      const body = await readBody(req);
      const detection_id = idOf(body.detection_id);
      const [row] = await db.list("detections", { id: detection_id }, ["id", "user_id"]);
      if (!row || (row.user_id !== user.id && user.role !== "admin")) fail(404, "Detection record not found. Save the result first.");
      if (!FEEDBACK_TYPES.includes(body.type)) fail(400, "Choose a feedback type.");
      const fb = await db.insert("feedback", { detection_id, user_id: user.id, type: body.type, note: str(body.note, 500, "note") });
      return send(res, 201, { feedback: fb });
    }
    if (method === "GET") {
      const all = user.role === "admin";
      const rows = await db.list("feedback", all ? {} : { user_id: user.id });
      if (all) {
        const names = Object.fromEntries((await db.list("users")).map(u => [u.id, u.name]));
        rows.forEach(r => { r.user_name = names[r.user_id] || "(deleted)"; });
      }
      return send(res, 200, { feedback: rows });
    }
  }
  fail(404, "Not found.");
}

module.exports = async function handler(req, res) {
  try { await route(req, res); }
  catch (e) {
    if (e.status) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: "Unexpected server error." });
  }
};
