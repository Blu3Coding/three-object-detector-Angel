"use strict";
// Persistent storage. Production: Supabase (Postgres) over its REST API, using the server-side key.
// Local development only: a JSON file in .data/ (Vercel's disk is read-only/ephemeral, so it is refused there).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const BASE = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
const KEY = (process.env.SUPABASE_SERVICE_KEY || "").trim();
const remote = Boolean(BASE && KEY);
const FILE = process.env.LOCAL_DB_FILE || path.join(__dirname, "..", ".data", "db.json");

function configError() {
  const e = new Error("Database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_KEY in the Vercel project settings.");
  e.status = 503;
  return e;
}
function authHeaders() {
  const headers = {
    apikey: KEY,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  };
  if (KEY.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${KEY}`;
  }
  return headers;
}
async function rest(method, table, query, body) {
  const res = await fetch(`${BASE}/rest/v1/${table}${query}`, {
    method,
    headers: authHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) {
    console.error("Supabase", method, table, res.status, text.slice(0, 300));
    const e = new Error("The database request failed.");
    e.status = 502;
    throw e;
  }
  return text ? JSON.parse(text) : [];
}
const filter = m => Object.entries(m || {}).map(([k, v]) => `${encodeURIComponent(k)}=eq.${encodeURIComponent(v)}`).join("&");
const matches = (row, m) => Object.entries(m || {}).every(([k, v]) => row[k] === v);

function load() {
  if (process.env.VERCEL) throw configError();
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return { users: [], detections: [], feedback: [] }; }
}
function persist(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(data));
  fs.renameSync(FILE + ".tmp", FILE);
}

// Newest first. `columns` limits the fields returned (used to leave out the large thumbnail).
async function list(table, match = {}, columns) {
  if (remote) {
    const q = [`select=${columns ? columns.join(",") : "*"}`, filter(match), "order=created_at.desc", "limit=2000"].filter(Boolean).join("&");
    return rest("GET", table, "?" + q);
  }
  return (load()[table] || []).filter(r => matches(r, match))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(r => columns ? Object.fromEntries(columns.map(c => [c, r[c]])) : r);
}
async function insert(table, row) {
  if (remote) return (await rest("POST", table, "", row))[0];
  const data = load();
  const full = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
  (data[table] ||= []).push(full);
  persist(data);
  return full;
}
async function update(table, id, patch) {
  if (remote) return (await rest("PATCH", table, `?id=eq.${encodeURIComponent(id)}`, patch))[0];
  const data = load();
  const row = (data[table] || []).find(r => r.id === id);
  if (!row) return null;
  Object.assign(row, patch);
  persist(data);
  return row;
}
async function remove(table, match) {
  if (!Object.keys(match || {}).length) throw new Error("remove() needs a filter");
  if (remote) return rest("DELETE", table, "?" + filter(match));
  const data = load();
  data[table] = (data[table] || []).filter(r => !matches(r, match));
  persist(data);
}
module.exports = { mode: remote ? "supabase" : "local-file", list, insert, update, remove };