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
        data = { v: 1, champs: d.champs.concat(pending) };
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
// rec: { id, name, at, unbeaten, pts, players }
function addChamp(rec) {
  if (data.champs.some(c => c.id === rec.id)) return;
  data.champs.push(rec);
  save();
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
  return { table, recent, total: data.champs.length, stored: !!TOKEN, ready };
}

module.exports = { load, addChamp, summary };
