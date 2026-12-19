/* Главная: тарифы, темы, запись, оформление заказа */
window.App = (function () {
  const { C, toast, notify, price, esc, orderId, copy } = window.MM;
  const $ = (s) => document.querySelector(s);
  document.getElementById("yr").textContent = new Date().getFullYear();
  if (C.contacts.maxUrl) $("#maxLink").href = C.contacts.maxUrl; else $("#maxLink").remove();
  if ($("#ytLink")) { if (C.contacts.youtubeUrl) $("#ytLink").href = C.contacts.youtubeUrl; else $("#ytLink").remove(); }

  /* темы */
  function renderTopics() {
  $("#topics").innerHTML = C.topics.filter((t) => !t.hidden).map((t) => '<div class="card topic"><div class="row" style="align-items:center"><span class="ico" style="flex:0;margin:0">' + t.icon + '</span><span class="lock">🔒 по ключу</span></div><h3>' + esc(t.title) + '</h3><p>' + esc(t.text) + '</p></div>').join("");
  }
  renderTopics();

  /* тарифы */
  function planCard(p) {
    const pr = price(p.price);
    return '<div class="card plan' + (p.hot ? " hot" : "") + '"><h3>' + esc(p.title) + '</h3><div class="price' + (p.price ? "" : " tbd") + '">' + esc(pr) + '</div><small style="color:var(--muted)">' + esc(p.period) + '</small><ul>' + p.features.map((f) => "<li>" + esc(f) + "</li>").join("") + '</ul><button class="btn ' + (p.hot ? "btn-gold" : "btn-plum") + '" onclick="App.order(\'' + p.id + '\')">' + (p.group === "base" ? "Получить доступ" : "Выбрать") + "</button></div>";
  }
  $("#plans-base").innerHTML = C.plans.filter((p) => p.group === "base").map(planCard).join("");
  $("#plans-consult").innerHTML = C.plans.filter((p) => p.group === "consult").map(planCard).join("");
  $("#bookPlan").innerHTML = C.plans.filter((p) => p.group === "consult").map((p) => '<option value="' + p.id + '">' + esc(p.title) + " — " + esc(price(p.price)) + "</option>").join("");

  /* живые цены из бота (если сохранены); при любой ошибке остаются цены из config.js */
  function renderPlans() {
    $("#plans-base").innerHTML = C.plans.filter((p) => p.group === "base" && !p.hidden).map(planCard).join("");
    $("#plans-consult").innerHTML = C.plans.filter((p) => p.group === "consult" && !p.hidden).map(planCard).join("");
    const sel = $("#bookPlan"), prev = sel.value;
    sel.innerHTML = C.plans.filter((p) => p.group === "consult" && !p.hidden).map((p) => '<option value="' + p.id + '">' + esc(p.title) + " — " + esc(price(p.price)) + "</option>").join("");
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }
  (function loadLivePrices() {
    const ep = (C.notifyEndpoint || "").replace(/\/$/, "");
    if (!ep || !window.fetch) return;
    const ctrl = window.AbortController ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    fetch(ep + "/api/prices", { cache: "no-store", signal: ctrl ? ctrl.signal : undefined }).then((r) => r.ok ? r.json() : null).then((j) => {
      if (timer) clearTimeout(timer);
      if (!j || !j.prices || !Object.keys(j.prices).length) return;
      C.plans.forEach((p) => {
        const e = j.prices[p.id];
        if (!e) return;
        if (typeof e.price === "string") p.price = e.price;
        if (e.title) p.title = e.title;
        if (typeof e.period === "string" && e.period) p.period = e.period;
        if (typeof e.hidden === "boolean") p.hidden = e.hidden;
      });
      renderPlans();
    }).catch(() => { if (timer) clearTimeout(timer); });
  })();

  /* ---------- оформление заказа: тариф → оплата → уведомление → ключ ---------- */
  let cur = null;
  const modal = $("#orderModal");
  function setStep(n) { modal.querySelectorAll(".path span").forEach((s, i) => s.classList.toggle("on", i < n)); }
  function order(id) {
    cur = { plan: C.plans.find((p) => p.id === id), id: orderId() };
    setStep(1);
    $("#orderBody").innerHTML = '<span class="eyebrow">Шаг 1 из 3 • заявка</span><h3>' + esc(cur.plan.title) + '</h3><div class="price' + (cur.plan.price ? "" : " tbd") + '">' + esc(price(cur.plan.price)) + '</div>' +
      '<form id="of"><label>Ваше имя</label><input name="name" required><label>Telegram (@username) или телефон</label><input name="contact" required placeholder="@username — сюда придёт ключ">' +
      (cur.plan.id === "base-topic" ? '<label>Тема</label><select name="topic">' + C.topics.filter((t) => !t.hidden).map((t) => "<option>" + esc(t.title) + "</option>").join("") + "</select>" : "") +
      '<button class="btn btn-gold" style="width:100%">Перейти к оплате →</button></form>';
    modal.classList.add("open");
    $("#of").onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); cur.name = f.get("name"); cur.contact = f.get("contact"); cur.topic = f.get("topic") || ""; payStep(); };
  }
  function payStep() {
    setStep(2);
    const P = C.payment, link = C.paymentLinks[cur.plan.id];
    let html = '<span class="eyebrow">Шаг 2 из 3 • оплата</span><h3>Оплата: ' + esc(price(cur.plan.price)) + '</h3><p>Номер заявки: <b>' + cur.id + "</b> — укажите его в комментарии к переводу.</p>";
    if (link) html += '<a class="btn btn-gold" style="width:100%;margin-bottom:12px" target="_blank" href="' + esc(link) + '">💳 Оплатить онлайн</a>';
    if (P.kaspiPhone) html += '<div class="card" style="padding:16px;margin-bottom:10px"><b>Kaspi перевод</b><br><span class="mono" style="font-size:18px">' + esc(P.kaspiPhone) + "</span> " + esc(P.kaspiName) + ' <button class="btn btn-ghost btn-sm" onclick="MM.copy(\'' + esc(P.kaspiPhone) + '\');MM.toast(\'Скопировано\')">Копировать</button></div>';
    if (P.cardRu) html += '<div class="card" style="padding:16px;margin-bottom:10px"><b>Карта / СБП</b><br><span class="mono">' + esc(P.cardRu) + "</span></div>";
    if (!link && !P.kaspiPhone && !P.cardRu) html += '<div class="note">Реквизиты для оплаты Марьям пришлёт вам в Telegram после заявки. Нажмите кнопку ниже — заявка уйдёт ей.</div>';
    html += '<p style="font-size:14px;color:var(--muted)">' + esc(P.note) + '</p><button class="btn btn-plum" style="width:100%" id="paid">' + (link || P.kaspiPhone || P.cardRu ? "✅ Я оплатил(а) — сообщить Марьям" : "📩 Отправить заявку Марьям") + "</button>";
    $("#orderBody").innerHTML = html;
    $("#paid").onclick = async () => {
      const text = "🧾 Заявка " + cur.id + "\nТариф: " + cur.plan.title + " (" + price(cur.plan.price) + ")" + (cur.topic ? "\nТема: " + cur.topic : "") + "\nИмя: " + cur.name + "\nКонтакт: " + cur.contact + "\nСтатус: " + (link || P.kaspiPhone || P.cardRu ? "клиент сообщил об оплате" : "ждёт реквизиты") + "\nС сайта Марьям Микаелян";
      const r = await notify("order", text, cur);
      doneStep(r.via);
    };
  }
  function doneStep(via) {
    setStep(3);
    $("#orderBody").innerHTML = '<span class="eyebrow">Шаг 3 из 3 • готово</span><h3>Спасибо, ' + esc(cur.name) + '! 🤍</h3>' +
      (via === "bot" ? '<div class="note ok">Заявка ' + cur.id + " отправлена Марьям.</div>" : '<div class="note">Открылся Telegram Марьям с готовым текстом заявки (он также скопирован) — просто нажмите «Отправить».</div>') +
      '<ol style="margin-top:16px"><li>Марьям проверит оплату.</li><li>' + (cur.plan.group === "base" ? "Вы получите персональный <b>ключ доступа</b> в Telegram." : "Вы получите подтверждение времени встречи.") + "</li>" + (cur.plan.group === "base" ? '<li>Введите ключ на странице <a href="baza.html">«Вход в базу»</a>.</li>' : "") + '</ol><button class="btn btn-ghost" style="width:100%" onclick="App.closeOrder()">Закрыть</button>';
  }
  function closeOrder() { modal.classList.remove("open"); }
  modal.addEventListener("click", (e) => { if (e.target === modal) closeOrder(); });

  /* ---------- онлайн-запись ---------- */
  const B = C.booking;
  $("#tzl").textContent = B.timezoneLabel;
  if (B.googleCalendarUrl) {
    $("#gcal").innerHTML = '<div class="card" style="margin-bottom:24px"><div class="row"><div><h3 style="margin:0">Запись через Google Календарь</h3><p style="margin:.3em 0 0;color:var(--muted)">Свободные окна обновляются автоматически.</p></div><a class="btn btn-gold" style="flex:0" target="_blank" href="' + esc(B.googleCalendarUrl) + '">Открыть расписание</a></div><iframe src="' + esc(B.googleCalendarUrl) + '" style="width:100%;height:640px;border:0;margin-top:16px;border-radius:14px"></iframe></div>';
  }
  const pad = (n) => String(n).padStart(2, "0");
  const ds = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const last = new Date(today); last.setDate(last.getDate() + B.daysAhead);
  let view = new Date(today.getFullYear(), today.getMonth(), 1), selDate = null, selTime = null;
  function freeSlots(d) {
    const k = ds(d); if (d < today || d > last || !B.workDays.includes(d.getDay()) || B.blockedDates.includes(k)) return [];
    const now = new Date();
    return B.hours.filter((h) => { if (B.busy.includes(k + " " + h)) return false; const [hh, mm] = h.split(":"); const t = new Date(d); t.setHours(+hh, +mm); return t > new Date(now.getTime() + 3 * 3600e3); });
  }
  function renderCal() {
    const M = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
    $("#calTitle").textContent = M[view.getMonth()] + " " + view.getFullYear();
    let h = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map((d) => '<div class="dow">' + d + "</div>").join("");
    const first = (view.getDay() + 6) % 7; for (let i = 0; i < first; i++) h += "<div></div>";
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    for (let i = 1; i <= days; i++) { const d = new Date(view.getFullYear(), view.getMonth(), i); const f = freeSlots(d).length; h += '<button ' + (f ? "" : "disabled ") + 'class="' + (f ? "free" : "") + (selDate && ds(selDate) === ds(d) ? " sel" : "") + '" data-d="' + ds(d) + '">' + i + "</button>"; }
    $("#cal").innerHTML = h;
    $("#cal").querySelectorAll("button[data-d]").forEach((b) => b.onclick = () => { selDate = new Date(b.dataset.d + "T00:00"); selTime = null; renderCal(); renderSlots(); });
  }
  function renderSlots() {
    const fs = freeSlots(selDate);
    $("#slotTitle").textContent = selDate.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    $("#slots").innerHTML = fs.map((t) => '<button type="button" class="' + (t === selTime ? "sel" : "") + '">' + t + "</button>").join("");
    $("#slots").querySelectorAll("button").forEach((b) => b.onclick = () => { selTime = b.textContent; renderSlots(); });
  }
  $("#prevM").onclick = () => { view.setMonth(view.getMonth() - 1); renderCal(); };
  $("#nextM").onclick = () => { view.setMonth(view.getMonth() + 1); renderCal(); };
  renderCal();
  $("#bookForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!selDate || !selTime) { toast("Выберите дату и время 🌸"); return; }
    const f = new FormData(e.target), plan = C.plans.find((p) => p.id === f.get("plan")), id = orderId();
    const text = "📅 Запись " + id + "\n" + plan.title + " (" + price(plan.price) + ")\nДата: " + selDate.toLocaleDateString("ru-RU") + " в " + selTime + " " + B.timezoneLabel + "\nИмя: " + f.get("name") + "\nКонтакт: " + f.get("contact") + (f.get("req") ? "\nЗапрос: " + f.get("req") : "") + "\nС сайта Марьям Микаелян";
    const r = await notify("booking", text, { id, plan: plan.id, date: ds(selDate), time: selTime });
    $("#bookOk").innerHTML = '<div class="note ' + (r.via === "bot" ? "ok" : "") + '" style="margin-top:12px">' + (r.via === "bot" ? "Заявка " + id + " отправлена! Марьям подтвердит время в Telegram." : "Открылся Telegram Марьям с текстом заявки (он скопирован) — нажмите «Отправить», и она подтвердит время.") + "</div>";
    e.target.reset();
  };
  
  /* ---------- живые настройки сайта из админки («⚙️ Сайт и темы»): темы, разделы, реквизиты ---------- */
  const DEFAULT_TOPICS = C.topics.map((t) => ({ ...t }));
  function applySections(sec) {
    if (!sec || typeof sec !== "object") return;
    const map = { welcome: "#welcomeVideo", about: "#about", certs: "#certs", requests: "#requests", path: "#path", base: "#base", club: "#club", meditations: "#meditations", plans: "#plans", booking: "#booking", reviews: "#reviews" };
    Object.keys(map).forEach((k) => {
      const off = sec[k] === false;
      document.querySelectorAll(map[k]).forEach((el) => { el.style.display = off ? "none" : ""; });
      if (k !== "welcome") document.querySelectorAll('a[href="#' + k + '"]').forEach((a) => { if (!a.classList.contains("btn") || off) a.style.display = off ? "none" : ""; });
    });
  }
  function renderCalendar() {
    const g = $("#gcal"); if (!g) return;
    const url = C.booking.googleCalendarUrl;
    if (!url) { g.innerHTML = ""; return; }
    if (g.querySelector("iframe") && g.querySelector("iframe").getAttribute("src") === url) return;
    g.innerHTML = '<div class="card" style="margin-bottom:24px"><div class="row"><div><h3 style="margin:0">Запись через Google Календарь</h3><p style="margin:.3em 0 0;color:var(--muted)">Свободные окна обновляются автоматически.</p></div><a class="btn btn-gold" style="flex:0" target="_blank" href="' + esc(url) + '">Открыть расписание</a></div><iframe src="' + esc(url) + '" style="width:100%;height:600px;border:0;border-radius:14px" loading="lazy"></iframe></div>';
  }
  (function loadSiteSettings() {
    const ep = (C.notifyEndpoint || "").replace(/\/$/, "");
    if (!ep || !window.fetch) return;
    fetch(ep + "/api/site", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((j) => {
      const site = j && j.site; if (!site) return;
      if (Array.isArray(site.topics) && site.topics.length) {
        C.topics = site.topics.map((t) => ({ id: t.id, icon: t.icon || "🌙", title: t.title || "", text: t.text || "", hidden: !!t.hidden }));
        renderTopics();
        const sel = document.querySelector('#orderModal select[name="topic"]');
        if (sel) sel.innerHTML = C.topics.filter((t) => !t.hidden).map((t) => "<option>" + esc(t.title) + "</option>").join("");
      }
      applySections(site.sections);
      const c = site.contacts || {};
      ["kaspiPhone", "kaspiName", "cardRu"].forEach((k) => { if (typeof c[k] === "string" && c[k]) C.payment[k] = c[k]; });
      if (typeof c.googleCalendarUrl === "string" && c.googleCalendarUrl) { C.booking.googleCalendarUrl = c.googleCalendarUrl; renderCalendar(); }
    }).catch(() => {});
  })();

  
  /* ---------- Клуб «ЗДРАВУШКИ»: модальное окно и вступление ---------- */
  function clubPrice(id) { const p = C.plans.find((x) => x.id === id); return price(p ? p.price : ""); }
  function openClub() {
    let m = $("#clubModal");
    if (!m) return;
    const body = $("#clubBody");
    const pm = clubPrice("club-month"), p3 = clubPrice("club-3m");
    body.innerHTML =
      '<span class="eyebrow">⛩️💞⛩️ Закрытый клуб</span>' +
      '<h2 style="font-size:clamp(28px,4vw,40px);margin-bottom:8px">Клуб «ЗДРАВУШКИ»</h2>' +
      '<p style="color:var(--muted);margin-top:0">Мы создали пространство, где каждый день — это бережный шаг к себе, своему здоровью и внутреннему ресурсу.</p>' +
      '<h3 style="font-size:22px;margin:16px 0 10px">✨ Что ждёт вас в клубе</h3>' +
      '<div style="display:grid;gap:8px;font-size:14.5px;line-height:1.5">' +
      '<div>🌸 <b>Ежедневные утренние практики</b> — каждый будний день живые медитации для глубокой настройки ума и состояния.</div>' +
      '<div>🛁 <b>Забота о теле и красоте</b> — 2 раза в неделю занятия по фейс-йоге напрямую с мастером телесной терапии для снятия масок напряжения и сохранения молодости.</div>' +
      '<div>🎙 <b>Живой контакт и разборы с Марьям</b> — еженедельные эфиры с возможностью задавать вопросы и получать персональные мини-разборы.</div>' +
      '<div>🧬 <b>Окружение равных и «взаимоопыление»</b> — безопасная среда осознанных, развивающихся людей в едином поле поддержки.</div>' +
      '<div>📚 <b>Богатая библиотека знаний</b> — записи эфиров и практик: физическое и ментальное здоровье, психосоматика, гармония в отношениях и финансы.</div>' +
      '<div>💬 <b>Сообщество, которое слышит</b> — живой организм клуба адаптируется под вас и ваши вопросы.</div>' +
      '<div>👑 <b>Особые привилегии</b> — первый доступ к новым продуктам и закрытые условия и акции на все проекты Марьям.</div>' +
      '</div>' +
      '<div style="background:#F6F0F7;border-radius:16px;padding:16px 18px;margin:18px 0">' +
      '<b style="display:block;margin-bottom:6px">🏵 Миссия клуба</b>' +
      '<ul style="margin:0 0 8px;padding-left:20px;font-size:14px;line-height:1.5">' +
      '<li>Создавать и сохранять поддерживающую среду для всех, кто в ней нуждается;</li>' +
      '<li>Распространять осознанный и бережный подход к себе и своей жизни;</li>' +
      '<li>Объединять людей в безопасном пространстве, где каждый может получать знания, делиться ими и экологично встраивать их в свою уникальную систему ценностей.</li></ul>' +
      '<div style="font-size:14.5px;font-weight:600;color:var(--plum)">Добро пожаловать к своим — тем, кто выбирает путь развития, здоровья и любви к себе! 🤍✨</div></div>' +
      '<h3 style="font-size:22px;margin:16px 0 10px">Форматы участия</h3>' +
      '<div class="grid g2" style="gap:10px;margin-bottom:16px">' +
      '<label class="card" style="padding:14px 16px;cursor:pointer;margin:0;display:flex;gap:10px;align-items:flex-start"><input type="radio" name="clubPlan" value="Помесячно, 1 месяц" checked style="width:auto;margin-top:4px"><div><b>Помесячно — 1 месяц</b><div style="font-size:15px;color:var(--violet);font-weight:700;margin-top:2px">' + esc(pm) + '</div></div></label>' +
      '<label class="card" style="padding:14px 16px;cursor:pointer;margin:0;display:flex;gap:10px;align-items:flex-start"><input type="radio" name="clubPlan" value="Посезонно, 3 месяца" style="width:auto;margin-top:4px"><div><b>Посезонно — 3 месяца</b><div style="font-size:15px;color:var(--violet);font-weight:700;margin-top:2px">' + esc(p3) + '</div></div></label>' +
      '</div>' +
      '<div style="background:linear-gradient(160deg,#FAF4FB,#FBF6F0);border:1px solid rgba(107,63,115,.16);border-radius:18px;padding:18px">' +
      '<h3 style="font-size:22px;margin:0 0 10px">Вступить в клуб</h3>' +
      '<a id="clubTgBtn" class="btn btn-gold" style="width:100%;margin-bottom:14px" target="_blank" rel="noopener" href="#">💬 Вступить через Telegram</a>' +
      '<div style="border-top:1px solid rgba(46,26,54,.1);padding-top:12px">' +
      '<p style="font-size:13.5px;color:var(--muted);margin:0 0 10px">Если Telegram сейчас не открыт или аккаунта ещё нет — оставьте контакты ниже. Клуб проходит в закрытом чате Telegram: если у вас его ещё нет, укажите телефон, Марьям напишет вам и поможет подключиться.</p>' +
      '<form id="clubForm"><div class="row" style="gap:10px"><input name="name" required placeholder="Ваше имя" style="margin:0"><input name="contact" required placeholder="Telegram @username или телефон / WhatsApp" style="margin:0"></div>' +
      '<button type="submit" class="btn btn-plum" style="width:100%;margin-top:10px" id="clubSubmit">✨ Отправить заявку Марьям</button></form>' +
      '<div id="clubRes" style="margin-top:10px;font-size:14px"></div></div></div>';
    const updTg = () => {
      const val = (body.querySelector('input[name="clubPlan"]:checked') || {}).value || "Помесячно, 1 месяц";
      $("#clubTgBtn", body).href = window.MM.tgLink("КЛУБ — хочу вступить в клуб «Здравушки» (" + val + ")");
    };
    body.querySelectorAll('input[name="clubPlan"]').forEach((r) => r.addEventListener("change", updTg));
    updTg();
    $("#clubForm", body).onsubmit = async (ev) => {
      ev.preventDefault();
      const F = ev.target, btn = $("#clubSubmit", body), res = $("#clubRes", body);
      const fmt = (body.querySelector('input[name="clubPlan"]:checked') || {}).value || "Помесячно, 1 месяц";
      const name = F.name.value.trim(), contact = F.contact.value.trim();
      if (!name || !contact) return;
      btn.disabled = true; btn.textContent = "Отправляю…";
      const text = "⛩️ Заявка в клуб «Здравушки»\nФормат: " + fmt + "\nИмя: " + name + "\nКонтакт: " + contact;
      const r = await notify("club", text, { format: fmt, name, contact });
      res.innerHTML = '<div class="note ok">' + (r.via === "bot" ? "Заявка отправлена Марьям! Она свяжется с вами, расскажет об оплате и пришлёт приглашение в закрытый чат клуба." : "Текст заявки скопирован и открыт в Telegram — отправьте сообщение Марьям.") + "</div>";
      F.reset(); btn.disabled = false; btn.textContent = "✨ Отправить заявку Марьям";
    };
    m.classList.add("open");
  }
  function closeClub() { const m = $("#clubModal"); if (m) m.classList.remove("open"); }
  const cm = $("#clubModal"); if (cm) cm.addEventListener("click", (e) => { if (e.target === cm) closeClub(); });
  if (window.MMMeditations && $("#medList")) window.MMMeditations.mount($("#medList"), "public");

  return { order, closeOrder, openClub, closeClub };
})();
