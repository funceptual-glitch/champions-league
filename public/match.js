/* Maç ekranı: sahada canlı simülasyon, sesler, sekmeler ve şampiyon şöleni.
   Sunucu tüm maçları önceden üretir; burada sadece sunucu saatine göre oynatılır.
   Sayfa yenilense bile aynı andan devam eder. */
(function () {
  "use strict";
  var App = window.App, D = App.D, $ = App.$, esc = App.esc, app = App.app;
  var SFX = window.SFX;
  var COLORS = ["#ffd23f", "#ff5d5d", "#3ecf8e", "#58a6ff", "#b388ff", "#ff9f43", "#2ee6d6", "#ff7eb6", "#a3e635", "#e5e7eb"];
  var SIDE_L = ["LB", "LW", "LWB"], SIDE_R = ["RB", "RW", "RWB"];

  var L = null, T = [], raf = 0, tabNow = "match", panelAt = 0, curIdx = -2, V = null, celeb = null, finalShown = false, preDone = false;
  var statSel = -1;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  var CUR = null;   // ekrandaki maç
  function slotsOf(ti, m) {
    m = m || CUR;
    if (m && m.sq && (m.h === ti || m.a === ti)) return m.sq[m.h === ti ? 0 : 1];
    return T[ti].squad.slots;
  }
  function pname(ti, idx) {
    var t = T[ti]; if (!t || idx == null || idx < 0) return "?";
    var pid = slotsOf(ti)[idx]; return pid == null ? "?" : App.short(D.PLAYERS[pid].name);
  }
  function fullName(ti, idx) { var pid = slotsOf(ti)[idx]; return D.PLAYERS[pid].name; }

  /* ---------- kurulum ---------- */
  function setup() {
    L = App.st.league;
    T = App.st.players.map(function (p, i) { return { name: p.name, color: COLORS[i % COLORS.length], squad: p.squad, id: p.id }; });
  }

  App.renderLeague = function () {
    document.body.classList.remove("home");
    setup();
    curIdx = -2; V = null; celeb = null; finalShown = false; preDone = false; statSel = -1;
    app.innerHTML =
      '<div class="topbar"><div class="sp">ODA ' + esc(App.st.code) + '</div><button class="sec sm" id="snd"></button><button class="sec sm" id="spk"></button></div>' +
      '<div style="margin:-4px 0 8px"><button class="sec sm" id="mlv">' + (App.st.spec ? "İzlemeyi bırak" : "Odadan çık") + '</button></div>' +
      '<div id="unl"></div><div id="pre"></div>' +
      '<div id="mt" style="display:none">' +
      '<div class="sb"><div class="tm"><span id="hn"></span><i id="hc"></i></div><div class="sc" id="sc">0 – 0</div><div class="tm"><span id="an"></span><i id="ac"></i></div></div>' +
      '<div class="evl"><div id="evh"></div><div id="eva"></div></div><div class="clock" id="clk">0\'</div><div class="cvw"><canvas class="pitchcv" id="cv"></canvas></div><div class="rbar" id="rbar">' + ["🔥", "😱", "👏", "😂", "🤬", "😭"].map(function (x) { return '<button data-e="' + x + '">' + x + "</button>"; }).join("") + '</div><div class="next" id="nx"></div></div><div id="gap" style="display:none"></div>' +
      '<div id="fin"></div>' +
      '<div class="tabs" id="ltabs" style="margin-top:10px"></div><div id="panel"></div>';
    function sndBtn() {
      $("#snd").textContent = SFX.isSound() ? (SFX.running() ? "🔊 Ses açık" : "🔇 Sesi aç") : "🔇 Ses kapalı";
      $("#spk").textContent = SFX.isSpeech() ? "🎙 Spiker açık" : "🎙 Spiker kapalı";
    }
    sndBtn();
    App.bindLeave($("#mlv"));
    $("#snd").onclick = function () {
      if (SFX.isSound() && !SFX.running()) { SFX.unlock(); setTimeout(sndBtn, 200); return; }
      SFX.setSound(!SFX.isSound()); if (SFX.isSound()) SFX.unlock(); setTimeout(sndBtn, 200);
    };
    $("#spk").onclick = function () {
      SFX.setSpeech(!SFX.isSpeech()); sndBtn();
      if (SFX.isSpeech()) { SFX.unlock(); if (!SFX.hasSpeech()) App.toast("Bu tarayıcı spiker sesini desteklemiyor"); else SFX.say("Spiker hazır. Gol!"); }
    };
    $("#rbar").onclick = function (e) { var b = e.target.closest("button[data-e]"); if (b) App.act({ type: "react", e: b.dataset.e }); };
    App.onReact = function (r) {
      var host = $(".cvw"); if (!host) return;
      var el = document.createElement("div"); el.className = "rfl"; el.style.left = (8 + Math.random() * 78) + "%";
      el.innerHTML = "<span>" + r.e + "</span><i>" + esc(String(r.n || "").slice(0, 10)) + "</i>";
      host.appendChild(el); setTimeout(function () { el.remove(); }, 2600);
    };
    $("#ltabs").onclick = function (e) { var b = e.target.closest("button[data-t]"); if (b) { tabNow = b.dataset.t; panelAt = 0; drawTabs(); drawPanel(true); } };
    $("#panel").onchange = function (e) { if (e.target.id === "ssel") { statSel = Number(e.target.value); drawPanel(true); } };
    $("#panel").onclick = function (e) { var b = e.target.closest("[data-team]"); if (b) { lineupTeam = Number(b.dataset.team); drawPanel(true); } };
    drawTabs();
    if (!raf) raf = requestAnimationFrame(frame);
  };
  App.leagueUpdate = function () {
    if (!App.st || !App.st.league) return;
    var keepSquads = T.length === App.st.players.length;
    L = App.st.league;
    if (keepSquads) App.st.players.forEach(function (p, i) { if (T[i]) { T[i].name = p.name; T[i].squad = p.squad || T[i].squad; } });
  };
  App.leagueStop = function () {
    if (window.SFX) window.SFX.ambience(false);
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (celeb && celeb.el) { celeb.el.remove(); }
    celeb = null; L = null;
  };

  var lineupTeam = 0;
  function drawTabs() {
    var tabs = [["match", "Maç"], ["table", "Puan"], ["stats", "İstatistik"], ["fix", "Fikstür"], ["squads", "Kadrolar"]];
    $("#ltabs").innerHTML = tabs.map(function (t) { return '<button class="' + (tabNow === t[0] ? "on" : "") + '" data-t="' + t[0] + '">' + t[1] + "</button>"; }).join("");
  }

  /* ---------- puan durumu ve istatistik ---------- */
  // maç süresi: uzatma dakikaları (90+) ve finaldeki 2x15 uzatma, normal maç saatiyle aynı hızda akar
  function DUR(m) { return m.d || 90; }
  function dur(m) { return L.matchMs * DUR(m) / 90; }
  function mEnd(m) { return m.s + dur(m); }
  function minAt(m, now) { return clamp((now - m.s) / L.matchMs * 90, 0, DUR(m)); }
  function minLab(m, t) {
    var st = m.st || 0;
    if (t < 90 || !st) return String(Math.floor(Math.min(t, 90)));
    if (t < 90 + st) return "90+" + (Math.floor(t - 90) + 1);
    return String(Math.min(120, Math.floor(90 + t - 90 - st)));
  }
  function finished(now) { return L.matches.filter(function (m) { return now >= mEnd(m); }); }
  function standings(now, all, skip) {
    var rows = T.map(function (t, i) { return { i: i, name: t.name, o: 0, g: 0, b: 0, m: 0, a: 0, y: 0, p: 0 }; });
    L.matches.forEach(function (m, mi) {
      if (m.final || m.sf || m.hid || mi === skip) return;   // yarı final ve final puan tablosuna sayılmaz
      var x = m.sc[0], y = m.sc[1], live = false;
      if (!all && now < mEnd(m)) {
        if (now < m.s) return;
        // oynanan maç: o ana kadar atılan goller sayılır (canlı tablo)
        var mn = minAt(m, now); x = 0; y = 0; live = true;
        m.ev.forEach(function (e) { if (e[1] === "G" && e[0] <= mn) { if (e[2] === 0) x++; else y++; } });
      }
      var h = rows[m.h], a = rows[m.a];
      if (live) { h.live = true; a.live = true; }
      h.o++; a.o++; h.a += x; h.y += y; a.a += y; a.y += x;
      if (x > y) { h.g++; h.p += 3; a.m++; } else if (x < y) { a.g++; a.p += 3; h.m++; } else { h.b++; a.b++; h.p++; a.p++; }
    });
    rows.sort(function (p, q) { return q.p - p.p || (q.a - q.y) - (p.a - p.y) || q.a - p.a || p.name.localeCompare(q.name); });
    return rows;
  }
  // seri: bitmiş lig maçlarına göre üst üste galibiyet ya da galibiyetsizlik
  function streakOf(ti, now, upto) {
    var res = [];
    L.matches.forEach(function (m, mi) {
      if (m.final || m.hid || (upto != null && mi > upto) || now < mEnd(m) || (m.h !== ti && m.a !== ti)) return;
      var me2 = m.h === ti ? 0 : 1, a = m.sc[me2], b = m.sc[1 - me2];
      res.push(a > b ? "G" : a === b ? "B" : "M");
    });
    var w = 0, nw = 0, k;
    for (k = res.length - 1; k >= 0 && res[k] === "G"; k--) w++;
    for (k = res.length - 1; k >= 0 && res[k] !== "G"; k--) nw++;
    return { w: w, nw: nw };
  }
  function streakTag(st) {
    if (st.w >= 3) return '<span class="strk w" title="Üst üste galibiyet">🔥' + st.w + "</span>";
    if (st.nw >= 4) return '<span class="strk l" title="Kazanamıyor">🥶' + st.nw + "</span>";
    return "";
  }
  // kadro gücü (o maçtaki 11'in ortalaması)
  function teamOvr(ti, m) {
    var sl = slotsOf(ti, m), t = 0, n = 0;
    sl.forEach(function (pid) { var p = pid != null && D.PLAYERS[pid]; if (p) { t += p.ovr; n++; } });
    return n ? t / n : 0;
  }
  // tablodaki yükseliş/düşüş: en son başlayan maçtan önceki sıralamaya göre
  function rankMoves(now, rows) {
    var cur = -1; L.matches.forEach(function (m, mi) { if (!m.final && !m.hid && now >= m.s) cur = mi; });
    if (cur < 0) return {};
    var prev = {}, base = T.map(function (t, i) { return { i: i, name: t.name, p: 0, d: 0, a: 0 }; });
    L.matches.forEach(function (m, mi) {
      if (m.final || m.hid || mi >= cur) return;
      var x = m.sc[0], y = m.sc[1], h = base[m.h], a = base[m.a];
      h.a += x; a.a += y; h.d += x - y; a.d += y - x;
      if (x > y) h.p += 3; else if (x < y) a.p += 3; else { h.p++; a.p++; }
    });
    base.sort(function (p, q) { return q.p - p.p || q.d - p.d || q.a - p.a || p.name.localeCompare(q.name); });
    prev = {}; base.forEach(function (r, i) { prev[r.i] = i; });
    var mv = {}; rows.forEach(function (r, i) { mv[r.i] = prev[r.i] - i; });
    return mv;
  }
  function statsFor(m, t) {
    var s = { posts: [0, 0], shots: [0, 0], on: [0, 0], corners: [0, 0], fouls: [0, 0], yc: [0, 0], rc: [0, 0], off: [0, 0], pens: [0, 0], poss: 50, passes: [0, 0] };
    m.ev.forEach(function (e) {
      if (e[0] > t) return;
      var k = e[1], sd = e[2];
      if (k === "G") { s.shots[sd]++; s.on[sd]++; } else if (k === "S") { s.shots[sd]++; s.on[sd]++; }
      else if (k === "O" || k === "P" || k === "B") { s.shots[sd]++; if (k === "P") s.posts[sd]++; }
      else if (k === "C") s.corners[sd]++; else if (k === "F") s.fouls[sd]++; else if (k === "Y") s.yc[sd]++;
      else if (k === "R") s.rc[sd]++; else if (k === "X") s.off[sd]++; else if (k === "N") s.pens[sd]++;
    });
    var nb = Math.floor(t / 5), acc = 0;
    for (var i = 0; i < nb && i < m.bl.length; i++) { acc += m.bl[i][0]; s.passes[0] += m.bl[i][1]; s.passes[1] += m.bl[i][2]; }
    if (nb > 0) s.poss = Math.round(acc / nb * 100);
    return s;
  }
  function topBy(now, which, kind) { // which: 3 = gol, 4 = asist; kind: G gol, P direk
    var map = {};
    L.matches.forEach(function (m) {
      if (now < m.s) return;
      var t = mEnd(m) > now ? minAt(m, now) : DUR(m);
      m.ev.forEach(function (e) {
        if (e[1] !== (kind || "G") || e[0] > t || e[which] < 0) return;
        var ti = e[2] === 0 ? m.h : m.a, pid = slotsOf(ti, m)[e[which]], key = ti + ":" + pid;
        if (!map[key]) map[key] = { name: D.PLAYERS[pid].name, team: T[ti].name, n: 0 };
        map[key].n++;
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); }).slice(0, 5);
  }
  function kingHTML(title, list, empty) {
    return '<h2>' + title + '</h2><div class="card">' + (list.length ? list.map(function (x, i) {
      return '<div class="row" style="padding:5px 0"><b style="width:22px">' + (i + 1) + '</b><span class="sp">' + esc(x.name) + ' <span class="mut">' + esc(x.team) + '</span></span><b style="color:var(--acc);font:800 22px var(--fd)">' + x.n + "</b></div>";
    }).join("") : '<span class="mut">' + empty + "</span>") + "</div>";
  }

  /* oyuncu maç içi reytingi: maçtaki olaylardan hesaplanır (gol, asist, kurtarış, kart...) */
  var DEFR = { CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1 };
  function ratingsFor(ti, now) {
    var mi = -1;
    for (var i = 0; i < L.matches.length; i++) { var mm = L.matches[i]; if ((mm.h === ti || mm.a === ti) && now >= mm.s) mi = i; }
    if (mi < 0) return null;
    var m = L.matches[mi], sd = m.h === ti ? 0 : 1, live = now < mEnd(m);
    var t = live ? minAt(m, now) : DUR(m);
    var sq = T[ti].squad, F = D.FORMATIONS[sq.formation], r = [], gf = 0, ga = 0, msl = slotsOf(ti, m);
    F.slots.forEach(function (sl, i) {
      var p = D.PLAYERS[msl[i]], h = Math.sin((mi + 1) * 12.9898 + (i + 1) * 78.233 + ti * 3.17) * 43758.5453;
      r.push(6.1 + (p.ovr - 82) * 0.02 + ((h - Math.floor(h)) - .5) * .5);
    });
    var gk = -1; F.slots.forEach(function (sl, i) { if (sl.role === "GK") gk = i; });
    m.ev.forEach(function (e) {
      if (e[0] > t) return;
      var k = e[1], es = e[2], mine = es === sd;
      if (k === "G") {
        if (mine) { gf++; if (e[3] >= 0) r[e[3]] += 1.2; if (e[4] >= 0) r[e[4]] += .7; }
        else { ga++; F.slots.forEach(function (sl, i) { if (sl.role === "GK") r[i] -= .4; else if (DEFR[sl.role]) r[i] -= .2; }); }
      } else if (k === "S") { if (mine) { if (e[3] >= 0) r[e[3]] += .15; } else if (gk >= 0) r[gk] += .3; }
      else if (k === "O" || k === "P") { if (mine && e[3] >= 0) r[e[3]] -= .05; }
      else if (k === "B") { if (!mine && e[4] >= 0) r[e[4]] += .2; }
      else if (k === "X") { if (mine && e[3] >= 0) r[e[3]] -= .1; }
      else if (mine && e[3] >= 0) { if (k === "F") r[e[3]] -= .15; else if (k === "Y") r[e[3]] -= .5; else if (k === "R") r[e[3]] -= 2; }
    });
    var d = Math.max(-2, Math.min(2, gf - ga)) * .25, cs = ga === 0 && t >= 45 ? .4 * Math.min(1, t / 90) : 0;
    F.slots.forEach(function (sl, i) { r[i] += d; if ((sl.role === "GK" || DEFR[sl.role]) && cs) r[i] += cs; r[i] = clamp(r[i], 3, 10); });
    return { r: r, mi: mi, t: t, live: live, opp: T[sd === 0 ? m.a : m.h].name };
  }
  function ratingCls(x) { return x >= 9 ? "mx" : x >= 7.5 ? "hi" : x >= 6.3 ? "md" : "lo"; }

  // kişi başı maç sayacı: herkes herkesle iç saha + dış saha oynar, yani kişi başı 2 x (N-1) maç
  function mineTxt(idx) {
    var me = App.st.you, ti = -1; T.forEach(function (t, i) { if (t.id === me) ti = i; });
    var tot = 2 * (T.length - 1), k = 0;
    if (ti >= 0) for (var i = 0; i <= idx; i++) { var m = L.matches[i]; if (m.h === ti || m.a === ti) k++; }
    if (L.matches[idx].final) return L.matches.some(function (x) { return x.sf; }) ? "FİNAL · kazanan şampiyon" : "FİNAL · eşit puan, kazanan şampiyon";
    if (L.matches[idx].sf) return "YARI FİNAL · kazanan finale çıkar";
    var lg = L.matches.filter(function (x) { return !x.final && !x.sf; }).length;
    return "Maç " + (idx + 1) + "/" + lg + (ti >= 0 ? " · senin maçların " + k + "/" + tot : "");
  }

  /* ---------- paneller ---------- */
  function drawPanel(force) {
    var now = App.now(), el = $("#panel"); if (!el) return;
    if (!force && now - panelAt < 600) return;
    panelAt = now;
    var h = "", me = App.st.you;
    if (tabNow === "match") {
      h = '<ul class="feed" id="feed"></ul>'; el.innerHTML = h; el._h = null; renderFeed(); return;
    }
    if (tabNow === "table") {
      var rows = standings(now), mv = rankMoves(now, rows);
      h = (App.st.pl && App.st.pl.mine ? '<div class="card plinfo" style="margin:0 0 10px">💰 Maç primlerin: <b>' + (Math.round(App.st.pl.earned * 10) / 10) + ' M€</b> <span class="mut">(ev galibiyeti 1, deplasman galibiyeti 2, beraberlik 0,5 M€ · ilk yarının parası devre arası bütçene eklenir)</span></div>' : "") +
        '<div class="card"><table class="lt"><tr><th>#</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>A</th><th>Y</th><th>Av</th><th>P</th></tr>' +
        rows.map(function (r, i) {
          var d = mv[r.i] || 0, arr = d > 0 ? '<b class="mvu">▲' + d + "</b>" : d < 0 ? '<b class="mvd">▼' + (-d) + "</b>" : "";
          return '<tr class="' + (T[r.i].id === me ? "me" : "") + (d > 0 ? " up" : d < 0 ? " dn" : "") + '" style="--dy:' + (-d) + '"><td>' + (i + 1) + arr + "</td><td>" + (i === 0 && r.o ? "👑" : "") + App.avatar({ name: r.name, id: r.i + 3 }) + esc(r.name) + (r.live ? '<i class="lv"></i>' : "") + streakTag(streakOf(r.i, now)) + "</td><td>" + r.o + "</td><td>" + r.g + "</td><td>" + r.b + "</td><td>" + r.m + "</td><td>" + r.a + "</td><td>" + r.y + "</td><td>" + (r.a - r.y > 0 ? "+" : "") + (r.a - r.y) + '</td><td class="pt">' + r.p + "</td></tr>";
        }).join("") + '</table><p class="mut" style="margin:8px 0 0">Puan durumu canlıdır: oynanan maçlar anlık skorla sayılır (<i class="lv"></i> maçta).</p></div>' +
        kingHTML("Gol krallığı", topBy(now, 3), "Henüz gol yok") + kingHTML("Asist krallığı", topBy(now, 4), "Henüz asist yok");
    } else if (tabNow === "stats") {
      var played = []; L.matches.forEach(function (m, i) { if (now >= m.s) played.push(i); });
      if (!played.length) { h = '<div class="card mut">İlk maç başlayınca istatistikler burada görünür.</div>'; }
      else {
        var sel = (statSel >= 0 && played.indexOf(statSel) >= 0) ? statSel : played[played.length - 1];
        var m = L.matches[sel], t = mEnd(m) > now ? minAt(m, now) : DUR(m), s = statsFor(m, t);
        var sc = [0, 0]; m.ev.forEach(function (e) { if (e[1] === "G" && e[0] <= t) sc[e[2]]++; });
        var line = function (name, a, b, pct) {
          var tot = (a + b) || 1, wa = pct ? a : a / tot * 100;
          return '<div class="sbar"><div class="l">' + a + (pct ? "%" : "") + '</div><div class="n">' + name + '</div><div class="r">' + b + (pct ? "%" : "") + '</div><div class="tr"><i style="width:' + wa + '%;background:' + T[m.h].color + '"></i><i style="width:' + (100 - wa) + '%;background:' + T[m.a].color + '"></i></div></div>';
        };
        var selH = '<select id="ssel">' + played.map(function (i) {
          var mm = L.matches[i]; return '<option value="' + i + '"' + (i === sel ? " selected" : "") + ">" + (i + 1) + ". " + esc(T[mm.h].name) + " - " + esc(T[mm.a].name) + "</option>";
        }).join("") + "</select>";
        var body = '<div class="row" style="justify-content:space-between;margin-top:8px"><b style="color:' + T[m.h].color + '">' + esc(T[m.h].name) + '</b><b class="big" style="font:800 28px var(--fd);color:var(--acc)">' + sc[0] + " – " + sc[1] + '</b><b style="color:' + T[m.a].color + '">' + esc(T[m.a].name) + "</b></div>" +
          line("Topla oynama", s.poss, 100 - s.poss, true) + line("Pas", s.passes[0], s.passes[1]) + line("Şut", s.shots[0], s.shots[1]) + line("İsabetli şut", s.on[0], s.on[1]) + line("Direk", s.posts[0], s.posts[1]) +
          line("Korner", s.corners[0], s.corners[1]) + line("Faul", s.fouls[0], s.fouls[1]) + line("Sarı kart", s.yc[0], s.yc[1]) + line("Kırmızı kart", s.rc[0], s.rc[1]) + line("Ofsayt", s.off[0], s.off[1]);
        var tail = kingHTML("Direk", topBy(now, 3, "P"), "Henüz direkten dönen şut yok");
        // seçim kutusu yalnızca maç listesi değişince yeniden çizilir: açıkken canlı maç güncellense bile seçimin kaybolmaz
        var sk = played.join(",") + "|" + sel, sb = $("#sbody"), st2 = $("#stail");
        if (el._sk === sk && sb && st2 && $("#ssel")) { App.setHTML(sb, body); App.setHTML(st2, tail); return; }
        el._sk = sk;
        h = '<div class="card">' + selH + '<div id="sbody">' + body + '</div></div><div id="stail">' + tail + "</div>";
      }
    } else if (tabNow === "fix") {
      h = '<div class="card">' + L.matches.map(function (m, i) {
        var done = now >= mEnd(m), live = now >= m.s && !done;
        var mid = done ? m.sc[0] + " – " + m.sc[1] : live ? "● canlı" : "vs";
        if (done && m.pen) mid += " (p " + m.pen[0] + "–" + m.pen[1] + ")";
        return '<div class="fx ' + (live ? "cur" : "") + '"><span class="mut">' + (m.final ? "F" : m.sf ? "YF" : i + 1) + "</span><span>" + esc(T[m.h].name) + '</span><span class="s">' + mid + '</span><span class="r">' + esc(T[m.a].name) + "</span></div>";
      }).join("") + "</div>";
    } else if (tabNow === "squads") {
      var tm = T[lineupTeam] || T[0], rt = ratingsFor(T[lineupTeam] ? lineupTeam : 0, now), sq = tm.squad, F = D.FORMATIONS[sq.formation];
      h = '<div class="tabs">' + T.map(function (t, i) { return '<button class="' + (i === lineupTeam ? "on" : "") + '" data-team="' + i + '">' + esc(t.name) + "</button>"; }).join("") + "</div>" +
        '<div class="card">' + App.squadPitch(sq, { power: true }) + "</div>";
    }
    if (tabNow !== "stats") el._sk = null;
    if (el._h === h) return;   // aynıysa yeniden çizme, resimler yanıp sönmesin
    el._h = h; el.innerHTML = h;
  }

  /* ---------- akış (yorum) ---------- */
  function feedAdd(min, text, cls) {
    if (!V) return;
    V.feed.unshift({ m: min, t: text, c: cls || "" });
    if (V.feed.length > 14) V.feed.pop();
    if (tabNow === "match") renderFeed();
  }
  function renderFeed() {
    var ul = $("#feed"); if (!ul || !V) return;
    ul.innerHTML = V.feed.map(function (f) { return '<li class="' + f.c + '"><b>' + f.m + "'</b>" + esc(f.t) + "</li>"; }).join("");
  }
  function eventText(m, e) {
    var sd = e[2], ti = sd === 0 ? m.h : m.a, oi = sd === 0 ? m.a : m.h, tn = T[ti].name, k = e[1];
    switch (k) {
      case "G": return ["GOL! " + pname(ti, e[3]) + " (" + tn + ")" + (e[4] >= 0 ? ", pas: " + pname(ti, e[4]) : ""), "g"];
      case "S": return ["Kurtarış! " + pname(oi, e[4]) + ", " + pname(ti, e[3]) + " şutunu çeldi", ""];
      case "O": return [pname(ti, e[3]) + " şutu auta gönderdi", ""];
      case "P": return ["Direkten döndü! " + pname(ti, e[3]), ""];
      case "V": return ["Top ağlarda ama VAR inceliyor… (" + pname(ti, e[3]) + ")", "m"];
      case "W": return ["VAR kararı: gol iptal! " + pname(ti, e[3]) + " (" + tn + ")", "m"];
      case "B": return [pname(ti, e[3]) + " şutu bloke edildi", "m"];
      case "C": return ["Korner (" + tn + ")", "m"];
      case "F": return ["Faul: " + pname(ti, e[3]) + " (" + tn + ")", "m"];
      case "Y": return ["Sarı kart: " + pname(ti, e[3]), ""];
      case "R": return ["Kırmızı kart! " + pname(ti, e[3]) + " oyundan atıldı", "r"];
      case "X": return ["Ofsayt: " + pname(ti, e[3]), "m"];
      case "N": return ["Penaltı! (" + tn + ")", "g"];
    }
    return ["", ""];
  }

  /* ---------- maç değişimi ---------- */
  var FAC = { GK: .03, CB: .55, RB: .8, LB: .8, DM: .8, RWB: .95, LWB: .95, CM: 1, AM: 1.1, RW: 1.1, LW: 1.1, ST: 1.1 };
  function buildDots(ti, side) {
    var sq = { formation: T[ti].squad.formation, slots: slotsOf(ti) }, F = D.FORMATIONS[sq.formation], dots = [];
    var nr = F.rows.length;
    F.slots.forEach(function (s, i) {
      var depth;
      if (s.role === "GK") depth = .05;
      else depth = .42 - (.42 - .17) * (s.row / Math.max(1, nr - 2));
      var rowRoles = F.rows[s.row], xPct;
      if (SIDE_L.indexOf(s.role) >= 0) xPct = 11; else if (SIDE_R.indexOf(s.role) >= 0) xPct = 89;
      else {
        var centers = rowRoles.filter(function (r) { return SIDE_L.indexOf(r) < 0 && SIDE_R.indexOf(r) < 0; }), j = 0;
        for (var c = 0; c < s.col; c++) if (SIDE_L.indexOf(rowRoles[c]) < 0 && SIDE_R.indexOf(rowRoles[c]) < 0) j++;
        var hs = centers.length < rowRoles.length, a = hs ? 32 : 18, b = hs ? 68 : 82;
        xPct = centers.length === 1 ? 50 : a + (b - a) * j / (centers.length - 1);
      }
      var y = .13 + .74 * (xPct / 100);
      dots.push({ slug: sq.slots[i] != null && D.PLAYERS[sq.slots[i]] ? D.slug(D.PLAYERS[sq.slots[i]].name) : null, dep: depth, y: y, side: side, role: s.role, fac: FAC[s.role] || 1, ph: Math.random() * 6.28, hl: 0, sx: null, sy: 0, ov: null });
    });
    return dots;
  }
  var IMG = {};
  function faceImg(slug) {
    if (!slug) return null;
    var im = IMG[slug];
    if (!im) { im = IMG[slug] = new Image(); im.onerror = function () { im.bad = true; }; im.src = "/photos/" + slug + ".jpg"; }
    return im.complete && im.naturalWidth && !im.bad ? im : null;
  }
  // çim: bir kez çizilen arka plan (şeritler, hafif doku, kenar kararması, kale ağı)
  function buildBg(w, h, dpr) {
    var o = document.createElement("canvas"); o.width = Math.round(w * dpr); o.height = Math.round(h * dpr);
    var c = o.getContext("2d"); c.scale(dpr, dpr);
    for (var k = 0; k < 12; k++) { c.fillStyle = k % 2 ? "#1d7a3b" : "#1a7036"; c.fillRect(k * w / 12, 0, w / 12 + 1, h); }
    for (var q = 0; q < Math.round(w * h / 18); q++) { c.fillStyle = Math.random() < .5 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.05)"; c.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5 + Math.random() * 2.5); }
    var g = c.createRadialGradient(w / 2, h / 2, h * .25, w / 2, h / 2, w * .62); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.28)"); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(255,255,255,.65)"; c.lineWidth = 2;
    c.strokeRect(6, 8, w - 12, h - 16);
    c.beginPath(); c.moveTo(w / 2, 8); c.lineTo(w / 2, h - 8); c.stroke();
    c.beginPath(); c.arc(w / 2, h / 2, h * .14, 0, 6.283); c.stroke();
    c.beginPath(); c.arc(w / 2, h / 2, 2.5, 0, 6.283); c.fillStyle = "rgba(255,255,255,.8)"; c.fill();
    c.strokeRect(6, h * .25, w * .13, h * .5); c.strokeRect(w - 6 - w * .13, h * .25, w * .13, h * .5);
    c.strokeRect(6, h * .38, w * .05, h * .24); c.strokeRect(w - 6 - w * .05, h * .38, w * .05, h * .24);
    c.beginPath(); c.arc(6 + w * .09, h / 2, 2, 0, 6.283); c.arc(w - 6 - w * .09, h / 2, 2, 0, 6.283); c.fill();
    [[6, 8, 0], [w - 6, 8, 1.571], [w - 6, h - 8, 3.142], [6, h - 8, 4.712]].forEach(function (q2) { c.beginPath(); c.arc(q2[0], q2[1], 7, q2[2], q2[2] + 1.571); c.stroke(); });
    // kale ağları
    [0, 1].forEach(function (sd) {
      var gx = sd ? w - 7 : 0; c.fillStyle = "rgba(255,255,255,.18)"; c.fillRect(gx, h * .43, 7, h * .14);
      c.strokeStyle = "rgba(255,255,255,.55)"; c.lineWidth = .7;
      for (var yy = h * .43; yy <= h * .57; yy += 3) { c.beginPath(); c.moveTo(gx, yy); c.lineTo(gx + 7, yy); c.stroke(); }
      for (var xx = 0; xx <= 7; xx += 3) { c.beginPath(); c.moveTo(gx + xx, h * .43); c.lineTo(gx + xx, h * .57); c.stroke(); }
      c.fillStyle = "rgba(255,255,255,.95)"; c.fillRect(gx, h * .43 - 1, 7, 2); c.fillRect(gx, h * .57 - 1, 7, 2);
    });
    return o;
  }
  function laneY(side, lane) { var y = lane === 0 ? .2 : lane === 2 ? .8 : .5; return side === 0 ? y : 1 - y; }

  function setMatch(idx, now) {
    var m = L.matches[idx];
    CUR = m;
    V = {
      idx: idx, m: m, ei: 0, feed: [], half: false, full: false, shake: 0, flash: 0, parts: [], banner: null, card: null, poss: 0, push: [0, 0],
      log: [[], []], ball: { x: .5, y: .5, tx: .5, ty: .5, k: .05 }, trail: [], shots: [], crowd: 0, sparks: [], edge: null, act: false, actUntil: 0, dots: [buildDots(m.h, 0), buildDots(m.a, 1)], nextPass: 0, flipAt: 0, t: 0, last: 0,
      pa: m.bl.length ? m.bl[0][0] : .5, goalSay: 0, pl: [], car: null, fl: null
    };
    [m.h, m.a].forEach(function (ti2) { slotsOf(ti2, m).forEach(function (pid) { var pl = pid != null && D.PLAYERS[pid]; if (pl && GOAL_VID[pl.name]) prefetchVideo(GOAL_VID[pl.name]); }); });
    $("#hn").textContent = T[m.h].name; $("#an").textContent = T[m.a].name;
    $("#hc").style.background = T[m.h].color; $("#ac").style.background = T[m.a].color;
    $("#sc").textContent = "0 – 0";
    drawEvl();
    initCanvas();
    var el = now - m.s, min = minAt(m, now);
    if (el > 2500) { // sonradan katıldı ya da yenilendi: geçmişi sessizce işle
      while (V.ei < m.ev.length && m.ev[V.ei][0] <= min) { processEvent(m.ev[V.ei++], true); }
      if (min >= 45) V.half = true; if (min >= 90) V.st = true; if (min >= 90 + (m.st || 0)) V.etOn = true; if (min >= DUR(m)) V.full = true;
      var sc = [0, 0]; m.ev.forEach(function (e) { if (e[1] === "G" && e[0] <= min) sc[e[2]]++; });
      $("#sc").textContent = sc[0] + " – " + sc[1];
      feedAdd(minLab(m, min), "Maça sonradan katıldın", "m");
      V.introDone = el >= 6000;      // girişe 6 saniyeden az kaldıysa giriş sesi yine de çalınır
      tryIntro();
    } else {
      feedAdd(0, (m.final ? "FİNAL! " : m.sf ? "YARI FİNAL! " : "") + T[m.h].name + " - " + T[m.a].name + " maçı başladı", "m");
      if (m.final) banner("FİNAL", null, "#ffd23f", 2200, false);
      else if (m.sf) banner("YARI FİNAL", null, "#ffd23f", 2200, false);
      SFX.longWhistle(); tryIntro();
    }
    leaderNow = null; checkLeader(true);
    if (tabNow === "match") drawPanel(true);
  }

  // Maç girişi sesi: başlangıçta çalamazsa (ses motoru uyanmadı, klip yeni yüklendi, kare gecikti) ilk saniyelerde tekrar dener
  function tryIntro() {
    if (!V || V.introDone || !V.m) return;
    var el = App.now() - V.m.s;
    if (el > 7000) { V.introDone = true; return; }
    if (SFX.intro(curIdx, App.st.code)) { V.introDone = true; return; }
    if (el > 3000 && SFX.running() && !SFX.hasIntro()) { V.introDone = true; SFX.say("Maç başlıyor. " + T[V.m.h].name + " ile " + T[V.m.a].name); }
  }

  /* ---------- olaylar ---------- */
  function drawEvl() {
    if (!V) return;
    [0, 1].forEach(function (sd) {
      var el = $(sd === 0 ? "#evh" : "#eva"); if (!el) return;
      el.innerHTML = V.log[sd].map(function (x) { return "<div>" + (sd === 0 ? x.i + " " + esc(x.n) + " <b>" + x.m + "'</b>" : "<b>" + x.m + "'</b> " + esc(x.n) + " " + x.i) + "</div>"; }).join("");
    });
  }
  var leaderNow = null;
  function checkLeader(silent) {
    var rows = standings(App.now()); if (!rows.length) return;
    var top = rows[0], tie = rows[1] && rows[1].p === top.p && (rows[1].a - rows[1].y) === (top.a - top.y) && rows[1].a === top.a;
    if (tie || !top.o) return;
    if (leaderNow !== null && leaderNow !== top.i && !silent) {
      var nm = T[top.i].name;
      later(2900, function () { feedAdd(V && V.m ? minLab(V.m, minAt(V.m, App.now())) : "", "YENİ LİDER: " + nm + "!", "g"); banner("YENİ LİDER", "👑 " + nm, "#ffd23f", 2200, true, 2); });
    }
    leaderNow = top.i;
  }
  function processEvent(e, silent) {
    var m = V.m, tx = eventText(m, e);
    if (e[1] === "G" || e[1] === "R") {
      var lti = e[2] === 0 ? m.h : m.a;
      V.log[e[2]].push({ i: e[1] === "G" ? "⚽" : "🟥", n: pname(lti, e[3]), m: e[0] < 1 ? "1" : minLab(m, e[0]) });
      drawEvl();
    }
    if (tx[0]) feedAdd(minLab(m, e[0]), tx[0], tx[1]);
    if (e[1] === "G") {
      var sc = [0, 0]; m.ev.forEach(function (x) { if (x[1] === "G" && x[0] <= e[0]) sc[x[2]]++; });
      $("#sc").textContent = sc[0] + " – " + sc[1];
      if (!m.final) checkLeader(silent);
    }
    if (!silent) animEvent(e);
  }
  // Özel gol videoları: oyuncu gol atınca saha kutusunun üstünde oynar
  var GOAL_VID = {};   // Ronaldo ve Quaresma gol videoları kaldırıldı (barındırma kotası); yenisi eklenirse buraya yazılır
  var vidQueue = [];
  var VIDBLOB = {};
  function prefetchVideo(src) {
    if (VIDBLOB[src] != null) return; VIDBLOB[src] = "";
    try { fetch(src).then(function (r) { return r.blob(); }).then(function (b) { VIDBLOB[src] = URL.createObjectURL(b); }).catch(function () { VIDBLOB[src] = null; }); } catch (x) { VIDBLOB[src] = null; }
  }
  function playGoalVideo(src, sfx) {
    var host = $(".cvw"); if (!host) return;
    if (host.querySelector(".gvid")) { if (vidQueue.length < 2) vidQueue.push({ src: src, sfx: sfx }); return; }   // oynayan video kesilmez, yeni gol sırada bekler
    var v = document.createElement("video"); v.className = "gvid"; v.src = VIDBLOB[src] || src; v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.preload = "auto";
    var fin = false;
    var done = function () {
      if (fin) return; fin = true;
      var nx = vidQueue.shift();
      if (nx) { v.remove(); playGoalVideo(nx.src, nx.sfx); return; }
      v.classList.add("out"); setTimeout(function () { v.remove(); }, 300);
    };
    v.onended = done; v.onerror = done;
    host.appendChild(v);
    var pr = v.play(); if (pr && pr.catch) pr.catch(done);
    setTimeout(function () { if (v.parentNode && !fin) done(); }, 9000);
  }
  function later(ms, fn) { setTimeout(function () { if (V) fn(); }, ms); }
  // tek penaltı atışı: top penaltı noktasından kaleye gider; gol ya da kaçtı
  function penKick(m, k, i, stale) {
    var sd = k[0], ok = k[1], ti = sd === 0 ? m.h : m.a;
    V.ps[sd] += ok;
    $("#sc").textContent = m.sc[0] + " – " + m.sc[1] + " (" + V.ps[0] + "–" + V.ps[1] + ")";
    if (stale) return;
    var gx = sd === 0 ? 1 : 0;
    V.ball.x = sd === 0 ? .88 : .12; V.ball.y = .5;
    V.ball.tx = ok ? gx : gx; V.ball.ty = ok ? .44 + Math.random() * .12 : (Math.random() < .5 ? .3 : .7);
    V.ball.k = .2;
    SFX.shot();
    feedAdd(90, (i + 1) + ". penaltı · " + T[ti].name + (ok ? " gol" : " kaçırdı"), ok ? "g" : "m");
    if (ok) { banner("GOL!", T[ti].name + " · " + V.ps[0] + " – " + V.ps[1], T[ti].color, 1300, true, 2); setTimeout(function () { SFX.cheer(.7); }, 150); V.flash = .5; }
    else { banner("KAÇTI!", T[ti].name, "#ff7a7a", 1300, false, 2); setTimeout(function () { SFX.miss(); }, 150); }
  }
  function banner(t, sub, c, d, big, prio) {
    prio = prio || 1;
    var cur = V.banner;
    if (cur && cur.prio > prio && (V.t - cur.t0) < cur.d) return; // golün yazısı başka yazıyla ezilmesin
    V.banner = { t: t, sub: sub, c: c, t0: V.t, d: d || 1400, big: !!big, prio: prio };
  }
  function burst(nx, ny, c, n) {
    var pal = [c, "#ffffff", "#ffd23f", c];
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.28, s = 2 + Math.random() * 7;
      V.parts.push({ x: nx * V.w, y: ny * V.h, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 3, life: 1, dec: .006 + Math.random() * .012, c: pal[i % 4], s: 2 + Math.random() * 4 });
    }
  }
  function animEvent(e) {
    var k = e[1], side = e[2], m = V.m, ti = side === 0 ? m.h : m.a;
    var col = T[ti].color, gx = side === 0 ? 1 : 0, lane = e[5] >= 0 ? e[5] : 1;
    var sx = side === 0 ? .72 : .28, sy = laneY(side, lane);
    V.act = true; V.actUntil = V.t + 1500; V.lastK = k; V.lastSide = side;
    if (k === "F" || k === "Y" || k === "R" || k === "X") {
      var ci = e[3];
      var dot = V.dots[side][ci]; if (dot) { V.ball.k = .12; V.ball.tx = dot.sx; V.ball.ty = dot.sy; dot.hl = 1; }
      if (k === "Y" || k === "R") {
        V.card = { c: k === "Y" ? "#ffd23f" : "#ff3b3b", t0: V.t };
        banner(k === "Y" ? "SARI KART" : "KIRMIZI KART", pname(ti, ci), k === "Y" ? "#ffd23f" : "#ff5d5d", 1700, false, 2);
        SFX.card(); if (k === "R") SFX.say("Kırmızı kart!");
      }
      return;
    }
    if (k === "C") {
      V.ball.k = .18; V.ball.tx = gx; V.ball.ty = lane === 0 ? (side === 0 ? .02 : .98) : lane === 2 ? (side === 0 ? .98 : .02) : .05;
      return;
    }
    if (k === "V") {   // VAR: top ağlarda, karar bekleniyor
      V.ball.k = .3; V.ball.tx = gx; V.ball.ty = .5;
      banner("VAR İNCELENİYOR", pname(ti, e[3]) + " · ekran başında hakem…", "#9fd8ff", 4200, true, 3);
      SFX.whistle(1, .25); SFX.say("VAR inceleniyor");
      return;
    }
    if (k === "W") {
      V.banner = null;
      banner("GOL İPTAL", "VAR kararı · " + T[ti].name, "#ff7a7a", 2200, true, 3); V.shake = 6;
      SFX.whistle(2, .2); setTimeout(function () { SFX.miss(); }, 200);
      return;
    }
    if (k === "N") {
      V.ball.k = .2; V.ball.tx = side === 0 ? .87 : .13; V.ball.ty = .5;
      banner("PENALTI!", null, "#ff5d5d", 1800, true, 2); SFX.whistle(2, .3); SFX.say("Penaltı!");
      return;
    }
    // şut zinciri
    var dot2 = V.dots[side][e[3]], asd = (k === "G" && e[4] >= 0) ? V.dots[side][e[4]] : null;
    V.poss = side;
    if (dot2) {
      dot2.hl = 1;
      dot2.ov = { x: side === 0 ? .8 : .2, y: sy, until: V.t + 1700 };      // şutu çeken oyuncu şut mevkisine koşar
      if (asd) { asd.hl = 1; V.ball.x = asd.sx; V.ball.y = asd.sy; V.ball.tx = dot2.sx; V.ball.ty = dot2.sy; V.ball.k = .3; }
      else { V.ball.x = dot2.sx; V.ball.y = dot2.sy; }
    }
    V.ball.k = .2; V.ball.tx = sx; V.ball.ty = sy;
    later(300, function () {
      SFX.shot();
      V.ball.k = .3;
      if (k === "G") {
        V.ball.tx = gx; V.ball.ty = .5 + (Math.random() - .5) * .12;
        later(230, function () {
          if (V.banner && V.banner.t === "VAR İNCELENİYOR") V.banner = null;
          burst(gx, .5, col, 130); V.shake = 16; V.flash = .5;
          banner("GOL!", pname(ti, e[3]) + "  " + minLab(m, e[0]) + "'", col, 2600, true, 3);
          var gname = D.PLAYERS[slotsOf(ti)[e[3]]].name, gcount = 0;
          var upto = m.ev.indexOf(e); m.ev.forEach(function (x, xi) { if (xi <= upto && x[1] === "G" && x[2] === side && x[3] === e[3]) gcount++; });
          goalCard(gname, e, ti, col);
          V.crowd = V.t + 2000; V.crowdCol = col;
          var goalSfx = function () { SFX.goal(V.idx * 7 + Math.floor(e[0] * 3), gname === "Arda Güler",  gcount === 3 ? "hat" : gname === "Ricardo Quaresma" ? "quaresma" : gname === "Cristiano Ronaldo" ? "cr7" : gname === "Lionel Messi" ? "messi" : ""); };
          var gv = GOAL_VID[gname];
          if (gv) playGoalVideo(gv);
          goalSfx();
          try { if (navigator.vibrate) navigator.vibrate([70, 40, 160]); } catch (x) { /* */ }
        });
      } else if (k === "S") {
        V.ball.tx = side === 0 ? .96 : .04; V.ball.ty = .5 + (Math.random() - .5) * .2;
        later(220, function () { banner("KURTARIŞ!", pname(side === 0 ? m.a : m.h, e[4]), "#9fb3ff", 1200, false, 1); SFX.save(); V.ball.tx = side === 0 ? .84 : .16; V.ball.ty = .2 + Math.random() * .6; });
      } else if (k === "P") {
        V.ball.tx = gx; V.ball.ty = Math.random() < .5 ? .38 : .62;
        later(200, function () { banner("DİREK!", null, "#ffd23f", 1100, false, 1); burst(side === 0 ? .99 : .01, V.ball.ty, "#ffd23f", 24); V.shake = 7; SFX.post(); V.ball.tx = side === 0 ? .88 : .12; V.ball.ty = .5; });
      } else if (k === "B") {
        V.ball.tx = side === 0 ? .8 : .2; V.ball.ty = sy;
        later(160, function () { V.ball.tx = side === 0 ? .66 : .34; V.ball.ty = .5 + (Math.random() - .5) * .4; });
      } else {
        V.ball.tx = gx; V.ball.ty = Math.random() < .5 ? .15 : .85;
        later(200, function () { SFX.miss(); });
      }
      var tc = k === "G" ? "#3ecf8e" : k === "S" ? "#9fb3ff" : k === "P" ? "#ffd23f" : k === "B" ? "#ffffff" : "#ff7a7a";
      if (k !== "B") V.shots.push({ x0: sx, y0: sy, x1: V.ball.tx, y1: V.ball.ty, c: tc, t0: V.t, w: k === "G" ? 3 : 2 });
      if (V.shots.length > 4) V.shots.shift();
      if (k === "S" || k === "P") V.edge = { c: tc, t0: V.t };
      if (k === "S") V.shake = Math.max(V.shake, 4);
    });
  }
  // gol kartı: golü atanın fotoğrafı, adı ve dakikası
  function goalCard(name, e, ti, col) {
    var host = $(".cvw"); if (!host) return;
    var old = host.querySelector(".gcard"); if (old) old.remove();
    var d = document.createElement("div"); d.className = "gcard"; d.style.borderColor = col;
    d.innerHTML = '<span class="gp" style="background:' + col + '"><img src="/photos/' + D.slug(name) + '.jpg" alt="" onerror="this.remove()"></span>' +
      '<span class="gt"><b>' + esc(name) + "</b><i>" + esc(T[ti].name) + " · " + Math.floor(e[0]) + "'</i></span>";
    host.appendChild(d);
    setTimeout(function () { d.classList.add("out"); setTimeout(function () { d.remove(); }, 400); }, 2900);
  }

  /* ---------- kanvas ---------- */
  function initCanvas() {
    var c = $("#cv"); if (!c) return;
    var dpr = window.devicePixelRatio || 1, w = c.parentElement.clientWidth || 360, h = Math.round(w * .62);
    c.style.height = h + "px"; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    V.ctx = c.getContext("2d"); V.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); V.w = w; V.h = h; V.bg = buildBg(w, h, dpr);
  }
  // oyuncular topun yerine ve kimin hücum ettiğine göre ileri geri hareket eder
  function dotTarget(i, d) {
    var ballAx = i === 0 ? V.ball.x : 1 - V.ball.x, poss = V.poss === i;
    var shift = clamp((ballAx - .4) * .85 + (poss ? .1 : -.05), -.06, .5);
    var a = d.dep + shift * d.fac;
    if (d.role === "GK") a = clamp(a, .04, .1); else a = clamp(a, .08, .86);
    var x = i === 0 ? a : 1 - a, y = d.y + Math.cos(V.t / 800 + d.ph) * .012;
    x += Math.sin(V.t / 700 + d.ph) * .008;
    if (d.role !== "GK") {
      var dx = V.ball.x - x, dy = V.ball.y - y, dist = Math.sqrt(dx * dx + dy * dy);
      var pull = clamp(.3 - dist, 0, .3) * (poss ? 1.1 : .8);
      x += dx * pull; y += dy * pull;
      y += (V.ball.y - y) * .1;
    }
    if (d.car) {   // top ayağında: ileri doğru sürer
      var fx = i === 0 ? 1 : -1;
      x = d.sx + fx * .035; y = d.sy + (d.y - d.sy) * .05;
    } else if (d.press && V.car) {   // en yakın rakip pres: top sürene doğru koşar
      var cd = V.dots[V.car.side][V.car.idx];
      if (cd && cd.sx != null) { x += (cd.sx - x) * .75; y += (cd.sy - y) * .75; }
    } else if (d.run && poss) {   // boşa kaçma koşusu
      x += (i === 0 ? 1 : -1) * .07; y += (d.run - y) * .4;
    }
    if (d.ov && V.t < d.ov.until) { x += (d.ov.x - x) * .8; y += (d.ov.y - y) * .8; }
    return { x: clamp(x, .02, .98), y: clamp(y, .05, .95) };
  }
  function moveDots() {
    for (var i = 0; i < 2; i++) V.dots[i].forEach(function (d) {
      var t = dotTarget(i, d);
      var sp = d.car ? .05 : d.press ? .07 : .09;
      if (d.sx == null) { d.sx = t.x; d.sy = t.y; } else { d.sx += (t.x - d.sx) * sp; d.sy += (t.y - d.sy) * sp; }
    });
  }
  /* ---------- maç akışı (görsel): top süren oyuncu, pas zincirleri, kanat ortaları, araya girme ve pres ----------
     Sonuçlar ve olaylar sunucudan gelir; burası sadece olaylar arasındaki oyunun gerçekçi görünmesini sağlar. */
  function clearPlay() {
    if (V.car) { var cd = V.dots[V.car.side][V.car.idx]; if (cd) cd.car = false; }
    V.car = null; V.fl = null;
    V.dots.forEach(function (ds) { ds.forEach(function (d) { d.press = false; d.run = 0; }); });
  }
  function nearest(side, x, y, skipGK) {
    var best = -1, bd = 9;
    V.dots[side].forEach(function (d, j) {
      if (d.sx == null || (skipGK && d.role === "GK")) return;
      var dd = (d.sx - x) * (d.sx - x) * 1.6 + (d.sy - y) * (d.sy - y);
      if (dd < bd) { bd = dd; best = j; }
    });
    return best;
  }
  function setCarrier(side, idx, hold) {
    if (V.car) { var od = V.dots[V.car.side][V.car.idx]; if (od) od.car = false; }
    V.car = { side: side, idx: idx }; V.poss = side;
    var d = V.dots[side][idx]; d.car = true; d.hl = Math.max(d.hl, .35);
    V.carUntil = V.t + (hold || (260 + Math.random() * 520) * (SIDE_L.indexOf(d.role) >= 0 || SIDE_R.indexOf(d.role) >= 0 ? 1.4 : 1));
    // en yakın rakip pres yapar, önündeki 1-2 arkadaş boşa koşar
    V.dots.forEach(function (ds) { ds.forEach(function (q) { q.press = false; q.run = 0; }); });
    var pr = nearest(1 - side, d.sx, d.sy, true); if (pr >= 0) V.dots[1 - side][pr].press = true;
    var dir = side === 0 ? 1 : -1, ahead = V.dots[side].filter(function (q) { return q !== d && q.role !== "GK" && (q.sx - d.sx) * dir > .05; });
    ahead.sort(function () { return Math.random() - .5; }).slice(0, 2).forEach(function (q) { q.run = clamp(q.y + (Math.random() - .5) * .25, .1, .9); });
  }
  function passTo(side, idx, opts) {
    var from = V.car ? V.dots[V.car.side][V.car.idx] : null, to = V.dots[side][idx];
    var x0 = V.ball.x, y0 = V.ball.y, dist = Math.sqrt((to.sx - x0) * (to.sx - x0) * 2.6 + (to.sy - y0) * (to.sy - y0));
    if (V.car && from) from.car = false;
    V.car = null;
    V.fl = { side: side, idx: idx, t0: V.t, dur: opts && opts.cross ? 700 + Math.random() * 200 : 170 + dist * 620, cross: opts && opts.cross, x0: x0, y0: y0 };
    var tc = T[side === 0 ? V.m.h : V.m.a].color;
    if (!opts || !opts.cut) { V.pl.push({ x0: x0, y0: y0, x1: to.sx, y1: to.sy, t0: V.t, c: tc }); if (V.pl.length > 4) V.pl.shift(); }
    SFX.pass();
  }
  function choosePass(side, d) {
    var dir = side === 0 ? 1 : -1, ax = side === 0 ? d.sx : 1 - d.sx, tot = 0, ws = [];
    V.dots[side].forEach(function (q, j) {
      var w = 0;
      if (q !== d && q.sx != null && (q.role !== "GK" || (ax < .3 && Math.random() < .3))) {
        var dx = (q.sx - d.sx) * dir, dist = Math.sqrt((q.sx - d.sx) * (q.sx - d.sx) * 2.6 + (q.sy - d.sy) * (q.sy - d.sy));
        if (dist > .07) w = Math.exp(-Math.pow(dist - .22, 2) / .02) * (1 + clamp(dx, -.15, .4) * 4) * (q.run ? 1.6 : 1);
      }
      ws.push(w); tot += w;
    });
    var u = Math.random() * tot;
    for (var j = 0; j < ws.length; j++) { u -= ws[j]; if (u <= 0 && ws[j] > 0) return j; }
    return -1;
  }
  function playFlow() {
    var b = V.ball;
    if (!V.car && !V.fl) {   // olaydan sonra: topa en yakın, top sahibi takımdan biri alır
      var sd = V.poss == null ? (Math.random() < V.pa ? 0 : 1) : V.poss;
      // şut, gol, kurtarış, direk ya da aut sonrası top savunan takıma geçer (kaleci ya da santra)
      if (/^[GSOPBVW]$/.test(V.lastK || "")) sd = 1 - V.lastSide;
      if (V.lastK === "G" || V.lastK === "W") { b.x = b.tx = .5; b.y = b.ty = .5; }
      V.lastK = null;
      var ni = nearest(sd, b.x, b.y, false);
      if (ni >= 0) setCarrier(sd, ni, 350);
      return;
    }
    if (V.fl) {   // top havada / yerde yolda
      var f = V.fl, to = V.dots[f.side][f.idx], p = clamp((V.t - f.t0) / f.dur, 0, 1), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      b.tx = f.x0 + (to.sx - f.x0) * e; b.ty = f.y0 + (to.sy - f.y0) * e; b.k = .6;
      if (p >= 1) {
        V.fl = null;
        if (f.cross && Math.random() < .55) {   // orta: kafayla uzaklaştırılır
          var cl = nearest(1 - f.side, to.sx, to.sy, true);
          if (cl >= 0) { V.poss = 1 - f.side; passTo(1 - f.side, cl, { cut: true }); return; }
        }
        setCarrier(f.side, f.idx);
      }
      return;
    }
    // top ayakta: sür, sonra pas / orta / kaybet
    var c = V.dots[V.car.side][V.car.idx];
    b.tx = c.sx + (V.car.side === 0 ? .012 : -.012); b.ty = c.sy + .008; b.k = .35;
    if (V.t < V.carUntil) return;
    var side = V.car.side, ax = side === 0 ? c.sx : 1 - c.sx, wide = c.sy < .26 || c.sy > .74;
    // top kaybı olasılığı: top sahipliği oranına göre (az topla oynayan daha çok kaybeder)
    var keep = side === 0 ? V.pa : 1 - V.pa, lose = .1 + (1 - keep) * .3 + (ax > .7 ? .08 : 0);
    if (wide && ax > .68 && Math.random() < .45) {   // kanattan orta: ceza sahasındaki en ileri arkadaş
      var tgt = -1, bx = -1;
      V.dots[side].forEach(function (q, j) { var qa = side === 0 ? q.sx : 1 - q.sx; if (q !== c && q.role !== "GK" && q.sy > .3 && q.sy < .7 && qa > bx) { bx = qa; tgt = j; } });
      if (tgt >= 0) { passTo(side, tgt, { cross: true }); return; }
    }
    var j = choosePass(side, c);
    if (j < 0) { V.carUntil = V.t + 200; return; }
    if (Math.random() < lose) {   // araya girme: pas yolunun ortasına en yakın rakip
      var q = V.dots[side][j], mx = (c.sx + q.sx) / 2, my = (c.sy + q.sy) / 2, ic = nearest(1 - side, mx, my, true);
      if (ic >= 0) { V.poss = 1 - side; passTo(1 - side, ic, { cut: true }); V.dots[1 - side][ic].hl = 1; return; }
    }
    passTo(side, j);
  }
  function updateV(dt, now) {
    var b = V.ball, m = V.m;
    V.t += dt;
    if (V.act && V.t > V.actUntil) V.act = false;
    var bi = Math.min(m.bl.length - 1, Math.floor(minAt(m, now) / 5));
    V.pa = bi >= 0 ? m.bl[bi][0] : .5;
    if (V.act) { clearPlay(); }
    else playFlow();
    var ox = b.x, oy = b.y;
    b.x += (b.tx - b.x) * b.k; b.y += (b.ty - b.y) * b.k;
    var sp = Math.sqrt((b.x - ox) * (b.x - ox) * 2.6 + (b.y - oy) * (b.y - oy));
    b.z = (b.z || 0) + (Math.min(1, sp * 14) - (b.z || 0)) * .25;
    if (V.fl && V.fl.cross) { var cp = clamp((V.t - V.fl.t0) / V.fl.dur, 0, 1); b.z = Math.max(b.z, Math.sin(cp * Math.PI) * 1.6); }
    V.trail.push({ x: b.x, y: b.y }); if (V.trail.length > 8) V.trail.shift();
    for (var i = 0; i < 2; i++) V.push[i] += ((V.poss === i ? 1 : 0) - V.push[i]) * .03;
    V.parts.forEach(function (p) { p.vy += .22; p.x += p.vx; p.y += p.vy; p.life -= p.dec; });
    V.parts = V.parts.filter(function (p) { return p.life > 0 && p.y < V.h + 20; });
    if (V.t < V.crowd) {
      var fp = ["#ff3b1f", "#ff7a1c", "#ffb81c", "#ffd23f", "#ffffff", V.crowdCol || "#ff7a1c"];
      for (var sq = 0; sq < 5; sq++) {
        var top = sq % 2 === 0;
        V.sparks.push({ x: Math.random() * V.w, y: top ? 2 : V.h - 2, vx: (Math.random() - .5) * 2.2, vy: top ? 1.2 + Math.random() * 2.6 : -(2 + Math.random() * 3.6), s: 3 + Math.random() * 3, life: 1, dec: .012 + Math.random() * .012, c: fp[Math.floor(Math.random() * fp.length)], r: Math.random() * 6.28, vr: (Math.random() - .5) * .5, up: !top });
      }
    }
    V.sparks.forEach(function (q) { q.x += q.vx + Math.sin(q.life * 14 + q.r) * .6; q.y += q.vy; if (q.up) q.vy += .06; else q.vy += .03; q.r += q.vr; q.life -= q.dec; });
    V.sparks = V.sparks.filter(function (q) { return q.life > 0 && q.y > -10 && q.y < V.h + 10; });
    V.shake *= .9; V.flash *= .92;
    V.dots.forEach(function (ds) { ds.forEach(function (d) { d.hl *= .96; }); });
    moveDots();
  }
  function drawV() {
    var c = V.ctx, w = V.w, h = V.h; if (!c) return;
    c.save();
    if (V.shake > .5) c.translate((Math.random() - .5) * V.shake, (Math.random() - .5) * V.shake);
    if (V.bg) c.drawImage(V.bg, 0, 0, w, h);
    var r = Math.max(5, w * .016);
    (V.pl || []).forEach(function (pl) {   // son paslar: silik kesikli çizgiler
      var ag = (V.t - pl.t0) / 1700; if (ag >= 1) return;
      c.save(); c.globalAlpha = (1 - ag) * .45; c.strokeStyle = pl.c; c.lineWidth = 1.6; c.setLineDash([4, 5]);
      c.beginPath(); c.moveTo(pl.x0 * w, pl.y0 * h); c.lineTo(pl.x1 * w, pl.y1 * h); c.stroke(); c.restore();
    });
    V.shots.forEach(function (sh) {
      var ag = (V.t - sh.t0) / 1100; if (ag >= 1) return;
      c.save(); c.globalAlpha = (1 - ag) * .9; c.strokeStyle = sh.c; c.lineWidth = sh.w; c.lineCap = "round"; c.shadowColor = sh.c; c.shadowBlur = 10;
      c.beginPath(); c.moveTo(sh.x0 * w, sh.y0 * h); c.lineTo(sh.x0 * w + (sh.x1 - sh.x0) * w * Math.min(1, ag * 10 + .1), sh.y0 * h + (sh.y1 - sh.y0) * h * Math.min(1, ag * 10 + .1)); c.stroke(); c.restore();
    });
    for (var i = 0; i < 2; i++) {
      var ti = i === 0 ? V.m.h : V.m.a, col = T[ti].color;
      V.dots[i].forEach(function (d, j) {
        var nx = d.sx == null ? .5 : d.sx, ny = d.sy;
        if (d.hl > .05) { c.beginPath(); c.arc(nx * w, ny * h, r + 6 * d.hl, 0, 6.283); c.strokeStyle = "rgba(255,255,255," + d.hl + ")"; c.lineWidth = 3; c.stroke(); }
        var fi = faceImg(d.slug), rr = fi ? r * 1.75 : r;
        c.beginPath(); c.arc(nx * w, ny * h, rr, 0, 6.283);
        c.fillStyle = d.role === "GK" ? "#f4f4f4" : col; c.fill();
        if (fi) {
          c.save(); c.beginPath(); c.arc(nx * w, ny * h, rr - 1.2, 0, 6.283); c.clip();
          c.drawImage(fi, nx * w - rr, ny * h - rr, rr * 2, rr * 2); c.restore();
        }
        c.lineWidth = fi ? 2.2 : 2; c.strokeStyle = d.role === "GK" ? (fi ? "#f4f4f4" : col) : (fi ? col : "rgba(0,0,0,.45)"); c.beginPath(); c.arc(nx * w, ny * h, rr, 0, 6.283); c.stroke();
      });
    }
    var b = V.ball;
    V.trail.forEach(function (t, q) { c.beginPath(); c.arc(t.x * w, t.y * h, r * .5 * (q / V.trail.length), 0, 6.283); c.fillStyle = "rgba(255,255,255," + (q / V.trail.length * .5) + ")"; c.fill(); });
    var bz = b.z || 0;
    c.beginPath(); c.ellipse(b.x * w + 1 + bz * 7, b.y * h + 2 + bz * 10, r * .7 * (1 - bz * .15), r * .45 * (1 - bz * .15), 0, 0, 6.283); c.fillStyle = "rgba(0,0,0," + (.38 - bz * .18) + ")"; c.fill();
    c.beginPath(); c.arc(b.x * w, b.y * h - bz * 9, r * .7 * (1 + bz * .55), 0, 6.283); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#111"; c.stroke();
    V.parts.forEach(function (p) { c.globalAlpha = Math.max(0, p.life); c.fillStyle = p.c; c.fillRect(p.x, p.y, p.s, p.s); });
    c.globalAlpha = 1;
    if (V.edge) {
      var eg = (V.t - V.edge.t0) / 900;
      if (eg >= 1) V.edge = null;
      else { c.save(); c.globalAlpha = (1 - eg) * .8; c.strokeStyle = V.edge.c; c.lineWidth = 10; c.shadowColor = V.edge.c; c.shadowBlur = 24; c.strokeRect(3, 3, w - 6, h - 6); c.restore(); }
    }
    V.sparks.forEach(function (q) {
      c.save(); c.globalAlpha = Math.min(1, q.life * 1.6); c.translate(q.x, q.y); c.rotate(q.r); c.fillStyle = q.c;
      if (q.up) { c.shadowColor = q.c; c.shadowBlur = 8; c.beginPath(); c.arc(0, 0, q.s * .45, 0, 6.283); c.fill(); } else c.fillRect(-q.s / 2, -q.s / 4, q.s, q.s / 2);
      c.restore();
    });
    c.globalAlpha = 1;
    if (V.flash > .02) { c.fillStyle = "rgba(255,255,255," + V.flash + ")"; c.fillRect(0, 0, w, h); }
    if (V.card) {
      var ag = (V.t - V.card.t0) / 1800;
      if (ag >= 1) V.card = null;
      else {
        c.save(); c.globalAlpha = ag > .8 ? (1 - ag) / .2 : 1; c.translate(w / 2, h * .27); c.rotate(-.12 + ag * .1);
        c.fillStyle = V.card.c; c.fillRect(-w * .05, -h * .13, w * .1, h * .26);
        c.restore();
      }
    }
    var bn = V.banner;
    if (bn) {
      var age = (V.t - bn.t0) / bn.d;
      if (age >= 1) V.banner = null;
      else {
        var pop = age < .15 ? 1.5 - age / .15 * .5 : 1, al = age > .75 ? (1 - age) / .25 : 1;
        c.save(); c.globalAlpha = al; c.translate(w / 2, h / 2); c.scale(pop, pop); c.textAlign = "center"; c.lineJoin = "round";
        var fs = bn.big ? w * .17 : w * .075;
        c.font = "800 " + fs + "px 'Barlow Condensed',Arial Narrow,sans-serif";
        c.lineWidth = fs * .14; c.strokeStyle = "rgba(0,0,0,.7)"; c.strokeText(bn.t, 0, fs * .3);
        c.fillStyle = bn.c; c.fillText(bn.t, 0, fs * .3);
        if (bn.sub) { c.font = "700 " + w * .055 + "px 'Barlow Condensed',Arial Narrow,sans-serif"; c.lineWidth = 5; c.strokeText(bn.sub, 0, fs * .3 + w * .07); c.fillStyle = "#fff"; c.fillText(bn.sub, 0, fs * .3 + w * .07); }
        c.restore();
      }
    }
    c.restore();
  }

  /* ---------- ana döngü ---------- */
  var preTick = 0, soundTick = -1, gapKey = -1;
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    if (!L || !App.st || !$("#app")) return;
    var now = App.now();
    if (((ts / 400) | 0) !== soundTick) { soundTick = (ts / 400) | 0; soundBanner(); tryIntro(); }
    var last = L.matches.length - 1;
    var slot = L.matchMs + L.gapMs;

    if (now < L.startAt) { drawPre(now); return; }
    if (!preDone) { preDone = true; if (window.SFX) { window.SFX.music(false); window.SFX.ambience(true); }
      try { fetch("/img/champion.mp4", { cache: "force-cache" }).catch(function () { /* */ }); } catch (xw) { /* */ } $("#pre").innerHTML = ""; $("#mt").style.display = ""; }

    // hangi maçtayız: başlama saati geçmiş son maç (ikinci yarı transferden sonra yeniden zamanlanabildiği için saate göre)
    var idx = 0;
    for (var qi = 0; qi < L.matches.length; qi++) if (L.matches[qi].s <= now && !L.matches[qi].hid) idx = qi;
    if (L.matches[last] && now >= mEnd(L.matches[last]) + L.gapMs) idx = last + 1;
    if (idx > last) idx = (L.matches[last] && L.matches[last].pk && now < L.endAt) ? last : last + 1;   // penaltılar sürerken maç ekranında kal
    if (now >= L.endAt + 1200) idx = last + 1; // son maçtan sonra aradaki boşluk yok, doğrudan şampiyon

    if (idx <= last) {
      if (idx !== curIdx) { curIdx = idx; $("#mt").style.display = ""; $("#gap").style.display = "none"; gapKey = -1; setMatch(idx, now); }
      var m = L.matches[idx], el = now - m.s, over = el >= dur(m), min = minAt(m, now);
      var dt = Math.min(50, V.last ? ts - V.last : 16); V.last = ts;
      // olayları ateşle
      var jump = false;
      while (V.ei < m.ev.length && m.ev[V.ei][0] <= min) {
        var e = m.ev[V.ei++];
        processEvent(e, min - e[0] > (e[1] === "G" ? 8 : 2.5));
        jump = true;
      }
      if (!V.half && min >= 45) { V.half = true; feedAdd(45, "Devre arası", "m"); banner("DEVRE ARASI", null, "#9fb3ff", 1400, false); SFX.longWhistle(); SFX.say("Devre arası"); }
      if (!V.st && min >= 90 && m.st) {   // 4. hakem uzatma tabelasını kaldırır
        V.st = true; feedAdd(90, "4. hakem: +" + m.st + " dakika uzatma", "m"); banner("+" + m.st, "Uzatma dakikaları", "#7CFF9B", 1600, true, 2); SFX.whistle(1, .2);
      }
      if (m.et && !V.etOn && min >= 90 + (m.st || 0)) {   // final berabere: 2x15 uzatma
        V.etOn = true; feedAdd(90, "Normal süre berabere bitti, 2x15 dakika uzatma oynanacak!", "g"); banner("UZATMA", "2 x 15 dakika", "#ffd23f", 2200, true, 3); SFX.longWhistle(); SFX.say("Uzatmalara gidiyoruz!");
      }
      if (m.et && V.etOn && !V.etHalf && min >= 105 + (m.st || 0)) { V.etHalf = true; feedAdd(105, "Uzatmanın ilk yarısı bitti", "m"); banner("UZATMA DEVRE ARASI", null, "#9fb3ff", 1300, false); SFX.whistle(2, .3); }
      if (!V.full && min >= DUR(m)) {
        V.full = true; var sc = m.sc;
        feedAdd(90, "Maç sona erdi: " + T[m.h].name + " " + sc[0] + " – " + sc[1] + " " + T[m.a].name, "g");
        if (m.pen && m.pk) {
          // penaltılar aşağıda atış atış oynanır
          feedAdd(90, "Berabere bitti, penaltılara gidiliyor!", "g");
          banner("PENALTILAR", null, "#ffd23f", 2200, false);
          V.pk = 0; V.ps = [0, 0]; V.pkDone = false;
        } else if (m.pen) {
          feedAdd(90, "Penaltılar: " + T[m.h].name + " " + m.pen[0] + " – " + m.pen[1] + " " + T[m.a].name, "g");
          banner("PENALTILAR " + m.pen[0] + " – " + m.pen[1], null, "#ffd23f", 2600, false);
          $("#sc").textContent = sc[0] + " – " + sc[1] + " (" + m.pen[0] + "–" + m.pen[1] + ")";
        } else banner(m.final ? "FİNAL BİTTİ" : m.sf ? "YARI FİNAL BİTTİ" : "MAÇ SONU", null, "#ffd23f", 1800, false);
        // 3 ve üzeri farkla yenilen biri varsa, sıradaki maça geçiş arasında özel ses çalar (bitiş düdüğü çalmaz)
        var big = Math.abs(sc[0] - sc[1]) >= 3 && idx < last && el < dur(m) + 2500;
        if (!big) SFX.longWhistle();
        if (big) SFX.hush();   // gol sesi / spiker sürüyorsa kes, özel klip temiz çalsın
        if (!(big && SFX.clip("doktor", 1))) SFX.say("Maç bitti");
        panelAt = 0;
        if (!m.final) {
          var wsd = sc[0] > sc[1] ? 0 : sc[1] > sc[0] ? 1 : -1;
          // dev avcısı: kadro gücü 10+ düşük olan kazandı
          if (wsd >= 0) {
            var wt = wsd === 0 ? m.h : m.a, lt = wsd === 0 ? m.a : m.h, gap2 = teamOvr(lt, m) - teamOvr(wt, m);
            if (gap2 >= 10) later(2200, function () { feedAdd(minLab(m, DUR(m) - .01), "DEV AVCISI! " + T[wt].name + ", kendinden " + Math.round(gap2) + " güç fazlası olan " + T[lt].name + " takımını devirdi!", "g"); banner("DEV AVCISI!", T[wt].name + " devi devirdi", "#7CFF9B", 2600, true, 3); SFX.cheer(.9); });
          }
          // seri bitti: 3+ maçlık galibiyet serisi bu maçta sona erdiyse
          [m.h, m.a].forEach(function (ti2, sd2) {
            if (wsd === sd2) return;
            var before = streakOf(ti2, Infinity, idx - 1).w;
            if (before >= 3) later(wsd >= 0 && teamOvr(wsd === 0 ? m.a : m.h, m) - teamOvr(wsd === 0 ? m.h : m.a, m) >= 10 ? 5000 : 2400, function () { feedAdd(minLab(m, DUR(m) - .01), T[ti2].name + " takımının " + before + " maçlık galibiyet serisi sona erdi", "m"); banner("SERİ BİTTİ", T[ti2].name + " · " + before + " maçlık seri", "#ff9f5a", 2200, false, 2); });
          });
        }
      }
      // penaltı atışları: maç bittikten sonra sırayla, herkes aynı anda görür
      if (over && m.pk && V.full && V.pk != null) {
        var pel = el - dur(m) - (L.penLead || 2500), pst = L.penStep || 1800;
        while (pel >= 0 && V.pk < m.pk.length && V.pk <= Math.floor(pel / pst)) {
          penKick(m, m.pk[V.pk], V.pk, pel - V.pk * pst > 2500);
          V.pk++;
        }
        if (V.pk >= m.pk.length && !V.pkDone && pel >= (m.pk.length - 1) * pst + 900) {
          V.pkDone = true;
          var pw = V.ps[0] > V.ps[1] ? m.h : m.a;
          feedAdd(90, "Penaltılar: " + T[m.h].name + " " + V.ps[0] + " – " + V.ps[1] + " " + T[m.a].name + " · " + T[pw].name + " kazandı", "g");
          banner(T[pw].name.toUpperCase() + " KAZANDI", "Penaltılar " + V.ps[0] + " – " + V.ps[1], T[pw].color, 3000, true, 3);
          SFX.longWhistle(); SFX.cheer(1.2);
        }
      }
      $("#clk").textContent = over ? (m.pk && !V.pkDone ? "Penaltılar" : "Maç sonu") : minLab(m, min) + "'" + (m.et && V.etOn ? " · uz." : "");
      var nx = $("#nx");
      if (over && idx < last) {
        var nm = L.matches[idx + 1];
        nx.textContent = (nm.final ? "FİNAL: " : nm.sf ? "YARI FİNAL: " : "Sıradaki: ") + T[nm.h].name + " – " + T[nm.a].name + " (" + Math.max(0, Math.ceil((nm.s - now) / 1000)) + " sn)";
      } else if (!over && idx < last) nx.textContent = mineTxt(idx);
      else if (idx === last) nx.textContent = over ? (m.pk && !V.pkDone ? "Penaltı atışları" : "Son maç bitti, şampiyon açıklanıyor…") : "Son maç · " + mineTxt(idx);
      // maçlar arası 10 saniye: simülasyon yerine sıradaki maç bilgisi
      if (over && idx < last) {
        var nm2 = L.matches[idx + 1], secs = Math.max(0, Math.ceil((nm2.s - now) / 1000)), gp = $("#gap");
        if (gp.style.display === "none") { $("#mt").style.display = "none"; gp.style.display = ""; }
        if (gapKey !== secs + ":" + idx) {
          gapKey = secs + ":" + idx;
          if (nm2.hid && L.tw && now >= L.tw - 1000 - L.gapMs) {
            gp.innerHTML = '<div class="card draw"><div class="mut">İlk yarı bitti</div><div class="gno">DEVRE ARASI</div><div class="mut" style="margin-top:6px">Transfer penceresi açılıyor…</div></div>';
            drawPanel(false); return;
          }
          gp.innerHTML = '<div class="card draw"><div class="mut">' + (nm2.final ? (L.matches.some(function (x) { return x.sf; }) ? "Yarı finallerin kazananları" : "1. ve 2. eşit puanda bitirdi") : nm2.sf ? "Lig bitti, ilk 4 eleme oynar" : "Sıradaki maç") + '</div><div class="gno">' + (nm2.final ? "FİNAL" : nm2.sf ? "YARI FİNAL" : (idx + 2) + " / " + L.matches.filter(function (x) { return !x.final && !x.sf; }).length) + '</div>' +
            '<div class="nm"><span style="color:' + T[nm2.h].color + '">' + esc(T[nm2.h].name) + '</span> – <span style="color:' + T[nm2.a].color + '">' + esc(T[nm2.a].name) + '</span></div>' +
            (secs >= 120 ? '<div class="gcd gcl">' + (App.fmtLong ? App.fmtLong(secs * 1000) : secs) + '</div><div class="mut">' + (App.plWhen ? App.plWhen(nm2.s) : "") + "</div>" : '<div class="gcd">' + secs + "</div>") + '<div class="mut" style="margin-top:6px">Önceki maç: ' + esc(T[m.h].name) + " " + m.sc[0] + " – " + m.sc[1] + " " + esc(T[m.a].name) + "</div></div>";
        }
        drawPanel(false);
        return;
      }
      updateV(dt, now); drawV();
      drawPanel(false);
      return;
    }

    // maçlar bitti
    $("#clk").textContent = "Maçlar bitti";
    if (V) { var dt2 = Math.min(50, ts - (V.last || ts)); V.last = ts; updateV(dt2, now); drawV(); }
    // final varsa sunucu onu lig bitince gönderir; o gelene kadar (L.endAt) şampiyon ilan edilmez
    if (now < L.endAt || now < L.champAt) { $("#nx").textContent = "Şampiyon açıklanıyor…"; drawPanel(false); if (now < L.endAt && App.sync && (!frame.sy || ts - frame.sy > 3000)) { frame.sy = ts; App.sync(); } return; }
    if (now < L.champAt + L.champMs) {
      if (!celeb) startCelebration(now);
      return;
    }
    if (celeb) { stopCelebration(); }
    if (!finalShown) showFinal();
    drawPanel(false);
  }

  function soundBanner() {
    var u = $("#unl"); if (!u) return;
    var need = SFX.isSound() && !SFX.running();
    if (need && !u.firstChild) {
      u.innerHTML = '<button class="wide" id="unb" style="margin:6px 0 10px">🔊 Sesi açmak için dokun</button>';
      $("#unb").onclick = function () { SFX.unlock(); u.innerHTML = ""; };
    } else if (!need && u.firstChild) u.innerHTML = "";
  }
  // kadro açılış töreni: zayıftan güçlüye, her kadroda oyuncular güçsüzden yıldıza doğru açılır
  var rvKey = null;
  function revealHTML(k) {
    var order = T.map(function (t, i) { return i; }).sort(function (a, b) { return App.sqPower(T[a].squad) - App.sqPower(T[b].squad) || a - b; });
    var ti = order[k], t = T[ti], sq = t.squad, F = D.FORMATIONS[sq.formation], per = L.rvPer || 3000;
    var list = sq.slots.map(function (pid, i) { return { p: D.PLAYERS[pid], lab: F.slots[i].lab }; }).filter(function (x) { return x.p; });
    var byOvr = list.slice().sort(function (a, b) { return a.p.ovr - b.p.ovr; }), star = byOvr[byOvr.length - 1];
    var step = (per * 0.62) / Math.max(1, list.length);
    var cells = list.map(function (x) {
      var r = byOvr.indexOf(x), dl = Math.round(120 + r * step);
      return '<div class="rvc t-' + App.tier(x.p.ovr) + (x === star ? " star" : "") + '" style="animation-delay:' + dl + 'ms">' + App.avatar(x.p) + "<b>" + esc(App.short(x.p.name)) + "</b><small>" + esc(x.lab) + " · " + x.p.ovr + "</small></div>";
    }).join("");
    return '<div class="card rv" style="--tc:' + t.color + '"><div class="mut">Kadro açılışı · ' + (k + 1) + "/" + T.length + '</div>' +
      '<div class="rvh">' + App.avatar({ name: t.name, id: ti + 3 }) + "<b>" + esc(t.name) + '</b><span class="rvo" style="animation-delay:' + Math.round(per * .7) + 'ms">' + App.sqPower(sq).toFixed(1) + "</span></div>" +
      '<div class="mut" style="margin:2px 0 8px">' + esc(sq.formation) + "</div><div class=\"rvg\">" + cells + "</div>" +
      (star ? '<div class="rvs" style="animation-delay:' + Math.round(per * .75) + 'ms">⭐ Yıldız: ' + esc(star.p.name) + " (" + star.p.ovr + ")</div>" : "") + "</div>";
  }
  function drawPre(now) {
    var pre = $("#pre"); if (!pre) return;
    if (L.rvAt && L.rvPer && now < L.rvAt + T.length * L.rvPer) {
      var k = Math.max(0, Math.floor((now - L.rvAt) / L.rvPer));
      if (rvKey !== k || !pre.firstChild) { rvKey = k; pre.innerHTML = revealHTML(k); if (k === T.length - 1) SFX.whistle(1, .2); else try { SFX.pass(); } catch (x) { /* */ } }
      $("#mt").style.display = "none"; drawPanel(false); return;
    }
    rvKey = null;
    var left = Math.max(0, Math.ceil((L.startAt - now) / 1000));
    if (!pre.firstChild || now - preTick > 90) {
      preTick = now;
      var names = T.map(function (t) { return t.name; });
      var show = left <= 3 ? "" : names[Math.floor(now / 90) % names.length];
      var first = L.matches[0];
      pre.innerHTML = '<div class="card draw"><div class="mut">Fikstür çekiliyor</div><div class="nm">' + (left <= 3 && first ? esc(T[first.h].name) + " – " + esc(T[first.a].name) : esc(show)) + '</div>' +
        '<div class="mut" style="margin-top:8px">' + (left <= 3 ? "İlk maç" : "Maçlar") + " " + left + " saniye sonra başlıyor</div>" +
        '<div class="mut" style="margin-top:10px">' + T.length + " menajer, herkes herkesle iç saha ve dış saha: kişi başı " + 2 * (T.length - 1) + " maç, toplam " + L.matches.length + " maç</div></div>";
    }
    $("#mt").style.display = "none";
    drawPanel(false);
  }

  /* ---------- final ve şölen ---------- */
  function finalWinner() {
    var f = L.matches[L.matches.length - 1]; if (!f || !f.final) return -1;
    var a = f.pen ? f.pen[0] : f.sc[0], b = f.pen ? f.pen[1] : f.sc[1];
    return a > b ? f.h : f.a;
  }
  function champion() {
    var s = standings(0, true), fw = finalWinner();
    if (fw >= 0) for (var i = 0; i < s.length; i++) if (s[i].i === fw) return s[i];
    return s[0];
  }
  function showFinal() {
    finalShown = true;
    var w = champion(), fm = L.matches[L.matches.length - 1];
    var el = $("#fin"); if (!el) return;
    var ft = fm.final ? '<div class="mut" style="margin-top:4px">Final: ' + esc(T[fm.h].name) + " " + fm.sc[0] + " – " + fm.sc[1] + " " + esc(T[fm.a].name) + (fm.pen ? " (penaltılar " + fm.pen[0] + " – " + fm.pen[1] + ")" : "") + "</div>" : "";
    el.innerHTML = '<div class="card final"><div class="mut">Şampiyon</div><div class="big">' + esc(w.name) + '</div><div class="mut">' + w.p + " puan · " + w.g + " galibiyet · " + w.b + " beraberlik · " + w.m + " mağlubiyet</div>" + ft +
      '<button class="wide" id="nr" style="margin-top:14px">Yeni oda kur</button></div>';
    $("#nr").onclick = function () { App.act({ type: "leave" }).then(function () { App.leave(); }); };
    $("#mt").style.display = "none";
    tabNow = "table"; drawTabs(); drawPanel(true);
  }
  function stopCelebration() { if (celeb && celeb.el) celeb.el.remove(); celeb = null; }
  var CUPSVG = '<svg class="cup" viewBox="0 0 64 72" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1a8"/><stop offset=".45" stop-color="#ffd43b"/><stop offset="1" stop-color="#c88a00"/></linearGradient></defs><path d="M16 6h32v18c0 11-7 19-16 19S16 35 16 24z" fill="url(#cg)"/><path d="M16 11H6c0 12 4 19 12 21M48 11h10c0 12-4 19-12 21" fill="none" stroke="url(#cg)" stroke-width="4" stroke-linecap="round"/><rect x="28" y="42" width="8" height="12" fill="url(#cg)"/><path d="M20 54h24l3 8H17z" fill="url(#cg)"/><rect x="14" y="62" width="36" height="7" rx="2" fill="#a56f00"/><path d="M23 12c0 8 3 16 9 19" fill="none" stroke="#fff8d0" stroke-opacity=".7" stroke-width="2.5" stroke-linecap="round"/></svg>';
  function startCelebration(now) {
    var w = champion();
    var el = document.createElement("div"); el.className = "over champ";
    el.innerHTML = '<div class="ctop"><div class="ct1">ŞAMPİYON</div><div class="ct2">' + CUPSVG + '<span>' + esc(w.name) + "</span></div></div>" +
      '<video class="cvid" src="/img/champion.mp4" poster="/img/champion-poster.jpg" muted autoplay playsinline webkit-playsinline preload="auto"></video>';
    document.body.appendChild(el);
    var vd = el.querySelector("video"); if (vd) { vd.muted = true; try { var pr = vd.play(); if (pr && pr.catch) pr.catch(function () { /* */ }); } catch (x0) { /* */ } }
    celeb = { el: el, t0: L.champAt };
    SFX.ambience(false);
    if (SFX.champMusic(L.champMs / 1000)) { SFX.pop(); } else { SFX.fanfare(); SFX.longWhistle(); SFX.say(w.name + " şampiyon oldu!"); }
    try { if (navigator.vibrate) navigator.vibrate([100, 60, 100, 60, 300]); } catch (x) { /* */ }
  }
  function newConf(W, H, init) {
    var cols = ["#ffd23f", "#ffe58a", "#c9d3e6", "#ffffff", "#7aa7ff", "#ffb703"];
    return { x: Math.random() * W, y: init ? Math.random() * -H : -10, vx: (Math.random() - .5) * 1.4, vy: 2 + Math.random() * 3, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: cols[Math.floor(Math.random() * cols.length)], s: 5 + Math.random() * 6 };
  }
  function fireCannon(C, fromLeft) {
    var cols = ["#ffd23f", "#ffe58a", "#d9e1f2", "#ffffff", "#7aa7ff"];
    for (var q = 0; q < 110; q++) {
      var th = .2 + Math.random() * .55, sp = 11 + Math.random() * 12;
      C.cannon.push({ x: fromLeft ? 0 : C.W, y: C.H * .95, vx: Math.sin(th) * sp * (fromLeft ? 1 : -1), vy: -Math.cos(th) * sp, r: Math.random() * 6, vr: (Math.random() - .5) * .5, c: cols[Math.floor(Math.random() * cols.length)], w: 4 + Math.random() * 6, h: 2 + Math.random() * 3, life: 1 });
    }
  }
  function celebLoop() {
    if (!celeb) return;
    var C = celeb, c = C.c, W = C.W, H = C.H, t = (App.now() - C.t0) / 1000;
    if (t > 10.2) return;
    var ft = "'Barlow Condensed',Arial Narrow,sans-serif";
    // gece göğü ve stadyum
    var g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#03061a"); g.addColorStop(.5, "#0a1544"); g.addColorStop(1, "#04070f");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (champImgOk) { // istersen /img/champion.jpg dosyası koy, arka planda görünür
      var ir = Math.max(W / champImg.width, H / champImg.height);
      c.globalAlpha = .55; c.drawImage(champImg, (W - champImg.width * ir) / 2, (H - champImg.height * ir) / 2, champImg.width * ir, champImg.height * ir); c.globalAlpha = 1;
      c.fillStyle = "rgba(2,5,20,.35)"; c.fillRect(0, 0, W, H);
    }
    // seyirci tribünü
    c.fillStyle = "#070c24"; c.fillRect(0, H * .02, W, H * .46);
    C.crowd.forEach(function (d) {
      var fl = d.sh && Math.sin(t * d.f * 3 + d.p) > .93;
      c.fillStyle = fl ? "#ffffff" : "#1a2552"; c.beginPath(); c.arc(d.x, d.y, fl ? d.s * 1.6 : d.s, 0, 6.283); c.fill();
      if (fl) { c.globalAlpha = .35; c.fillStyle = "#cfe0ff"; c.beginPath(); c.arc(d.x, d.y, d.s * 4, 0, 6.283); c.fill(); c.globalAlpha = 1; }
    });
    // saha zemini (perspektifli çizgiler)
    var py = H * .46, pg = c.createLinearGradient(0, py, 0, H); pg.addColorStop(0, "#0f5a2a"); pg.addColorStop(1, "#0b3d1d");
    c.fillStyle = pg; c.fillRect(0, py, W, H - py);
    for (var k = -6; k <= 6; k++) {
      c.fillStyle = k % 2 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.06)";
      c.beginPath(); c.moveTo(W / 2 + k * W * .03, py); c.lineTo(W / 2 + (k + 1) * W * .03, py); c.lineTo(W / 2 + (k + 1) * W * .35, H); c.lineTo(W / 2 + k * W * .35, H); c.closePath(); c.fill();
    }
    // stadyum ışıkları ve hüzmeler
    for (var b = 0; b < 4; b++) {
      var lx = W * (.1 + b * .27), sway = Math.sin(t * .9 + b * 1.6) * .22;
      c.save(); c.translate(lx, H * .02); c.rotate(sway + (b < 2 ? -.15 : .15));
      var lg = c.createLinearGradient(0, 0, 0, H * .95); lg.addColorStop(0, "rgba(255,244,200,.5)"); lg.addColorStop(1, "rgba(255,244,200,0)");
      c.fillStyle = lg; c.beginPath(); c.moveTo(-8, 0); c.lineTo(8, 0); c.lineTo(110, H * .95); c.lineTo(-110, H * .95); c.closePath(); c.fill(); c.restore();
      c.fillStyle = "#fffbe6"; c.beginPath(); c.arc(lx, H * .02, 9, 0, 6.283); c.fill();
    }
    // havai fişek
    if (t > C.nextFw && t < 9.3) {
      C.nextFw = t + .35 + Math.random() * .4;
      var fx = W * (.12 + Math.random() * .76), fy = H * (.08 + Math.random() * .3), col = ["#ffd23f", "#ffffff", "#7aa7ff", "#ffb703", "#d9e1f2"][Math.floor(Math.random() * 5)];
      for (var q = 0; q < 70; q++) { var an = Math.random() * 6.283, sp = 1 + Math.random() * 5.5; C.fw.push({ x: fx, y: fy, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, life: 1, c: col }); }
      SFX.pop();
    }
    C.fw.forEach(function (p) { p.vy += .05; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.life -= .011; c.globalAlpha = Math.max(0, p.life); c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, 2.4, 0, 6.283); c.fill(); });
    C.fw = C.fw.filter(function (p) { return p.life > 0; });
    c.globalAlpha = 1;
    // konfeti topları
    if (!C.shots.a && t > .4) { C.shots.a = 1; fireCannon(C, true); fireCannon(C, false); }
    if (!C.shots.b && t > 4.5) { C.shots.b = 1; fireCannon(C, true); fireCannon(C, false); }
    // podyum ve kupa
    var cx = W / 2, cy = H * .5, s = Math.min(W, H) / 560, bob = Math.sin(t * 2) * 4;
    var gl = c.createRadialGradient(cx, cy, 10, cx, cy, Math.min(W, H) * .6); gl.addColorStop(0, "rgba(255,214,90,.5)"); gl.addColorStop(1, "rgba(255,214,90,0)");
    c.fillStyle = gl; c.fillRect(0, 0, W, H);
    c.fillStyle = "#1b2a66"; c.fillRect(cx - 120 * s * 1.3, H * .735, 240 * s * 1.3, H * .045);
    c.fillStyle = "#2a3c8a"; c.fillRect(cx - 150 * s * 1.3, H * .78, 300 * s * 1.3, H * .05);
    c.fillStyle = "rgba(255,214,90,.9)"; c.fillRect(cx - 120 * s * 1.3, H * .735, 240 * s * 1.3, 3);
    c.save(); c.translate(cx, cy + bob - 30 * s); c.scale(s * 1.3, s * 1.3);
    var gd = c.createLinearGradient(-70, 0, 70, 0); gd.addColorStop(0, "#b8860b"); gd.addColorStop(.35, "#ffe27a"); gd.addColorStop(.6, "#ffd23f"); gd.addColorStop(1, "#9c6b00");
    c.fillStyle = gd; c.strokeStyle = "#7a5200"; c.lineWidth = 3;
    c.beginPath(); c.moveTo(-70, -110); c.lineTo(70, -110); c.bezierCurveTo(72, -30, 40, 10, 14, 24); c.lineTo(14, 56); c.lineTo(-14, 56); c.lineTo(-14, 24); c.bezierCurveTo(-40, 10, -72, -30, -70, -110); c.closePath(); c.fill(); c.stroke();
    c.lineWidth = 12; c.strokeStyle = "#e0b02a"; c.beginPath(); c.moveTo(-70, -95); c.bezierCurveTo(-130, -95, -120, -20, -52, -22); c.stroke();
    c.beginPath(); c.moveTo(70, -95); c.bezierCurveTo(130, -95, 120, -20, 52, -22); c.stroke();
    c.fillStyle = gd; c.lineWidth = 3; c.strokeStyle = "#7a5200";
    c.fillRect(-46, 56, 92, 18); c.strokeRect(-46, 56, 92, 18); c.fillRect(-62, 74, 124, 24); c.strokeRect(-62, 74, 124, 24);
    c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.ellipse(-30, -70, 8, 34, .1, 0, 6.283); c.fill();
    c.fillStyle = "#7a5200"; c.font = "800 34px " + ft; c.textAlign = "center"; c.fillText("★", 0, -52);
    c.restore();
    // şampiyon şeridi ve isim
    c.textAlign = "center";
    var pop = clamp(t * 2, 0, 1); c.globalAlpha = pop;
    var rb = H * .075;
    c.fillStyle = "rgba(255,210,63,.95)"; c.fillRect(0, H * .06, W, rb);
    c.fillStyle = "#1a1500"; c.font = "800 " + Math.round(rb * .8) + "px " + ft; c.fillText("ŞAMPİYON", W / 2, H * .06 + rb * .78);
    var nm = C.w.name.toUpperCase(), fsz = Math.round(Math.min(W * .17, H * .11)); c.font = "800 " + fsz + "px " + ft;
    while (c.measureText(nm).width > W * .9 && fsz > 20) { fsz -= 2; c.font = "800 " + fsz + "px " + ft; }
    c.shadowColor = "#ffd23f"; c.shadowBlur = 28 + Math.sin(t * 4) * 10; c.fillStyle = "#fff"; c.fillText(nm, W / 2, H * .9); c.shadowBlur = 0;
    c.fillStyle = "#cfd9ff"; c.font = "700 " + Math.round(fsz * .3) + "px " + ft;
    c.fillText(C.w.p + " puan · " + C.w.g + " galibiyet · " + C.w.b + " beraberlik · " + C.w.m + " mağlubiyet", W / 2, H * .95);
    c.globalAlpha = 1;
    // konfeti yağmuru
    C.conf.forEach(function (p, i) {
      p.x += p.vx + Math.sin(t * 3 + i) * .6; p.y += p.vy; p.r += p.vr;
      if (p.y > H + 20) C.conf[i] = newConf(W, H, false);
      c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); c.restore();
    });
    // konfeti topları
    C.cannon.forEach(function (p) {
      p.vy += .28; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= .004;
      c.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); c.restore();
    });
    C.cannon = C.cannon.filter(function (p) { return p.life > 0 && p.y < H + 30; });
    c.globalAlpha = 1;
    requestAnimationFrame(celebLoop);
  }
})();
