"use strict";
(async () => {
  const me = await boot("detect"); if (!me) return;
  const controls = $("detector"), picker = $("photo"), video = $("cam-video");
  const MAX_FILES = 12, MAX_BYTES = 10 * 1024 * 1024, TYPES = ["image/jpeg", "image/png", "image/webp"], LOW = 0.05;
  let models = [], items = [], busy = false, ticket = 0;
  const cam = { on: false, stream: null, last: null };

  const thr = () => Number($("confidence").value) / 100;
  const say = (text, bad) => { $("status").textContent = text; $("status").classList.toggle("bad", !!bad); };
  const main = () => models.filter(m => !m.fallback);
  const selection = () => controls.value === "*" ? main() : models.filter(m => m.id === controls.value);
  const modelKey = () => controls.value === "*" ? "all" : controls.value;
  const lock = () => {
    controls.disabled = busy || !models.length; picker.disabled = busy;
    $("detect").disabled = busy || !items.length || !models.length;
    $("samples").querySelectorAll("button").forEach(b => { b.disabled = busy; });
  };
  const showClasses = () => {
    $("model-classes").textContent = "Classes: " + selection().map(m => m.labels.map((l, i) => `${i} ${l}`).join(", ")).join(" | ");
  };

  // ---------- result cards
  const makeItem = (name, img, w, h) => ({ name, img, w, h, raw: null, ms: 0, status: "ready", savedId: null, savedThr: null, modelId: null, batch: null, thumb: null });

  function buildCard(item) {
    const el = document.createElement("article"); el.className = "card";
    el.innerHTML = `<div class="card-head"><strong></strong><span class="pill"></span></div><div class="preview"><canvas></canvas></div>
      <p class="summary"></p><ul class="list"></ul><p class="small meta"></p>
      <div class="row"><button type="button" class="dl">Download annotated image</button><button type="button" class="save"></button><button type="button" class="fb">Report incorrect detection</button></div>`;
    el.querySelector("strong").textContent = item.name;
    const q = s => el.querySelector(s);
    item.ui = { root: el, pill: q(".pill"), canvas: q("canvas"), summary: q(".summary"), list: q(".list"), meta: q(".meta"), dl: q(".dl"), save: q(".save"), fb: q(".fb") };
    item.ui.dl.onclick = () => download(item);
    item.ui.save.onclick = () => saveItem(item);
    item.ui.fb.onclick = () => openFeedback(item.savedId, () => { item.ui.fb.textContent = "Feedback sent ✓"; });
    return el;
  }

  function renderCard(item) {
    const u = item.ui, t = thr();
    const boxes = item.raw ? item.raw.filter(b => b.score >= t) : [];
    drawBoxes(u.canvas, item.img, boxes, item.w, item.h);
    u.pill.textContent = { ready: "Ready", running: "Running…", done: "Done", error: "Failed" }[item.status];
    u.list.replaceChildren(...boxes.map(b => listItem(b, modelKey() === "all" || item.modelId === "all")));
    u.summary.classList.toggle("warn", item.status === "done" && !boxes.length);
    if (item.status === "error") u.summary.textContent = item.error;
    else if (!item.raw) u.summary.textContent = "Not processed yet.";
    else if (!boxes.length) u.summary.textContent = `No object detected above ${Math.round(t * 100)}% confidence. Objects displayed: 0. Lower the threshold or try a clearer photo.`;
    else u.summary.textContent = `${boxes.length} ${boxes.length === 1 ? "object" : "objects"}: ${countsText(countBy(boxes))}`;
    let meta = item.raw ? `Inference time: ${item.ms.toFixed(0)} ms. ` : "";
    if (item.savedId) meta += `Saved as record ${shortId(item.savedId)} at ${Math.round(item.savedThr * 100)}%.`;
    else if (item.saveError) meta += "Not saved: " + item.saveError;
    u.meta.textContent = meta; u.meta.classList.toggle("bad", !!item.saveError && !item.savedId);
    const changed = item.savedId && Math.abs(item.savedThr - t) > 1e-9;
    u.save.hidden = !item.raw;
    u.save.disabled = !!item.savedId && !changed;
    u.save.textContent = !item.savedId ? "Save result" : changed ? `Save again at ${Math.round(t * 100)}%` : "Saved ✓";
    u.dl.disabled = !item.raw; u.fb.disabled = !item.savedId;
  }

  function renderAll() {
    const box = $("results");
    if (!items.length) { box.innerHTML = '<p class="empty">Add photos to begin.</p>'; return; }
    box.replaceChildren(...items.map(i => i.ui ? i.ui.root : buildCard(i)));
    items.forEach(renderCard);
  }

  function download(item) {
    item.ui.canvas.toBlob(blob => {
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = item.name.replace(/\.[^.]+$/, "") + "-annotated.png";
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }, "image/png");
  }

  function makeThumb(img, w, h) {
    const r = Math.min(1, 480 / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * r)); c.height = Math.max(1, Math.round(h * r));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let out = c.toDataURL("image/jpeg", 0.6);
    if (out.length > 190000) out = c.toDataURL("image/jpeg", 0.35);
    return out;
  }

  async function saveItem(item) {
    const t = thr(), boxes = item.raw.filter(b => b.score >= t);
    item.thumb ||= makeThumb(item.img, item.w, item.h);
    try {
      const { record } = await api("detections", { method: "POST", body: {
        model_id: item.modelId, source_name: item.name, threshold: t, inference_ms: item.ms, width: item.w, height: item.h,
        detections: boxes.map(b => ({ label: b.label, score: +b.score.toFixed(4), left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom), model: b.model })),
        thumb: item.thumb, batch_id: item.batch } });
      item.savedId = record.id; item.savedThr = t; item.saveError = null; item.ui.fb.textContent = "Report incorrect detection";
    } catch (e) {
      item.saveError = e.message;
      if (e.status === 401) { say("Your session expired. Log in again.", true); setTimeout(() => location.reload(), 1200); }
    }
    renderCard(item);
  }

  // ---------- photos
  async function addFiles(files) {
    const notes = [], list = [...files], mine = ++ticket, next = [];
    if (list.length > MAX_FILES) { notes.push(`Only the first ${MAX_FILES} photos were kept.`); list.length = MAX_FILES; }
    for (const f of list) {
      if (!TYPES.includes(f.type)) { notes.push(`${f.name}: unsupported file type. Use JPG, PNG or WebP.`); continue; }
      if (!f.size) { notes.push(`${f.name}: the file is empty.`); continue; }
      if (f.size > MAX_BYTES) { notes.push(`${f.name}: larger than 10 MB.`); continue; }
      const url = URL.createObjectURL(f);
      try { const img = new Image(); img.src = url; await img.decode(); next.push(makeItem(f.name, img, img.naturalWidth, img.naturalHeight)); }
      catch { notes.push(`${f.name}: the image could not be opened (it may be damaged).`); }
      finally { URL.revokeObjectURL(url); }
    }
    if (mine !== ticket) return;
    items = next; renderAll(); lock();
    $("file-name").textContent = next.length ? next.map(i => i.name).join(", ") : "JPG, PNG or WebP, up to 10 MB each.";
    if (notes.length) say(next.length ? `${next.length} photo${next.length > 1 ? "s" : ""} ready. Skipped: ${notes.join(" ")}` : "No usable photo. " + notes.join(" ") + " Choose a different file to continue.", true);
    else say(next.length ? `${next.length} photo${next.length > 1 ? "s" : ""} ready. Select Detect objects.` : "Choose a photo or try a sample.");
  }
  picker.addEventListener("change", () => { if (picker.files.length) addFiles(picker.files); });

  async function loadSample(sample) {
    const mine = ++ticket;
    try {
      const img = new Image(); img.src = sample.file; await img.decode();
      if (mine !== ticket) return;
      picker.value = ""; items = [makeItem(sample.title, img, img.naturalWidth, img.naturalHeight)]; renderAll(); lock();
      $("file-name").textContent = sample.description; say("Sample ready. Select Detect objects.");
    } catch { say("The sample image could not be loaded.", true); }
  }

  $("detect").addEventListener("click", async () => {
    if (busy || !items.length) return;
    busy = true; lock();
    const sel = selection(), batch = rid(); let objects = 0, failed = 0, empty = 0;
    for (const [n, item] of items.entries()) {
      item.status = "running"; item.raw = null; item.savedId = null; item.error = null; renderCard(item);
      try {
        const boxes = []; let ms = 0;
        for (const m of sel) {
          say(`Image ${n + 1} of ${items.length}: running ${m.title}…`);
          const r = await Detector.run(item.img, m, LOW); boxes.push(...r.boxes); ms += r.ms;
        }
        boxes.sort((a, b) => b.score - a.score);
        Object.assign(item, { raw: boxes, ms, modelId: modelKey(), batch, status: "done" });
        const kept = boxes.filter(b => b.score >= thr()).length; objects += kept; if (!kept) empty++;
        renderCard(item); await saveItem(item);
      } catch (e) {
        failed++; item.status = "error";
        item.error = `Detection failed for ${item.name}: ${e.message} Try again, or choose another model or photo.`;
      }
      renderCard(item);
    }
    busy = false; lock();
    say(failed ? `${failed} of ${items.length} images failed. See the messages on each result.` :
      `Finished ${items.length} image${items.length > 1 ? "s" : ""}: ${objects} object${objects === 1 ? "" : "s"} found${empty ? `, ${empty} with no detections` : ""}.`, !!failed);
  });

  // ---------- camera
  function camCleanup() {
    cam.on = false; cam.stream?.getTracks().forEach(t => t.stop()); cam.stream = null; video.srcObject = null;
    $("cam-start").disabled = false; $("cam-stop").disabled = true; $("cam-snap").disabled = true;
  }
  async function camStart() {
    if (!navigator.mediaDevices?.getUserMedia) return say("This browser cannot open a camera here. Camera access needs HTTPS (or localhost). Use the Photos tab instead.", true);
    $("cam-start").disabled = true;
    try { cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 640 } }, audio: false }); }
    catch (e) {
      $("cam-start").disabled = false;
      return say({ NotAllowedError: "Camera access was denied. Allow the camera for this site in your browser settings, then select Start camera again, or use the Photos tab.",
        NotFoundError: "No camera was found on this device. Connect one, or use the Photos tab.",
        NotReadableError: "The camera is being used by another app. Close that app and select Start camera again." }[e.name] || `The camera could not be started (${e.message}).`, true);
    }
    video.srcObject = cam.stream;
    try { await video.play(); } catch { camCleanup(); return say("The camera stream could not be played. Try again.", true); }
    cam.on = true; cam.last = null; $("live").hidden = false; $("cam-stop").disabled = false; say("Camera on. Loading the model…");
    liveLoop();
  }
  async function liveLoop() {
    while (cam.on) {
      if (video.readyState >= 2 && video.videoWidth) {
        const frame = document.createElement("canvas"), r = Math.min(1, 640 / video.videoWidth);
        frame.width = Math.round(video.videoWidth * r); frame.height = Math.round(video.videoHeight * r);
        frame.getContext("2d").drawImage(video, 0, 0, frame.width, frame.height);
        try {
          const boxes = []; let ms = 0;
          for (const m of selection()) { const res = await Detector.run(frame, m, LOW); boxes.push(...res.boxes); ms += res.ms; }
          if (!cam.on) break;
          cam.last = { frame, boxes, ms, modelId: modelKey() }; paintLive(); $("cam-snap").disabled = false;
          if ($("status").textContent.startsWith("Camera on")) say("Live detection running.");
        } catch (e) { camCleanup(); $("live").hidden = true; return say("Live detection stopped: " + e.message, true); }
      }
      await new Promise(r => requestAnimationFrame(r));
    }
  }
  function paintLive() {
    if (!cam.last) return;
    const boxes = cam.last.boxes.filter(b => b.score >= thr()), f = cam.last.frame;
    drawBoxes($("live-canvas"), f, boxes, f.width, f.height, 640);
    $("live-info").textContent = (boxes.length ? `${boxes.length} object${boxes.length > 1 ? "s" : ""}: ${countsText(countBy(boxes))}` : "No object in view") + ` · ${cam.last.ms.toFixed(0)} ms per frame`;
  }
  $("cam-start").onclick = camStart;
  $("cam-stop").onclick = () => { camCleanup(); say("Camera stopped."); };
  $("cam-snap").onclick = async () => {
    if (!cam.last) return;
    const { frame, boxes, ms, modelId } = cam.last;
    const copy = document.createElement("canvas"); copy.width = frame.width; copy.height = frame.height; copy.getContext("2d").drawImage(frame, 0, 0);
    const item = makeItem("camera-" + new Date().toTimeString().slice(0, 8).replace(/:/g, ""), copy, copy.width, copy.height);
    Object.assign(item, { raw: boxes, ms, modelId, batch: rid(), status: "done" });
    items.unshift(item); renderAll(); await saveItem(item); say("Snapshot saved to your history.");
  };

  function setTab(name) {
    const photos = name === "photos";
    $("tab-photos").classList.toggle("on", photos); $("tab-camera").classList.toggle("on", !photos);
    $("pane-photos").hidden = !photos; $("pane-camera").hidden = photos;
    if (photos) { camCleanup(); $("live").hidden = true; }
  }
  $("tab-photos").onclick = () => setTab("photos"); $("tab-camera").onclick = () => setTab("camera");
  window.addEventListener("pagehide", camCleanup);

  controls.addEventListener("change", () => { showClasses(); if (items.some(i => i.raw)) say("Select Detect objects to run the newly chosen model."); });
  $("confidence").addEventListener("input", () => {
    $("threshold").textContent = $("confidence").value + "%"; items.forEach(renderCard); paintLive();
  });

  // ---------- start
  try {
    if (!globalThis.ort) throw new Error("Browser runtime missing from /vendor/.");
    ort.env.wasm.wasmPaths = "/vendor/"; ort.env.wasm.numThreads = 1;
    models = await api("models");
    if (!main().length) throw new Error("The model list is empty.");
    controls.add(new Option("All three models (M1 + M2 + M3)", "*"));
    for (const m of models) controls.add(new Option(`${m.code}: ${m.title}`, m.id));
    const want = new URLSearchParams(location.search).get("model");
    if (want && [...controls.options].some(o => o.value === want)) controls.value = want; else controls.value = main()[0].id;
    showClasses(); say("Choose a photo or try a sample.");
    const res = await fetch("/samples.json");
    if (res.ok) for (const s of await res.json()) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = s.title; b.onclick = () => loadSample(s); $("samples").append(b);
    }
  } catch (e) { say(e.message, true); }
  lock();
})();
