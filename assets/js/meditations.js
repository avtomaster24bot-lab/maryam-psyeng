/* Раздел «🧘 Медитации» (аудио и видео) для главной страницы и закрытой базы.
   Загружает список из Cloudflare KV (GET /api/meditations). */
window.MMMeditations = (function () {
  const C = window.SITE_CONFIG || {};
  const API = (C.notifyEndpoint || "https://maryam-notify.avtomaster24bot.workers.dev/").replace(/\/$/, "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let activeAudio = null, activeCard = null;

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ":" + String(s).padStart(2, "0");
  }

  function injectStyles() {
    if (document.getElementById("mmMedCss")) return;
    const st = document.createElement("style"); st.id = "mmMedCss";
    st.textContent =
      "@keyframes mmMedPulse{0%,100%{box-shadow:0 0 0 0 rgba(201,164,92,.45),0 10px 26px -10px rgba(46,26,54,.45)}50%{box-shadow:0 0 0 12px rgba(201,164,92,0),0 12px 32px -8px rgba(107,63,115,.55)}}" +
      ".med-card{display:flex;flex-direction:column;gap:12px;transition:transform .2s,box-shadow .2s}" +
      ".med-card.playing{border-color:rgba(201,164,92,.55);box-shadow:0 16px 46px -22px rgba(107,63,115,.45)}" +
      ".med-top{display:flex;align-items:center;gap:14px}" +
      ".med-orb{flex:0 0 58px;width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:20px;color:#2E1A36;background:linear-gradient(135deg,#E9C985,#C9A45C);box-shadow:0 8px 22px -10px rgba(201,164,92,.9);transition:transform .18s}" +
      ".med-orb:hover{transform:scale(1.05)}.med-card.playing .med-orb{background:linear-gradient(135deg,#4B2E5A,#2E1A36);color:#E9D3A0;animation:mmMedPulse 2.4s ease-in-out infinite}" +
      ".med-bar{display:flex;align-items:center;gap:10px;background:#F6F0F7;border-radius:14px;padding:10px 12px}" +
      ".med-range{flex:1;accent-color:#6B3F73;cursor:pointer;height:6px;margin:0;padding:0;border:0;background:transparent}" +
      ".med-time{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;min-width:74px;text-align:right}" +
      ".med-mute{background:none;border:0;cursor:pointer;font-size:16px;padding:2px 4px;opacity:.8}.med-mute:hover{opacity:1}" +
      ".med-vid-wrap{margin-top:6px}";
    document.head.appendChild(st);
  }

  function renderCard(m) {
    const isVid = m.format === "video";
    const meta = (m.tag ? '<span class="tag">' + esc(m.tag) + "</span>" : "") +
      '<span class="tag" style="background:#efe8f3">' + (isVid ? "🎬 Видео" : "🎧 Аудио") + (m.duration ? " · " + esc(m.duration) : "") + "</span>";
    const body = isVid
      ? '<div><button type="button" class="btn btn-plum btn-sm" data-vid-open>▶ Смотреть практику</button><div class="med-vid-wrap" style="display:none"></div></div>'
      : (m.src
        ? '<div class="med-top"><button type="button" class="med-orb" data-play aria-label="Воспроизвести или пауза">▶</button><div style="flex:1;min-width:0"><div style="font-size:13px;color:var(--muted)">Нажмите, чтобы начать практику</div>' +
          '<div class="med-bar" style="margin-top:6px"><input type="range" class="med-range" min="0" max="1000" value="0" aria-label="Перемотка"><span class="med-time">0:00 / ' + esc(m.duration || "—") + '</span><button type="button" class="med-mute" data-mute aria-label="Звук">🔊</button></div></div></div><audio preload="metadata" controlsList="nodownload" src="' + esc(m.src) + '"></audio>'
        : '<p style="font-size:13px;color:var(--muted);margin:0">⏳ Аудиозапись скоро появится.</p>');
    return '<div class="card med-card" data-mid="' + esc(m.id) + '"><div>' + meta + '</div><h3 style="font-size:25px;margin:0">' + esc(m.title) + "</h3>" +
      (m.desc ? '<p style="margin:0;color:var(--muted);font-size:15px">' + esc(m.desc) + "</p>" : "") + body + "</div>";
  }

  function wireCards(root, list) {
    const byId = Object.fromEntries(list.map((m) => [m.id, m]));
    root.querySelectorAll(".med-card").forEach((card) => {
      const m = byId[card.dataset.mid]; if (!m) return;
      const audio = card.querySelector("audio");
      if (audio) {
        const btn = card.querySelector("[data-play]");
        const range = card.querySelector(".med-range");
        const time = card.querySelector(".med-time");
        const mute = card.querySelector("[data-mute]");
        const setUI = () => {
          const playing = !audio.paused && !audio.ended;
          card.classList.toggle("playing", playing);
          btn.textContent = playing ? "⏸" : "▶";
        };
        btn.onclick = () => {
          if (activeAudio && activeAudio !== audio) { activeAudio.pause(); if (activeCard) activeCard.classList.remove("playing"); }
          if (audio.paused) { audio.play().catch(() => {}); activeAudio = audio; activeCard = card; }
          else audio.pause();
          setUI();
        };
        audio.addEventListener("play", setUI);
        audio.addEventListener("pause", setUI);
        audio.addEventListener("ended", () => { range.value = 0; setUI(); });
        audio.addEventListener("loadedmetadata", () => { time.textContent = fmtTime(audio.currentTime) + " / " + fmtTime(audio.duration); });
        audio.addEventListener("timeupdate", () => {
          if (isFinite(audio.duration) && audio.duration > 0) {
            range.value = Math.round((audio.currentTime / audio.duration) * 1000);
            time.textContent = fmtTime(audio.currentTime) + " / " + fmtTime(audio.duration);
          }
        });
        range.addEventListener("input", () => { if (isFinite(audio.duration) && audio.duration > 0) audio.currentTime = (range.value / 1000) * audio.duration; });
        mute.onclick = () => { audio.muted = !audio.muted; mute.textContent = audio.muted ? "🔇" : "🔊"; };
      }
      const vbtn = card.querySelector("[data-vid-open]");
      if (vbtn) {
        const wrap = card.querySelector(".med-vid-wrap");
        vbtn.onclick = () => {
          if (wrap.style.display !== "none") { wrap.style.display = "none"; wrap.innerHTML = ""; vbtn.textContent = "▶ Смотреть практику"; return; }
          if (activeAudio) activeAudio.pause();
          wrap.style.display = ""; vbtn.textContent = "✕ Свернуть видео";
          if (window.MMPlayer) window.MMPlayer.render(wrap, { video: { src: m.src } });
          else wrap.innerHTML = '<div class="player"><video controls playsinline src="' + esc(m.src) + '"></video></div>';
        };
      }
    });
  }

  async function mount(el, mode) {
    if (!el) return;
    injectStyles();
    try {
      const r = await fetch(API + "/api/meditations", { cache: "no-store" });
      const j = r.ok ? await r.json() : { items: [] };
      const all = (Array.isArray(j.items) ? j.items : []).filter((m) => !m.hidden && m.title);
      if (mode === "baza") {
        const gated = all.filter((m) => m.access === "key");
        if (!gated.length) { el.style.display = "none"; return; }
        el.style.display = "";
        el.innerHTML = '<div style="margin:36px 0 18px"><span class="eyebrow">🎧 Закрытые практики</span><h2 style="font-size:clamp(28px,4vw,42px)">Медитации</h2></div><div class="grid g2">' + gated.map(renderCard).join("") + "</div>";
        wireCards(el, gated);
        return;
      }
      const open = all.filter((m) => m.access !== "key");
      const gatedCount = all.filter((m) => m.access === "key").length;
      if (!open.length && !gatedCount) {
        el.innerHTML = '<div class="card" style="text-align:center;padding:34px 24px"><div style="font-size:38px;margin-bottom:8px">🧘‍♀️</div><h3 style="margin:0 0 8px">Раздел медитаций наполняется</h3><p style="color:var(--muted);max-width:520px;margin:0 auto">Скоро здесь появятся аудио- и видеопрактики Марьям для настройки состояния, спокойствия и внутренней опоры.</p></div>';
        return;
      }
      let html = open.length ? '<div class="grid g2">' + open.map(renderCard).join("") + "</div>" : "";
      if (gatedCount) {
        html += '<div class="card" style="margin-top:20px;display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div><span class="tag">🔑 По ключу базы</span><h3 style="margin:4px 0 4px">Закрытые медитации (' + gatedCount + ')</h3><p style="margin:0;color:var(--muted);font-size:15px">Доступны участникам базы записей эфиров по персональному ключу.</p></div><a class="btn btn-plum btn-sm" href="baza.html">🔑 Открыть в базе</a></div>';
      }
      el.innerHTML = html;
      wireCards(el, open);
    } catch (_) {
      if (mode !== "baza") el.innerHTML = '<div class="card" style="text-align:center;padding:30px"><p style="color:var(--muted);margin:0">Раздел медитаций наполняется — скоро здесь появятся первые практики Марьям.</p></div>';
    }
  }

  return { mount };
})();
