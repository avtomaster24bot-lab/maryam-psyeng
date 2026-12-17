# Марьям Микаелян — сайт, база эфиров и контент-система

**Сайт:** https://avtomaster24bot-lab.github.io/maryam-psyeng/ · **База эфиров:** `/baza.html` · **Админка:** `/admin.html`

Психолог, энергопрактик и ясновидящая · Telegram: [@Maryam_PsyEng](https://t.me/Maryam_PsyEng)

## Что внутри
| Часть | Файлы |
|---|---|
| Открытый сайт и воронка (канал → база эфиров → консультация-знакомство → личная работа), тарифы, оформление заявки «тариф → оплата → ключ», онлайн-запись с календарём | `index.html`, `assets/js/app.js` |
| Закрытая база эфиров по темам: вход по ключу, рубрикатор, поиск, плеер (Телебосс, YouTube, VK, Rutube, Kinescope, Google Drive, mp4) с бейджем «© Марьям Микаелян», таймкоды | `baza.html`, `assets/js/baza.js`, `assets/js/player.js` |
| Шифрование базы: каталог зашифрован AES-256-GCM, каждый ключ доступа — отдельная «обёртка» (PBKDF2). Без ключа ссылки на видео не видны даже в исходном коде | `assets/js/vault.js`, `data/access.json` |
| Админка: выдача/отзыв/смена ключей и сообщение клиенту, редактор эфиров и тем, контент-план, генератор постов, Stories 1080×1920, заставка/финал, публикация в GitHub в 1 клик | `admin.html`, `assets/js/admin.js`, `content.js`, `stories.js` |
| Бренд: логотип SVG/PNG, заставка-визитка и финал (PNG + MP4 с музыкой), водяной знак | `assets/brand/` |
| Обработка эфиров ffmpeg | `scripts/process_video.sh`, `scripts/README-video.md` |
| Автопостинг в канал | `bot/poster.py`, `.github/workflows/poster.yml`, `content/queue.json` |
| Уведомления о заявках без раскрытия токена | `bot/notify-worker.js` (Cloudflare Worker) |
| Управление ключами из консоли | `scripts/access-cli.mjs` |

## Что заполнить (assets/js/config.js — правится прямо на GitHub)
1. **Цены** в `plans` (пусто = «Цена уточняется»; 888 ₽ за консультацию-знакомство взято из канала — проверьте).
2. **Реквизиты**: `payment.kaspiPhone`, `kaspiName`, `cardRu` и/или ссылки `paymentLinks`.
3. **Google Calendar «Расписание встреч»** → `booking.googleCalendarUrl` (пока работает встроенный календарь сайта с графиком `booking.hours/workDays`).
4. **Уведомления**: развернуть `bot/notify-worker.js` и вписать адрес в `notifyEndpoint` (пока заявки открываются в Telegram @Maryam_psy_eng с готовым текстом).
5. **Автопостинг**: бот-админ канала; токен — в админке (для ручной отправки) и в Settings → Secrets → Actions: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID=@Maryam_PsyEng`.
6. **Видео**: обработать записи `scripts/process_video.sh`, залить на видеохостинг по ссылке и вставить ссылки в админке.

## Как устроен доступ
- Мастер-ключ (у Марьям) открывает админку. Клиентский ключ открывает базу; у ключа может быть срок.
- «Сменить общий ключ» — отзывает все клиентские ключи и выдаёт новый. Отзыв срабатывает после «Опубликовать».
- Важно: видео должны лежать на хостинге «по ссылке» (не публично) — ссылка видна только после входа по ключу.

## Хранилище видео (Cloudflare R2)
Эфиры можно загружать прямо из админки: «База эфиров» → «📤 Загрузить и сохранить видеофайл». До 40 МБ — одним запросом, больше — частями по 25 МБ (многочастная загрузка R2, файлы до 5 ГБ). Код воркера — `bot/video-worker.js` (+ `bot/wrangler.video.toml`), настройка — «Публикация и настройки» → «Хранилище видео (Cloudflare R2)», пошаговая инструкция там же. Ссылки вида `/v/<случайный ключ>/файл.mp4` воспроизводятся в плеере с перемоткой (HTTP Range).

## Telegram-бот @Maryam_PsyEng_Bot

- **Автопостинг из очереди** (каждый час): `.github/workflows/poster.yml` + `bot/poster.py`. Публикует одобренные посты из `content/queue.json`, время которых наступило.
- **Ежедневный пост** (каждый день в 10:00 по Алматы): `.github/workflows/daily-post.yml` + `bot/daily_post.py`. Бот сам пишет один оригинальный пост через Gemini и публикует его в @Maryam_PsyEng. Если Gemini недоступен, берётся пост из запаса `content/daily_pool.json`. История — `content/daily_history.json` (темы и тексты не повторяются; второй пост в тот же день не публикуется). Пробный прогон без публикации: `python3 bot/daily_post.py --dry-run`.
- **Секреты репозитория** (Settings → Secrets and variables → Actions): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GEMINI_API_KEY`.
- **Как поставить ежедневный пост на паузу:** GitHub → вкладка Actions → слева «Ежедневный пост в Telegram (@Maryam_PsyEng)» → «⋯» → **Disable workflow**. Включить обратно — там же, **Enable workflow**. Так же можно остановить почасовой автопостинг из очереди.
- **Уведомления о заявках** приходят только Марьям (@Maryam_psy_eng): воркер `maryam-notify` (`bot/notify-worker.js`, `bot/wrangler.notify.toml`). После того как Марьям нажмёт /start у бота, её chat id записывается в секрет `CHAT_ID` воркера, а адрес воркера — в `notifyEndpoint` (`assets/js/config.js`).
