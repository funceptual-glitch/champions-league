"use strict";
/* Açık artırma ile kadro kurma.
   Her tur oyuncu sayısı kadar oyuncu (ya da T.D) ihaleye çıkar. Üç ihale türü var:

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
const T = { turn: FAST ? 1500 : 20000, draw: FAST ? 300 : 6000, intro: FAST ? 200 : 5000, sealed: FAST ? 1500 : 25000, result: FAST ? 300 : 5000 };
const GROUP = { GK: 0, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, DM: 2, CM: 2, AM: 2, LW: 3, RW: 3, ST: 4 };

function coachOvr(c) { return Math.round((c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7); }
function shuffle(arr, rand) { return arr.map(x => [rand(), x]).sort((u, v) => u[0] - v[0]).map(u => u[1]); }

function buildOrder(F, rand) {
  const o = [{ kind: "coach", role: "COACH", lab: "T.D", type: "std" }];
  for (let r = F.rows.length - 1; r >= 0; r--) {
    F.slots.forEach((s, i) => { if (s.row === r) o.push({ kind: "slot", idx: i, role: s.role, lab: s.lab, type: "std" }); });
  }
  // 12 turun 8'i standart, 2'si kapalı teklif, 2'si tek teklif: yerleri tamamen rastgele (T.D turu da olabilir)
  const idx = shuffle(o.map((_, i) => i), rand);
  idx.slice(0, 2).forEach(i => { o[i].type = "sealed"; });
  idx.slice(2, 4).forEach(i => { o[i].type = "single"; });
  return o;
}

// Diziliş torbası: 10 diziliş karıştırılır, her açık artırma sıradakini alır; torba bitince yeniden karıştırılır.
// Böylece her diziliş eşit sıklıkta gelir, aynı birkaç diziliş sürekli tekrar etmez (son gelen hemen tekrar gelmez).
let formBag = [], lastForm = null;
function nextFormation(rand) {
  if (!formBag.length) {
    formBag = shuffle(D.FORM_NAMES.slice(), rand);
    if (formBag.length > 1 && formBag[formBag.length - 1] === lastForm) { const t = formBag[0]; formBag[0] = formBag[formBag.length - 1]; formBag[formBag.length - 1] = t; }
  }
  lastForm = formBag.pop();
  return lastForm;
}
function start(room, rand, now) {
  const formation = nextFormation(rand);
  const F = D.FORMATIONS[formation];
  const budget = {}, pers = {}, bstart = room.players.length >= 8 ? BUDGET_BIG : BUDGET;
  room.players.forEach(p => {
    p.squad = B.emptySquad(formation); p.ready = true;
    budget[p.id] = bstart; pers[p.id] = 0.8 + rand() * 0.45;
  });
  room.auction = {
    formation, order: buildOrder(F, rand), rIdx: -1, phase: "draw", phaseEnds: now + T.draw,
    budget, bstart, pers, used: new Set(), usedC: new Set(), round: null, last: null
  };
  room.phase = "auction";
}

function pickOffer(a, rd, n, rand) {
  let pool;
  if (rd.kind === "coach") {
    pool = D.COACHES.filter(c => !a.usedC.has(c.id)).map(c => ({ id: c.id, ovr: coachOvr(c) }));
  } else {
    let list = D.PLAYERS.filter(p => !a.used.has(p.id) && B.strictOk(rd.role, p));
    if (list.length < n) list = list.concat(D.PLAYERS.filter(p => !a.used.has(p.id) && !list.includes(p) && D.eligible(rd.role, p)));
    if (list.length < n) {
      // mevkide yeterli oyuncu kalmadıysa (kalabalık odalarda): aynı hattan, sonra kalan herkesten tamamla
      const grp = GROUP[rd.role];
      const rest = D.PLAYERS.filter(p => !a.used.has(p.id) && !list.includes(p));
      const same = rest.filter(p => p.pos.some(x => GROUP[x] === grp));
      list = list.concat(shuffle(same, rand).concat(shuffle(rest.filter(p => !same.includes(p)), rand)).slice(0, n - list.length));
    }
    pool = list.map(p => ({ id: p.id, ovr: p.ovr }));
  }
  pool.sort((x, y) => x.ovr - y.ovr || x.id - y.id);
  if (pool.length <= n) return pool;
  // Basamaklı rastgele seçim: oyuncular arasında belirgin güç farkı (en az minGap) olur,
  // ama her basamaktaki oyuncu o güç aralığından rastgele seçilir; böylece hep aynı isimler gelmez.
  const len = pool.length, hi = pool[len - 1].ovr, lo = pool[0].ovr;
  const step = Math.max(3, Math.min(9, (hi - lo) / (n - 1)));
  const minGap = n >= 8 ? 2 : Math.max(3, Math.round(step * 0.6));
  const pickIn = (c) => c.length ? c[Math.floor(rand() * c.length)] : null;
  const used = new Set(), out = [];
  // c seçilirse altına kalan oyuncular minGap farkla dizilebilir mi?
  const fits = (c, left) => {
    let need = left, lim = c.ovr - minGap;
    for (let i = len - 1; i >= 0 && need > 0; i--) { const x = pool[i]; if (used.has(x.id) || x.id === c.id || x.ovr > lim) continue; need--; lim = x.ovr - minGap; }
    return need === 0;
  };
  let prev = Infinity;
  for (let k = 0; k < n; k++) {
    const left = n - 1 - k;
    const free = pool.filter(c => !used.has(c.id) && c.ovr <= prev - minGap);
    const okF = free.filter(c => fits(c, left));
    const base = okF.length ? okF : free.length ? free : pool.filter(c => !used.has(c.id));
    const mx = base.reduce((m, c) => Math.max(m, c.ovr), -1);
    // en güçlü basamak: tepeden bir basamak genişliği; sonrakiler bir önceki oyuncunun bir basamak altı
    const band = base.filter(c => c.ovr >= (k === 0 ? mx - step : Math.min(mx, prev - minGap) - step));
    const c = pickIn(band.length ? band : base);
    out.push(c); used.add(c.id); prev = c.ovr;
  }
  out.sort((x, y) => x.ovr - y.ovr || x.id - y.id);
  return out;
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
  const ids = room.players.map(p => p.id), n = ids.length;
  const offered = pickOffer(a, rd, n, rand).map(o => ({ id: o.id, ovr: o.ovr, by: null, paid: 0 }));
  const bids = {}; ids.forEach(id => { bids[id] = rd.type === "single" ? null : 0; });
  const order = shuffle(ids, rand);   // bu turun teklif sırası (ekranda soldan sağa)
  a.round = { type: rd.type, offered, order, active: order.slice(), bids, high: 0, highBy: null, turn: null, turnEnds: 0, botAt: 0, botMax: {},
    sealed: {}, sealedAt: {}, endsAt: 0, seq: order.slice(), pos: 0 };
  a.phase = "intro"; a.phaseEnds = now + T.intro;
}

function beginBid(room, now, rand) {
  const a = room.auction, r = a.round, ids = room.players.map(p => p.id), n = ids.length;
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
  const ranked = order.slice().sort((x, y) => (r.bids[y] - r.bids[x]) || (order.indexOf(x) - order.indexOf(y)));
  const len = r.offered.length;
  ranked.forEach((pid, i) => {
    if (i >= len) return;
    const o = r.offered[len - 1 - i], b = r.bids[pid];
    const cost = i === 0 ? b : b - Math.floor(b / 2);
    o.by = pid; o.paid = cost; a.budget[pid] -= cost; assign(room, pid, o.id);
  });
  r.high = r.bids[ranked[0]]; r.highBy = ranked[0];
  endRound(room, now);
}

/* ---------- standart ---------- */
function settle(room, now) {
  const a = room.auction, r = a.round;
  const left = r.offered.filter(o => !o.by);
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
  if (a.phase === "draw" && now >= a.phaseEnds) { startRound(room, now, rand); return true; }
  if (a.phase === "intro" && now >= a.phaseEnds) { beginBid(room, now, rand); return true; }
  if (a.phase === "bid") {
    const r = a.round;
    if (r.type === "sealed") {
      let changed = false;
      room.players.forEach(p => {
        if (p.bot && r.sealedAt[p.id] && now >= r.sealedAt[p.id] && !(p.id in r.sealed)) {
          const max = botMaxFor(room, p.id, rand);
          r.sealed[p.id] = Math.min(a.budget[p.id], Math.round(max * (0.45 + rand() * 0.6)));
          changed = true;
        }
      });
      const all = room.players.every(p => p.id in r.sealed);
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
    budgetStart: a.bstart, formation: a.formation,
    // ihale türü yalnızca sırası gelen turda (giriş ekranıyla birlikte) açıklanır
    order: a.order.map((o, i) => ({ kind: o.kind, role: o.role, lab: o.lab, idx: o.idx, type: i <= a.rIdx ? o.type : null })),
    rIdx: a.rIdx, phase: a.phase, phaseEnds: a.phaseEnds, budget: { [meId]: a.budget[meId] },   // herkes yalnızca kendi bütçesini görür turnMs: T.turn, drawMs: T.draw,
    round, last: a.last
  };
}

module.exports = { BUDGET, start, tick, bid, passCmd, view };
