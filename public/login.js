"use strict";
(async () => {
  const next = () => { const n = new URLSearchParams(location.search).get("next"); return n && n.startsWith("/") && !n.startsWith("//") ? n : "/index.html"; };
  try { await api("auth/me"); location.replace(next()); return; } catch {}
  let mode = "login";
  const set = m => {
    mode = m;
    $("tab-login").classList.toggle("on", m === "login"); $("tab-register").classList.toggle("on", m === "register");
    $("name-row").hidden = m !== "register"; $("submit").textContent = m === "login" ? "Log in" : "Create account";
    $("password").autocomplete = m === "login" ? "current-password" : "new-password";
    $("pw-hint").textContent = m === "register" ? "(at least 8 characters)" : ""; $("msg").textContent = "";
  };
  $("tab-login").onclick = () => set("login"); $("tab-register").onclick = () => set("register");
  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("msg"); msg.classList.remove("bad"); msg.textContent = "Please wait…"; $("submit").disabled = true;
    try {
      const body = { email: $("email").value, password: $("password").value };
      if (mode === "register") body.name = $("name").value;
      await api("auth/" + mode, { method: "POST", body });
      location.replace(next());
    } catch (err) { msg.textContent = err.message; msg.classList.add("bad"); $("submit").disabled = false; }
  });
})();
