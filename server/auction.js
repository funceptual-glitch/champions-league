"use strict";
/* Açık artırma ile kadro kurma.
   Her tur oyuncu sayısı kadar oyuncu ihaleye çıkar. Üç ihale türü var:

   STANDART: Sırayla teklif verilir ya da pas geçilir. Pas geçen, kalan en düşük oyuncuyu alır ve teklifinin
     yarısını (aşağı yuvarlanır) geri alır. Son kalan en iyi oyuncuyu teklifinin tamamını ödeyerek alır.
   KAPALI TEKLİF: Süre boyunca herkes gizli bir teklif verir (bir kez, değiştirilemez, pas = 0). Süre bitince açılır, en yüksek teklif en iyi oyuncuyu alır.
   TEK TEKLİF: Rastgele sıra. Herkes yalnızca bir kez teklif verir, teklifler herkese açıktır.
     Teklifler sıralanır, en yüksek teklif en iyi oyuncuyu alır (eşitlikte önce teklif veren kazanır).

   Kapalı ve tek tekliflerde en yüksek teklif verenin ödemesi tam, diğerleri teklifinin yarısını geri alır (yuvarlama aşağı). */
const D = require("../public/data.js");
const B = require("./bots.js");

const FAST = process.env.CL_FAST === "1";
const BUDGET = 100;
const BUDGET_BIG = 140;   // 8 ve üzeri kişilik odalarda
// başlangıç bütçesi kişi sayısına göre: 6 ve altı 100, 7 kişi 120, 8 ve üzeri 140
const budgetFor = n => n >= 8 ? BUDGET_BIG : n === 7 ? 120 : BUDGET;
const TW_OFFER = 2;   // transferde her turda çıkan oyuncu sayısı
const T = { turn: FAST ? 1500 : 20000, draw: FAST ? 300 : 6000, intro: FAST ? 200 : 5000, sealed: FAST ? 1500 : 20000, result: FAST ? 300 : 5000, swap: FAST ? 600 : 15000, sell: FAST ? 500 : 20000, spin: FAST ? 1500 : 20000, spinRes: FAST ? 300 : 5000, reveal: FAST ? 200 : 3900 };
const GROUP = { GK: 0, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, DM: 2, CM: 2, AM: 2, LW: 3, RW: 3, ST: 4 };

function coachOvr(c) { return Math.round((c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7); }
function shuffle(arr, rand) { return arr.map(x => [rand(), x]).sort((u, v) => u[0] - v[0]).map(u => u[1]); }

// true: açık artırmadaki her tur kapalı teklif. false: 7 standart + 2 kapalı (biri kaleci) + 2 tek teklif
const ALL_SEALED = false;

// bm (teklif türü, odada seçilir): "mix" karışık (varsayılan), "sealed" hepsi kapalı teklif, "single" hepsi tek teklif
function buildOrder(F, rand, bm) {
  const o = [];
  for (let r = F.rows.length - 1; r >= 0; r--) {
    F.slots.forEach((s, i) => { if (s.row === r) o.push({ kind: "slot", idx: i, role: s.role, lab: s.lab, type: "std" }); });
  }
  // TÜM TURLAR KAPALI TEKLİF: eski karışık sisteme dönmek için ALL_SEALED = false yapılır.
  if (ALL_SEALED || bm === "sealed") { o.forEach(x => { x.type = "sealed"; }); return o; }
  if (bm === "single") { o.forEach(x => { x.type = "single"; }); return o; }
  // 11 turun 7'si standart, 2'si kapalı teklif, 2'si tek teklif.
  // Kaleci turu her zaman kapalı teklif; ikinci kapalı teklif ve 2 tek teklif kalan turlara rastgele dağılır
  const gk = o.findIndex(x => x.role === "GK");
  o[gk].type = "sealed";
  const idx = shuffle(o.map((_, i) => i).filter(i => i !== gk), rand);
  o[idx[0]].type = "sealed";
  idx.slice(1, 3).forEach(i => { o[i].type = "single"; });
  return o;
}

function start(room, rand, now) {
  const formation = D.FORM_NAMES[Math.floor(rand() * D.FORM_NAMES.length)];
  const F = D.FORMATIONS[formation];
  const budget = {}, pers = {}, bstart = budgetFor(room.players.length);
  room.players.forEach(p => {
    p.squad = B.emptySquad(formation); p.ready = true;
    budget[p.id] = bstart; pers[p.id] = 0.8 + rand() * 0.45;
  });
  room.auction = {
    formation, order: buildOrder(F, rand, room.bidMode), rIdx: -1, phase: "draw", phaseEnds: now + T.draw,
    budget, bstart, pers, used: new Set(), usedC: new Set(), round: null, last: null,
    legGrp: new Set(), legN: 0   // bu oyunda çıkan efsaneler (sınır ve mevki kontrolü)
  };
  room.phase = "auction";
}

function pickOffer(a, rd, n, rand) {
  let pool;
  if (rd.kind === "coach") {
    pool = D.COACHES.filter(c => !a.usedC.has(c.id)).map(c => ({ id: c.id, ovr: coachOvr(c) }));
  } else {
    let list = D.PLAYERS.filter(p => !p.noAuc && !a.used.has(p.id) && B.strictOk(rd.role, p));
    if (list.length < n) list = list.concat(D.PLAYERS.filter(p => !p.noAuc && !a.used.has(p.id) && !list.includes(p) && D.eligible(rd.role, p)));
    if (list.length < n) {
      // mevkide yeterli oyuncu kalmadıysa (kalabalık odalarda): aynı hattan, sonra kalan herkesten tamamla
      const grp = GROUP[rd.role];
      const rest = D.PLAYERS.filter(p => !p.noAuc && !a.used.has(p.id) && !list.includes(p));
      const same = rest.filter(p => p.pos.some(x => GROUP[x] === grp));
      list = list.concat(shuffle(same, rand).concat(shuffle(rest.filter(p => !same.includes(p)), rand)).slice(0, n - list.length));
    }
    if (!a.tw) list = capLegs(a, list, rand);   // devre arası transferi bu sınırın dışında
    pool = list.map(p => ({ id: p.id, ovr: p.ovr }));
  }
  pool.sort((x, y) => x.ovr - y.ovr || x.id - y.id);
  if (pool.length <= n) return pool;
  // Dengeli basamaklı seçim: mevki havuzu güce göre oyuncu sayısı kadar EŞİT SAYIDA oyuncudan oluşan dilime bölünür,
  // her dilimden rastgele bir oyuncu gelir. Böylece havuzdaki her oyuncunun bir turda gelme ihtimali eşittir.
  // Yan yana gelenler arasında en az minGap güç farkı korunur (99'un yanına 95 gelmez).
  const len = pool.length, hi = pool[len - 1].ovr, lo = pool[0].ovr;
  const topGap = n >= 8 ? 2 : n >= 6 ? 3 : 4;
  // efsaneler (95+) daha sık gelir; 6 ve üstü kişide daha da sık
  const LEG = n >= 6 ? 2.5 : 1.6;
  const wOf = (c) => (FAVOR[D.PLAYERS[c.id] ? D.PLAYERS[c.id].name : ""] || 1) * (rd.kind !== "coach" && c.ovr >= 95 ? LEG : 1);
  const pickIn = (c) => {
    if (!c.length) return null;
    let tot = 0; c.forEach(x => { tot += wOf(x); });
    let r = rand() * tot;
    for (const x of c) { r -= wOf(x); if (r < 0) return x; }
    return c[c.length - 1];
  };
  // En güçlü oyuncu en üst dilimden tamamen rastgele gelir. İkinci oyuncu ondan en az topGap puan zayıf olmak zorunda
  // (99'un yanına 95 gelmez); diğer dilimlerden bağımsız ve eşit şansla birer oyuncu gelir.
  const size = len / n;
  const buckets = [];
  for (let k = 0; k < n; k++) buckets.push(pool.slice(Math.round(k * size), Math.round((k + 1) * size)));
  const out = [], used = new Set();
  const take = (c) => { out.push(c); used.add(c.id); return c; };
  const top = take(pickIn(buckets[n - 1]));
  for (let k = n - 2; k >= 0; k--) {
    let cand = buckets[k].filter(c => !used.has(c.id));
    if (k === n - 2) {   // en güçlü ikili arasında fark: 97-99'luk efsanenin yanına 94+ gelmez, diğerlerinde en az 2 puan
      const tg = top.ovr >= 97 ? topGap : n <= 5 ? 2 : 0;
      let lim = top.ovr - tg, ok = [];
      for (let g = tg; g >= 0 && !ok.length; g--) {
        lim = top.ovr - g;
        ok = cand.filter(c => c.ovr <= lim);
        // ikinci dilimde uygun yoksa bir alt dilimin en güçlüsü de aday olabilir
        if (!ok.length && k > 0) ok = buckets[k - 1].filter(c => !used.has(c.id) && c.ovr <= lim).slice(-Math.ceil(size / 2));
      }
      cand = ok.length ? ok : cand;
    }
    take(pickIn(cand.length ? cand : pool.filter(c => !used.has(c.id))));
  }
  out.sort((x, y) => x.ovr - y.ovr || x.id - y.id);
  return out;
}

// Açık artırmada daha sık gelmesi istenen oyuncular (ağırlık: 1 normal, 3 = üç kat)
const FAVOR = { "Alex de Souza": 3 };

/* Efsane sınırı (95+): bir açık artırma oyununda (devre arası hariç) çekilen efsaneler güç dengesini bozmasın diye
   en fazla LEG_CAP tane çıkar ve aynı mevkiden (LEG_GRP) en fazla 1 efsane çıkar. */
const LEG_CAP = 6;
const LEG_GRP = {
  "Lev Yashin": "GK", "Gianluigi Buffon": "GK", "Manuel Neuer": "GK",
  "Paolo Maldini": "CB", "Franz Beckenbauer": "CB",
  "Cafu": "RB", "Roberto Carlos": "LB", "Andrea Pirlo": "DM", "Andrés Iniesta": "CM",
  "Zinedine Zidane": "AM", "Gheorghe Hagi": "AM", "Alex de Souza": "AM", "Diego Maradona": "AM",
  "Lionel Messi": "RW", "Ricardo Quaresma": "RW",
  "Ronaldinho": "LW", "George Best": "LW", "Xavi": "CM",
  "Cristiano Ronaldo": "ST", "Ronaldo Nazário": "ST", "Gerd Müller": "ST", "Ibrahim Yattara": "ST", "Pelé": "ST"
};
const legGrp = p => LEG_GRP[p.name] || p.pos[0];
// havuzdaki efsaneleri süz: bu oyunda aynı mevkiden zaten çıkmış olanlar ve sınır dolduysa elenir
function capLegs(a, list, rand) {
  const taken = new Set(a.legGrp || []);
  let n = a.legN || 0;
  const keep = [];
  for (const p of shuffle(list.filter(p => p.ovr >= 95), rand)) {
    if (n + keep.length >= LEG_CAP) break;
    const g = legGrp(p);
    if (taken.has(g)) continue;
    taken.add(g); keep.push(p);
  }
  return list.filter(p => p.ovr < 95).concat(keep);
}

/* ---------- devre arası transfer penceresi ----------
   Ligin ilk yarısı bitince açık artırma odasında transfer penceresi açılır: KL, STP, DOS, MO, OOS, SF için birer
   standart (açık) artırma turu, her turda 1 oyuncu. Parası kalan herkes katılabilir; "Katılmıyorum" diyen o turdan
   çıkar, para ödemez. Sadece teklif veren oyuncu alabilir. Her menajer en fazla 1 transfer yapar; kazanan kimi
   çıkaracağını seçer. İade yok: en yüksek ve ikinci en yüksek teklifi veren oyuncuyu almak zorundadır. */
const TW_ROLES = ["GK", "CB", "LB", "RB", "LWB", "RWB", "DM", "CM", "AM", "LW", "RW", "ST"];   // dizilişteki her mevkiden 1 tur
function startTransfer(room, rand, now) {
  const old = room.auction, F = D.FORMATIONS[old.formation];
  const used = new Set();
  room.players.forEach(p => p.squad.slots.forEach(id => { if (id != null) used.add(id); }));
  const order = [];
  TW_ROLES.forEach(role => {
    const i = F.slots.findIndex(sl => sl.role === role);
    if (i < 0) return;
    order.push({ kind: "slot", idx: i, role, lab: F.slots[i].lab, type: "std" });
  });
  // satış teklifleri: oyun her oyuncuna bir fiyat önerir ; istersen birini satarsın
  const offers = {};
  room.players.forEach(p => {
    offers[p.id] = p.squad.slots.map((id, slot) => {
      const pl = id != null && D.PLAYERS[id];
      return pl ? { slot, id, price: Math.max(2, Math.round(pl.price * (0.7 + rand() * 0.2))) } : null;   // piyasa değerinin %70-90'ı
    }).filter(Boolean);
  });
  room.auction = {
    tw: true, formation: old.formation, order, rIdx: -1, phase: "draw", phaseEnds: now + T.intro,
    budget: old.budget, bstart: old.bstart, pers: old.pers, used, usedC: new Set(), round: null, last: null,
    done: new Set(), swaps: {}, offers, sold: {}, sellDone: new Set(),
    // çark: x1 %40 (1 transfer), x2 %40 (2 transfer, farklı turlarda), x3 %10 (3 transfer), Pas %10 (hiç teklif veremez); sonucu sunucu belirler
    spin: {}, spinBotAt: {}, quota: {}, bought: {}
  };
  room.phase = "auction";
}
// çark dilimleri: transfer hakkı (0 = pas, hiç transfer yok)
const SPIN = [[1, .4], [2, .4], [3, .1], [0, .1]];
function spinRoll(rand) {
  let r = rand();
  for (const [m, p] of SPIN) { r -= p; if (r < 0) return m; }
  return 0;
}
function spinOne(room, pid, rand) {
  const a = room.auction;
  if (a.spin[pid]) return false;
  const m = spinRoll(rand);
  a.spin[pid] = { m, at: Date.now() }; a.quota[pid] = m;
  if (m === 0) a.done.add(pid);   // pas: bu devre arasında kimseye teklif veremez
  return true;
}
function spinShown(a, pid) { const s = a.spin[pid]; return !!(s && Date.now() >= s.at + T.reveal); }
// açıklanma anı gelen sonuç varsa yayın gerekir
function spinReveal(a) {
  a.revealed = a.revealed || new Set();
  let ch = false;
  Object.keys(a.spin).forEach(pid => { if (!a.revealed.has(pid) && spinShown(a, pid)) { a.revealed.add(pid); ch = true; } });
  return ch;
}
function spinCmd(room, pid, rand) {
  const a = room.auction;
  if (!a || !a.tw || a.phase !== "spin") return "Çark zamanı değil";
  if (a.spin[pid]) return "Çarkını zaten çevirdin";
  spinOne(room, pid, rand);
  return null;
}
// devre arası 2. oyuncu: 1.'den 5-8 puan düşük (yoksa 5+ düşüklerin en iyisi, o da yoksa en yakın düşük)
function twSecond(a, rd, top, rand) {
  if (!top) return null;
  let pool = D.PLAYERS.filter(p => !p.noAuc && !a.used.has(p.id) && p.id !== top.id && B.strictOk(rd.role, p) && p.ovr < top.ovr);
  if (!pool.length) pool = D.PLAYERS.filter(p => !p.noAuc && !a.used.has(p.id) && p.id !== top.id && D.eligible(rd.role, p) && p.ovr < top.ovr);
  if (!pool.length) return null;
  const seg = pool.filter(p => p.ovr <= top.ovr - 5 && p.ovr >= top.ovr - 8);
  if (seg.length) return seg[Math.floor(rand() * seg.length)];
  const below = pool.filter(p => p.ovr <= top.ovr - 5).sort((x, y) => y.ovr - x.ovr);
  if (below.length) return below[0];
  return pool.sort((x, y) => x.ovr - y.ovr)[0];   // 5 puan aşağısında kimse yoksa: kalanların en zayıfı
}
function twParticipants(room) {
  const a = room.auction;
  return room.players.filter(p => !a.done.has(p.id) && a.budget[p.id] >= 1).map(p => p.id);
}
// transfer: o mevkideki slotlar (kazanan hangisini çıkaracağını seçer)
function sellCmd(room, pid, slot) {
  const a = room.auction;
  if (!a || !a.tw || a.phase !== "sell") return "Satış zamanı geçti";
  if (a.sold[pid]) return "Bu pencerede zaten bir oyuncu sattın";
  slot = Number(slot);
  if (slot === -1) a.sellDone.add(pid);
  else {
    const p = room.players.find(x => x.id === pid), o = (a.offers[pid] || []).find(x => x.slot === slot);
    if (!p || !o || p.squad.slots[slot] !== o.id) return "Bu oyuncu satılamaz";
    p.squad.slots[slot] = null; a.used.delete(o.id);
    a.budget[pid] += o.price; a.sold[pid] = o; a.sellDone.add(pid);
  }
  if (room.players.every(p => p.bot || a.sellDone.has(p.id))) a.phaseEnds = Date.now();
  return null;
}
// pencere bitince satılıp yerine alınmayan mevkiye havuzdan zayıf bir oyuncu girer
function twFill(room, rand) {
  const a = room.auction, F = D.FORMATIONS[a.formation], used = new Set();
  room.players.forEach(p => p.squad.slots.forEach(id => { if (id != null) used.add(id); }));
  room.players.forEach(p => p.squad.slots.forEach((id, i) => {
    if (id != null) return;
    const role = F.slots[i].role;
    const pool = D.PLAYERS.filter(x => !x.noAuc && !used.has(x.id) && D.eligible(role, x)).sort((x, y) => x.ovr - y.ovr).slice(0, 8);
    const pick = pool[Math.floor(rand() * pool.length)];
    if (pick) { p.squad.slots[i] = pick.id; used.add(pick.id); if (a.sold[p.id]) a.sold[p.id].fill = pick.id; }
  }));
}
function twSlots(room, pid, role) {
  const F = D.FORMATIONS[room.auction.formation];
  return F.slots.map((s, i) => i).filter(i => F.slots[i].role === role);
}
function twApply(room, pid, slot) {
  const a = room.auction, sw = a.swaps[pid], p = room.players.find(x => x.id === pid);
  if (!sw || !p) return;
  const old = p.squad.slots[slot];
  p.squad.slots[slot] = sw.id; a.used.add(sw.id);
  if (old != null) a.used.delete(old);   // çıkarılan oyuncu boşa düşer
  sw.out = old; sw.slot = slot; sw.applied = true;
}
function twGain(room, pid, role, ovr) {   // yeni oyuncu o mevkideki en zayıf oyuncudan kaç puan iyi
  const p = room.players.find(x => x.id === pid), w = twWeakest(room, pid, twSlots(room, pid, role)), cur = p && D.PLAYERS[p.squad.slots[w]];
  return cur ? ovr - cur.ovr : 99;
}
function twKeep(room, pid) {   // (kullanılmıyor: transfer iadesi kaldırıldı) vazgeçti: kendi oyuncusu kalır, parası iade
  const a = room.auction, sw = a.swaps[pid];
  a.budget[pid] += sw.paid || 0; sw.kept = true; sw.applied = true; a.done.delete(pid);
}
function twDefault(room, pid) {   // seçim yapılmadıysa: yeni oyuncu o mevkideki en zayıf oyuncunun yerine girer (iade yok)
  const sw = room.auction.swaps[pid];
  twApply(room, pid, twWeakest(room, pid, sw.slots));
}
function twPick(room, now, id) {   // en iyi oyuncu en yüksek teklifin, kalan ikinci en yüksek teklif verenin
  const a = room.auction, r = a.round, w = r.win, ru = r.ru;
  const o = r.offered.find(x => x.id === id && !x.by) || r.offered.filter(x => !x.by).slice(-1)[0];
  o.by = w; o.paid = r.bids[w]; a.budget[w] -= o.paid; assign(room, w, o.id);
  const o2 = r.offered.find(x => !x.by);
  if (o2 && ru !== null && r.bids[ru] <= a.budget[ru]) { o2.by = ru; o2.paid = r.bids[ru]; a.budget[ru] -= o2.paid; assign(room, ru, o2.id); }
  r.win = null;
  endRound(room, now);
}
function twWeakest(room, pid, slots) {
  const p = room.players.find(x => x.id === pid);
  return slots.slice().sort((x, y) => (D.PLAYERS[p.squad.slots[x]] ? D.PLAYERS[p.squad.slots[x]].ovr : 0) - (D.PLAYERS[p.squad.slots[y]] ? D.PLAYERS[p.squad.slots[y]].ovr : 0))[0];
}
function swapCmd(room, pid, slot) {
  const a = room.auction;
  if (!a || !a.tw || a.phase !== "swap") return "Şu an seçim yapılamaz";
  const sw = a.swaps[pid];
  if (!sw || sw.applied) return "Seçecek oyuncun yok";
  slot = Number(slot);
  // iade yok (kullanıcı kararı): teklifi kazanan oyuncuyu almak zorunda, sadece kimin yerine gireceğini seçer
  if (slot === -1) return "Vazgeçilemez, çıkaracağın oyuncuyu seç";
  if (!sw.slots.includes(slot)) return "Bu oyuncu çıkarılamaz";
  twApply(room, pid, slot);
  if (!Object.values(a.swaps).some(x => !x.applied)) a.phaseEnds = Date.now();
  return null;
}
function isBot(room, pid) { const p = room.players.find(x => x.id === pid); return !!(p && p.bot); }
function setBot(room, now, rand) {
  const r = room.auction.round;
  r.botAt = isBot(room, r.turn) ? now + (FAST ? 50 : 1300 + rand() * 1500) : 0;
}

/* ---------- tur akışı ---------- */
function startRound(room, now, rand) {
  const a = room.auction;
  a.rIdx++;
  const rd = a.order[a.rIdx];
  const ids = a.tw ? twParticipants(room) : room.players.map(p => p.id), n = a.tw ? Math.min(7, ids.length + 1) : ids.length;
  if (a.tw && !ids.length) {   // transfer: katılacak kimse kalmadı, tur atlanır
    a.round = { type: "std", offered: [], order: [], active: [], bids: {}, high: 0, highBy: null, turn: null, turnEnds: 0, botAt: 0, botMax: {}, sealed: {}, sealedAt: {}, endsAt: 0, seq: [], pos: 0 };
    a.last = { rIdx: a.rIdx, type: "std", order: [], items: [], bids: {}, skipped: true };
    a.phase = "result"; a.phaseEnds = now + (FAST ? 50 : 1500);
    return;
  }
  let offered = pickOffer(a, rd, a.tw ? Math.max(4, n) : n, rand).map(o => ({ id: o.id, ovr: o.ovr, by: null, paid: 0 }));
  if (!a.tw && rd.kind !== "coach") offered.forEach(o => {   // bu turda çıkan efsaneleri say (sınır ve mevki için)
    const p = D.PLAYERS[o.id];
    if (p && p.ovr >= 95) { a.legGrp = a.legGrp || new Set(); a.legGrp.add(legGrp(p)); a.legN = (a.legN || 0) + 1; }
  });
  if (a.tw) {   // transfer: her turda 2 oyuncu; en iyisi + bir segment aşağısı (5-8 puan düşük). Kazanan seçer, kalanı ikinci en yüksek teklif alır
    const top = offered[offered.length - 1], sec = twSecond(a, rd, top, rand);
    offered = sec ? [{ id: sec.id, ovr: sec.ovr, by: null, paid: 0 }, top] : offered.slice(-TW_OFFER);
  }
  const bids = {}; ids.forEach(id => { bids[id] = rd.type === "single" ? null : 0; });
  const order = shuffle(ids, rand);   // bu turun teklif sırası (ekranda soldan sağa)
  a.round = { type: rd.type, offered, order, active: order.slice(), bids, high: 0, highBy: null, turn: null, turnEnds: 0, botAt: 0, botMax: {},
    sealed: {}, sealedAt: {}, endsAt: 0, seq: order.slice(), pos: 0 };
  a.phase = "intro"; a.phaseEnds = now + T.intro;
}

function beginBid(room, now, rand) {
  const a = room.auction, r = a.round, ids = r.order.slice();
  a.phase = "bid";
  if (r.type === "std") {
    r.active = r.order.slice();
    r.turn = r.active[0]; r.turnEnds = now + T.turn;
    setBot(room, now, rand);
  } else if (r.type === "sealed") {
    r.endsAt = now + T.sealed;
    ids.forEach(id => { if (isBot(room, id)) r.sealedAt[id] = now + (FAST ? 80 + rand() * 600 : 3000 + rand() * (T.sealed - 8000)); });
  } else {
    r.seq = r.order.slice(); r.pos = 0;
    r.turn = r.seq[0]; r.turnEnds = now + T.turn;
    setBot(room, now, rand);
  }
}

function assign(room, pid, id) {
  const a = room.auction, rd = a.order[a.rIdx], p = room.players.find(x => x.id === pid);
  if (a.tw) {   // transfer: kazanan çıkaracağı oyuncuyu seçer (tek seçenek varsa hemen değişir)
    a.bought[pid] = (a.bought[pid] || 0) + 1;
    if (a.bought[pid] >= (a.quota[pid] || 1)) a.done.add(pid);   // çarktan gelen hak doldu (x1: 1, x2: 2, x3: 3 transfer)
    const o = a.round.offered.find(x => x.id === id);
    a.swaps[pid] = { id, slots: twSlots(room, pid, rd.role), rIdx: a.rIdx, paid: o ? o.paid : 0, applied: false };
    const pp = room.players.find(x => x.id === pid), empty = pp && a.swaps[pid].slots.find(i => pp.squad.slots[i] == null);
    if (empty !== undefined) { twApply(room, pid, empty); a.swaps[pid].filled = true; }
    return;
  }
  if (rd.kind === "coach") { p.squad.coach = id; a.usedC.add(id); }
  else { p.squad.slots[rd.idx] = id; a.used.add(id); }
}

function endRound(room, now) {
  const a = room.auction, r = a.round;
  a.last = { rIdx: a.rIdx, type: r.type, order: r.order.slice(), items: r.offered.map(o => Object.assign({}, o)), bids: Object.assign({}, r.bids) };
  a.phase = "result"; a.phaseEnds = now + T.result;
}

// kapalı / tek teklif: teklif sırasına göre oyuncu dağıtımı
function resolveRanked(room, now, bids, order) {
  const a = room.auction, r = a.round;
  r.bids = {};
  order.forEach(pid => { r.bids[pid] = bids[pid] || 0; });
  const ranked = order.slice().filter(pid => !a.tw || r.bids[pid] > 0).sort((x, y) => (r.bids[y] - r.bids[x]) || (order.indexOf(x) - order.indexOf(y)));
  const len = r.offered.length;
  ranked.forEach((pid, i) => {
    if (i >= len) return;
    const o = r.offered[len - 1 - i], b = r.bids[pid];
    const cost = i === 0 ? b : b - Math.floor(b / 2);
    o.by = pid; o.paid = cost; a.budget[pid] -= cost; assign(room, pid, o.id);
  });
  r.high = ranked.length ? r.bids[ranked[0]] : 0; r.highBy = ranked.length ? ranked[0] : null;
  endRound(room, now);
}

/* ---------- standart ---------- */
function settle(room, now) {
  const a = room.auction, r = a.round;
  const left = r.offered.filter(o => !o.by);
  if (a.tw) {   // transfer: sadece teklif veren alır; en yüksek teklif iyi oyuncuyu, ikinci en yüksek teklif diğerini alır
    const w = r.active[0];
    if (!(r.active.length === 1 && left.length && r.highBy === w && r.bids[w] > 0)) return endRound(room, now);
    let ru = null;   // ikinci en yüksek teklif (çekilmiş olsa da teklif vermiş olan)
    r.order.forEach(pid => { if (pid !== w && r.bids[pid] > 0 && (ru === null || r.bids[pid] > r.bids[ru])) ru = pid; });
    r.win = w; r.ru = ru; r.turn = null;
    return twPick(room, now, left[left.length - 1].id);
  }
  if (r.active.length === 1 && left.length) {
    const w = r.active[0], o = left[left.length - 1];   // en iyi kalan oyuncu
    o.by = w; o.paid = r.bids[w]; a.budget[w] -= o.paid; assign(room, w, o.id);
  }
  endRound(room, now);
}

function pass(room, pid, now, rand) {
  const a = room.auction, r = a.round;
  const i = r.active.indexOf(pid);
  if (i < 0) return;
  if (a.tw) {   // transfer: çekilir; hiç teklif vermediyse oyuncu almaz, verdiyse ikinci oyuncuya aday kalır
    r.active.splice(i, 1);
    if (!r.active.length) return endRound(room, now);
    if (r.active.length === 1 && r.highBy === r.active[0]) return settle(room, now);
    r.turn = r.active[i % r.active.length]; r.turnEnds = now + T.turn;
    return setBot(room, now, rand);
  }
  const b = r.bids[pid], cost = b - Math.floor(b / 2);
  const o = r.offered.find(x => !x.by);      // kalan en düşük oyuncu
  if (o) { o.by = pid; o.paid = cost; a.budget[pid] -= cost; assign(room, pid, o.id); }
  r.active.splice(i, 1);
  if (r.active.length <= 1 || !r.offered.some(x => !x.by)) return settle(room, now);
  r.turn = r.active[i % r.active.length]; r.turnEnds = now + T.turn;
  setBot(room, now, rand);
}

/* ---------- komutlar ---------- */
function bid(room, pid, amount, now, rand) {
  const a = room.auction, r = a.round;
  if (a.phase !== "bid") return "Şu an teklif verilemez";
  amount = Math.floor(Number(amount));
  if (!(amount >= 0)) return "Geçersiz teklif";
  if (amount > a.budget[pid]) return "Bütçen yetmiyor";
  if (r.order.indexOf(pid) < 0) return "Bu turda yoksun";
  if (r.type === "sealed") {
    if (pid in r.sealed) return "Teklifin zaten gönderildi";   // gönderilen kapalı teklif değiştirilemez
    r.sealed[pid] = amount;
    return null;
  }
  if (r.turn !== pid) return "Sıra sende değil";
  if (r.type === "single") {
    r.bids[pid] = amount;
    if (r.highBy === null || amount > r.high) { r.high = amount; r.highBy = pid; }   // eşitlikte önce teklif veren önde kalır
    return nextSingle(room, now, rand);
  }
  if (!(amount > r.high)) return "Teklif en az " + (r.high + 1) + " coin olmalı";
  r.bids[pid] = amount; r.high = amount; r.highBy = pid;
  if (a.tw && r.active.length === 1) { settle(room, now); return null; }   // tek kalan teklif verdi: alır
  const i = r.active.indexOf(pid);
  r.turn = r.active[(i + 1) % r.active.length]; r.turnEnds = now + T.turn;
  setBot(room, now, rand);
  return null;
}

function nextSingle(room, now, rand) {
  const a = room.auction, r = a.round;
  r.pos++;
  if (r.pos >= r.seq.length) { r.turn = null; resolveRanked(room, now, r.bids, r.seq); return null; }
  r.turn = r.seq[r.pos]; r.turnEnds = now + T.turn;
  setBot(room, now, rand);
  return null;
}

function passCmd(room, pid, now, rand) {
  const a = room.auction;
  if (a.phase !== "bid") return "Şu an pas geçilemez";
  if (a.round.type !== "std") return "Bu ihalede pas yok";
  if (a.round.turn !== pid) return "Sıra sende değil";
  pass(room, pid, now, rand);
  return null;
}

/* ---------- botlar ---------- */
function botMaxFor(room, pid, rand) {
  const a = room.auction, r = a.round;
  if (!(pid in r.botMax)) {
    const left = r.offered.filter(o => !o.by);
    const top = left.length ? left[left.length - 1].ovr : 70, bud = a.budget[pid];
    const rounds = a.order.length - a.rIdx;
    const q = Math.max(0, Math.min(1.3, (top - 62) / 32));
    r.botMax[pid] = Math.min(bud, Math.round((bud / rounds) * (0.45 + q * 1.5) * a.pers[pid] * (0.85 + rand() * 0.3)));
  }
  return r.botMax[pid];
}

function botAct(room, now, rand) {
  const a = room.auction, r = a.round, pid = r.turn, bud = a.budget[pid];
  const max = botMaxFor(room, pid, rand);
  if (r.type === "single") {
    let amt;
    const last = r.pos === r.seq.length - 1;
    if (last && r.high + 1 <= max) amt = r.high + 1;              // son sıradaki bot, yetiyorsa en yükseğin bir üstünü verir
    else amt = Math.round(max * (0.35 + rand() * 0.45));
    return bid(room, pid, Math.max(0, Math.min(amt, bud)), now, rand);
  }
  if (!r.offered.some(o => !o.by)) return pass(room, pid, now, rand);
  if (a.tw) {
    const o = r.offered[r.offered.length - 1], gain = twGain(room, pid, a.order[a.rIdx].role, o.ovr);
    if (!(pid in r.botMax)) r.botMax[pid] = gain <= 1 ? 0 : Math.max(1, Math.min(bud, Math.round(bud * (0.35 + rand() * 0.5) * Math.min(1, gain / 6) * a.pers[pid])));
    const m = r.botMax[pid];
    if (r.highBy === pid && r.active.length > 1) return pass(room, pid, now, rand);   // olmaz ama güvenlik
    if (r.high + 1 <= m) return bid(room, pid, Math.min(m, r.high + (rand() < 0.7 ? 1 : 2)), now, rand);
    return pass(room, pid, now, rand);
  }
  if (r.high + 1 <= max && r.high + 1 <= bud) {
    const step = rand() < 0.7 ? 1 : (rand() < 0.6 ? 2 : 3);
    bid(room, pid, Math.min(max, r.high + step), now, rand);
  } else pass(room, pid, now, rand);
}

/* ---------- zamanlayıcı ---------- */
// true dönerse durum değişti, yayın gerekir
function tick(room, now, rand, onDone) {
  const a = room.auction;
  if (!a) return false;
  if (a.phase === "draw" && now >= a.phaseEnds) {
    if (a.tw && room.players.some(p => !p.bot)) {
      a.phase = "spin"; a.phaseEnds = now + T.spin;
      room.players.forEach(p => { if (p.bot) a.spinBotAt[p.id] = now + (FAST ? 100 + rand() * 600 : 1500 + rand() * 3500); });
      return true;
    }
    if (a.tw) room.players.forEach(p => spinOne(room, p.id, rand));
    startRound(room, now, rand); return true;
  }
  if (a.phase === "spin") {
    let ch = false;
    room.players.forEach(p => { if (p.bot && !a.spin[p.id] && now >= (a.spinBotAt[p.id] || 0)) { spinOne(room, p.id, rand); ch = true; } });
    if (now >= a.phaseEnds) { room.players.forEach(p => spinOne(room, p.id, rand)); ch = true; }   // çevirmeyenin yerine sunucu çevirir
    if (spinReveal(a)) ch = true;
    if (room.players.every(p => a.spin[p.id])) { a.phase = "spinres"; a.phaseEnds = now + T.spinRes; return true; }
    return ch;
  }
  if (a.phase === "spinres") {
    if (now >= a.phaseEnds) { a.phase = "sell"; a.phaseEnds = now + T.sell; return true; }
    return spinReveal(a);
  }
  if (a.phase === "sell" && now >= a.phaseEnds) { startRound(room, now, rand); return true; }
  if (a.phase === "intro" && now >= a.phaseEnds) { beginBid(room, now, rand); return true; }
  if (a.phase === "bid") {
    const r = a.round;
    if (r.type === "sealed") {
      let changed = false;
      room.players.forEach(p => {
        if (r.order.indexOf(p.id) >= 0 && p.bot && r.sealedAt[p.id] && now >= r.sealedAt[p.id] && !(p.id in r.sealed)) {
          const max = botMaxFor(room, p.id, rand);
          let amt = Math.min(a.budget[p.id], Math.round(max * (0.45 + rand() * 0.6)));
          if (a.tw) {
            const rd = a.order[a.rIdx], weak = twWeakest(room, p.id, twSlots(room, p.id, rd.role));
            const cur = D.PLAYERS[p.squad.slots[weak]], best = r.offered.length ? r.offered[r.offered.length - 1].ovr : 0;
            if (!cur || best <= cur.ovr + 1) amt = 0; else amt = Math.max(1, amt);
          }
          r.sealed[p.id] = amt;
          changed = true;
        }
      });
      const all = r.order.every(pid => pid in r.sealed);
      if (all || now >= r.endsAt) { resolveRanked(room, now, r.sealed, r.order); return true; }
      return changed;
    }
    if (now >= r.turnEnds) {
      if (r.type === "single") { r.bids[r.turn] = 0; nextSingle(room, now, rand); } else pass(room, r.turn, now, rand);
      return true;
    }
    if (isBot(room, r.turn) && !r.botAt) { setBot(room, now, rand); return false; }
    if (r.botAt && now >= r.botAt) { r.botAt = 0; botAct(room, now, rand); return true; }
  }
  if (a.phase === "result" && now >= a.phaseEnds) {
    // transfer: çıkarılacak oyuncuyu seçecek kazanan varsa seçim aşaması
    if (a.tw && Object.values(a.swaps).some(x => !x.applied)) {
      Object.keys(a.swaps).forEach(pid => { const sw = a.swaps[pid]; if (!sw.applied && isBot(room, pid)) twDefault(room, pid); });
      if (Object.values(a.swaps).some(x => !x.applied)) { a.phase = "swap"; a.phaseEnds = now + T.swap; return true; }
    }
    if (a.rIdx + 1 >= a.order.length) { a.phase = "done"; onDone(); }
    else startRound(room, now, rand);
    return true;
  }
  if (a.phase === "swap" && now >= a.phaseEnds) {
    Object.keys(a.swaps).forEach(pid => { const sw = a.swaps[pid]; if (!sw.applied) twDefault(room, pid); });
    if (a.rIdx + 1 >= a.order.length) { a.phase = "done"; onDone(); }
    else startRound(room, now, rand);
    return true;
  }
  return false;
}

function view(room, meId) {
  const a = room.auction;
  if (!a) return null;
  const r = a.round;
  let round = null;
  if (r) {
    round = { type: r.type, offered: a.phase === "intro" ? [] : r.offered, order: r.order, active: r.active, bids: r.bids, high: r.high, highBy: r.highBy, turn: r.turn, turnEnds: r.turnEnds, seq: r.seq, pos: r.pos, endsAt: r.endsAt };
    if (r.type === "sealed" && a.phase === "bid") {
      // kapalı teklif: başkalarının teklifleri gizli, sadece kimin verdiği görünür
      const sub = {}; room.players.forEach(p => { sub[p.id] = p.id in r.sealed; });
      round.submitted = sub; round.mine = meId in r.sealed ? r.sealed[meId] : null;
    }
  }
  return {
    budgetStart: a.bstart, allSealed: ALL_SEALED || room.bidMode === "sealed", allSingle: room.bidMode === "single", formation: a.formation,
    tw: !!a.tw, inTw: a.tw ? !a.done.has(meId) && a.budget[meId] >= 1 : false,
    sell: a.tw ? { offers: a.phase === "sell" ? (a.offers[meId] || []) : [], sold: a.sold[meId] || null, done: a.sellDone.has(meId), wait: room.players.filter(p => !p.bot && !a.sellDone.has(p.id)).length } : null,
    swap: a.tw && a.swaps[meId] ? { id: a.swaps[meId].id, slots: a.swaps[meId].slots, applied: a.swaps[meId].applied, out: a.swaps[meId].out, kept: !!a.swaps[meId].kept, paid: a.swaps[meId].paid } : null,
    // çark sonucu, o kişinin çarkı durana kadar kimseye gösterilmez (listede "çeviriyor"); kendi çarkı için "mine" hemen gelir
    spin: a.tw ? { mine: a.spin[meId] ? a.spin[meId].m : null, list: room.players.map(p => [p.id, spinShown(a, p.id) ? a.spin[p.id].m : null]), quota: a.quota[meId] || 0, bought: a.bought[meId] || 0 } : null,
    swapWait: a.tw ? Object.keys(a.swaps).filter(k => !a.swaps[k].applied).length : 0,
    // ihale türü yalnızca sırası gelen turda (giriş ekranıyla birlikte) açıklanır
    order: a.order.map((o, i) => ({ kind: o.kind, role: o.role, lab: o.lab, idx: o.idx, type: i <= a.rIdx ? o.type : null })),
    rIdx: a.rIdx, phase: a.phase, phaseEnds: a.phaseEnds, budget: { [meId]: a.budget[meId] },   // herkes yalnızca kendi bütçesini görür turnMs: T.turn, drawMs: T.draw,
    round, last: a.last
  };
}

module.exports = { spinCmd, _pickOffer: (a, rd, n, r) => pickOffer(a, rd, n, r), _legGrp: legGrp, BUDGET, start, tick, bid, passCmd, view, startTransfer, swapCmd, sellCmd, twFill };
