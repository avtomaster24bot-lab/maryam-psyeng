/* Вкладка «🎧 Медитации»: аудио- и видеомедитации для сайта и закрытой базы.
   Хранятся в Cloudflare KV (meditations_list); обновляются на сайте сразу после сохранения. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const key = () => sessionStorage.getItem("mm_m") || "";
  const uid = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  let items = [], updatedAt = null, loaded = false, editId = "";
  const msg = (t, bad) => { const m = $("#mdMsg"); if (m) { m.textContent = t || ""; m.style.color = bad ? "#a33" : "#2a7a4b"; } };
  const fmt = (iso) => { try { return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

  async function api(path, body) {
    const opt = { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + key() } };
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    const r = await fetch(API + path, opt);
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error("Мастер-ключ или резервный код не подошёл.");
    if (!r.ok || j.ok === false) throw new Error(j.error || ("Ошибка " + r.status));
    return j;
  }

  async function load() {
    msg("Загружаю медитации…");
    try {
      const j = await api("/admin/meditations");
      items = Array.isArray(j.items) ? j.items : [];
      updatedAt = j.updatedAt; loaded = true;
      $("#mdState").textContent = updatedAt ? "Сохранено " + fmt(updatedAt) : "Пока пусто";
      msg(""); render();
    } catch (e) { msg("Не удалось загрузить: " + e.message, true); }
  }

  async function save(note) {
    try {
      const j = await api("/admin/meditations", { items });
      updatedAt = j.updatedAt;
      $("#mdState").textContent = "Сохранено " + fmt(updatedAt);
      msg(note || "Медитации сохранены — изменения уже на сайте.");
      return true;
    } catch (e) { msg("Не удалось сохранить: " + e.message, true); return false; }
  }

  function resetForm() {
    editId = "";
    $("#mdForm").reset();
    $("#mdFormTitle").textContent = "➕ Новая медитация";
    $("#mdSaveBtn").textContent = "💾 Сохранить медитацию";
    $("#mdUpMsg").textContent = "";
  }

  function fillForm(m) {
    editId = m.id;
    const F = $("#mdForm");
    F.title.value = m.title || ""; F.desc.value = m.desc || ""; F.format.value = m.format === "video" ? "video" : "audio";
    F.src.value = m.src || ""; F.duration.value = m.duration || ""; F.tag.value = m.tag || "";
    F.access.value = m.access === "key" ? "key" : "open"; F.hidden.checked = !!m.hidden;
    $("#mdFormTitle").textContent = "✏️ Редактирование медитации";
    $("#mdSaveBtn").textContent = "💾 Сохранить изменения";
    $("#mdUpMsg").textContent = "";
    F.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function render() {
    $("#mdCount").textContent = "(" + items.length + ")";
    if (!items.length) { $("#mdList").innerHTML = '<p style="color:var(--muted)">Медитаций пока нет. Добавьте первую в форме справа — она сразу появится в разделе «🧘 Медитации» на сайте.</p>'; return; }
    $("#mdList").innerHTML = items.map((m, i) =>
      '<div class="card md-row" data-i="' + i + '" style="padding:14px 16px;margin-bottom:10px;' + (m.hidden ? "opacity:.6" : "") + '">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
      '<span class="tag" style="background:#efe8f3">' + (m.format === "video" ? "🎬 Видео" : "🎧 Аудио") + (m.duration ? " · " + esc(m.duration) : "") + "</span>" +
      (m.tag ? '<span class="tag">' + esc(m.tag) + "</span>" : "") +
      '<span class="tag" style="background:' + (m.access === "key" ? "#fff3cd" : "#d9f2e3") + '">' + (m.access === "key" ? "🔑 Только в базе" : "🌐 На сайте") + "</span>" +
      (m.hidden ? '<span class="tag" style="background:#ece7f0">🙈 Скрыта</span>' : "") + "</div>" +
      '<div style="font-weight:700;font-size:17px">' + esc(m.title) + "</div>" +
      (m.desc ? '<div style="font-size:14px;color:var(--muted);margin-top:4px">' + esc(m.desc) + "</div>" : "") +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">' +
      (m.src ? '<button class="btn btn-ghost btn-sm" data-a="preview">▶ ' + (m.format === "video" ? "Проверить" : "Прослушать") + "</button>" : "") +
      '<button class="btn btn-ghost btn-sm" data-a="edit">✏️ Править</button>' +
      '<button class="btn btn-ghost btn-sm" data-a="hide" title="' + (m.hidden ? "Показать" : "Скрыть") + '">' + (m.hidden ? "🙈 Показать" : "👁 Скрыть") + "</button>" +
      '<button class="btn btn-ghost btn-sm" data-a="up"' + (i === 0 ? " disabled" : "") + ">↑</button>" +
      '<button class="btn btn-ghost btn-sm" data-a="down"' + (i === items.length - 1 ? " disabled" : "") + ">↓</button>" +
      '<button class="btn btn-ghost btn-sm" data-a="del" title="Удалить">🗑</button></div>' +
      '<div class="md-prev" style="margin-top:10px;display:none"></div></div>'
    ).join("");
  }

  async function uploadAudio() {
    const f = $("#mdFile").files && $("#mdFile").files[0];
    if (!f) { $("#mdUpMsg").textContent = "Сначала выберите аудиофайл (MP3, M4A, OGG или WAV)."; return; }
    if (f.size > 15 * 1024 * 1024) { $("#mdUpMsg").textContent = "Файл больше 15 МБ — сожмите до MP3 (128 кбит/с) или вставьте внешнюю ссылку."; return; }
    const btn = $("#mdUpBtn"); btn.disabled = true; $("#mdUpMsg").textContent = "⏳ Загружаю файл…";
    try {
      const b64 = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(",")[1] || ""); rd.onerror = rej; rd.readAsDataURL(f); });
      const j = await api("/admin/meditations/upload", { filename: f.name, content_b64: b64 });
      $("#mdForm").src.value = j.url;
      $("#mdUpMsg").style.color = "#2a7a4b";
      $("#mdUpMsg").textContent = "✅ Файл загружен! Ссылка вставлена (на сайте заработает через ~1 минуту после обновления GitHub Pages).";
    } catch (e) {
      $("#mdUpMsg").style.color = "#a33";
      $("#mdUpMsg").textContent = e.message;
    }
    btn.disabled = false;
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify({ updatedAt, items }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "meditations.json"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function init() {
    const pane = $("#p-meds"); if (!pane) return;
    pane.innerHTML = '<div class="grid g2" style="grid-template-columns:1.25fr 1fr;align-items:start">' +
      '<div class="card"><div class="row" style="align-items:center"><h3 style="margin:0">🎧 Медитации <small id="mdCount" style="color:var(--muted);font-weight:400"></small></h3>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-gold btn-sm" id="mdAddTop">➕ Добавить медитацию</button><button class="btn btn-ghost btn-sm" id="mdDl">⬇️ Скачать meditations.json</button><button class="btn btn-ghost btn-sm" id="mdReload">↻</button></div></div>' +
      '<div style="font-size:13px;color:var(--muted);margin:6px 0 10px" id="mdState"></div><div id="mdMsg" style="font-size:14px;margin-bottom:10px"></div><div id="mdList"></div></div>' +
      '<div class="card"><h3 id="mdFormTitle" style="margin-top:0">➕ Новая медитация</h3><form id="mdForm">' +
      '<label>Название</label><input name="title" required maxlength="140" placeholder="Например: Утренняя настройка на спокойствие">' +
      '<label>Описание</label><textarea name="desc" rows="3" maxlength="600" placeholder="Коротко о практике и для какого состояния она подходит"></textarea>' +
      '<div class="row"><div><label>Формат</label><select name="format"><option value="audio">🎧 Аудио</option><option value="video">🎬 Видео</option></select></div>' +
      '<div><label>Длительность</label><input name="duration" maxlength="32" placeholder="12 мин"></div></div>' +
      '<label>Ссылка на аудио или видео (MP3/M4A/OGG, YouTube, Teleboss или MP4)</label><input name="src" maxlength="600" placeholder="https://.../meditation.mp3 или https://youtu.be/...">' +
      '<div class="note" style="margin:0 0 12px;background:#F4EEF4"><b>📤 Загрузить аудиофайл (MP3/M4A, до 15 МБ)</b>' +
      '<div class="row" style="margin-top:8px"><input type="file" id="mdFile" accept="audio/*,.mp3,.m4a,.ogg,.wav" style="flex:2;margin:0"><button type="button" class="btn btn-plum btn-sm" id="mdUpBtn" style="flex:0;white-space:nowrap">Загрузить</button></div>' +
      '<div id="mdUpMsg" style="font-size:13px;margin-top:6px"></div></div>' +
      '<div class="row"><div><label>Тег / настроение</label><input name="tag" list="mdTags" maxlength="48" placeholder="Спокойствие"><datalist id="mdTags"><option value="Утро"><option value="Сон"><option value="Спокойствие"><option value="Тело"><option value="Энергия"><option value="Опора"></datalist></div>' +
      '<div><label>Доступ</label><select name="access"><option value="open">🌐 Открыта на сайте</option><option value="key">🔑 Только в базе по ключу</option></select></div></div>' +
      '<label style="font-weight:400;display:flex;gap:8px;align-items:center;margin:6px 0 14px"><input type="checkbox" name="hidden" style="width:auto;margin:0"> 🙈 Скрыть (не показывать на сайте и в базе)</label>' +
      '<div class="row"><button class="btn btn-gold" type="submit" id="mdSaveBtn">💾 Сохранить медитацию</button><button class="btn btn-ghost" type="button" id="mdClear">Очистить</button></div>' +
      '<p style="font-size:13px;color:var(--muted);margin:8px 0 0">Сохраняется сразу — публиковать базу отдельно не нужно.</p></form></div></div>';

    $("#mdAddTop").onclick = () => { resetForm(); $("#mdForm").scrollIntoView({ behavior: "smooth" }); setTimeout(() => $("#mdForm").title.focus({ preventScroll: true }), 300); };
    $("#mdClear").onclick = resetForm;
    $("#mdDl").onclick = downloadJson;
    $("#mdReload").onclick = load;
    $("#mdUpBtn").onclick = uploadAudio;
    $("#mdForm").onsubmit = async (ev) => {
      ev.preventDefault(); const F = ev.target;
      const obj = { id: editId || uid(), title: F.title.value.trim(), desc: F.desc.value.trim(), format: F.format.value === "video" ? "video" : "audio",
        src: F.src.value.trim(), duration: F.duration.value.trim(), tag: F.tag.value.trim(), access: F.access.value === "key" ? "key" : "open", hidden: !!F.hidden.checked };
      if (!obj.title) return;
      const i = items.findIndex((x) => x.id === obj.id);
      if (i >= 0) items[i] = obj; else items.push(obj);
      render(); resetForm(); await save("Медитация сохранена — изменения уже на сайте.");
    };
    $("#mdList").addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-a]"); if (!b) return;
      const row = b.closest(".md-row"), i = +row.dataset.i, m = items[i], a = b.dataset.a;
      if (!m) return;
      if (a === "edit") { fillForm(m); return; }
      if (a === "preview") {
        const box = row.querySelector(".md-prev");
        if (box.style.display !== "none") { box.style.display = "none"; box.innerHTML = ""; return; }
        box.style.display = "";
        box.innerHTML = m.format === "video"
          ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + esc(m.src) + '">Открыть видео ↗</a>'
          : '<audio controls preload="metadata" style="width:100%" src="' + esc(m.src) + '"></audio>';
        return;
      }
      if (a === "hide") { m.hidden = !m.hidden; render(); await save(m.hidden ? "Медитация скрыта." : "Медитация снова видна."); }
      else if (a === "up" && i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; render(); await save("Порядок сохранён."); }
      else if (a === "down" && i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; render(); await save("Порядок сохранён."); }
      else if (a === "del") { if (!confirm("Удалить медитацию «" + m.title + "»?")) return; items.splice(i, 1); render(); await save("Медитация удалена."); }
    });
    const tab = document.querySelector('button[data-p="meds"]');
    if (tab) tab.addEventListener("click", () => { if (!loaded && key()) load(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
