"use strict";
(async () => {
  const me = await boot("performance"); if (!me) return;
  try {
    const [models, { records }, { feedback }] = await Promise.all([api("models"), api("detections"), api("feedback")]);
    const main = models.filter(m => !m.fallback), val = v => v === null || v === undefined || v === "" ? "—" : v;
    $("perf").innerHTML = main.map(m => { const x = m.metrics || {};
      return `<tr><td><strong>${esc(m.code)}</strong> ${esc(m.title)}</td><td>${esc(val(x.checkpoint))}</td><td class="num">${val(x.testImages)}</td>` +
        ["precision", "recall", "f1", "map50", "map5095"].map(k => `<td class="num">${typeof x[k] === "number" ? x[k].toFixed(3) : "—"}</td>`).join("") + "</tr>"; }).join("");
    const missing = main.filter(m => typeof m.metrics?.precision !== "number");
    if (missing.length) $("perf-warn").innerHTML = `<p class="banner error">No evaluation values have been entered for ${missing.map(m => esc(m.code)).join(", ")}. Add them to the "metrics" block in models.json from your test-set evaluation.</p>`;
    $("perf-note").textContent = "Values are decimals (0 to 1) as reported by the evaluator on the held-out test split. " + main.map(m => m.metrics?.note).filter(n => n && !n.startsWith("TODO")).join(" ");
    $("eval").innerHTML = main.map(m => { const x = m.metrics || {}, pic = typeof x.confusionMatrix === "string" && x.confusionMatrix.startsWith("/") ? x.confusionMatrix : "";
      return `<article class="mcard"><h3><span class="code">${esc(m.code)}</span>${esc(m.title)}</h3>
        <p>Test split: ${esc(val(x.split))} · Confidence: ${esc(val(x.conf))} · IoU: ${esc(val(x.iou))}</p><p>Averaging: ${esc(val(x.averaging))}</p><p>Command: ${esc(val(x.evalCommand))}</p>
        ${pic ? `<img src="${esc(pic)}" alt="Confusion matrix for ${esc(m.title)}" style="width:100%;border-radius:6px">` : '<p class="note todo">No confusion matrix yet. Save the image in public/evaluation/ and set "confusionMatrix" in models.json.</p>'}</article>`; }).join("");
    const byId = Object.fromEntries(records.map(r => [r.id, r.model_id]));
    $("fbm").innerHTML = [...main.map(m => [m.code + " " + m.title, m.id]), ["All three together", "all"]].map(([name, id]) => {
      const f = feedback.filter(x => byId[x.detection_id] === id); const n = t => f.filter(x => x.type === t).length;
      return `<tr><td>${esc(name)}</td><td class="num">${n("wrong_label")}</td><td class="num">${n("false_detection")}</td><td class="num">${n("missed_object")}</td></tr>`; }).join("");
    const rows = [...main.map(m => [m.code + " " + m.title, records.filter(r => r.model_id === m.id)]), ["All three together", records.filter(r => r.model_id === "all")]];
    $("ms").innerHTML = rows.map(([name, rs]) => { const t = rs.map(r => r.inference_ms);
      return `<tr><td>${esc(name)}</td><td class="num">${rs.length}</td>` + (rs.length ? [avg(t), Math.min(...t), Math.max(...t)].map(v => `<td class="num">${v.toFixed(1)}</td>`).join("") : "<td>—</td><td>—</td><td>—</td>") + "</tr>"; }).join("");
  } catch (e) { $("perf-warn").innerHTML = `<p class="banner error">${esc(e.message)}</p>`; }
})();
