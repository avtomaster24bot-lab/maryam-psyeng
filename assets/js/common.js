/* Общие функции: уведомления, toast, буфер обмена, telegram-ссылки */
window.MM = (function () {
  const C = window.SITE_CONFIG || {};
  function toast(t) { let el = document.querySelector(".toast"); if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); } el.textContent = t; el.classList.add("show"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), 2600); }
  async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand("copy"); } catch (_) {} a.remove(); return true; } }
  function tgLink(text) { return "https://t.me/" + C.contacts.telegramUser + (text ? "?text=" + encodeURIComponent(text) : ""); }
  function orderId() { const d = new Date(); return "MM-" + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); }
  /* Отправка заявки: 1) прокси-бот (notifyEndpoint) → мгновенно в Telegram Марьям; 2) иначе открываем её Telegram с готовым текстом */
  async function notify(type, text, payload) {
    if (C.notifyEndpoint) {
      try { const r = await fetch(C.notifyEndpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, text, payload, page: location.href }) });
        if (r.ok) return { via: "bot" }; } catch (e) {}
    }
    await copy(text); window.open(tgLink(text), "_blank"); return { via: "telegram" };
  }
  function price(p) { return p && p.trim() ? p : "Цена уточняется"; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  return { C, toast, copy, tgLink, orderId, notify, price, esc };
})();
