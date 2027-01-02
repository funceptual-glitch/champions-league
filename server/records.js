"use strict";
/* Kalıcı kayıtlar: şampiyonluklar GitHub Gist'te tutulur, böylece Render yeniden başlasa ya da
   hesap değişse bile kaybolmaz. Gerekli tek ayar: GIST_TOKEN (yalnızca "gist" izni olan GitHub anahtarı).
   Gist bulunamazsa ilk kayıtta otomatik oluşturulur ve açıklamasından tekrar bulunur.
   Anahtar yoksa kayıtlar sadece sunucu açıkken bellekte durur. */
const TOKEN = process.env.GIST_TOKEN || "";
const DESC = "champions-league-kayitlari";
const FILE = "champions.json";
const API = "https://api.github.com";

let data = { v: 1, champs: [] };
let gistId = process.env.GIST_ID || "";
let ready = false, saving = false, again = false;

function hdr() {
  return { "Authorization": "Bearer " + TOKEN, "Accept": "application/vnd.github+json", "User-Agent": "champions-league", "Content-Type": "application/json" };
}
async function findGist() {
  if (gistId) return gistId;
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(API + "/gists?per_page=100&page=" + page, { headers: hdr() });
    if (!r.ok) throw new Error("gist listesi " + r.status);
    const list = await r.json();
    const g = list.find(x => x.description === DESC && x.files && x.files[FILE]);
    if (g) return (gistId = g.id);
    if (list.length < 100) break;
  }
  return "";
}
async function load() {
  if (!TOKEN) { ready = true; return; }
  try {
    const id = await findGist();
    if (id) {
      const r = await fetch(API + "/gists/" + id, { headers: hdr() });
      if (!r.ok) throw new Error("gist " + r.status);
      const g = await r.json(), f = g.files[FILE];
      let txt = f && f.content;
      if (f && f.truncated && f.raw_url) txt = await (await fetch(f.raw_url, { headers: hdr() })).text();
      const d = JSON.parse(txt || "{}");
      if (d && Array.isArray(d.champs)) {
        // açılıştan önce bellekte biriken kayıtlar kaybolmasın
        const pending = data.champs.filter(c => !d.champs.some(x => x.id === c.id));
        data = { v: 1, champs: d.champs.concat(pending).filter(c => !voided(c)) };
        if (pending.length) save();
      }
    }
    console.log("kayıtlar yüklendi:", data.champs.length, "şampiyonluk");
  } catch (e) { console.log("kayıtlar okunamadı:", e.message); }
  ready = true;
}
async function save() {
  if (!TOKEN) return;
  if (saving) { again = true; return; }
  saving = true;
  try {
    const body = JSON.stringify({ files: { [FILE]: { content: JSON.stringify(data) } } });
    const id = await findGist();
    if (id) {
      const r = await fetch(API + "/gists/" + id, { method: "PATCH", headers: hdr(), body });
      if (!r.ok) throw new Error("kayıt " + r.status);
    } else {
      const r = await fetch(API + "/gists", { method: "POST", headers: hdr(), body: JSON.stringify({ description: DESC, public: false, files: { [FILE]: { content: JSON.stringify(data) } } }) });
      if (!r.ok) throw new Error("gist oluşturma " + r.status);
      gistId = (await r.json()).id;
    }
  } catch (e) { console.log("kayıt yazılamadı:", e.message); setTimeout(save, 60000); }
  saving = false;
  if (again) { again = false; save(); }
}
// sayılmayan şampiyonluklar (kullanıcı kararı): 26 Aralık 2026 sabahına kadar (TR) 2 kişilik oyunlarda kazanılanlar.
// Telefon yedeklerinden de geri eklenmezler.
const VOID_FROM = Date.UTC(2026, 11, 25, 21), VOID_TO = Date.UTC(2026, 11, 26, 6, 30);   // 26 Aralık 00:00–09:30 TR
// liste 26 Aralık 2026 21:00'den (TR) itibaren sıfırdan başlar (kullanıcı kararı); öncesi telefon yedeklerinden de geri gelmez
const LIST_FROM = Date.UTC(2026, 11, 26, 18);
const voided = c => c.at < LIST_FROM || (c.at >= VOID_FROM && c.at < VOID_TO && (Number(c.players) || 0) <= 2);
// kodla birlikte gelen kayıtlar (güncellemelerde silinmez): elle eklenen geçmiş şampiyonluklar
try { data.champs = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "data", "champions-seed.json"), "utf8")).filter(c => !voided(c)); } catch (e) { data.champs = []; }
// rec: { id, name, at, unbeaten, pts, players }
function addChamp(rec) {
  if (voided(rec)) return false;
  if (data.champs.some(c => c.id === rec.id)) return false;
  data.champs.push(rec);
  data.champs.sort((a, b) => a.at - b.at);
  save();
  return true;
}
// telefonlardaki yedekten geri yükleme: sunucu sıfırlandıysa kayıtlar telefonlardan geri gelir
function mergeFromClient(list) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  const now = Date.now();
  list.slice(0, 500).forEach(c => {
    if (!c || typeof c.id !== "string" || c.id.length > 60 || typeof c.name !== "string") return;
    const name = c.name.trim().slice(0, 20), at = Number(c.at);
    if (!name || !(at > 1735689600000 && at <= now + 60000)) return;   // 2025 sonrası, gelecekte değil
    if (addChamp({ id: c.id, name, at, unbeaten: !!c.unbeaten, pts: Number(c.pts) || 0, players: Math.min(20, Number(c.players) || 0), mode: String(c.mode || "").slice(0, 10) })) n++;
  });
  return n;
}
const key = n => String(n || "").trim().toLocaleLowerCase("tr");
function summary() {
  const by = new Map();
  data.champs.forEach(c => {
    const k = key(c.name);
    const r = by.get(k) || { name: c.name, n: 0, unb: 0, last: 0 };
    r.n++; if (c.unbeaten) r.unb++;
    if (c.at >= r.last) { r.last = c.at; r.name = c.name; }
    by.set(k, r);
  });
  const table = [...by.values()].sort((a, b) => b.n - a.n || b.unb - a.unb || a.last - b.last);
  const recent = data.champs.slice(-12).reverse().map(c => ({ name: c.name, at: c.at, unbeaten: !!c.unbeaten, pts: c.pts, players: c.players }));
  const all = data.champs.map(c => ({ id: c.id, name: c.name, at: c.at, unbeaten: !!c.unbeaten, pts: c.pts, players: c.players, mode: c.mode }));
  return { table, recent, all, total: data.champs.length, stored: !!TOKEN, ready };
}

module.exports = { load, addChamp, mergeFromClient, summary };
