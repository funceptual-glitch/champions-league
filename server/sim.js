"use strict";
/* Maç simülasyonu. Sunucuda, tohumlu (seed) çalışır; herkes aynı maçı izler.
   Olaylar: [dakika, tür, taraf, oyuncu1, oyuncu2, koridor]
   Türler: G gol, S kurtarış, O auta, P direk, B bloke, C korner, F faul, Y sarı, R kırmızı, X ofsayt, N penaltı */
const D = require("../public/data.js");

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// güç farkının sonuca etkisi (1 = eski hâl, büyüdükçe güçlü takım daha sık kazanır)
const AMP = 1;
// takımın ortalama genel gücünün hafif etkisi
const OVR_E = 2;
const HOME_ADV = 1.03;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// rol: [hücum, orta saha, savunma] ağırlığı
const ROLE_W = {
  GK: [0, 0, 0], CB: [.05, .15, 1], RB: [.25, .3, .7], LB: [.25, .3, .7], RWB: [.4, .35, .5], LWB: [.4, .35, .5],
  DM: [.1, .8, .6], CM: [.3, 1, .35], AM: [.8, .6, .1], RW: [1, .3, .1], LW: [1, .3, .1], ST: [1.1, .15, .05]
};
const SHOOT_W = { ST: 5, AM: 3, RW: 3, LW: 3, CM: 1.6, DM: .5, RWB: .8, LWB: .8, RB: .3, LB: .3, CB: .35, GK: 0 };
const FOUL_W = { CB: 1.2, DM: 1.6, CM: 1.2, RB: 1, LB: 1, RWB: 1, LWB: 1, AM: .5, RW: .5, LW: .5, ST: .4, GK: .05 };
const ASSIST_W = { AM: 3, CM: 2.2, RW: 2.4, LW: 2.4, ST: 1.2, DM: 1, RWB: 1.6, LWB: 1.6, RB: 1.2, LB: 1.2, CB: .3, GK: 0 };

const attOf = p => .35 * p.sho + .25 * p.dri + .2 * p.pac + .2 * p.pas;
const midOf = p => .4 * p.pas + .25 * p.dri + .15 * p.def + .1 * p.phy + .1 * p.pac;
const dfnOf = p => .55 * p.def + .25 * p.phy + .1 * p.pac + .1 * clamp((p.h - 160) * 2.2, 0, 100);
const aerOf = p => (p.h - 165) + .5 * p.phy;

function rawTeam(lu) {
  const aR = [0, 0, 0], dR = [0, 0, 0]; let M = 0;
  for (const x of lu) {
    if (x.role === "GK") continue;
    const w = ROLE_W[x.role];
    aR[x.lane] += w[0] * x.att; dR[x.lane] += w[2] * x.dfn; M += w[1] * x.mid;
  }
  return {
    A: [aR[0] + .3 * aR[1], aR[1] + .2 * (aR[0] + aR[2]), aR[2] + .3 * aR[1]],
    D: [dR[0] + .5 * dR[1], dR[1] + .25 * (dR[0] + dR[2]), dR[2] + .5 * dR[1]],
    M
  };
}
// Referans: 4-3-3, herkes 85
const REF = (() => {
  const F = D.FORMATIONS["4-3-3"];
  const lu = F.slots.map(s => ({ role: s.role, lane: s.lane, att: 85, mid: 85, dfn: 85 }));
  return rawTeam(lu);
})();

function prepTeam(sq) {
  const F = D.FORMATIONS[sq.formation];
  const lu = F.slots.map((s, i) => {
    const p = D.PLAYERS[sq.slots[i]];
    return { i, role: s.role, lane: s.lane, p, att: attOf(p), mid: midOf(p), dfn: dfnOf(p), alive: true, yc: 0 };
  });
  const raw = rawTeam(lu);
  const gk = lu.find(x => x.role === "GK");
  const out = lu.filter(x => x.role !== "GK");
  const aer = out.map(x => aerOf(x.p)).sort((a, b) => b - a);
  const defAer = lu.filter(x => ["CB", "DM", "RB", "LB"].includes(x.role)).map(x => aerOf(x.p)).sort((a, b) => b - a);
  const avgPhy = out.reduce((s, x) => s + x.p.phy, 0) / out.length;
  const ovrQ = Math.pow(lu.reduce((s, x) => s + x.p.ovr, 0) / lu.length / 85, OVR_E);
  return {
    lu, gkIdx: gk.i, gkRating: gk.p.gk,
    nA: raw.A.map((v, l) => Math.pow(v / REF.A[l], AMP)), nD: raw.D.map((v, l) => Math.pow(v / REF.D[l], AMP)), nM: Math.pow(raw.M / REF.M, AMP),
    aerO: (aer[0] + aer[1] + aer[2] + aer[3]) / 4, aerD: (defAer[0] + defAer[1] + defAer[2] + defAer[3]) / 4,
    avgPhy,
    cA: ovrQ, cD: ovrQ, cM: ovrQ,   // TD yok: takımın gücünü sadece ilk 11 belirler
    discF: 0.65
  };
}

function pickW(items, wf, r) {
  let s = 0; const w = items.map(x => { const v = Math.max(0, wf(x)); s += v; return v; });
  if (s <= 0) return items[0];
  let t = r() * s;
  for (let i = 0; i < items.length; i++) { t -= w[i]; if (t <= 0) return items[i]; }
  return items[items.length - 1];
}

const ATT_RATE = 0.405;
const VAR_P = 0.08, VAR_CANCEL = 0.3, VAR_MIN = 3;   // VAR: gollerin ~%8'i incelenir, %30'u iptal; karar 3 dk (oyun dakikası) sonra

function simulate(sqA, sqB, seed, opt) {
  opt = opt || {};
  const r = rng(seed);
  const T = [prepTeam(sqA), prepTeam(sqB)];
  // ev sahibi avantajı: fikstürde ilk yazılan takım (sqA) biraz daha güçlü oynar; lig çift devreli olduğu için herkese eşit düşer
  T[0].cA *= HOME_ADV; T[0].cD *= HOME_ADV; T[0].cM *= HOME_ADV;
  const ev = [];
  const sc = [0, 0], reds = [0, 0];
  // Şampiyonlar Ligi: kırmızı kart yarı oranda çıkar ama cezası atılan oyuncunun gücüne göre ve daha ağırdır
  const PLM = opt.fair === "pl", rmul = [1, 1];
  const blocks = [];
  let bPoss = 0, bPass = [0, 0], bMin = 0;

  const add = (t, type, side, a, b, lane) => ev.push([Math.round(Math.min(t, END - .01) * 100) / 100, type, side, a == null ? -1 : a, b == null ? -1 : b, lane == null ? -1 : lane]);

  function alive(i) { return T[i].lu.filter(x => x.alive); }
  // ligde atılan oyuncunun gücü takımdan düşer: takımın ortalamasından ne kadar iyiyse ceza o kadar büyük
  // (diğer modlarda her kırmızı %35; ligde %28-%55 arası, ortalama oyuncu için %40)
  function sentOff(fi, fp) {
    if (!PLM) return;
    const avg = T[fi].lu.reduce((s, x) => s + x.p.ovr, 0) / T[fi].lu.length;
    rmul[fi] *= Math.max(.45, Math.min(.72, .60 - .02 * (fp.p.ovr - avg)));
  }

  function shootChain(t, att, lane, kind) {
    // kind: 'open' | 'pen'
    const def = 1 - att, TA = T[att], TD = T[def];
    const cand = alive(att).filter(x => x.role !== "GK");
    const sh = kind === "pen"
      ? cand.slice().sort((a, b) => b.p.sho - a.p.sho)[0]
      : pickW(cand, x => SHOOT_W[x.role] * Math.pow(x.p.sho / 80, 2) * (x.lane === lane ? 1.5 : 1), r);
    const fin = .75 * sh.p.sho + .25 * sh.p.dri;
    const gk = TD.gkRating;
    if (kind === "pen") {
      if (r() < .78 * clamp(fin / gk, .8, 1.1)) { score(t + .05, att, sh, null, -1); return; }
      add(t + .05, r() < .7 ? "S" : "O", att, sh.i, TD.gkIdx, -1);
      return;
    }
    const ratio = TA.nA[lane] / TD.nD[2 - lane];
    const pBlock = clamp(.2 / ratio, .08, .35);
    if (r() < pBlock) {
      const blocker = pickW(alive(def).filter(x => x.role !== "GK"), x => ROLE_W[x.role][2] + .05, r);
      add(t, "B", att, sh.i, blocker.i, lane);
      if (r() < .4) add(t + .08, "C", att, -1, -1, lane);
      return;
    }
    const pOn = clamp(.44 + (fin - 80) / 250, .28, .62);
    if (r() < pOn) {
      const pGoal = clamp(.255 * Math.pow(fin / gk, 2.4), .06, .65);
      if (r() < pGoal) {
        const ass = r() < .7 ? pickW(cand.filter(x => x !== sh), x => ASSIST_W[x.role] * Math.pow(x.p.pas / 80, 2), r) : null;
        score(t, att, sh, ass, lane);
      } else {
        add(t, "S", att, sh.i, TD.gkIdx, lane);
        if (r() < .3) add(t + .08, "C", att, -1, -1, lane);
      }
    } else {
      add(t, r() < .08 ? "P" : "O", att, sh.i, -1, lane);
    }
  }
  function score(t, att, sh, ass, lane) {
    // VAR: nadiren (yaklaşık 12 golde bir) gol incelemeye gider; çoğu geçerli, bazıları iptal
    if (t + VAR_MIN < END - .2 && r() < VAR_P) {
      add(t, "V", att, sh.i, -1, lane);
      if (r() < VAR_CANCEL) { add(t + VAR_MIN, "W", att, sh.i, -1, lane); return; }
      t += VAR_MIN;
    }
    sc[att]++;
    add(t, "G", att, sh.i, ass ? ass.i : -1, lane);
  }
  function corner(t, att) {
    const def = 1 - att, TA = T[att], TD = T[def];
    if (r() > .6) return;
    const cand = alive(att).filter(x => x.role !== "GK");
    const sh = pickW(cand, x => Math.pow(Math.max(5, aerOf(x.p)), 2) * (x.role === "CB" || x.role === "ST" ? 1.5 : 1), r);
    const pG = clamp(.06 * Math.pow(TA.aerO / TD.aerD, 2), .02, .2);
    const x = r();
    if (x < pG) score(t + .1, att, sh, null, -1);
    else if (x < pG + .3) add(t + .1, "S", att, sh.i, TD.gkIdx, -1);
    else add(t + .1, "O", att, sh.i, -1, -1);
  }

  // uzatma dakikaları (90+): maçın olaylarına göre 1-5 dk; finalde berabere biterse 2x15 uzatma
  let st = 0, et = false, END = 90;
  for (let m = 1; m <= END; m++) {
    if (m === 90 && !st) { st = 1 + Math.min(4, Math.floor(ev.filter(e => e[1] === "F" || e[1] === "G" || e[1] === "Y").length / 13 + r() * 2.2)); END = 90 + st; }
    // çarpanlar
    const mult = [0, 1].map(i => {
      const t = T[i];
      let a = t.cA, d = t.cD, mm = t.cM;
      const diff = sc[i] - sc[1 - i];
      if (m >= 75 && diff > 0) { a *= .95; d *= 1.04; }
      const fat = 1 - .1 * Math.max(0, 1.15 - t.avgPhy / 100) * Math.min(1.6, Math.max(0, (m - 55) / 35));
      const rr = PLM ? rmul[i] : Math.pow(.65, reds[i]);   // kırmızı kart: eksik kalan takım belirgin şekilde zayıflar
      return { a: a * fat * rr, d: d * fat * rr, m: mm * fat * rr };
    });
    const mm0 = Math.pow(T[0].nM * mult[0].m, 2.2), mm1 = Math.pow(T[1].nM * mult[1].m, 2.2);
    const pA = mm0 / (mm0 + mm1);
    bPoss += pA; bMin++;
    bPass[0] += Math.round(pA * 15 * (.8 + r() * .4));
    bPass[1] += Math.round((1 - pA) * 15 * (.8 + r() * .4));

    // faul
    if (r() < .24) {
      const fi = pickW([0, 1], i => (1 - (i === 0 ? pA : 1 - pA)) * 1 + .1, r);
      const fp = pickW(alive(fi), x => FOUL_W[x.role] * (x.p.def + 20) / 80, r);
      const tf = m - 1 + r();
      add(tf, "F", fi, fp.i, -1, -1);
      const yc = .17 * T[fi].discF;
      if (r() < (PLM ? .001 : .002)) { fp.alive = false; reds[fi]++; sentOff(fi, fp); add(tf + .02, "R", fi, fp.i, -1, -1); }
      else if (r() < yc * (PLM && fp.yc >= 1 ? .5 : 1)) {   // ligde sarı görmüş oyuncu daha dikkatli: ikinci sarı yarı oranda
        fp.yc++;
        if (fp.yc >= 2) { fp.alive = false; reds[fi]++; sentOff(fi, fp); add(tf + .02, "Y", fi, fp.i, -1, -1); add(tf + .03, "R", fi, fp.i, -1, -1); }
        else add(tf + .02, "Y", fi, fp.i, -1, -1);
      }
      if (r() < .016) { // kendi ceza sahasında faul
        add(tf + .05, "N", 1 - fi, -1, -1, 1);
        shootChain(tf + .1, 1 - fi, 1, "pen");
      }
    }

    // atak
    if (r() < ATT_RATE) {
      const pa0 = (T[0].nA[0] + T[0].nA[1] + T[0].nA[2]) * mult[0].a, pa1 = (T[1].nA[0] + T[1].nA[1] + T[1].nA[2]) * mult[1].a;
      const pAtk = .65 * pA + .35 * (pa0 / (pa0 + pa1));
      const att = r() < pAtk ? 0 : 1, def = 1 - att;
      const TA = T[att], TD = T[def];
      // koridor seçimi: taktik zekâ, rakibin zayıf koridorunu bulur
      const lane = pickW([0, 1, 2], l => {
        const q = (TA.nA[l] * mult[att].a) / (TD.nD[2 - l] * mult[def].d);
        return TA.nA[l] * Math.pow(q, 1.9);
      }, r);
      const ratio = (TA.nA[lane] * mult[att].a) / (TD.nD[2 - lane] * mult[def].d);
      const s = clamp(.56 + (ratio - 1) * 1.8, .22, .88);
      const t = m - 1 + r();
      if (r() < s) shootChain(t, att, lane, "open");
      else {
        const q = r();
        if (q < .07) add(t, "X", att, pickW(alive(att).filter(x => x.role !== "GK"), x => SHOOT_W[x.role], r).i, -1, lane);
        else if (q < .30) { add(t, "C", att, -1, -1, lane); }
      }
    }
    // korner sonrası kafa vuruşu: korner olaylarına bağla
    const nev = ev.length;
    for (let k = nev - 1; k >= 0 && ev[k][0] >= m - 1; k--) {
      if (ev[k][1] === "C" && !ev[k].done) { ev[k].done = true; corner(ev[k][0], ev[k][2]); }
    }

    if (m === END && opt.et && !et && sc[0] === sc[1]) { et = true; END += 30; }
    if (m % 5 === 0 || m === END) {
      blocks.push([Math.round(bPoss / bMin * 100) / 100, bPass[0], bPass[1]]);
      bPoss = 0; bMin = 0; bPass = [0, 0];
    }
  }
  ev.sort((a, b) => a[0] - b[0]);
  ev.forEach(e => { delete e.done; });
  return { ev, blocks, score: [sc[0], sc[1]], st, et, d: END };
}

/* ---------- güç dengesi ----------
   Takım gücü = ilk 11'in ortalama gücü (ekranda yazan değer). Güç farkına göre güçlü takımın sonucu:
     2-4 fark: %50 galibiyet   4-6: %68   6-8: %75   8 ve üzeri: her zaman galibiyet
   2'den az farkta maç tamamen doğal oynanır. Önce sonuç türü (galibiyet/beraberlik/mağlubiyet) bu oranlarla seçilir,
   sonra maç doğal motorla oynatılıp bu sonucu veren bir maç bulunur: goller, kartlar, olaylar her zaman gerçek
   bir maçtan gelir, skorlar doğal dağılır; fark büyüdükçe daha farklı skorlar çıkabilir (en fazla 5/6/7 gol fark). */
const FAIR = [   // [alt sınır, galibiyet, beraberlik, mağlubiyet] (güçlü takım için)
  [8, 1, 0, 0],
  [6, .75, .15, .10],
  [4, .68, .18, .14],
  [2, .50, .25, .25]
];
// kalıcı lig: takımlar 100 M€ ile birbirine yakın kurulduğu için her puan farkı daha çok önemli
const FAIR_PL = [
  [8, 1, 0, 0],
  [5, .90, .06, .04],
  [4, .80, .12, .08],
  [3, .70, .17, .13],
  [2, .60, .22, .18],
  [1, .50, .27, .23]
];
function teamPower(sq) {
  let t = 0, n = 0;
  sq.slots.forEach(id => { const p = id != null && D.PLAYERS[id]; if (p) { t += p.ovr; n++; } });
  return n ? t / n : 0;
}
// hücum hattı (forvet, kanat, 10 numara) ve savunma (kaleci, defans, ön libero) ortalamaları
const ATT_R = ["ST", "LW", "RW", "AM"], DEF_R = ["GK", "CB", "LB", "RB", "LWB", "RWB", "DM"];
function linePower(sq, roles) {
  const F = D.FORMATIONS[sq.formation]; let t = 0, n = 0;
  sq.slots.forEach((id, i) => { const p = id != null && D.PLAYERS[id]; if (p && F && roles.includes(F.slots[i].role)) { t += p.ovr; n++; } });
  return n ? t / n : 0;
}
// gol patlaması: hücumu çok güçlü takım bazı maçlarda 3+ gol atar (rakibin savunması zayıfsa daha sık)
function burstChance(att, oppDef) {
  if (att < 86) return 0;
  return Math.min(.16, (att - 85) * .022) * Math.max(.4, Math.min(1.3, .7 + (att - oppDef) / 15));
}
function play(sqA, sqB, seed, opt) {
  const gap = teamPower(sqA) - teamPower(sqB), g = Math.abs(gap), strong = gap >= 0 ? 0 : 1;
  const row = (opt && opt.fair === "pl" ? FAIR_PL : FAIR).find(x => g >= x[0]);
  const r0 = rng((seed ^ 0x2c1b3c6d) >>> 0), sqs = [sqA, sqB];
  const burst = [0, 1].map(i => r0() < burstChance(linePower(sqs[i], ATT_R), linePower(sqs[1 - i], DEF_R)));
  if (!row) {   // yakın güç: sonuç doğal; sadece gol patlaması varsa o takımın 3+ attığı bir maç seçilir
    if (!burst[0] && !burst[1]) return simulate(sqA, sqB, seed, opt);
    for (let k = 0; k < 300; k++) {
      const res = simulate(sqA, sqB, (seed + k * 7919) >>> 0, opt);
      if ((!burst[0] || res.score[0] >= 3) && (!burst[1] || res.score[1] >= 3) && res.score[0] + res.score[1] <= 9) return res;
    }
    return simulate(sqA, sqB, seed, opt);
  }
  const u = rng((seed ^ 0x5bd1e995) >>> 0)();
  const want = u < row[1] ? 1 : u < row[1] + row[2] ? 0 : -1;   // güçlü için: 1 kazanır, 0 berabere, -1 kaybeder
  // güç farkı büyüdükçe daha farklı ve daha gollü skorlar serbest: 10'dan az fark en fazla 5 gol fark, 10-14 fark 6, 14+ fark 7
  const maxD = g < 10 ? 5 : g < 14 ? 6 : 7, maxT = g < 10 ? 8 : g < 14 ? 9 : 10;
  let win = null;
  for (let k = 0; k < 600; k++) {
    const res = simulate(sqA, sqB, (seed + k * 7919) >>> 0, opt);
    const d = res.score[strong] - res.score[1 - strong], o = d > 0 ? 1 : d < 0 ? -1 : 0;
    const sane = Math.abs(d) <= maxD && res.score[0] + res.score[1] <= maxT + (burst[0] || burst[1] ? 1 : 0);   // skor sınırı güç farkına göre
    const boom = k < 400 ? (!burst[0] || res.score[0] >= 3) && (!burst[1] || res.score[1] >= 3) : true;   // gol patlaması (bulunamazsa vazgeçilir)
    if (o === want && sane && boom) return res;
    if (o === 1 && sane && !win) win = res;
  }
  return win || simulate(sqA, sqB, seed, opt);   // istenen sonuç bulunamazsa (çok nadir) güçlünün kazandığı maç
}

module.exports = { simulate, play, teamPower, linePower, prepTeam, rng };
