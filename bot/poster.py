#!/usr/bin/env python3
"""Автопостинг в Telegram-канал Марьям Микаелян (@Maryam_PsyEng).

Берёт посты из content/queue.json (формируется в admin.html → «Генератор постов» → «В очередь бота»),
публикует те, у которых approved: true и наступило время publish_at, и отмечает их в content/posted.json.

Запуск вручную:   TELEGRAM_BOT_TOKEN=... TELEGRAM_CHAT_ID=@Maryam_PsyEng python3 bot/poster.py
Пробный прогон:   python3 bot/poster.py --dry-run
Автоматически:    .github/workflows/poster.yml (секреты TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в настройках репозитория).
Бот должен быть добавлен администратором канала с правом публикации.
"""
import json, os, sys, urllib.request, urllib.parse
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUEUE, POSTED = ROOT / "content/queue.json", ROOT / "content/posted.json"
DRY = "--dry-run" in sys.argv

def load(p, default):
    try: return json.loads(p.read_text("utf-8"))
    except Exception: return default

def send(token, chat, item):
    if item.get("photo"):
        data = {"chat_id": chat, "photo": item["photo"], "caption": item["text"][:1024]}
        method = "sendPhoto"
    else:
        data = {"chat_id": chat, "text": item["text"], "disable_web_page_preview": "false"}
        method = "sendMessage"
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}", data=urllib.parse.urlencode(data).encode())
    with urllib.request.urlopen(req, timeout=30) as r:
        res = json.loads(r.read().decode())
    if not res.get("ok"): raise RuntimeError(res)
    return res["result"]["message_id"]

def main():
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN", ""), os.getenv("TELEGRAM_CHAT_ID", "@Maryam_PsyEng")
    if not token and not DRY:
        print("TELEGRAM_BOT_TOKEN не задан — пропускаю (добавьте секрет в Settings → Secrets → Actions)."); return 0
    queue, posted = load(QUEUE, []), load(POSTED, {})
    now, sent = datetime.now(timezone.utc), 0
    for item in queue:
        pid = item.get("id")
        if not pid or pid in posted or not item.get("approved"): continue
        try: when = datetime.fromisoformat(item["publish_at"].replace("Z", "+00:00"))
        except Exception: continue
        if when.tzinfo is None: when = when.replace(tzinfo=timezone.utc)
        if when > now: continue
        if DRY: print("[dry-run] опубликовал бы:", pid, item["text"][:80].replace("\n", " ")); continue
        mid = send(token, chat, item)
        posted[pid] = {"message_id": mid, "at": now.isoformat()}; sent += 1
        print("✅ опубликован", pid, "→ message", mid)
    if sent: POSTED.write_text(json.dumps(posted, ensure_ascii=False, indent=1), "utf-8")
    print("Готово, опубликовано:", sent)
    return 0

if __name__ == "__main__": sys.exit(main())
