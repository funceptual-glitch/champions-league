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
const T = { turn: FAST ? 1500 : 20000, draw: FAST ? 300 : 6000, intro: FAST ? 200 : 5000, sealed: FAST ? 1500 : 25000, result: FAST ? 300 : 5000, swap: FAST ? 600 : 15000 };
const GROUP = { GK: 0, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, DM: 2, CM: 2, AM: 2, LW: 3, RW: 3, ST: 4 };

function coachOvr(c) { return Math.round((c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7); }
function shuffle(arr, rand) { return arr.map(x => [rand(), x]).sort((u, v) => u[0] - v[0]).map(u => u[1]); }

// true: açık artırmadaki her tur kapalı teklif. false: 7 standart + 2 kapalı (biri kaleci) + 2 tek teklif
const ALL_SEALED = false;

function buildOrder(F, rand) {
  const o = [];
  for (let r = F.rows.length - 1; r >= 0; r--) {
    F.slots.forEach((s, i) => { if (s.row === r) o.push({ kind: "slot", idx: i, role: s.role, lab: s.lab, type: "std" }); });
  }
  // TÜM TURLAR KAPALI TEKLİF: eski karışık sisteme dönmek için ALL_SEALED = false yapılır.
  if (ALL_SEALED) { o.forEach(x => { x.type = "sealed"; }); return o; }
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
  // Dengeli basamaklı seçim: mevki havuzu güce göre oyuncu sayısı kadar EŞİT SAYIDA oyuncudan oluşan dilime bölünür,
  // her dilimden rastgele bir oyuncu gelir. Böylece havuzdaki her oyuncunun bir turda gelme ihtimali eşittir.
  // Yan yana gelenler arasında en az minGap güç farkı korunur (99'un yanına 95 gelmez).
  const len = pool.length, hi = pool[len - 1].ovr, lo = pool[0].ovr;
  const topGap = n >= 8 ? 2 : n >= 6 ? 3 : 4;
  const wOf = (c) => FAVOR[D.PLAYERS[c.id] ? D.PLAYERS[c.id].name : ""] || 1;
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

/* ---------- devre arası transfer penceresi ----------
   Ligin ilk yarısı bitince açık artırma kadrosu olan oda burada kısa bir ara verir. Kaleci, defans, orta saha ve hücumdan
   birer mevki için kapalı teklif turu yapılır. Parası kalan herkes katılabilir, her menajer en fazla 1 transfer yapar.
   Teklif 0 = o oyuncuları istemiyorum. Kazanan, kadrosunda o mevkideki hangi oyuncuyu çıkaracağını seçer. */
const LINES = [["GK"], ["CB", "LB", "RB", "LWB", "RWB"], ["DM", "CM", "AM"], ["LW", "RW", "ST"]];
function startTransfer(room, rand, now) {
  const old = room.auction, F = D.FORMATIONS[old.formation];
  const used = new Set();
  room.players.forEach(p => p.squad.slots.forEach(id => { if (id != null) used.add(id); }));
  const order = [];
  LINES.forEach(line => {
    const idxs = F.slots.map((s, i) => i).filter(i => line.includes(F.slots[i].role));
    if (!idxs.length) return;
    const i = idxs[Math.floor(rand() * idxs.length)], sl = F.slots[i];
    order.push({ kind: "slot", idx: i, role: sl.role, lab: sl.lab, type: "sealed" });
  });
  room.auction = {
    tw: true, formation: old.formation, order, rIdx: -1, phase: "draw", phaseEnds: now + T.intro,
    budget: old.budget, bstart: old.bstart, pers: old.pers, used, usedC: new Set(), round: null, last: null,
    done: new Set(), swaps: {}
  };
  room.phase = "auction";
}
function twParticipants(room) {
  const a = room.auction;
  return room.players.filter(p => !a.done.has(p.id) && a.budget[p.id] >= 1).map(p => p.id);
}
// transfer: o mevkideki slotlar (kazanan hangisini çıkaracağını seçer)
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
    a.round = { type: "sealed", offered: [], order: [], active: [], bids: {}, high: 0, highBy: null, turn: null, turnEnds: 0, botAt: 0, botMax: {}, sealed: {}, sealedAt: {}, endsAt: 0, seq: [], pos: 0 };
    a.last = { rIdx: a.rIdx, type: "sealed", order: [], items: [], bids: {}, skipped: true };
    a.phase = "result"; a.phaseEnds = now + (FAST ? 50 : 1500);
    return;
  }
  const offered = pickOffer(a, rd, n, rand).map(o => ({ id: o.id, ovr: o.ovr, by: null, paid: 0 }));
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
    a.done.add(pid);
    const slots = twSlots(room, pid, rd.role);
    a.swaps[pid] = { id, slots, rIdx: a.rIdx, applied: false };
    if (slots.length === 1) twApply(room, pid, slots[0]);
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
      Object.keys(a.swaps).forEach(pid => { const sw = a.swaps[pid]; if (!sw.applied && isBot(room, pid)) twApply(room, pid, twWeakest(room, pid, sw.slots)); });
      if (Object.values(a.swaps).some(x => !x.applied)) { a.phase = "swap"; a.phaseEnds = now + T.swap; return true; }
    }
    if (a.rIdx + 1 >= a.order.length) { a.phase = "done"; onDone(); }
    else startRound(room, now, rand);
    return true;
  }
  if (a.phase === "swap" && now >= a.phaseEnds) {
    Object.keys(a.swaps).forEach(pid => { const sw = a.swaps[pid]; if (!sw.applied) twApply(room, pid, twWeakest(room, pid, sw.slots)); });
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
    budgetStart: a.bstart, allSealed: ALL_SEALED, formation: a.formation,
    tw: !!a.tw, inTw: a.tw ? !a.done.has(meId) && a.budget[meId] >= 1 : false,
    swap: a.tw && a.swaps[meId] ? { id: a.swaps[meId].id, slots: a.swaps[meId].slots, applied: a.swaps[meId].applied, out: a.swaps[meId].out } : null,
    swapWait: a.tw ? Object.keys(a.swaps).filter(k => !a.swaps[k].applied).length : 0,
    // ihale türü yalnızca sırası gelen turda (giriş ekranıyla birlikte) açıklanır
    order: a.order.map((o, i) => ({ kind: o.kind, role: o.role, lab: o.lab, idx: o.idx, type: i <= a.rIdx ? o.type : null })),
    rIdx: a.rIdx, phase: a.phase, phaseEnds: a.phaseEnds, budget: { [meId]: a.budget[meId] },   // herkes yalnızca kendi bütçesini görür turnMs: T.turn, drawMs: T.draw,
    round, last: a.last
  };
}

module.exports = { BUDGET, start, tick, bid, passCmd, view, startTransfer, swapCmd };
