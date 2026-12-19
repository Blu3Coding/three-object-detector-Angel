"use strict";
// Shared by every page: API helper, login guard, navigation, drawing and formatting helpers.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
  if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch("/api/" + path, init); }
  catch { throw new Error("Cannot reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || "Request failed (" + res.status + ")."); e.status = res.status; throw e; }
  return data;
}

const NAV = [["index.html", "dashboard", "Dashboard"], ["detect.html", "detect", "Detect"], ["history.html", "history", "History"],
  ["analytics.html", "analytics", "Analytics"], ["performance.html", "performance", "Performance"], ["models.html", "models", "Models"], ["admin.html", "admin", "Users"]];

// Checks the session, draws the header, returns the signed-in user (or null after redirecting to login).
async function boot(page) {
  let me;
  try { me = (await api("auth/me")).user; }
  catch (e) {
    if (e.status === 401) { location.replace("/login.html?next=" + encodeURIComponent(location.pathname + location.search)); return null; }
    $("top").innerHTML = '<div class="mast"><span class="mark" aria-hidden="true">▣</span><span>Object Detection Lab</span></div>';
    document.querySelector("main").insertAdjacentHTML("afterbegin", '<p class="banner error">' + esc(e.message) + "</p>");
    return null;
  }
  $("top").innerHTML = '<div class="mast"><span class="mark" aria-hidden="true">▣</span><span class="brand">Object Detection Lab</span><nav class="nav" aria-label="Main">' +
    NAV.filter(n => n[1] !== "admin" || me.role === "admin").map(n => `<a href="/${n[0]}"${n[1] === page ? ' aria-current="page"' : ""}>${n[2]}</a>`).join("") +
    `</nav><span class="who"><span>${esc(me.name)} (${me.role})</span><button type="button" class="btn" id="logout">Log out</button></span></div>`;
  $("logout").onclick = async () => { try { await api("auth/logout", { method: "POST", body: {} }); } finally { location.href = "/login.html"; } };
  document.querySelector("main").insertAdjacentHTML("beforeend", '<footer>Photos are processed in this browser. Results are saved to your account.<a href="/credits.html">Photo and software credits</a></footer>');
  return me;
}

const pad = n => String(n).padStart(2, "0");
const localDay = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = iso => new Date(iso).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
const fmtTime = iso => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const countsText = c => Object.entries(c || {}).map(([k, v]) => `${k} ×${v}`).join(", ") || "none";
const countBy = boxes => boxes.reduce((c, b) => (c[b.label] = (c[b.label] || 0) + 1, c), {});
const shortId = id => String(id).slice(0, 8);
const rid = () => Math.random().toString(36).slice(2, 10);
const sum = a => a.reduce((s, x) => s + x, 0);
const avg = a => a.length ? sum(a) / a.length : 0;

const PALETTE = ["#ffb323", "#35dca1", "#6cc5ff", "#e98cff", "#ff8e79"];
const colorFor = label => PALETTE[Array.from(label).reduce((s, c) => s + c.codePointAt(0), 0) % PALETTE.length];

// Draws `img` (image, canvas or video frame) and its boxes. Box coordinates are in srcW x srcH pixels.
function drawBoxes(canvas, img, boxes, srcW, srcH, maxSide = 1600) {
  const ratio = Math.min(1, maxSide / Math.max(srcW, srcH));
  canvas.width = Math.max(1, Math.round(srcW * ratio));
  canvas.height = Math.max(1, Math.round(srcH * ratio));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const sx = canvas.width / srcW, sy = canvas.height / srcH;
  const font = Math.max(13, Math.round(Math.max(canvas.width, canvas.height) / 35));
  ctx.font = "bold " + font + "px sans-serif"; ctx.lineWidth = Math.max(3, font / 5);
  for (const box of boxes) {
    const ink = colorFor(box.label), text = box.label + " " + Math.round(box.score * 100) + "%";
    const x = box.left * sx, y = box.top * sy;
    ctx.strokeStyle = ink;
    ctx.strokeRect(x, y, (box.right - box.left) * sx, (box.bottom - box.top) * sy);
    const tw = ctx.measureText(text).width + 10;
    const tx = Math.max(0, Math.min(x, canvas.width - tw)), ty = Math.max(0, y - font - 7);
    ctx.fillStyle = ink; ctx.fillRect(tx, ty, tw, font + 6);
    ctx.fillStyle = "#132c25"; ctx.fillText(text, tx + 5, ty + font);
  }
}

function listItem(box, showModel) {
  const li = document.createElement("li"), dot = document.createElement("span");
  dot.className = "dot"; dot.style.backgroundColor = colorFor(box.label);
  li.append(dot, document.createTextNode(box.label));
  if (showModel && box.model) { const m = document.createElement("span"); m.className = "model-name"; m.textContent = box.model; li.append(m); }
  const s = document.createElement("strong"); s.textContent = Math.round(box.score * 100) + "%"; li.append(s);
  return li;
}

// Feedback dialog: reports an incorrect label, false detection or missed object for a saved record.
function openFeedback(detectionId, onDone) {
  const d = document.createElement("dialog"); d.className = "dlg";
  d.innerHTML = `<h2>Report an incorrect detection</h2>
    <label for="fb-type">What went wrong?</label>
    <select id="fb-type" class="in"><option value="wrong_label">Wrong label</option><option value="false_detection">False detection (nothing is there)</option><option value="missed_object">Missed object</option></select>
    <label for="fb-note">Details (optional)</label><textarea id="fb-note" class="in" rows="3" maxlength="500"></textarea>
    <p class="status" id="fb-msg" role="status"></p>
    <div class="row"><button type="button" class="primary" id="fb-send">Send feedback</button><button type="button" class="btn" id="fb-cancel">Cancel</button></div>`;
  document.body.append(d); d.showModal();
  const close = () => { d.close(); d.remove(); };
  d.querySelector("#fb-cancel").onclick = close; d.addEventListener("cancel", () => d.remove());
  d.querySelector("#fb-send").onclick = async () => {
    const msg = d.querySelector("#fb-msg"); msg.classList.remove("bad"); msg.textContent = "Sending…";
    try {
      const { feedback } = await api("feedback", { method: "POST", body: { detection_id: detectionId, type: d.querySelector("#fb-type").value, note: d.querySelector("#fb-note").value } });
      close(); if (onDone) onDone(feedback);
    } catch (e) { msg.textContent = e.message; msg.classList.add("bad"); }
  };
}
const FEEDBACK_LABEL = { wrong_label: "Wrong label", false_detection: "False detection", missed_object: "Missed object" };
