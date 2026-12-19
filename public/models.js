"use strict";
(async () => {
  const me = await boot("models"); if (!me) return;
  const field = (label, text) => `<p><strong>${label}.</strong> ${/TODO/.test(text || "") ? `<span class="todo">${esc(text)}</span>` : esc(text || "—")}</p>`;
  try {
    const models = await api("models");
    $("info").innerHTML = models.map(m => `<article class="mcard" id="${esc(m.id)}"><h3><span class="code">${esc(m.code)}</span>${esc(m.title)}</h3>
      ${field("Purpose", m.info?.purpose)}${field("Detector", m.info?.detector)}${field("Dataset", m.info?.dataset)}
      <p><strong>Classes.</strong> ${m.labels.map((l, i) => `ID ${i}: ${esc(l)}`).join("; ")}</p>
      <p><strong>Input size.</strong> ${m.size} × ${m.size}</p>${field("Limitations", m.info?.limitations)}
      <p><a href="/detect.html?model=${encodeURIComponent(m.id)}">Open in detector</a></p></article>`).join("");
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  } catch (e) { $("info").innerHTML = `<p class="banner error">${esc(e.message)}</p>`; }
})();
