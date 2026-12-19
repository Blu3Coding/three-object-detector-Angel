"use strict";
(async () => {
  const me = await boot("admin"); if (!me) return;
  const msg = (t, kind = "error") => { $("admin-msg").innerHTML = t ? `<p class="banner ${kind}">${esc(t)}</p>` : ""; };
  async function load() {
    let users, feedback;
    try { [{ users }, { feedback }] = await Promise.all([api("users"), api("feedback")]); }
    catch (e) { $("admin-body").hidden = true; return msg(e.status === 403 ? `Access denied (403): ${e.message}` : e.message); }
    $("admin-body").hidden = false;
    $("users").innerHTML = users.map(u => `<tr><td>${esc(u.name)}${u.id === me.id ? " (you)" : ""}</td><td>${esc(u.email)}</td>
      <td><select class="in" style="margin:0;width:auto" data-role="${u.id}" ${u.id === me.id ? "disabled" : ""}><option value="user"${u.role === "user" ? " selected" : ""}>user</option><option value="admin"${u.role === "admin" ? " selected" : ""}>admin</option></select></td>
      <td>${fmtDate(u.created_at)}</td><td><button type="button" class="btn" data-del="${u.id}" data-name="${esc(u.name)}" ${u.id === me.id ? "disabled" : ""}>Delete</button></td></tr>`).join("");
    $("fbs").innerHTML = feedback.length ? feedback.map(f => `<tr><td>${fmtDate(f.created_at)} ${fmtTime(f.created_at)}</td><td>${esc(f.user_name)}</td><td>${FEEDBACK_LABEL[f.type] || esc(f.type)}</td><td>${esc(f.note)}</td><td><a href="/history.html?open=${f.detection_id}">${shortId(f.detection_id)}</a></td></tr>`).join("") : '<tr><td colspan="5">No feedback yet.</td></tr>';
  }
  document.addEventListener("change", async e => {
    const id = e.target.dataset?.role; if (!id) return;
    try { await api("users/" + id, { method: "PATCH", body: { role: e.target.value } }); msg("Role updated.", "ok"); } catch (err) { msg(err.message); }
    load();
  });
  document.addEventListener("click", async e => {
    const id = e.target.dataset?.del; if (!id) return;
    if (!confirm(`Delete ${e.target.dataset.name} and all of their detections and feedback?`)) return;
    try { await api("users/" + id, { method: "DELETE" }); msg("Account deleted.", "ok"); } catch (err) { msg(err.message); }
    load();
  });
  load();
})();
