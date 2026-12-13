/**
 * Видео-воркер для сайта Мариам Микаэлян: хранилище эфиров в Cloudflare R2 (бесплатно до 10 ГБ, без платы за трафик).
 *
 * Привязки (Settings → Bindings / Variables):
 *   VIDEOS          — R2-бакет (например, maryam-videos)
 *   UPLOAD_SECRET   — секрет (Secret) для загрузки/списка/удаления
 *   ALLOWED_ORIGIN  — необязательно, по умолчанию https://avtomaster24bot-lab.github.io (можно "*")
 *
 * Эндпоинты:
 *   GET    /health                            → { ok, hasBucket, authOk? }
 *   PUT    /upload?name=file.mp4              → простая загрузка небольших файлов (до ~50 МБ) одним запросом
 *   POST   /mp/create    { name, contentType } → { uploadId, key }      (многочастная загрузка больших файлов)
 *   PUT    /mp/part?uploadId=&key=&partNumber= (тело — чанк 20–50 МБ) → { partNumber, etag }
 *   POST   /mp/complete  { uploadId, key, parts } → { ok, key, url }
 *   POST   /mp/abort     { uploadId, key }
 *   GET    /v/<key>                           → видео с поддержкой Range (перемотка). Ссылка = длинный случайный ключ
 *   GET    /list                              → [{ key, name, size, uploaded, url }]
 *   DELETE /v/<key>                           → { ok: true }
 * Все изменяющие запросы и /list требуют заголовок X-Upload-Secret.
 */
const rnd = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join(""); };
function safeName(name, ext) {
  const tr = { а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"c",ч:"ch",ш:"sh",щ:"sch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya" };
  let s = String(name || "video").toLowerCase().replace(/\.[a-z0-9]{2,5}$/i, "").split("").map((c) => tr[c] !== undefined ? tr[c] : c).join("")
    .replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return (s || "video") + (ext || ".mp4");
}
const extOf = (name, ct) => { const m = String(name || "").match(/\.(mp4|mov|webm|mkv|m4v)$/i); if (m) return "." + m[1].toLowerCase(); if (/webm/.test(ct || "")) return ".webm"; if (/quicktime/.test(ct || "")) return ".mov"; return ".mp4"; };
const newKey = (name, ct) => rnd(24) + "/" + safeName(name, extOf(name, ct));
const typeByKey = (k) => /\.webm$/.test(k) ? "video/webm" : /\.mov$/.test(k) ? "video/quicktime" : /\.mkv$/.test(k) ? "video/x-matroska" : "video/mp4";
const eq = (a, b) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = url.origin, path = url.pathname, method = request.method;
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "https://avtomaster24bot-lab.github.io",
      "Access-Control-Allow-Headers": "Content-Type, X-Upload-Secret, Range",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length, ETag",
      "Access-Control-Max-Age": "86400", "Vary": "Origin"
    };
    const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", ...extra } });
    const authed = () => eq(request.headers.get("X-Upload-Secret") || "", env.UPLOAD_SECRET || "");
    const deny = () => json({ ok: false, error: "unauthorized" }, 401);
    try {
      if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

      if (path === "/health" && method === "GET") {
        const out = { ok: true, hasBucket: !!env.VIDEOS };
        if (request.headers.has("X-Upload-Secret")) out.authOk = authed();
        return json(out);
      }
      if (!env.VIDEOS) return json({ ok: false, error: "R2 bucket binding VIDEOS is missing" }, 500);

      /* ---- просмотр: GET/HEAD /v/<key> с Range ---- */
      if (path.startsWith("/v/") && (method === "GET" || method === "HEAD")) {
        const key = decodeURIComponent(path.slice(3)); if (!key) return json({ ok: false, error: "no key" }, 400);
        const head = await env.VIDEOS.head(key); if (!head) return json({ ok: false, error: "not found" }, 404);
        const size = head.size, ct = (head.httpMetadata && head.httpMetadata.contentType) || typeByKey(key);
        const base = { ...cors, "Content-Type": ct, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "ETag": head.httpEtag || "", "Content-Disposition": "inline" };
        const rg = request.headers.get("Range"); let m;
        if (rg && (m = rg.match(/^bytes=(\d*)-(\d*)$/))) {
          let start, end;
          if (m[1] === "" && m[2] !== "") { const n = Math.min(+m[2], size); start = size - n; end = size - 1; }
          else { start = +m[1]; end = m[2] === "" ? size - 1 : Math.min(+m[2], size - 1); }
          if (!(start <= end) || start >= size) return new Response(null, { status: 416, headers: { ...base, "Content-Range": "bytes */" + size } });
          const len = end - start + 1, h206 = { ...base, "Content-Range": "bytes " + start + "-" + end + "/" + size, "Content-Length": String(len) };
          if (method === "HEAD") return new Response(null, { status: 206, headers: h206 });
          const obj = await env.VIDEOS.get(key, { range: { offset: start, length: len } });
          return new Response(obj.body, { status: 206, headers: h206 });
        }
        if (method === "HEAD") return new Response(null, { status: 200, headers: { ...base, "Content-Length": String(size) } });
        const obj = await env.VIDEOS.get(key);
        return new Response(obj.body, { status: 200, headers: { ...base, "Content-Length": String(size) } });
      }

      /* ---- далее — только с секретом ---- */
      if (!authed()) return deny();

      if (path === "/upload" && method === "PUT") {
        const name = url.searchParams.get("name") || "video.mp4", ct = request.headers.get("Content-Type") || "video/mp4", key = newKey(name, ct);
        await env.VIDEOS.put(key, request.body, { httpMetadata: { contentType: ct.startsWith("video/") ? ct : typeByKey(key) }, customMetadata: { original: name.slice(0, 200) } });
        return json({ ok: true, key, url: origin + "/v/" + key });
      }
      if (path === "/mp/create" && method === "POST") {
        const b = await request.json().catch(() => ({})), ct = b.contentType && String(b.contentType).startsWith("video/") ? b.contentType : "video/mp4", key = newKey(b.name, ct);
        const mpu = await env.VIDEOS.createMultipartUpload(key, { httpMetadata: { contentType: ct }, customMetadata: { original: String(b.name || "").slice(0, 200) } });
        return json({ uploadId: mpu.uploadId, key });
      }
      if (path === "/mp/part" && method === "PUT") {
        const uploadId = url.searchParams.get("uploadId"), key = url.searchParams.get("key"), n = parseInt(url.searchParams.get("partNumber"), 10);
        if (!uploadId || !key || !(n >= 1 && n <= 10000)) return json({ ok: false, error: "bad params" }, 400);
        const part = await env.VIDEOS.resumeMultipartUpload(key, uploadId).uploadPart(n, request.body);
        return json({ partNumber: part.partNumber, etag: part.etag });
      }
      if (path === "/mp/complete" && method === "POST") {
        const b = await request.json().catch(() => ({}));
        if (!b.uploadId || !b.key || !Array.isArray(b.parts) || !b.parts.length) return json({ ok: false, error: "bad params" }, 400);
        const parts = b.parts.map((p) => ({ partNumber: p.partNumber, etag: p.etag })).sort((x, y) => x.partNumber - y.partNumber);
        await env.VIDEOS.resumeMultipartUpload(b.key, b.uploadId).complete(parts);
        return json({ ok: true, key: b.key, url: origin + "/v/" + b.key });
      }
      if (path === "/mp/abort" && method === "POST") {
        const b = await request.json().catch(() => ({}));
        if (b.uploadId && b.key) await env.VIDEOS.resumeMultipartUpload(b.key, b.uploadId).abort();
        return json({ ok: true });
      }
      if (path === "/list" && method === "GET") {
        const items = []; let cursor;
        do { const r = await env.VIDEOS.list({ cursor, limit: 1000, include: ["customMetadata"] });
          for (const o of r.objects) items.push({ key: o.key, name: (o.customMetadata && o.customMetadata.original) || o.key.split("/").pop(), size: o.size, uploaded: o.uploaded, url: origin + "/v/" + o.key });
          cursor = r.truncated ? r.cursor : undefined; } while (cursor);
        items.sort((a, b) => new Date(b.uploaded) - new Date(a.uploaded));
        return json(items);
      }
      if (path.startsWith("/v/") && method === "DELETE") {
        await env.VIDEOS.delete(decodeURIComponent(path.slice(3)));
        return json({ ok: true });
      }
      return json({ ok: false, error: "not found" }, 404);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e) }, 500);
    }
  }
};
