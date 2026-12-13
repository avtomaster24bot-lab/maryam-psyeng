/* Шифрование закрытой базы: AES-GCM 256, ключ контента (CEK) обёрнут каждым ключом доступа (PBKDF2-SHA256).
   Работает в браузере и в Node 18+ (globalThis.crypto.subtle). */
(function (root) {
  const C = (root.crypto && root.crypto.subtle) ? root.crypto : null;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 120000;
  const b64 = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const rnd = (n) => C.getRandomValues(new Uint8Array(n));
  const norm = (k) => String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  async function kid(key) { const h = await C.subtle.digest("SHA-256", enc.encode("mm-kid:" + norm(key))); return Array.from(new Uint8Array(h)).slice(0, 3).map((x) => x.toString(16).padStart(2, "0")).join(""); }
  async function kek(key, salt) {
    const base = await C.subtle.importKey("raw", enc.encode(norm(key)), "PBKDF2", false, ["deriveKey"]);
    return C.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function newCEK() { return C.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]); }
  async function exportCEK(cek) { return new Uint8Array(await C.subtle.exportKey("raw", cek)); }
  async function importCEK(raw) { return C.subtle.importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]); }
  async function wrap(cek, key, meta) {
    const salt = rnd(16), iv = rnd(12), k = await kek(key, salt);
    const ct = await C.subtle.encrypt({ name: "AES-GCM", iv }, k, await exportCEK(cek));
    return Object.assign({ id: "k" + b64(rnd(6)).replace(/[^a-zA-Z0-9]/g, ""), kid: await kid(key), created: new Date().toISOString().slice(0, 10) }, meta, { salt: b64(salt), iv: b64(iv), ct: b64(ct) });
  }
  async function unwrap(entry, key) {
    const k = await kek(key, unb64(entry.salt));
    const raw = await C.subtle.decrypt({ name: "AES-GCM", iv: unb64(entry.iv) }, k, unb64(entry.ct));
    return importCEK(new Uint8Array(raw));
  }
  async function encryptJSON(cek, obj) { const iv = rnd(12); const ct = await C.subtle.encrypt({ name: "AES-GCM", iv }, cek, enc.encode(JSON.stringify(obj))); return { iv: b64(iv), ct: b64(ct) }; }
  async function decryptJSON(cek, p) { const pt = await C.subtle.decrypt({ name: "AES-GCM", iv: unb64(p.iv) }, cek, unb64(p.ct)); return JSON.parse(dec.decode(pt)); }
  function genKey(prefix) { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const r = rnd(12); let s = ""; for (let i = 0; i < 12; i++) { s += A[r[i] % A.length]; if (i % 4 === 3 && i < 11) s += "-"; } return (prefix ? prefix + "-" : "") + s; }
  function isExpired(e) { return !!(e.expires && new Date(e.expires + "T23:59:59") < new Date()); }
  /* ---- Ключ на отдельные эфиры (scope) ----
     Запись ключа оборачивает НЕ общий CEK, а отдельный subCEK; в entry.payload лежит зашифрованный им поднабор
     (только выбранные эфиры и их темы). Общий каталог такой ключ расшифровать не может.
     entry.adminWrap — subCEK, обёрнутый общим CEK админа: так админка пересобирает поднабор при правке эфиров,
     не зная ключей клиентов. */
  function subset(data, ids) {
    const set = new Set(ids), ethers = (data.ethers || []).filter((e) => set.has(e.id)), tp = new Set(ethers.map((e) => e.topic));
    return { topics: (data.topics || []).filter((t) => tp.has(t.id)), ethers };
  }
  async function wrapScoped(cek, key, meta, ids, data) {
    const sub = await newCEK(); const entry = await wrap(sub, key, Object.assign({}, meta, { scope: ids.slice() }));
    entry.payload = await encryptJSON(sub, subset(data, ids));
    const iv = rnd(12); entry.adminWrap = { iv: b64(iv), ct: b64(await C.subtle.encrypt({ name: "AES-GCM", iv }, cek, await exportCEK(sub))) };
    return entry;
  }
  /* пересобрать поднаборы всех ограниченных ключей (после правки/удаления эфиров); неактуальные id удаляются из scope */
  async function refreshScoped(access, cek, data) {
    for (const e of access.keys) {
      if (!e.adminWrap || !Array.isArray(e.scope)) continue;
      const sub = await importCEK(new Uint8Array(await C.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.adminWrap.iv) }, cek, unb64(e.adminWrap.ct))));
      const have = new Set((data.ethers || []).map((x) => x.id)); e.scope = e.scope.filter((id) => have.has(id));
      e.payload = await encryptJSON(sub, subset(data, e.scope));
    }
  }
  /* Открыть базу ключом. role: "viewer" | "admin" | undefined(любой) */
  async function open(access, key, role) {
    const id = await kid(key);
    const cands = access.keys.filter((e) => e.kid === id && (!role || e.role === role || (role === "viewer" && e.role === "admin")));
    for (const e of cands) {
      try { const cek = await unwrap(e, key); if (isExpired(e)) return { error: "expired", entry: e };
        const data = await decryptJSON(cek, e.payload || access.payload); return { cek, data, entry: e, scoped: !!e.payload }; } catch (_) {}
    }
    return { error: "invalid" };
  }
  root.MMVault = { subset, wrapScoped, refreshScoped, b64, unb64, norm, kid, newCEK, wrap, unwrap, encryptJSON, decryptJSON, genKey, isExpired, open };
})(typeof window !== "undefined" ? window : globalThis);
