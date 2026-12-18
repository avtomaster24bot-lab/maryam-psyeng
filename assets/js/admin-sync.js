/* Синхронизация ключей админки с воркером бота (вкладка «📝 Посты»).
   При смене мастер-ключа или резервных кодов админка сразу сообщает воркеру новый ключ,
   подтверждая запрос текущим ключом (или резервным кодом, если вход был по нему).
   Воркер хранит только солёные хеши. Если связи нет — изменение не теряется: запрос
   сохраняется в браузере и его можно повторить кнопкой «Повторить синхронизацию». */
(function () {
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const PEND = "mm_sync_pending";
  const load = () => { try { return JSON.parse(localStorage.getItem(PEND) || "[]"); } catch { return []; } };
  const save = (q) => { try { if (q.length) localStorage.setItem(PEND, JSON.stringify(q)); else localStorage.removeItem(PEND); } catch {} };

  function banner() {
    let b = document.getElementById("syncBanner");
    if (!b) {
      b = document.createElement("div");
      b.id = "syncBanner";
      b.className = "note";
      b.style.cssText = "display:none;margin:14px 0 0";
      const adm = document.getElementById("adm");
      const tabs = document.getElementById("tabs");
      if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(b, tabs); else if (adm) adm.prepend(b);
    }
    return b;
  }
  function show(html, bad) {
    const b = banner();
    b.style.display = html ? "" : "none";
    b.style.background = bad ? "#fde9c9" : "#d9f2e3";
    b.innerHTML = html || "";
    const r = document.getElementById("syncRetry");
    if (r) r.onclick = () => flush(true);
  }

  async function send(item) {
    const r = await fetch(API + "/admin/sync", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + item.auth },
      body: JSON.stringify(item.body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) { const e = new Error(j.error || ("Ошибка " + r.status)); e.status = r.status; throw e; }
    return j;
  }

  let busy = false;
  async function flush(manual) {
    if (busy) return;
    busy = true;
    try {
      let q = load();
      while (q.length) {
        const item = q[0];
        try {
          await send(item);
        } catch (e) {
          // ключ подтверждения мог устареть — пробуем текущий ключ сессии
          const cur = sessionStorage.getItem("mm_m") || "";
          if (e.status === 401 && cur && cur !== item.auth) {
            try { await send({ ...item, auth: cur }); item = null; } catch (e2) { e = e2; }
          }
          if (item !== null) {
            show("⚠️ <b>Ключ изменён в админке, но не удалось сообщить об этом боту</b> (вкладка «📝 Посты» может не пускать с новым ключом). Изменение сохранено в этом браузере. Причина: " +
              String(e.message || e).replace(/[<>]/g, "") + ' <button type="button" class="btn btn-sm" id="syncRetry" style="margin-left:8px">Повторить синхронизацию</button>', true);
            return;
          }
        }
        q = load(); q.shift(); save(q);
      }
      if (manual || banner().dataset.ok) { banner().dataset.ok = ""; }
      if (manual) { show("✅ Синхронизация с ботом выполнена. Вкладка «📝 Посты» принимает новый ключ.", false); setTimeout(() => show(""), 8000); }
      else show("");
    } finally { busy = false; }
  }

  function enqueue(auth, body) {
    const q = load();
    q.push({ auth: auth || sessionStorage.getItem("mm_m") || "", body, at: new Date().toISOString() });
    save(q);
    return flush(false);
  }

  window.MMAdminSync = {
    // auth — ключ, которым подтверждается изменение (прежний мастер-ключ или резервный код)
    masterChanged(newKey, auth) { return enqueue(auth, { new_master: newKey }); },
    recoveryCodes(codes, auth) { return enqueue(auth, { recovery_codes: codes }); },
    recoveryKeep(kids, auth) { return enqueue(auth, { recovery_keep: kids }); },
    flush,
  };

  document.addEventListener("DOMContentLoaded", () => { if (load().length && sessionStorage.getItem("mm_m")) flush(false); });
  window.addEventListener("online", () => { if (load().length) flush(false); });
})();
