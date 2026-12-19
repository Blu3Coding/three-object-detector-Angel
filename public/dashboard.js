"use strict";
(async () => {
  const me = await boot("dashboard"); if (!me) return;
  try {
    const [models, { records }, { feedback }] = await Promise.all([api("models"), api("detections"), api("feedback")]);
    $("hello").textContent = `Welcome, ${me.name}. Three detectors run in your browser; every run is saved to your account.`;
    const main = models.filter(m => !m.fallback);
    $("stats").innerHTML = [
      [records.length, "Saved runs"], [sum(records.map(r => r.total)), "Objects detected"],
      [records.length ? avg(records.map(r => r.inference_ms)).toFixed(0) + " ms" : "—", "Average inference time"],
      [feedback.filter(f => f.user_id === me.id).length, "Feedback reports sent"]
    ].map(([n, l]) => `<div class="stat"><b>${esc(n)}</b><span>${l}</span></div>`).join("");
    $("model-cards").innerHTML = main.map(m => {
      const runs = records.filter(r => r.model_id === m.id);
      return `<article class="mcard"><h3><span class="code">${esc(m.code)}</span>${esc(m.title)}</h3>
        <p>Detects: ${esc(m.labels.join(", "))}</p><p>${runs.length} saved run${runs.length === 1 ? "" : "s"} · ${sum(runs.map(r => r.total))} objects</p>
        <p><a href="/detect.html?model=${encodeURIComponent(m.id)}">Open in detector</a> · <a href="/models.html#${encodeURIComponent(m.id)}">Details</a></p></article>`;
    }).join("") + `<article class="mcard"><h3>All three together</h3><p>Runs M1, M2 and M3 on the same photo.</p><p>${records.filter(r => r.model_id === "all").length} saved runs</p><p><a href="/detect.html?model=*">Open in detector</a></p></article>`;
    const recent = records.slice(0, 5);
    $("recent").innerHTML = recent.length
      ? `<div class="scroll"><table class="grid"><thead><tr><th>When</th><th>Model</th><th>Source</th><th>Objects</th></tr></thead><tbody>` +
        recent.map(r => `<tr><td>${fmtDate(r.created_at)} ${fmtTime(r.created_at)}</td><td>${esc(r.model_title)}</td><td>${esc(r.source_name)}</td><td><a href="/history.html?open=${r.id}">${r.total} (${esc(countsText(r.counts))})</a></td></tr>`).join("") + `</tbody></table></div>`
      : '<p class="note">No saved runs yet. <a href="/detect.html">Run your first detection</a>.</p>';
  } catch (e) { $("hello").textContent = ""; $("stats").innerHTML = `<p class="banner error">${esc(e.message)}</p>`; }
})();
