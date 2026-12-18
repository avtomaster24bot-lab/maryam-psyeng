#!/usr/bin/env python3
"""Картинка к ежедневному посту Марьям Микаелян.

1) Пробуем сгенерировать изображение через Gemini (модели с поддержкой картинок) по теме дня.
2) Если не получилось — рисуем фирменную карточку (градиент в цветах сайта, цитата из поста).
В обоих случаях снизу добавляется нежная подпись «Марьям Микаелян».
Результат — JPEG 1080×1350 (4:5).
"""
import base64, io, json, math, os, random, re, urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "assets/fonts"
LOGO = ROOT / "assets/brand/logo-512.png"
W, H = 1080, 1350

IMAGE_MODELS = ["gemini-2.5-flash-image", "gemini-3.1-flash-image", "gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"]

PLUM = (46, 26, 54)
PLUM2 = (75, 46, 90)
VIOLET = (107, 63, 115)
GOLD = (201, 164, 92)
GOLD2 = (233, 211, 160)
CREAM = (251, 246, 240)
ROSE = (232, 180, 188)


def font(name, size, weight=None):
    f = ImageFont.truetype(str(FONTS / name), size)
    if weight:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    return f


# ---------------------------------------------------------------- AI image
def ai_image(topic, text):
    key = os.getenv("GEMINI_API_KEY", "")
    if not key:
        raise RuntimeError("GEMINI_API_KEY не задан")
    gist = re.sub(r"\s+", " ", text)[:300]
    prompt = (
        "Create a vertical 4:5 illustration for a spiritual psychology Telegram post.\n"
        f"Topic (Russian): {topic}. Post excerpt: {gist}\n"
        "Style: soft, luminous, dreamy spiritual and energy aesthetic; warm golden light, lavender and soft plum tones, "
        "gentle glow, bokeh, nature (flowers, trees, sky, water, light rays). "
        "If a person appears, show only an elegant silhouette or a figure seen from far or from behind, no visible face, "
        "not resembling any real person. Painterly, harmonious, calming, premium look.\n"
        "Absolutely no text, no letters, no words, no captions, no watermark, no logo, no frame, no signature."
    )
    body_base = {"contents": [{"parts": [{"text": prompt}]}]}
    last = None
    for model in IMAGE_MODELS:
        for cfg in ({"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "4:5"}},
                    {"responseModalities": ["TEXT", "IMAGE"]}):
            body = dict(body_base, generationConfig=cfg)
            try:
                req = urllib.request.Request(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    data=json.dumps(body).encode(),
                    headers={"Content-Type": "application/json", "x-goog-api-key": key})
                with urllib.request.urlopen(req, timeout=150) as r:
                    res = json.loads(r.read().decode())
                for cand in res.get("candidates", []):
                    for part in cand.get("content", {}).get("parts", []):
                        if "inlineData" in part:
                            img = Image.open(io.BytesIO(base64.b64decode(part["inlineData"]["data"]))).convert("RGB")
                            return model, img
                last = f"{model}: изображение не вернулось"
            except urllib.error.HTTPError as e:
                last = f"{model}: HTTP {e.code}"
                if e.code in (400, 404):
                    continue  # возможно, не подошёл параметр — пробуем без него
                break
            except Exception as e:
                last = f"{model}: {type(e).__name__}"
                break
        print("Картинка Gemini не получилась —", last)
    raise RuntimeError(last or "нет изображения")


def fit_4x5(img):
    return ImageOps.fit(img, (W, H), method=Image.LANCZOS, centering=(0.5, 0.5))


# ---------------------------------------------------------------- signature
def add_signature(img):
    img = img.convert("RGBA")
    # мягкое затемнение снизу, чтобы подпись читалась на любом фоне
    grad = Image.new("L", (1, H))
    for y in range(H):
        t = max(0.0, (y - H * 0.78) / (H * 0.22))
        grad.putpixel((0, y), int(150 * t * t))
    shade = Image.new("RGBA", (W, H), (30, 16, 36, 255))
    shade.putalpha(grad.resize((W, H)))
    img = Image.alpha_composite(img, shade)

    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    f = font("MarckScript-Regular.ttf", 64)
    name = "Марьям Микаелян"
    bb = d.textbbox((0, 0), name, font=f)
    tw = bb[2] - bb[0]
    x = (W - tw) / 2 - bb[0]
    y = H - 150
    # тонкие золотые линии по бокам
    cy = y + (bb[3] + bb[1]) / 2
    gap = 36
    for x1, x2 in ((W * 0.12, (W - tw) / 2 - gap), ((W + tw) / 2 + gap, W * 0.88)):
        d.line((x1, cy, x2, cy), fill=GOLD2 + (150,), width=2)
        for px in (x1 if x1 > W * 0.2 else x2,):
            pass
    d.text((x + 2, y + 3), name, font=f, fill=(20, 10, 26, 140))
    d.text((x, y), name, font=f, fill=(255, 244, 222, 235))
    img = Image.alpha_composite(img, layer)
    return img.convert("RGB")


# ---------------------------------------------------------------- fallback card
STEP = re.compile(r"^(затем|потом|далее|после|сначала|попробуйте|представьте|сделайте|сядьте|встаньте|закройте|положите|запишите|вспомните|выберите|повторите|идите|смотрите|спросите|начните|обратите)", re.I)
GREET = re.compile(r"^(?:(?:Доброе утро|Добрый вечер|Добрый день)\s*,\s*)?(?:Дорогие мои|Любимые мои|Мои любимые|Мои хорошие|Мои дорогие|Любимые|Дорогие|Друзья)\s*[,!.…]\s*", re.I)
BULLET = re.compile(r"^\s*([•\-–—▪▫*]|\d|[0-9]️⃣|[\u2600-\u27BF\U0001F300-\U0001FAFF]\uFE0F?\u20E3)")


def pick_quote(text):
    text = re.sub(r"</?(?:b|i|u|s|code|blockquote)>", "", text or "")
    body = text.split("Марьям Микаелян")[0]
    cands = []
    for raw in body.split("\n"):
        if BULLET.match(raw) or raw.strip().endswith(":"):
            continue
        ln = re.sub(r"^[^\w«\"(\[]+", "", raw).strip()
        if not ln or re.match(r"^(https?://|@|#)", ln):
            continue
        for sent in re.split(r"(?<=[.!?…])\s+", ln):
            sent = sent.strip()
            sent = GREET.sub("", sent).strip()
            if sent:
                sent = sent[0].upper() + sent[1:]
            if not (30 <= len(sent) <= 140) or sent.endswith("?") or STEP.match(sent) or sent[0].islower():
                continue
            score = 0
            if "—" in sent:
                score += 2
            if re.search(r"\b(вы|вас|себе|себя|внутри|душ|сердц|сил)", sent, re.I):
                score += 1
            if len(sent) <= 100:
                score += 1
            cands.append((score, sent))
    if not cands:
        first = re.sub(r"^[^\w«\"]+", "", body.strip().split("\n")[0]).strip()
        return (first or "Возвращайтесь к себе").rstrip(".")
    best = max(c[0] for c in cands)
    pool = [c[1] for c in cands if c[0] == best]
    return random.choice(pool[:3]).rstrip(".")


def wrap(d, text, f, max_w):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=f) <= max_w:
            cur = t
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def gradient():
    img = Image.new("RGB", (W, H))
    px = img.load()
    top, mid, bot = (58, 34, 68), PLUM, (24, 12, 30)
    for y in range(H):
        t = y / (H - 1)
        if t < 0.5:
            k = t / 0.5
            c = tuple(int(top[i] + (mid[i] - top[i]) * k) for i in range(3))
        else:
            k = (t - 0.5) / 0.5
            c = tuple(int(mid[i] + (bot[i] - mid[i]) * k) for i in range(3))
        for x in range(W):
            px[x, y] = c
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    g.ellipse((W * 0.35, -H * 0.15, W * 1.25, H * 0.45), fill=VIOLET + (170,))
    g.ellipse((-W * 0.4, H * 0.65, W * 0.55, H * 1.2), fill=ROSE + (80,))
    g.ellipse((W * 0.2, H * 0.25, W * 0.8, H * 0.75), fill=GOLD + (40,))
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    return Image.alpha_composite(img.convert("RGBA"), glow)


def card(text, seed=None, quote=None):
    rnd = random.Random(seed)
    img = gradient()
    d = ImageDraw.Draw(img)
    # звёздная пыль
    for _ in range(90):
        x, y = rnd.uniform(0, W), rnd.uniform(0, H)
        r = rnd.uniform(1, 3.2)
        a = rnd.randint(50, 170)
        d.ellipse((x - r, y - r, x + r, y + r), fill=GOLD2 + (a,))
    # тонкая рамка
    m = 54
    d.rounded_rectangle((m, m, W - m, H - m), radius=36, outline=GOLD2 + (120,), width=2)
    d.rounded_rectangle((m + 14, m + 14, W - m - 14, H - m - 14), radius=28, outline=GOLD2 + (50,), width=1)

    if LOGO.exists():
        logo = Image.open(LOGO).convert("RGBA").resize((190, 190), Image.LANCZOS)
        img.alpha_composite(logo, (int((W - 190) / 2), 120))

    quote = quote or pick_quote(text)
    size = 92
    while True:
        f = font("CormorantGaramond-Italic.ttf", size, 500)
        lines = wrap(d, "«" + quote + "»", f, W - 260)
        if len(lines) <= 6 or size <= 56:
            break
        size -= 4
    lh = int(size * 1.18)
    total = lh * len(lines)
    y = 640 - total / 2 + 40
    # декоративные кавычки-линии
    for ln in lines:
        tw = d.textlength(ln, font=f)
        d.text(((W - tw) / 2 + 2, y + 3), ln, font=f, fill=(15, 8, 20, 120))
        d.text(((W - tw) / 2, y), ln, font=f, fill=CREAM + (255,))
        y += lh
    # разделитель
    cy = y + 40
    d.line((W / 2 - 120, cy, W / 2 - 18, cy), fill=GOLD + (200,), width=2)
    d.line((W / 2 + 18, cy, W / 2 + 120, cy), fill=GOLD + (200,), width=2)
    d.polygon([(W / 2, cy - 9), (W / 2 + 9, cy), (W / 2, cy + 9), (W / 2 - 9, cy)], outline=GOLD2 + (230,))
    fs = font("CormorantGaramond.ttf", 40, 500)
    sub = "П с и х о л о г   ·   Э н е р г о п р а к т и к   ·   Я с н о в и д я щ а я".replace(" ", "")
    sub = "Психолог · Энергопрактик · Ясновидящая"
    tw = d.textlength(sub, font=fs)
    d.text(((W - tw) / 2, cy + 30), sub, font=fs, fill=GOLD2 + (230,))
    return img.convert("RGB")


def make_image(topic, text, out_path, force_card=False, day="", quote=None, signature=True):
    """Создаёт картинку (AI или карточку) и сохраняет JPEG. Возвращает (вид, модель)."""
    kind, model = "card", ""
    img = None
    if not force_card:
        try:
            model, raw = ai_image(topic, text)
            img = fit_4x5(raw)
            kind = "ai"
        except Exception as e:
            print("AI-картинка недоступна:", e, "— рисую фирменную карточку.")
    if img is None:
        img = card(text, seed=day or topic, quote=quote)
    if signature:
        img = add_signature(img)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "JPEG", quality=90, optimize=True, progressive=True)
    return kind, model


def render_preview_card(text, out_path, seed=None, quote=None, signature=True):
    """Фирменная карточка с подписью — ровно то, что уходит в черновик."""
    img = card(text, seed=seed, quote=quote)
    if signature:
        img = add_signature(img)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "JPEG", quality=90, optimize=True, progressive=True)
    return out_path


def photo_image(src_path, out_path, signature=False):
    """Своё фото: обрезка до 4:5, по желанию — подпись «Марьям Микаелян»."""
    img = fit_4x5(ImageOps.exif_transpose(Image.open(src_path)).convert("RGB"))
    if signature:
        img = add_signature(img)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "JPEG", quality=90, optimize=True, progressive=True)
    return out_path
