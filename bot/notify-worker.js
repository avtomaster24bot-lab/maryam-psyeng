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

async function tg(env, method, body, isForm = false) {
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
    if (res.result.photo) d.file_id = res.result.photo[res.result.photo.length - 1].file_id;
    if (res.result.video) d.file_id = res.result.video.file_id;
    d.status = "pending";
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
    d.status = "pending";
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
    const dayDone = await kvGet(env, "published:" + d.day);
    if (dayDone) { await answer("Сегодня пост уже опубликован: " + dayDone, true); return; }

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
    await kvPut(env, "published:" + d.day, d.link);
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
  await answer("Неизвестная кнопка");
}

async function onMessage(env, msg) {
  const chat = msg.chat || {};
  await rememberUser(env, msg.from, chat);
  if (chat.type !== "private") return;
  const text = String(msg.text || "");
  if (/^\/start/.test(text)) {
    const who = isReviewer(env, msg.from) ? "reviewer" : "guest";
    const greet = who === "reviewer"
      ? "Здравствуйте, Марьям! 🌿\n\nЯ бот вашего сайта. Сюда будут приходить:\n• заявки и записи с сайта;\n• черновики ежедневных постов с кнопками «✅ Опубликовать», «🔄 Переделать», «❌ Отменить».\n\nБез вашего «Опубликовать» в канал ничего не уходит. 🤍"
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
    };
    await kvPut(env, "draft:" + id, d);
    return json({ ok: true });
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
    d.status = body.status || (d.messages.length ? "pending" : "waiting_reviewer");
    if (body.image_b64) {
      const bin = Uint8Array.from(atob(body.image_b64), (c) => c.charCodeAt(0));
      await env.KV.put("image:" + d.id, bin);
    }
    await kvPut(env, "draft:" + d.id, d);
    await kvPut(env, "day:" + d.day, d.id);
    if (d.status === "waiting_reviewer") {
      const w = (await kvGet(env, "drafts:waiting")) || [];
      if (!w.includes(d.id)) w.push(d.id);
      await kvPut(env, "drafts:waiting", w);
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
  },
};
