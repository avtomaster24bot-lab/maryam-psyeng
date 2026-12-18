#!/usr/bin/env python3
"""Смена мастер-ключа админки через GitHub Actions (без бота и без программ у владельца).

Новый ключ берётся ТОЛЬКО из переменной окружения NEW_ADMIN_KEY (секрет репозитория).
Ключ нигде не печатается.

Мастер-ключ в data/access.json — это не хеш, а «обёртка»: общий ключ шифрования базы (CEK),
зашифрованный ключом из мастер-ключа (PBKDF2-SHA256, 120 000 итераций → AES-GCM 256),
как в assets/js/vault.js. Поэтому для смены нужен сам CEK. Он хранится в поле adminReset —
обёрнутый секретом ADMIN_RESET_SECRET, который знает только GitHub Actions.
Содержимое базы (payload, items) и клиентские ключи не меняются.
"""
import base64, hashlib, json, os, secrets, sys
from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parent.parent
ACCESS = Path(os.getenv("ACCESS_FILE", ROOT / "data" / "access.json"))
ITER = 120000


def norm(key: str) -> str:
    return "".join(ch for ch in str(key or "").upper() if ("A" <= ch <= "Z") or ("0" <= ch <= "9"))


def kek(key: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", norm(key).encode(), salt, ITER, dklen=32)


def unwrap(entry: dict, key: str) -> bytes:
    salt = base64.b64decode(entry["salt"])
    iv = base64.b64decode(entry["iv"])
    ct = base64.b64decode(entry["ct"])
    return AESGCM(kek(key, salt)).decrypt(iv, ct, None)


def wrap(cek: bytes, key: str) -> dict:
    salt = secrets.token_bytes(16)
    iv = secrets.token_bytes(12)
    ct = AESGCM(kek(key, salt)).encrypt(iv, cek, None)
    b = lambda x: base64.b64encode(x).decode()
    return {"salt": b(salt), "iv": b(iv), "ct": b(ct)}


def kid(key: str) -> str:
    return hashlib.sha256(("mm-kid:" + norm(key)).encode()).hexdigest()[:6]


def fail(msg: str) -> None:
    print("::error::" + msg)
    sys.exit(1)


def main() -> int:
    new_key = os.getenv("NEW_ADMIN_KEY", "")
    reset_secret = os.getenv("ADMIN_RESET_SECRET", "")
    clear_rc = os.getenv("CLEAR_RECOVERY_CODES", "false").strip().lower() == "true"

    if not norm(new_key):
        fail("Секрет NEW_ADMIN_KEY не задан. Откройте Settings → Secrets and variables → Actions → New repository secret, "
             "имя NEW_ADMIN_KEY, значение — новый ключ админки, и запустите workflow ещё раз.")
    if len(norm(new_key)) < 8:
        fail("Новый ключ слишком короткий: нужно минимум 8 букв/цифр.")
    if not reset_secret:
        fail("Секрет ADMIN_RESET_SECRET не задан в репозитории — смена ключа через GitHub невозможна. Обратитесь к техническому специалисту.")

    access = json.loads(ACCESS.read_text(encoding="utf-8"))
    if not access.get("adminReset"):
        fail("В data/access.json нет поля adminReset — смена ключа через GitHub невозможна.")
    try:
        cek = unwrap(access["adminReset"], reset_secret)
    except Exception:
        fail("Не удалось открыть adminReset: секрет ADMIN_RESET_SECRET не подходит.")

    keys = access.get("keys", [])
    old_admin = [k for k in keys if k.get("role") == "admin" and not k.get("recovery")]
    keep = [k for k in keys if not (k.get("role") == "admin" and not k.get("recovery"))]
    if clear_rc:
        removed = sum(1 for k in keep if k.get("recovery"))
        keep = [k for k in keep if not k.get("recovery")]
        print(f"Резервные коды сброшены: {removed}.")

    entry = {
        "id": "k" + secrets.token_urlsafe(6).replace("-", "").replace("_", "")[:8],
        "kid": kid(new_key),
        "created": datetime.now(timezone.utc).date().isoformat(),
        "label": "Мастер-ключ (админ)",
        "role": "admin",
        "expires": None,
        **wrap(cek, new_key),
    }
    if unwrap(entry, new_key) != cek:
        fail("Проверка новой обёртки не прошла.")

    access["keys"] = [entry] + keep
    access["updated"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    access["adminKeyResetAt"] = access["updated"]
    ACCESS.write_text(json.dumps(access, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Мастер-ключ заменён (прежних записей мастер-ключа: {len(old_admin)}). Содержимое базы и клиентские ключи не тронуты.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
