"use strict";
(async () => {
  const me = await boot("analytics"); if (!me) return;
  let records = [];
  const bars = (rows, unit = "") => {
    const max = Math.max(1, ...rows.map(r => r[1]));
    return rows.length ? `<div class="bars">` + rows.map(([l, v]) => `<div class="bar"><span>${esc(l)}</span><span class="bt"><i style="width:${(v / max * 100).toFixed(1)}%"></i></span><b>${v}${unit}</b></div>`).join("") + `</div>` : '<p class="note">No data for this selection.</p>';
  };
  function render() {
    const m = $("a-model").value, cls = $("a-class").value, from = $("a-from").value, to = $("a-to").value;
    const rows = records.filter(r => (!m || r.model_id === m) && (!from || localDay(r.created_at) >= from) && (!to || localDay(r.created_at) <= to));
    const objs = r => cls ? (r.counts?.[cls] || 0) : r.total;
    $("a-stats").innerHTML = [[rows.length, "Runs in selection"], [sum(rows.map(objs)), cls ? `${cls} objects` : "Objects detected"], [rows.length ? avg(rows.map(r => r.inference_ms)).toFixed(0) + " ms" : "—", "Average inference time"]]
      .map(([n, l]) => `<div class="stat"><b>${n}</b><span>${esc(l)}</span></div>`).join("");
    const perClass = {}; rows.forEach(r => Object.entries(r.counts || {}).forEach(([k, v]) => { perClass[k] = (perClass[k] || 0) + v; }));
    $("c-class").innerHTML = bars(Object.entries(perClass).sort((a, b) => b[1] - a[1]));
    const days = {}; rows.forEach(r => { const d = localDay(r.created_at); (days[d] ||= { runs: 0, objects: 0, ids: [] }); days[d].runs++; days[d].objects += objs(r); days[d].ids.push(shortId(r.id)); });
    const keys = Object.keys(days).sort();
    $("t-day").textContent = cls ? `${cls} objects per day` : "Objects per day";
    $("c-day").innerHTML = bars(keys.map(k => [k, days[k].objects]));
    $("r-day").innerHTML = keys.map(k => `<tr><td>${k}</td><td class="num">${days[k].runs}</td><td class="num">${days[k].objects}</td><td>${days[k].ids.map(i => `<a href="/history.html?open=${rows.find(r => shortId(r.id) === i).id}">${i}</a>`).join(", ")}</td></tr>`).join("") || '<tr><td colspan="4">No data for this selection.</td></tr>';
    const byModel = {}; rows.forEach(r => (byModel[r.model_title] ||= []).push(r.inference_ms));
    $("c-ms").innerHTML = bars(Object.entries(byModel).map(([k, v]) => [k, +avg(v).toFixed(0)]), " ms");
  }
  try {
    const [models, data] = await Promise.all([api("models"), api("detections")]); records = data.records;
    for (const x of models) $("a-model").add(new Option(`${x.code}: ${x.title}`, x.id));
    $("a-model").add(new Option("All three models together", "all"));
    for (const l of [...new Set(models.flatMap(x => x.labels))]) $("a-class").add(new Option(l, l));
    for (const id of ["a-model", "a-class", "a-from", "a-to"]) $(id).addEventListener("input", render);
    render();
  } catch (e) { $("a-stats").innerHTML = `<p class="banner error">${esc(e.message)}</p>`; }
})();
