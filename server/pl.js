"use strict";
/* ---------- Kalıcı lig ----------
   14 takımlı, çift devreli, günlük takvimli lig. Herkes 100 M€ ile gizli kadro kurar; ilk maç saatinde kadrolar
   kilitlenir, eksikler orta seviye botlarla tamamlanır. Maçlar her gün 09:00, 12:00, 15:00, 19:00, 21:00 ve 23:00'te oynanır (her seferinde bir hafta,
   7 maç arka arkaya). İlk yarı bitince bir sonraki maç saatine kadar transfer penceresi açılır: kalan parayla alım,
   satılan oyuncunun alış fiyatının %90'ı geri gelir.

   Kalıcılık: bütün lig küçük bir kayıtta (rec) durur. Maç sonuçları saklanmaz; aynı kadro ve aynı tohumla her
   seferinde aynı maç üretilir. Kayıt her değişiklikte sürüm numarasını artırır ve ligdeki telefonlara kaydedilir;
   sunucu sıfırlanırsa (Render uykusu, güncelleme) ilk açan telefon kaydı geri yükler, en yüksek sürüm kazanır. */
const crypto = require("crypto");
const D = require("../public/data.js");
const P = require("./push.js");

const CODE = "LIG";
const FAST = process.env.CL_FAST === "1";
const TZ = 3 * 3600e3;                       // Türkiye saati (UTC+3)
const MATCH_MS = (FAST ? 3 : 40) * 1000;
const GAP_MS = (FAST ? 0.5 : 5) * 1000;
const SLOT_FAST = Number(process.env.PL_SLOT || 25) * 1000;   // hızlı testte maç saatleri arası
// Şampiyonlar Ligi açık mı (kullanıcı kararı, 26 Aralık 2026: ana ekrandan kaldırıldı, kod duruyor).
// Geri açmak için true yap ya da PL_ON=1 ortam değişkeni ver.
const ON = process.env.PL_ON === "1";
const TEAMS = 14;
const BOT_NAMES = ["Bot Aylin", "Bot Ece", "Bot Ozan", "Bot Mert", "Bot Deniz", "Bot Zeynep", "Bot Emre", "Bot Kaan", "Bot Selin", "Bot Burak", "Bot Elif", "Bot Can", "Bot Defne", "Bot Arda"];
const SALT = crypto.randomBytes(8).toString("hex");

let X = null;          // server.js'den gelen yardımcılar
let fresh = false, bootAt = Date.now();   // sunucu yeni açıldı ve henüz telefonlardan kayıt gelmedi
const GRACE = FAST ? 3000 : 10 * 60 * 1000;
let rec = null;        // lig kaydı
let room = null;       // kayıttan kurulan sanal oda (oda sistemiyle aynı yapı)

const atTR = (y, mo, d, h) => Date.UTC(y, mo - 1, d, h) - TZ;
const keyOf = n => String(n || "").trim().toLocaleLowerCase("tr");
const price = id => D.plPrice(D.PLAYERS[id].ovr);

/* ---------- takvim ---------- */
// ilk maç saatinden sonra her gün 12:00 ve 19:00
// maç saatleri: 26 Aralık 2026'dan önceki günler 12/15/19 (oynanmış haftaların saati değişmesin),
// o günden itibaren 09/12/15/19/21/23
const H3 = [12, 15, 19], H6 = [9, 12, 15, 19, 21, 23], H6_FROM = Date.UTC(2026, 11, 26) - TZ;
const TW_MIN = 8 * 3600e3;
function hoursOn(dayBase) { return dayBase >= H6_FROM ? H6 : H3; }
function slotTimes(start, count) {
  if (FAST) return Array.from({ length: count }, (_, i) => start + i * SLOT_FAST);
  const out = [start], d0 = new Date(start + TZ);
  for (let day = 1; out.length < count; day++) {
    const base = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate() + day) - TZ;
    for (const h of hoursOn(base)) {
      if (out.length >= count) break;
      const t = base + h * 3600e3;
      // devre arası: ikinci yarı, ilk yarının son maç saatinden en az 8 saat sonraki ilk maç saatinde başlar
      if (out.length === HALF && t < out[HALF - 1] + TW_MIN) continue;
      out.push(t);
    }
  }
  return out;
}
// çift devreli fikstür (daire yöntemi): 26 hafta x 7 maç
function roundsOf(n) {
  const t = [...Array(n).keys()], R = [];
  for (let r = 0; r < n - 1; r++) {
    const ps = [];
    for (let i = 0; i < n / 2; i++) { let a = t[i], b = t[n - 1 - i]; if ((r + i) % 2) [a, b] = [b, a]; ps.push([a, b]); }
    R.push(ps); t.splice(1, 0, t.pop());
  }
  return R.concat(R.map(ps => ps.map(([a, b]) => [b, a])));
}
const ROUNDS = roundsOf(TEAMS), HALF = ROUNDS.length / 2;
function times() { return slotTimes(rec.start, ROUNDS.length + 1); }   // + final için bir saat
function twOpenAt(L) {   // ilk yarının son maçı bitince
  const last = L.matches[HALF * (TEAMS / 2) - 1];
  return X.endOf(L, last) + (FAST ? 1500 : 30000);
}
function twCloseAt() { return times()[HALF] - (FAST ? 4000 : 60000); }

/* ---------- kayıt ---------- */
function newRec(season, start, managers, champs, v) {
  return { v: v || 1, season, start, seed: crypto.randomBytes(4).readUInt32LE(0), managers: managers || [], order: null, bots: null, h1: null, h2: null, buys: {}, champs: champs || [] };
}
function nextStart(after) {   // en az 20 saat sonraki 19:00
  if (FAST) return after + 30000;
  const d = new Date(after + 20 * 3600e3 + TZ);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TZ + 19 * 3600e3;
  if (t < after + 20 * 3600e3) t += 24 * 3600e3;
  return t;
}
function bump() { rec.v++; }

/* ---------- bütçe ---------- */
// kadro kurma: 100 - kadronun fiyatı. Transfer: satılan (ilk yarı kadrosundan çıkan) oyuncunun alış fiyatının %10'u kesilir.
function spent(key, slots) {
  let s = 0;
  slots.forEach(id => { if (id != null) s += price(id); });
  if (rec.h1 && rec.h1[key]) rec.h1[key].slots.forEach(id => { if (id != null && !slots.includes(id)) s += Math.round(price(id) * 10) / 100; });
  return Math.round(s * 10) / 10;
}
// maç parası: ev galibiyeti 1 M€, beraberlik 0,5 M€, deplasman galibiyeti 2 M€ (biten maçlar)
const PRIZE = { home: 1, draw: .5, away: 2 };
function earnings(key, onlyFirstHalf) {
  if (!rec.order || !room || !room.league) return 0;
  const ti = rec.order.indexOf(key), now = Date.now(), L = room.league;
  if (ti < 0) return 0;
  let e = 0;
  L.matches.forEach((m, i) => {
    if (m.pend || m.final || (onlyFirstHalf && i >= HALF * (TEAMS / 2)) || now < X.endOf(L, m)) return;
    if (m.h !== ti && m.a !== ti) return;
    const d = m.sc[0] - m.sc[1];
    if (d === 0) e += PRIZE.draw;
    else if (m.h === ti && d > 0) e += PRIZE.home;
    else if (m.a === ti && d < 0) e += PRIZE.away;
  });
  return e;
}
function left(key, slots) { return Math.round((D.PL_BUDGET + earnings(key, true) - spent(key, slots)) * 10) / 10; }

/* ---------- sanal oda ---------- */
function mkPlayer(name, bot, sq, prev) {
  const id = "p" + crypto.createHash("sha1").update(keyOf(name)).digest("hex").slice(0, 8);
  const old = prev && prev.players.find(p => p.id === id);   // açık bağlantılar yeni odaya taşınır
  return {
    id, token: bot ? null : crypto.createHash("sha1").update(keyOf(name) + SALT).digest("hex").slice(0, 24), name, bot: !!bot,
    conn: old ? old.conn : 0, offAt: Date.now(), ready: false, squad: { formation: sq.formation, slots: sq.slots.slice(), coach: null }, res: old ? old.res : new Set()
  };
}
function curSquad(key) {   // devre arasından sonra ikinci yarı kadrosu, önce ilk yarı, kurulumda menajerin çalıştığı kadro
  const m = rec.managers.find(x => x.key === key);
  if (rec.h2 && rec.h2[key]) return rec.h2[key];
  if (inTw() && m) return m;
  if (rec.h1 && rec.h1[key]) return rec.h1[key];
  return m || { formation: "4-3-3", slots: Array(11).fill(null) };
}
function inBuild() { return !rec.h1; }
function inTw() { return !!(rec.h1 && !rec.h2 && room && room.league && Date.now() >= twOpenAt(room.league)); }
function phaseOf() {
  if (!rec.h1) return "draft";
  if (rec.finishedAt) return "done";
  if (!rec.h2 && room && room.league && Date.now() >= twOpenAt(room.league)) return "draft";
  return "league";
}
function materialize() {
  const old = room;
  room = {
    code: CODE, pl: true, players: [], hostId: null, phase: "draft", draftSec: 0, draftEndsAt: Infinity, mode: "pl",
    league: null, doneAt: Infinity, touched: Date.now(), created: rec.season, specs: old ? old.specs : []
  };
  if (!rec.order) rec.managers.forEach(m => { const p = mkPlayer(m.name, false, m, old); p.ready = !!m.ready; room.players.push(p); });
  else rec.order.forEach(k => {
    const m = rec.managers.find(x => x.key === k), b = rec.bots && rec.bots.find(x => x.key === k);
    room.players.push(mkPlayer(m ? m.name : b.name, !m, curSquad(k), old));
  });
  if (rec.h1) buildLeague();
  room.phase = phaseOf();
  if (room.phase === "draft") room.draftEndsAt = rec.h1 ? twCloseAt() : rec.start;
  X.rooms.set(CODE, room);
  // eski bağlantılar yeni odaya taşındı (aynı oyuncu kimliği); kimliği değişenler yeniden bağlanır
  if (old) old.players.forEach(p => { if (!room.players.some(q => q.id === p.id)) p.res.forEach(r => { try { r.end(); } catch (e) { /* */ } }); });
  return room;
}
function buildLeague() {
  const tt = times(), L = { startAt: rec.start, matchMs: MATCH_MS, gapMs: GAP_MS, penLead: X.PEN_LEAD, penStep: X.PEN_STEP, matches: [] };
  room.league = L;
  const sqOf = (k, half) => (half === 2 ? rec.h2 : rec.h1)[k];
  ROUNDS.forEach((ps, r) => {
    let t = tt[r];
    const half = r < HALF ? 1 : 2;
    ps.forEach(([hi, ai], j) => {
      if (half === 2 && !rec.h2) { L.matches.push({ h: hi, a: ai, s: t, ev: [], bl: [], sc: [0, 0], pend: true }); t += MATCH_MS + GAP_MS; return; }
      const res = X.simulate(sqOf(rec.order[hi], half), sqOf(rec.order[ai], half), X.hashSeed("pl" + rec.season + ":" + rec.seed + ":" + r + ":" + j), { fair: "pl" });
      const m = { h: hi, a: ai, s: t, ev: res.ev, bl: res.blocks, sc: res.score, d: res.d, st: res.st };
      if (half === 1) m.sq = [sqOf(rec.order[hi], 1).slots.slice(), sqOf(rec.order[ai], 1).slots.slice()];
      L.matches.push(m); t = X.endOf(L, m) + GAP_MS;
    });
  });
  if (!rec.h2) {
    L.endAt = L.matches[L.matches.length - 1].s + MATCH_MS; L.champAt = L.endAt + 3000; L.champMs = 10000; L.tw = twOpenAt(L);
    room.doneAt = Infinity; return;
  }
  // ikinci yarı da hazır: final (1. ve 2. eşit puanda biterse) bir sonraki maç saatinde
  const n0 = L.matches.length;
  X.finishLeague(room, MATCH_MS + GAP_MS, MATCH_MS);
  if (L.matches.length > n0) {
    const fm = L.matches[L.matches.length - 1], delta = tt[ROUNDS.length] - fm.s;
    fm.s += delta; L.endAt += delta; L.champAt += delta; room.doneAt += delta;
  }
}

/* ---------- kilitler ---------- */
function botSquad(r) {   // orta seviye bot: 82-87 arası oyuncular (ortalama ~84-85)
  const fs = D.FORM_NAMES, f = fs[Math.floor(r() * fs.length)], F = D.FORMATIONS[f], used = new Set(), slots = [];
  F.slots.forEach(s => {
    let c = D.PLAYERS.filter(p => !p.auc && !used.has(p.id) && D.eligible(s.role, p) && p.ovr >= 82 && p.ovr <= 87);
    if (!c.length) c = D.PLAYERS.filter(p => !p.auc && !used.has(p.id) && D.eligible(s.role, p));
    const p = c[Math.floor(r() * c.length)]; used.add(p.id); slots.push(p.id);
  });
  return { formation: f, slots };
}
function fillCheap(sq, r) {   // eksik kalan yerlere ucuz (76-82) oyuncu
  const F = D.FORMATIONS[sq.formation], used = new Set(sq.slots.filter(x => x != null));
  sq.slots = sq.slots.map((id, i) => {
    if (id != null) return id;
    let c = D.PLAYERS.filter(p => !p.auc && !used.has(p.id) && D.eligible(F.slots[i].role, p) && p.ovr >= 76 && p.ovr <= 82);
    if (!c.length) c = D.PLAYERS.filter(p => !p.auc && !used.has(p.id) && D.eligible(F.slots[i].role, p));
    const p = c[Math.floor(r() * c.length)]; used.add(p.id); return p.id;
  });
  return sq;
}
function lock() {
  const r = X.rng(rec.seed >>> 0);
  const humans = rec.managers.slice(0, TEAMS);
  rec.bots = BOT_NAMES.slice(0, TEAMS - humans.length).map(n => Object.assign({ key: keyOf(n), name: n }, botSquad(r)));
  rec.h1 = {};
  humans.forEach(m => { rec.h1[m.key] = fillCheap({ formation: m.formation, slots: m.slots.slice() }, r); m.slots = rec.h1[m.key].slots.slice(); m.formation = rec.h1[m.key].formation; });
  rec.bots.forEach(b => { rec.h1[b.key] = { formation: b.formation, slots: b.slots }; });
  const keys = humans.map(m => m.key).concat(rec.bots.map(b => b.key));
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  rec.order = keys;
  bump();
}
function closeTw() {
  const r = X.rng((rec.seed ^ 0x9e3779b9) >>> 0);
  rec.h2 = {};
  rec.order.forEach(k => {
    const m = rec.managers.find(x => x.key === k);
    rec.h2[k] = m ? fillCheap({ formation: m.formation, slots: m.slots.slice() }, r) : rec.h1[k];
  });
  bump();
}

/* ---------- telefon bildirimleri ----------
   Kayda yalnızca yeni alanlar eklenir (eski kayıtlarda yoksa boş sayılır): push (abonelikler), vapid (sunucu anahtarı),
   pn (gönderilmiş bildirimler, iki kez gitmesin). Hepsi lig kaydıyla telefonlara yedeklenir; sunucu yeniden başlasa da kaybolmaz. */
const MIN = 60 * 1000;
const PRE = FAST ? 4000 : 10 * MIN;            // maçtan ne kadar önce
const TWC = FAST ? 6000 : 60 * MIN;            // transfer kapanmadan ne kadar önce
const SUBJ = process.env.RENDER_EXTERNAL_URL || "mailto:cl@example.com";
const hhmm = t => { const d = new Date(t + TZ); return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
// saat eki: 19:00'da, 12:00'de, 19:03'te (okunan son sayıya göre)
const ATE = t => { const d = new Date(t + TZ), mi = d.getUTCMinutes(), n = mi || d.getUTCHours();
  const last = n % 10 ? n % 10 : n % 100 || 0, E = { 0: "da", 1: "de", 2: "de", 3: "te", 4: "te", 5: "te", 6: "da", 7: "de", 8: "de", 9: "da", 10: "da", 20: "de", 30: "da", 40: "ta", 50: "de" };
  return hhmm(t) + "'" + (E[last] || "da"); };
function vapid() {
  if (!rec.vapid) { rec.vapid = P.genKeys(); bump(); }
  return rec.vapid;
}
function pushKey() { return P.pubKey(vapid()); }
function pushSub(name, sub) {
  const key = keyOf(X.cleanName(name));
  if (!rec.managers.some(m => m.key === key)) return "Önce lige katıl";
  const ep = sub && String(sub.endpoint || ""), k = sub && sub.keys || {};
  if (!/^https:\/\//.test(ep) || ep.length > 1000 || typeof k.p256dh !== "string" || typeof k.auth !== "string" || k.p256dh.length > 200 || k.auth.length > 100) return "Geçersiz abonelik";
  rec.push = rec.push || {};
  const old = rec.push[ep];
  if (old && old.k === key && old.p === k.p256dh && old.a === k.auth) return null;   // zaten kayıtlı
  rec.push[ep] = { k: key, p: k.p256dh, a: k.auth, at: Date.now() };
  // kişi başı en fazla 4 cihaz (en eskisi düşer)
  const mine = Object.keys(rec.push).filter(e => rec.push[e].k === key).sort((a, b) => rec.push[b].at - rec.push[a].at);
  mine.slice(4).forEach(e => delete rec.push[e]);
  bump();
  deliver(ep, { title: "🔔 Bildirimler açık", body: "Maçlarından 10 dakika önce ve transfer penceresinde haber vereceğiz.", tag: "hello" });
  return null;
}
function pushUnsub(endpoint) {
  if (rec.push && rec.push[endpoint]) { delete rec.push[endpoint]; bump(); }
}
function deliver(ep, payload) {
  const s = rec.push && rec.push[ep];
  if (!s || !rec.vapid) return;
  P.send(rec.vapid, { endpoint: ep, p256dh: s.p, auth: s.a }, Object.assign({ url: "/" }, payload), SUBJ).then(code => {
    if ((code === 404 || code === 410) && rec.push && rec.push[ep]) { delete rec.push[ep]; bump(); }   // cihaz aboneliği bitirmiş
  });
}
function notify(keys, mk) {   // mk(key) → bildirim (ya da null)
  if (!rec.push || !rec.vapid) return;
  Object.keys(rec.push).forEach(ep => { const s = rec.push[ep]; if (!keys.includes(s.k)) return; const n = mk(s.k); if (n) deliver(ep, n); });
}
function preMatch(r, id) {
  const humans = rec.managers.map(m => m.key);
  if (!rec.order) {   // ilk hafta: eşleşmeler kilitte belli olur
    notify(humans, k => {
      const m = rec.managers.find(x => x.key === k), n = m.slots.filter(x => x != null).length;
      return { title: "⚽ Şampiyonlar Ligi 10 dakika sonra başlıyor", body: "Kadrolar " + ATE(rec.start) + " kilitleniyor. " + (m.ready ? "Kadron hazır, bol şans!" : "Kadronu kontrol et (" + n + "/11)" + (n < 11 ? ", eksik yerlere ucuz oyuncu girer." : ", hazır tuşuna bas.")), tag: id };
    });
    return;
  }
  const L = room.league, per = TEAMS / 2;
  notify(humans, k => {
    const ti = rec.order.indexOf(k), m = L.matches.slice(r * per, r * per + per).find(x => x.h === ti || x.a === ti);
    if (!m) return null;
    const op = room.players[m.h === ti ? m.a : m.h];
    return { title: "⚽ " + (r + 1) + ". hafta 10 dakika sonra", body: "Rakibin: " + (op ? op.name : "?") + " (" + (m.h === ti ? "iç saha" : "deplasman") + ") · Maçın " + ATE(m.s), tag: id };
  });
}
function dueEvents() {
  const tt = times(), ev = [], L = room && room.league;
  ROUNDS.forEach((_, r) => ev.push({ id: "m" + r, at: tt[r] - PRE, until: tt[r], run: id => preMatch(r, id) }));
  const fm = L && L.matches.find(m => m.final);
  if (fm) ev.push({ id: "f", at: fm.s - PRE, until: fm.s, run: id => notify(rec.managers.map(m => m.key), k => {
    const ti = rec.order.indexOf(k), a = room.players[fm.h], b = room.players[fm.a];
    return { title: "🏆 Final 10 dakika sonra!", body: (fm.h === ti || fm.a === ti) ? "Şampiyonluk maçı: rakibin " + (fm.h === ti ? b : a).name + ". Bol şans!" : a.name + " – " + b.name + " şampiyonluk için oynuyor.", tag: id };
  }) });
  if (L && rec.h1 && !rec.h2) {
    const o = twOpenAt(L), c = twCloseAt();
    ev.push({ id: "two", at: o, until: Math.min(o + 30 * MIN, c), run: id => notify(rec.managers.map(m => m.key), k => {
      const m = rec.managers.find(x => x.key === k);
      return { title: "🔁 Transfer penceresi açıldı", body: "Kapanış " + hhmm(c + (FAST ? 0 : MIN)) + ". Bütçen: " + String(left(k, m.slots)).replace(".", ",") + " M€. Satılan oyuncunun %90'ı geri gelir.", tag: id };
    }) });
    ev.push({ id: "twc", at: c - TWC, until: c, run: id => notify(rec.managers.map(m => m.key), () => ({ title: "⏳ Transfer penceresi 1 saat sonra kapanıyor", body: "Son değişikliklerini yap, " + ATE(c + (FAST ? 0 : MIN)) + " ikinci yarı başlıyor.", tag: id })) });
  }
  return ev;
}
let pushAt = 0;
function pushTick(now) {
  if (now - pushAt < (FAST ? 500 : 5000)) return;
  pushAt = now;
  if (!rec.push || !Object.keys(rec.push).length) return;
  rec.pn = rec.pn || [];
  dueEvents().forEach(e => {
    const id = rec.season + ":" + e.id;
    if (now < e.at || now >= e.until || rec.pn.includes(id)) return;
    rec.pn.push(id); if (rec.pn.length > 40) rec.pn = rec.pn.slice(-40);
    bump();
    try { e.run(id); } catch (err) { console.error("bildirim", e.id, err && err.message); }
  });
}
// iki kayıttaki bildirim verisi birleşir: abonelikler (uç noktaya göre, yenisi kazanır), anahtar (eskisi kazanır:
// cihazlar ona abone), gönderilenler (birleşim). Hedef kayıt değiştiyse true.
function mergePush(dst, src) {
  let ch = false;
  if (src.vapid && (!dst.vapid || (src.vapid.at || 0) < (dst.vapid.at || 0))) { dst.vapid = src.vapid; ch = true; }
  if (src.push) {
    dst.push = dst.push || {};
    Object.keys(src.push).forEach(ep => { const a = src.push[ep], b = dst.push[ep]; if (!b || a.at > b.at) { dst.push[ep] = a; ch = true; } });
  }
  if (src.pn) { dst.pn = dst.pn || []; src.pn.forEach(x => { if (!dst.pn.includes(x)) { dst.pn.push(x); ch = true; } }); }
  return ch;
}

/* ---------- dışa açık ---------- */
function init(deps) {
  X = deps;
  rec = newRec(1, FAST ? Date.now() + Number(process.env.PL_START || 40) * 1000 : atTR(2026, 12, 24, 19));
  fresh = true; bootAt = Date.now();
  materialize();
  // Render ücretsiz planda 15 dk boşta kalınca uyur: lig sürerken sunucuyu uyanık tutmak için kendine küçük bir istek atar
  const url = ON && process.env.RENDER_EXTERNAL_URL;   // lig kapalıyken sunucu kendini uyanık tutmaz
  if (url) setInterval(() => { fetch(url + "/api/ping").catch(() => { /* */ }); }, 10 * 60 * 1000);
}
function getRoom() { return room; }
function tick(now) {
  if (!ON || !room) return;
  let changed = false;
  // güvence: sunucu yeni açıldıysa (güncelleme/uyku) kayıt telefonlardan gelene kadar hiçbir kilit ya da geçiş yapılmaz.
  // Böylece boş bir kayıtla lig yeniden başlatılmaz; ilk açan telefon gerçek ligi geri yükler.
  if (fresh && now - bootAt < GRACE) return;
  pushTick(now);
  if (!rec.h1 && now >= rec.start) { lock(); materialize(); changed = true; }
  if (rec.h1 && !rec.h2 && room.phase === "league" && room.league && now >= twOpenAt(room.league)) { room.phase = "draft"; room.draftEndsAt = twCloseAt(); room.plTw = true; changed = true; }
  if (rec.h1 && !rec.h2 && now >= twCloseAt()) { closeTw(); materialize(); changed = true; }
  if (room.phase === "league" && now >= room.doneAt) { finish(now); changed = true; }
  if (room.phase === "done" && now >= rec.finishedAt + (FAST ? 15000 : 30 * 60 * 1000)) { newSeason(now); changed = true; }
  if (changed) X.broadcast(room);
}
function finish(now) {
  const c = room.champ, p = c && room.players[c.i];
  if (p) rec.champs.push({ season: rec.season, name: p.name, bot: !!p.bot, at: now, unbeaten: !!c.unbeaten, pts: c.pts });
  rec.finishedAt = now; bump();
  room.phase = "done";
}
function newSeason(now) {
  const ms = rec.managers.map(m => ({ key: m.key, name: m.name, formation: "4-3-3", slots: Array(11).fill(null), ready: false }));
  const keep = { push: rec.push, vapid: rec.vapid, pn: rec.pn };
  rec = newRec(rec.season + 1, nextStart(now), ms, rec.champs, rec.v + 1);
  Object.keys(keep).forEach(k => { if (keep[k]) rec[k] = keep[k]; });
  materialize();
}
function join(name) {
  name = X.cleanName(name);
  const key = keyOf(name);
  let m = rec.managers.find(x => x.key === key);
  if (!m) {
    if (!inBuild()) return { spec: true };
    if (rec.managers.length >= TEAMS) return { full: true };
    m = { key, name, formation: "4-3-3", slots: Array(11).fill(null), ready: false };
    rec.managers.push(m); bump(); fresh = false; materialize(); X.broadcast(room);
  }
  const p = room.players.find(x => x.id === "p" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 8));
  return p ? { code: CODE, id: p.id, token: p.token, name: m.name } : { spec: true };
}
function check(key, sq, idx, pid) {
  const F = D.FORMATIONS[sq.formation];
  if (!(idx >= 0 && idx < 11) || !D.PLAYERS[pid]) return "Geçersiz seçim";
  if (!D.eligible(F.slots[idx].role, D.PLAYERS[pid])) return "Bu mevkide oynayamaz";
  if (sq.slots.some((x, i) => x === pid && i !== idx)) return "Zaten kadronda";
  const next = sq.slots.slice(); next[idx] = pid;
  const empty = next.filter(x => x == null).length;   // boş yerler için en az 1 M€ ayrılır
  if (left(key, next) - empty < -1e-9) return "Bütçe yetmez";
  return null;
}
function act(rm, me, body) {
  const m = rec.managers.find(x => x.key === keyOf(me.name));
  const editable = !rec.h1 || (room.phase === "draft" && !rec.h2);
  switch (body.type) {
    case "react": return X.reactAct(rm, me, body);
    case "leave": return null;   // ligden çıkılmaz; sadece ana ekrana dönülür
    case "formation": {
      if (!m || !editable) return "Şu an değiştirilemez";
      const sq = { formation: m.formation, slots: m.slots.slice(), coach: null };
      X.B.changeFormation(sq, String(body.f));
      m.formation = sq.formation; m.slots = sq.slots; m.ready = false; break;
    }
    case "pick": {
      if (!m || !editable) return "Şu an değiştirilemez";
      const idx = Number(body.slot), pid = Number(body.pid), err = check(m.key, m, idx, pid);
      if (err) return err;
      m.slots[idx] = pid; m.ready = false; break;
    }
    case "clear": {
      if (!m || !editable) return "Şu an değiştirilemez";
      const idx = Number(body.slot);
      if (idx >= 0 && idx < 11) m.slots[idx] = null;
      m.ready = false; break;
    }
    case "ready": {
      if (!m || rec.h1) return "Şu an değiştirilemez";
      if (body.v && m.slots.some(x => x == null)) return "Önce 11 oyuncuyu seç";
      m.ready = !!body.v; break;
    }
    default: return "Bu işlem ligde yok";
  }
  m.mv = (m.mv || 0) + 1; m.at = Date.now();   // menajer bazında sürüm: yedek birleştirirken en son değişiklik kazanır
  bump();
  const p = room.players.find(x => x.id === me.id);
  if (p) { p.squad = { formation: m.formation, slots: m.slots.slice(), coach: null }; p.ready = m.ready; }
  return null;
}
function viewExtra(me) {
  const key = me && me.name ? keyOf(me.name) : "", m = rec.managers.find(x => x.key === key);
  return {
    season: rec.season, v: rec.v, start: rec.start, tw: room.phase === "draft" && !!rec.h1, until: room.draftEndsAt,
    budget: D.PL_BUDGET + (m ? earnings(key, true) : 0), earned: m ? earnings(key, false) : 0, earnedH1: m ? earnings(key, true) : 0, left: m ? left(key, m.slots) : null, h1: rec.h1 && rec.h1[key] ? rec.h1[key].slots : null,
    managers: rec.managers.map(x => ({ name: x.name, ready: x.ready, filled: x.slots.filter(y => y != null).length })),
    champs: rec.champs.slice(-20), mine: !!m
  };
}
function summary() {
  const tt = times();
  return { season: rec.season, v: rec.v, start: rec.start, phase: room.phase, tw: room.phase === "draft" && !!rec.h1, until: room.draftEndsAt, end: tt[ROUNDS.length - 1], hours: hoursOn(Date.now()), rounds: ROUNDS.length, half: HALF, twFrom: tt[HALF - 1], twTo: twCloseAt() + (FAST ? 0 : 60000), fin: tt[ROUNDS.length],
    managers: rec.managers.map(x => ({ name: x.name, ready: x.ready, filled: x.slots.filter(y => y != null).length })), champs: rec.champs, teams: TEAMS };
}
// telefon yedeği: kayıt hafifçe karıştırılarak verilir (kadrolar ilk maça kadar gizli kalsın diye düz metin değil)
const MASK = "cl-lig";
function pack(o) { const b = Buffer.from(JSON.stringify(o)); for (let i = 0; i < b.length; i++) b[i] ^= MASK.charCodeAt(i % MASK.length); return b.toString("base64"); }
function unpack(s) { const b = Buffer.from(String(s), "base64"); for (let i = 0; i < b.length; i++) b[i] ^= MASK.charCodeAt(i % MASK.length); return JSON.parse(b.toString()); }
function exportRec() { return { v: rec.v, season: rec.season, data: pack(rec) }; }
// Telefondan gelen kayıt sunucudakiyle birleştirilir: lig durumu (kilit, devre arası) en ilerideki kayıttan alınır,
// her menajerin kadrosu ise iki kayıttan hangisinde daha yeniyse oradan alınır. Böylece kimsenin değişikliği kaybolmaz.
function newer(a, b) {   // a menajer kaydı b'den yeni mi?
  const k = x => [x.mv || 0, x.at || 0, x.ready ? 1 : 0, x.slots.filter(y => y != null).length];
  const ka = k(a), kb = k(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] > kb[i];
  return false;
}
function importRec(blob) {
  try {
    const r = unpack(blob.data);
    if (!r || typeof r.v !== "number" || !Array.isArray(r.managers) || typeof r.season !== "number") return false;
    if (r.season < rec.season) return false;
    if (r.season > rec.season) { mergePush(r, rec); rec = r; fresh = false; materialize(); X.broadcast(room); return true; }
    const stage = x => (x.finishedAt ? 3 : x.h2 ? 2 : x.h1 ? 1 : 0);
    const useR = stage(r) > stage(rec) || (stage(r) === stage(rec) && r.v > rec.v);
    const base = useR ? r : rec, other = useR ? rec : r;
    let changed = useR;
    const ms = base.managers.map(m => {
      const o = other.managers.find(x => x.key === m.key);
      if (o && newer(o, m)) { changed = true; return o; }
      return m;
    });
    if (mergePush(base, other)) changed = true;
    if (!base.h1) other.managers.forEach(o => { if (!ms.some(m => m.key === o.key) && ms.length < TEAMS) { ms.push(o); changed = true; } });
    if (!changed) return false;
    base.managers = ms; base.v = Math.max(r.v, rec.v) + 1;
    rec = base; fresh = false; materialize(); X.broadcast(room);
    return true;
  } catch (e) { return false; }
}

module.exports = { ON, _slotTimes: slotTimes, CODE, TEAMS, pushKey, pushSub, pushUnsub, _due: () => dueEvents(), init, tick, join, act, viewExtra, summary, exportRec, importRec, getRoom, left, inTw: () => !!(room && room.phase === "draft" && rec.h1) };
