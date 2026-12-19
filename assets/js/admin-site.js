/* Вкладка «⚙️ Сайт и темы»: темы на главной, разделы главной страницы,
   пауза ежедневных черновиков и реквизиты. Хранится у бота (Cloudflare KV, site_config),
   сайт подхватывает настройки сразу после сохранения. Доступ — мастер-ключ или резервный код. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const C = window.SITE_CONFIG || {};
  const SECTIONS = [["welcome", "Приветственное видео"], ["about", "О Марьям"], ["certs", "Дипломы и сертификаты"], ["requests", "С какими запросами работаю"],
    ["path", "Путь работы"], ["base", "База эфиров"], ["club", "Клуб «Здравушки»"], ["meditations", "Медитации"], ["plans", "Тарифы"], ["booking", "Онлайн-запись"], ["reviews", "Отзывы"]];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const key = () => sessionStorage.getItem("mm_m") || "";
  let topics = [], sections = {}, autopostPaused = false, contacts = {}, updatedAt = null, loaded = false, dirty = false;
  const msg = (t, bad) => { const m = $("#stMsg"); if (m) { m.textContent = t || ""; m.style.color = bad ? "#a33" : "#2a7a4b"; } };
  const fmt = (iso) => { try { return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

  function defaultTopics() { return (C.topics || []).map((t) => ({ id: t.id, icon: t.icon || "🌙", title: t.title, text: t.text || "", hidden: false })); }
  function defaultSections() { const s = {}; SECTIONS.forEach(([k]) => { s[k] = true; }); return s; }

  async function load() {
    msg("Загружаю настройки…");
    try {
      const r = await fetch(API + "/api/site", { cache: "no-store" });
      const j = await r.json();
      const s = j.site || {};
      topics = Array.isArray(s.topics) && s.topics.length ? s.topics.map((t) => ({ ...t, hidden: !!t.hidden })) : defaultTopics();
      sections = { ...defaultSections(), ...(s.sections || {}) };
      autopostPaused = !!s.autopostPaused;
      contacts = { ...(s.contacts || {}) };
      updatedAt = j.updatedAt; loaded = true; dirty = false;
      render();
      msg(updatedAt ? "" : "Показаны настройки по умолчанию. Измените что нужно и нажмите «💾 Сохранить настройки сайта».");
      $("#stState").textContent = updatedAt ? "Сохранено " + fmt(updatedAt) : "По умолчанию";
    } catch (e) {
      topics = defaultTopics(); sections = defaultSections(); render();
      msg("Не удалось загрузить настройки с сервера: " + e.message, true);
    }
  }

  function render() { renderTopics(); renderSections(); renderContacts(); }

  function renderTopics() {
    $("#stTopics").innerHTML = topics.length ? topics.map((t, i) =>
      '<div class="st-topic" data-i="' + i + '" style="display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eee;' + (t.hidden ? "opacity:.6" : "") + '">' +
      '<div style="font-size:26px;width:36px;text-align:center">' + esc(t.icon || "🌙") + '</div>' +
      '<div style="flex:1;min-width:180px"><b>' + esc(t.title) + '</b> ' +
      (t.hidden ? '<span class="tag" style="background:#ece7f0">Скрыта</span>' : '<span class="tag" style="background:#d9f2e3">Включена</span>') +
      '<div style="font-size:13px;color:var(--muted)">' + esc(t.text || "") + '</div></div>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">' +
      '<label style="font-weight:400;font-size:13px;display:flex;align-items:center;gap:4px;margin:0 6px 0 0"><input type="checkbox" data-a="toggle"' + (t.hidden ? "" : " checked") + ' style="width:auto;margin:0"> показывать</label>' +
      '<button class="btn btn-ghost btn-sm" data-a="up" title="Выше"' + (i === 0 ? " disabled" : "") + '>↑</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="down" title="Ниже"' + (i === topics.length - 1 ? " disabled" : "") + '>↓</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="edit">✏️ Править</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="del" title="Удалить">🗑</button></div></div>').join("")
      : '<p style="color:var(--muted)">Тем пока нет.</p>';
  }

  function renderSections() {
    $("#stSections").innerHTML = SECTIONS.map(([k, label]) =>
      '<label style="font-weight:400;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid #eee;margin:0"><span>' + label + '</span>' +
      '<span style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" data-sec="' + k + '"' + (sections[k] === false ? "" : " checked") + ' style="width:auto;margin:0"> <span data-lbl="' + k + '">' + (sections[k] === false ? "выключен" : "включён") + "</span></span></label>").join("") +
      '<label style="font-weight:400;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 0 4px;margin:0"><span><b>Ежедневные черновики постов (06:00 МСК)</b><br><small style="color:var(--muted)">Если выключить, бот не будет готовить ежедневный черновик. Ручное создание постов и «Переделать» работают как обычно.</small></span>' +
      '<span style="display:flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap"><input type="checkbox" id="stAuto"' + (autopostPaused ? "" : " checked") + ' style="width:auto;margin:0"> <span id="stAutoLbl">' + (autopostPaused ? "⏸ пауза" : "включены") + "</span></span></label>";
  }

  function renderContacts() {
    const P = C.payment || {}, B = C.booking || {};
    $("#stKaspi").value = contacts.kaspiPhone || ""; $("#stKaspi").placeholder = P.kaspiPhone || "Не задано в config.js";
    $("#stKaspiName").value = contacts.kaspiName || ""; $("#stKaspiName").placeholder = P.kaspiName || "Не задано в config.js";
    $("#stCard").value = contacts.cardRu || ""; $("#stCard").placeholder = P.cardRu || "Не задано в config.js";
    $("#stCal").value = contacts.googleCalendarUrl || ""; $("#stCal").placeholder = B.googleCalendarUrl || "https://calendar.app.google/…";
  }

  function markDirty() { dirty = true; $("#stState").textContent = "Есть несохранённые изменения"; }

  function editTopic(i, isNew) {
    const t = isNew ? { id: "t" + Date.now().toString(36), icon: "🌙", title: "", text: "", hidden: false } : topics[i];
    let m = $("#stModal");
    if (!m) {
      m = document.createElement("div"); m.id = "stModal";
      m.style.cssText = "position:fixed;inset:0;background:rgba(30,15,35,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px";
      m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.style.display = "none"; });
      document.body.appendChild(m);
    }
    m.innerHTML = '<div class="card" style="max-width:520px;width:100%"><h3 style="margin-top:0">' + (isNew ? "➕ Новая тема" : "✏️ Тема") + '</h3>' +
      '<div class="row"><div style="flex:0 0 90px"><label>Значок</label><input id="stEIcon" maxlength="8" value="' + esc(t.icon || "") + '"></div><div style="flex:1"><label>Название</label><input id="stETitle" maxlength="120" value="' + esc(t.title || "") + '"></div></div>' +
      '<label>Описание</label><textarea id="stEText" rows="3" maxlength="600">' + esc(t.text || "") + '</textarea>' +
      '<label style="font-weight:400"><input type="checkbox" id="stEShow"' + (t.hidden ? "" : " checked") + ' style="width:auto"> Показывать на сайте</label>' +
      '<div style="margin-top:10px"><button class="btn" id="stEOk">Готово</button> <button class="btn btn-ghost" data-close>Отмена</button></div>' +
      '<p style="font-size:12px;color:var(--muted)">Изменения появятся на сайте после «💾 Сохранить настройки сайта».</p></div>';
    m.style.display = "flex";
    $("#stEOk", m).onclick = () => {
      const title = $("#stETitle", m).value.trim();
      if (!title) { $("#stETitle", m).focus(); return; }
      t.icon = $("#stEIcon", m).value.trim() || "🌙"; t.title = title; t.text = $("#stEText", m).value.trim(); t.hidden = !$("#stEShow", m).checked;
      if (isNew) topics.push(t);
      m.style.display = "none"; renderTopics(); markDirty();
    };
    setTimeout(() => $("#stETitle", m).focus(), 50);
  }

  function collect() {
    contacts = { kaspiPhone: $("#stKaspi").value.trim(), kaspiName: $("#stKaspiName").value.trim(), cardRu: $("#stCard").value.trim(), googleCalendarUrl: $("#stCal").value.trim() };
    return { topics, sections, autopostPaused, contacts };
  }

  async function save() {
    try {
      const r = await fetch(API + "/admin/site", { method: "POST", headers: { Authorization: "Bearer " + key(), "Content-Type": "application/json" }, body: JSON.stringify(collect()) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) throw new Error("Мастер-ключ или резервный код не подошёл.");
      if (!r.ok || j.ok === false) throw new Error(j.error || ("Ошибка " + r.status));
      updatedAt = j.updatedAt; dirty = false;
      $("#stState").textContent = "Сохранено " + fmt(updatedAt);
      msg("Настройки сохранены — сайт уже показывает их (обновите страницу сайта).");
    } catch (e) { msg("Не удалось сохранить: " + e.message, true); }
  }

  function download() {
    const blob = new Blob([JSON.stringify({ updatedAt, ...collect() }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "site-config.json"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function init() {
    const pane = $("#p-site"); if (!pane) return;
    pane.innerHTML = '<div class="grid g2" style="align-items:start"><div class="card"><div class="row" style="align-items:center"><h3 style="margin:0">🗂 Темы на сайте</h3><button class="btn btn-sm" id="stAdd" style="flex:0;white-space:nowrap">➕ Добавить тему</button></div>' +
      '<p style="font-size:13px;color:var(--muted)">Темы в разделе «Записи эфиров по темам» на главной и в списке тем при заказе. Снимите галочку «показывать», чтобы скрыть тему. Порядок меняется стрелками ↑ ↓.</p><div id="stTopics"></div></div>' +
      '<div><div class="card"><h3 style="margin-top:0">🧩 Разделы главной страницы (включить / отключить)</h3><div id="stSections"></div></div>' +
      '<div class="card" style="margin-top:18px"><h3 style="margin-top:0">💳 Реквизиты и ссылки (быстрая правка без кода)</h3>' +
      '<p style="font-size:13px;color:var(--muted)">Пустое поле — используется значение из настроек сайта (config.js).</p>' +
      '<label>Телефон Kaspi для перевода</label><input id="stKaspi" maxlength="60"><label>Имя получателя в Kaspi</label><input id="stKaspiName" maxlength="80">' +
      '<label>Карта / СБП для клиентов из РФ</label><input id="stCard" maxlength="120"><label>Ссылка на онлайн-запись (Google Календарь)</label><input id="stCal" maxlength="300"></div></div></div>' +
      '<div class="card" style="margin-top:18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn btn-gold" id="stSave">💾 Сохранить настройки сайта</button>' +
      '<button class="btn btn-ghost" id="stDl">⬇️ Скачать site-config.json</button><button class="btn btn-ghost" id="stReload">↻ Обновить</button>' +
      '<span id="stState" style="font-size:13px;color:var(--muted)"></span><div id="stMsg" style="flex-basis:100%;font-size:14px"></div></div>';

    $("#stAdd").onclick = () => editTopic(-1, true);
    $("#stSave").onclick = save;
    $("#stDl").onclick = download;
    $("#stReload").onclick = () => { if (!dirty || confirm("Есть несохранённые изменения. Загрузить сохранённые настройки?")) load(); };
    $("#stTopics").addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]"); if (!b || b.tagName !== "BUTTON") return;
      const i = +b.closest(".st-topic").dataset.i, a = b.dataset.a;
      if (a === "up" && i > 0) { [topics[i - 1], topics[i]] = [topics[i], topics[i - 1]]; }
      else if (a === "down" && i < topics.length - 1) { [topics[i + 1], topics[i]] = [topics[i], topics[i + 1]]; }
      else if (a === "edit") { editTopic(i, false); return; }
      else if (a === "del") { if (!confirm("Удалить тему «" + topics[i].title + "» с главной страницы? Эфиры этой темы в базе останутся.")) return; topics.splice(i, 1); }
      else return;
      renderTopics(); markDirty();
    });
    $("#stTopics").addEventListener("change", (e) => {
      const c = e.target.closest('input[data-a="toggle"]'); if (!c) return;
      topics[+c.closest(".st-topic").dataset.i].hidden = !c.checked; renderTopics(); markDirty();
    });
    $("#stSections").addEventListener("change", (e) => {
      const c = e.target;
      if (c.dataset && c.dataset.sec) { sections[c.dataset.sec] = c.checked; $('[data-lbl="' + c.dataset.sec + '"]').textContent = c.checked ? "включён" : "выключен"; markDirty(); }
      else if (c.id === "stAuto") { autopostPaused = !c.checked; $("#stAutoLbl").textContent = autopostPaused ? "⏸ пауза" : "включены"; markDirty(); }
    });
    ["#stKaspi", "#stKaspiName", "#stCard", "#stCal"].forEach((s) => $(s).addEventListener("input", markDirty));
    const tab = document.querySelector('button[data-p="site"]');
    if (tab) tab.addEventListener("click", () => { if (!loaded) load(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
