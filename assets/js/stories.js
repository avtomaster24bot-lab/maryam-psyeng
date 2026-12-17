/* Генератор Stories 1080×1920 (Telegram, МАКС, Instagram) в фирменном стиле Марьям Микаелян */
window.MMStories = (function () {
  const W = 1080, H = 1920;
  const themes = {
    plum:  { bg: ["#4B2E5A", "#1F1026"], text: "#FFFFFF", accent: "#E9D3A0", soft: "rgba(232,180,188,.35)" },
    rose:  { bg: ["#F9E4E7", "#E8B4BC"], text: "#2E1A36", accent: "#8A5A7E", soft: "rgba(255,255,255,.55)" },
    cream: { bg: ["#FBF6F0", "#EFE2CF"], text: "#2E1A36", accent: "#B98A45", soft: "rgba(232,180,188,.45)" }
  };
  const templates = {
    quote:    { label: "Цитата дня",           kicker: "#Марьям_цитаты",      title: "",                         text: "Никто не является вами, в этом — ваша сила!", footer: "@Maryam_PsyEng", theme: "plum" },
    announce: { label: "Анонс эфира",          kicker: "ПРЯМОЙ ЭФИР",         title: "Желания про отношения",    text: "Четверг • 19:00 мск\nСсылка — в канале за 30 минут", footer: "t.me/Maryam_PsyEng", theme: "rose" },
    psyeng:   { label: "PsyEng Word",          kicker: "PsyEng Word",         title: "Self-worth",               text: "самоценность — ощущение своей ценности, которое не зависит от чужого одобрения", footer: "@Maryam_PsyEng", theme: "cream" },
    consult:  { label: "Запись на консультацию", kicker: "ЛИЧНАЯ ВСТРЕЧА",     title: "Точка опоры и поворотный момент", text: "Консультация-знакомство\nВыберите свободное окно на сайте", footer: "Запись: ссылка в профиле", theme: "plum" },
    insight:  { label: "Отзыв / инсайт",       kicker: "ОТЗЫВ",               title: "",                         text: "«Встреча стала для меня поворотной. Будто плечи наконец расправились»", footer: "@Maryam_PsyEng", theme: "rose" }
  };
  let logo = null;
  function loadLogo(src) { return new Promise((res) => { const i = new Image(); i.onload = () => { logo = i; res(i); }; i.onerror = () => res(null); i.src = src || "assets/brand/logo-mark.svg"; }); }
  function wrap(ctx, text, maxW) {
    const lines = []; String(text).split("\n").forEach((para) => { let line = ""; para.split(" ").forEach((w) => { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }); lines.push(line); }); return lines;
  }
  async function draw(canvas, o) {
    canvas.width = W; canvas.height = H; const ctx = canvas.getContext("2d"), th = themes[o.theme] || themes.plum;
    try { await document.fonts.load("600 80px 'Cormorant Garamond'"); await document.fonts.load("600 40px Manrope"); } catch (e) {}
    if (!logo) await loadLogo();
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // мягкие световые круги
    [[880, 260, 420], [120, 1500, 520], [700, 1750, 300]].forEach(([x, y, r]) => { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, th.soft); rg.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); });
    // солнечные лучи-рамка
    ctx.strokeStyle = th.accent; ctx.globalAlpha = .35; ctx.lineWidth = 3; ctx.strokeRect(60, 60, W - 120, H - 120); ctx.globalAlpha = 1;
    if (logo) ctx.drawImage(logo, W / 2 - 90, 150, 180, 180);
    ctx.textAlign = "center"; ctx.fillStyle = th.accent; ctx.font = "700 34px Manrope, sans-serif";
    ctx.fillText((o.kicker || "").toUpperCase().split("").join(String.fromCharCode(8202)), W / 2, 420);
    let y = 640;
    if (o.title) { ctx.fillStyle = th.text; ctx.font = "600 " + (o.title.length > 26 ? 96 : 120) + "px 'Cormorant Garamond', Georgia, serif"; const L = wrap(ctx, o.title, W - 200); const lh = o.title.length > 26 ? 104 : 128; L.forEach((l, i) => ctx.fillText(l, W / 2, y + i * lh)); y += L.length * lh + 40;
      ctx.fillStyle = th.accent; ctx.fillRect(W / 2 - 60, y - 20, 120, 4); y += 80; }
    const big = !o.title; ctx.fillStyle = th.text; ctx.font = (big ? "500 italic 84px 'Cormorant Garamond', Georgia, serif" : "500 52px Manrope, sans-serif");
    const L2 = wrap(ctx, o.text || "", W - 220), lh2 = big ? 100 : 74; if (big) y = Math.max(y, (H - L2.length * lh2) / 2 + 40);
    L2.forEach((l, i) => ctx.fillText(l, W / 2, y + i * lh2));
    ctx.fillStyle = th.text; ctx.globalAlpha = .9; ctx.font = "600 44px 'Cormorant Garamond', Georgia, serif"; ctx.fillText("Марьям Микаелян", W / 2, H - 260);
    ctx.globalAlpha = .7; ctx.font = "500 28px Manrope, sans-serif"; ctx.fillText("Психолог · Энергопрактик · Ясновидящая", W / 2, H - 212); ctx.globalAlpha = 1;
    if (o.footer) { ctx.font = "700 34px Manrope, sans-serif"; const tw = ctx.measureText(o.footer).width + 80; ctx.fillStyle = th.accent; roundRect(ctx, W / 2 - tw / 2, H - 170, tw, 72, 36); ctx.fill(); ctx.fillStyle = o.theme === "plum" ? "#2E1A36" : "#FFFFFF"; ctx.fillText(o.footer, W / 2, H - 122); }
    return canvas;
  }
  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function download(canvas, name) { canvas.toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name || "story-maryam.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png"); }
  return { templates, themes, draw, download, W, H };
})();
