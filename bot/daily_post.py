#!/usr/bin/env python3
"""Ежедневный пост в Telegram-канал Марьям Микаелян (@Maryam_PsyEng).

Каждый день в 10:00 по Алматы (.github/workflows/daily-post.yml) бот сам пишет один
оригинальный пост через Gemini API и публикует его в канал. Если Gemini недоступен
или текст не прошёл проверку, публикуется пост из запаса content/daily_pool.json.
История публикаций хранится в content/daily_history.json, чтобы темы и тексты не повторялись.

Пробный прогон (ничего не публикует и не пишет историю):  python3 bot/daily_post.py --dry-run
Нужные переменные: GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (по умолчанию @Maryam_PsyEng).
"""
import difflib, hashlib, json, os, re, sys, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
POOL, HISTORY = ROOT / "content/daily_pool.json", ROOT / "content/daily_history.json"
DRY = "--dry-run" in sys.argv
FORCE = "--force" in sys.argv          # разрешить второй пост в тот же день
SITE = "https://avtomaster24bot-lab.github.io/maryam-psyeng/"
CONTACT = "@Maryam_psy_eng"
SIGNATURE = "Марьям Микаелян\nПсихолог · Энергопрактик · Ясновидящая"
MIN_LEN, MAX_LEN = 600, 1200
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


def choose_theme(history):
    used = [h.get("topic", "") for h in history]
    recent = set(used[-len(THEMES) + 5:]) if used else set()
    for t in THEMES:
        if t not in recent:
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
- Только русский язык, тёплый, бережный, живой голос, обращение «дорогие мои», «любимые» или похожее.
- Длина строго от 650 до 1050 символов, не длиннее! Считай символы.
- Лёгкие эмодзи (немного, по делу), можно короткий список или шаги практики.
- Полностью оригинальный текст: своя мысль, своя практика или вопрос к читателям.
- Никаких медицинских обещаний, диагнозов, гарантий результата, запугивания.
- Не упоминай других авторов и чужие проекты.
- {invite}
- В конце подпись ровно в две строки:
{SIGNATURE}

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


def clean(text):
    text = text.replace("**", "").replace("__", "").strip()
    text = re.sub(r"\n{3,}", "\n\n", text)
    if "Психолог · Энергопрактик · Ясновидящая" not in text:
        text += "\n\n" + SIGNATURE
    return text


def shorten(text):
    """Убирает абзацы перед подписью, пока текст не уложится в MAX_LEN (подпись сохраняется)."""
    sig = SIGNATURE
    body = text[: text.rfind(sig)].rstrip() if sig in text else text
    paras = body.split("\n\n")
    while len(paras) > 2 and len("\n\n".join(paras) + "\n\n" + sig) > MAX_LEN:
        paras.pop(-2) if len(paras) > 3 else paras.pop()
    return "\n\n".join(paras).rstrip() + "\n\n" + sig


def problems(text, history):
    p = []
    if not (MIN_LEN <= len(text) <= MAX_LEN):
        p.append(f"длина {len(text)}")
    low = text.lower()
    if any(b in low for b in BANNED):
        p.append("запрещённые слова")
    if len(re.findall(r"[а-яё]", low)) < 300:
        p.append("мало русского текста")
    if "мариам" in low or "микаэлян" in low:
        p.append("неверное написание имени")
    for h in history:
        if similar(text, h.get("text", "")) > 0.6:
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


def send(token, chat, text):
    import time
    for attempt in range(3):
        try:
            res = tg(token, "sendMessage", chat_id=chat, text=text, disable_web_page_preview="false")
            if res.get("ok"):
                return res["result"]["message_id"]
            raise RuntimeError("Telegram отказал: " + str(res.get("description")))
        except RuntimeError:
            raise
        except Exception as e:  # сетевой сбой: сообщение могло уйти — проверяем канал, прежде чем повторять
            print(f"Сбой сети при отправке ({type(e).__name__}), попытка {attempt + 1}. Проверяю канал…")
            time.sleep(8)
            found = channel_find(text)
            if isinstance(found, int):
                print("Пост всё же опубликован, id", found)
                return found
            if found == "unknown":
                raise RuntimeError("Не удалось проверить канал — повтор не делаю, чтобы не было дубля")
    raise RuntimeError("Отправить не удалось")


def main():
    history = load(HISTORY, [])
    day = today_local()
    if not DRY and not FORCE and any(h.get("date") == day for h in history):
        print(f"Сегодня ({day}) пост уже опубликован — пропускаю, чтобы не было дублей.")
        return 0

    theme = choose_theme(history)
    source, model, pool_id, topic, text = "gemini", "", None, theme, ""
    try:
        model, topic, text = gemini(theme, history)
        text = clean(text)
        if len(text) > MAX_LEN:
            text = shorten(text)
            print("Текст Gemini был длинным — сокращён до", len(text), "символов.")
        bad = problems(text, history)
        if bad:
            print("Текст Gemini не прошёл проверку:", ", ".join(bad), "— беру пост из запаса.")
            raise ValueError("проверка")
    except Exception as e:
        if not isinstance(e, ValueError):
            print("Gemini недоступен:", e, "— беру пост из запаса.")
        item = from_pool(history)
        source, model, pool_id, topic, text = "pool", "", item["id"], item["topic"], item["text"].strip()

    print(f"Источник: {source}{' (' + model + ')' if model else ''}; тема: {topic}; символов: {len(text)}")
    print("-----")
    print(text)
    print("-----")
    if DRY:
        print("[dry-run] Ничего не опубликовано.")
        return 0

    token = os.getenv("TELEGRAM_BOT_TOKEN", "")
    chat = os.getenv("TELEGRAM_CHAT_ID", "") or "@Maryam_PsyEng"
    if not token:
        print("TELEGRAM_BOT_TOKEN не задан — публиковать нечем.")
        return 1
    mid = send(token, chat, text)
    history.append({
        "date": day, "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": source, "model": model, "pool_id": pool_id, "topic": topic,
        "message_id": mid, "link": f"https://t.me/Maryam_PsyEng/{mid}",
        "sha1": hashlib.sha1(norm(text).encode()).hexdigest()[:12], "text": text,
    })
    HISTORY.write_text(json.dumps(history, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print(f"✅ опубликован пост: https://t.me/Maryam_PsyEng/{mid}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
