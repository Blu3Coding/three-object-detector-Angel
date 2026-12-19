"use strict";
// Password hashing (scrypt) and signed session tokens (HMAC-SHA256). No third-party packages.
const crypto = require("node:crypto");

const SECRET = process.env.SESSION_SECRET || (process.env.VERCEL ? "" : "dev-only-secret-change-me");
const MAX_AGE = 7 * 24 * 3600; // seconds

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + ":" + crypto.scryptSync(password, salt, 64).toString("hex");
}
function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, "hex"), b = crypto.scryptSync(password, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function mac(body) { return crypto.createHmac("sha256", SECRET).update(body).digest("base64url"); }
function sign(uid) {
  if (!SECRET) { const e = new Error("SESSION_SECRET is not set on the server."); e.status = 503; throw e; }
  const body = Buffer.from(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + MAX_AGE })).toString("base64url");
  return body + "." + mac(body);
}
function verify(token) {
  if (!SECRET || typeof token !== "string") return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const good = Buffer.from(mac(body)), given = Buffer.from(sig);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}
const cookie = (token, secure) => `session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${token ? MAX_AGE : 0}${secure ? "; Secure" : ""}`;
module.exports = { hashPassword, verifyPassword, sign, verify, cookie };
