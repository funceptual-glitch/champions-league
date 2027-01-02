"use strict";
/* Champions League oda sunucusu. Bağımlılık yok: sadece Node.
   Oda durumu bellekte tutulur. İstemciler SSE ile dinler, POST ile komut yollar. */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const D = require("../public/data.js");
const B = require("./bots.js");
const { play: simulate, rng } = require("./sim.js");   // play: güç dengeli maç (bkz. sim.js)
const A = require("./auction.js");
const R = require("./records.js");
const PL = require("./pl.js");
R.load();

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "..", "public");
const TEST_FAST = process.env.CL_FAST === "1";
const MATCH_MS = (TEST_FAST ? 6 : D.MATCH_SEC) * 1000;
const GAP_MS = (TEST_FAST ? 1 : D.GAP_SEC) * 1000;
const DRAW_MS = TEST_FAST ? 2000 : 7000;   // fikstür çekilişi (kadro açılışından sonra)
const CHAMP_DELAY_MS = 3000;
const TW_ON = true;                          // açık artırma odalarında devre arası transfer penceresi
const TW_EST_MS = TEST_FAST ? 8000 : 150000;  // pencere için tahmini süre (sonra kesinleşir)
const PEN_LEAD = TEST_FAST ? 400 : 2500;    // maç bitişinden ilk penaltıya
const PEN_STEP = TEST_FAST ? 300 : 1800;    // iki penaltı arası
const CHAMP_MS = 10000;
const MAX_PLAYERS = 10;
const MAX_AUCTION = 12;   // açık artırma odalarında 12 kişi
const capOf = room => room.mode === "auction" ? MAX_AUCTION : MAX_PLAYERS;
// açık artırma: kendi güç dengesi (yeni tablo, kırmızı kart, ev sahibi, patlamalar, efsane bonusu)
const simOpt = (room, o) => Object.assign(room.mode === "auction" ? { fair: "auc" } : {}, o || {});   // açık artırma: güç dengesi 2.0 (sim.js)
const BOT_NAMES = ["Kaan", "Mert", "Ece", "Selin", "Baran", "Deniz", "Ozan", "Zeynep", "Can", "Burak", "Aylin", "Emre"];

const rooms = new Map();
const rand = () => Math.random();
const hex = n => crypto.randomBytes(n).toString("hex");

function cleanName(s) {
  s = String(s || "").replace(/[<>&"'`]/g, "").replace(/\s+/g, " ").trim().slice(0, 14);
  return s || "Menajer";
}
function newCode() {
  for (let i = 0; i < 200; i++) {
    const c = String(1000 + Math.floor(rand() * 9000));
    if (!rooms.has(c)) return c;
  }
  return null;
}
function uniqueName(room, name) {
  let n = name, k = 2;
  while (room.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 11) + " " + (k++);
  return n;
}
function addPlayer(room, name, bot) {
  const id = hex(4);
  const p = {
    id, token: bot ? null : hex(12), name: uniqueName(room, name), bot: !!bot, conn: 0, offAt: Date.now(), ready: !!bot,
    squad: B.emptySquad("4-3-3"), res: new Set()
  };
  room.players.push(p);
  return p;
}
function createRoom(hostName, draftSec) {
  const code = newCode();
  if (!code) return null;
  const room = {
    code, players: [], hostId: null, phase: "lobby", draftSec: draftSec || 600,
    draftEndsAt: 0, mode: "normal", league: null, doneAt: 0, touched: Date.now(), created: Date.now()
  };
  const host = addPlayer(room, hostName, false);
  room.hostId = host.id;
  rooms.set(code, room);
  return { room, host };
}

/* ---------- görünüm ---------- */
function view(room, me) {
  const reveal = room.phase !== "lobby" && room.phase !== "draft";
  const o = {
    now: Date.now(), code: room.code, phase: room.phase, you: me.id, host: room.hostId,
    draftSec: room.draftSec, mode: room.mode, bidMode: room.bidMode || "mix", draftEndsAt: room.draftEndsAt, budget: D.BUDGET,
    players: room.players.map(p => {
      const filled = p.squad.slots.filter(x => x != null).length;
      const info = { id: p.id, name: p.name, bot: p.bot, on: p.bot || p.conn > 0, ready: p.ready, filled, coach: p.squad.coach != null };
      if (p.id === me.id || reveal) info.squad = p.squad;
      return info;
    })
  };
  if (room.league) o.league = leagueView(room.league, o.now);
  if (room.champRec) o.champRec = room.champRec;   // telefonlar yedek olarak saklar
  if (room.pl) { o.pl = PL.viewExtra(me); o.budget = o.pl.budget; }
  if (me.spec) o.spec = true;
  else if (room.auction && room.phase === "auction") o.auction = A.view(room, me.id);
  o.specs = (room.specs || []).length;
  return o;
}
function push(room, p) {
  const data = "data: " + JSON.stringify(view(room, p)) + "\n\n";
  p.res.forEach(res => { try { res.write(data); } catch (e) { /* kopmuş bağlantı */ } });
}
const BOOT = String(Date.now());
const zlib = require("zlib");
const GZ = new Map();   // sıkıştırılmış dosya önbelleği
// dosya kimliği içerikten üretilir: sunucu her güncellemede dosya tarihlerini değiştirse de değişmeyen dosya tekrar indirilmez
const ETAGS = new Map();
function etagOf(full, st) {
  const k = full + ":" + st.size + ":" + st.mtimeMs;
  let e = ETAGS.get(k);
  if (!e) { e = '"' + require("crypto").createHash("sha1").update(fs.readFileSync(full)).digest("base64").slice(0, 16) + '"'; ETAGS.set(k, e); }
  return e;
}
const REACTS = ["🔥", "😱", "👏", "😂", "🤬", "😭"];
function broadcast(room) {
  room.touched = Date.now();
  room.players.forEach(p => { if (!p.bot && p.res.size) push(room, p); });
  (room.specs || []).forEach(p => { if (p.res.size) push(room, p); });
}

/* ---------- kadro süresi bitişi ve lig kurulumu ---------- */
function hashSeed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function shuffle(arr, r) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
  return arr;
}
function makeFixtures(n, r) {
  const ids = [...Array(n).keys()];
  if (n % 2) ids.push(-1);
  const m = ids.length, rounds = [];
  let arr = ids.slice();
  for (let k = 0; k < m - 1; k++) {
    const pairs = [];
    for (let i = 0; i < m / 2; i++) {
      const a = arr[i], b = arr[m - 1 - i];
      if (a >= 0 && b >= 0) pairs.push(k % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    arr = [arr[0], arr[m - 1]].concat(arr.slice(1, m - 1));
  }
  const leg = swap => shuffle(rounds.slice(), r).map(rd => shuffle(rd.slice(), r).map(pr => swap ? [pr[1], pr[0]] : [pr[0], pr[1]]));
  const flat = leg(false).concat(leg(true)).reduce((a, b) => a.concat(b), []);
  // üst üste aynı takımın oynamaması için basit düzeltme
  for (let i = 1; i < flat.length; i++) {
    const prev = flat[i - 1];
    if (flat[i].some(x => prev.includes(x))) {
      for (let j = i + 1; j < flat.length; j++) {
        if (!flat[j].some(x => prev.includes(x))) { const t = flat[i]; flat[i] = flat[j]; flat[j] = t; break; }
      }
    }
  }
  return flat;
}
function startLeague(room) {
  const r = rng(hashSeed(room.code + ":" + room.created));
  room.players.forEach(p => {
    const sq = p.squad;
    const noise = p.bot ? 3.5 : 0.8;
    B.fillSquad(sq, rand, noise, p.bot ? .9 : .5, room.mode);
    p.ready = true;
  });
  const n = room.players.length;
  const fixtures = makeFixtures(n, r);
  // kadro açılış töreni: her menajerin kadrosu sırayla açılır (kişi başı 3 sn), sonra fikstür çekilir
  const rvPer = TEST_FAST ? 300 : 3000, rvAt = Date.now() + 600;
  const startAt = rvAt + n * rvPer + DRAW_MS;
  const matchMs = TEST_FAST ? MATCH_MS : (n > 10 ? 25000 : n >= 7 ? 30000 : MATCH_MS);   // 7–10 kişide 30 sn, 10'un üstünde 25 sn
  const slot = matchMs + GAP_MS;
  // açık artırma odalarında ilk yarıdan sonra transfer penceresi açılır: ikinci yarı yeni kadrolarla sonradan hesaplanır
  const half = room.mode === "auction" && room.auction && TW_ON && n >= 2 ? Math.floor(fixtures.length / 2) : fixtures.length;
  const LL = { matchMs };
  let at = startAt;
  const matches = fixtures.map((f, i) => {
    if (i >= half) return { h: f[0], a: f[1], s: startAt + i * slot + TW_EST_MS, ev: [], bl: [], sc: [0, 0], pend: true };
    const res = simulate(room.players[f[0]].squad, room.players[f[1]].squad, hashSeed(room.code + ":m" + i + ":" + room.created), simOpt(room));
    const m = { h: f[0], a: f[1], s: at, ev: res.ev, bl: res.blocks, sc: res.score, d: res.d, st: res.st };
    at = endOf(LL, m) + GAP_MS;
    if (half < fixtures.length) m.sq = [room.players[f[0]].squad.slots.slice(), room.players[f[1]].squad.slots.slice()];   // transferden önceki kadro
    return m;
  });
  room.league = { startAt, rvAt, rvPer, matchMs: matchMs, gapMs: GAP_MS, penLead: PEN_LEAD, penStep: PEN_STEP, matches };
  if (half < fixtures.length) {
    room.tw = { at: endOf(LL, matches[half - 1]) + GAP_MS, half, started: false, done: false };
    const est = matches[matches.length - 1].s + matchMs;   // tahmini; transferden sonra kesinleşir
    Object.assign(room.league, { endAt: est, champAt: est + CHAMP_DELAY_MS, champMs: CHAMP_MS, tw: room.tw.at });
    room.doneAt = Infinity;
  } else {
    room.tw = null;
    finishLeague(room, slot, matchMs);
  }
  room.phase = "league";
  broadcast(room);
}
// transfer penceresinden sonra: ikinci yarıyı yeni kadrolarla hesapla ve ligi sürdür
function resumeLeague(room) {
  const L = room.league, matchMs = L.matchMs, slot = matchMs + L.gapMs;
  if (room.auction && room.auction.tw) A.twFill(room, rand);   // satılıp yerine alınmayan mevkiler
  let at = Date.now() + (TEST_FAST ? 800 : 6000);
  L.matches.forEach((m, i) => {
    if (!m.pend) return;
    const res = simulate(room.players[m.h].squad, room.players[m.a].squad, hashSeed(room.code + ":m" + i + ":" + room.created + ":2"), simOpt(room));
    Object.assign(m, { s: at, ev: res.ev, bl: res.blocks, sc: res.score, d: res.d, st: res.st });
    at = endOf(L, m) + L.gapMs;
    m.sq = [room.players[m.h].squad.slots.slice(), room.players[m.a].squad.slots.slice()];
    delete m.pend;
  });
  delete L.tw;
  room.tw.done = true;
  finishLeague(room, slot, matchMs);
  room.phase = "league";
  broadcast(room);
}
function finishLeague(room, slot, matchMs) {
  const L = room.league, matches = L.matches, n = room.players.length;
  // lig sonu sıralaması (eleme ve final eşleşmeleri için)
  const tb = room.players.map((p, i) => ({ i, p: 0, av: 0, gf: 0, name: p.name }));
  matches.forEach(m => {
    const [x, y] = m.sc, h = tb[m.h], a = tb[m.a];
    h.gf += x; a.gf += y; h.av += x - y; a.av += y - x;
    if (x > y) h.p += 3; else if (x < y) a.p += 3; else { h.p++; a.p++; }
  });
  tb.sort((p, q) => q.p - p.p || q.av - p.av || q.gf - p.gf || p.name.localeCompare(q.name));
  // eleme maçı: berabere biterse penaltılar
  const koMatch = (hi, ai, tag) => {
    const res = simulate(room.players[hi].squad, room.players[ai].squad, hashSeed(room.code + ":" + tag + ":" + room.created), simOpt(room, { et: true }));   // finalde berabere biterse 2x15 uzatma
    const km = { h: hi, a: ai, s: endOf(L, matches[matches.length - 1]) + L.gapMs, ev: res.ev, bl: res.blocks, sc: res.score, d: res.d, st: res.st, et: res.et };
    if (res.score[0] === res.score[1]) {
      // penaltılar atış atış: 5'er atış (sonuç belli olunca biter), eşitlikte tek tek devam
      const pr = rng(hashSeed(room.code + ":pen" + tag + ":" + room.created)), ps = [0, 0], took = [0, 0], pk = [];
      const shoot = (sd) => { const ok = pr() < .76 ? 1 : 0; ps[sd] += ok; took[sd]++; pk.push([sd, ok]); };
      const decided = () => ps[0] > ps[1] + Math.max(0, 5 - took[1]) || ps[1] > ps[0] + Math.max(0, 5 - took[0]);
      for (let k = 0; k < 5 && !decided(); k++) { shoot(0); if (decided()) break; shoot(1); }
      while (!decided() && ps[0] === ps[1]) { shoot(0); shoot(1); }
      km.pen = ps; km.pk = pk;
    }
    matches.push(km);
    const x = km.pen ? km.pen : km.sc;
    return x[0] > x[1] ? hi : ai;
  };
  // yarı final kaldırıldı: şampiyon puan tablosundan belirlenir (yalnızca 1. ve 2. eşit puanda biterse final oynanır)
  if (n >= 2 && tb[0].p === tb[1].p) {
    // 1. ve 2. aynı puanda biterse averaja bakılmaz: aralarında final oynanır
    koMatch(tb[0].i, tb[1].i, "final"); matches[matches.length - 1].final = true;
  }
  // şampiyon (kalıcı kayıt için): final oynandıysa kazananı, değilse lider; yenilmez = ligde hiç kaybetmedi
  {
    const fm = matches[matches.length - 1];
    let ci = tb[0].i;
    if (fm && fm.final) { const x = fm.pen || fm.sc; ci = x[0] > x[1] ? fm.h : fm.a; }
    const lost = matches.some(m => !m.final && ((m.h === ci && m.sc[0] < m.sc[1]) || (m.a === ci && m.sc[1] < m.sc[0])));
    const row = tb.find(t => t.i === ci);
    room.champ = { i: ci, unbeaten: !lost, pts: row ? row.p : 0 };
  }
  let endAt = endOf(L, matches[matches.length - 1]);
  const lastM = matches[matches.length - 1];
  if (lastM && lastM.pk) endAt += PEN_LEAD + lastM.pk.length * PEN_STEP + 1500;   // penaltılar maç ekranında tek tek oynanır
  Object.assign(L, { endAt, champAt: endAt + CHAMP_DELAY_MS, champMs: CHAMP_MS });
  room.doneAt = endAt + CHAMP_DELAY_MS + CHAMP_MS + 1500;
}

// şampiyonluğu kalıcı kayda yaz (sadece gerçek oyuncular; bot şampiyonluğu sayılmaz)
function recordChamp(room) {
  try {
    const c = room.champ, p = c && room.players[c.i];
    if (!p || (p.bot && !p.left)) return;
    if (room.players.length < 4) return;   // listeye 4 ve üzeri takımlı oyunlar yazılır (botlar da sayılır; şampiyon gerçek oyuncu olmalı)
    room.champRec = { id: room.code + ":" + room.created, name: p.name, at: Date.now(), unbeaten: !!c.unbeaten, pts: c.pts, players: room.players.length, mode: room.mode };
    R.addChamp(room.champRec);
  } catch (e) { console.log("şampiyon kaydı:", e.message); }
}

/* ---------- komutlar ---------- */
// maç süresi: uzatma dakikaları ve finaldeki uzatma, normal maç saatiyle orantılı olarak gerçek süreyi uzatır
function durOf(L, m) { return Math.round(L.matchMs * (m.d || 90) / 90); }
function endOf(L, m) { return m.s + durOf(L, m); }
function isHost(room, p) { return room.hostId === p.id; }
// Sonuçlar önceden belli olmasın: bir maçın skoru ve olayları ancak maç başlamadan hemen önce gönderilir,
// final ise lig maçları bitene kadar hiç gönderilmez (fikstürde görünmez, kimse önceden bilemez).
function revealAt(L, m) { return m.s - L.gapMs - 3000; }
function leagueView(L, now) {
  const lg = L.matches.filter(m => !m.final);
  const lastEnd = lg.length ? endOf(L, lg[lg.length - 1]) : 0;
  const matches = [];
  L.matches.forEach(m => {
    if (m.final && now < lastEnd) return;
    if (!m.pend && now >= revealAt(L, m)) matches.push(m);
    else matches.push({ h: m.h, a: m.a, s: m.s, ev: [], bl: [], sc: [0, 0], hid: true });
  });
  return Object.assign({}, L, { matches });
}
function leagueKey(L, now) {
  const lg = L.matches.filter(m => !m.final), lastEnd = lg.length ? endOf(L, lg[lg.length - 1]) : 0;
  return L.matches.filter(m => !m.pend && now >= revealAt(L, m)).length + (now >= lastEnd ? "f" : "") + (L.matches.some(m => m.pend) ? "p" : "");
}
function humansReady(room) { return room.players.filter(p => !p.bot).every(p => p.ready); }

function act(room, me, body) {
  if (room.pl) return PL.act(room, me, body);
  const type = body.type;
  const inDraft = room.phase === "draft";
  switch (type) {
    case "bot": {
      if (room.phase !== "lobby" || !isHost(room, me)) return "Yetkin yok";
      if (room.players.length >= capOf(room)) return "Oda dolu (en fazla " + capOf(room) + ")";
      const taken = new Set(room.players.map(p => p.name.toLowerCase()));
      const pool = BOT_NAMES.filter(n => !taken.has(("Bot " + n).toLowerCase()));
      const nm = "Bot " + (pool.length ? pool[Math.floor(rand() * pool.length)] : hex(1));
      const b = addPlayer(room, nm, true);
      B.fillSquad(b.squad = B.emptySquad(D.FORM_NAMES[Math.floor(rand() * D.FORM_NAMES.length)]), rand, 3.5, .9);
      return null;
    }
    case "kick": {
      if (room.phase !== "lobby" || !isHost(room, me)) return "Yetkin yok";
      const i = room.players.findIndex(p => p.id === body.pid);
      if (i < 0 || room.players[i].id === me.id) return "Çıkarılamaz";
      const gone = room.players.splice(i, 1)[0];
      gone.res.forEach(res => { try { res.write("event: kicked\ndata: {}\n\n"); res.end(); } catch (e) { /* */ } });
      return null;
    }
    case "cfg": {
      if (room.phase !== "lobby" || !isHost(room, me)) return "Yetkin yok";
      const s = Number(body.draftSec);
      if ([600, 120, 30].includes(s)) room.draftSec = s;
      if (body.bidMode === "mix" || body.bidMode === "sealed" || body.bidMode === "single") room.bidMode = body.bidMode;   // açık artırma teklif türü
      if (body.mode === "random" || body.mode === "normal" || body.mode === "auction") {
        if (body.mode !== "auction" && room.players.length > MAX_PLAYERS) return "Bu modda en fazla " + MAX_PLAYERS + " kişi olabilir";
        room.mode = body.mode;
      }
      return null;
    }
    case "start": {
      if (room.phase !== "lobby" || !isHost(room, me)) return "Yetkin yok";
      if (room.players.length < 2) return "En az 2 menajer gerekir. Bot ekleyebilirsin";
      if (room.mode === "random") {
        // herkese rastgele diziliş ve oyuncular verilir, kadro kurma aşaması atlanır
        room.players.forEach(p => { p.squad = B.randomSquad(rand); p.ready = true; });
        startLeague(room);
        return null;
      }
      if (room.mode === "auction") {
        A.start(room, rand, Date.now());
        return null;
      }
      room.phase = "draft";
      room.draftEndsAt = Date.now() + (TEST_FAST ? 8000 : room.draftSec * 1000);
      room.players.forEach(p => {
        if (p.bot) { const f = p.squad.formation; p.squad = B.emptySquad(f); B.fillSquad(p.squad, rand, 3.5, .9); p.ready = true; }
        else { p.squad = B.emptySquad("4-3-3"); p.ready = false; }
      });
      return null;
    }
    case "formation": {
      if (!inDraft) return "Şu an değiştirilemez";
      B.changeFormation(me.squad, String(body.f));
      me.ready = false;
      return null;
    }
    case "pick": {
      if (!inDraft) return "Şu an değiştirilemez";
      const idx = Number(body.slot), pid = Number(body.pid);
      const err = B.checkPick(me.squad, idx, pid);
      if (err) return err;
      me.squad.slots[idx] = pid; me.ready = false;
      return null;
    }
    case "clear": {
      if (!inDraft) return "Şu an değiştirilemez";
      const idx = Number(body.slot);
      if (idx >= 0 && idx < 11) me.squad.slots[idx] = null;
      me.ready = false;
      return null;
    }
    case "coach": return "T.D seçimi kaldırıldı";
    case "coach_old": {
      if (!inDraft) return "Şu an değiştirilemez";
      if (body.cid === null || body.cid === undefined) { me.squad.coach = null; me.ready = false; return null; }
      const err = B.checkCoach(me.squad, Number(body.cid));
      if (err) return err;
      me.squad.coach = Number(body.cid); me.ready = false;
      return null;
    }
    case "ready": {
      if (!inDraft) return "Şu an değiştirilemez";
      if (body.v) {
        if (me.squad.slots.some(x => x == null)) return "Önce 11 oyuncuyu seç";
        me.ready = true;
        if (humansReady(room)) room.draftEndsAt = Math.min(room.draftEndsAt, Date.now() + 600);
      } else me.ready = false;
      return null;
    }
    case "bid": {
      if (room.phase !== "auction") return "Şu an değiştirilemez";
      return A.bid(room, me.id, body.amount, Date.now(), rand);
    }
    case "pass": {
      if (room.phase !== "auction") return "Şu an değiştirilemez";
      return A.passCmd(room, me.id, Date.now(), rand);
    }
    case "sell": {
      if (room.phase !== "auction") return "Şu an satış yapılamaz";
      return A.sellCmd(room, me.id, body.slot);
    }
    case "spin": {
      if (room.phase !== "auction") return "Çark zamanı değil";
      return A.spinCmd(room, me.id, Math.random);
    }
    case "swap": {
      if (room.phase !== "auction") return "Şu an seçim yapılamaz";
      return A.swapCmd(room, me.id, body.slot);
    }
    case "leave": {
      if (me.spec) {   // izleyici ayrılıyor
        me.res.forEach(res => { try { res.end(); } catch (e) { /* */ } });
        room.specs = (room.specs || []).filter(x => x !== me);
        return null;
      }
      const wasHost = isHost(room, me);
      me.res.forEach(res => { try { res.end(); } catch (e) { /* */ } });
      me.res.clear(); me.conn = 0;
      if (room.phase === "lobby") {
        room.players = room.players.filter(p => p.id !== me.id);
      } else {
        // oyun başladıysa yerine bot geçer, kadro ve fikstür aynen kalır
        if (room.phase === "draft") {
          B.fillSquad(me.squad, rand, 3.5, .9);
        }
        me.bot = true; me.token = null; me.ready = true; me.left = true;   // aynı isimle tekrar girerse takımını geri alabilir
      }
      const humans = room.players.filter(p => !p.bot);
      if (!humans.length) { rooms.delete(room.code); return null; }
      if (wasHost) room.hostId = humans[0].id;
      if (room.phase === "draft" && humansReady(room)) room.draftEndsAt = Math.min(room.draftEndsAt, Date.now() + 600);
      return null;
    }
  }
  return "Bilinmeyen komut";
}

/* ---------- HTTP ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".json": "application/json", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg" };

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}
function readBody(req, cb) {
  let data = "";
  req.on("data", c => { data += c; if (data.length > 20000) req.destroy(); });
  req.on("end", () => { try { cb(null, data ? JSON.parse(data) : {}); } catch (e) { cb(e); } });
}
function auth(code, id, token) {
  const room = rooms.get(String(code));
  if (!room) return {};
  const p = room.players.find(x => x.id === id && !x.bot) || (room.specs || []).find(x => x.id === id);
  if (!p || p.token !== token) return { room };
  return { room, p };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const pathname = url.pathname;

  if (pathname === "/api/ping") return send(res, 200, { t: Date.now(), v: BOOT });

  if (pathname === "/api/create" && req.method === "POST") {
    return readBody(req, (e, b) => {
      if (e) return send(res, 400, { error: "Hatalı istek" });
      const made = createRoom(cleanName(b.name), 600);
      if (!made) return send(res, 503, { error: "Oda açılamadı" });
      send(res, 200, { code: made.room.code, id: made.host.id, token: made.host.token });
    });
  }
  if (pathname === "/api/join" && req.method === "POST") {
    return readBody(req, (e, b) => {
      if (e) return send(res, 400, { error: "Hatalı istek" });
      const room = rooms.get(String(b.code || "").trim());
      if (!room) return send(res, 404, { error: "Oda bulunamadı" });
      if (room.phase !== "lobby") {
        const nm = cleanName(b.name).toLocaleLowerCase("tr");
        // 1) oyundan çıkıp yerine bot geçmiş (ya da bağlantısı kopmuş) oyuncu aynı isimle girerse takımını geri alır
        const own = room.players.find(x => x.name.toLocaleLowerCase("tr") === nm && ((x.bot && x.left) || (!x.bot && x.conn === 0 && Date.now() - (x.offAt || 0) > 30000)));
        if (own) {
          own.bot = false; own.left = false; own.token = hex(12);
          broadcast(room);
          return send(res, 200, { code: room.code, id: own.id, token: own.token, reclaimed: true });
        }
        // 2) yoksa izleyici olarak katılır: maçları canlı izler, emoji atabilir
        room.specs = room.specs || [];
        if (room.specs.length >= 20) return send(res, 409, { error: "İzleyici sınırı dolu" });
        const sp = { id: "s" + hex(5), token: hex(12), name: cleanName(b.name), res: new Set(), conn: 0, spec: true };
        room.specs.push(sp);
        return send(res, 200, { code: room.code, id: sp.id, token: sp.token, spec: true });
      }
      if (room.players.length >= capOf(room)) return send(res, 409, { error: "Oda dolu" });
      const p = addPlayer(room, cleanName(b.name), false);
      broadcast(room);
      send(res, 200, { code: room.code, id: p.id, token: p.token });
    });
  }
  if (pathname === "/api/ping") return send(res, 200, { ok: true });
  if (!PL.ON && (pathname.startsWith("/api/pl") || pathname.startsWith("/api/push/"))) return send(res, 404, { error: "Şampiyonlar Ligi kapalı" });
  if (pathname === "/api/pl") return send(res, 200, PL.summary());
  if (pathname === "/api/pl/rec") return send(res, 200, PL.exportRec());
  if (pathname === "/api/push/key") return send(res, 200, { key: PL.pushKey() });
  if (pathname === "/api/push/sub" && req.method === "POST") {
    return readBody(req, (err, b) => { const e = err ? "Geçersiz istek" : PL.pushSub(b && b.name, b && b.sub); send(res, e ? 400 : 200, e ? { error: e } : { ok: true }); });
  }
  if (pathname === "/api/push/unsub" && req.method === "POST") {
    return readBody(req, (err, b) => { if (!err && b) PL.pushUnsub(String(b.endpoint || "")); send(res, 200, { ok: true }); });
  }
  if (pathname === "/api/pl/sync" && req.method === "POST") {
    return readBody(req, (err, b) => send(res, 200, { ok: !err && PL.importRec(b || {}) }));
  }
  if (pathname === "/api/pl/join" && req.method === "POST") {
    return readBody(req, (err, b) => {
      if (err) return send(res, 400, { error: "Hatalı istek" });
      const r = PL.join(b.name);
      if (r.full) return send(res, 409, { error: "Lig dolu (" + PL.TEAMS + " takım)" });
      if (r.spec) {   // kadrolar kilitlendikten sonra gelen: izleyici
        const room = PL.getRoom(); room.specs = room.specs || [];
        if (room.specs.length >= 30) return send(res, 409, { error: "İzleyici sınırı dolu" });
        const sp = { id: "s" + hex(5), token: hex(12), name: cleanName(b.name), res: new Set(), conn: 0, spec: true };
        room.specs.push(sp);
        return send(res, 200, { code: room.code, id: sp.id, token: sp.token, spec: true, pl: true });
      }
      send(res, 200, Object.assign({ pl: true }, r));
    });
  }
  if (pathname === "/api/champs" && req.method === "POST") {
    return readBody(req, (err, b) => send(res, 200, { added: err ? 0 : R.mergeFromClient(b && b.list) }));
  }
  if (pathname === "/api/champs") return send(res, 200, R.summary());
  if (pathname === "/api/state") {
    const { room, p } = auth(url.searchParams.get("code"), url.searchParams.get("id"), url.searchParams.get("token"));
    if (!room) return send(res, 404, { error: "Oda bulunamadı" });
    if (!p) return send(res, 403, { error: "Giriş geçersiz" });
    return send(res, 200, view(room, p));
  }
  if (pathname === "/api/stream") {
    const { room, p } = auth(url.searchParams.get("code"), url.searchParams.get("id"), url.searchParams.get("token"));
    if (!room) return send(res, 404, { error: "Oda bulunamadı" });
    if (!p) return send(res, 403, { error: "Giriş geçersiz" });
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 2000\n\n");
    p.res.add(res); p.conn = p.res.size;
    push(room, p);
    broadcast(room);
    const hb = setInterval(() => { try { res.write(": hb\n\n"); } catch (e) { /* */ } }, 15000);
    req.on("close", () => { clearInterval(hb); p.res.delete(res); p.conn = p.res.size; if (!p.conn) p.offAt = Date.now(); broadcast(room); });
    return;
  }
  if (pathname === "/api/act" && req.method === "POST") {
    return readBody(req, (e, b) => {
      if (e) return send(res, 400, { error: "Hatalı istek" });
      const { room, p } = auth(b.code, b.id, b.token);
      if (!room) return send(res, 404, { error: "Oda bulunamadı" });
      if (!p) return send(res, 403, { error: "Giriş geçersiz" });
      if (b.type === "react") {   // emoji tepkisi: durum yayınlamadan sadece olay olarak iletilir
        if (room.phase !== "league") return send(res, 400, { error: "Şu an gönderilemez" });
        const em = String(b.e || "");
        if (!REACTS.includes(em)) return send(res, 400, { error: "Geçersiz tepki" });
        const t = Date.now();
        if (p.lastReact && t - p.lastReact < 600) return send(res, 200, { ok: true });
        p.lastReact = t;
        const data = "event: react\ndata: " + JSON.stringify({ e: em, n: p.name, id: p.id }) + "\n\n";
        room.players.concat(room.specs || []).forEach(q => q.res.forEach(r => { try { r.write(data); } catch (x) { /* */ } }));
        return send(res, 200, { ok: true });
      }
      if (p.spec && b.type !== "leave") return send(res, 400, { error: "İzleyiciler sadece emoji atabilir" });
      const err = act(room, p, b);
      if (err) return send(res, 400, { error: err });
      broadcast(room);
      send(res, 200, { ok: true });
    });
  }

  // statik dosyalar
  let file = pathname === "/" ? "/index.html" : pathname;
  file = path.normalize(file).replace(/^(\.\.[\/\\])+/, "");
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  // ana sayfa: kod dosyalarına sürüm eklenir, telefon yeni güncellemeden sonra eski dosyayı kullanamaz
  if (file === "/index.html" || file === "\\index.html") {
    return fs.readFile(full, "utf8", (err, html) => {
      if (err) { res.writeHead(500); return res.end(); }
      html = html.replace(/(src|href)="(data|audio|app|auction|match)\.js"/g, '$1="/$2.js?v=' + BOOT + '"').replace('href="style.css"', 'href="/style.css?v=' + BOOT + '"');
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(html);
    });
  }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Bulunamadı"); }
    const ext = path.extname(full), type = MIME[ext] || "application/octet-stream", size = st.size;
    // Önbellek: fotoğraf, ses ve videolar telefonda saklanır (tekrar indirilmez); sürümlü kod dosyaları kalıcı saklanır;
    // diğerleri her seferinde sorulur ama değişmediyse 304 ile boş cevap döner (trafik harcanmaz).
    const etag = etagOf(full, st);
    const versioned = /[?&]v=/.test(req.url);
    const cache = versioned ? "public, max-age=31536000, immutable"
      : /^[\/\\](img|sounds)[\/\\]/.test(file) ? "public, max-age=2592000"
      : /^[\/\\]photos[\/\\]/.test(file) ? "public, max-age=604800"
      : "no-cache";
    const base = { "Content-Type": type, "Cache-Control": cache, ETag: etag, "Accept-Ranges": "bytes" };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, { "Cache-Control": cache, ETag: etag }); return res.end(); }
    const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (rg && (rg[1] || rg[2])) {   // iPhone ses/video için parça parça (Range) ister
      let a = rg[1] ? Number(rg[1]) : Math.max(0, size - Number(rg[2])), b = rg[1] && rg[2] ? Number(rg[2]) : size - 1;
      if (b >= size) b = size - 1;
      if (a > b || a >= size) { res.writeHead(416, { "Content-Range": "bytes */" + size }); return res.end(); }
      res.writeHead(206, Object.assign({}, base, { "Content-Range": "bytes " + a + "-" + b + "/" + size, "Content-Length": b - a + 1 }));
      return fs.createReadStream(full, { start: a, end: b }).pipe(res);
    }
    // metin dosyaları sıkıştırılarak gönderilir
    if (/\.(js|css|json|svg|webmanifest)$/.test(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
      const key = full + ":" + etag;
      const send2 = (buf) => { res.writeHead(200, Object.assign({}, base, { "Content-Encoding": "gzip", "Content-Length": buf.length, Vary: "Accept-Encoding" })); res.end(buf); };
      if (GZ.has(key)) return send2(GZ.get(key));
      return fs.readFile(full, (e2, raw) => {
        if (e2) { res.writeHead(500); return res.end(); }
        const gz = zlib.gzipSync(raw, { level: 9 }); GZ.set(key, gz); send2(gz);
      });
    }
    res.writeHead(200, Object.assign({}, base, { "Content-Length": size }));
    fs.createReadStream(full).pipe(res);
  });
});

/* ---------- zamanlayıcı ---------- */
setInterval(() => {
  const now = Date.now();
  rooms.forEach((room, code) => {
    if (room.pl) {   // kalıcı lig: geçişleri kendi takvimiyle yapar, oda hiç silinmez
      PL.tick(now);
      const r2 = PL.getRoom();
      if (r2.phase === "league") {   // yeni maç açılınca ya da bir maç bitince (maç primi anında eklensin) herkese gönder
        const L = r2.league, k = leagueKey(L, now) + ":" + L.matches.filter(m => !m.pend && now >= endOf(L, m)).length;
        if (k !== r2.lkey) { r2.lkey = k; broadcast(r2); }
      }
      return;
    }
    if (room.phase === "auction") { if (A.tick(room, now, rand, () => (room.tw && room.tw.started && !room.tw.done ? resumeLeague(room) : startLeague(room)))) broadcast(room); }
    else if (room.phase === "draft" && now >= room.draftEndsAt) startLeague(room);
    else if (room.phase === "league" && room.champ && !room.champSaved && now >= room.league.endAt) {
      room.champSaved = true; recordChamp(room); broadcast(room);   // son maç biter bitmez yazılır (kutlama beklenmez)
    }
    else if (room.phase === "league" && now >= room.doneAt) { room.phase = "done"; broadcast(room); }
    else if (room.phase === "league" && room.tw && !room.tw.started && now >= room.tw.at) {
      room.tw.started = true;
      A.startTransfer(room, rand, now);
      broadcast(room);
    }
    else if (room.phase === "league") {
      // yeni maçın sonucu ya da final açıldığında herkese gönder
      const k = leagueKey(room.league, now);
      if (k !== room.lkey) { room.lkey = k; broadcast(room); }
    }
    const idle = now - room.touched;
    const anyOn = room.players.some(p => p.conn > 0);
    if ((!anyOn && idle > 3 * 3600 * 1000) || idle > 8 * 3600 * 1000) rooms.delete(code);
  });
}, 500);

PL.init({ rooms, broadcast, simulate, hashSeed, rng, endOf, finishLeague, B, cleanName, PEN_LEAD, PEN_STEP, reactAct: () => null });

if (require.main === module) {
  server.listen(PORT, () => console.log("Champions League sunucusu :" + PORT + (TEST_FAST ? " (hızlı test)" : "")));
}
module.exports = { server, rooms };
