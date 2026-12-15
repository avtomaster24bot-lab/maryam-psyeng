/* Видеоприветствие и галерея сертификатов (главная страница) */
(function () {
  "use strict";
  var v = document.getElementById("welcomeVid"), play = document.getElementById("welcomePlay"), box = document.getElementById("welcomeVideo");
  if (v && play && box) {
    play.addEventListener("click", function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); });
    v.addEventListener("play", function () { box.classList.add("started"); });
    v.addEventListener("ended", function () { box.classList.remove("started"); });
  }
  var lb = document.getElementById("certLb"); if (!lb) return;
  var items = Array.prototype.slice.call(document.querySelectorAll(".cert-open"));
  var img = document.getElementById("lbImg"), webp = document.getElementById("lbWebp"), title = document.getElementById("lbTitle"), meta = document.getElementById("lbMeta"), count = document.getElementById("lbCount");
  var cur = 0, last = null, touchX = null;
  function show(i) {
    cur = (i + items.length) % items.length;
    var b = items[cur], base = b.getAttribute("data-full");
    webp.setAttribute("srcset", base + ".webp"); img.src = base + ".jpg";
    img.alt = "Сертификат: " + b.getAttribute("data-title");
    title.textContent = b.getAttribute("data-title"); meta.textContent = b.getAttribute("data-meta");
    count.textContent = (cur + 1) + " / " + items.length;
  }
  function open(i) { last = document.activeElement; show(i); lb.hidden = false; document.body.style.overflow = "hidden"; document.getElementById("lbClose").focus(); }
  function close() { lb.hidden = true; document.body.style.overflow = ""; if (last && last.focus) last.focus(); }
  items.forEach(function (b, i) { b.addEventListener("click", function () { open(i); }); });
  document.getElementById("lbClose").addEventListener("click", close);
  document.getElementById("lbPrev").addEventListener("click", function () { show(cur - 1); });
  document.getElementById("lbNext").addEventListener("click", function () { show(cur + 1); });
  lb.addEventListener("click", function (e) { if (e.target === lb || e.target.tagName === "FIGURE") close(); });
  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "Escape") close(); else if (e.key === "ArrowLeft") show(cur - 1); else if (e.key === "ArrowRight") show(cur + 1);
  });
  lb.addEventListener("touchstart", function (e) { touchX = e.changedTouches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", function (e) { if (touchX === null) return; var dx = e.changedTouches[0].clientX - touchX; touchX = null; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); }, { passive: true });
})();
