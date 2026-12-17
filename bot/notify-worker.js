/**
 * Прокси-бот уведомлений для сайта Марьям Микаелян (Cloudflare Worker, бесплатный тариф).
 * Сайт отправляет заявку сюда → воркер пересылает её в Telegram Марьям. Токен бота хранится
 * в секретах воркера и НЕ виден на сайте.
 *
 * Установка (10 минут):
 * 1. @BotFather → /newbot → получить токен. Написать боту /start с аккаунта Марьям.
 * 2. Получатель — только Марьям (@Maryam_psy_eng). Узнать её chat_id: открыть https://api.telegram.org/bot<ТОКЕН>/getUpdates после /start.
 * 3. dash.cloudflare.com → Workers → Create → вставить этот код → Deploy.
 * 4. Settings → Variables: секреты BOT_TOKEN, CHAT_ID; переменная ALLOWED_ORIGIN = https://avtomaster24bot-lab.github.io
 * 5. Вписать адрес воркера в assets/js/config.js → notifyEndpoint.
 */
export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return new Response("ok", { headers: cors });
    let body; try { body = await req.json(); } catch { return new Response("bad json", { status: 400, headers: cors }); }
    const text = String(body.text || "").slice(0, 3500);
    if (!text) return new Response("empty", { status: 400, headers: cors });
    // Пока не задан CHAT_ID (или BOT_TOKEN), отвечаем ошибкой — сайт тогда откроет Telegram Марьям с готовым текстом.
    if (!env.BOT_TOKEN || !env.CHAT_ID) return new Response("not configured", { status: 503, headers: cors });
    const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.CHAT_ID, text: text + "\n\n🌐 " + (body.page || "") })
    });
    return new Response(r.ok ? "sent" : "error", { status: r.ok ? 200 : 502, headers: cors });
  }
};
