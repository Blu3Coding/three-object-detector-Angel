"use strict";
(async () => {
  const me = await boot("history"); if (!me) return;
  const isAdmin = me.role === "admin";
  let records = [], shown = [], current = null;

  const csvCell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

  async function load() {
    $("rows").innerHTML = '<tr><td colspan="10">Loading…</td></tr>';
    try { records = (await api(isAdmin && $("all-users").checked ? "detections?scope=all" : "detections")).records; }
    catch (e) { $("rows").innerHTML = `<tr><td colspan="10" class="bad">${esc(e.message)}</td></tr>`; return; }
    apply();
  }
  function apply() {
    const q = $("q").value.trim().toLowerCase(), m = $("f-model").value, c = $("f-class").value, from = $("f-from").value, to = $("f-to").value;
    shown = records.filter(r => {
      if (m && r.model_id !== m) return false;
      if (c && !(r.counts && r.counts[c] > 0)) return false;
      const d = localDay(r.created_at); if ((from && d < from) || (to && d > to)) return false;
      return !q || `${r.source_name} ${r.model_title} ${Object.keys(r.counts || {}).join(" ")} ${r.id}`.toLowerCase().includes(q);
    });
    const showOwner = isAdmin && $("all-users").checked; $("th-owner").hidden = !showOwner;
    $("rows").innerHTML = shown.length ? shown.map(r => `<tr><td>${fmtDate(r.created_at)}</td><td>${fmtTime(r.created_at)}</td><td>${esc(r.model_title)}</td><td>${esc(r.source_name)}</td>
      <td>${esc(countsText(r.counts))}</td><td class="num">${r.total}</td><td class="num">${Math.round(r.threshold * 100)}%</td><td class="num">${Number(r.inference_ms).toFixed(0)} ms</td>
      ${showOwner ? `<td>${esc(r.owner)}</td>` : ""}<td class="noprint"><button type="button" class="btn" data-id="${r.id}">Open</button></td></tr>`).join("")
      : `<tr><td colspan="10">${records.length ? "No records match these filters." : 'No saved runs yet. <a href="/detect.html">Run a detection</a>.'}</td></tr>`;
    $("shown").textContent = `${shown.length} of ${records.length} records`;
    const f = [q && `search "${q}"`, m && `model ${m}`, c && `class ${c}`, from && `from ${from}`, to && `to ${to}`].filter(Boolean).join(", ");
    $("print-head").textContent = `Detection report for ${me.name}, generated ${new Date().toLocaleString()}. ${shown.length} records${f ? " (filters: " + f + ")" : ""}.`;
  }

  async function openRecord(id) {
    let data;
    try { data = await api("detections/" + id); } catch (e) { alert(e.message); return; }
    const { record: r, feedback } = data; current = r;
    $("d-title").textContent = `${r.model_title}: ${r.source_name || "record"}`;
    const boxes = r.detections || [], canvas = $("d-canvas");
    $("d-nopic").hidden = !!r.thumb; canvas.hidden = !r.thumb;
    if (r.thumb) { const img = new Image(); img.src = r.thumb; try { await img.decode(); drawBoxes(canvas, img, boxes, r.width, r.height, 640); } catch { canvas.hidden = true; } }
    $("d-kv").innerHTML = [["Model", r.model_title], ["Date", fmtDate(r.created_at)], ["Time", fmtTime(r.created_at)], ["Threshold", Math.round(r.threshold * 100) + "%"],
      ["Counts", countsText(r.counts)], ["Objects", r.total], ["Inference", Number(r.inference_ms).toFixed(1) + " ms"], ["Image size", `${r.width} × ${r.height}`], ["Record ID", r.id]]
      .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
    $("d-list").replaceChildren(...boxes.map(b => listItem(b, true)));
    if (!boxes.length) $("d-list").innerHTML = '<li>No object detected at this threshold.</li>';
    $("d-fb").innerHTML = feedback.length ? feedback.map(f => `<li><strong style="margin:0">${FEEDBACK_LABEL[f.type]}</strong><span>${esc(f.note)}</span><span class="model-name" style="margin-left:auto">${fmtDate(f.created_at)}</span></li>`).join("") : "<li>No feedback yet.</li>";
    if (!$("dlg").open) $("dlg").showModal();
  }

  $("rows").addEventListener("click", e => { const b = e.target.closest("button[data-id]"); if (b) openRecord(b.dataset.id); });
  $("d-close").onclick = () => $("dlg").close();
  $("d-report").onclick = () => openFeedback(current.id, () => openRecord(current.id));
  $("d-delete").onclick = async () => {
    if (!confirm("Delete this record and its feedback? This cannot be undone.")) return;
    try { await api("detections/" + current.id, { method: "DELETE" }); $("dlg").close(); await load(); } catch (e) { alert(e.message); }
  };
  for (const id of ["q", "f-model", "f-class", "f-from", "f-to"]) $(id).addEventListener("input", apply);
  $("clear").onclick = () => { for (const id of ["q", "f-model", "f-class", "f-from", "f-to"]) $(id).value = ""; apply(); };
  $("all-users").addEventListener("change", load);
  $("print").onclick = () => window.print();
  $("csv").onclick = () => {
    if (!shown.length) return alert("There are no records to export. Change the filters or run a detection first.");
    const showOwner = isAdmin && $("all-users").checked;
    const head = ["Record ID", "Date", "Time", "Model", "Source", "Threshold %", "Objects", "Class counts", "Inference ms", ...(showOwner ? ["User"] : [])];
    const lines = [head, ...shown.map(r => [r.id, localDay(r.created_at), fmtTime(r.created_at), r.model_title, r.source_name, Math.round(r.threshold * 100), r.total,
      Object.entries(r.counts || {}).map(([k, v]) => `${k}:${v}`).join("; "), r.inference_ms, ...(showOwner ? [r.owner] : [])])];
    const blob = new Blob(["\ufeff" + lines.map(l => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `detection-report-${localDay(new Date().toISOString())}.csv`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  try {
    const models = await api("models");
    for (const m of models) $("f-model").add(new Option(`${m.code}: ${m.title}`, m.id));
    $("f-model").add(new Option("All three models together", "all"));
    for (const l of [...new Set(models.flatMap(m => m.labels))]) $("f-class").add(new Option(l, l));
  } catch {}
  $("all-wrap").hidden = !isAdmin;
  await load();
  const open = new URLSearchParams(location.search).get("open"); if (open) openRecord(open);
})();
