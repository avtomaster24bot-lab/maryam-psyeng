/**
 * Cloudflare Worker для бота @Maryam_PsyEng_Bot (сайт Марьям Микаелян).
 *
 * 1) Уведомления о заявках с сайта → в Telegram только Марьям (@Maryam_psy_eng).
 * 2) Вебхук Telegram (/tg): запоминает chat id всех, кто написал боту (в т.ч. /start),
 *    отвечает на /start и обрабатывает кнопки черновиков ежедневного поста:
 *    «✅ Опубликовать», «🔄 Переделать», «❌ Отменить».
 *    В канал @Maryam_PsyEng пост уходит ТОЛЬКО после нажатия «Опубликовать» проверяющим.
 * 3) Служебные адреса для GitHub Actions (/job/...): регистрация черновика, отметка отправки.
 *
 * Хранилище — KV (binding KV). Секреты: BOT_TOKEN, WEBHOOK_SECRET, JOB_SECRET, GH_DISPATCH_TOKEN.
 * Переменные: REVIEWERS (username проверяющих через запятую, по умолчанию Maryam_psy_eng),
 *             MARYAM_USERNAME, CHANNEL, GH_REPO, ALLOWED_ORIGIN.
 * CHAT_ID — необязательный запасной chat id Марьям для заявок.
 */
const json = (o, status = 200, headers = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...headers } });

const lower = (s) => String(s || "").replace(/^@/, "").toLowerCase();

function htmlifyCaption(t) {
  const html = safeHtml(t);
  return /<\/?(?:b|i|u|s|code|blockquote)>/.test(html) ? html : String(t || "");
}
function isHtml(t) { return /<\/?(?:b|i|u|s|code|blockquote)>/.test(String(t || "")); }

async function tg(env, method, body, isForm = false) {
  // подписи с Telegram-HTML (<b>заголовок</b>) отправляем с parse_mode=HTML
  if (!isForm && body && typeof body === "object" && typeof body.caption === "string" && !body.parse_mode) {
    const c = htmlifyCaption(body.caption);
    if (isHtml(c)) body = { ...body, caption: c, parse_mode: "HTML" };
  }
  if (isForm && body && typeof body.get === "function" && typeof body.get("caption") === "string") {
    const c = htmlifyCaption(body.get("caption"));
    if (isHtml(c)) { body.set("caption", c); body.set("parse_mode", "HTML"); }
  }
  if (isForm && body && typeof body.get === "function") {
    const media = body.get("media");
    if (typeof media === "string") {
      try {
        const m = JSON.parse(media);
        if (typeof m.caption === "string") { const mc = htmlifyCaption(m.caption); if (isHtml(mc)) { m.caption = mc; m.parse_mode = "HTML"; body.set("media", JSON.stringify(m)); } }
      } catch {}
    }
  }
  const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: isForm ? undefined : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
  });
  try { return await r.json(); } catch { return { ok: false, description: "bad response " + r.status }; }
}

const kvGet = async (env, k) => { const v = await env.KV.get(k); if (v == null) return null; try { return JSON.parse(v); } catch { return v; } };
const kvPut = (env, k, v) => env.KV.put(k, typeof v === "string" ? v : JSON.stringify(v));

function reviewers(env) {
  return String(env.REVIEWERS || "Maryam_psy_eng").split(",").map(lower).filter(Boolean);
}
function isReviewer(env, from) {
  if (!from) return false;
  if (reviewers(env).includes(lower(from.username))) return true;
  const extra = String(env.REVIEWER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return extra.includes(String(from.id));
}

function buttons(id) {
  return { inline_keyboard: [[
    { text: "✅ Опубликовать", callback_data: "pub:" + id },
    { text: "🔄 Переделать", callback_data: "redo:" + id },
    { text: "❌ Отменить", callback_data: "cancel:" + id },
  ], [
    { text: "✏️ Изменить пост", callback_data: "edit:" + id },
    { text: "🖼 Картинка", callback_data: "img:" + id },
  ]] };
}

async function publishedHistory(env) {
  return (await kvGet(env, "history:published")) || [];
}

async function rememberUser(env, from, chat) {
  if (!from || !chat || chat.type !== "private") return;
  const rec = { id: chat.id, username: from.username || "", first_name: from.first_name || "", at: new Date().toISOString() };
  await kvPut(env, "chat:" + chat.id, rec);
  if (from.username) await kvPut(env, "user:" + lower(from.username), String(chat.id));
}

async function reviewerChats(env) {
  const out = [];
  for (const u of reviewers(env)) {
    const id = await env.KV.get("user:" + u);
    if (id) out.push({ username: u, chat_id: id });
  }
  for (const id of String(env.REVIEWER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (!out.some((x) => String(x.chat_id) === id)) out.push({ username: "", chat_id: id });
  }
  return out;
}

async function maryamChat(env) {
  const id = await env.KV.get("user:" + lower(env.MARYAM_USERNAME || "Maryam_psy_eng"));
  return id || env.CHAT_ID || "";
}

async function dispatchWorkflow(env, inputs) {
  if (!env.GH_DISPATCH_TOKEN) return { ok: false, error: "GH_DISPATCH_TOKEN не задан" };
  const r = await fetch("https://api.github.com/repos/" + (env.GH_REPO || "avtomaster24bot-lab/maryam-psyeng") + "/actions/workflows/daily-post.yml/dispatches", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + env.GH_DISPATCH_TOKEN,
      "Accept": "application/vnd.github+json",
      "User-Agent": "maryam-notify-worker",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: "main", inputs }),
  });
  return { ok: r.status === 204, status: r.status };
}

async function editDraftCaption(env, d, suffix, keepButtons = false) {
  for (const m of d.messages || []) {
    await tg(env, "editMessageCaption", {
      chat_id: m.chat_id, message_id: m.message_id,
      caption: (d.text + "\n\n" + suffix).slice(0, 1024),
      reply_markup: keepButtons ? buttons(d.id) : { inline_keyboard: [] },
    });
  }
}

async function sendStoredDraft(env, d, chat_id) {
  const img = await env.KV.get("image:" + d.id, "arrayBuffer");
  if (!img) return false;
  const fd = new FormData();
  fd.append("chat_id", String(chat_id));
  fd.append("caption", d.text);
  fd.append("reply_markup", JSON.stringify(buttons(d.id)));
  const isVideo = d.media === "video";
  if (isVideo) {
    fd.append("video", new Blob([img], { type: "video/mp4" }), "post.mp4");
    fd.append("supports_streaming", "true");
  } else {
    fd.append("photo", new Blob([img], { type: "image/jpeg" }), "post.jpg");
  }
  const res = await tg(env, isVideo ? "sendVideo" : "sendPhoto", fd, true);
  if (res.ok) {
    d.messages = d.messages || [];
    d.messages.push({ chat_id: String(chat_id), message_id: res.result.message_id });
    await env.KV.put("msg:" + chat_id + ":" + res.result.message_id, d.id, { expirationTtl: 60 * 86400 });
    if (res.result.photo) d.file_id = res.result.photo[res.result.photo.length - 1].file_id;
    if (res.result.video) d.file_id = res.result.video.file_id;
    if (d.status !== "scheduled") d.status = "pending";
    d.sent_at = new Date().toISOString();
    return true;
  }
  return false;
}

async function sendDraftTo(env, d, chat_id) {
  const res = d.media === "video"
    ? await tg(env, "sendVideo", { chat_id, video: d.file_id, caption: d.text, supports_streaming: true, reply_markup: buttons(d.id) })
    : await tg(env, "sendPhoto", { chat_id, photo: d.file_id, caption: d.text, reply_markup: buttons(d.id) });
  if (res.ok) {
    d.messages = d.messages || [];
    d.messages.push({ chat_id: String(chat_id), message_id: res.result.message_id });
    await env.KV.put("msg:" + chat_id + ":" + res.result.message_id, d.id, { expirationTtl: 60 * 86400 });
    if (d.status !== "scheduled") d.status = "pending";
    d.sent_at = new Date().toISOString();
  }
  return res.ok;
}

/* ---------- обработка кнопок ---------- */
async function onCallback(env, cq) {
  const from = cq.from || {};
  const answer = (text, alert = false) => tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: alert });
  if (!isReviewer(env, from)) { await answer("Эта кнопка доступна только проверяющему.", true); return; }
  const chat = cq.message && cq.message.chat;
  if (!chat || chat.type !== "private") { await answer("Кнопки работают только в личном чате с ботом.", true); return; }

  const [action, id] = String(cq.data || "").split(":");
  const d = id ? await kvGet(env, "draft:" + id) : null;
  if (!d) { await answer("Черновик не найден.", true); return; }

  if (action === "pub") {
    if (d.status === "published") { await answer("Этот пост уже опубликован: " + (d.link || "")); return; }
    if (d.status === "cancelled") { await answer("Этот черновик был отменён."); return; }
    if (d.status === "superseded") { await answer("Этот вариант заменён новым — смотрите свежий черновик ниже."); return; }
    if (d.status === "publishing") { await answer("Публикация уже идёт…"); return; }
    const dayDone = d.manual ? null : await kvGet(env, "published:" + d.day);
    if (dayDone) { await answer("Сегодня пост уже опубликован: " + dayDone, true); return; }
    if (!d.file_id) { await answer("У черновика нет файла.", true); return; }

    d.status = "publishing";
    await kvPut(env, "draft:" + id, d);
    const channel = env.CHANNEL || "@Maryam_PsyEng";
    const isVideo = d.media === "video";
    const res = isVideo
      ? await tg(env, "sendVideo", { chat_id: channel, video: d.file_id, caption: d.text, supports_streaming: true })
      : await tg(env, "sendPhoto", { chat_id: channel, photo: d.file_id, caption: d.text });
    if (!res.ok) {
      d.status = "pending";
      await kvPut(env, "draft:" + id, d);
      await answer("Не удалось опубликовать: " + (res.description || "ошибка Telegram"), true);
      return;
    }
    const mid = res.result.message_id;
    d.status = "published";
    d.channel_message_id = mid;
    d.link = "https://t.me/Maryam_PsyEng/" + mid;
    d.published_at = new Date().toISOString();
    d.published_by = from.username || String(from.id);
    await kvPut(env, "draft:" + id, d);
    if (!d.manual) await kvPut(env, "published:" + d.day, d.link);
    const hist = await publishedHistory(env);
    hist.push({
      date: d.day, at: d.published_at, source: d.source, model: d.model || "", pool_id: d.pool_id || null,
      topic: d.topic, message_id: mid, link: d.link, image: d.image || "", text: d.text, draft_id: d.id,
      media: d.media || "photo", track: d.track || null,
    });
    await kvPut(env, "history:published", hist);
    await editDraftCaption(env, d, "✅ Опубликовано: " + d.link);
    await answer("Опубликовано!");
    return;
  }

  if (action === "cancel") {
    if (d.status === "published") { await answer("Пост уже опубликован, отменить нельзя."); return; }
    if (d.status === "cancelled") { await answer("Уже отменено."); return; }
    if (d.status === "superseded") { await answer("Этот вариант уже заменён новым."); return; }
    d.status = "cancelled";
    d.cancelled_at = new Date().toISOString();
    await kvPut(env, "draft:" + id, d);
    await editDraftCaption(env, d, "❌ Отменено — сегодня в канал ничего не опубликовано.");
    await answer("Отменено");
    return;
  }

  if (action === "redo") {
    if (d.status === "published") { await answer("Пост уже опубликован."); return; }
    if (d.status === "superseded" || d.status === "redo_requested") { await answer("Новый вариант уже готовится или прислан ниже."); return; }
    if (d.status === "cancelled") { await answer("Черновик отменён."); return; }
    if (await kvGet(env, "published:" + d.day)) { await answer("Сегодня пост уже опубликован."); return; }
    d.status = "redo_requested";
    await kvPut(env, "draft:" + id, d);
    const r = await dispatchWorkflow(env, { mode: "redo", draft_id: id, format: d.media === "video" ? "video" : "photo" });
    if (!r.ok) {
      d.status = "pending";
      await kvPut(env, "draft:" + id, d);
      await answer("Не удалось запустить подготовку нового варианта (" + (r.error || r.status) + ").", true);
      return;
    }
    await editDraftCaption(env, d, "🔄 Готовлю новый вариант — он придёт сюда через 1–3 минуты.");
    await answer("Готовлю новый вариант");
    return;
  }
  if (action === "img" || action === "imgq" || action === "imgp" || action === "imgr") {
    if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) { await answer("Картинку можно менять только у ожидающего черновика.", true); return; }
    if (d.image_busy) { await answer("Картинка уже обновляется — подождите 1–3 минуты.", true); return; }
    if (action === "img") {
      await tg(env, "sendMessage", { chat_id: chat.id, text: "🖼 Что сделать с картинкой черновика «" + (d.topic || d.day) + "»? Текст поста не изменится.",
        reply_markup: { inline_keyboard: [
          [{ text: "✍️ Новая надпись", callback_data: "imgq:" + id }],
          [{ text: "📷 Своё фото", callback_data: "imgp:" + id }],
          [{ text: "🎨 Перерисовать", callback_data: "imgr:" + id }],
        ] } });
      await answer("");
      return;
    }
    if (action === "imgr") {
      const r = await requestImage(env, d, { action: "redraw", by: from.username || String(from.id) });
      await answer(r.ok ? "Перерисовываю — обновлю через 1–3 минуты" : r.error, !r.ok);
      return;
    }
    await kvPut(env, "edit:" + chat.id, { draft_id: id, kind: action === "imgq" ? "quote" : "photo", at: new Date().toISOString() });
    await tg(env, "sendMessage", { chat_id: chat.id, text: action === "imgq"
      ? "✍️ Пришлите новую надпись для карточки одним сообщением (до 200 символов).\nОтменить: /cancel"
      : "📷 Пришлите своё фото.\nМожно добавить подпись «подпись» — тогда на фото появится подпись «Марьям Микаелян».\nОтменить: /cancel" });
    await answer("");
    return;
  }
  if (action === "edit") {
    if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) { await answer("Этот черновик уже нельзя править.", true); return; }
    await kvPut(env, "edit:" + chat.id, { draft_id: id, at: new Date().toISOString() });
    await tg(env, "sendMessage", { chat_id: chat.id, text: "✏️ Пришлите новый текст поста одним сообщением (до 1024 символов). Картинка останется прежней.\nОтменить правку: /cancel" });
    await answer("Жду новый текст");
    return;
  }
  if (action === "price") {
    if (!PLAN_TITLES[id]) { await answer("Тариф не найден", true); return; }
    await kvPut(env, "price:" + chat.id, { plan_id: id, at: Date.now() });
    await tg(env, "sendMessage", { chat_id: chat.id, text: "Введите новую цену для «" + PLAN_TITLES[id] + "» (например 5 000 ₽ или 25 000 ₸, или «-» чтобы очистить).\nОтменить: /cancel" });
    await answer("");
    return;
  }
  await answer("Неизвестная кнопка");
}

async function onMessage(env, msg) {
  const chat = msg.chat || {};
  await rememberUser(env, msg.from, chat);
  if (chat.type === "private" && isReviewer(env, msg.from) && /^\/(cancel|start)/.test(String(msg.text || ""))) {
    await env.KV.delete("price:" + chat.id);
  }
  if (chat.type !== "private") return;
  if (await handlePricesCommand(env, msg)) return;
  if (await handleCommand(env, msg)) return;
  if (isReviewer(env, msg.from) && !msg.photo && await handleReviewerFreeText(env, msg)) return;
  const text = String(msg.text || "");
  if (/^\/start/.test(text)) {
    const who = isReviewer(env, msg.from) ? "reviewer" : "guest";
    const greet = who === "reviewer"
      ? "Здравствуйте! 🌿\n\nЯ бот сайта Марьям Микаелян. Сюда будут приходить:\n• заявки и записи с сайта;\n• черновики ежедневных постов с кнопками «✅ Опубликовать», «🔄 Переделать», «❌ Отменить», «✏️ Изменить пост».\nКоманды: /help\n\nВ канал ничего не уходит, пока не нажата кнопка «✅ Опубликовать». 🤍"
      : "Здравствуйте! 🌿\n\nЭто бот сайта Марьям Микаелян — «Психолог · Энергопрактик · Ясновидящая». Спасибо, что заглянули!\n\nСайт: https://avtomaster24bot-lab.github.io/maryam-psyeng/";
    await tg(env, "sendMessage", { chat_id: chat.id, text: greet, disable_web_page_preview: true });
    // если проверяющий только что подключился — присылаем ожидающие черновики
    if (who === "reviewer") {
      const waiting = (await kvGet(env, "drafts:waiting")) || [];
      const left = [];
      for (const id of waiting) {
        const d = await kvGet(env, "draft:" + id);
        if (d && d.status === "waiting_reviewer" && d.file_id) await sendDraftTo(env, d, chat.id);
        else if (d && d.status === "waiting_reviewer" && (await sendStoredDraft(env, d, chat.id))) { /* отправлен из сохранённой картинки */ }
        else if (d && d.status === "waiting_reviewer") left.push(id);
        if (d) await kvPut(env, "draft:" + id, d);
      }
      await kvPut(env, "drafts:waiting", left);
      for (const d of await listDrafts(env)) {
        if (!["pending", "scheduled"].includes(d.status)) continue;
        if ((d.messages || []).some((m) => String(m.chat_id) === String(chat.id))) continue;
        if (d.file_id) await sendDraftTo(env, d, chat.id); else await sendStoredDraft(env, d, chat.id);
        await kvPut(env, "draft:" + d.id, d);
      }
    }
  } else if (/^\/(id|myid)/.test(text)) {
    await tg(env, "sendMessage", { chat_id: chat.id, text: "Ваш chat id: " + chat.id });
  }
}

/* ---------- служебные адреса для GitHub Actions ---------- */
async function jobApi(req, env, url) {
  if (!env.JOB_SECRET || req.headers.get("X-Job-Secret") !== env.JOB_SECRET) return json({ ok: false, error: "forbidden" }, 403);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const path = url.pathname;

  // План цитат: ежедневный пост читает цитату на сегодня и отмечает её использованной.
  if (path === "/job/quotes-today") {
    const day = url.searchParams.get("date") || new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    const s = await quotesState(env);
    const it = (s.items || []).find((x) => x.date === day && x.status === "planned");
    const site = (await kvGet(env, SITE_KV)) || {};
    return json({ ok: true, date: day, item: it || null, autopostPaused: !!site.autopostPaused });
  }
  if (path === "/job/quotes-used" && req.method === "POST") {
    const s = await quotesState(env);
    const it = (s.items || []).find((x) => x.id === String(body.id || ""));
    if (!it) return json({ ok: false, error: "not found" }, 404);
    it.status = ["planned", "used", "skipped"].includes(body.status) ? body.status : "used";
    if (body.draft_id) it.draft_id = String(body.draft_id).slice(0, 60);
    s.updatedAt = new Date().toISOString();
    await kvPut(env, QUOTES_KV, s);
    return json({ ok: true, item: it });
  }

  if (path === "/job/state") {
    const day = url.searchParams.get("day") || "";
    const draftId = url.searchParams.get("draft_id") || "";
    const repoHist = [];
    const hist = await publishedHistory(env);
    const current = day ? await kvGet(env, "day:" + day) : null;
    return json({
      ok: true,
      reviewers: await reviewerChats(env),
      published_today: day ? (await kvGet(env, "published:" + day)) || null : null,
      current_draft: current ? await kvGet(env, "draft:" + current) : null,
      draft: draftId ? await kvGet(env, "draft:" + draftId) : null,
      history: hist,
      recent_drafts: (await listDrafts(env))
        .filter((d) => Date.now() - Date.parse(d.created_at || (d.day + "T00:00:00Z")) < 15 * 864e5)
        .map((d) => ({ date: d.day, topic: d.topic || "", text: d.text || "", pool_id: d.pool_id || null, status: d.status, draft_id: d.id })),
      waiting: (await kvGet(env, "drafts:waiting")) || [],
      repo_hist: repoHist,
    });
  }

  if (path === "/job/draft" && req.method === "POST") {
    const id = String(body.id || "");
    if (!id || !body.text || !body.day) return json({ ok: false, error: "id, day, text required" }, 400);
    const d = {
      id, day: body.day, text: String(body.text).slice(0, 1024), topic: body.topic || "",
      source: body.source || "", model: body.model || "", pool_id: body.pool_id || null, image: body.image || "",
      status: "created", messages: [], created_at: new Date().toISOString(), replaces: body.replaces || null,
      media: body.media === "video" ? "video" : "photo", track: body.track || null,
      manual: !!body.manual, delivery: body.delivery || "",
    };
    if (d.replaces && !d.manual) {
      const prev = await kvGet(env, "draft:" + d.replaces);
      if (prev && prev.manual) d.manual = true;   // переделка ручного поста остаётся отдельным постом
    }
    await kvPut(env, "draft:" + id, d);
    return json({ ok: true });
  }

  if (path === "/job/request") {
    const r = await kvGet(env, "req:" + url.searchParams.get("id"));
    if (!r) return json({ ok: false, error: "no request" }, 404);
    let photo_b64 = "";
    if (r.tg_photo) {
      const f = await fetchTelegramFile(env, r.tg_photo);
      if (f) { const b = new Uint8Array(f.buf); let s2 = ""; for (let i = 0; i < b.length; i += 0x8000) s2 += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); photo_b64 = btoa(s2); }
    }
    return json({ ok: true, request: { ...r, image_b64: r.image_b64 || photo_b64 } });
  }

  if (path === "/job/image-request") {
    const r = await kvGet(env, "imgreq:" + url.searchParams.get("id"));
    if (!r) return json({ ok: false, error: "no request" }, 404);
    const d = await kvGet(env, "draft:" + r.draft_id);
    if (!d) return json({ ok: false, error: "no draft" }, 404);
    const toB64 = (buf) => { const b = new Uint8Array(buf); let s2 = ""; for (let i = 0; i < b.length; i += 0x8000) s2 += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s2); };
    let image_b64 = "";
    if (r.has_upload) { const b = await env.KV.get("imgupload:" + r.id, "arrayBuffer"); if (b) image_b64 = toB64(b); }
    else if (r.tg_photo) { const f = await fetchTelegramFile(env, r.tg_photo); if (f) image_b64 = toB64(f.buf); }
    let current_b64 = "";
    if (d.media !== "video" && d.file_id) { const f = await fetchTelegramFile(env, d.file_id); if (f) current_b64 = toB64(f.buf); }
    if (!current_b64 && d.media !== "video") { const b = await env.KV.get("image:" + d.id, "arrayBuffer"); if (b) current_b64 = toB64(b); }
    if (!current_b64 && d.preview_id) { const f = await fetchTelegramFile(env, d.preview_id); if (f) current_b64 = toB64(f.buf); }
    return json({ ok: true, request: { ...r, image_b64 }, draft: { id: d.id, text: d.text, topic: d.topic, media: d.media || "photo", show_signature: d.show_signature !== false,
      track: d.track || "", image: d.image || "", quote: d.quote || "", status: d.status }, current_b64 });
  }

  if (path === "/job/image-done" && req.method === "POST") {
    const d = await kvGet(env, "draft:" + body.draft_id);
    if (!d) return json({ ok: false, error: "no draft" }, 404);
    if (body.request_id && d.image_busy && d.image_busy !== body.request_id) return json({ ok: true, skipped: "устаревший запрос" });
    if (body.error) {
      d.image_busy = ""; d.image_error = String(body.error).slice(0, 200);
      await kvPut(env, "draft:" + d.id, d);
      return json({ ok: true });
    }
    if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) {
      d.image_busy = ""; await kvPut(env, "draft:" + d.id, d);
      return json({ ok: true, skipped: "черновик уже не ожидает решения" });
    }
    const bin = Uint8Array.from(atob(body.media_b64), (c) => c.charCodeAt(0));
    await replaceDraftMedia(env, d, bin.buffer, body.media === "video" ? "video" : "photo");
    if (body.preview_b64) {
      const pb = Uint8Array.from(atob(body.preview_b64), (c) => c.charCodeAt(0));
      await env.KV.put("preview:" + d.id, pb);
    }
    if (body.quote !== undefined) d.quote = body.quote || "";
    if (body.image) d.image = body.image;
    d.image_busy = ""; d.image_updated_at = new Date().toISOString(); d.image_error = "";
    const notify = d.ai_notify;
    d.ai_notify = "";
    await kvPut(env, "draft:" + d.id, d);
    if (notify && ["pending", "scheduled", "waiting_reviewer"].includes(d.status)) {
      await tg(env, "sendMessage", { chat_id: notify, text: "🖼 Картинка обновлена. Вот обновлённый черновик:" });
      await sendDraftPreviewTo(env, d, notify);
    }
    return json({ ok: true });
  }

  if (path === "/job/publish" && req.method === "POST") {
    const d = await kvGet(env, "draft:" + body.id);
    if (!d) return json({ ok: false, error: "no draft" }, 404);
    if (body.delivery === "schedule") {
      d.status = "scheduled"; d.publish_at = body.publish_at; d.delivery = "schedule";
      await kvPut(env, "draft:" + d.id, d);
      await deliverToReviewers(env, d);
      await refreshDraftMessages(env, d, "⏰ Запланировано: " + fmtAlmaty(d.publish_at) + ". До этого времени можно изменить или отменить.");
      return json({ ok: true, scheduled: d.publish_at });
    }
    const r = await publishDraft(env, d, "admin");
    return json(r, r.ok ? 200 : 400);
  }

  if (path === "/job/image" && req.method === "GET") {
    const img = await env.KV.get("image:" + url.searchParams.get("id"), "arrayBuffer");
    if (!img) return new Response("not found", { status: 404 });
    return new Response(img, { headers: { "Content-Type": "image/jpeg" } });
  }

  if (path === "/job/sent" && req.method === "POST") {
    const d = await kvGet(env, "draft:" + body.id);
    if (!d) return json({ ok: false, error: "no draft" }, 404);
    d.file_id = body.file_id || d.file_id;
    d.messages = body.messages || d.messages || [];
    await rememberMessages(env, d);
    d.status = body.status || (d.messages.length ? "pending" : "waiting_reviewer");
    if (body.image_b64) {
      const bin = Uint8Array.from(atob(body.image_b64), (c) => c.charCodeAt(0));
      await env.KV.put("image:" + d.id, bin);
    }
    await kvPut(env, "draft:" + d.id, d);
    if (!d.manual) await kvPut(env, "day:" + d.day, d.id);
    if (d.status === "waiting_reviewer") {
      const w = (await kvGet(env, "drafts:waiting")) || [];
      if (!w.includes(d.id)) w.push(d.id);
      await kvPut(env, "drafts:waiting", w);
    }
    if (d.status === "pending" || d.status === "waiting_reviewer") {
      await deliverToReviewers(env, d);
    }
    if (d.replaces) {
      const old = await kvGet(env, "draft:" + d.replaces);
      if (old && old.status !== "published") {
        old.status = "superseded";
        await kvPut(env, "draft:" + old.id, old);
        await editDraftCaption(env, old, "🔄 Заменено новым вариантом.");
      }
    }
    return json({ ok: true });
  }
  return json({ ok: false, error: "unknown" }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/tg" && req.method === "POST") {
      if (!env.WEBHOOK_SECRET || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET)
        return new Response("forbidden", { status: 403 });
      let u; try { u = await req.json(); } catch { return new Response("bad", { status: 400 }); }
      try {
        if (u.callback_query) await onCallback(env, u.callback_query);
        else if (u.message) await onMessage(env, u.message);
      } catch (e) {
        console.log("webhook error", e && e.message);
      }
      return new Response("ok");
    }

    if (url.pathname.startsWith("/job/")) return jobApi(req, env, url);
    if (url.pathname.startsWith("/admin/")) return adminApi(req, env, url);
    if (url.pathname === "/api/prices") return pricesApi(req, env);
    if (url.pathname === "/api/site") return sitePublicApi(req, env);
    if (url.pathname === "/api/meditations") return medsPublicApi(req, env);

    // Заявки с сайта
    const origin = env.ALLOWED_ORIGIN || "*";
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return new Response("ok", { headers: cors });
    let body; try { body = await req.json(); } catch { return new Response("bad json", { status: 400, headers: cors }); }
    const text = String(body.text || "").slice(0, 3500);
    if (!text) return new Response("empty", { status: 400, headers: cors });
    const chat = await maryamChat(env);
    if (!env.BOT_TOKEN || !chat) return new Response("not configured", { status: 503, headers: cors });
    const r = await tg(env, "sendMessage", { chat_id: chat, text: text + "\n\n🌐 " + (body.page || ""), disable_web_page_preview: true });
    return new Response(r.ok ? "sent" : "error", { status: r.ok ? 200 : 502, headers: cors });
  },  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env));
  },
};
/* ================= Управление постами: админка и команды бота ================= */

async function safeEq(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b))),
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/* --- Ключи админки: синхронизация из admin.html ---
   В KV "admin:auth" хранятся только солёные PBKDF2-SHA256 хеши мастер-ключа и резервных кодов.
   Как только там есть хеш мастер-ключа, секрет ADMIN_KEY больше не принимается. */
const AUTH_KV = "admin:auth";
const PBKDF2_ITER = 100000;
const RL_MAX = 10, RL_WINDOW = 15 * 60;

function normKey(k) { return String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
const b64e = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(key, salt, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(normKey(key)), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, 256));
}
async function makeHash(key) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64e(salt), hash: b64e(await pbkdf2(key, salt, PBKDF2_ITER)), iter: PBKDF2_ITER };
}
async function checkHash(key, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const got = await pbkdf2(key, b64d(rec.salt), rec.iter || PBKDF2_ITER);
  const want = b64d(rec.hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
async function kidOf(key) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mm-kid:" + normKey(key))));
  return Array.from(h).slice(0, 3).map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function authState(env) { return (await kvGet(env, AUTH_KV)) || { master: null, recovery: [] }; }

/* --- Ключ, сменённый через GitHub (data/access.json на main) ---
   В access.json мастер-ключ и резервные коды хранятся как обёртки общего ключа базы
   (PBKDF2-SHA256 120 000 → AES-GCM). Если файл на GitHub новее последней синхронизации из админки,
   проверяем ключ по этим обёрткам: удачная расшифровка = верный ключ. */
const ACCESS_RAW_URL = "https://raw.githubusercontent.com/avtomaster24bot-lab/maryam-psyeng/main/data/access.json";
let ghAccessCache = { at: 0, data: null };
async function githubAccess() {
  if (ghAccessCache.data && Date.now() - ghAccessCache.at < 60e3) return ghAccessCache.data;
  try {
    const r = await fetch(ACCESS_RAW_URL + "?t=" + Math.floor(Date.now() / 60e3), { cf: { cacheTtl: 60, cacheEverything: true } });
    if (!r.ok) return ghAccessCache.data;
    const data = await r.json();
    ghAccessCache = { at: Date.now(), data };
    return data;
  } catch { return ghAccessCache.data; }
}
async function unwrapsWith(entry, keyNorm) {
  try {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(keyNorm), "PBKDF2", false, ["deriveKey"]);
    const k = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(entry.salt), iterations: 120000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(entry.iv) }, k, b64d(entry.ct));
    return true;
  } catch { return false; }
}
async function verifyAgainstGithub(key, gh) {
  const n = normKey(key);
  if (!n) return false;
  for (const e of gh.keys || []) {
    if (e.role !== "admin" || e.scope || !e.salt || !e.iv || !e.ct) continue;
    if (await unwrapsWith(e, n)) return true;
  }
  return false;
}
function githubIsNewer(gh, st) {
  if (!gh || !gh.adminKeyResetAt) return false;
  const g = Date.parse(gh.adminKeyResetAt);
  const k = Date.parse(st.updated || 0) || 0;
  return g > k;
}

async function verifyAdminKey(env, key, st) {
  key = String(key || "").trim();
  if (!key) return false;
  st = st || await authState(env);
  const gh = await githubAccess();
  if (githubIsNewer(gh, st)) return verifyAgainstGithub(key, gh);
  if (st.master) { if (await checkHash(key, st.master)) return true; }
  else if (env.ADMIN_KEY && ((await safeEq(key, env.ADMIN_KEY)) || (await safeEq(normKey(key), normKey(env.ADMIN_KEY))))) return true;
  for (const r of st.recovery || []) if (await checkHash(key, r)) return true;
  return false;
}

function bearer(req) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/);
  return m ? m[1].trim() : "";
}
async function adminOK(req, env) {
  return verifyAdminKey(env, bearer(req));
}

async function rlGet(env, ip) {
  const r = await kvGet(env, "rl:" + ip);
  if (!r || Date.now() - r.start > RL_WINDOW * 1000) return { n: 0, start: Date.now() };
  return r;
}
async function rlFail(env, ip, r) {
  r.n += 1;
  await env.KV.put("rl:" + ip, JSON.stringify(r), { expirationTtl: RL_WINDOW });
}

async function adminSync(env, body, cors) {
  const st = await authState(env);
  let changed = false;
  if (typeof body.new_master === "string" && body.new_master.trim()) {
    if (normKey(body.new_master).length < 8) return json({ ok: false, error: "Новый мастер-ключ слишком короткий" }, 400, cors);
    st.master = await makeHash(body.new_master);
    st.master_updated = new Date().toISOString();
    changed = true;
  }
  if (Array.isArray(body.recovery_codes)) {
    const list = [];
    for (const c of body.recovery_codes.slice(0, 20)) {
      if (typeof c === "string" && normKey(c)) list.push({ ...(await makeHash(c)), kid: await kidOf(c) });
    }
    st.recovery = list;
    changed = true;
  }
  if (Array.isArray(body.recovery_keep)) {
    const keep = new Set(body.recovery_keep.map(String));
    st.recovery = (st.recovery || []).filter((r) => keep.has(r.kid));
    changed = true;
  }
  if (changed) {
    st.updated = new Date().toISOString();
    await kvPut(env, AUTH_KV, st);
  }
  return json({ ok: true, master_synced: !!st.master, recovery_count: (st.recovery || []).length }, 200, cors);
}

async function listDrafts(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: "draft:", cursor });
    for (const k of page.keys) {
      const d = await kvGet(env, k.name);
      if (d && d.id) out.push(d);
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  out.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  return out;
}

function draftView(d) {
  return {
    id: d.id, day: d.day, topic: d.topic || "", text: d.text || "", status: d.status,
    media: d.media || "photo", image: d.image || "", created_at: d.created_at || "",
    link: d.link || "", publish_at: d.publish_at || "", delivery: d.delivery || "",
    manual: !!d.manual, replaces: d.replaces || null, edited_at: d.edited_at || "",
    quote: d.quote || "", image_busy: !!d.image_busy, image_updated_at: d.image_updated_at || "", image_error: d.image_error || "",
    recipients: (d.messages || []).length, has_media: !!d.file_id,
  };
}

async function fetchTelegramFile(env, file_id) {
  const f = await tg(env, "getFile", { file_id });
  if (!f.ok) return null;
  const r = await fetch("https://api.telegram.org/file/bot" + env.BOT_TOKEN + "/" + f.result.file_path);
  if (!r.ok) return null;
  return { buf: await r.arrayBuffer(), path: f.result.file_path };
}

function fmtAlmaty(iso) {
  try {
    return new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " (Алматы)";
  } catch { return iso; }
}

async function refreshDraftMessages(env, d, suffix = "") {
  const pending = d.status === "pending" || d.status === "scheduled";
  const caption = (suffix ? d.text + "\n\n" + suffix : d.text).slice(0, 1024);
  for (const m of d.messages || []) {
    await tg(env, "editMessageCaption", {
      chat_id: m.chat_id, message_id: m.message_id, caption,
      reply_markup: pending ? buttons(d.id) : { inline_keyboard: [] },
    });
  }
}

async function applyEdit(env, d, newText, who) {
  d.text = String(newText).trim().slice(0, 1024);
  d.edited_at = new Date().toISOString();
  d.edited_by = who || "";
  await kvPut(env, "draft:" + d.id, d);
  await refreshDraftMessages(env, d, d.status === "scheduled" && d.publish_at ? "⏰ Запланировано: " + fmtAlmaty(d.publish_at) : "");
}

async function publishDraft(env, d, who) {
  if (d.status === "published") return { ok: false, error: "Уже опубликован: " + (d.link || "") };
  if (d.status === "cancelled") return { ok: false, error: "Черновик отменён" };
  if (d.status === "superseded") return { ok: false, error: "Вариант заменён новым" };
  if (d.status === "publishing") return { ok: false, error: "Публикация уже идёт" };
  if (!d.manual && (await kvGet(env, "published:" + d.day))) return { ok: false, error: "В этот день пост уже опубликован" };
  if (!d.file_id) {
    // файл ещё никому не отправлялся — загружаем сохранённый файл прямо в канал
    const buf = await env.KV.get("image:" + d.id, "arrayBuffer");
    if (!buf) return { ok: false, error: "У черновика нет файла" };
    const fd = new FormData();
    fd.append("chat_id", env.CHANNEL || "@Maryam_PsyEng");
    fd.append("caption", d.text);
    if (d.media === "video") { fd.append("video", new Blob([buf], { type: "video/mp4" }), "post.mp4"); fd.append("supports_streaming", "true"); }
    else fd.append("photo", new Blob([buf], { type: "image/jpeg" }), "post.jpg");
    const up = await tg(env, d.media === "video" ? "sendVideo" : "sendPhoto", fd, true);
    if (!up.ok) return { ok: false, error: up.description || "ошибка Telegram" };
    if (up.result.photo) d.file_id = up.result.photo[up.result.photo.length - 1].file_id;
    if (up.result.video) d.file_id = up.result.video.file_id;
    const mid0 = up.result.message_id;
    d.status = "published"; d.channel_message_id = mid0; d.link = "https://t.me/Maryam_PsyEng/" + mid0;
    d.published_at = new Date().toISOString(); d.published_by = who || "";
    await kvPut(env, "draft:" + d.id, d);
    if (!d.manual) await kvPut(env, "published:" + d.day, d.link);
    const h0 = await publishedHistory(env);
    h0.push({ date: d.day, at: d.published_at, source: d.source, topic: d.topic, message_id: mid0, link: d.link, text: d.text, draft_id: d.id, media: d.media || "photo", track: d.track || null });
    await kvPut(env, "history:published", h0);
    return { ok: true, link: d.link };
  }
  const prev = d.status;
  d.status = "publishing";
  await kvPut(env, "draft:" + d.id, d);
  const channel = env.CHANNEL || "@Maryam_PsyEng";
  const res = d.media === "video"
    ? await tg(env, "sendVideo", { chat_id: channel, video: d.file_id, caption: d.text, supports_streaming: true })
    : await tg(env, "sendPhoto", { chat_id: channel, photo: d.file_id, caption: d.text });
  if (!res.ok) {
    d.status = prev === "publishing" ? "pending" : prev;
    await kvPut(env, "draft:" + d.id, d);
    return { ok: false, error: res.description || "ошибка Telegram" };
  }
  const mid = res.result.message_id;
  d.status = "published";
  d.channel_message_id = mid;
  d.link = "https://t.me/Maryam_PsyEng/" + mid;
  d.published_at = new Date().toISOString();
  d.published_by = who || "";
  await kvPut(env, "draft:" + d.id, d);
  if (!d.manual) await kvPut(env, "published:" + d.day, d.link);
  const hist = await publishedHistory(env);
  hist.push({ date: d.day, at: d.published_at, source: d.source, model: d.model || "", pool_id: d.pool_id || null,
    topic: d.topic, message_id: mid, link: d.link, image: d.image || "", text: d.text, draft_id: d.id,
    media: d.media || "photo", track: d.track || null });
  await kvPut(env, "history:published", hist);
  await editDraftCaption(env, d, "✅ Опубликовано: " + d.link);
  return { ok: true, link: d.link };
}

async function cancelDraft(env, d, who) {
  if (d.status === "published") return { ok: false, error: "Пост уже опубликован" };
  if (d.status === "cancelled") return { ok: true };
  if (d.status === "superseded") return { ok: false, error: "Вариант уже заменён новым" };
  d.status = "cancelled";
  d.cancelled_at = new Date().toISOString();
  d.cancelled_by = who || "";
  await kvPut(env, "draft:" + d.id, d);
  await editDraftCaption(env, d, "❌ Отменено — в канал ничего не опубликовано.");
  return { ok: true };
}

async function redoDraft(env, d) {
  if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) return { ok: false, error: "Переделать можно только ожидающий черновик" };
  const prev = d.status;
  d.status = "redo_requested";
  await kvPut(env, "draft:" + d.id, d);
  const r = await dispatchWorkflow(env, { mode: "redo", draft_id: d.id, format: d.media === "video" ? "video" : "photo" });
  if (!r.ok) {
    d.status = prev;
    await kvPut(env, "draft:" + d.id, d);
    return { ok: false, error: "Не удалось запустить подготовку (" + (r.error || r.status) + ")" };
  }
  await editDraftCaption(env, d, "🔄 Готовлю новый вариант — он придёт через 1–3 минуты.");
  return { ok: true };
}

async function createRequest(env, spec) {
  const id = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await kvPut(env, "req:" + id, { id, created_at: new Date().toISOString(), ...spec });
  const r = await dispatchWorkflow(env, { mode: "create", request_id: id, format: spec.format === "video" ? "video" : "photo" });
  if (!r.ok) return { ok: false, error: "Не удалось запустить подготовку (" + (r.error || r.status) + ")" };
  return { ok: true, request_id: id };
}

async function adminApi(req, env, url) {
  const cors = {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const rl = await rlGet(env, ip);
  if (rl.n >= RL_MAX) return json({ ok: false, error: "Слишком много неверных попыток. Подождите 15 минут." }, 429, cors);
  const st = await authState(env);
  if (!(await verifyAdminKey(env, bearer(req), st))) {
    await rlFail(env, ip, rl);
    return json({ ok: false, error: "Неверный мастер-ключ" }, 401, cors);
  }
  const path = url.pathname;
  if (path === "/admin/sync" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    return adminSync(env, b, cors);
  }
  if (path === "/admin/auth-status") return json({ ok: true, master_synced: !!st.master, recovery_count: (st.recovery || []).length }, 200, cors);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  if (path === "/admin/meditations" || path.startsWith("/admin/meditations/")) {
    const mr = await medsAdminApi(env, path, req, body, cors);
    if (mr) return mr;
  }
  if (path === "/admin/site") {
    if (req.method !== "POST") return json({ ok: false, error: "method" }, 405, cors);
    const prev = (await kvGet(env, SITE_KV)) || {};
    const saved = { ...cleanSiteConfig(body || {}, prev), updatedAt: new Date().toISOString() };
    await kvPut(env, SITE_KV, saved);
    return json({ ok: true, updatedAt: saved.updatedAt, site: saved }, 200, cors);
  }
  if (path === "/admin/quotes" || path.startsWith("/admin/quotes/")) {
    const qr = await quotesApi(env, path, req, body, cors);
    if (qr) return qr;
  }
  if (path === "/admin/drafts") {
    const drafts = await listDrafts(env);
    const known = {};
    for (const u of reviewers(env)) known[u] = !!(await env.KV.get("user:" + u));
    return json({ ok: true, drafts: drafts.map(draftView), reviewers: await reviewerChats(env), known }, 200, cors);
  }
  if (path === "/admin/media") {
    const d = await kvGet(env, "draft:" + url.searchParams.get("id"));
    if (!d) return new Response("not found", { status: 404, headers: cors });
    let buf = null;
    const type = d.media === "video" ? "video/mp4" : "image/jpeg";
    if (d.file_id) { const f = await fetchTelegramFile(env, d.file_id); if (f) buf = f.buf; }
    if (!buf) buf = await env.KV.get("image:" + d.id, "arrayBuffer");
    if (!buf) return new Response("no media", { status: 404, headers: cors });
    return new Response(buf, { headers: { ...cors, "Content-Type": type, "Cache-Control": "private, max-age=60" } });
  }
  const d = body.id ? await kvGet(env, "draft:" + body.id) : null;
  if (path === "/admin/edit") {
    if (!d) return json({ ok: false, error: "Черновик не найден" }, 404, cors);
    if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) return json({ ok: false, error: "Править можно только ожидающий черновик" }, 400, cors);
    const t = String(body.text || "").trim();
    if (t.length < 10) return json({ ok: false, error: "Слишком короткий текст" }, 400, cors);
    if (t.length > 1024) return json({ ok: false, error: "Текст длиннее 1024 символов (ограничение подписи Telegram)" }, 400, cors);
    await applyEdit(env, d, t, "admin");
    return json({ ok: true, draft: draftView(d) }, 200, cors);
  }
  if (path === "/admin/publish") {
    if (!d) return json({ ok: false, error: "Черновик не найден" }, 404, cors);
    const r = await publishDraft(env, d, "admin");
    return json(r, r.ok ? 200 : 400, cors);
  }
  if (path === "/admin/cancel") {
    if (!d) return json({ ok: false, error: "Черновик не найден" }, 404, cors);
    const r = await cancelDraft(env, d, "admin");
    return json(r, r.ok ? 200 : 400, cors);
  }
  if (path === "/admin/redo") {
    if (!d) return json({ ok: false, error: "Черновик не найден" }, 404, cors);
    const r = await redoDraft(env, d);
    return json(r, r.ok ? 200 : 400, cors);
  }
  if (path === "/admin/image") {
    if (!d) return json({ ok: false, error: "Черновик не найден" }, 404, cors);
    const action = ["quote", "photo", "redraw"].includes(body.action) ? body.action : "";
    if (!action) return json({ ok: false, error: "Неизвестное действие" }, 400, cors);
    const quote = String(body.quote || "").trim();
    if (action === "quote" && (quote.length < 3 || quote.length > 200)) return json({ ok: false, error: "Надпись должна быть от 3 до 200 символов" }, 400, cors);
    if (action === "photo" && !body.image_b64) return json({ ok: false, error: "Нет фото" }, 400, cors);
    if (body.image_b64 && body.image_b64.length > 12e6) return json({ ok: false, error: "Фото слишком большое" }, 400, cors);
    if (action === "quote" && !body.image_b64) return json({ ok: false, error: "Нет картинки предпросмотра" }, 400, cors);
    // админка присылает готовую картинку из предпросмотра (canvas) — сохраняется ровно то, что видно
    const r = await requestImage(env, d, { action, quote, image_b64: action === "redraw" ? "" : body.image_b64, signature: !!body.signature, by: "admin" });
    return json(r, r.ok ? 200 : 400, cors);
  }
  if (path === "/admin/create") {
    const delivery = ["review", "now", "schedule"].includes(body.delivery) ? body.delivery : "review";
    const text = String(body.text || "").trim();
    const topic = String(body.topic || "").trim().slice(0, 200);
    if (!text && !topic) return json({ ok: false, error: "Укажите тему или текст" }, 400, cors);
    if (text.length > 1024) return json({ ok: false, error: "Текст длиннее 1024 символов" }, 400, cors);
    if (delivery === "schedule" && (!body.publish_at || isNaN(Date.parse(body.publish_at)))) return json({ ok: false, error: "Укажите дату и время" }, 400, cors);
    if (body.image_b64 && body.image_b64.length > 12e6) return json({ ok: false, error: "Картинка слишком большая" }, 400, cors);
    const spec = { topic, text, delivery, publish_at: body.publish_at || "", format: body.format === "video" ? "video" : "photo",
      image_b64: body.image_b64 || "", by: "admin" };
    const r = await createRequest(env, spec);
    return json(r, r.ok ? 200 : 400, cors);
  }
  return json({ ok: false, error: "unknown" }, 404, cors);
}

/* ---------- команды бота ---------- */
const HELP = "📝 Управление постами\n\n" +
  "/drafts — черновики, которые ждут решения\n" +
  "/new <тема> — бот сам напишет пост на эту тему и пришлёт черновик\n" +
  "/new <текст поста> — черновик с вашим текстом (если текст длиннее 200 символов или в несколько строк)\n" +
  "Пришлите фото с подписью — черновик с вашим фото и текстом\n" +
  "✏️ Изменить пост — кнопка под черновиком: бот попросит новый текст\n" +
  "🖼 Картинка — кнопка под черновиком: новая надпись, своё фото или перерисовать\n" +
  "/cancel — отменить правку\n" +
  "/prices — цены на сайте (можно изменить кнопками)\n\n" +
  "Можно просто ответить на черновик обычными словами: «Замени вспомните на помните», «Убери подпись из поста».\n" +
  "«Напиши пост» или «Напиши пост про границы» — подготовлю новый черновик.\n\n" +
  "В канал ничего не уходит без «✅ Опубликовать» (кроме поста, который вы сами запланировали в админке).";


async function deliverToReviewers(env, d) {
  if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) return;
  let sent = false;
  for (const rv of await reviewerChats(env)) {
    if ((d.messages || []).some((m) => String(m.chat_id) === String(rv.chat_id))) continue;
    const ok = d.file_id ? await sendDraftTo(env, d, rv.chat_id) : await sendStoredDraft(env, d, rv.chat_id);
    sent = sent || ok;
  }
  if (sent) await kvPut(env, "draft:" + d.id, d);
}


/* ---------- картинка черновика ---------- */
async function requestImage(env, d, spec) {
  if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) return { ok: false, error: "Картинку можно менять только у ожидающего черновика" };
  if (d.image_busy && Date.now() - Date.parse(d.image_busy_at || 0) < 10 * 60e3) return { ok: false, error: "Картинка уже обновляется" };
  const id = "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const req = { id, draft_id: d.id, action: spec.action, quote: spec.quote || "", signature: !!spec.signature,
    tg_photo: spec.tg_photo || "", has_upload: !!spec.image_b64, rendered: !!spec.image_b64, by: spec.by || "", created_at: new Date().toISOString(),
    show_signature: spec.show_signature !== false };
  await kvPut(env, "imgreq:" + id, req);
  if (spec.image_b64) {
    const bin = Uint8Array.from(atob(spec.image_b64.replace(/^data:[^,]+,/, "")), (c) => c.charCodeAt(0));
    await env.KV.put("imgupload:" + id, bin);
  }
  req.rendered_quote = spec.action === "quote";
  d.image_busy = id; d.image_busy_at = new Date().toISOString(); d.image_error = "";
  await kvPut(env, "draft:" + d.id, d);
  const r = await dispatchWorkflow(env, { mode: "image", request_id: id, draft_id: d.id });
  if (!r.ok) {
    d.image_busy = ""; await kvPut(env, "draft:" + d.id, d);
    return { ok: false, error: "Не удалось запустить обработку (" + (r.error || r.status) + ")" };
  }
  return { ok: true, request_id: id };
}

async function replaceDraftMedia(env, d, buf, media) {
  d.messages = d.messages || [];
  let file_id = null;
  const isVideo = media === "video";
  const markup = ["pending", "scheduled"].includes(d.status) ? buttons(d.id) : { inline_keyboard: [] };
  for (const m of d.messages) {
    const fd = new FormData();
    fd.append("chat_id", String(m.chat_id));
    fd.append("message_id", String(m.message_id));
    fd.append("media", JSON.stringify({ type: isVideo ? "video" : "photo", media: "attach://file", caption: d.text,
      ...(isVideo ? { supports_streaming: true } : {}) }));
    fd.append("reply_markup", JSON.stringify(markup));
    fd.append("file", new Blob([buf], { type: isVideo ? "video/mp4" : "image/jpeg" }), isVideo ? "post.mp4" : "post.jpg");
    const r = await tg(env, "editMessageMedia", fd, true);
    if (r.ok && r.result && typeof r.result === "object") {
      if (r.result.photo) file_id = r.result.photo[r.result.photo.length - 1].file_id;
      if (r.result.video) file_id = r.result.video.file_id;
    }
  }
  d.media = media;
  if (file_id) {
    d.file_id = file_id;
  } else {
    // сообщений нет или заменить не удалось — храним файл, file_id появится при следующей отправке
    d.file_id = null;
    await env.KV.put("image:" + d.id, buf);
  }
  if (file_id) await env.KV.put("image:" + d.id, buf);
}

async function handleCommand(env, msg) {
  const chat = msg.chat;
  const text = String(msg.text || msg.caption || "").trim();
  const reply = (t) => tg(env, "sendMessage", { chat_id: chat.id, text: t, disable_web_page_preview: true });
  if (!isReviewer(env, msg.from)) {
    if (/^\/(help|drafts|new)/.test(text)) { await reply("Эта команда доступна только Марьям и администратору."); return true; }
    return false;
  }

  const state = await kvGet(env, "edit:" + chat.id);
  if (state && /^\/cancel/.test(text)) { await env.KV.delete("edit:" + chat.id); await reply(state.kind ? "Изменение картинки отменено." : "Правка отменена."); return true; }
  if (state && state.kind === "quote" && !text.startsWith("/")) {
    await env.KV.delete("edit:" + chat.id);
    const d = await kvGet(env, "draft:" + state.draft_id);
    if (!d) { await reply("Черновик не найден."); return true; }
    if (msg.photo || text.length < 3 || text.length > 200) {
      await kvPut(env, "edit:" + chat.id, state);
      await reply("Нужна надпись текстом от 3 до 200 символов. Пришлите её ещё раз или /cancel."); return true;
    }
    const r = await requestImage(env, d, { action: "quote", quote: text, by: msg.from.username || String(msg.from.id) });
    await reply(r.ok ? "🎨 Рисую карточку с новой надписью — обновлю черновик через 1–3 минуты." : "Не получилось: " + r.error);
    return true;
  }
  if (state && state.kind === "photo") {
    if (!msg.photo) {
      if (text.startsWith("/")) return false;
      await reply("Пришлите, пожалуйста, фото (можно с подписью «подпись»). Отменить: /cancel"); return true;
    }
    await env.KV.delete("edit:" + chat.id);
    const d = await kvGet(env, "draft:" + state.draft_id);
    if (!d) { await reply("Черновик не найден."); return true; }
    const signature = /подпис/i.test(String(msg.caption || ""));
    const r = await requestImage(env, d, { action: "photo", tg_photo: msg.photo[msg.photo.length - 1].file_id, signature, by: msg.from.username || String(msg.from.id) });
    await reply(r.ok ? "📷 Ставлю ваше фото — обновлю черновик через 1–3 минуты." : "Не получилось: " + r.error);
    return true;
  }
  if (state && !text.startsWith("/") && !msg.photo) {
    await env.KV.delete("edit:" + chat.id);
    const d = await kvGet(env, "draft:" + state.draft_id);
    if (!d) { await reply("Черновик не найден."); return true; }
    if (!["pending", "scheduled", "waiting_reviewer"].includes(d.status)) { await reply("Этот черновик уже нельзя править."); return true; }
    if (text.length < 10 || text.length > 1024) { await reply("Текст должен быть от 10 до 1024 символов. Нажмите «✏️ Изменить пост» ещё раз."); return true; }
    await applyEdit(env, d, text, msg.from.username || String(msg.from.id));
    await reply("✏️ Текст обновлён, картинка прежняя. Черновик обновлён у всех проверяющих.");
    return true;
  }

  if (/^\/help/.test(text)) { await reply(HELP); return true; }

  if (/^\/drafts/.test(text)) {
    const list = (await listDrafts(env)).filter((d) => ["pending", "scheduled", "waiting_reviewer", "redo_requested"].includes(d.status));
    if (!list.length) { await reply("Сейчас нет черновиков, ожидающих решения."); return true; }
    const names = { pending: "ждёт решения", scheduled: "запланирован", waiting_reviewer: "ждёт проверяющего", redo_requested: "готовится новый вариант" };
    const lines = list.map((d) => "• " + d.day + " · " + (d.topic || "без темы") + " · " + (names[d.status] || d.status) + (d.media === "video" ? " · видео" : "") + "\n  " + d.text.slice(0, 90).replace(/\n/g, " ") + "…");
    await reply("📝 Черновики:\n\n" + lines.join("\n"));
    for (const d of list.slice(0, 10)) {
      if ((d.messages || []).some((m) => String(m.chat_id) === String(chat.id))) continue;
      if (d.status === "pending" || d.status === "scheduled") {
        if (d.file_id) await sendDraftTo(env, d, chat.id); else await sendStoredDraft(env, d, chat.id);
        await kvPut(env, "draft:" + d.id, d);
      }
    }
    return true;
  }

  if (/^\/new(\s|$|@)/.test(text)) {
    const arg = text.replace(/^\/new(@\w+)?/, "").trim();
    if (!arg && !msg.photo) { await reply("Напишите тему: /new благодарность\nили пришлите свой текст: /new <текст поста>\nили фото с подписью."); return true; }
    const manual = !!msg.photo || arg.length > 200 || arg.includes("\n");
    if (manual && !arg) { await reply("Добавьте подпись к фото — это будет текст поста."); return true; }
    if (arg.length > 1024) { await reply("Текст длиннее 1024 символов — сократите, пожалуйста."); return true; }
    const spec = { topic: manual ? "" : arg, text: manual ? arg : "", delivery: "review", format: "photo", by: msg.from.username || String(msg.from.id), reply_chat: String(chat.id) };
    if (msg.photo) spec.tg_photo = msg.photo[msg.photo.length - 1].file_id;
    const r = await createRequest(env, spec);
    await reply(r.ok ? "⏳ Готовлю черновик — пришлю через 1–3 минуты." : "Не получилось: " + r.error);
    return true;
  }

  if (msg.photo && msg.caption && !msg.caption.startsWith("/")) {
    const spec = { topic: "", text: String(msg.caption).trim().slice(0, 1024), delivery: "review", format: "photo", by: msg.from.username || String(msg.from.id),
      reply_chat: String(chat.id), tg_photo: msg.photo[msg.photo.length - 1].file_id };
    const r = await createRequest(env, spec);
    await reply(r.ok ? "⏳ Готовлю черновик с вашим фото — пришлю через 1–3 минуты." : "Не получилось: " + r.error);
    return true;
  }
  return false;
}

async function runScheduled(env) {
  const now = Date.now();
  for (const d of await listDrafts(env)) {
    if (d.status === "scheduled" && d.publish_at && Date.parse(d.publish_at) <= now) {
      await publishDraft(env, d, "schedule");
    }
  }
}

/* ================= Правки обычными словами (Gemini) и цены ================= */

const AI_MODELS = ["gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite"];
const OPEN_ST = ["pending", "scheduled", "waiting_reviewer"];

function escHtml(t) { return String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function stripTags(t) { return String(t || "").replace(/<\/?(?:b|i|u|s|code|blockquote)>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"); }
function safeHtml(t) {
  let s = escHtml(t);
  s = s.replace(/&lt;(\/?)(b|i|u|s|code|blockquote)&gt;/g, "<$1$2>");
  s = s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  return s;
}
function visibleLen(t) { return stripTags(t).length; }

async function geminiJSON(env, prompt) {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY не задан");
  let last = "";
  for (const model of AI_MODELS) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, responseMimeType: "application/json" } }),
      });
      if (!r.ok) { last = model + " HTTP " + r.status; continue; }
      const j = await r.json();
      const raw = j.candidates[0].content.parts.map((p) => p.text || "").join("");
      return JSON.parse(raw.replace(/^\s*\`\`\`(?:json)?\s*|\s*\`\`\`\s*$/g, ""));
    } catch (e) { last = model + " " + (e && e.message); }
  }
  throw new Error(last || "Gemini недоступен");
}

async function draftByMessage(env, chatId, messageId) {
  const direct = await env.KV.get("msg:" + chatId + ":" + messageId);
  if (direct) { const d = await kvGet(env, "draft:" + direct); if (d) return d; }
  for (const d of await listDrafts(env)) {
    if ((d.messages || []).some((m) => String(m.chat_id) === String(chatId) && String(m.message_id) === String(messageId))) return d;
  }
  return null;
}
async function rememberMessages(env, d) {
  for (const m of d.messages || []) await env.KV.put("msg:" + m.chat_id + ":" + m.message_id, d.id, { expirationTtl: 60 * 86400 });
}

async function openDrafts(env) {
  return (await listDrafts(env)).filter((d) => OPEN_ST.includes(d.status));
}

function editPrompt(d, instruction) {
  const quote = d.quote || "";
  return "Ты — редактор постов Telegram-канала Марьям Микаелян («Психолог · Энергопрактик · Ясновидящая»).\n" +
    "Ниже текущий текст поста (может содержать Telegram-HTML, например <b>заголовок</b>), текущая надпись на картинке-карточке и указание автора.\n\n" +
    "ТЕКСТ ПОСТА:\n\"\"\"\n" + d.text + "\n\"\"\"\n" +
    "НАДПИСЬ НА КАРТИНКЕ: \"\"\"" + (quote || "(не задана — выбери короткую цитату из поста, до 140 символов)") + "\"\"\"\n" +
    "ПОДПИСЬ «Марьям Микаелян» НА КАРТИНКЕ СЕЙЧАС: " + (d.show_signature === false ? "нет" : "есть") + "\n\n" +
    "УКАЗАНИЕ АВТОРА:\n\"\"\"\n" + instruction + "\n\"\"\"\n\n" +
    "Правила стиля:\n" +
    "- Первая строка поста — заголовок в <b>…</b>. Если автор просит заголовок — поставь именно его.\n" +
    "- Не используй обращения «мои любимые», «любимые мои», «дорогие мои», «мои хорошие» и похожие. Тон тёплый, но собранный: «мягко и уверенно».\n" +
    "- В тексте поста нет подписи «Марьям Микаелян» / @Maryam_PsyEng внизу, если автор сам не просит её добавить. На картинке подпись остаётся, если автор не просит убрать её именно с картинки.\n" +
    "- ВЫПОЛНИ указание автора буквально и полностью: если просят заменить слово — замени все такие слова (с учётом формы), если просят убрать что-то — убери. Если указание касается только заголовка или подписи, не меняй остальной текст без необходимости.\n" +
    "- Если автор просит убрать обращение из картинки — убери его из надписи на карточке.\n" +
    "- show_signature = false ТОЛЬКО если автор прямо просит убрать подпись «Марьям Микаелян» с картинки; иначе оставь текущее значение.\n" +
    "- Перед ответом сверь результат с указанием: все запрошенные изменения должны быть сделаны.\n" +
    "- Используй только Telegram-HTML теги <b>, <i>, <u>, <s>, <code>, <blockquote>; никакого markdown (**). Символы <, >, & вне тегов пиши как &lt;, &gt;, &amp;.\n" +
    "- Текст поста — не длиннее 1024 символов без учёта тегов.\n\n" +
    "Верни строго JSON:\n" +
    "{\"text\": \"обновлённый текст поста\", \"card_quote\": \"надпись на картинке\", \"image_changed\": true/false, \"show_signature\": true/false, \"summary\": \"одна короткая строка по-русски, что изменено\"}\n" +
    "image_changed = true, если изменилась надпись на картинке или подпись на картинке.";
}

async function sendDraftPreviewTo(env, d, chatId) {
  const before = (d.messages || []).length;
  const ok = d.file_id ? await sendDraftTo(env, d, chatId) : await sendStoredDraft(env, d, chatId);
  await kvPut(env, "draft:" + d.id, d);
  await rememberMessages(env, d);
  if (!ok) await tg(env, "sendMessage", { chat_id: chatId, text: "Обновлённый текст:\n\n" + stripTags(d.text) });
  return ok || before;
}

async function applyAiEdit(env, chat, d, instruction) {
  const say = (t) => tg(env, "sendMessage", { chat_id: chat.id, text: t, disable_web_page_preview: true });
  if (!OPEN_ST.includes(d.status)) { await say("Этот черновик уже нельзя править."); return; }
  await tg(env, "sendChatAction", { chat_id: chat.id, action: "typing" });
  let res;
  try { res = await geminiJSON(env, editPrompt(d, instruction)); }
  catch (e) { await say("Не получилось обработать правку — попробуйте ещё раз чуть позже или нажмите «✏️ Изменить пост», чтобы прислать готовый текст."); return; }

  const before = { quote: d.quote || "", sig: d.show_signature !== false };
  let text = safeHtml(String(res.text || "")).trim();
  if (!text || visibleLen(text) > 1024) text = d.text;
  const quote = stripTags(String(res.card_quote != null ? res.card_quote : before.quote)).trim().slice(0, 200);
  let sig = res.show_signature === false ? false : true;
  if (res.show_signature === undefined || res.show_signature === null) sig = before.sig;
  // подстраховка: простые указания выполняем сами, если модель их пропустила
  const instr = String(instruction);
  const rep = instr.match(/(?:замени|поменяй|исправь)\s+(?:слово\s+)?[«"]?([^«»"]+?)[»"]?\s+на\s+[«"]?([^«»"]+?)[»"]?\s*[.!]?$/i);
  const rep2 = !rep && instr.match(/^[«"]?([^«»"]+?)[»"]?\s+(?:замени|поменяй|исправь)\s+на\s+[«"]?([^«»"]+?)[»"]?\s*[.!]?$/i);
  if (rep || rep2) {
    const a = (rep || rep2)[1].trim(), b = (rep || rep2)[2].trim();
    if (a && stripTags(text).toLowerCase().includes(a.toLowerCase())) {
      const low = text.toLowerCase(), al = a.toLowerCase();
      let out = "", pos = 0, k;
      while ((k = low.indexOf(al, pos)) !== -1) {
        const m = text.slice(k, k + a.length);
        out += text.slice(pos, k) + (m[0] === m[0].toUpperCase() ? b[0].toUpperCase() + b.slice(1) : b);
        pos = k + a.length;
      }
      text = out + text.slice(pos);
    }
  }
  const sigParts = instr.split(/подпис/i);
  if (sigParts.length > 1 && /(убер|удал|без подпис)/i.test(instr) && !/(картинк|изображен|фото)/i.test(sigParts[1].split(/[,.]/)[0])) {
    text = text.replace(/\n*\s*(?:[—–-]\s*)?Марьям Микаелян\s*(?:\n\s*Психолог\s*·\s*Энергопрактик\s*·\s*Ясновидящая)?\s*$/i, "").trim();
  }
  if (sigParts.length > 1 && /(картинк|изображен)/i.test(instr) && /(оставь|остав|не убирай|не трогай)/i.test(instr)) sig = before.sig;
  const imageChanged = !!res.image_changed || (!!quote && quote !== before.quote) || sig !== before.sig;

  d.text = text;
  if (quote) d.quote = quote;
  d.show_signature = sig;
  d.edited_at = new Date().toISOString();
  d.edited_by = "ai";
  await kvPut(env, "draft:" + d.id, d);
  const summary = String(res.summary || "Правки внесены").slice(0, 200);

  if (imageChanged) {
    await refreshDraftMessages(env, d, "");
    await say("Приняла правки, обновляю картинку… (" + summary + ")");
    const r = await requestImage(env, d, { action: "restyle", quote: d.quote || "", show_signature: sig, by: "ai" });
    if (!r.ok) {
      await say("Текст обновлён, но картинку обновить не удалось: " + r.error);
      await sendDraftPreviewTo(env, d, chat.id);
    } else {
      d = await kvGet(env, "draft:" + d.id);
      d.ai_notify = String(chat.id);
      await kvPut(env, "draft:" + d.id, d);
    }
    return;
  }
  await refreshDraftMessages(env, d, "");
  await say("✏️ " + summary);
  await sendDraftPreviewTo(env, d, chat.id);
}

const NEW_POST_RE = /^\s*(?:напиши|сделай|создай|сгенерируй|подготовь|придумай|новый)\s+(?:мне\s+)?(?:новый\s+)?пост(?![а-яё])[\s:,—-]*(.*)$/isu;

async function handleReviewerFreeText(env, msg) {
  const chat = msg.chat;
  const text = String(msg.text || "").trim();
  const say = (t) => tg(env, "sendMessage", { chat_id: chat.id, text: t, disable_web_page_preview: true });

  const pstate = await kvGet(env, "price:" + chat.id);
  if (pstate && text && !text.startsWith("/")) {
    if (Date.now() - (pstate.at || 0) > 30 * 60e3) { await env.KV.delete("price:" + chat.id); }
    else {
      await env.KV.delete("price:" + chat.id);
      const price = text === "-" || text === "—" ? "" : text.slice(0, 40);
      const prices = (await kvGet(env, "prices")) || { prices: {} };
      prices.prices = prices.prices || {};
      prices.prices[pstate.plan_id] = { ...(prices.prices[pstate.plan_id] || {}), price };
      prices.updatedAt = new Date().toISOString();
      await kvPut(env, "prices", prices);
      await say("✅ Цена обновлена на сайте! «" + (PLAN_TITLES[pstate.plan_id] || pstate.plan_id) + "»: " + (price || "Цена уточняется"));
      return true;
    }
  }
  if (!text || text.startsWith("/")) return false;

  const m = text.match(NEW_POST_RE);
  if (m) {
    const topic = (m[1] || "").replace(/^(?:про|о|об|на тему)\s+/i, "").trim().slice(0, 200);
    const r = await createRequest(env, { topic, text: "", delivery: "review", format: "photo", by: msg.from.username || String(msg.from.id) });
    await say(r.ok ? "Пишу новый пост" + (topic ? " про «" + topic + "»" : "") + ", через минуту пришлю черновик." : "Не получилось: " + r.error);
    return true;
  }

  if (msg.reply_to_message) {
    const d = await draftByMessage(env, chat.id, msg.reply_to_message.message_id);
    if (d) { await applyAiEdit(env, chat, d, text); return true; }
  }

  const open = await openDrafts(env);
  const looksLikeEdit = /^(начни|убери|замени|поменяй|исправь|добавь|сделай|перепиши|сократи|измени|удали|вставь|пусть|надо|нужно|вместо)/i.test(text);
  if (open.length === 1 && looksLikeEdit) { await applyAiEdit(env, chat, open[0], text); return true; }
  if (open.length > 1 && looksLikeEdit) {
    await say("Сейчас ожидают решения несколько черновиков. Ответьте на сообщение нужного черновика и напишите правку.");
    return true;
  }

  await say("Я понимаю правки обычными словами 🙂\n\n• Ответьте на любой черновик и напишите, что изменить — например: «Замени вспомните на помните» или «Подпись убери из поста».\n• «Напиши пост» или «Напиши пост про границы» — подготовлю новый черновик.\n• /drafts — черновики, которые ждут решения\n• /prices — цены на сайте\n• /help — все команды");
  return true;
}

/* ---------- цены ---------- */
const PLAN_TITLES = {
  "base-topic": "Одна тема базы",
  "base-month": "Вся база эфиров — месяц",
  "base-3m": "Вся база эфиров — 3 месяца",
  "consult-intro": "Консультация-знакомство",
  "consult": "Индивидуальная консультация",
  "razbor": "Личный разбор",
  "club-month": "Клуб «Здравушки» — 1 месяц",
  "club-3m": "Клуб «Здравушки» — 3 месяца",
};
const PLAN_DEFAULTS = { "consult-intro": "888 ₽" };
const PLAN_GROUPS = { "base-topic": "База эфиров", "base-month": "База эфиров", "base-3m": "База эфиров", "consult-intro": "Консультации", "consult": "Консультации", "razbor": "Консультации", "club-month": "Клуб «Здравушки»", "club-3m": "Клуб «Здравушки»" };

function cleanPriceEntry(v) {
  const o = {};
  if (v && typeof v === "object") {
    if (typeof v.price === "string") o.price = v.price.trim().slice(0, 40);
    if (typeof v.title === "string" && v.title.trim()) o.title = v.title.trim().slice(0, 120);
    if (typeof v.period === "string") o.period = v.period.trim().slice(0, 120);
    if (typeof v.hidden === "boolean") o.hidden = v.hidden;
  } else if (typeof v === "string") o.price = v.trim().slice(0, 40);
  return o;
}

async function pricesApi(req, env) {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method === "GET") {
    const p = (await kvGet(env, "prices")) || { prices: {}, updatedAt: null };
    return json({ ok: true, prices: p.prices || {}, updatedAt: p.updatedAt || null }, 200, { ...cors, "Cache-Control": "no-store" });
  }
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405, cors);
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const rl = await rlGet(env, ip);
  if (rl.n >= RL_MAX) return json({ ok: false, error: "Слишком много неверных попыток. Подождите 15 минут." }, 429, cors);
  if (!(await verifyAdminKey(env, bearer(req)))) {
    await rlFail(env, ip, rl);
    return json({ ok: false, error: "Неверный мастер-ключ" }, 401, cors);
  }
  const body = await req.json().catch(() => ({}));
  const src = body.prices && typeof body.prices === "object" ? body.prices : null;
  if (!src) return json({ ok: false, error: "Нет цен" }, 400, cors);
  const cur = (await kvGet(env, "prices")) || { prices: {} };
  const out = { ...(cur.prices || {}) };
  for (const id of Object.keys(PLAN_TITLES)) if (id in src) out[id] = cleanPriceEntry(src[id]);
  const saved = { prices: out, updatedAt: new Date().toISOString() };
  await kvPut(env, "prices", saved);
  return json({ ok: true, ...saved }, 200, cors);
}

function priceButtons() {
  return { inline_keyboard: Object.keys(PLAN_TITLES).map((id) => [{ text: "✏️ " + PLAN_TITLES[id], callback_data: "price:" + id }]) };
}
async function pricesText(env) {
  const p = ((await kvGet(env, "prices")) || {}).prices || {};
  let out = "💰 Цены на сайте\n", group = "";
  for (const id of Object.keys(PLAN_TITLES)) {
    if (PLAN_GROUPS[id] !== group) { group = PLAN_GROUPS[id]; out += "\n" + group + ":\n"; }
    const e = p[id] || {};
    const price = e.price !== undefined ? e.price : (PLAN_DEFAULTS[id] || "");
    out += "• " + (e.title || PLAN_TITLES[id]) + " — " + (price || "Цена уточняется") + (e.hidden ? " (скрыт)" : "") + "\n";
  }
  return out + "\nНажмите на тариф, чтобы изменить цену.";
}

async function handlePricesCommand(env, msg) {
  const text = String(msg.text || "").trim();
  if (!/^\/prices(@\w+)?\s*$/.test(text)) return false;
  if (!isReviewer(env, msg.from)) { await tg(env, "sendMessage", { chat_id: msg.chat.id, text: "Эта команда доступна только Марьям и администратору." }); return true; }
  await tg(env, "sendMessage", { chat_id: msg.chat.id, text: await pricesText(env), reply_markup: priceButtons() });
  return true;
}

/* ================= План цитат на месяц ================= */
const QUOTES_KV = "quotes_plan";

function cleanQuoteItem(x, i) {
  const st = ["planned", "used", "skipped"].includes(x && x.status) ? x.status : "planned";
  return {
    id: String((x && x.id) || ("q" + Date.now().toString(36) + i)).slice(0, 40),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String((x && x.date) || "")) ? x.date : "",
    theme: String((x && x.theme) || "").trim().slice(0, 120),
    quote: String((x && x.quote) || "").replace(/\s+/g, " ").trim().slice(0, 300),
    status: st,
  };
}

async function quotesState(env) {
  return (await kvGet(env, QUOTES_KV)) || { items: [], updatedAt: null };
}

function quoteStyleOk(q) {
  const n = String(q || "").trim().split(/\s+/).filter(Boolean).length;
  const low = String(q || "").toLowerCase();
  return n >= 6 && n <= 26 && !/(любимые мои|мои любимые|дорогие мои|мои дорогие|мои хорошие)/.test(low) && !/степанов/.test(low);
}

async function generateQuotes(env, body) {
  const mode = body.mode === "month" ? "month" : "one";
  const existing = (Array.isArray(body.existingQuotes) ? body.existingQuotes : []).map((q) => String(q).slice(0, 200)).slice(-80);
  const style = "Голос — Марьям Микаелян, «Психолог · Энергопрактик · Ясновидящая». Тон тёплый, собранный, «мягко и уверенно». " +
    "Цитаты на русском, 100% оригинальные, 8–22 слова, ясные и образные, подходят для карточки 1080×1350. " +
    "Никогда не используй обращения «любимые мои», «мои любимые», «дорогие мои», «мои хорошие». Не копируй чужих авторов. Без эмодзи, без подписи, без кавычек по краям.";
  if (mode === "one") {
    const theme = String(body.theme || "").trim().slice(0, 120);
    const prompt = style + "\n" + (theme ? "Тема: " + theme + ".\n" : "Тема — любая из: спокойствие, внутренние границы, самоценность, тело и энергия, ясность, отношения, доверие, принятие себя.\n") +
      "Уже есть цитаты (не повторяй их мысли):\n" + (existing.map((q) => "- " + q).join("\n") || "—") +
      "\nВерни строго JSON: {\"theme\": \"тема\", \"quote\": \"цитата\"}";
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await geminiJSON(env, prompt);
      const q = String(r.quote || "").replace(/^[«"]|[»"]$/g, "").trim();
      if (quoteStyleOk(q)) return { theme: String(r.theme || theme || "").slice(0, 120), quote: q };
    }
    throw new Error("Не удалось получить подходящую цитату");
  }
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || "")) ? body.startDate : new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const prompt = style + "\nСоставь план из 30 разных цитат на 30 дней подряд. Темы чередуй: психология, внутренние границы, самоценность, тело и энергия, ясность, отношения, доверие, спокойствие, принятие себя, опора внутри.\n" +
    "Уже есть цитаты (не повторяй их мысли):\n" + (existing.map((q) => "- " + q).join("\n") || "—") +
    "\nВерни строго JSON: {\"items\": [{\"theme\": \"тема\", \"quote\": \"цитата\"}, ...]} — ровно 30 элементов.";
  const r = await geminiJSON(env, prompt);
  const list = (Array.isArray(r.items) ? r.items : []).filter((x) => x && quoteStyleOk(x.quote)).slice(0, 30);
  if (list.length < 20) throw new Error("Gemini вернул слишком мало подходящих цитат");
  const d0 = new Date(start + "T00:00:00Z");
  const items = list.map((x, i) => ({
    id: "q" + Date.now().toString(36) + i,
    date: new Date(d0.getTime() + i * 864e5).toISOString().slice(0, 10),
    theme: String(x.theme || "").slice(0, 120),
    quote: String(x.quote).replace(/^[«"]|[»"]$/g, "").trim(),
    status: "planned",
  }));
  return { items, startDate: start };
}

async function quotesApi(env, path, req, body, cors) {
  if (path === "/admin/quotes" && req.method === "GET") {
    const s = await quotesState(env);
    return json({ ok: true, items: s.items || [], updatedAt: s.updatedAt || null }, 200, cors);
  }
  if (path === "/admin/quotes" && req.method === "POST") {
    if (!Array.isArray(body.items)) return json({ ok: false, error: "Нет списка цитат" }, 400, cors);
    const items = body.items.slice(0, 400).map(cleanQuoteItem).filter((x) => x.quote);
    const updatedAt = new Date().toISOString();
    await kvPut(env, QUOTES_KV, { items, updatedAt });
    return json({ ok: true, updatedAt, count: items.length }, 200, cors);
  }
  if (path === "/admin/quotes/generate" && req.method === "POST") {
    try {
      const r = await generateQuotes(env, body);
      return json({ ok: true, ...r }, 200, cors);
    } catch (e) {
      return json({ ok: false, error: "Генерация не удалась: " + (e && e.message) }, 502, cors);
    }
  }
  if (path === "/admin/quotes/to-draft" && req.method === "POST") {
    const quote = String(body.quote || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (quote.length < 5) return json({ ok: false, error: "Пустая цитата" }, 400, cors);
    const r = await createRequest(env, { topic: String(body.theme || "").trim().slice(0, 120), text: "", delivery: "review", format: "photo",
      quote, quote_id: String(body.id || ""), by: "admin-quotes" });
    return json(r, r.ok ? 200 : 400, cors);
  }
  return null;
}

/* ================= Настройки сайта: темы, разделы, пауза автопостинга, реквизиты ================= */
const SITE_KV = "site_config";
const SITE_SECTIONS = ["welcome", "about", "certs", "requests", "path", "base", "club", "meditations", "plans", "booking", "reviews"];

function cleanSiteConfig(body, prev) {
  const out = { topics: prev.topics ?? null, sections: prev.sections ?? null, autopostPaused: !!prev.autopostPaused, contacts: prev.contacts ?? null };
  if (Array.isArray(body.topics)) {
    out.topics = body.topics.slice(0, 60).map((t, i) => ({
      id: String((t && t.id) || ("t" + Date.now().toString(36) + i)).replace(/[^\w-]/g, "").slice(0, 60) || ("t" + i),
      icon: String((t && t.icon) || "🌙").slice(0, 8),
      title: String((t && t.title) || "").trim().slice(0, 120),
      text: String((t && t.text) || "").trim().slice(0, 600),
      hidden: !!(t && t.hidden),
    })).filter((t) => t.title);
  } else if (body.topics === null) out.topics = null;
  if (body.sections && typeof body.sections === "object") {
    const s = {};
    for (const k of SITE_SECTIONS) s[k] = body.sections[k] !== false;
    out.sections = s;
  }
  if (typeof body.autopostPaused === "boolean") out.autopostPaused = body.autopostPaused;
  if (body.contacts && typeof body.contacts === "object") {
    const c = {};
    for (const k of ["kaspiPhone", "kaspiName", "cardRu", "googleCalendarUrl"]) if (typeof body.contacts[k] === "string") c[k] = body.contacts[k].trim().slice(0, 300);
    out.contacts = c;
  }
  return out;
}

async function sitePublicApi(req, env) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const s = (await kvGet(env, SITE_KV)) || {};
  return json({ ok: true, site: { topics: s.topics ?? null, sections: s.sections ?? null, autopostPaused: !!s.autopostPaused, contacts: s.contacts ?? null }, updatedAt: s.updatedAt || null }, 200, cors);
}

/* ================= Медитации (аудио и видео) ================= */
const MEDS_KV = "meditations_list";

function cleanMedItem(x, i) {
  return {
    id: String((x && x.id) || ("m" + Date.now().toString(36) + i)).replace(/[^\w-]/g, "").slice(0, 48) || ("m" + i),
    title: String((x && x.title) || "").trim().slice(0, 140),
    desc: String((x && x.desc) || "").trim().slice(0, 600),
    format: x && x.format === "video" ? "video" : "audio",
    src: String((x && x.src) || "").trim().slice(0, 600),
    duration: String((x && x.duration) || "").trim().slice(0, 32),
    tag: String((x && x.tag) || "").trim().slice(0, 48),
    access: x && x.access === "key" ? "key" : "open",
    hidden: !!(x && x.hidden),
  };
}

async function medsPublicApi(req, env) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const s = (await kvGet(env, MEDS_KV)) || { items: [], updatedAt: null };
  return json({ ok: true, items: Array.isArray(s.items) ? s.items : [], updatedAt: s.updatedAt || null }, 200, cors);
}

async function medsAdminApi(env, path, req, body, cors) {
  if (path === "/admin/meditations" && req.method === "GET") {
    const s = (await kvGet(env, MEDS_KV)) || { items: [], updatedAt: null };
    return json({ ok: true, items: Array.isArray(s.items) ? s.items : [], updatedAt: s.updatedAt || null }, 200, cors);
  }
  if (path === "/admin/meditations" && req.method === "POST") {
    if (!Array.isArray(body.items)) return json({ ok: false, error: "Нет списка медитаций" }, 400, cors);
    const items = body.items.slice(0, 200).map(cleanMedItem).filter((x) => x.title);
    const updatedAt = new Date().toISOString();
    await kvPut(env, MEDS_KV, { items, updatedAt });
    return json({ ok: true, updatedAt, count: items.length }, 200, cors);
  }
  if (path === "/admin/meditations/upload" && req.method === "POST") {
    if (!env.GH_DISPATCH_TOKEN || !env.GH_REPO) return json({ ok: false, error: "Загрузка на GitHub не настроена — вставьте прямую ссылку на аудио." }, 503, cors);
    const rawName = String(body.filename || "meditation.mp3");
    const extMatch = rawName.toLowerCase().match(/\.(mp3|m4a|ogg|wav|aac)$/);
    const ext = extMatch ? extMatch[1] : "mp3";
    const b64 = String(body.content_b64 || "").replace(/^data:[^,]+,/, "").replace(/\s+/g, "");
    if (!b64 || b64.length > 20 * 1024 * 1024) return json({ ok: false, error: "Файл пустой или больше 15 МБ — загрузите файл поменьше или вставьте ссылку." }, 400, cors);
    const base = rawName.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "audio";
    const filePath = "assets/meditations/" + base + "-" + Date.now().toString(36) + "." + ext;
    const ghUrl = "https://api.github.com/repos/" + env.GH_REPO + "/contents/" + filePath;
    const r = await fetch(ghUrl, {
      method: "PUT",
      headers: {
        "Authorization": "Bearer " + env.GH_DISPATCH_TOKEN,
        "Accept": "application/vnd.github+json",
        "User-Agent": "maryam-notify-worker",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "Upload meditation audio: " + filePath, content: b64, branch: "main" }),
    });
    if (!r.ok) {
      if (r.status === 403 || r.status === 404) {
        return json({ ok: false, needScope: true, error: "Токен бота настроен только на запуск действий GitHub — вставьте прямую ссылку на MP3/YouTube/Teleboss или загрузите файл в папку assets/meditations на GitHub." }, 403, cors);
      }
      return json({ ok: false, error: "GitHub вернул ошибку " + r.status }, 502, cors);
    }
    const [owner, repo] = env.GH_REPO.split("/");
    const liveUrl = "https://" + owner + ".github.io/" + repo + "/" + filePath;
    return json({ ok: true, url: liveUrl, path: filePath }, 200, cors);
  }
  return null;
}
