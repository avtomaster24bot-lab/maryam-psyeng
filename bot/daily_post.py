#!/usr/bin/env python3
"""Ежедневный черновик поста для Telegram-канала Марьям Микаелян (@Maryam_PsyEng).

Каждый день в 10:00 по Алматы (.github/workflows/daily-post.yml) бот готовит один
оригинальный пост через Gemini API (и картинку) и присылает его ЧЕРНОВИКОМ проверяющему
(по умолчанию Марьям, @Maryam_psy_eng) в личный чат с кнопками. В канал пост попадает
только после нажатия «✅ Опубликовать» (обрабатывает Cloudflare Worker bot/notify-worker.js). Если Gemini недоступен
или текст не прошёл проверку, публикуется пост из запаса content/daily_pool.json.
История публикаций хранится в content/daily_history.json, чтобы темы и тексты не повторялись.

Пробный прогон (ничего не публикует и не пишет историю):  python3 bot/daily_post.py --dry-run
Нужные переменные: GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (по умолчанию @Maryam_PsyEng).
"""
import difflib, hashlib, json, os, re, sys, urllib.parse, urllib.request

from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import daily_image  # noqa: E402
import daily_video  # noqa: E402
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
POOL, HISTORY = ROOT / "content/daily_pool.json", ROOT / "content/daily_history.json"
DRY = "--dry-run" in sys.argv
FORCE = "--force" in sys.argv          # разрешить второй пост в тот же день
FORCE_CARD = "--card" in sys.argv      # не обращаться к AI за картинкой, сразу карточка
SITE = "https://avtomaster24bot-lab.github.io/maryam-psyeng/"
CONTACT = "@Maryam_psy_eng"
SIGNATURE = "Марьям Микаелян\nПсихолог · Энергопрактик · Ясновидящая"
MIN_LEN, MAX_LEN = 600, 1000   # подпись к фото в Telegram — не больше 1024 символов
MODELS = ["gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash"]

THEMES = [
    "заземление и опора", "внутренний критик", "интуиция и как её слышать", "личные границы",
    "утренняя медитация", "благодарность", "энергия и усталость", "самоценность",
    "приглашение на консультацию-знакомство", "отпускание прошлого", "записи эфиров в базе на сайте",
    "тело как подсказка", "сравнение себя с другими", "намерение", "завершение дня перед сном",
    "род и семейные сценарии", "разрешение принимать", "медитация со свечой", "страх перемен",
    "внутренний ребёнок", "пауза перед реакцией", "PsyEng Word — английское слово о внутреннем состоянии",
    "отношения с собой", "тишина и информационный шум", "желания и сомнения", "природа и восстановление",
    "размышление над цитатой", "приглашение на эфиры", "прощение себя", "дыхательные практики",
    "доверие к жизни", "чувство вины", "одиночество и поддержка", "радость маленьких моментов",
    "сны и их символы как повод для размышления", "женская мягкость и сила", "привычки, которые питают",
    "честность с собой", "тревога о будущем", "новые начала в конце года",
]
INVITE_THEMES = {"приглашение на консультацию-знакомство", "записи эфиров в базе на сайте", "приглашение на эфиры"}
BANNED = ["степанов", "колесо успеха", "koleso", "вылеч", "излеч", "гарантир", "исцел", "100%"]



# ---------------------------------------------------------------- стиль Марьям (правила от 18.12.2026)
FAMILIAR = re.compile(
    r"(?:^|(?<=[\s,.!?…🌿✨🤍💫🌸🕊💛🙏]))(?:мои\s+(?:любимые|дорогие|хорошие|родные|милые)|(?:любимые|дорогие|хорошие|родные|милые)(?:\s+мои)?)"
    r"\s*[,!.…]*\s*", re.I)
GREET_TIME = re.compile(r"((?:доброе утро|добрый вечер|добрый день|доброй ночи|здравствуйте))\s*,\s*(?:мои\s+)?(?:любимые|дорогие|хорошие|родные|милые)(?:\s+мои)?\s*[,!.…]*", re.I)
SIG_LINE = re.compile(r"^\s*(?:[—–-]\s*)?(?:Марьям Микаелян|@Maryam_PsyEng|Психолог\s*·\s*Энергопрактик\s*·\s*Ясновидящая)\s*$", re.I)


def strip_html(t):
    return re.sub(r"</?(?:b|i|u|s|code|blockquote)>", "", t or "")


def visible_len(t):
    return len(strip_html(t).replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"))


def remove_familiar(text):
    """Убирает фамильярные обращения и делает первую букву предложения заглавной."""
    def fix_line(ln):
        ln = GREET_TIME.sub(lambda m: m.group(1) + "!", ln)
        new = FAMILIAR.sub("", ln)
        if new != ln:
            lead = re.match(r"^[^\w«\"(]*", new).group(0)
            rest = new[len(lead):]
            if rest:
                rest = rest[0].upper() + rest[1:]
            new = lead + rest
        return new
    return "\n".join(fix_line(ln) for ln in text.split("\n"))


def drop_signature(text):
    # подпись, попавшая в середину текста, тоже убирается
    text = re.sub(r"\n*\s*Марьям Микаелян\s*\n\s*Психолог\s*·\s*Энергопрактик\s*·\s*Ясновидящая\s*", "\n\n", text)
    lines = text.rstrip().split("\n")
    while lines and (not lines[-1].strip() or SIG_LINE.match(lines[-1])):
        lines.pop()
    return "\n".join(lines).rstrip()


def title_from(topic, text):
    t = (topic or "").strip()
    if not t or t == "свой текст":
        first = strip_html(text).strip().split("\n")[0]
        t = " ".join(first.split()[:5]).rstrip(".,:;!?…") or "Мысль дня"
    return t[0].upper() + t[1:]


def apply_style(text, topic="", add_title=True):
    """Заголовок <b>…</b> первой строкой, без фамильярных обращений, без подписи внизу."""
    text = (text or "").replace("\r", "").replace("**", "").replace("__", "").strip()
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") if "<b>" not in text and "</b>" not in text else text
    text = drop_signature(text)
    lines = text.split("\n")
    title = None
    m = re.match(r"^\s*<b>(.+?)</b>\s*$", lines[0]) if lines else None
    if m:
        title = m.group(1).strip()
        lines = lines[1:]
    body = "\n".join(lines).strip()
    body = remove_familiar(body)
    body = re.sub(r"\n{3,}", "\n\n", body).strip()
    if title:
        title = strip_html(remove_familiar(title)).strip() or title
    if not title and add_title:
        title = title_from(topic, body)
    return (("<b>" + title + "</b>\n\n") if title else "") + body


def caption_len_ok(text):
    return visible_len(text) <= 1024


def load(p, default):
    try:
        return json.loads(p.read_text("utf-8"))
    except Exception:
        return default


def norm(t):
    return re.sub(r"\s+", " ", t.lower()).strip()


def similar(a, b):
    return difflib.SequenceMatcher(None, norm(a), norm(b)).ratio()


def today_local():
    return datetime.now(ZoneInfo("Asia/Almaty")).date().isoformat()


TOPIC_STOP = {"и", "с", "в", "на", "о", "к", "как", "себя", "для", "что", "их", "перед", "над", "по"}


def topic_words(t):
    return {w[:5] for w in re.findall(r"[а-яёa-z]+", norm(t)) if w not in TOPIC_STOP and len(w) > 2}


def topic_taken(t, used):
    """Тема занята, если совпадает с недавней или пересекается с ней по ключевым словам
    (например «Внутренняя опора» и «Заземление и опора»)."""
    nt, wt = norm(t), topic_words(t)
    for u in used:
        nu = norm(u)
        if not nu:
            continue
        if nt == nu or similar(nt, nu) > 0.75 or (wt & topic_words(u)):
            return True
    return False


def recent_topics(history, days=14):
    from datetime import date, timedelta
    cutoff = (datetime.now(ZoneInfo("Asia/Almaty")).date() - timedelta(days=days)).isoformat()
    return [h.get("topic", "") for h in history if h.get("topic") and str(h.get("date") or "9999") >= cutoff]


def choose_theme(history):
    used = [h.get("topic", "") for h in history]
    recent = recent_topics(history) + used[-3:]
    for t in THEMES:
        if not topic_taken(t, recent):
            # чередуем: приглашения не чаще, чем раз в несколько дней
            if t in INVITE_THEMES and any(u in INVITE_THEMES for u in used[-3:]):
                continue
            return t
    return THEMES[len(history) % len(THEMES)]


def gemini(theme, history):
    key = os.getenv("GEMINI_API_KEY", "")
    if not key:
        raise RuntimeError("GEMINI_API_KEY не задан")
    recent = history[-20:]
    prev = "\n".join(f"- {h.get('topic','')}: {h.get('text','')[:120].replace(chr(10), ' ')}…" for h in recent) or "— пока нет"
    invite = ("Заверши мягким приглашением: сайт " + SITE + " и Telegram " + CONTACT + ".") if theme in INVITE_THEMES \
        else "Можно без приглашения; не добавляй ссылки, если они не нужны по смыслу."
    prompt = f"""Ты пишешь пост для Telegram-канала от лица Марьям Микаелян — «Психолог · Энергопрактик · Ясновидящая».
Тема сегодняшнего поста: {theme}.

Требования:
- Только русский язык, тёплый, но собранный и ясный тон — «мягко и уверенно».
- Первая строка — короткий заголовок поста (2–6 слов), обёрнутый в теги <b> и </b>, например: <b>Практика: тишина внутри</b>. Дальше с новой строки основной текст.
- НИКОГДА не используй обращения «мои любимые», «любимые мои», «дорогие мои», «мои хорошие», «мои дорогие» и похожие фамильярные обращения. Можно обращаться на «вы» без такого приветствия.
- Без форматирования markdown (никаких **): допустим только тег <b> в заголовке.
- Длина строго от 650 до 950 символов, не длиннее! Считай символы.
- Лёгкие эмодзи (немного, по делу), можно короткий список или шаги практики.
- Полностью оригинальный текст: своя мысль, своя практика или вопрос к читателям.
- Никаких медицинских обещаний, диагнозов, гарантий результата, запугивания.
- Не упоминай других авторов и чужие проекты.
- {invite}
- НЕ ставь подпись в конце (ни «Марьям Микаелян», ни @Maryam_PsyEng): подпись есть только на картинке.

Уже опубликованные недавно посты (не повторяй их темы, мысли и формулировки):
{prev}

Верни ответ строго в JSON: {{"topic": "короткое название темы", "text": "полный текст поста"}}"""
    body = json.dumps({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.95, "responseMimeType": "application/json"},
    }).encode()
    last = None
    for model in MODELS:
        try:
            req = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key})
            with urllib.request.urlopen(req, timeout=90) as r:
                res = json.loads(r.read().decode())
            raw = res["candidates"][0]["content"]["parts"][0]["text"]
            data = json.loads(raw)
            return model, str(data.get("topic") or theme), str(data["text"]).strip()
        except Exception as e:  # пробуем следующую модель
            last = f"{model}: {type(e).__name__} {getattr(e, 'code', '')}"
            print("Gemini не ответил —", last)
    raise RuntimeError(last or "Gemini недоступен")


def clean(text, topic=""):
    return apply_style(text, topic)


def shorten_to(text, limit):
    global MAX_LEN
    saved = MAX_LEN
    MAX_LEN = limit
    try:
        return shorten(text)
    finally:
        MAX_LEN = saved


def shorten(text):
    """Убирает абзацы перед подписью, пока текст не уложится в MAX_LEN (подпись сохраняется)."""
    paras = text.split("\n\n")
    while len(paras) > 2 and visible_len("\n\n".join(paras)) > MAX_LEN:
        paras.pop(-2) if len(paras) > 3 else paras.pop()
    return "\n\n".join(paras).rstrip()


def problems(text, history):
    p = []
    if not (MIN_LEN - 150 <= visible_len(text) <= MAX_LEN):
        p.append(f"длина {visible_len(text)}")
    low = text.lower()
    if any(b in low for b in BANNED):
        p.append("запрещённые слова")
    if not caption_len_ok(text):
        p.append("длиннее подписи Telegram")
    if FAMILIAR.search(strip_html(text)):
        p.append("фамильярное обращение")
    if not text.startswith("<b>"):
        p.append("нет заголовка")
    if "Марьям Микаелян" in text:
        p.append("подпись в тексте поста")
    if len(re.findall(r"[а-яё]", low)) < 300:
        p.append("мало русского текста")
    if "мариам" in low or "микаэлян" in low:
        p.append("неверное написание имени")
    for h in history:
        if similar(strip_html(text), strip_html(h.get("text", ""))) > 0.6:
            p.append("похож на прошлый пост")
            break
    return p


def from_pool(history):
    pool = load(POOL, [])
    used_ids = {h.get("pool_id") for h in history}
    used_topics = {h.get("topic") for h in history[-len(THEMES):]}
    fresh = [x for x in pool if x["id"] not in used_ids]
    if not fresh:  # запас закончился — берём самый давно использованный
        order = [h.get("pool_id") for h in history if h.get("pool_id")]
        fresh = sorted(pool, key=lambda x: order.index(x["id"]) if x["id"] in order else -1)
    pref = [x for x in fresh if x["topic"] not in used_topics] or fresh
    return pref[0]


def tg(token, method, **params):
    data = urllib.parse.urlencode(params).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}", data=data)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode())


def channel_find(text, tries=3):
    """Ищет текст среди последних постов публичного канала. Возвращает id поста, None (не найден) или 'unknown'."""
    import html, time
    head = norm(text)[:80]
    for i in range(tries):
        try:
            req = urllib.request.Request("https://t.me/s/Maryam_PsyEng", headers={"User-Agent": "Mozilla/5.0"})
            page = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
            for part in re.split(r'(?=data-post="Maryam_PsyEng/\d+")', page)[1:]:
                pid = re.search(r'data-post="Maryam_PsyEng/(\d+)"', part).group(1)
                tx = re.search(r'<div class="tgme_widget_message_text[^>]*>(.*?)</div>', part, re.S)
                if not tx:
                    continue
                body = html.unescape(re.sub(r"<br\s*/?>", "\n", tx.group(1)))
                body = html.unescape(re.sub(r"<[^>]+>", "", body))
                if head and head in norm(body):
                    return int(pid)
            return None
        except Exception as e:
            print("Не удалось прочитать страницу канала:", type(e).__name__)
            time.sleep(5)
    return "unknown"


def tg_photo(token, chat, photo_path, caption):
    import uuid
    boundary = "----maryam" + uuid.uuid4().hex
    parts = []
    for k, v in (("chat_id", chat), ("caption", caption)):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    data = Path(photo_path).read_bytes()
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="post.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'.encode() + data + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendPhoto", data=b"".join(parts),
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode())


def channel_latest_id():
    """id последнего поста на публичной странице канала, None если страница пустая, 'unknown' при ошибке."""
    try:
        req = urllib.request.Request("https://t.me/s/Maryam_PsyEng", headers={"User-Agent": "Mozilla/5.0"})
        page = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
        ids = [int(x) for x in re.findall(r'data-post="Maryam_PsyEng/(\d+)"', page)]
        return max(ids) if ids else None
    except Exception as e:
        print("Не удалось прочитать страницу канала:", type(e).__name__)
        return "unknown"


def send(token, chat, text, photo_path):
    """Публикует фото с подписью. При сетевом сбое проверяет канал и не повторяет вслепую."""
    import time
    for attempt in range(3):
        try:
            res = tg_photo(token, chat, photo_path, text)
            if res.get("ok"):
                return res["result"]["message_id"]
            raise RuntimeError("Telegram отказал: " + str(res.get("description")))
        except RuntimeError:
            raise
        except Exception as e:
            print(f"Сбой сети при отправке ({type(e).__name__}), попытка {attempt + 1}. Проверяю канал…")
            time.sleep(8)
            found = channel_find(text)
            if isinstance(found, int):
                print("Пост всё же опубликован, id", found)
                return found
            if found == "unknown":
                raise RuntimeError("Не удалось проверить канал — повтор не делаю, чтобы не было дубля")
    raise RuntimeError("Отправить не удалось")


WORKER = os.getenv("DRAFT_WORKER_URL", "https://maryam-notify.avtomaster24bot.workers.dev").rstrip("/")


def arg_value(name, default=""):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return default


def job(path, body=None, params=None):
    secret = os.getenv("JOB_SECRET", "")
    url = WORKER + path + ("?" + urllib.parse.urlencode(params) if params else "")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if body is not None else "GET",
                                 headers={"X-Job-Secret": secret, "Content-Type": "application/json",
                                          "User-Agent": "maryam-daily-post"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def send_draft(token, chat, photo_path, caption, draft_id, media="photo"):
    import uuid
    boundary = "----maryam" + uuid.uuid4().hex
    field, fname, ctype, method = ("video", "post.mp4", "video/mp4", "sendVideo") if media == "video"         else ("photo", "post.jpg", "image/jpeg", "sendPhoto")
    markup = json.dumps({"inline_keyboard": [[
        {"text": "✅ Опубликовать", "callback_data": "pub:" + draft_id},
        {"text": "🔄 Переделать", "callback_data": "redo:" + draft_id},
        {"text": "❌ Отменить", "callback_data": "cancel:" + draft_id},
    ], [
        {"text": "✏️ Изменить пост", "callback_data": "edit:" + draft_id},
        {"text": "🖼 Картинка", "callback_data": "img:" + draft_id},
    ]]}, ensure_ascii=False)
    parts = []
    fields = [("chat_id", str(chat)), ("caption", caption), ("reply_markup", markup)]
    if "<b>" in caption or "</b>" in caption or "<i>" in caption:
        fields.append(("parse_mode", "HTML"))
    for k, v in fields:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    data = Path(photo_path).read_bytes()
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{fname}"\r\nContent-Type: {ctype}\r\n\r\n'.encode() + data + b"\r\n")
    if media == "video":
        for k, v in (("supports_streaming", "true"), ("width", "720"), ("height", "1280"), ("duration", "20")):
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}", data=b"".join(parts),
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode())


def merged_history(repo_hist, kv_hist):
    seen = {(h.get("message_id")) for h in repo_hist}
    out = list(repo_hist)
    for h in kv_hist or []:
        if h.get("message_id") not in seen:
            out.append(h)
    return out


def with_drafts(history, state):
    """Добавляет темы всех черновиков за ~14 дней (ожидающие, заменённые, отменённые...),
    чтобы генератор не повторял недавние темы, даже если пост не был опубликован."""
    out = list(history)
    seen = {(h.get("draft_id")) for h in out if h.get("draft_id")}
    texts = {norm(h.get("text", "")) for h in out}
    for d in (state or {}).get("recent_drafts") or []:
        if d.get("draft_id") in seen or norm(d.get("text", "")) in texts:
            continue
        out.append(d)
    return out



BT = chr(96) * 3


def today_moscow():
    return datetime.now(ZoneInfo("Europe/Moscow")).date().isoformat()


AUTOPOST_PAUSED = False


def planned_quote_today():
    """Цитата из плана на сегодня (дата по Москве: ежедневный запуск в 06:00 МСК).
    Заодно запоминает, включена ли в админке «Пауза автопостинга»."""
    global AUTOPOST_PAUSED
    if not os.getenv("JOB_SECRET"):
        return None
    try:
        res = job("/job/quotes-today", params={"date": today_moscow()})
        AUTOPOST_PAUSED = bool(res.get("autopostPaused"))
        it = res.get("item")
        return it if it and it.get("quote") else None
    except Exception as e:
        print("План цитат недоступен:", e, "— обычная генерация.")
        return None


def mark_quote_used(item, draft_id=""):
    if not item or DRY or not os.getenv("JOB_SECRET"):
        return
    try:
        job("/job/quotes-used", {"id": item.get("id"), "status": "used", "draft_id": draft_id})
        print("Цитата плана отмечена использованной:", item.get("date"))
    except Exception as e:
        print("Не удалось отметить цитату:", e)


def gemini_around_quote(quote, theme, history):
    """Пост, раскрывающий заданную цитату. Возвращает (model, topic, text)."""
    key = os.getenv("GEMINI_API_KEY", "")
    if not key:
        raise RuntimeError("GEMINI_API_KEY не задан")
    prev = "\n".join(f"- {h.get('topic','')}" for h in history[-10:]) or "—"
    prompt = f"""Ты пишешь пост для Telegram-канала от лица Марьям Микаелян — «Психолог · Энергопрактик · Ясновидящая».
Главная мысль поста — эта цитата: «{quote}».
Тема: {theme or "по смыслу цитаты"}.

Требования:
- Только русский язык, тёплый, но собранный и ясный тон — «мягко и уверенно».
- Первая строка — короткий заголовок (2–6 слов) в тегах <b> и </b>.
- Включи саму цитату в текст дословно, отдельной строкой в тегах <i>…</i>.
- Раскрой мысль цитаты: наблюдение, мягкая практика или вопрос к читателям.
- НИКОГДА не используй «мои любимые», «любимые мои», «дорогие мои», «мои хорошие», «мои дорогие».
- Без markdown, без подписи в конце текста, без медицинских обещаний, без упоминания других авторов.
- Длина строго от 650 до 950 символов.
- Полностью оригинальный текст.
Недавние темы (не повторяй их):
{prev}

Верни строго JSON: {{"topic": "тема", "text": "текст поста"}}"""
    last = ""
    for model in ("gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite"):
        try:
            req = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                data=json.dumps({"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                                 "generationConfig": {"temperature": 0.8, "responseMimeType": "application/json"}}).encode(),
                headers={"Content-Type": "application/json", "x-goog-api-key": key}, method="POST")
            with urllib.request.urlopen(req, timeout=90) as r:
                j = json.loads(r.read().decode())
            raw = "".join(p.get("text", "") for p in j["candidates"][0]["content"]["parts"])
            data = json.loads(re.sub(r"^\s*" + BT + r"(?:json)?\s*|\s*" + BT + r"\s*$", "", raw))
            return model, str(data.get("topic") or theme or "цитата дня"), str(data["text"]).strip()
        except Exception as e:
            last = f"{model}: {e}"
    raise RuntimeError(last)


def post_for_quote(item, history):
    quote = item["quote"].strip()
    theme = (item.get("theme") or "").strip()
    try:
        model, topic, text = gemini_around_quote(quote, theme, history)
        text = clean(text, topic)
        if len(text) > MAX_LEN:
            text = shorten(text)
        if problems(text, history):
            raise ValueError("проверка")
        g = {"source": "gemini+quote", "model": model, "pool_id": None}
    except Exception as e:
        print("Пост вокруг цитаты не получился:", e, "— собираю текст из цитаты.")
        title = (theme[:1].upper() + theme[1:]) if theme else "Мысль дня"
        text = (f"<b>{title}</b>\n\n<i>{quote}</i>\n\n"
                "Остановитесь на минуту и прислушайтесь к себе. Что откликается в этих словах именно сегодня?\n\n"
                "Сделайте медленный вдох и спокойный выдох. Позвольте себе быть бережными к себе — мягко и уверенно.")
        topic = theme or "цитата дня"
        g = {"source": "quote-plan", "model": "", "pool_id": None}
    if quote.lower() not in strip_html(text).lower():
        lines = text.split("\n", 1)
        text = lines[0] + "\n\n<i>" + quote + "</i>\n" + (lines[1] if len(lines) > 1 else "")
    text = fit_caption(apply_style(text, topic))
    return g, topic, text

def generate(history, avoid_texts=()):
    theme = choose_theme(history)
    source, model, pool_id, topic, text = "gemini", "", None, theme, ""
    hist_plus = history + [{"topic": "", "text": t} for t in avoid_texts]
    try:
        model, topic, text = gemini(theme, hist_plus)
        text = clean(text, topic)
        if len(text) > MAX_LEN:
            text = shorten(text)
            print("Текст Gemini был длинным — сокращён до", len(text), "символов.")
        bad = problems(text, hist_plus)
        if topic_taken(topic, recent_topics(hist_plus)):
            bad = bad + ["тема уже была за последние 14 дней: " + str(topic)]
        if bad:
            print("Текст Gemini не прошёл проверку:", ", ".join(bad), "— беру пост из запаса.")
            raise ValueError("проверка")
    except Exception as e:
        if not isinstance(e, ValueError):
            print("Gemini недоступен:", e, "— беру пост из запаса.")
        item = from_pool(hist_plus)
        source, model, pool_id, topic, text = "pool", "", item["id"], item["topic"], item["text"].strip()
    if len(text) > 1024:
        text = shorten_to(text, 1024)
    return {"source": source, "model": model, "pool_id": pool_id, "topic": topic, "text": text}



def fit_caption(text):
    """Ручной текст: добавляет подпись, если её нет, и укладывает в 1024 символа."""
    text = text.replace("\r", "").strip()
    if visible_len(text) > 1024:
        text = text[:1020].rsplit(" ", 1)[0].rstrip(" ,.;") + "…"
    return text


def custom_image(b64, out_path):
    """Своя картинка: приводим к 4:5 (1080×1350), без наложения подписи."""
    import base64, io
    from PIL import Image, ImageOps
    img = Image.open(io.BytesIO(base64.b64decode(b64)))
    img = ImageOps.exif_transpose(img).convert("RGB")
    img = ImageOps.fit(img, (1080, 1350), method=Image.LANCZOS)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "JPEG", quality=90, optimize=True)
    return "custom", ""


def create_post(req_id):
    """Новый пост из админки или команды бота: тема (AI), свой текст и/или своя картинка."""
    import base64, secrets
    if not os.getenv("JOB_SECRET"):
        print("JOB_SECRET не задан."); return 1
    rq = job("/job/request", params={"id": req_id}).get("request") or {}
    day = today_local()
    state = job("/job/state", params={"day": day})
    history = with_drafts(merged_history(load(HISTORY, []), state.get("history")), state)
    fmt = rq.get("format") if rq.get("format") in ("photo", "video") else "photo"
    delivery = rq.get("delivery") or "review"

    plan_quote = None
    if rq.get("quote"):
        plan_quote = {"id": rq.get("quote_id") or "", "quote": rq["quote"], "theme": rq.get("topic") or "", "date": ""}
        g, topic, text = post_for_quote(plan_quote, history)
    elif rq.get("text"):
        text = fit_caption(rq["text"])
        topic = rq.get("topic") or "свой текст"
        g = {"source": "manual", "model": "", "pool_id": None}
    else:
        topic = rq.get("topic") or choose_theme(history)
        g = None
        try:
            model, t2, text = gemini(topic, history)
            text = clean(text, t2 or topic)
            if len(text) > MAX_LEN:
                text = shorten(text)
            if problems(text, history) or (not rq.get("topic") and topic_taken(t2, recent_topics(history))):
                raise ValueError("проверка")
            g = {"source": "gemini", "model": model, "pool_id": None}
            topic = t2 or topic
        except Exception as e:
            print("Gemini недоступен или текст не подошёл:", e, "— беру пост из запаса.")
            item = from_pool(history)
            g = {"source": "pool", "model": "", "pool_id": item["id"]}
            topic, text = item["topic"], item["text"].strip()
        text = fit_caption(apply_style(text, topic))
    print(f"Новый пост ({g['source']}); тема: {topic}; символов: {len(text)}; куда: {delivery}")
    print("-----"); print(text); print("-----")

    out_dir = Path(os.getenv("DAILY_OUT_DIR", "/tmp/maryam-daily"))
    draft_id = day.replace("-", "") + "-" + secrets.token_hex(3)
    photo = out_dir / f"{draft_id}.jpg"
    if rq.get("image_b64"):
        img_kind, img_model = custom_image(rq["image_b64"], photo)
    else:
        img_kind, img_model = daily_image.make_image(topic, text, photo, force_card=FORCE_CARD or bool(plan_quote), day=draft_id,
                                                     quote=plan_quote["quote"] if plan_quote else None)
    print("Картинка:", img_kind)
    media_path, track = photo, None
    if fmt == "video":
        track = daily_video.pick_track(history).name
        media_path = out_dir / f"{draft_id}.mp4"
        daily_video.make_video(photo, daily_video.MUSIC / track, media_path)
    if DRY:
        print("[dry-run] Ничего не отправлено."); return 0

    token = os.getenv("TELEGRAM_BOT_TOKEN", "")
    if not token:
        print("TELEGRAM_BOT_TOKEN не задан."); return 1
    job("/job/draft", {"id": draft_id, "day": day, "text": text, "topic": topic, "source": g["source"],
                       "model": g["model"], "pool_id": g["pool_id"], "image": img_kind, "replaces": None,
                       "media": fmt, "track": track, "manual": True, "delivery": delivery})
    messages, file_id = [], None
    if delivery == "review":
        for rv in state.get("reviewers") or []:
            res = send_draft(token, rv["chat_id"], media_path, text, draft_id, media=fmt)
            if res.get("ok"):
                m = res["result"]
                messages.append({"chat_id": str(rv["chat_id"]), "message_id": m["message_id"]})
                file_id = file_id or (m["photo"][-1]["file_id"] if m.get("photo") else (m.get("video") or {}).get("file_id"))
                print(f"📨 черновик {draft_id} отправлен @{rv.get('username') or rv['chat_id']}")
            else:
                print("Не удалось отправить черновик:", res.get("description"))
    body = {"id": draft_id, "file_id": file_id, "messages": messages,
            "status": "pending" if messages else "waiting_reviewer"}
    if not file_id:
        body["image_b64"] = base64.b64encode(media_path.read_bytes()).decode()
        body["media"] = fmt
    job("/job/sent", body)
    if plan_quote and plan_quote.get("id"):
        mark_quote_used(plan_quote, draft_id)
    if delivery in ("now", "schedule"):
        res = job("/job/publish", {"id": draft_id, "delivery": delivery, "publish_at": rq.get("publish_at") or ""})
        print("Публикация:", res)
    print("Готово.")
    return 0


def daily_post_plain(t):
    return re.sub(r"</?(?:b|i|u|s|code|blockquote)>", "", t or "")

def image_job(req_id, preview=False):
    """Меняет только картинку черновика: новая надпись, своё фото или перерисовка. Текст поста не меняется."""
    import base64, secrets
    if not os.getenv("JOB_SECRET"):
        print("JOB_SECRET не задан."); return 1
    res = job("/job/image-request", params={"id": req_id})
    rq, d = res.get("request") or {}, res.get("draft") or {}
    action = rq.get("action")
    out_dir = Path(os.getenv("DAILY_OUT_DIR", "/tmp/maryam-daily"))
    out_dir.mkdir(parents=True, exist_ok=True)
    photo = out_dir / f"img-{req_id}.jpg"
    quote = d.get("quote") or None
    kind = d.get("image") or "card"
    try:
        if action == "quote" and not rq.get("image_b64"):
            quote = re.sub(r"\s+", " ", rq.get("quote") or "").strip()
            daily_image.render_preview_card(d.get("text", ""), photo, seed=d.get("id"), quote=quote,
                                             signature=d.get("show_signature", True) is not False)
            kind = "card"
        elif action == "photo" or (action == "quote" and rq.get("image_b64")):
            if not rq.get("image_b64"):
                raise RuntimeError("фото не получено")
            src = out_dir / f"src-{req_id}"
            src.write_bytes(base64.b64decode(rq["image_b64"]))
            daily_image.photo_image(src, photo, signature=bool(rq.get("signature")))
            if action == "quote":
                kind, quote = "card", re.sub(r"\s+", " ", rq.get("quote") or "").strip()
            else:
                kind, quote = "custom", ""
        elif action == "restyle":
            # правка из чата: новая надпись и/или подпись на карточке (или своё фото с изменённой подписью)
            show_sig = rq.get("show_signature", True) is not False
            quote = re.sub(r"\s+", " ", rq.get("quote") or "").strip() or None
            src_b64 = rq.get("image_b64") or (res.get("current_b64") if d.get("image") == "custom" else "")
            if src_b64 and d.get("image") == "custom":
                src = out_dir / f"src-{req_id}"
                # своё фото не перерисовываем (подпись на нём уже такая, как выбрано при загрузке)
                photo.write_bytes(base64.b64decode(src_b64))
                kind, quote = "custom", ""
            else:
                daily_image.render_preview_card(daily_post_plain(d.get("text", "")), photo, seed=d.get("id"), quote=quote, signature=show_sig)
                kind = "card"
        elif action == "redraw":
            kind, _ = daily_image.make_image(d.get("topic", ""), d.get("text", ""), photo, force_card=FORCE_CARD,
                                             day=d.get("id", "") + "-" + secrets.token_hex(2), quote=quote,
                                             signature=d.get("show_signature", True) is not False)
        elif action == "preview":
            if res.get("current_b64") and not rq.get("quote"):
                photo.write_bytes(base64.b64decode(res["current_b64"]))
            else:
                daily_image.render_preview_card(d.get("text", ""), photo, seed=d.get("id"), quote=rq.get("quote") or quote)
            Path(os.environ.get("PREVIEW_OUT", "/tmp/preview.jpg")).write_bytes(photo.read_bytes())
            print("Предпросмотр готов.")
            return 0
        else:
            raise RuntimeError("неизвестное действие " + str(action))

        media_path = photo
        if d.get("media") == "video":
            track = d.get("track") or daily_video.pick_track([]).name
            media_path = out_dir / f"img-{req_id}.mp4"
            daily_video.make_video(photo, daily_video.MUSIC / track, media_path)
        body = {"draft_id": d.get("id"), "request_id": req_id, "media": d.get("media") or "photo",
                "media_b64": base64.b64encode(media_path.read_bytes()).decode(),
                "preview_b64": base64.b64encode(photo.read_bytes()).decode(),
                "image": kind, "quote": quote or ""}
        job("/job/image-done", body)
        print("Картинка черновика", d.get("id"), "обновлена:", action)
        return 0
    except Exception as e:
        print("Ошибка обработки картинки:", e)
        if action != "preview":
            try:
                job("/job/image-done", {"draft_id": d.get("id"), "request_id": req_id, "error": str(e)[:200]})
            except Exception:
                pass
        return 1

def main():
    """Готовит черновик поста с картинкой и отправляет его проверяющему в личный чат с ботом.
    В канал ничего не публикует: публикация — только по кнопке «✅ Опубликовать»."""
    import base64, secrets
    mode = arg_value("--mode", os.getenv("DRAFT_MODE", "daily")) or "daily"
    redo_id = arg_value("--draft-id", os.getenv("REDO_DRAFT_ID", ""))
    if mode == "image":
        return image_job(arg_value("--request-id", os.getenv("REQUEST_ID", "")))
    if mode == "create":
        return create_post(arg_value("--request-id", os.getenv("REQUEST_ID", "")))
    day = today_local()
    repo_hist = load(HISTORY, [])

    state = None
    if not DRY:
        if not os.getenv("JOB_SECRET"):
            print("JOB_SECRET не задан — черновик некуда сохранить."); return 1
        state = job("/job/state", params={"day": day, "draft_id": redo_id})
    history = with_drafts(merged_history(repo_hist, (state or {}).get("history")), state)

    replaces, avoid = None, []
    fmt = arg_value("--format", os.getenv("DRAFT_FORMAT", "auto")) or "auto"
    if not DRY:
        if state.get("published_today") and not FORCE:
            print(f"Сегодня ({day}) пост уже опубликован ({state['published_today']}) — новый черновик не нужен.")
            return 0
        cur = state.get("current_draft")
        if mode == "redo":
            old = state.get("draft")
            if not old:
                print("Черновик для переделки не найден:", redo_id); return 1
            if old.get("status") not in ("redo_requested", "pending"):
                print("Черновик", redo_id, "в статусе", old.get("status"), "— переделка не нужна."); return 0
            day = old.get("day", day)
            if fmt not in ("photo", "video"):
                fmt = old.get("media") or "photo"   # замена сохраняет тип: фото или видео
            replaces = redo_id
            avoid = [old.get("text", "")]
            history = history + [{"topic": old.get("topic", ""), "text": old.get("text", ""), "pool_id": old.get("pool_id")}]
        elif cur and cur.get("status") in ("pending", "waiting_reviewer", "redo_requested", "publishing", "created") and not FORCE:
            print(f"Черновик на сегодня ({day}) уже есть, статус: {cur.get('status')} — второй не создаю.")
            return 0
    elif any(h.get("date") == day for h in repo_hist):
        print(f"(dry-run) Сегодня ({day}) пост уже был опубликован — тема не повторится.")

    plan_quote = planned_quote_today() if mode == "daily" else None
    if mode == "daily" and AUTOPOST_PAUSED and not FORCE:
        print("⏸ Ежедневные черновики поставлены на паузу в админке («⚙️ Сайт и темы») — черновик не создаю.")
        return 0
    if plan_quote:
        print("В плане цитат на", today_moscow(), "есть цитата:", plan_quote["quote"])
        g, topic, text = post_for_quote(plan_quote, history)
    else:
        g = generate(history, avoid)
        text, topic = g["text"], g["topic"]
    print(f"Источник: {g['source']}{' (' + g['model'] + ')' if g['model'] else ''}; тема: {topic}; символов: {len(text)}")
    print("-----"); print(text); print("-----")

    if fmt not in ("photo", "video"):
        from datetime import date
        fmt = "video" if date.fromisoformat(day).weekday() == 6 else "photo"   # воскресенье — видео
    print("Формат черновика:", "видео (воскресный пост)" if fmt == "video" else "фото")

    out_dir = Path(os.getenv("DAILY_OUT_DIR", "/tmp/maryam-daily"))
    draft_id = day.replace("-", "") + "-" + secrets.token_hex(3)
    photo = out_dir / f"{draft_id}.jpg"
    img_kind, img_model = daily_image.make_image(topic, text, photo, force_card=FORCE_CARD or bool(plan_quote), day=draft_id,
                                                 quote=plan_quote["quote"] if plan_quote else None)
    print(f"Картинка: {'AI (' + img_model + ')' if img_kind == 'ai' else 'фирменная карточка'} → {photo}")
    media_path, track = photo, None
    if fmt == "video":
        track = daily_video.pick_track(history).name
        media_path = out_dir / f"{draft_id}.mp4"
        daily_video.make_video(photo, daily_video.MUSIC / track, media_path)
        info = daily_video.probe(media_path)
        print(f"Видео: {media_path} · музыка {track} · {info['format']['duration']} с · {int(info['format']['size']) // 1024} КБ")
    if DRY:
        print("[dry-run] Черновик никому не отправлен, в канал ничего не опубликовано.")
        return 0

    token = os.getenv("TELEGRAM_BOT_TOKEN", "")
    if not token:
        print("TELEGRAM_BOT_TOKEN не задан."); return 1
    job("/job/draft", {"id": draft_id, "day": day, "text": text, "topic": topic, "source": g["source"],
                       "model": g["model"], "pool_id": g["pool_id"], "image": img_kind, "replaces": replaces,
                       "media": fmt, "track": track})

    reviewers = state.get("reviewers") or []
    messages, file_id = [], None
    caption = text
    for rv in reviewers:
        res = send_draft(token, rv["chat_id"], media_path, caption, draft_id, media=fmt)
        if res.get("ok"):
            m = res["result"]
            messages.append({"chat_id": str(rv["chat_id"]), "message_id": m["message_id"]})
            if m.get("photo"):
                file_id = m["photo"][-1]["file_id"]
            elif m.get("video"):
                file_id = m["video"]["file_id"]
            print(f"📨 черновик {draft_id} отправлен проверяющему @{rv.get('username') or rv['chat_id']}")
        else:
            print("Не удалось отправить черновик:", res.get("description"))

    body = {"id": draft_id, "file_id": file_id, "messages": messages,
            "status": "pending" if messages else "waiting_reviewer"}
    if not messages:
        body["image_b64"] = base64.b64encode(media_path.read_bytes()).decode()
        body["media"] = fmt
        print("Проверяющий ещё не нажимал /start у бота — черновик сохранён и будет отправлен после его /start.")
    job("/job/sent", body)
    mark_quote_used(plan_quote, draft_id)
    print("Готово. В канал ничего не публиковалось.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
