/* Вкладка «💰 Цены»: цены тарифов на главной странице. Хранятся у бота (Cloudflare KV),
   сайт подхватывает их сразу после сохранения. Доступ — мастер-ключ или резервный код. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const API = ((window.SITE_CONFIG && SITE_CONFIG.notifyEndpoint) || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const PLANS = (window.SITE_CONFIG && SITE_CONFIG.plans) || [];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let saved = {}, updatedAt = null;
  const msg = (t, bad) => { const m = $("#prMsg"); if (m) { m.textContent = t; m.style.color = bad ? "#a33" : "#2a7a4b"; } };

  async function call(method, body) {
    const opt = { method, headers: {}, cache: "no-store" };
    if (method === "POST") { opt.headers.Authorization = "Bearer " + (sessionStorage.getItem("mm_m") || ""); opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    const r = await fetch(API + "/api/prices", opt);
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error("Мастер-ключ или резервный код не подошёл.");
    if (!r.ok || j.ok === false) throw new Error(j.error || ("Ошибка " + r.status));
    return j;
  }

  function row(p) {
    const e = saved[p.id] || {};
    const price = e.price !== undefined ? e.price : (p.price || "");
    return '<div class="pr-row" data-id="' + esc(p.id) + '" style="display:grid;grid-template-columns:minmax(180px,1.4fr) minmax(140px,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(0,0,0,.06)">' +
      '<div><b>' + esc(e.title || p.title) + '</b><div style="font-size:12px;color:var(--muted)">' + esc(e.period !== undefined ? e.period : p.period || "") + '</div></div>' +
      '<input class="pr-price" value="' + esc(price) + '" placeholder="Цена уточняется" maxlength="40">' +
      '<label style="font-weight:400;font-size:13px;white-space:nowrap"><input type="checkbox" class="pr-hidden"' + (e.hidden ? " checked" : "") + '> скрыть</label></div>';
  }

  function render() {
    const g = (grp) => PLANS.filter((p) => p.group === grp).map(row).join("");
    $("#prBase").innerHTML = g("base");
    $("#prConsult").innerHTML = g("consult");
    if ($("#prClub")) $("#prClub").innerHTML = g("club");
    $("#prUpdated").textContent = updatedAt ? "Последнее сохранение: " + new Date(updatedAt).toLocaleString("ru-RU", { timeZone: "Asia/Almaty" }) + " (Алматы)" : "Цены ещё не менялись — на сайте показаны значения по умолчанию.";
  }

  function collect() {
    const out = {};
    document.querySelectorAll(".pr-row").forEach((r) => {
      const id = r.dataset.id, prev = saved[id] || {};
      out[id] = { ...prev, price: r.querySelector(".pr-price").value.trim(), hidden: r.querySelector(".pr-hidden").checked };
    });
    return out;
  }

  async function load() {
    msg("Загружаю…");
    try { const j = await call("GET"); saved = j.prices || {}; updatedAt = j.updatedAt; render(); msg(""); }
    catch (e) { saved = {}; render(); msg("Не удалось загрузить сохранённые цены: " + e.message + ". Показаны значения по умолчанию.", true); }
  }

  function init() {
    if (!$("#p-prices")) return;
    $("#prSave").onclick = async () => {
      try { $("#prSave").disabled = true; msg("Сохраняю…"); const j = await call("POST", { prices: collect() }); saved = j.prices || {}; updatedAt = j.updatedAt; render(); msg("✅ Цены сохранены и уже видны на сайте."); }
      catch (e) { msg(e.message, true); } finally { $("#prSave").disabled = false; }
    };
    $("#prDl").onclick = async () => {
      let live = saved;
      try { live = (await call("GET")).prices || {}; } catch {}
      const data = { updatedAt, plans: PLANS.map((p) => ({ id: p.id, title: (live[p.id] || {}).title || p.title, price: (live[p.id] || {}).price !== undefined ? live[p.id].price : p.price, hidden: !!(live[p.id] || {}).hidden })) };
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.download = "prices.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    const tab = $('#tabs [data-p="prices"]');
    if (tab) tab.addEventListener("click", load);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
