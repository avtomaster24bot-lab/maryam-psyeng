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
  /* ================= v2: мгновенные самодостаточные ключи MM2-… =================
     Каждый эфир зашифрован своим 128-битным ключом ek: access.items[id] = AES-GCM(ek, эфир).
     ek хранятся только в зашифрованном общем payload (data.etherKeys). Ключ MM2 несёт в себе:
       полный доступ (mode 1): [02][01][expDays u16][tid 4B][rawCEK 16|32B]
       выбранные эфиры (mode 2): [02][02][expDays u16][tid 4B][count 1B] + count × [idx u16][ek 16B]
     idx — позиция эфира в access.itemOrder (позиции не меняются). Публиковать ничего не нужно. */
  const EPOCH = Date.UTC(2025, 0, 1), DAY = 864e5;
  const b64u = (bytes) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return unb64(s); };
  const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, "0")).join("");
  const expToDays = (iso) => iso ? Math.max(1, Math.round((Date.parse(iso + "T00:00:00Z") - EPOCH) / DAY)) : 0;
  const daysToExp = (d) => d ? new Date(EPOCH + d * DAY).toISOString().slice(0, 10) : null;
  const ekKey = (raw, use) => C.subtle.importKey("raw", raw, "AES-GCM", false, [use]);
  /* поддерживать поштучно зашифрованные эфиры (вызывать перед шифрованием payload) */
  async function syncItems(access, data) {
    data.etherKeys = data.etherKeys || {}; access.itemOrder = access.itemOrder || []; const items = {};
    for (const e of data.ethers || []) {
      if (!data.etherKeys[e.id]) data.etherKeys[e.id] = b64(rnd(16));
      if (!access.itemOrder.includes(e.id)) access.itemOrder.push(e.id);
      const iv = rnd(12), k = await ekKey(unb64(data.etherKeys[e.id]), "encrypt");
      items[e.id] = { iv: b64(iv), ct: b64(await C.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(e)))) };
    }
    const live = new Set((data.ethers || []).map((e) => e.id));
    Object.keys(data.etherKeys).forEach((id) => { if (!live.has(id)) delete data.etherKeys[id]; });
    access.items = items; access.topicsMeta = (data.topics || []).map((t) => ({ id: t.id, icon: t.icon, title: t.title }));
    access.revoked = access.revoked || []; access.v = 2;
  }
  /* создать ключ MM2. o: { mode: 1, cek, expires } | { mode: 2, entries: [{ idx, ek(Uint8Array) }], expires } */
  async function makeKey2(o) {
    const d = expToDays(o.expires), tid = rnd(4); let body;
    if (o.mode === 1) { const raw = new Uint8Array(await C.subtle.exportKey("raw", o.cek)); body = new Uint8Array(8 + raw.length); body.set(raw, 8); }
    else { const n = o.entries.length; if (!n || n > 255) throw new Error("1–255 эфиров"); body = new Uint8Array(9 + 18 * n); body[8] = n;
      o.entries.forEach((x, i) => { const p = 9 + 18 * i; body[p] = x.idx >> 8; body[p + 1] = x.idx & 255; body.set(x.ek, p + 2); }); }
    body[0] = 2; body[1] = o.mode; body[2] = d >> 8; body[3] = d & 255; body.set(tid, 4);
    return "MM2-" + b64u(body);
  }
  const clean2 = (key) => String(key || "").replace(/\s+/g, "");
  const isKey2 = (key) => /^MM2-/.test(clean2(key));
  function peek2(key) { try { const b = unb64u(clean2(key).slice(4)); if (b[0] !== 2) return null; const d = (b[2] << 8) | b[3];
    return { mode: b[1], tid: hex(b.slice(4, 8)), expires: daysToExp(d), count: b[1] === 2 ? b[8] : null }; } catch (_) { return null; } }
  async function open2(access, key) {
    let b; try { b = unb64u(clean2(key).slice(4)); } catch (_) { return { error: "invalid" }; }
    if (b.length < 9 || b[0] !== 2) return { error: "invalid" };
    const mode = b[1], days = (b[2] << 8) | b[3], tid = hex(b.slice(4, 8)), expires = daysToExp(days);
    const entry = { label: mode === 1 ? "Полный доступ" : "Персональный доступ", expires, tid, v: 2 };
    if ((access.revoked || []).includes(tid)) return { error: "revoked", entry };
    if (days && Date.now() > EPOCH + (days + 1) * DAY) return { error: "expired", entry };
    try {
      if (mode === 1) {
        const raw = b.slice(8); if (raw.length !== 16 && raw.length !== 32) return { error: "invalid" };
        const data = await decryptJSON(await importCEK(raw), access.payload); delete data.etherKeys;
        return { data, scope: "all", scoped: false, entry };
      }
      if (mode === 2) {
        const n = b[8]; if (!n || b.length !== 9 + 18 * n) return { error: "invalid" };
        const ethers = [];
        for (let i = 0; i < n; i++) { const p = 9 + 18 * i, idx = (b[p] << 8) | b[p + 1], id = (access.itemOrder || [])[idx], it = id && access.items && access.items[id];
          if (!it) continue; const k = await ekKey(b.slice(p + 2, p + 18), "decrypt");
          ethers.push(JSON.parse(dec.decode(await C.subtle.decrypt({ name: "AES-GCM", iv: unb64(it.iv) }, k, unb64(it.ct))))); }
        if (!ethers.length) return { error: "invalid" };
        const tp = new Set(ethers.map((e) => e.topic));
        return { data: { topics: (access.topicsMeta || []).filter((t) => tp.has(t.id)), ethers }, scope: ethers.map((e) => e.id), scoped: true, entry };
      }
    } catch (_) {}
    return { error: "invalid" };
  }

  /* Терпимость к ошибкам ввода: кириллица-двойники (А→A), набор в русской раскладке (ф→A), путаница 0/O и 1/I/L. */
  const LOOK = { "А":"A","В":"B","Е":"E","Ё":"E","К":"K","М":"M","Н":"H","О":"O","Р":"P","С":"C","Т":"T","У":"Y","Х":"X" };
  const LAYOUT = { "Й":"Q","Ц":"W","У":"E","К":"R","Е":"T","Н":"Y","Г":"U","Ш":"I","Щ":"O","З":"P","Ф":"A","Ы":"S","В":"D","А":"F","П":"G","Р":"H","О":"J","Л":"K","Д":"L","Я":"Z","Ч":"X","С":"C","М":"V","И":"B","Т":"N","Ь":"M" };
  function variants(key) {
    const up = String(key || "").toUpperCase();
    const bases = new Set([norm(up), norm(up.replace(/./g, (c) => LOOK[c] || c)), norm(up.replace(/./g, (c) => LAYOUT[c] || c))]);
    const out = new Set();
    for (const b of bases) {
      if (!b) continue;
      const amb = [...b].map((c, i) => ("0O".includes(c) || "1IL".includes(c)) ? i : -1).filter((i) => i >= 0).slice(0, 8);
      for (let m = 0; m < (1 << amb.length) * 2 && out.size < 600; m++) {
        const a = [...b];
        amb.forEach((pos, j) => { const c = a[pos]; const bit = (m >> j) & 1; if ("0O".includes(c)) a[pos] = bit ? (c === "0" ? "O" : "0") : c; else if (m & (1 << amb.length)) a[pos] = bit ? "1" : (c === "1" ? "I" : c); else a[pos] = bit ? (c === "1" ? "L" : "1") : c; });
        out.add(a.join(""));
      }
      out.add(b);
    }
    const arr = [...out]; const first = norm(up); return [first, ...arr.filter((x) => x !== first)];
  }
  async function open(access, key, role) {
    if (isKey2(key)) return role === "admin" ? { error: "invalid" } : open2(access, key);
    let expired = null;
    for (const k of variants(key)) {
      const id = await kid(k);
      const cands = access.keys.filter((e) => e.kid === id && (!role || e.role === role || (role === "viewer" && e.role === "admin")));
      for (const e of cands) {
        try { const cek = await unwrap(e, k); if (isExpired(e)) { expired = { error: "expired", entry: e }; continue; }
          const data = await decryptJSON(cek, e.payload || access.payload); return { cek, data, entry: e, scoped: !!e.payload }; } catch (_) {}
      }
    }
    return expired || { error: "invalid" };
  }

  async function diag(access, key) {
    const s = String(key || ""); const cls = [];
    if (/[A-Z]/.test(s)) cls.push("A"); if (/[a-z]/.test(s)) cls.push("a"); if (/[0-9]/.test(s)) cls.push("9");
    if (/[\u0400-\u04FF]/.test(s)) cls.push("кир"); if (/\s/.test(s)) cls.push("_"); if (/[^A-Za-z0-9\s\u0400-\u04FF]/.test(s)) cls.push("#");
    let hit = 0; try { for (const k of variants(s)) { const id = await kid(k); if (access.keys.some((e) => e.kid === id)) { hit = 1; break; } } } catch (_) { hit = -1; }
    const wc = (C && C.subtle) ? "wc+" : "wc-";
    return "Код проверки: " + s.length + "·" + (cls.join("") || "-") + "·" + (isKey2(s) ? "MM2" : "k") + "·" + (hit === 1 ? "id+" : hit === 0 ? "id-" : "id?") + "·" + (access.keys || []).length + "·" + String(access.updated || "").slice(0, 16) + "·" + wc;
  }
  root.MMVault = { diag, syncItems, makeKey2, peek2, isKey2, open2, expToDays, daysToExp, subset, wrapScoped, refreshScoped, b64, unb64, norm, kid, newCEK, wrap, unwrap, encryptJSON, decryptJSON, genKey, isExpired, open };
})(typeof window !== "undefined" ? window : globalThis);
