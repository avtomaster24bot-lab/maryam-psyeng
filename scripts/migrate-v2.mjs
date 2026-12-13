/* Миграция data/access.json → v2 (поштучно зашифрованные эфиры для мгновенных ключей MM2). Ключи берёт из env, не печатает. */
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url)); await import(path.join(dir, "../assets/js/vault.js"));
const V = globalThis.MMVault, FILE = path.join(dir, "../data/access.json");
const acc = JSON.parse(fs.readFileSync(FILE, "utf8"));
const r = await V.open(acc, process.env.MARYAM_MASTER_KEY, "admin"); if (!r.cek) { console.error("master key failed"); process.exit(1); }
const before = { keys: acc.keys.length, ethers: r.data.ethers.length };
await V.syncItems(acc, r.data); acc.payload = await V.encryptJSON(r.cek, r.data); acc.updated = new Date().toISOString();
// проверка до записи
const a = await V.open(acc, process.env.MARYAM_MASTER_KEY, "admin"), b = await V.open(acc, process.env.MARYAM_BAZA_KEY, "viewer");
if (!a.cek || !b.data || b.data.ethers.length !== before.ethers) { console.error("verify failed"); process.exit(1); }
const ids = acc.itemOrder.slice(0, 3), k2 = await V.makeKey2({ mode: 2, entries: ids.map((id) => ({ idx: acc.itemOrder.indexOf(id), ek: V.unb64(a.data.etherKeys[id]) })), expires: null });
const o2 = await V.open(acc, k2, "viewer"); const k1 = await V.makeKey2({ mode: 1, cek: a.cek, expires: "2030-01-01" }); const o1 = await V.open(acc, k1, "viewer");
const adm = await V.open(acc, k1, "admin");
console.log(JSON.stringify({ before, v: acc.v, items: Object.keys(acc.items).length, order: acc.itemOrder.length, topicsMeta: acc.topicsMeta.length,
  mm2_sel: o2.data && o2.data.ethers.length, mm2_sel_len: k2.length, mm2_all: o1.data && o1.data.ethers.length, mm2_all_len: k1.length, mm2_all_exp: o1.entry.expires, mm2_not_admin: !!adm.error, hasEtherKeysLeak: !!(o1.data && o1.data.etherKeys) }));
if (process.argv.includes("--write")) { fs.writeFileSync(FILE, JSON.stringify(acc, null, 1)); console.log("written"); }
