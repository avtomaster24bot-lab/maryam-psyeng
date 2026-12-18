/* Фирменная карточка Марьям Микаелян в браузере (canvas 1080×1350).
   Повторяет bot/daily_image.py: тот же градиент, свечения, звёздная пыль, рамка, логотип,
   цитата Cormorant Garamond Italic, подзаголовок и подпись Marck Script.
   Предпросмотр в админке и сохранённая картинка — один и тот же canvas, поэтому совпадают. */
(function () {
  const W = 1080, H = 1350;
  const PLUM = [46, 26, 54], VIOLET = [107, 63, 115], GOLD = [201, 164, 92], GOLD2 = [233, 211, 160], CREAM = [251, 246, 240], ROSE = [232, 180, 188];
  const rgba = (c, a) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";
  let fontsReady = null;
  function loadFonts() {
    if (fontsReady) return fontsReady;
    fontsReady = Promise.all([
      new FontFace("MM Cormorant", "url(assets/fonts/CormorantGaramond-Italic.ttf)").load(),
      new FontFace("MM Cormorant R", "url(assets/fonts/CormorantGaramond.ttf)").load(),
      new FontFace("MM Script", "url(assets/fonts/MarckScript-Regular.ttf)").load(),
    ]).then((fs) => fs.forEach((f) => document.fonts.add(f))).catch(() => {});
    return fontsReady;
  }
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

  // генератор случайных чисел: звёзды постоянны для одного черновика
  function rng(seedStr) {
    let h = 2166136261;
    for (const ch of String(seedStr || "mm")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  const STEP = /^(затем|потом|далее|после|сначала|попробуйте|представьте|сделайте|сядьте|встаньте|закройте|положите|запишите|вспомните|выберите|повторите|идите|смотрите|спросите|начните|обратите)/i;
  const GREET = /^(Дорогие мои|Любимые|Мои хорошие|Мои дорогие|Друзья|Мои любимые)\s*[,!]\s*/i;
  const BULLET = /^\s*([•\-–—▪▫*]|\d|[0-9]️⃣|[\u2600-\u27BF\u{1F300}-\u{1FAFF}]\uFE0F?\u20E3)/u;
  function pickQuote(text) {
    const body = String(text || "").split("Марьям Микаелян")[0];
    const cands = [];
    for (const raw of body.split("\n")) {
      if (BULLET.test(raw) || raw.trim().endsWith(":")) continue;
      const ln = raw.replace(/^[^\w«"(\[А-Яа-яЁё]+/u, "").trim();
      if (!ln || /^(https?:\/\/|@|#)/.test(ln)) continue;
      for (let sent of ln.split(/(?<=[.!?…])\s+/)) {
        sent = sent.trim().replace(GREET, "").trim();
        if (sent) sent = sent[0].toUpperCase() + sent.slice(1);
        if (!(sent.length >= 30 && sent.length <= 140) || sent.endsWith("?") || STEP.test(sent) || sent[0] !== sent[0].toUpperCase()) continue;
        let score = 0;
        if (sent.includes("—")) score += 2;
        if (/\b(вы|вас|себе|себя|внутри|душ|сердц|сил)/i.test(sent)) score += 1;
        if (sent.length <= 100) score += 1;
        cands.push([score, sent]);
      }
    }
    if (!cands.length) {
      const first = (body.trim().split("\n")[0] || "").replace(/^[^\w«"А-Яа-яЁё]+/u, "").trim();
      return (first || "Возвращайтесь к себе").replace(/\.+$/, "");
    }
    const best = Math.max(...cands.map((c) => c[0]));
    return cands.filter((c) => c[0] === best)[0][1].replace(/\.+$/, "");
  }

  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/).filter(Boolean), lines = []; let cur = "";
    for (const w of words) {
      const t = (cur + " " + w).trim();
      if (ctx.measureText(t).width <= maxW) cur = t; else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function gradient() {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d");
    const top = [58, 34, 68], bot = [24, 12, 30];
    const img = x.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1); let col;
      if (t < 0.5) { const k = t / 0.5; col = top.map((v, i) => Math.trunc(v + (PLUM[i] - v) * k)); }
      else { const k = (t - 0.5) / 0.5; col = PLUM.map((v, i) => Math.trunc(v + (bot[i] - v) * k)); }
      for (let px = 0; px < W; px++) { const o = (y * W + px) * 4; img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255; }
    }
    x.putImageData(img, 0, 0);
    const g = document.createElement("canvas"); g.width = W; g.height = H;
    const gx = g.getContext("2d");
    const ell = (x0, y0, x1, y1, col, a) => { gx.save(); gx.translate((x0 + x1) / 2, (y0 + y1) / 2); gx.scale((x1 - x0) / 2, (y1 - y0) / 2); gx.beginPath(); gx.arc(0, 0, 1, 0, Math.PI * 2); gx.fillStyle = rgba(col, a); gx.fill(); gx.restore(); };
    ell(W * 0.35, -H * 0.15, W * 1.25, H * 0.45, VIOLET, 170 / 255);
    ell(-W * 0.4, H * 0.65, W * 0.55, H * 1.2, ROSE, 80 / 255);
    ell(W * 0.2, H * 0.25, W * 0.8, H * 0.75, GOLD, 40 / 255);
    x.filter = "blur(160px)"; x.drawImage(g, 0, 0); x.filter = "none";
    return c;
  }

  function signature(canvas) {
    const ctx = canvas.getContext("2d");
    const sh = ctx.createLinearGradient(0, H * 0.78, 0, H);
    sh.addColorStop(0, "rgba(30,16,36,0)"); sh.addColorStop(1, "rgba(30,16,36," + 150 / 255 + ")");
    ctx.fillStyle = sh; ctx.fillRect(0, H * 0.78, W, H * 0.22);
    ctx.font = '64px "MM Script", cursive';
    const name = "Марьям Микаелян";
    const m = ctx.measureText(name);
    const bb0 = m.actualBoundingBoxLeft || 0;
    const tw = (m.actualBoundingBoxRight || m.width) + bb0;
    const x = (W - tw) / 2 + bb0;
    const y = H - 150 + (m.fontBoundingBoxAscent || 50);
    const asc = m.actualBoundingBoxAscent || 45, desc = m.actualBoundingBoxDescent || 10;
    const cy = y - asc / 2 + desc / 2;
    ctx.strokeStyle = rgba(GOLD2, 150 / 255); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.12, cy); ctx.lineTo((W - tw) / 2 - 36, cy); ctx.moveTo((W + tw) / 2 + 36, cy); ctx.lineTo(W * 0.88, cy); ctx.stroke();
    ctx.fillStyle = "rgba(20,10,26," + 140 / 255 + ")"; ctx.fillText(name, x + 2, y + 3);
    ctx.fillStyle = "rgba(255,244,222," + 235 / 255 + ")"; ctx.fillText(name, x, y);
  }

  async function drawCard(canvas, text, seed, quote) {
    await loadFonts();
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(gradient(), 0, 0);
    const r = rng(seed);
    for (let i = 0; i < 90; i++) {
      const x = r() * W, y = r() * H, rr = 1 + r() * 2.2, a = (50 + Math.floor(r() * 121)) / 255;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fillStyle = rgba(GOLD2, a); ctx.fill();
    }
    ctx.strokeStyle = rgba(GOLD2, 120 / 255); ctx.lineWidth = 2; roundRect(ctx, 54, 54, W - 108, H - 108, 36); ctx.stroke();
    ctx.strokeStyle = rgba(GOLD2, 50 / 255); ctx.lineWidth = 1; roundRect(ctx, 68, 68, W - 136, H - 136, 28); ctx.stroke();
    try { const logo = await loadImg("assets/brand/logo-512.png"); ctx.drawImage(logo, (W - 190) / 2, 120, 190, 190); } catch {}
    const q = (quote && quote.trim()) || pickQuote(text);
    let size = 92, lines;
    while (true) {
      ctx.font = 'italic 500 ' + size + 'px "MM Cormorant", serif';
      lines = wrap(ctx, "«" + q + "»", W - 260);
      if (lines.length <= 6 || size <= 56) break;
      size -= 4;
    }
    const lh = Math.trunc(size * 1.18), total = lh * lines.length;
    let y = 640 - total / 2 + 40;
    ctx.textBaseline = "top";
    for (const ln of lines) {
      const tw = ctx.measureText(ln).width;
      ctx.fillStyle = "rgba(15,8,20," + 120 / 255 + ")"; ctx.fillText(ln, (W - tw) / 2 + 2, y + 3);
      ctx.fillStyle = rgba(CREAM, 1); ctx.fillText(ln, (W - tw) / 2, y);
      y += lh;
    }
    const cy = y + 40;
    ctx.strokeStyle = rgba(GOLD, 200 / 255); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2 - 120, cy); ctx.lineTo(W / 2 - 18, cy); ctx.moveTo(W / 2 + 18, cy); ctx.lineTo(W / 2 + 120, cy); ctx.stroke();
    ctx.strokeStyle = rgba(GOLD2, 230 / 255); ctx.beginPath(); ctx.moveTo(W / 2, cy - 9); ctx.lineTo(W / 2 + 9, cy); ctx.lineTo(W / 2, cy + 9); ctx.lineTo(W / 2 - 9, cy); ctx.closePath(); ctx.stroke();
    ctx.font = '500 40px "MM Cormorant R", serif';
    const sub = "Психолог · Энергопрактик · Ясновидящая";
    ctx.fillStyle = rgba(GOLD2, 230 / 255); ctx.fillText(sub, (W - ctx.measureText(sub).width) / 2, cy + 30);
    ctx.textBaseline = "alphabetic";
    signature(canvas);
    return q;
  }

  async function drawPhoto(canvas, fileOrBlob, withSignature) {
    await loadFonts();
    const bmp = await createImageBitmap(fileOrBlob);
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const k = Math.max(W / bmp.width, H / bmp.height), w = bmp.width * k, h = bmp.height * k;
    ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
    if (withSignature) signature(canvas);
  }

  window.MMCard = { drawCard, drawPhoto, pickQuote, loadFonts, toB64: (c) => c.toDataURL("image/jpeg", 0.9).split(",")[1] };
})();
