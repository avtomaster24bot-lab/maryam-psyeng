/* Вкладка «✨ План цитат»: план цитат на 30 дней для канала @Maryam_PsyEng.
   Хранится в KV воркера бота (ключ quotes_plan). Ежедневный пост в 06:00 МСК берёт цитату на сегодня.
   Доступ — мастер-ключ админки; в коде сайта секретов нет. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
  const STATUS = { planned: ["⏳ Запланирована", "#fff3cd", "#7a5b00"], used: ["✅ Использована", "#d9f2e3", "#1f6b3d"], skipped: ["⏭ Пропущена", "#ece7f0", "#5b4a6b"] };
  const FALLBACK = [
    { theme: "спокойствие", quote: "Спокойствие начинается там, где вы перестаёте спорить с тем, что уже случилось." },
    { theme: "внутренние границы", quote: "Граница — это не стена. Это спокойное «да» себе, сказанное вслух." },
    { theme: "самоценность", quote: "Ваша ценность не уменьшается от того, что кто-то не сумел её разглядеть." },
  ];
  let items = [], updatedAt = null, filter = "all", loaded = false, defaults = null, saveTimer = null, busy = false;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const key = () => sessionStorage.getItem("mm_m") || "";
  const uid = () => "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const msg = (t, bad) => { const m = $("#qtMsg"); if (m) { m.textContent = t || ""; m.style.color = bad ? "#a33" : "#2a7a4b"; } };

  function todayAlmaty() { return new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10); }
  function addDays(iso, n) { return new Date(new Date(iso + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10); }
  function fmtDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "без даты";
    const d = new Date(iso + "T00:00:00Z");
    return iso.slice(8, 10) + "." + iso.slice(5, 7) + ", " + WD[d.getUTCDay()];
  }
  function lastDate() { const ds = items.map((x) => x.date).filter(Boolean).sort(); return ds.length ? ds[ds.length - 1] : ""; }
  function sortItems() { items.sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999"))); }

  async function api(path, body) {
    const opt = { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + key() } };
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    const r = await fetch(API + path, opt);
    if (r.status === 401) throw new Error("Мастер-ключ не подошёл. Войдите заново.");
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw new Error(j.error || ("Ошибка " + r.status));
    return j;
  }

  async function loadDefaults() {
    if (defaults) return defaults;
    try { const r = await fetch("content/quotes_default.json?v=20261219b"); defaults = await r.json(); } catch { defaults = FALLBACK; }
    if (!Array.isArray(defaults) || !defaults.length) defaults = FALLBACK;
    return defaults;
  }

  function seedFromDefaults(start) {
    return defaults.map((d, i) => ({ id: uid(), date: addDays(start, i), theme: d.theme || "", quote: d.quote, status: "planned" }));
  }

  async function load() {
    msg("Загружаю план…");
    await loadDefaults();
    try {
      const j = await api("/admin/quotes");
      items = (j.items || []).map((x) => ({ ...x, status: STATUS[x.status] ? x.status : "planned" }));
      updatedAt = j.updatedAt;
      if (!items.length) {
        items = seedFromDefaults(addDays(todayAlmaty(), 1));
        msg("Показан готовый план на 30 дней. Нажмите «💾 Сохранить план», чтобы бот брал цитаты из него.");
        $("#qtSaveState").textContent = "Ещё не сохранён";
      } else {
        msg("");
        $("#qtSaveState").textContent = updatedAt ? "Сохранён " + new Date(updatedAt).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      }
      sortItems(); loaded = true; render();
    } catch (e) {
      if (!items.length) { items = seedFromDefaults(addDays(todayAlmaty(), 1)); sortItems(); render(); }
      msg("Не удалось загрузить план: " + e.message + ". Показан встроенный план — сохраните его позже.", true);
    }
  }

  async function save(note) {
    clearTimeout(saveTimer);
    try {
      const j = await api("/admin/quotes", { items });
      updatedAt = j.updatedAt;
      $("#qtSaveState").textContent = "Сохранён " + new Date(updatedAt).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      msg(note || "План сохранён.");
      return true;
    } catch (e) { msg("Не удалось сохранить: " + e.message, true); return false; }
  }
  function autosave() { clearTimeout(saveTimer); $("#qtSaveState").textContent = "Сохраняю…"; saveTimer = setTimeout(() => save("Изменения сохранены автоматически."), 600); }

  function render() {
    const c = { all: items.length, planned: 0, used: 0, skipped: 0 };
    items.forEach((x) => { c[x.status] = (c[x.status] || 0) + 1; });
    $("#qtCounts").innerHTML = "Всего: <b>" + c.all + "</b> · Запланировано: <b>" + c.planned + "</b> · Использовано: <b>" + c.used + "</b> · Пропущено: <b>" + c.skipped + "</b>";
    document.querySelectorAll("#qtFilters button").forEach((b) => b.classList.toggle("on", b.dataset.f === filter));
    const list = items.filter((x) => filter === "all" || x.status === filter);
    $("#qtList").innerHTML = list.length ? list.map(row).join("") : '<p style="color:var(--muted)">Здесь пока пусто.</p>';
  }

  function row(x) {
    const [lab, bg, col] = STATUS[x.status] || STATUS.planned;
    const past = x.date && x.date < todayAlmaty();
    const dim = x.status === "skipped" ? "opacity:.65;" : "";
    return '<div class="card qt-item" data-id="' + esc(x.id) + '" style="margin-bottom:12px;padding:14px 16px;' + dim + '">' +
      '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">' +
      '<div style="min-width:86px"><div style="font-weight:700;font-size:17px' + (past ? ";color:var(--muted)" : "") + '">' + esc(fmtDate(x.date)) + '</div>' +
      '<div style="font-size:12px;color:var(--muted)">' + esc((x.date || "").slice(0, 4)) + '</div></div>' +
      '<div style="flex:1;min-width:220px">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
      (x.theme ? '<span style="font-size:12px;padding:2px 9px;border-radius:999px;background:#f0e6f2;color:#6a3f73">' + esc(x.theme) + '</span>' : "") +
      '<span style="font-size:12px;padding:2px 9px;border-radius:999px;background:' + bg + ";color:" + col + '">' + lab + '</span></div>' +
      '<div style="font-family:\'Cormorant Garamond\',serif;font-size:21px;line-height:1.3">' + esc(x.quote) + '</div></div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">' +
      '<button class="btn btn-ghost btn-sm" data-a="card">👁 Карточка</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="edit">✏️ Править</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="regen">🔄 Новая цитата</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="draft">📨 В черновик</button>' +
      (x.status === "skipped" ? '<button class="btn btn-ghost btn-sm" data-a="restore" title="Вернуть в план">↩️ Вернуть</button>'
        : '<button class="btn btn-ghost btn-sm" data-a="skip" title="Пропустить">⏭ Пропустить</button>') +
      '<button class="btn btn-ghost btn-sm" data-a="del" title="Удалить">🗑 Удалить</button></div></div>';
  }

  /* ---------- модальное окно ---------- */
  function modal(html) {
    let m = $("#qtModal");
    if (!m) {
      m = document.createElement("div"); m.id = "qtModal";
      m.style.cssText = "position:fixed;inset:0;background:rgba(30,15,35,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto";
      m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) closeModal(); });
      document.body.appendChild(m);
    }
    m.innerHTML = '<div class="card" style="max-width:860px;width:100%;max-height:94vh;overflow:auto;position:relative">' +
      '<button class="btn btn-ghost btn-sm" data-close style="position:absolute;right:10px;top:10px">✕</button>' + html + "</div>";
    m.style.display = "flex";
    return m;
  }
  function closeModal() { const m = $("#qtModal"); if (m) m.style.display = "none"; }

  async function drawPreview(canvas, x) {
    canvas.width = 1080; canvas.height = 1350;
    if (!window.MMCard) { msg("Модуль карточек не загрузился", true); return; }
    await MMCard.drawCard(canvas, x.quote, (x.date || "") + x.id, x.quote);
  }

  async function showCard(x) {
    const m = modal('<h3 style="margin:0 0 10px">👁 Карточка · ' + esc(fmtDate(x.date)) + '</h3>' +
      '<div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start"><canvas id="qtCanvas" style="width:100%;max-width:340px;aspect-ratio:4/5;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.15)"></canvas>' +
      '<div style="flex:1;min-width:220px"><p style="font-size:13px;color:var(--muted)">Так карточка 1080×1350 будет выглядеть в черновике: фирменный фон и подпись «Марьям Микаелян».</p>' +
      '<p style="font-family:\'Cormorant Garamond\',serif;font-size:22px">' + esc(x.quote) + '</p>' +
      '<button class="btn" id="qtPng">⬇️ Скачать PNG</button></div></div>');
    const cv = $("#qtCanvas", m);
    await drawPreview(cv, x);
    $("#qtPng", m).onclick = () => download(cv.toDataURL("image/png"), "maryam-quote-" + (x.date || "card") + ".png");
  }

  function download(href, name) { const a = document.createElement("a"); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }

  function editForm(x, isNew) {
    const st = x.status || "planned";
    const m = modal('<h3 style="margin:0 0 10px">' + (isNew ? "➕ Новая цитата" : "✏️ Править цитату") + '</h3>' +
      '<div style="display:flex;gap:18px;flex-wrap:wrap"><div style="flex:1;min-width:260px">' +
      '<div class="grid g2"><div><label>Дата</label><input type="date" id="qtEDate" value="' + esc(x.date || "") + '"></div>' +
      '<div><label>Статус</label><select id="qtEStatus">' + Object.keys(STATUS).map((k) => '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + STATUS[k][0] + "</option>").join("") + "</select></div></div>" +
      '<label>Тема</label><input id="qtETheme" maxlength="120" value="' + esc(x.theme || "") + '">' +
      '<label>Цитата</label><textarea id="qtEQuote" rows="4" maxlength="300">' + esc(x.quote || "") + '</textarea>' +
      '<div id="qtEWords" style="font-size:12px;color:var(--muted);margin:4px 0 10px"></div>' +
      '<button class="btn" id="qtESave">💾 Сохранить</button> <button class="btn btn-ghost" data-close>Отмена</button>' +
      '<div id="qtEErr" style="color:#a33;font-size:13px;margin-top:6px"></div></div>' +
      '<div><div style="font-size:13px;color:var(--muted);margin-bottom:6px">Предпросмотр карточки</div><canvas id="qtECanvas" style="width:260px;aspect-ratio:4/5;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.15)"></canvas></div></div>');
    const cv = $("#qtECanvas", m);
    let t = null;
    const upd = () => {
      const q = $("#qtEQuote", m).value.trim();
      const n = q ? q.split(/\s+/).length : 0;
      const bad = /(любимые мои|мои любимые|дорогие мои|мои дорогие|мои хорошие)/i.test(q);
      $("#qtEWords", m).textContent = "Слов: " + n + (n && (n < 8 || n > 22) ? " (лучше 8–22)" : "") + (bad ? " · такое обращение не используем" : "");
      clearTimeout(t); t = setTimeout(() => drawPreview(cv, { id: x.id, date: $("#qtEDate", m).value, quote: q || "…" }), 250);
    };
    $("#qtEQuote", m).addEventListener("input", upd); upd();
    $("#qtESave", m).onclick = () => {
      const q = $("#qtEQuote", m).value.replace(/\s+/g, " ").trim();
      if (q.length < 3) { $("#qtEErr", m).textContent = "Введите текст цитаты."; return; }
      x.date = $("#qtEDate", m).value || ""; x.theme = $("#qtETheme", m).value.trim(); x.quote = q; x.status = $("#qtEStatus", m).value;
      if (isNew) items.push(x);
      sortItems(); render(); closeModal(); autosave();
    };
  }

  async function regen(x, btn) {
    btn.disabled = true; const old = btn.textContent; btn.textContent = "⏳ Генерирую…";
    try {
      const j = await api("/admin/quotes/generate", { mode: "one", theme: x.theme, existingQuotes: items.map((i) => i.quote) });
      x.quote = j.quote; if (j.theme && !x.theme) x.theme = j.theme;
      if (x.status === "used") x.status = "planned";
      render(); autosave(); msg("Новая цитата на " + fmtDate(x.date) + " готова.");
    } catch (e) { msg("Не удалось сгенерировать: " + e.message, true); btn.disabled = false; btn.textContent = old; }
  }

  async function genMonth() {
    const planned = items.filter((x) => x.status === "planned").length;
    if (planned && !confirm("Заменить запланированные цитаты (" + planned + ") новым планом на 30 дней? Использованные и пропущенные останутся.")) return;
    const btn = $("#qtGenMonth"); btn.disabled = true; const old = btn.textContent; btn.textContent = "⏳ Gemini пишет 30 цитат…";
    try {
      const start = addDays(todayAlmaty(), 1);
      const keep = items.filter((x) => x.status !== "planned");
      const j = await api("/admin/quotes/generate", { mode: "month", startDate: start, existingQuotes: keep.map((i) => i.quote) });
      items = keep.concat((j.items || []).map((x) => ({ ...x, id: x.id || uid(), status: "planned" })));
      sortItems(); render(); await save("Новый план на 30 дней готов и сохранён (" + (j.items || []).length + " цитат).");
    } catch (e) { msg("Не удалось сгенерировать план: " + e.message, true); }
    btn.disabled = false; btn.textContent = old;
  }

  async function toDraft(x, btn) {
    if (!confirm("Отправить цитату на " + fmtDate(x.date) + " в черновик?\nБот напишет пост вокруг неё и пришлёт черновик с кнопками одобрения в @Maryam_PsyEng_Bot. В канал ничего не публикуется без одобрения.")) return;
    btn.disabled = true; const old = btn.textContent; btn.textContent = "⏳ Отправляю…";
    try {
      await api("/admin/quotes/to-draft", { quote: x.quote, theme: x.theme, date: x.date, id: x.id });
      msg("Черновик готовится (обычно 1–3 минуты) и придёт в @Maryam_PsyEng_Bot. Его также видно во вкладке «📝 Посты».");
    } catch (e) { msg("Не удалось отправить в черновик: " + e.message, true); }
    btn.disabled = false; btn.textContent = old;
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify({ updatedAt, items }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    download(url, "quotes.json");
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function init() {
    const pane = $("#p-quotes"); if (!pane) return;
    pane.innerHTML = '<div class="card"><div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">✨ План цитат на месяц</h3><span id="qtSaveState" style="font-size:13px;color:var(--muted)"></span></div>' +
      '<p style="color:var(--muted);font-size:14px;margin:6px 0 10px">Каждый день в 06:00 МСК бот берёт цитату на сегодня из этого плана, пишет вокруг неё пост и ставит её на карточку. Черновик приходит на одобрение — без одобрения в канал ничего не выходит. Если на день цитаты нет, бот готовит пост как обычно.</p>' +
      '<div id="qtCounts" style="font-size:15px;margin-bottom:8px"></div>' +
      '<div id="qtFilters" class="tabs" style="margin:6px 0 10px"><button data-f="all" class="on">Все</button><button data-f="planned">Запланированы</button><button data-f="used">Использованы</button><button data-f="skipped">Пропущены</button></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm" id="qtAdd">➕ Добавить цитату</button>' +
      '<button class="btn btn-sm" id="qtGenMonth">✨ Сгенерировать на месяц (30 дней)</button>' +
      '<button class="btn btn-sm" id="qtSave">💾 Сохранить план</button>' +
      '<button class="btn btn-ghost btn-sm" id="qtDownload">⬇️ Скачать quotes.json</button>' +
      '<button class="btn btn-ghost btn-sm" id="qtReload">↻ Обновить</button></div>' +
      '<div id="qtMsg" style="margin:10px 0 0;font-size:14px"></div></div>' +
      '<div id="qtList" style="margin-top:16px"></div>';

    $("#qtFilters").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; filter = b.dataset.f; render(); });
    $("#qtAdd").onclick = () => { const ld = lastDate(); editForm({ id: uid(), date: ld ? addDays(ld, 1) : addDays(todayAlmaty(), 1), theme: "", quote: "", status: "planned" }, true); };
    $("#qtGenMonth").onclick = genMonth;
    $("#qtSave").onclick = () => save();
    $("#qtDownload").onclick = downloadJson;
    $("#qtReload").onclick = load;
    $("#qtList").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-a]"); if (!b) return;
      const el = b.closest(".qt-item"); const x = items.find((i) => i.id === el.dataset.id); if (!x) return;
      const a = b.dataset.a;
      if (a === "card") showCard(x);
      else if (a === "edit") editForm(x, false);
      else if (a === "regen") regen(x, b);
      else if (a === "draft") toDraft(x, b);
      else if (a === "skip") { x.status = "skipped"; render(); autosave(); }
      else if (a === "restore") { x.status = "planned"; render(); autosave(); }
      else if (a === "del") { if (confirm("Удалить цитату на " + fmtDate(x.date) + "?")) { items = items.filter((i) => i !== x); render(); autosave(); } }
    });
    const tab = document.querySelector('button[data-p="quotes"]');
    if (tab) tab.addEventListener("click", () => { if (!loaded && key()) load(); });
    // если вкладку открыли и ключ появился позже
    const adm = $("#adm");
    if (adm) new MutationObserver(() => { if (!loaded && key() && adm.style.display !== "none" && pane.classList.contains("on")) load(); }).observe(adm, { attributes: true, attributeFilter: ["style"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
