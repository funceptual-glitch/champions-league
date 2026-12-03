"use strict";
/* Bot kadro kurucu ve otomatik tamamlama. Hepsi aynı bütçe kurallarına uyar. */
const D = require("../public/data.js");

const ROLES = Object.keys(D.ACCEPT);
const roleMin = {};
ROLES.forEach(r => { roleMin[r] = Math.min.apply(null, D.PLAYERS.filter(p => D.eligible(r, p)).map(p => p.price)); });
const COACH_MIN = Math.min.apply(null, D.COACHES.map(c => c.price));

function emptySquad(formation) {
  return { formation: formation || "4-3-3", slots: new Array(11).fill(null), coach: null };
}
function cost(sq) {
  let c = sq.coach == null ? 0 : D.COACHES[sq.coach].price;
  sq.slots.forEach(id => { if (id != null) c += D.PLAYERS[id].price; });
  return c;
}
// kalan boş slotlar ve hoca için ayrılması gereken en düşük tutar
function reserve(sq, skipIdx) {
  const F = D.FORMATIONS[sq.formation];
  let rsv = sq.coach == null ? COACH_MIN : 0;
  F.slots.forEach((s, i) => { if (sq.slots[i] == null && i !== skipIdx) rsv += roleMin[s.role]; });
  return rsv;
}
// bir oyuncuyu slota koymak geçerli mi? Hata metni ya da null
function checkPick(sq, idx, pid) {
  const F = D.FORMATIONS[sq.formation];
  const p = D.PLAYERS[pid];
  if (!F.slots[idx] || !p) return "Geçersiz seçim";
  if (!D.eligible(F.slots[idx].role, p)) return "Bu oyuncu bu mevkide oynayamaz";
  const cur = sq.slots[idx];
  const used = sq.slots.some((x, i) => x === pid && i !== idx);
  if (used) return "Bu oyuncu zaten kadronda";
  const base = cost(sq) - (cur != null ? D.PLAYERS[cur].price : 0);
  if (base + p.price + reserve(sq, idx) > D.BUDGET) return "Bütçe kalan slotlara yetmez";
  return null;
}
function checkCoach(sq, cid) {
  const c = D.COACHES[cid];
  if (!c) return "Geçersiz T.D";
  const base = cost(sq) - (sq.coach != null ? D.COACHES[sq.coach].price : 0);
  let rsv = 0;
  D.FORMATIONS[sq.formation].slots.forEach((s, i) => { if (sq.slots[i] == null) rsv += roleMin[s.role]; });
  if (base + c.price + rsv > D.BUDGET) return "Bütçe kalan slotlara yetmez";
  return null;
}
function changeFormation(sq, name) {
  if (!D.FORMATIONS[name]) return;
  const old = D.FORMATIONS[sq.formation];
  const placed = [];
  sq.slots.forEach((id, i) => { if (id != null) placed.push({ id: id, role: old.slots[i].role }); });
  const F = D.FORMATIONS[name];
  const slots = new Array(11).fill(null);
  // önce aynı rolü koru, sonra uygun olan ilk boş slota yerleştir
  placed.forEach(pl => {
    const idx = F.slots.findIndex((s, i) => slots[i] == null && s.role === pl.role);
    if (idx >= 0) { slots[idx] = pl.id; pl.done = true; }
  });
  placed.forEach(pl => {
    if (pl.done) return;
    const idx = F.slots.findIndex((s, i) => slots[i] == null && D.eligible(s.role, D.PLAYERS[pl.id]));
    if (idx >= 0) slots[idx] = pl.id;
  });
  sq.formation = name; sq.slots = slots;
}

// Rastgele kadro için sıkı mevki kuralı: oyuncu yalnızca kendi mevki etiketlerindeki slotta oynar.
// Tek istisna kanat bek slotları: gerçek bek ya da kanat oyuncusu oynayabilir.
function strictOk(role, p) {
  if (p.pos.indexOf(role) >= 0) return true;
  if (role === "RWB") return p.pos.indexOf("RB") >= 0 || p.pos.indexOf("RW") >= 0;
  if (role === "LWB") return p.pos.indexOf("LB") >= 0 || p.pos.indexOf("LW") >= 0;
  return false;
}
const strictMin = {};
ROLES.forEach(r => { strictMin[r] = Math.min.apply(null, D.PLAYERS.filter(p => strictOk(r, p)).map(p => p.price)); });

// Tamamen rastgele kadro: rastgele diziliş, rastgele T.D, her slota yalnızca o mevkide oynayabilen rastgele oyuncu, bütçe 250$ içinde
function randomSquad(r) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const sq = emptySquad(D.FORM_NAMES[Math.floor(r() * D.FORM_NAMES.length)]);
    const F = D.FORMATIONS[sq.formation];
    const order = F.slots.map((s, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
    const used = new Set();
    let spent = 0, ok = true;
    for (const idx of order) {
      let rsv = COACH_MIN;
      F.slots.forEach((sl, i) => { if (i !== idx && sq.slots[i] == null) rsv += strictMin[sl.role]; });
      const left = D.BUDGET - spent - rsv;
      const c = D.PLAYERS.filter(p => !p.low && !used.has(p.id) && strictOk(F.slots[idx].role, p) && p.price <= left);
      if (!c.length) { ok = false; break; }
      const p = c[Math.floor(r() * c.length)];
      sq.slots[idx] = p.id; used.add(p.id); spent += p.price;
    }
    if (!ok) continue;
    const cs = D.COACHES.filter(c => c.price <= D.BUDGET - spent);
    if (!cs.length) continue;
    sq.coach = cs[Math.floor(r() * cs.length)].id;
    return sq;
  }
  // çok nadir: bulunamazsa normal bot kadrosu
  return botSquad(r, 3.5);
}

function gauss(r) { return (r() + r() + r() - 1.5) * 2; }

// Eksik slotları ve hocayı doldurur. noise: botun hata payı (0 = en iyi, 4 = orta seviye)
function fillSquad(sq, r, noise, spendVar) {
  const F = D.FORMATIONS[sq.formation];
  const used = new Set(sq.slots.filter(x => x != null));
  if (sq.coach == null) {
    const empties = F.slots.reduce((s, sl, i) => s + (sq.slots[i] == null ? roleMin[sl.role] : 0), 0);
    const room = D.BUDGET - cost(sq) - empties;
    const q = c => (c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7;
    const cs = D.COACHES.filter(c => c.price <= room).sort((a, b) => (q(b) + gauss(r) * noise * 2) - (q(a) + gauss(r) * noise * 2));
    sq.coach = (cs.length ? cs[0] : D.COACHES.slice().sort((a, b) => a.price - b.price)[0]).id;
  }
  const prio = { ST: 5, AM: 4, RW: 4, LW: 4, CB: 3, CM: 3, DM: 2, RB: 2, LB: 2, RWB: 2, LWB: 2, GK: 3 };
  const order = F.slots.map((s, i) => i).filter(i => sq.slots[i] == null)
    .sort((a, b) => (prio[F.slots[b].role] + r() * 3) - (prio[F.slots[a].role] + r() * 3));
  order.forEach((idx, k) => {
    const role = F.slots[idx].role;
    const remaining = order.slice(k + 1);
    let rsv = 0; remaining.forEach(j => { rsv += roleMin[F.slots[j].role]; });
    const left = D.BUDGET - cost(sq);
    const maxPrice = left - rsv;
    const share = (left / (remaining.length + 1)) * (1 - spendVar / 2 + r() * spendVar);
    let cands = D.PLAYERS.filter(p => !p.low && !used.has(p.id) && D.eligible(role, p) && p.price <= maxPrice);
    let pool = cands.filter(p => p.price <= Math.max(share, roleMin[role]));
    if (!pool.length) pool = cands;
    pool.sort((a, b) => (b.ovr + gauss(r) * noise) - (a.ovr + gauss(r) * noise));
    const pick = pool[0] || D.PLAYERS.filter(p => !used.has(p.id) && D.eligible(role, p)).sort((a, b) => a.price - b.price)[0];
    sq.slots[idx] = pick.id; used.add(pick.id);
  });
  return sq;
}

function botSquad(r, noise) {
  const names = D.FORM_NAMES;
  const sq = emptySquad(names[Math.floor(r() * names.length)]);
  return fillSquad(sq, r, noise == null ? 3.5 : noise, .9);
}

module.exports = { emptySquad, cost, reserve, checkPick, checkCoach, changeFormation, fillSquad, botSquad, randomSquad, roleMin, strictOk };
