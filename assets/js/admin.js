/* Админка Марьям: ключи, эфиры, контент-план, генератор постов, Stories, публикация */
(function () {
  const { C, esc, toast, copy } = window.MM, V = window.MMVault, K = window.MMContent, S = window.MMStories;
  const $ = (s) => document.querySelector(s), $$ = (s) => document.querySelectorAll(s);
  const SITE = "https://" + C.github.owner + ".github.io/" + C.github.repo + "/";
  let access = null, cek = null, data = null, master = "", recoveryLogin = false;
  const LS = (k, v) => v === undefined ? localStorage.getItem("mm_" + k) || "" : localStorage.setItem("mm_" + k, v);
  const issued = () => JSON.parse(LS("issued") || "{}");
  function dirty(on) { $("#dirty").style.display = on ? "" : "none"; if (on) LS("dirty", "1"); }

  /* ---------- вход ---------- */
  $("#mkToggle").onclick = () => { const i = $("#mk"), show = i.type === "password"; i.type = show ? "text" : "password"; $("#mkToggle").textContent = show ? "🙈" : "👁️"; $("#mkToggle").title = show ? "Скрыть ключ" : "Показать ключ"; i.focus(); };
  $("#mf").onsubmit = async (e) => {
    e.preventDefault(); $("#mbtn").textContent = "Проверяем…";
    try {
      access = await (await fetch(C.accessFile + "?v=" + Date.now())).json();
      const published = access;
      const draft = LS("draft"); if (draft) { try { const d = JSON.parse(draft); if (d.updated >= (access.updated || "")) access = d; } catch (_) {} }
      // ключ, сменённый через GitHub: старый черновик браузера не должен вернуть прежний мастер-ключ
      if (published.adminKeyResetAt && access !== published && String(access.adminKeyResetAt || "") < String(published.adminKeyResetAt)) { access = published; try { localStorage.removeItem("mm_draft"); localStorage.removeItem("mm_dirty"); } catch (_) {} }
      if (published.adminReset && !access.adminReset) access.adminReset = published.adminReset;
      const r = await V.open(access, $("#mk").value, "admin");
      if (!r.cek) { $("#merr").innerHTML = '<div class="note" style="margin-top:12px">Неверный мастер-ключ<div style="opacity:.6;font-size:12px;margin-top:6px">' + (await V.diag(access, $("#mk").value)) + (r.error ? " · " + r.error : "") + '</div></div>'; return; }
      cek = r.cek; data = r.data; master = $("#mk").value; recoveryLogin = !!(r.entry && r.entry.recovery); sessionStorage.setItem("mm_m", master);
      $("#lock").style.display = "none"; $("#adm").style.display = ""; $("#out").style.display = ""; init();
    } catch (err) { $("#merr").innerHTML = '<div class="note" style="margin-top:12px">Ошибка входа<div style="opacity:.6;font-size:12px;margin-top:6px">' + String((err && err.message) || err).slice(0, 160) + " · " + navigator.userAgent.slice(0, 90) + '</div></div>'; } finally { $("#mbtn").textContent = "Войти"; }
  };
  $("#out").onclick = (e) => { e.preventDefault(); sessionStorage.removeItem("mm_m"); location.reload(); };
  if (sessionStorage.getItem("mm_m")) { $("#mk").value = sessionStorage.getItem("mm_m"); if ($("#mf").requestSubmit) $("#mf").requestSubmit(); else $("#mbtn").click(); }

  async function persist() { await V.syncItems(access, data); access.payload = await V.encryptJSON(cek, data); await V.refreshScoped(access, cek, data); access.updated = new Date().toISOString(); LS("draft", JSON.stringify(access)); dirty(true); }

  function init() {
    $$("#tabs button").forEach((b) => b.onclick = () => { $$("#tabs button").forEach((x) => x.classList.toggle("on", x === b)); $$(".pane").forEach((p) => p.classList.toggle("on", p.id === "p-" + b.dataset.p)); if (b.dataset.p === "stories") drawStory(); });
    if (LS("dirty")) dirty(true);
    renderKeys(); renderIssued(); renderEthers(); renderPlan(); initGen(); initStories(); initVideo(); initPub(); initStore(); initSecurity(); renderQueue();
  }

  /* ---------- ключи ---------- */
  function scopeTitles(e) { const m = Object.fromEntries(data.ethers.map((x) => [x.id, x.title])); return (e.scope || []).map((id) => m[id]).filter(Boolean); }
  function scopeLines(e) { if (!Array.isArray(e.scope)) return ""; const t = scopeTitles(e); return "📚 Вам открыто " + t.length + " " + plural(t.length, "эфир", "эфира", "эфиров") + ":\n" + t.map((x) => "• " + x).join("\n") + "\n"; }
  function plural(n, a, b, c) { const m = n % 100, d = n % 10; return m > 10 && m < 15 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; }
  function clientMsg(key, entry) {
    return "🤍 Здравствуйте! Ваш доступ к " + (Array.isArray(entry.scope) ? "записям эфиров Марьям Микаелян открыт." : "базе записей эфиров Марьям Микаелян открыт.") + "\n\n🔑 Ключ: " + key + "\n" + scopeLines(entry) + (entry.expires ? "⏳ Действует до: " + new Date(entry.expires).toLocaleDateString("ru-RU") + "\n" : "") + "\n👉 Войти: " + SITE + "baza.html?key=" + encodeURIComponent(key) + "\n\nПожалуйста, не передавайте ключ третьим лицам — записи являются авторским материалом. Приятного просмотра! 💞";
  }
  function keyCard(key, entry) {
    const msg = clientMsg(key, entry);
    return '<div class="keybox">' + esc(key) + '</div><label style="margin-top:12px;display:block">Сообщение клиенту</label><textarea class="cmsg" style="min-height:170px">' + esc(msg) + '</textarea><div class="row"><button class="btn btn-plum btn-sm kc">📋 Скопировать сообщение</button><a class="btn btn-ghost btn-sm" target="_blank" href="https://t.me/share/url?url=' + encodeURIComponent(SITE + "baza.html") + "&text=" + encodeURIComponent(msg) + '">Отправить в Telegram</a></div>';
  }
  function bindKC(root) { root.querySelectorAll(".kc").forEach((b) => b.onclick = () => { copy(root.querySelector(".cmsg").value); toast("Скопировано"); }); }
  function expiry() { if ($("#kDate").value) return $("#kDate").value; const d = +$("#kDays").value; if (!d) return null; const t = new Date(); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); }
  /* ---- мгновенные ключи MM2: работают сразу, без публикации ---- */
  const journal = () => { try { return JSON.parse(LS("issued2") || "[]"); } catch (_) { return []; } };
  const saveJournal = (x) => LS("issued2", JSON.stringify(x.slice(0, 500)));
  const link2 = (key) => SITE + "baza.html?key=" + encodeURIComponent(key);
  function clientMsg2(rec) {
    return "🤍 Здравствуйте! Ваш доступ к записям эфиров Марьям Микаелян открыт.\n\n👉 Войти в базу (просто нажмите):\n" + link2(rec.key) + "\n\n" +
      (rec.mode === "sel" ? scopeLines({ scope: rec.ids }) : "📚 Открыты все эфиры базы.\n") + (rec.expires ? "⏳ Действует до: " + new Date(rec.expires).toLocaleDateString("ru-RU") + "\n" : "") +
      "\n🔑 Ваш ключ (если ссылка не открылась — вставьте его на странице входа):\n" + rec.key + "\n\nПожалуйста, не передавайте ключ третьим лицам — записи являются авторским материалом. Приятного просмотра! 💞";
  }
  function keyCard2(rec) {
    const msg = clientMsg2(rec);
    return '<div class="note ok" style="margin-bottom:10px">✅ Ключ уже работает — публиковать не нужно!</div><div class="keybox" style="font-size:14px;word-break:break-all;text-align:left">' + esc(rec.key) + '</div>' +
      '<div class="row" style="margin-top:10px"><a class="btn btn-gold btn-sm" target="_blank" rel="noopener" href="' + esc(link2(rec.key)) + '" id="kOpen">Открыть ссылку и проверить ↗</a></div>' +
      '<label style="margin-top:12px;display:block">Сообщение клиенту</label><textarea class="cmsg" style="min-height:200px">' + esc(msg) + '</textarea><div class="row"><button class="btn btn-plum btn-sm kc">📋 Скопировать сообщение</button><a class="btn btn-ghost btn-sm" target="_blank" href="https://t.me/share/url?url=' + encodeURIComponent(link2(rec.key)) + "&text=" + encodeURIComponent(msg) + '">Отправить в Telegram</a></div>';
  }
  async function publishedAccess() { return (await fetch(C.accessFile + "?v=" + Date.now(), { cache: "no-store" })).json(); }
  $("#kGen").onclick = async () => {
    const label = $("#kLabel").value.trim() || "Клиент", expires = expiry(); let key, rec;
    $("#kGen").disabled = true;
    try {
      const pub = await publishedAccess();
      if (scMode === "all") { key = await V.makeKey2({ mode: 1, cek, expires }); rec = { mode: "all" }; }
      else {
        const ids = selIds(); if (!ids.length) { $("#scHint").style.display = ""; $("#scBox").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
        if (ids.length > 255) { toast("Максимум 255 эфиров в одном ключе — выберите «Все эфиры»"); return; }
        const miss = ids.filter((id) => !(pub.itemOrder || []).includes(id) || !(pub.items || {})[id] || !(data.etherKeys || {})[id]);
        if (miss.length) { $("#kOut").innerHTML = '<div class="note">Эти эфиры ещё не опубликованы на сайте: ' + esc(miss.map((id) => (data.ethers.find((e) => e.id === id) || {}).title || id).join(", ")) + '. Нажмите «Опубликовать» во вкладке «Публикация», затем сгенерируйте ключ.</div>'; return; }
        key = await V.makeKey2({ mode: 2, expires, entries: ids.map((id) => ({ idx: pub.itemOrder.indexOf(id), ek: V.unb64(data.etherKeys[id]) })) }); rec = { mode: "sel", ids };
      }
      const chk = await V.open(pub, key, "viewer");
      if (!chk.data) { $("#kOut").innerHTML = '<div class="note">Ключ не прошёл самопроверку на опубликованной базе. Опубликуйте изменения и попробуйте снова.</div>'; return; }
      Object.assign(rec, { key, tid: V.peek2(key).tid, label, expires, created: new Date().toISOString().slice(0, 10) });
      const jn = journal(); jn.unshift(rec); saveJournal(jn);
      $("#kOut").innerHTML = keyCard2(rec); bindKC($("#kOut")); renderIssued(); $("#kLabel").value = ""; $("#scHint").style.display = "none";
    } finally { $("#kGen").disabled = false; }
  };
  function renderIssued() {
    const jn = journal(), rev = new Set(access.revoked || []);
    $("#iTable").innerHTML = jn.length ? "<tr><th>Кому</th><th>Доступ</th><th>Выдан</th><th>До</th><th></th></tr>" + jn.map((r, i) => {
      const t = r.mode === "sel" ? scopeTitles({ scope: r.ids }) : [];
      const acc = r.mode === "sel" ? '<span class="tag" style="background:#E9D3A0" title="' + esc(t.join("\n")) + '">' + r.ids.length + " " + plural(r.ids.length, "эфир", "эфира", "эфиров") + "</span><br><small>" + esc(t.slice(0, 2).join(", ") + (t.length > 2 ? " и др." : "")) + "</small>" : '<span class="tag">Все эфиры</span>';
      const st = rev.has(r.tid) ? ' <span class="tag" style="background:#fde2e2">отозван</span>' : r.expires && new Date(r.expires + "T23:59:59") < new Date() ? ' <span class="tag" style="background:#fde2e2">истёк</span>' : "";
      return "<tr><td>" + esc(r.label) + st + "</td><td>" + acc + "</td><td>" + esc(r.created) + "</td><td>" + (r.expires || "∞") + '</td><td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-im="' + i + '">📋 Сообщение</button> <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + esc(link2(r.key)) + '">Открыть ↗</a> ' + (rev.has(r.tid) ? "" : '<button class="btn btn-ghost btn-sm" data-ir="' + i + '" title="Отзыв вступит в силу после «Опубликовать»">Отозвать</button>') + "</td></tr>";
    }).join("") : '<tr><td style="color:var(--muted)">Пока ключей не выдавалось (журнал хранится в этом браузере).</td></tr>';
    $$("#iTable [data-im]").forEach((b) => b.onclick = () => { copy(clientMsg2(journal()[+b.dataset.im])); toast("Сообщение клиенту скопировано"); });
    $$("#iTable [data-ir]").forEach((b) => b.onclick = async () => { const r = journal()[+b.dataset.ir]; if (!confirm("Отозвать ключ «" + r.label + "»? Отзыв заработает после публикации базы.")) return; access.revoked = Array.from(new Set((access.revoked || []).concat(r.tid))); await persist(); renderIssued(); toast("Ключ будет отозван после «Опубликовать»"); });
  }
  $("#kRotate").onclick = async () => {
    if (!confirm("Отозвать ВСЕ клиентские ключи и создать новый общий?")) return;
    access.keys = access.keys.filter((k) => k.role === "admin");
    const key = V.genKey("MM"), entry = await V.wrap(cek, key, { label: $("#rLabel").value || "Общий ключ", role: "viewer", expires: null });
    access.keys.push(entry); const iss = issued(); iss[entry.id] = key; LS("issued", JSON.stringify(iss)); await persist();
    $("#rOut").innerHTML = keyCard(key, entry); bindKC($("#rOut")); renderKeys();
  };
  /* ---------- свои ключи, резервные коды ---------- */
  const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function genRecovery() { const r = crypto.getRandomValues(new Uint8Array(20)); let s = "RC"; for (let i = 0; i < 20; i++) { if (i % 5 === 0) s += "-"; s += ALPH[r[i] % 32]; } return s; }
  function strength(k) {
    const n = V.norm(k), L = n.length; if (!L) return { lvl: -1, text: "" };
    const pool = /^[0-9]+$/.test(n) ? 10 : /^[A-Z]+$/.test(n) ? 26 : 36, uniq = new Set(n).size; let bits = Math.round(Math.min(L, uniq * 3) * Math.log2(pool));
    const weakPat = /^(.)\1+$/.test(n) || "0123456789".includes(n) || "ABCDEFGHIJKLMNOPQRSTUVWXYZ".includes(n) || "QWERTYUIOPASDFGHJKLZXCVBNM".includes(n) || /(PASSWORD|PAROL|ADMIN|MARYAM|MARIAM|PSYENG|QWERTY|12345|MIKAEL)/.test(n);
    if (weakPat) bits = Math.min(bits, 25);
    const lvl = bits < 40 ? 0 : bits < 55 ? 1 : bits < 75 ? 2 : 3, names = ["слабый", "средний", "хороший", "отличный"], col = ["#c0392b", "#b9770e", "#2e7d32", "#1b5e20"];
    return { lvl, bits, weakPat, html: 'Надёжность: <b style="color:' + col[lvl] + '">' + names[lvl] + "</b> (≈" + bits + " бит)" + (weakPat ? " — слишком предсказуемый ключ" : "") + (lvl < 2 ? ". Лучше 12+ знаков, без слов и последовательностей" : "") + ". <span style='opacity:.7'>Регистр и знаки препинания не учитываются.</span>" };
  }
  /* as: "viewer" — свой общий ключ; "admin" — свой мастер-ключ. Возвращает текст ошибки или "" */
  async function keyProblem(cand, as) {
    const n = V.norm(cand); if (n.length < 8) return "Ключ слишком короткий: нужно минимум 8 букв или цифр (знаки препинания и пробелы не считаются).";
    if (V.isKey2(cand) || /^MM2/.test(n)) return "Ключ не должен начинаться с MM2 — так начинаются мгновенные ключи клиентов.";
    const hit = as === "viewer" ? await V.open(access, cand, "admin") : await V.open(access, cand, "viewer");
    if (hit.cek) return as === "viewer" ? "Этот ключ совпадает с мастер-ключом или резервным кодом — выберите другой." : "Этот ключ уже используется (как общий ключ, мастер-ключ или резервный код) — выберите другой.";
    return "";
  }
  function bindCustom(p, as, applyFn) {
    const inp = $("#" + p + "Key"), hint = $("#" + p + "Hint"), msg = $("#" + p + "Msg");
    $("#" + p + "Toggle").onclick = () => { const show = inp.type === "password"; inp.type = show ? "text" : "password"; $("#" + p + "Toggle").textContent = show ? "🙈" : "👁️"; inp.focus(); };
    inp.oninput = () => { const s = strength(inp.value); hint.innerHTML = s.lvl < 0 ? "" : (V.norm(inp.value).length < 8 ? "Нужно минимум 8 знаков (сейчас " + V.norm(inp.value).length + "). " : "") + s.html; };
    $("#" + p + "Apply").onclick = async () => {
      const cand = inp.value.trim(), prob = await keyProblem(cand, as); if (prob) { msg.innerHTML = '<div class="note">' + esc(prob) + "</div>"; return; }
      const s = strength(cand); if (s.lvl === 0 && !confirm("Ключ получился слабым (" + s.bits + " бит). Всё равно применить?")) return;
      if (!confirm(as === "viewer" ? "Установить этот общий ключ? Прежние клиентские ключи (кроме мгновенных MM2) перестанут работать после публикации." : "Установить этот мастер-ключ? Прежний мастер-ключ перестанет работать после публикации. Резервные коды сохранятся.")) return;
      await applyFn(cand); inp.value = ""; hint.textContent = ""; msg.innerHTML = '<div class="note ok">Ключ применён. Нажмите «Опубликовать» (или скачайте access.json), чтобы он заработал на сайте. Эфиры и мгновенные ключи клиентов не затронуты.</div>';
    };
  }
  function renderRecovery() {
    const rc = access.keys.filter((k) => k.recovery);
    $("#rcTable").innerHTML = rc.length ? "<tr><th>Код</th><th>Создан</th><th></th></tr>" + rc.map((k) => "<tr><td>" + esc(k.label) + '</td><td>' + esc(k.created || "") + '</td><td><button class="btn btn-ghost btn-sm" data-rcr="' + k.id + '">Отозвать</button></td></tr>').join("") : '<tr><td style="color:var(--muted)">Резервных кодов пока нет.</td></tr>';
    $$("#rcTable [data-rcr]").forEach((b) => b.onclick = async () => { if (!confirm("Отозвать этот резервный код? Отзыв заработает после публикации.")) return; access.keys = access.keys.filter((k) => k.id !== b.dataset.rcr); await persist(); renderRecovery(); renderKeys(); if (window.MMAdminSync) MMAdminSync.recoveryKeep(access.keys.filter((k) => k.recovery).map((k) => k.kid), sessionStorage.getItem("mm_m") || master); toast("Код отозван — опубликуйте изменения"); });
  }
  function recoveryText(codes) {
    return "РЕЗЕРВНЫЕ КОДЫ ВОССТАНОВЛЕНИЯ — админка сайта Марьям Микаелян\nСоздано: " + new Date().toLocaleString("ru-RU") + "\nАдминка: " + SITE + "admin.html\n\n" + codes.map((c, i) => "Код " + (i + 1) + ":  " + c).join("\n") +
      "\n\nКак пользоваться: откройте адрес админки и вставьте любой код вместо мастер-ключа. Каждый код — полный вход администратора.\nХраните лист отдельно от компьютера (в сейфе, у доверенного человека). Не фотографируйте и не отправляйте в мессенджеры.\nПосле входа по коду задайте новый мастер-ключ.\n";
  }
  function initSecurity() {
    bindCustom("cu", "viewer", async (cand) => {
      access.keys = access.keys.filter((k) => k.role === "admin");
      access.keys.push(await V.wrap(cek, cand, { label: "Общий ключ (свой)", role: "viewer", expires: null })); await persist(); renderKeys();
    });
    bindCustom("mc", "admin", async (cand) => {
      access.keys = access.keys.filter((k) => k.role !== "admin" || k.recovery);
      access.keys.unshift(await V.wrap(cek, cand, { label: "Мастер-ключ (админ)", role: "admin", expires: null }));
      await persist(); const prevAuth = sessionStorage.getItem("mm_m") || master; sessionStorage.setItem("mm_m", cand); master = cand; recoveryLogin = false; $("#recBanner").style.display = "none"; renderKeys();
      if (window.MMAdminSync) MMAdminSync.masterChanged(cand, prevAuth);
    });
    $("#recGo").onclick = () => { $('#tabs [data-p="pub"]').click(); $("#mcKey").scrollIntoView({ behavior: "smooth", block: "center" }); $("#mcKey").focus(); };
    if (recoveryLogin) $("#recBanner").style.display = "";
    renderRecovery();
    $("#rcGen").onclick = async () => {
      if (access.keys.some((k) => k.recovery) && !confirm("Старые резервные коды будут заменены и перестанут работать после публикации. Продолжить?")) return;
      access.keys = access.keys.filter((k) => !k.recovery); const codes = [];
      for (let i = 1; i <= 3; i++) { const code = genRecovery(); codes.push(code); access.keys.push(await V.wrap(cek, code, { label: "Резервный код " + i, role: "admin", recovery: true, expires: null })); }
      await persist(); renderRecovery(); renderKeys();
      if (window.MMAdminSync) MMAdminSync.recoveryCodes(codes, sessionStorage.getItem("mm_m") || master);
      $("#rcOut").innerHTML = '<div class="note" style="background:#fde9c9"><b>Сохраните коды сейчас — повторно они не покажутся.</b></div><div id="rcCodes">' + codes.map((c, i) => '<div class="keybox" style="margin-top:8px;font-size:18px">' + esc(c) + "</div>").join("") + '</div><div class="row" style="margin-top:12px"><button class="btn btn-plum btn-sm" id="rcDl">⬇️ Скачать .txt</button><button class="btn btn-ghost btn-sm" id="rcPrint">🖨 Печать</button></div><div class="note" style="margin-top:12px">Чтобы коды заработали на сайте, <b>опубликуйте изменения</b>: «⬇️ Скачать access.json» и загрузка в GitHub (инструкция выше) или «🚀 Опубликовать на GitHub».</div>';
      const txt = recoveryText(codes);
      $("#rcDl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain;charset=utf-8" })); a.download = "maryam-recovery-codes-" + new Date().toISOString().slice(0, 10) + ".txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
      $("#rcPrint").onclick = () => { const w = window.open("", "_blank"); if (!w) { toast("Разрешите всплывающие окна для печати"); return; } w.document.write('<html><head><meta charset="utf-8"><title>Резервные коды</title></head><body style="font:16px/1.6 sans-serif;padding:30px"><pre style="font:18px/1.7 monospace;white-space:pre-wrap">' + esc(txt) + "</pre></body></html>"); w.document.close(); w.focus(); w.print(); };
    };
    $("#pDl").addEventListener("click", () => { $("#pMsg").innerHTML = '<div class="note ok">Файл скачан. Теперь загрузите его на GitHub: <a target="_blank" rel="noopener" href="https://github.com/' + C.github.owner + "/" + C.github.repo + '/upload/main/data">открыть страницу загрузки</a> → перетащите файл → Commit changes.</div>'; });
  }
  function accessBadge(k) {
    if (k.role === "admin") return "—"; if (!Array.isArray(k.scope)) return '<span class="tag">Все эфиры</span>';
    const t = scopeTitles(k); return '<span class="tag" style="background:#E9D3A0;cursor:help" title="' + esc(t.join("\n")) + '">' + k.scope.length + " " + plural(k.scope.length, "эфир", "эфира", "эфиров") + "</span><br><small>" + esc(t.slice(0, 2).join(", ") + (t.length > 2 ? " и др." : "")) + "</small>";
  }
  /* ---- выбор эфиров для ключа ---- */
  let scMode = "all"; const picked = new Set();
  const selIds = () => data.ethers.filter((e) => picked.has(e.id)).map((e) => e.id);
  function setMode(m) { scMode = m; $("#scBox").style.display = m === "sel" ? "" : "none"; $("#scAll").className = "btn btn-sm " + (m === "all" ? "btn-plum" : "btn-ghost"); $("#scSel").className = "btn btn-sm " + (m === "sel" ? "btn-plum" : "btn-ghost"); $("#scHint").style.display = "none"; }
  function renderScope() {
    const have = new Set(data.ethers.map((e) => e.id)); [...picked].forEach((id) => { if (!have.has(id)) picked.delete(id); });
    $("#scList").innerHTML = data.topics.map((t) => {
      const es = data.ethers.filter((e) => e.topic === t.id).sort((a, b) => (b.date || "").localeCompare(a.date || "")); if (!es.length) return "";
      return '<div style="margin:6px 0 12px"><label style="display:flex;gap:8px;align-items:center;font-size:15px;color:var(--plum);margin:0"><input type="checkbox" data-st="' + t.id + '" style="width:auto;margin:0"> ' + t.icon + " " + esc(t.title) + ' <small style="color:var(--muted);font-weight:500">(' + es.length + ")</small></label>" +
        es.map((e) => '<label style="display:flex;gap:8px;align-items:flex-start;font-weight:500;color:var(--ink);margin:4px 0 0 26px"><input type="checkbox" data-se="' + e.id + '" style="width:auto;margin:3px 0 0"' + (picked.has(e.id) ? " checked" : "") + "> <span>" + esc(e.title) + ' <small style="color:var(--muted)">' + esc(e.date || "") + "</small></span></label>").join("") + "</div>";
    }).join("") || "<p>В базе пока нет эфиров.</p>";
    $$("#scList [data-se]").forEach((c) => c.onchange = () => { c.checked ? picked.add(c.dataset.se) : picked.delete(c.dataset.se); syncScope(); });
    $$("#scList [data-st]").forEach((c) => c.onchange = () => { data.ethers.filter((e) => e.topic === c.dataset.st).forEach((e) => c.checked ? picked.add(e.id) : picked.delete(e.id)); $$("#scList [data-se]").forEach((x) => x.checked = picked.has(x.dataset.se)); syncScope(); });
    syncScope();
  }
  function syncScope() {
    $("#scCount").textContent = "Выбрано: " + picked.size + " из " + data.ethers.length; if (picked.size) $("#scHint").style.display = "none";
    $$("#scList [data-st]").forEach((c) => { const es = data.ethers.filter((e) => e.topic === c.dataset.st), n = es.filter((e) => picked.has(e.id)).length; c.checked = n === es.length; c.indeterminate = n > 0 && n < es.length; });
  }
  $("#scAll").onclick = () => setMode("all"); $("#scSel").onclick = () => setMode("sel");
  $("#scPickAll").onclick = () => { data.ethers.forEach((e) => picked.add(e.id)); renderScope(); };
  $("#scNone").onclick = () => { picked.clear(); renderScope(); };
  function renderKeys() {
    const iss = issued();
    $("#kTable").innerHTML = "<tr><th>Метка</th><th>Роль</th><th>Доступ</th><th>Выдан</th><th>До</th><th>Ключ</th><th></th></tr>" + access.keys.map((k) => {
      const st = V.isExpired(k) ? '<span class="tag" style="background:#fde2e2">истёк</span>' : "";
      return "<tr><td>" + esc(k.label) + " " + st + "</td><td>" + (k.recovery ? "🛟 резерв" : k.role === "admin" ? "👑 админ" : "клиент") + "</td><td>" + accessBadge(k) + "</td><td>" + esc(k.created || "") + "</td><td>" + (k.expires || "∞") + '</td><td class="mono">' + (iss[k.id] ? esc(iss[k.id]) + ' <a href="#" data-c="' + k.id + '">📋</a>' : "—") + "</td><td>" + (k.role === "admin" ? "" : '<button class="btn btn-ghost btn-sm" data-r="' + k.id + '">Отозвать</button>') + "</td></tr>";
    }).join("");
    $$("#kTable [data-r]").forEach((b) => b.onclick = async () => { if (!confirm("Отозвать ключ?")) return; access.keys = access.keys.filter((k) => k.id !== b.dataset.r); await persist(); renderKeys(); toast("Ключ отозван — опубликуйте изменения"); });
    $$("#kTable [data-c]").forEach((a) => a.onclick = (e) => { e.preventDefault(); const k = access.keys.find((x) => x.id === a.dataset.c); copy(clientMsg(iss[k.id], k)); toast("Сообщение клиенту скопировано"); });
  }

  /* ---------- эфиры ---------- */
  function renderEthers() {
    const opts = data.topics.map((t) => '<option value="' + t.id + '">' + t.icon + " " + esc(t.title) + "</option>").join("");
    const curTopic = $("#eTopic").value;
    $("#eTopic").innerHTML = opts + '<option value="__new__">➕ Своя новая тема…</option>'; if (curTopic && curTopic !== "__new__") $("#eTopic").value = curTopic;
    $("#eCount").textContent = "(" + data.ethers.length + ")";
    const curFilter = $("#eFilter").value;
    $("#eFilter").innerHTML = '<option value="">Все темы</option>' + opts; $("#eFilter").value = curFilter;
    $("#topicList").innerHTML = data.topics.map((t) => '<span class="tag">' + t.icon + " " + esc(t.title) + " (" + data.ethers.filter((e) => e.topic === t.id).length + ")</span>").join("");
    const f = $("#eFilter").value, T = Object.fromEntries(data.topics.map((t) => [t.id, t]));
    $("#eTable").innerHTML = "<tr><th>Дата</th><th>Эфир</th><th>Видео</th><th></th></tr>" + data.ethers.filter((e) => !f || e.topic === f).sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((e) =>
      "<tr><td>" + esc(e.date) + "</td><td><b>" + esc(e.title) + "</b><br><small>" + (T[e.topic] ? T[e.topic].icon + " " + esc(T[e.topic].title) : "") + "</small></td><td>" + (e.video && e.video.src ? "✅" : "⏳") + (e.hidden ? ' <span class="tag" style="background:#ece7f0;white-space:nowrap">🙈 Скрыт</span>' : "") + '</td><td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-ed="' + e.id + '">✏️</button> <button class="btn btn-ghost btn-sm" data-hide="' + e.id + '" title="' + (e.hidden ? "Показать эфир в базе" : "Скрыть эфир в базе") + '">' + (e.hidden ? "🙈" : "👁") + '</button> <button class="btn btn-ghost btn-sm" data-del="' + e.id + '">🗑</button></td></tr>').join("");
    $$("#eTable [data-ed]").forEach((b) => b.onclick = () => editEther(b.dataset.ed));
    $$("#eTable [data-ed]").forEach((b) => { b.textContent = "✏️ Править"; });
    $$("#eTable [data-del]").forEach((b) => { b.textContent = "🗑"; b.title = "Удалить"; });
    $$("#eTable [data-hide]").forEach((b) => b.onclick = async () => { const e = data.ethers.find((x) => x.id === b.dataset.hide); if (!e) return; e.hidden = !e.hidden; await persist(); renderEthers(); toast(e.hidden ? "Эфир скрыт в базе — опубликуйте изменения" : "Эфир снова виден в базе — опубликуйте изменения"); });
    $$("#eTable [data-del]").forEach((b) => b.onclick = async () => { if (!confirm("Удалить эфир из базы?")) return; data.ethers = data.ethers.filter((e) => e.id !== b.dataset.del); await persist(); renderEthers(); });
    fillEtherSelect(); renderScope(); renderKeys();
  }
  $("#eFilter").onchange = renderEthers;
  function editEther(id) {
    const e = data.ethers.find((x) => x.id === id), F = $("#eForm");
    F.id.value = e.id; F.title.value = e.title; F.topic.value = e.topic; F.date.value = e.date || ""; F.src.value = (e.video && e.video.src) || ""; F.summary.value = e.summary || ""; if (F.hidden) F.hidden.checked = !!e.hidden;
    F.points.value = (e.points || []).join("\n"); F.timecodes.value = (e.timecodes || []).map((t) => t.t + " " + t.label).join("\n"); F.materials.value = (e.materials || []).map((m) => m.title + " | " + m.url).join("\n");
    $("#eFormTitle").textContent = "✏️ Редактирование эфира"; $("#eSave").textContent = "💾 Сохранить изменения"; $("#eTopicNew").style.display = "none"; $("#eSrcKind").textContent = srcKind(F.src.value); F.scrollIntoView({ behavior: "smooth" });
  }
  $("#eNew").onclick = () => { $("#eForm").reset(); $("#eForm").id.value = ""; $("#eFormTitle").textContent = "Новый эфир"; if ($("#eForm").hidden) $("#eForm").hidden.checked = false; $("#eTopicNew").style.display = "none"; $("#eSrcKind").textContent = ""; $("#eSave").textContent = "💾 Сохранить эфир"; };
  $("#eAddTop").onclick = () => { $("#eNew").click(); const f = $("#eForm"); f.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => f.title.focus({ preventScroll: true }), 350); };
  $("#eTopic").onchange = () => { const n = $("#eTopic").value === "__new__"; $("#eTopicNew").style.display = n ? "" : "none"; if (n) $("#eTopicNew").focus(); };
  function srcKind(v) {
    v = (v || "").trim(); if (!v) return "";
    if (/teleboss\.ru\/play\//.test(v)) return "✅ Teleboss — запись откроется во встроенном плеере 16:9 прямо в базе.";
    if (/teleboss\.ru/.test(v)) return "⚠️ Это ссылка Teleboss, но не на запись. Нужна ссылка вида https://a.teleboss.ru/play/…";
    if (/(youtube\.com|youtu\.be)/.test(v)) return "✅ YouTube — встроенный плеер 16:9.";
    if (/\.(mp4|webm|m4v|mov)(\?|$)/i.test(v) || /\/v\/[a-z0-9]{12,}\//i.test(v) || /^assets\//.test(v) || /^videos\//.test(v)) return "✅ Видеофайл — фирменный плеер.";
    if (/^(vk\.com|.*rutube\.ru|.*kinescope\.io|drive\.google\.com)/.test(v)) return "✅ Ссылка поддерживается — встроенный плеер.";
    if (/^https?:\/\//.test(v)) return "ℹ️ Ссылка будет открыта во встроенном окне. Если сайт запрещает встраивание, под плеером есть ссылка «Смотреть в новом окне».";
    return "⚠️ Похоже, это не ссылка. Вставьте адрес, начинающийся с https://";
  }
  $("#eForm").src.addEventListener("input", (e) => { $("#eSrcKind").textContent = srcKind(e.target.value); });
  $("#eForm").onsubmit = async (ev) => {
    ev.preventDefault(); const F = ev.target, lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
    let topicId = F.topic.value;
    if (topicId === "__new__") {
      const nt = $("#eTopicNew").value.trim(); if (!nt) { toast("Впишите название новой темы"); $("#eTopicNew").focus(); return; }
      const ex = data.topics.find((t) => t.title.toLowerCase() === nt.toLowerCase());
      if (ex) topicId = ex.id; else { topicId = "t" + Date.now().toString(36); data.topics.push({ id: topicId, icon: "🌙", title: nt }); }
    }
    const obj = { id: F.id.value || "e" + Date.now().toString(36), title: F.title.value.trim(), topic: topicId, date: F.date.value, video: { type: F.src.value ? "url" : "", src: F.src.value.trim() }, summary: F.summary.value.trim(), points: lines(F.points.value),
      timecodes: lines(F.timecodes.value).map((l) => { const m = l.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*[-—–]?\s*(.*)$/); return m ? { t: m[1], label: m[2] } : null; }).filter(Boolean),
      hidden: !!(F.hidden && F.hidden.checked), materials: lines(F.materials.value).map((l) => { const [t, u] = l.split("|").map((x) => x.trim()); return u ? { title: t, url: u } : null; }).filter(Boolean) };
    const i = data.ethers.findIndex((e) => e.id === obj.id); if (i >= 0) data.ethers[i] = obj; else data.ethers.push(obj);
    await persist(); renderEthers(); $("#eNew").click(); toast("Эфир сохранён. Чтобы он появился на сайте, опубликуйте изменения во вкладке «🚀 Публикация и настройки»");
  };
  $("#tAdd").onclick = async () => { const t = $("#tTitle").value.trim(); if (!t) return; data.topics.push({ id: "t" + Date.now().toString(36), icon: $("#tIcon").value || "🌙", title: t }); $("#tTitle").value = ""; await persist(); renderEthers(); };

  /* ---------- контент-план ---------- */
  function renderPlan() {
    const P = K.plan(), D = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    let lastW = 0;
    $("#planTable").innerHTML = "<tr><th>Дата</th><th>Рубрика</th><th>Тема недели</th><th></th></tr>" + P.map((p, i) => {
      let h = ""; if (p.week !== lastW) { lastW = p.week; h = '<tr><td colspan="4" style="background:#F6DDE1;font-weight:700">Неделя ' + p.week + " — " + esc(p.theme) + "</td></tr>"; }
      const d = new Date(p.date + "T12:00");
      return h + "<tr><td>" + D[d.getDay()] + " " + d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) + "</td><td>" + esc(p.rubric) + (p.note ? '<br><small style="color:var(--violet)">' + esc(p.note) + "</small>" : "") + "</td><td>" + esc(K.topics[p.topic].title) + '</td><td><button class="btn btn-ghost btn-sm" data-pl="' + i + '">Пост →</button></td></tr>';
    }).join("");
    $$("#planTable [data-pl]").forEach((b) => b.onclick = () => { const p = P[+b.dataset.pl]; $("#gFormat").value = p.format; $("#gTopic").value = p.topic; gSeed = p.seed; gen(); $('#tabs [data-p="gen"]').click(); gPlanDate = p.date; });
  }

  /* ---------- генератор ---------- */
  let gSeed = 0, gPlanDate = "";
  function fillEtherSelect() { if (!$("#gEther")) return; $("#gEther").innerHTML = '<option value="">— без привязки —</option>' + data.ethers.map((e) => '<option value="' + e.id + '">' + esc(e.title) + "</option>").join(""); }
  function initGen() {
    $("#gFormat").innerHTML = Object.entries(K.formats).map(([k, v]) => '<option value="' + k + '">' + v + "</option>").join("");
    $("#gTopic").innerHTML = Object.entries(K.topics).map(([k, v]) => '<option value="' + k + '">' + v.emoji + " " + v.title + "</option>").join("");
    fillEtherSelect();
    $("#gEther").onchange = () => { const e = data.ethers.find((x) => x.id === $("#gEther").value); if (e && K.topics[e.topic]) $("#gTopic").value = e.topic; };
    $("#gGo").onclick = gen; $("#gAgain").onclick = () => { gSeed++; gen(); };
    $("#gCopy").onclick = () => { copy($("#gOut").value); toast("Пост скопирован"); };
    $("#gSend").onclick = async () => {
      const tok = LS("tok"), chat = LS("chat") || "@Maryam_PsyEng"; if (!tok) { $("#gMsg").innerHTML = '<div class="note">Укажите Bot Token во вкладке «Публикация и настройки». Бот должен быть администратором канала.</div>'; return; }
      if (!confirm("Опубликовать пост в " + chat + "?")) return;
      const r = await fetch("https://api.telegram.org/bot" + tok + "/sendMessage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: $("#gOut").value, disable_web_page_preview: false }) }).then((x) => x.json()).catch((e) => ({ ok: false, description: String(e) }));
      $("#gMsg").innerHTML = '<div class="note ' + (r.ok ? "ok" : "") + '">' + (r.ok ? "✅ Опубликовано в канале" : "Ошибка: " + esc(r.description)) + "</div>";
    };
    $("#gQueue").onclick = () => { const q = queue(); const when = (gPlanDate || new Date().toISOString().slice(0, 10)) + "T19:00:00+03:00"; q.push({ id: "p" + Date.now().toString(36), publish_at: when, text: $("#gOut").value, approved: false }); LS("queue", JSON.stringify(q)); renderQueue(); toast("Добавлено в очередь (одобрите галочкой)"); };
    gen();
  }
  function gen() { const e = data.ethers.find((x) => x.id === $("#gEther").value); $("#gOut").value = K.generate({ format: $("#gFormat").value, topic: $("#gTopic").value, ether: e, when: $("#gWhen").value, cta: $("#gCta").checked, seed: gSeed }); }
  function queue() { return JSON.parse(LS("queue") || "[]"); }
  function renderQueue() {
    const q = queue();
    $("#qList").innerHTML = q.length ? "<table>" + q.map((p, i) => '<tr><td style="white-space:nowrap"><input type="datetime-local" data-qt="' + i + '" value="' + p.publish_at.slice(0, 16) + '" style="margin:0"></td><td><small>' + esc(p.text.slice(0, 140)) + '…</small></td><td><label style="white-space:nowrap"><input type="checkbox" data-qa="' + i + '"' + (p.approved ? " checked" : "") + ' style="width:auto;margin:0"> одобрен</label></td><td><button class="btn btn-ghost btn-sm" data-qd="' + i + '">🗑</button></td></tr>').join("") + "</table>" : "<p>Очередь пуста.</p>";
    const save = (q2) => { LS("queue", JSON.stringify(q2)); renderQueue(); };
    $$("[data-qa]").forEach((c) => c.onchange = () => { const q2 = queue(); q2[+c.dataset.qa].approved = c.checked; save(q2); });
    $$("[data-qt]").forEach((c) => c.onchange = () => { const q2 = queue(); q2[+c.dataset.qt].publish_at = c.value + ":00+03:00"; save(q2); });
    $$("[data-qd]").forEach((c) => c.onclick = () => { const q2 = queue(); q2.splice(+c.dataset.qd, 1); save(q2); });
  }
  const dl = (name, text) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; a.click(); };
  $("#qDl").onclick = () => dl("queue.json", JSON.stringify(queue(), null, 1));
  $("#qPub").onclick = async () => { try { await ghPut("content/queue.json", JSON.stringify(queue(), null, 1), "Очередь постов из админки"); toast("Очередь опубликована"); } catch (e) { alert(e.message); } };

  /* ---------- Stories ---------- */
  function initStories() {
    $("#sTpl").innerHTML = Object.entries(S.templates).map(([k, v]) => '<option value="' + k + '">' + v.label + "</option>").join("");
    const load = () => { const t = S.templates[$("#sTpl").value]; $("#sKicker").value = t.kicker; $("#sTitle").value = t.title; $("#sText").value = t.text; $("#sFooter").value = t.footer; $("#sTheme").value = t.theme; drawStory(); };
    $("#sTpl").onchange = load; ["sKicker", "sTitle", "sText", "sFooter", "sTheme"].forEach((id) => $("#" + id).addEventListener("input", drawStory));
    $("#sTheme").onchange = drawStory;
    $("#sDl").onclick = () => S.download($("#sCanvas"), "story-" + $("#sTpl").value + ".png");
    $("#sQuote").onclick = () => { $("#sTpl").value = "quote"; load(); $("#sText").value = K.quotes[Math.floor(Math.random() * K.quotes.length)]; drawStory(); };
    $("#sSend").onclick = async () => { const tok = LS("tok"), chat = LS("chat") || "@Maryam_PsyEng"; if (!tok) return alert("Укажите Bot Token в настройках"); if (!confirm("Отправить картинку в " + chat + "?")) return;
      $("#sCanvas").toBlob(async (b) => { const fd = new FormData(); fd.append("chat_id", chat); fd.append("photo", b, "story.png"); const r = await fetch("https://api.telegram.org/bot" + tok + "/sendPhoto", { method: "POST", body: fd }).then((x) => x.json()); toast(r.ok ? "Отправлено" : "Ошибка: " + r.description); }); };
    load();
  }
  let drawT; function drawStory() { clearTimeout(drawT); drawT = setTimeout(() => S.draw($("#sCanvas"), { kicker: $("#sKicker").value, title: $("#sTitle").value, text: $("#sText").value, footer: $("#sFooter").value, theme: $("#sTheme").value }), 60); }

  /* ---------- видео ---------- */
  function initVideo() { const upd = () => { $("#vCmd").textContent = "./scripts/process_video.sh \"" + $("#vIn").value + "\" \"ready/" + $("#vIn").value.split("/").pop().replace(/\.\w+$/, "") + "_MM.mp4\" --start " + $("#vS").value + " --end " + $("#vE").value; }; ["vIn", "vS", "vE"].forEach((i) => $("#" + i).oninput = upd); upd(); }

  /* ---------- публикация ---------- */
  async function ghPut(path, text, msg) {
    const tok = LS("gh"); if (!tok) throw new Error("Укажите GitHub токен в настройках");
    const url = "https://api.github.com/repos/" + C.github.owner + "/" + C.github.repo + "/contents/" + path, h = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    const cur = await fetch(url + "?ref=" + C.github.branch, { headers: h }); const sha = cur.ok ? (await cur.json()).sha : undefined;
    const b64 = btoa(unescape(encodeURIComponent(text)));
    const r = await fetch(url, { method: "PUT", headers: h, body: JSON.stringify({ message: msg, content: b64, sha, branch: C.github.branch }) });
    if (!r.ok) throw new Error("GitHub: " + r.status + " " + (await r.text()).slice(0, 200)); return r.json();
  }
  /* ---------- хранилище видео (Cloudflare R2 через bot/video-worker.js) ---------- */
  const vcfg = () => ({ url: (LS("vurl") || "").replace(/\/+$/, ""), key: LS("vkey") });
  const fmtMB = (b) => (b / 1048576).toFixed(b > 1e8 ? 0 : 1) + " МБ";
  let upAbort = null;
  function storeBanner() { const c = vcfg(); $("#upNoCfg").style.display = c.url && c.key ? "none" : ""; }
  async function vfetch(path, opt) { const c = vcfg(); opt = opt || {}; opt.headers = Object.assign({ "X-Upload-Secret": c.key }, opt.headers || {}); const r = await fetch(c.url + path, opt); return r; }
  function xhrPut(url, body, headers, onProg, signal) {
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open("PUT", url); Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
      x.upload.onprogress = (e) => e.lengthComputable && onProg(e.loaded);
      x.onload = () => x.status >= 200 && x.status < 300 ? res(JSON.parse(x.responseText || "{}")) : rej(new Error("HTTP " + x.status + " " + (x.responseText || "").slice(0, 120)));
      x.onerror = () => rej(new Error("сеть")); x.onabort = () => rej(new Error("отменено"));
      if (signal) signal.addEventListener("abort", () => x.abort()); x.send(body);
    });
  }
  async function uploadFile(file) {
    const c = vcfg(), CH = 25 * 1048576, SMALL = 40 * 1048576, ac = new AbortController(); upAbort = ac;
    const H = { "X-Upload-Secret": c.key }, ct = file.type && file.type.startsWith("video/") ? file.type : "video/mp4";
    $("#upProg").style.display = ""; $("#upDone").innerHTML = ""; $("#eUpload").disabled = true;
    const prog = (loaded, status) => { const p = Math.min(100, Math.round(loaded / file.size * 100)); $("#upBar").style.width = p + "%"; $("#upTxt").textContent = p + "% • " + fmtMB(Math.min(loaded, file.size)) + " из " + fmtMB(file.size) + (status ? " • " + status : ""); };
    try {
      let out;
      if (file.size <= SMALL) {
        prog(0, "загрузка…"); out = await xhrPut(c.url + "/upload?name=" + encodeURIComponent(file.name), file, Object.assign({ "Content-Type": ct }, H), (l) => prog(l, "загрузка…"), ac.signal);
      } else {
        const cr = await vfetch("/mp/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, contentType: ct }), signal: ac.signal }); if (!cr.ok) throw new Error("create: HTTP " + cr.status);
        const { uploadId, key } = await cr.json(), parts = [], total = Math.ceil(file.size / CH); let done = 0;
        try {
          for (let n = 1; n <= total; n++) {
            const blob = file.slice((n - 1) * CH, Math.min(file.size, n * CH)); let part, tries = 0;
            while (true) { try { part = await xhrPut(c.url + "/mp/part?uploadId=" + encodeURIComponent(uploadId) + "&key=" + encodeURIComponent(key) + "&partNumber=" + n, blob, H, (l) => prog(done + l, "часть " + n + " из " + total), ac.signal); break; }
              catch (e) { if (ac.signal.aborted || ++tries >= 3) throw e; prog(done, "повтор части " + n + "…"); await new Promise((r) => setTimeout(r, 1500 * tries)); } }
            parts.push({ partNumber: part.partNumber, etag: part.etag }); done += blob.size; prog(done, "часть " + n + " из " + total);
          }
          prog(file.size, "склеиваем файл…");
          const cm = await vfetch("/mp/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uploadId, key, parts }) }); if (!cm.ok) throw new Error("complete: HTTP " + cm.status); out = await cm.json();
        } catch (e) { try { await vfetch("/mp/abort", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uploadId, key }) }); } catch (_) {} throw e; }
      }
      prog(file.size, "готово"); $("#eForm").src.value = out.url; if (!$("#eForm").title.value) $("#eForm").title.value = file.name.replace(/\.[^.]+$/, "");
      $("#upDone").innerHTML = '<div class="note ok" style="margin-top:10px">✅ Видео загружено и привязано к эфиру — нажмите «Сохранить» ниже.</div><video src="' + esc(out.url) + '" controls playsinline preload="metadata" style="width:100%;margin-top:10px;border-radius:12px;background:#000;max-height:260px"></video>';
      listVideos();
    } catch (e) { $("#upTxt").textContent = "Ошибка: " + e.message; $("#upDone").innerHTML = '<div class="note" style="margin-top:10px">Не удалось загрузить: ' + esc(e.message) + ". Проверьте подключение во вкладке «Публикация и настройки».</div>"; }
    finally { $("#eUpload").disabled = false; upAbort = null; }
  }
  async function listVideos() {
    const c = vcfg(); if (!c.url || !c.key) { $("#vlMsg").innerHTML = '<div class="note">Хранилище не подключено — настройте его во вкладке «Публикация и настройки».</div>'; $("#vlTable").innerHTML = ""; return; }
    $("#vlMsg").textContent = "Загружаем список…";
    try {
      const r = await vfetch("/list"); if (r.status === 401) throw new Error("неверный секрет"); if (!r.ok) throw new Error("HTTP " + r.status); const items = await r.json();
      $("#vlMsg").textContent = items.length ? "" : "Пока ничего не загружено.";
      $("#vlTable").innerHTML = items.length ? "<tr><th>Файл</th><th>Размер</th><th>Загружен</th><th></th></tr>" + items.map((v) => "<tr><td>" + esc(v.name) + '<br><small class="mono" style="color:var(--muted)">' + esc(v.key) + "</small></td><td>" + fmtMB(v.size) + "</td><td>" + new Date(v.uploaded).toLocaleDateString("ru-RU") + '</td><td style="white-space:nowrap"><button type="button" class="btn btn-ghost btn-sm" data-vs="' + esc(v.url) + '">Выбрать для эфира</button> <button type="button" class="btn btn-ghost btn-sm" data-vd="' + esc(v.key) + '">🗑 Удалить</button></td></tr>').join("") : "";
      $$("#vlTable [data-vs]").forEach((b) => b.onclick = () => { $("#eForm").src.value = b.dataset.vs; $("#eForm").scrollIntoView({ behavior: "smooth" }); toast("Ссылка подставлена в форму эфира — нажмите «Сохранить»"); });
      $$("#vlTable [data-vd]").forEach((b) => b.onclick = async () => { if (!confirm("Удалить видеофайл из хранилища? Эфиры, привязанные к нему, перестанут воспроизводиться.")) return; const r2 = await vfetch("/v/" + b.dataset.vd.split("/").map(encodeURIComponent).join("/"), { method: "DELETE" }); toast(r2.ok ? "Файл удалён" : "Ошибка удаления: HTTP " + r2.status); listVideos(); });
    } catch (e) { $("#vlMsg").innerHTML = '<div class="note">Не удалось получить список: ' + esc(e.message) + "</div>"; }
  }
  function initStore() {
    $("#sVidUrl").value = LS("vurl"); $("#sVidKey").value = LS("vkey"); storeBanner();
    $("#sVidToggle").onclick = () => { const i = $("#sVidKey"); i.type = i.type === "password" ? "text" : "password"; };
    $("#sVidSave").onclick = () => { LS("vurl", $("#sVidUrl").value.trim().replace(/\/+$/, "")); LS("vkey", $("#sVidKey").value.trim()); storeBanner(); toast("Сохранено в этом браузере"); };
    $("#sVidTest").onclick = async () => {
      const url = $("#sVidUrl").value.trim().replace(/\/+$/, ""), key = $("#sVidKey").value.trim(), m = $("#sVidMsg"); if (!url) { m.innerHTML = '<div class="note">Введите URL воркера.</div>'; return; }
      m.textContent = "Проверяем…";
      try { const r = await fetch(url + "/health", { headers: { "X-Upload-Secret": key } }); const j = await r.json();
        m.innerHTML = !j.hasBucket ? '<div class="note">Воркер отвечает, но не привязан R2-бакет VIDEOS (шаг 3 инструкции).</div>' : j.authOk === false ? '<div class="note">Воркер найден, но секрет неверный.</div>' : '<div class="note ok">✅ Подключено: воркер и бакет работают, секрет верный.</div>';
      } catch (e) { m.innerHTML = '<div class="note">Ошибка сети: не удалось связаться с воркером. Проверьте адрес.</div>'; }
    };
    $("#upCfg").onclick = () => { $('#tabs [data-p="pub"]').click(); $("#vidCfgCard").scrollIntoView({ behavior: "smooth" }); };
    $("#eUpload").onclick = () => { const f = $("#eFile").files[0]; const c = vcfg(); if (!c.url || !c.key) { storeBanner(); toast("Сначала подключите хранилище R2"); return; } if (!f) { toast("Выберите видеофайл"); return; } uploadFile(f); };
    $("#upCancel").onclick = () => { if (upAbort) upAbort.abort(); };
    $("#vlRefresh").onclick = listVideos;
    $('#tabs [data-p="ethers"]').addEventListener("click", () => { storeBanner(); if (vcfg().url && !$("#vlTable").innerHTML) listVideos(); });
  }
  function initPub() {
    $("#sGh").value = LS("gh"); $("#sTok").value = LS("tok"); $("#sChat").value = LS("chat") || "@Maryam_PsyEng"; $("#sMe").value = LS("me");
    $("#sSave").onclick = () => { LS("gh", $("#sGh").value.trim()); LS("tok", $("#sTok").value.trim()); LS("chat", $("#sChat").value.trim()); LS("me", $("#sMe").value.trim()); toast("Сохранено в этом браузере"); };
    $("#sTest").onclick = async () => { const r = await fetch("https://api.telegram.org/bot" + LS("tok") + "/sendMessage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: LS("me"), text: "🔔 Тест уведомлений с сайта Марьям Микаелян" }) }).then((x) => x.json()).catch((e) => ({ description: String(e) })); $("#sMsg").innerHTML = '<div class="note ' + (r.ok ? "ok" : "") + '">' + (r.ok ? "Работает ✅" : "Ошибка: " + esc(r.description || "")) + "</div>"; };
    $("#pDl").onclick = () => dl("access.json", JSON.stringify(access, null, 1));
    $("#pPub").onclick = async () => { $("#pMsg").textContent = "Публикуем…"; try { await ghPut("data/access.json", JSON.stringify(access, null, 1), "Обновление базы эфиров/ключей из админки"); localStorage.removeItem("mm_dirty"); localStorage.removeItem("mm_draft"); dirty(false); $("#pMsg").innerHTML = '<div class="note ok">Опубликовано ✅ Сайт обновится через 1–2 минуты.</div>'; } catch (e) { $("#pMsg").innerHTML = '<div class="note">' + esc(e.message) + "</div>"; } };
    $("#mRotate").onclick = async () => { if (!confirm("Создать новый мастер-ключ? Старый перестанет работать после публикации.")) return; const key = V.genKey("MASTER"); access.keys = access.keys.filter((k) => k.role !== "admin" || k.recovery); access.keys.unshift(await V.wrap(cek, key, { label: "Мастер-ключ (админ)", role: "admin", expires: null })); await persist(); const prevAuth = sessionStorage.getItem("mm_m") || master; sessionStorage.setItem("mm_m", key); master = key; recoveryLogin = false; $("#recBanner").style.display = "none"; if (window.MMAdminSync) MMAdminSync.masterChanged(key, prevAuth); $("#mOut").innerHTML = '<div class="keybox" style="margin-top:12px">' + key + '</div><p class="note">Сохраните ключ и нажмите «Опубликовать».</p>'; renderKeys(); };
  }
})();
