/* Вкладка «📝 Посты»: черновики канала @Maryam_PsyEng. Доступ — мастер-ключ админки,
   который проверяет воркер бота (секрет ADMIN_KEY). В коде сайта секретов нет. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const ST = { pending: ["⏳ Ждёт решения", "#fff3cd"], scheduled: ["⏰ Запланирован", "#e0ecff"], waiting_reviewer: ["📨 Ждёт проверяющего", "#fff3cd"],
    redo_requested: ["🔄 Готовится новый вариант", "#eee"], published: ["✅ Опубликован", "#d9f2e3"], cancelled: ["❌ Отменён", "#f3dede"],
    superseded: ["🔁 Заменён новым вариантом", "#ece7f0"], created: ["… Создаётся", "#eee"], publishing: ["… Публикуется", "#eee"] };
  let drafts = [], filter = "open", timer = null, mediaUrls = {}, mediaTags = {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const key = () => sessionStorage.getItem("mm_m") || "";
  const msg = (t, bad) => { const m = $("#poMsg"); if (m) { m.textContent = t; m.style.color = bad ? "#a33" : "#2a7a4b"; } };

  async function api(path, body, raw) {
    const opt = { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + key() } };
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    const r = await fetch(API + path, opt);
    if (r.status === 401) throw new Error("Мастер-ключ не подошёл для управления постами. Если вы вошли по резервному коду — войдите мастер-ключом.");
    if (raw) { if (!r.ok) throw new Error("нет файла"); return r.blob(); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw new Error(j.error || ("Ошибка " + r.status));
    return j;
  }

  function fmt(iso) { try { return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } }

  async function loadMedia(d, el) {
    const tag = d.image_updated_at || "";
    if (mediaUrls[d.id] && mediaTags[d.id] === tag) { el.src = mediaUrls[d.id]; return; }
    mediaTags[d.id] = tag; delete mediaUrls[d.id];
    try { const b = await api("/admin/media?id=" + encodeURIComponent(d.id), null, true); mediaUrls[d.id] = URL.createObjectURL(b);
      if (d.media === "video") { const v = document.createElement("video"); v.src = mediaUrls[d.id]; v.controls = true; v.muted = true; v.style.cssText = el.style.cssText; el.replaceWith(v); }
      else el.src = mediaUrls[d.id]; } catch { el.alt = "нет превью"; }
  }

  function card(d) {
    const [label, bg] = ST[d.status] || [d.status, "#eee"];
    const open = ["pending", "scheduled", "waiting_reviewer"].includes(d.status);
    const media = '<img alt="" loading="lazy" style="width:100%;max-width:220px;aspect-ratio:4/5;object-fit:cover;border-radius:12px;background:#eee">';
    return '<div class="card po-card" data-id="' + esc(d.id) + '" style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:14px">' +
      '<div style="flex:0 0 220px">' + media + '</div><div style="flex:1 1 320px;min-width:280px">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px"><span style="background:' + bg + ';padding:3px 10px;border-radius:999px;font-size:13px">' + label + '</span>' +
      '<b>' + esc(d.topic || "без темы") + '</b><span style="color:var(--muted);font-size:13px">' + esc(d.day) + (d.created_at ? " · " + fmt(d.created_at) : "") + (d.manual ? " · ручной/доп." : "") + (d.media === "video" ? " · видео" : "") + '</span></div>' +
      (d.status === "scheduled" && d.publish_at ? '<p style="font-size:13px">⏰ Публикация: ' + fmt(d.publish_at) + ' (Алматы)</p>' : "") +
      (d.link ? '<p style="font-size:13px"><a href="' + esc(d.link) + '" target="_blank" rel="noopener">' + esc(d.link) + '</a></p>' : "") +
      '<div class="po-text" style="white-space:pre-wrap;font-size:14px;max-height:260px;overflow:auto;background:rgba(0,0,0,.03);padding:10px;border-radius:10px">' + esc(d.text) + '</div>' +
      (open ? '<div class="po-edit" style="display:none;margin-top:8px"><textarea rows="10" style="width:100%">' + esc(d.text) + '</textarea><div style="font-size:12px;color:var(--muted)"><span class="po-cnt"></span>/1024 · картинка остаётся прежней</div></div>' : "") +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' +
      (open ? '<button class="btn btn-sm" data-act="edit">✏️ Править текст</button><button class="btn btn-sm" data-act="save" style="display:none">💾 Сохранить</button><button class="btn btn-ghost btn-sm" data-act="redo">🔄 Переделать</button><button class="btn btn-sm" data-act="pub">✅ Опубликовать</button><button class="btn btn-ghost btn-sm" data-act="cancel">❌ Отменить</button>' : "") +
      '</div>' +
      (open ? '<div class="po-imgbox" style="flex:1 1 100%;border-top:1px solid rgba(0,0,0,.08);padding-top:10px;margin-top:4px">' +
        '<button class="btn btn-ghost btn-sm" data-act="img">🖼 Картинка</button>' +
        (d.image_busy ? ' <span style="font-size:13px;color:var(--muted)">⏳ Картинка обновляется…</span>' : "") +
        (d.image_error ? ' <span style="font-size:13px;color:#a33">Ошибка: ' + esc(d.image_error) + '</span>' : "") +
        '<div class="po-imged" style="display:none;margin-top:10px"><div style="display:flex;gap:18px;flex-wrap:wrap">' +
        '<div><canvas class="po-canvas" width="1080" height="1350" style="width:270px;aspect-ratio:4/5;border-radius:12px;background:#eee"></canvas><div style="font-size:12px;color:var(--muted);text-align:center">Предпросмотр</div></div>' +
        '<div style="flex:1 1 300px;min-width:260px">' +
        '<label>Надпись на фирменной карточке</label><textarea class="po-quote" rows="3" maxlength="200" placeholder="Введите надпись или оставьте как есть">' + esc(d.quote || "") + '</textarea>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 14px"><button class="btn btn-sm" data-act="quote">💾 Сохранить надпись</button></div>' +
        '<label>Своё фото вместо картинки</label><input type="file" class="po-photo" accept="image/*">' +
        '<label style="font-weight:400;display:block;margin:6px 0"><input type="checkbox" class="po-sign"> Добавить подпись «Марьям Микаелян»</label>' +
        '<button class="btn btn-sm" data-act="photo">📷 Поставить это фото</button>' +
        '<hr style="border:0;border-top:1px solid #eee;margin:14px 0"><button class="btn btn-ghost btn-sm" data-act="redraw">🎨 Перерисовать картинку</button>' +
        '<p style="font-size:12px;color:var(--muted);margin-top:6px">Текст поста не меняется.' + (d.media === "video" ? " Это видео-черновик: видео будет пересобрано с той же музыкой." : "") + '</p>' +
        '<div class="po-imgmsg" style="font-size:13px;margin-top:6px"></div></div></div></div>' : "") +
      '</div></div>';
  }

  function render() {
    const list = drafts.filter((d) => filter === "all" ? true : filter === "open" ? ["pending", "scheduled", "waiting_reviewer", "redo_requested", "created"].includes(d.status) : d.status === filter);
    const box = $("#poList");
    box.innerHTML = list.length ? list.map(card).join("") : '<p style="color:var(--muted)">Здесь пусто.</p>';
    list.forEach((d) => { const el = box.querySelector('[data-id="' + d.id + '"] img, [data-id="' + d.id + '"] video'); if (el && el.tagName === "IMG") loadMedia(d, el); });
    document.querySelectorAll("#poFilters button").forEach((b) => b.classList.toggle("on", b.dataset.f === filter));
  }

  async function refresh(silent) {
    if (!silent) msg("Загружаю…");
    try {
      const j = await api("/admin/drafts");
      drafts = j.drafts || [];
      const known = j.known || {};
      $("#poReviewers").innerHTML = "Проверяющие: " + Object.keys(known).map((u) => "@" + esc(u) + (known[u] ? " ✅ подключён" : " ⚠️ ещё не нажимал /start у бота")).join(" · ");
      render();
      if (!silent) msg("Обновлено.");
    } catch (e) { msg(e.message, true); }
  }

  async function fileToB64(file) {
    const img = await createImageBitmap(file);
    const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
    const k = Math.max(W / img.width, H / img.height), w = img.width * k, h = img.height * k;
    c.getContext("2d").drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  }

  function init() {
    if (!$("#p-posts")) return;
    $("#poFilters").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; filter = b.dataset.f; render(); };
    $("#poRefresh").onclick = () => refresh();
    $("#poList").onclick = async (e) => {
      const b = e.target.closest("button[data-act]"); if (!b) return;
      const cardEl = b.closest(".po-card"), id = cardEl.dataset.id, act = b.dataset.act;
      const ed = cardEl.querySelector(".po-edit"), ta = ed && ed.querySelector("textarea");
      const d = drafts.find((x) => x.id === id) || {};
      const ibox = cardEl.querySelector(".po-imged"), cv = cardEl.querySelector(".po-canvas");
      const imsg = (t, bad) => { const m = cardEl.querySelector(".po-imgmsg"); if (m) { m.textContent = t; m.style.color = bad ? "#a33" : "#2a7a4b"; } };
      if (act === "img") {
        const show = ibox.style.display === "none"; ibox.style.display = show ? "" : "none";
        if (show) {
          const q = cardEl.querySelector(".po-quote");
          if (!q.value && window.MMCard) q.value = MMCard.pickQuote(d.text || "");
          try { await MMCard.drawCard(cv, d.text, d.id, d.quote || ""); } catch (e) {}
          q.oninput = () => MMCard.drawCard(cv, d.text, d.id, q.value || " ");
          const ph = cardEl.querySelector(".po-photo"), sg = cardEl.querySelector(".po-sign");
          const prevPhoto = async () => { if (ph.files[0]) await MMCard.drawPhoto(cv, ph.files[0], sg.checked); };
          ph.onchange = prevPhoto; sg.onchange = prevPhoto;
        }
        return;
      }
      if (act === "quote" || act === "photo") {
        try {
          b.disabled = true;
          let blob;
          if (act === "quote") {
            const q = cardEl.querySelector(".po-quote").value.trim();
            if (q.length < 3) { imsg("Надпись слишком короткая.", true); return; }
            await MMCard.drawCard(cv, d.text, d.id, q);
            blob = MMCard.toB64(cv);
            imsg("Сохраняю…");
            await api("/admin/image", { id, action: "quote", quote: q, image_b64: blob, rendered: true });
          } else {
            const ph = cardEl.querySelector(".po-photo");
            if (!ph.files[0]) { imsg("Выберите фото.", true); return; }
            await MMCard.drawPhoto(cv, ph.files[0], cardEl.querySelector(".po-sign").checked);
            imsg("Сохраняю…");
            await api("/admin/image", { id, action: "photo", image_b64: MMCard.toB64(cv), signature: false, rendered: true });
          }
          imsg("✅ Отправлено. Картинка обновится у всех проверяющих через 1–2 минуты.");
          setTimeout(() => refresh(true), 60000);
        } catch (e) { imsg(e.message, true); } finally { b.disabled = false; }
        return;
      }
      if (act === "redraw") {
        if (!confirm("Перерисовать картинку? Текст поста останется прежним.")) return;
        try { b.disabled = true; await api("/admin/image", { id, action: "redraw" }); imsg("🎨 Перерисовываю — новая картинка появится через 1–3 минуты."); setTimeout(() => refresh(true), 90000); }
        catch (e) { imsg(e.message, true); } finally { b.disabled = false; }
        return;
      }
      if (act === "edit") { ed.style.display = ""; b.style.display = "none"; cardEl.querySelector('[data-act="save"]').style.display = ""; cardEl.querySelector(".po-cnt").textContent = ta.value.length; ta.oninput = () => cardEl.querySelector(".po-cnt").textContent = ta.value.length; ta.focus(); return; }
      try {
        b.disabled = true;
        if (act === "save") { await api("/admin/edit", { id, text: ta.value }); msg("✏️ Текст сохранён. У Марьям и у вас в боте черновик тоже обновлён."); }
        if (act === "redo") { if (!confirm("Сделать новый вариант этого поста? Текущий будет помечен как заменённый.")) return; delete mediaUrls[id]; await api("/admin/redo", { id }); msg("🔄 Готовлю новый вариант — появится через 1–3 минуты."); }
        if (act === "pub") { if (!confirm("Опубликовать этот пост в канал @Maryam_PsyEng прямо сейчас?")) return; const r = await api("/admin/publish", { id }); msg("✅ Опубликовано: " + (r.link || "")); }
        if (act === "cancel") { if (!confirm("Отменить этот черновик? В канал ничего не уйдёт.")) return; await api("/admin/cancel", { id }); msg("❌ Черновик отменён."); }
        await refresh(true);
      } catch (err) { msg(err.message, true); } finally { b.disabled = false; }
    };
    document.querySelectorAll('input[name="poDelivery"]').forEach((r) => r.onchange = () => { $("#poWhen").style.display = document.querySelector('input[name="poDelivery"]:checked').value === "schedule" ? "" : "none"; });
    $("#poCreate").onclick = async () => {
      const mode = $("#poMode").value;
      const topic = $("#poTopic").value.trim(), text = $("#poText").value.trim();
      const delivery = document.querySelector('input[name="poDelivery"]:checked').value;
      const body = { delivery, format: $("#poFormat").value };
      if (mode === "topic") { if (!topic) return msg("Укажите тему.", true); body.topic = topic; }
      else { if (text.length < 10) return msg("Введите текст поста.", true); if (text.length > 1024) return msg("Текст длиннее 1024 символов.", true); body.text = text; body.topic = topic; }
      if (delivery === "schedule") {
        const v = $("#poWhen").value; if (!v) return msg("Укажите дату и время.", true);
        body.publish_at = new Date(v + ":00+05:00").toISOString();
        if (Date.parse(body.publish_at) < Date.now()) return msg("Время уже прошло.", true);
      }
      if (delivery === "now" && !confirm("Опубликовать пост в канал @Maryam_PsyEng сразу, без одобрения?")) return;
      const f = $("#poImage").files[0];
      try {
        $("#poCreate").disabled = true; msg("Готовлю…");
        if (f) body.image_b64 = await fileToB64(f);
        await api("/admin/create", body);
        msg(delivery === "review" ? "⏳ Готовлю черновик — через 1–3 минуты он появится здесь и придёт проверяющим." : delivery === "now" ? "⏳ Готовлю пост и опубликую его в канал через 1–3 минуты." : "⏳ Готовлю пост — он будет запланирован и придёт проверяющим с пометкой времени.");
        $("#poText").value = ""; $("#poTopic").value = ""; $("#poImage").value = "";
        setTimeout(() => refresh(true), 90000);
      } catch (err) { msg(err.message, true); } finally { $("#poCreate").disabled = false; }
    };
    $("#poMode").onchange = () => { $("#poTextWrap").style.display = $("#poMode").value === "text" ? "" : "none"; };
    const tab = $('#tabs [data-p="posts"]');
    if (tab) tab.addEventListener("click", () => { refresh(); clearInterval(timer); timer = setInterval(() => { if ($("#p-posts").classList.contains("on") && !document.querySelector(".po-edit:not([style*='none']) textarea:focus")) refresh(true); }, 30000); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
