#!/usr/bin/env node
/* Управление ключами закрытой базы из командной строки (то же, что делает admin.html).
   node scripts/access-cli.mjs init <catalog.json> <MASTER_KEY>       — создать data/access.json
   node scripts/access-cli.mjs add "<метка>" [YYYY-MM-DD] [KEY]        — выдать ключ (печатает ключ)
   node scripts/access-cli.mjs revoke <id>                             — отозвать ключ
   node scripts/access-cli.mjs list
   node scripts/access-cli.mjs mm2 [all|e01,e05] [YYYY-MM-DD]          — мгновенный ключ MM2 (без публикации)
   Для add/revoke нужен мастер-ключ: MASTER_KEY=... в окружении. */
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
await import(path.join(dir, "../assets/js/vault.js"));
const V = globalThis.MMVault, FILE = path.join(dir, "../data/access.json");
const [cmd, a, b, c] = process.argv.slice(2);
const load = () => JSON.parse(fs.readFileSync(FILE, "utf8"));
const save = (x) => { x.updated = new Date().toISOString(); fs.writeFileSync(FILE, JSON.stringify(x, null, 1)); };
async function masterCEK(acc) { const r = await V.open(acc, process.env.MASTER_KEY, "admin"); if (!r.cek) throw new Error("Неверный MASTER_KEY"); return r.cek; }
if (cmd === "init") {
  const data = JSON.parse(fs.readFileSync(a, "utf8")); const cek = await V.newCEK();
  const acc = { v: 2, keys: [await V.wrap(cek, b, { label: "Мастер-ключ (админ)", role: "admin", expires: null })] };
  await V.syncItems(acc, data); acc.payload = await V.encryptJSON(cek, data);
  save(acc); console.log("access.json создан");
} else if (cmd === "add") {
  const acc = load(); const cek = await masterCEK(acc); const key = c || V.genKey("MM");
  const e = await V.wrap(cek, key, { label: a || "Клиент", role: "viewer", expires: b || null }); acc.keys.push(e); save(acc); console.log(key, e.id);
} else if (cmd === "mm2") { /* мгновенный ключ: node scripts/access-cli.mjs mm2 [all|e01,e05] [YYYY-MM-DD] */
  const acc = load(); const r = await V.open(acc, process.env.MASTER_KEY, "admin"); if (!r.cek) throw new Error("Неверный MASTER_KEY");
  const key = !a || a === "all" ? await V.makeKey2({ mode: 1, cek: r.cek, expires: b || null })
    : await V.makeKey2({ mode: 2, expires: b || null, entries: a.split(",").map((id) => ({ idx: acc.itemOrder.indexOf(id), ek: V.unb64(r.data.etherKeys[id]) })) });
  console.log(key);
} else if (cmd === "revoke") { const acc = load(); acc.keys = acc.keys.filter((k) => k.id !== a); save(acc); console.log("ok");
} else if (cmd === "list") { for (const k of load().keys) console.log(k.id, k.role, k.label, k.created, k.expires || "бессрочно");
} else console.log("команды: init | add | revoke | list");
