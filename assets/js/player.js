/* Универсальный плеер: YouTube, VK, Rutube, Kinescope, Google Drive, Телебосс, mp4/webm/локальные файлы.
   Поверх — бейдж авторского права «© Марьям Микаелян». */
window.MMPlayer = (function () {
  function embed(src) {
    if (!src) return null; let m;
    if ((m = src.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|shorts\/|embed\/|v\/)|youtu\.be\/)([\w-]{11})/))) return { kind: "iframe", url: "https://www.youtube-nocookie.com/embed/" + m[1] + "?rel=0&modestbranding=1", youtube: true };
    if ((m = src.match(/vk\.com\/video(-?\d+)_(\d+)/))) return { kind: "iframe", url: "https://vk.com/video_ext.php?oid=" + m[1] + "&id=" + m[2] + "&hd=2" };
    if ((m = src.match(/rutube\.ru\/video\/([\w]+)/))) return { kind: "iframe", url: "https://rutube.ru/play/embed/" + m[1] };
    if ((m = src.match(/kinescope\.io\/(?:embed\/)?([\w]+)/))) return { kind: "iframe", url: "https://kinescope.io/embed/" + m[1] };
    if ((m = src.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) return { kind: "iframe", url: "https://drive.google.com/file/d/" + m[1] + "/preview" };
    if (/teleboss\.ru\/play\//.test(src)) return { kind: "iframe", url: src, external: src };
    if (/\.(mp4|webm|m4v|mov|ogg)(\?|$)/i.test(src) || /\/v\/[a-z0-9]{12,}\//i.test(src) || /^assets\//.test(src) || /^videos\//.test(src)) return { kind: "video", url: src };
    return { kind: "iframe", url: src, external: src };
  }
  function seconds(t) { return String(t).split(":").reduce((a, x) => a * 60 + (+x || 0), 0); }
  function render(el, ether) {
    const e = embed(ether.video && ether.video.src), esc = window.MM.esc;
    let inner = "";
    if (!e) inner = '<div class="empty-video"><div><div style="font-size:42px">🎬</div><b>Запись скоро появится</b><br><small>Видео загружается после обработки (заставка + финал).</small></div></div>';
    else if (e.kind === "video") inner = '<video controls playsinline controlsList="nodownload" oncontextmenu="return false" src="' + esc(e.url) + '"></video>';
    else inner = '<iframe src="' + esc(e.url) + '" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>';
    el.innerHTML = '<div class="player">' + inner + '<div class="copy-badge"><img src="assets/brand/logo-mark.svg" alt="">© Марьям Микаелян • @Maryam_PsyEng</div></div>' + (e && e.external ? (/teleboss\.ru\/play\//.test(e.external) ? '<p style="margin:10px 0 0;text-align:center"><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="' + esc(e.external) + '">Открыть запись в Teleboss ↗</a></p>' : '<p style="font-size:13px;margin:8px 0 0"><a target="_blank" rel="noopener" href="' + esc(e.external) + '">Не открывается? Смотреть запись в новом окне ↗</a></p>') : "");
    return { seek(t) { const v = el.querySelector("video"); if (v) { v.currentTime = seconds(t); v.play(); } else if (e && /youtube/.test(e.url)) { el.querySelector("iframe").src = e.url + "&start=" + seconds(t) + "&autoplay=1"; } } };
  }
  return { embed, render, seconds };
})();
