/* Закрытая база эфиров: вход по ключу → расшифровка data/access.json → каталог */
(function () {
  const { C, esc, toast } = window.MM, V = window.MMVault, $ = (s) => document.querySelector(s);
  document.getElementById("yr").textContent = new Date().getFullYear();
  let access = null, data = null, topic = "all", q = "";
  const SK = "mm_access_key";
  async function loadAccess() { if (!access) { const r = await fetch(C.accessFile + "?v=" + Date.now()); access = await r.json(); } return access; }
  async function tryKey(key, silent) {
    $("#kbtn").disabled = true; $("#kbtn").textContent = "Проверяем…";
    try {
      const acc = await loadAccess(); const r = await V.open(acc, key, "viewer");
      if (r.data) { data = r.data; delete data.etherKeys; data.ethers = (data.ethers || []).filter((e) => !e.hidden); if ($("#remember").checked || silent) localStorage.setItem(SK, key); show(r.entry, r.scoped); return; }
      localStorage.removeItem(SK);
      if (!silent) $("#kerr").innerHTML = '<div class="note">' + (r.error === "expired" ? "Срок действия ключа истёк. Напишите Марьям для продления — она пришлёт новый ключ." : r.error === "revoked" ? "Этот ключ отозван. Напишите Марьям, если считаете, что это ошибка." : "Ключ не подошёл. Проверьте написание или запросите новый ключ у Марьям — ключи периодически меняются.") + '<div style="opacity:.6;font-size:12px;margin-top:6px">' + (await V.diag(acc, key)) + "</div></div>";
    } catch (e) { $("#kerr").innerHTML = '<div class="note">Не удалось загрузить базу. Обновите страницу.<div style="opacity:.6;font-size:12px">' + String((e && e.message) || e).slice(0, 120) + '</div></div>'; }
    finally { $("#kbtn").disabled = false; $("#kbtn").textContent = "Открыть базу"; }
  }
  function show(entry, scoped) {
    $("#lock").style.display = "none"; $("#app").style.display = ""; $("#logout").style.display = "";
    const n = data.ethers.length, pl = (n % 100 > 10 && n % 100 < 15) ? "эфиров" : n % 10 === 1 ? "эфир" : (n % 10 > 1 && n % 10 < 5) ? "эфира" : "эфиров";
    $("#access").innerHTML = scoped ? 'Доступ: <b>' + n + " " + pl + '</b> · <a href="index.html#plans">Открыть остальные эфиры →</a>' : "Полный доступ";
    $("#who").textContent = "🔑 " + (entry.label || "Доступ") + (entry.expires ? " • до " + new Date(entry.expires).toLocaleDateString("ru-RU") : "");
    const topics = data.topics.filter((t) => data.ethers.some((e) => e.topic === t.id));
    $("#chips").innerHTML = '<button data-t="all" class="on">Все темы (' + data.ethers.length + ")</button>" + topics.map((t) => '<button data-t="' + t.id + '">' + t.icon + " " + esc(t.title) + " (" + data.ethers.filter((e) => e.topic === t.id).length + ")</button>").join("");
    $("#chips").querySelectorAll("button").forEach((b) => b.onclick = () => { topic = b.dataset.t; $("#chips").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); list(); });
    list();
    const h = location.hash.slice(1); if (h && data.ethers.find((e) => e.id === h)) open(h);
    if (window.MMMeditations && $("#bazaMeds")) window.MMMeditations.mount($("#bazaMeds"), "baza");
  }
  function list() {
    const T = Object.fromEntries(data.topics.map((t) => [t.id, t]));
    const items = data.ethers.filter((e) => (topic === "all" || e.topic === topic) && (!q || (e.title + " " + e.summary + " " + (e.points || []).join(" ")).toLowerCase().includes(q)))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    $("#list").innerHTML = items.map((e) => '<div class="card ether" data-id="' + e.id + '"><span class="tag">' + (T[e.topic] ? T[e.topic].icon + " " + esc(T[e.topic].title) : "") + '</span><span class="tag" style="background:#eee">' + (e.video && e.video.src ? "▶ запись" : "⏳ скоро") + '</span><h3 style="font-size:23px">' + esc(e.title) + '</h3><small style="color:var(--muted)">' + (e.date ? new Date(e.date).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "") + "</small><p>" + esc(e.summary) + "</p></div>").join("") || '<p>Ничего не найдено.</p>';
    $("#list").querySelectorAll(".ether").forEach((c) => c.onclick = () => open(c.dataset.id));
  }
  function open(id) {
    const e = data.ethers.find((x) => x.id === id); history.replaceState(null, "", "#" + id);
    $("#viewer").innerHTML = '<div class="card fade" style="margin-bottom:28px"><div class="row" style="align-items:flex-start"><div style="flex:2;min-width:280px"><div id="pl"></div></div><div style="flex:1;min-width:240px"><h2 style="font-size:32px">' + esc(e.title) + "</h2><p>" + esc(e.summary) + "</p>" +
      ((e.points || []).length ? "<b>Тезисы</b><ul>" + e.points.map((p) => "<li>" + esc(p) + "</li>").join("") + "</ul>" : "") +
      ((e.timecodes || []).length ? '<b>Таймкоды</b><div id="tcs">' + e.timecodes.map((t) => '<div class="tc" style="cursor:pointer" data-t="' + esc(t.t) + '"><b>' + esc(t.t) + "</b>" + esc(t.label) + "</div>").join("") + "</div>" : "") +
      ((e.materials || []).length ? "<b>Материалы</b><ul>" + e.materials.map((m) => '<li><a target="_blank" href="' + esc(m.url) + '">' + esc(m.title) + "</a></li>").join("") + "</ul>" : "") +
      '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\'viewer\').innerHTML=\'\';history.replaceState(null,\'\',\' \')">Закрыть</button></div></div></div>';
    const p = window.MMPlayer.render($("#pl"), e);
    document.querySelectorAll("#tcs .tc").forEach((t) => t.onclick = () => p.seek(t.dataset.t));
    $("#viewer").scrollIntoView({ behavior: "smooth" });
  }
  $("#kf").onsubmit = (e) => { e.preventDefault(); tryKey($("#key").value); };
  $("#q").oninput = (e) => { q = e.target.value.toLowerCase().trim(); list(); };
  $("#logout").onclick = (e) => { e.preventDefault(); localStorage.removeItem(SK); location.hash = ""; location.reload(); };
  const saved = localStorage.getItem(SK) || new URLSearchParams(location.search).get("key");
  if (saved) { $("#key").value = saved; tryKey(saved, true); }
})();
