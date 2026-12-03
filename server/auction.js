"use strict";
/* Açık artırma ile kadro kurma.
   Her tur oyuncu sayısı kadar oyuncu (ya da T.D) ihaleye çıkar. Sırayla teklif verilir ya da pas geçilir.
   Pas geçen, kalan en düşük oyuncuyu alır ve teklifinin yarısını (aşağı yuvarlanır) geri alır.
   Son kalan, en iyi oyuncuyu teklifinin tamamını ödeyerek alır. */
const D = require("../public/data.js");
const B = require("./bots.js");

const FAST = process.env.CL_FAST === "1";
const BUDGET = 100;
const T = { turn: FAST ? 1500 : 20000, draw: FAST ? 300 : 6000, result: FAST ? 300 : 5000 };

const GROUP = { GK: 0, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, DM: 2, CM: 2, AM: 2, LW: 3, RW: 3, ST: 4 };

function coachOvr(c) { return Math.round((c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7); }

function buildOrder(F) {
  const o = [{ kind: "coach", role: "COACH", lab: "T.D" }];
  for (let r = F.rows.length - 1; r >= 0; r--) {
    F.slots.forEach((s, i) => { if (s.row === r) o.push({ kind: "slot", idx: i, role: s.role, lab: s.lab }); });
  }
  return o;
}

function start(room, rand, now) {
  const formation = D.FORM_NAMES[Math.floor(rand() * D.FORM_NAMES.length)];
  const F = D.FORMATIONS[formation];
  const budget = {}, pers = {};
  room.players.forEach(p => {
    p.squad = B.emptySquad(formation); p.ready = true;
    budget[p.id] = BUDGET; pers[p.id] = 0.8 + rand() * 0.45;
  });
  room.auction = {
    formation, order: buildOrder(F), rIdx: -1, phase: "draw", phaseEnds: now + T.draw,
    budget, pers, used: new Set(), usedC: new Set(), round: null, last: null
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
      const shuf = arr => arr.map(x => [rand(), x]).sort((u, v) => u[0] - v[0]).map(u => u[1]);
      list = list.concat(shuf(same).concat(shuf(rest.filter(p => !same.includes(p)))).slice(0, n - list.length));
    }
    pool = list.map(p => ({ id: p.id, ovr: p.ovr }));
  }
  pool.sort((x, y) => x.ovr - y.ovr || x.id - y.id);
  if (pool.length <= n) return pool;
  // güç seviyelerine göre dilimle: her dilimden bir oyuncu, böylece aralarında belirgin fark olur
  const out = [];
  for (let k = 0; k < n; k++) {
    const lo = Math.floor(k * pool.length / n), hi = Math.max(lo, Math.floor((k + 1) * pool.length / n) - 1);
    out.push(pool[lo + Math.floor(rand() * (hi - lo + 1))]);
  }
  return out;
}

function setBot(room, now, rand) {
  const r = room.auction.round;
  const tp = room.players.find(p => p.id === r.turn);
  r.botAt = tp && tp.bot ? now + (FAST ? 50 : 1300 + rand() * 1500) : 0;
}

function startRound(room, now, rand) {
  const a = room.auction;
  a.rIdx++;
  const rd = a.order[a.rIdx];
  const ids = room.players.map(p => p.id), n = ids.length;
  const offered = pickOffer(a, rd, n, rand).map(o => ({ id: o.id, ovr: o.ovr, by: null, paid: 0 }));
  const s = a.rIdx % n;
  const active = ids.slice(s).concat(ids.slice(0, s));
  const bids = {}; ids.forEach(id => { bids[id] = 0; });
  a.round = { offered, active, bids, high: 0, highBy: null, turn: active[0], turnEnds: now + T.turn, botAt: 0, botMax: {} };
  a.phase = "bid";
  setBot(room, now, rand);
}

function assign(room, pid, id) {
  const a = room.auction, rd = a.order[a.rIdx], p = room.players.find(x => x.id === pid);
  if (rd.kind === "coach") { p.squad.coach = id; a.usedC.add(id); }
  else { p.squad.slots[rd.idx] = id; a.used.add(id); }
}

function endRound(room, now) {
  const a = room.auction;
  a.last = { rIdx: a.rIdx, items: a.round.offered.map(o => Object.assign({}, o)) };
  a.phase = "result"; a.phaseEnds = now + T.result;
}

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

function bid(room, pid, amount, now, rand) {
  const a = room.auction, r = a.round;
  if (a.phase !== "bid") return "Şu an teklif verilemez";
  if (r.turn !== pid) return "Sıra sende değil";
  amount = Math.floor(Number(amount));
  if (!(amount > r.high)) return "Teklif en az " + (r.high + 1) + "$ olmalı";
  if (amount > a.budget[pid]) return "Bütçen yetmiyor";
  r.bids[pid] = amount; r.high = amount; r.highBy = pid;
  const i = r.active.indexOf(pid);
  r.turn = r.active[(i + 1) % r.active.length]; r.turnEnds = now + T.turn;
  setBot(room, now, rand);
  return null;
}

function passCmd(room, pid, now, rand) {
  const a = room.auction;
  if (a.phase !== "bid") return "Şu an pas geçilemez";
  if (a.round.turn !== pid) return "Sıra sende değil";
  pass(room, pid, now, rand);
  return null;
}

function botAct(room, now, rand) {
  const a = room.auction, r = a.round, pid = r.turn, bud = a.budget[pid];
  const left = r.offered.filter(o => !o.by);
  if (!left.length) return pass(room, pid, now, rand);
  const top = left[left.length - 1].ovr;
  if (!(pid in r.botMax)) {
    const rounds = a.order.length - a.rIdx;
    const q = Math.max(0, Math.min(1.3, (top - 62) / 32));
    r.botMax[pid] = Math.min(bud, Math.round((bud / rounds) * (0.45 + q * 1.5) * a.pers[pid] * (0.85 + rand() * 0.3)));
  }
  const max = r.botMax[pid];
  if (r.high + 1 <= max && r.high + 1 <= bud) {
    const step = rand() < 0.7 ? 1 : (rand() < 0.6 ? 2 : 3);
    bid(room, pid, Math.min(max, r.high + step), now, rand);
  } else pass(room, pid, now, rand);
}

// true dönerse durum değişti, yayın gerekir
function tick(room, now, rand, onDone) {
  const a = room.auction;
  if (!a) return false;
  if (a.phase === "draw" && now >= a.phaseEnds) { startRound(room, now, rand); return true; }
  if (a.phase === "bid") {
    const r = a.round;
    if (now >= r.turnEnds) { pass(room, r.turn, now, rand); return true; }
    const tp = room.players.find(p => p.id === r.turn);
    if (tp && tp.bot && !r.botAt) { setBot(room, now, rand); return false; }
    if (r.botAt && now >= r.botAt) { r.botAt = 0; botAct(room, now, rand); return true; }
  }
  if (a.phase === "result" && now >= a.phaseEnds) {
    if (a.rIdx + 1 >= a.order.length) { a.phase = "done"; onDone(); }
    else startRound(room, now, rand);
    return true;
  }
  return false;
}

function view(room) {
  const a = room.auction;
  if (!a) return null;
  const r = a.round;
  return {
    budgetStart: BUDGET, formation: a.formation, order: a.order.map(o => ({ kind: o.kind, role: o.role, lab: o.lab, idx: o.idx })),
    rIdx: a.rIdx, phase: a.phase, phaseEnds: a.phaseEnds, budget: a.budget, turnMs: T.turn, drawMs: T.draw,
    round: r ? { offered: r.offered, active: r.active, bids: r.bids, high: r.high, highBy: r.highBy, turn: r.turn, turnEnds: r.turnEnds } : null,
    last: a.last
  };
}

module.exports = { BUDGET, start, tick, bid, passCmd, view };
