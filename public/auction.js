/* Açık artırma ile kadro kurma ekranı. Sunucu durumu App.st.auction içinde gelir.
   İhale türleri: std (standart), sealed (kapalı teklif), single (tek teklif). */
(function () {
  "use strict";
  var D = window.CL, App = window.App, $ = App.$, esc = App.esc, act = App.act, C = App.coin;
  var timer = 0, myBid = 0, bidKey = "", passAt = 0, teamSel = null, rollIdx = 0, lastTurnMine = "";
  var TYPE = { std: "Standart", sealed: "Kapalı teklif", single: "Tek teklif" };

  function pl(pid) { return App.st.players.filter(function (p) { return p.id === pid; })[0]; }
  function pname(pid) { var p = pl(pid); return p ? p.name : "?"; }
  function me() { return App.st.you; }
  function secs(ms) { return Math.max(0, Math.ceil(ms / 1000)); }
  function ovrCoach(c) { return Math.round((c.atk + c.def + c.mid + c.pres + c.tact + c.mot + c.disc) / 7); }
  function entity(kind, id) { return kind === "coach" ? D.COACHES[id] : D.PLAYERS[id]; }
  function statsLine(kind, e) {
    if (kind === "coach") return "HÜC <b>" + e.atk + "</b> SAV <b>" + e.def + "</b> ORT <b>" + e.mid + "</b> PRES <b>" + e.pres + "</b> TAK <b>" + e.tact + "</b> MOT <b>" + e.mot + "</b> DİS <b>" + e.disc + "</b>";
    return App.statsHTML(e);
  }
  function subLine(kind, e) { return kind === "coach" ? esc(e.note) : App.tagsOf(e); }
  function roleName(a, rd) { return rd.kind === "coach" ? "Teknik direktör" : D.FORMATIONS[a.formation].slots[rd.idx].labLong; }

  /* ---------- iskelet ---------- */
  App.renderAuction = function () {
    document.body.classList.remove("home");
    teamSel = me(); myBid = 0; bidKey = ""; passAt = 0; rollIdx = 0; lastTurnMine = "";
    App.app.innerHTML = '<div style="margin:0 0 8px"><button class="sec sm" id="alv">Odadan çık</button></div><div id="au"></div>';
    App.bindLeave($("#alv"));
    App.auctionUpdate();
    clearInterval(timer);
    timer = setInterval(tickUI, 120);
  };
  var fxIdx = null;
  App.auctionStop = function () { clearInterval(timer); timer = 0; fxIdx = null; };

  // alım efekti: oyuncu senin olunca kart ortada belirir, sonra kadroya uçar
  function winFx(kind, o, best) {
    var e = entity(kind, o.id), box = document.createElement("div");
    box.className = "wfx t-" + App.tier(o.ovr);
    var coins = ""; for (var i = 0; i < 10; i++) coins += '<i class="cn" style="--a:' + (i * 36) + 'deg;--d:' + (70 + (i % 3) * 22) + 'px"></i>';
    box.innerHTML = '<div class="wc"><div class="wt">' + (best ? "YILDIZ TRANSFER!" : "TRANSFER TAMAM") + "</div>" + App.avatar(e).replace("av ", "av big ") +
      '<div class="wn">' + esc(e.name) + '</div><div class="wo">' + o.ovr + '</div><div class="wp">-' + o.paid + C + "</div>" + coins + "</div>";
    document.body.appendChild(box);
    try { if (window.SFX) window.SFX.coin(); } catch (x) { /* */ }
    try { if (navigator.vibrate) navigator.vibrate([30, 40, 70]); } catch (x2) { /* */ }
    setTimeout(function () { box.classList.add("out"); }, 1300);
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 1900);
  }
  function checkFx(a) {
    if (fxIdx === null) fxIdx = a.phase === "result" ? a.rIdx : a.rIdx - 1;
    if (a.phase === "result" && a.rIdx > fxIdx) {
      fxIdx = a.rIdx;
      var items = a.last && a.last.items ? a.last.items : (a.round && a.round.offered) || [], kind = a.order[a.rIdx].kind, mine = null, top = -1;
      items.forEach(function (o) { if (o.ovr > top) top = o.ovr; if (o.by === me()) mine = o; });
      if (mine) winFx(kind, mine, mine.ovr >= top);
    }
  }

  /* ---------- parçalar ---------- */
  function miniPitch(name, big) {
    var F = D.FORMATIONS[name], dots = "";
    F.slots.forEach(function (s) {
      var y = F.rows.length > 1 ? 10 + s.row * (80 / (F.rows.length - 1)) : 50;
      var x = (s.col + 1) * 100 / (s.n + 1);
      dots += '<i style="left:' + x + "%;top:" + y + '%"></i>';
    });
    return '<div class="mp' + (big ? " big" : "") + '">' + dots + "</div>";
  }

  function headHTML(a) {
    var rd = a.order[Math.max(0, a.rIdx)], budget = a.budget[me()];
    var chips = a.order.map(function (o, i) {
      var cls = i < a.rIdx || (i === a.rIdx && a.phase === "result") ? "done" : i === a.rIdx ? "cur" : "";
      return '<span class="rc ' + cls + '">' + esc(o.lab) + "</span>";
    }).join("");
    return '<div class="card au-hd"><div class="row">' +
      '<div class="stat"><small>Tur</small><b>' + (Math.max(0, a.rIdx) + 1) + " / " + a.order.length + "</b></div>" +
      '<span class="chip rl">' + esc(a.tw && (a.phase === "draw" || a.rIdx < 0) ? "Devre arası transferi" : a.phase === "draw" ? a.formation : roleName(a, rd)) + "</span>" +
      (a.phase === "draw" || !rd.type ? "" : '<span class="chip ty ty-' + rd.type + '">' + TYPE[rd.type] + "</span>") +
      '<div class="sp"></div><div class="stat"><small>Bütçen</small><b>' + budget + C + "</b></div></div>" +
      '<div class="rcs">' + chips + "</div></div>";
  }

  var RULES = {
    std: ["Her turda oyuncu sayısı kadar oyuncu ihaleye çıkar.", "Sırayla teklif ver ya da pas geç.", "Pas geçersen kalan en düşük oyuncuyu alırsın.",
      "İhaleyi sen kazanırsan teklifinin tamamını ödersin ve en iyi oyuncuyu alırsın.", "Pas geçersen teklifinin yarısı kasana geri döner (aşağı yuvarlanır)."],
    sealed: ["Herkes aynı anda, gizli bir teklif verir. Süre boyunca kimse kimsenin teklifini göremez.", "Süre bitince teklifler açılır.",
      "En yüksek teklif en iyi oyuncuyu, ikinci en yüksek ikinci en iyiyi alır ve böyle sürer.", "En yüksek teklif verenin ödemesi tam, diğerleri teklifinin yarısını geri alır (aşağı yuvarlanır).",
      "Teklifini gönderince değiştiremezsin. Teklif vermezsen 0" + C + " sayılır, istersen pas da geçebilirsin."],
    single: ["Sıra rastgele belirlenir.", "Herkes yalnızca bir kez teklif verir ve teklifler herkese açıktır.", "Teklifler sıralanır: en yüksek teklif en iyi oyuncuyu alır.",
      "En sondaki kişi, en yüksek teklifi aşarsa onu alır. Eşitlikte önce teklif veren kazanır.", "En yüksek teklif verenin ödemesi tam, diğerleri teklifinin yarısını geri alır (aşağı yuvarlanır)."]
  };
  var TW_RULES = ["Ligin ilk yarısı bitti. Açık artırmadan parası kalanlar kadrosundan 1 oyuncuyu değiştirebilir.",
    "Önce satış: oyun oyuncularına fiyat teklif eder. İstersen birini satıp parasını alırsın; o mevkiye yenisini almazsan havuzdan zayıf bir oyuncu girer.",
    "Dizilişteki her mevki için birer standart artırma turu yapılır. Her turda 2 oyuncu çıkar.",
    "Sırayla teklif verirsin. Hiç teklif vermeden \"Katılmıyorum\"a basarsan o turdan çıkarsın, oyuncu almazsın, paran gitmez.",
    "Oyuncuyu sadece teklif veren alır: en yüksek teklif iyi oyuncuyu, ikinci en yüksek teklif diğer oyuncuyu alır. Herkes kendi son teklifini öder.",
    "Teklifi kazanan oyuncuyu almak zorundadır, iade yoktur. Sadece o mevkideki hangi oyuncunun yerine gireceğini seçersin.",
    "Transferlerden önce herkes çarkını çevirir: 🔴 x1 (%40) 1, 🔵 x2 (%40) 2, 🟡 x3 (%10) 3 transfer yapabilir (farklı turlarda). ⚪ Pas (%10) gelen hiç teklif veremez. Sonucu oyun belirler.",
    "Herkes en fazla 1 oyuncu satabilir."];
  function rulesList(t) { return '<ul class="au-rules">' + RULES[t].map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>"; }
  function twRulesHTML(a) {
    return '<div class="card"><h3 style="margin-bottom:6px">Devre arası transfer penceresi</h3><ul class="au-rules">' + TW_RULES.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>" +
      '<p class="mut" style="margin:8px 0 0">Kalan bütçen: <b style="color:var(--tx)">' + a.budget[me()] + C + "</b>" + (a.inTw ? "" : " · Bu pencerede transfer yapamazsın, izliyorsun.") + "</p></div>";
  }
  function rulesHTML(a) {
    return '<div class="card"><h3 style="margin-bottom:6px">Nasıl oynanır</h3>' +
      '<p class="mut" style="margin:0 0 8px">Bütçen ' + (a.budgetStart || 100) + C + '. Kaleciden forvete doğru gidilir. ' + (a.allSealed ? "11 turun hepsi kapalı tekliftir: herkes teklifini gizlice verir, en yüksek teklif oyuncuyu alır." : a.allSingle ? "11 turun hepsi tek tekliftir: sıran gelince tek bir teklif verirsin, en yüksek teklif oyuncuyu alır." : "11 turun 7\'si standart, 2\'si kapalı teklif, 2\'si tek tekliftir. Kaleci turu her zaman kapalı tekliftir, diğerlerinin hangi turda geleceği önceden bilinmez, tur başlarken öğrenirsin.") + ' Teklif sırası her tur rastgele belirlenir ve kutular soldan sağa bu sırayla dizilir. Harcamadığın para boşa gitmez: ligin ilk yarısından sonra devre arası transfer penceresinde kullanabilirsin.</p>' + rulesList("std") + "</div>";
  }

  // kart açılışı: tur ilk göründüğünde FIFA tarzı dik kartlar arka yüzleri (istatistikler) görünerek ızgarada durur,
  // en düşük güçten en yükseğe doğru tek tek dönerek açılır; efsane (95+) daha yavaş açılır ve kutlanır.
  // Açılış bitince kartlar her zamanki listeye dönüşür.
  var FLIP_HOLD = 1000, FLIP_DUR = 850, LEG_DUR = 1250, flipPlan = {};
  var TIER_NAME = { b: "BRONZ", s: "GÜMÜŞ", g: "ALTIN", "g t-e": "EFSANE" };
  function planFor(rk, list) {
    if (flipPlan[rk]) return flipPlan[rk];
    var ord = list.slice().sort(function (x, y) { return x.ovr - y.ovr; });
    var step = Math.min(700, Math.round(4400 / Math.max(1, ord.length - 1))), t = FLIP_HOLD, dl = {}, last = 0;
    ord.forEach(function (o) {
      var leg = o.ovr >= 95; dl[o.id] = t; last = t + (leg ? LEG_DUR : FLIP_DUR);
      if (leg) setTimeout(legendFx, t + LEG_DUR * .55);
      t += step + (leg ? 400 : 0);
    });
    var pl2 = flipPlan[rk] = { at: Date.now(), dl: dl, total: last + 900 };   // telefonun kendi saati: sunucu saat eşitlemesi kaydırmasın
    (function back() {   // açılış bitince listeye dön; gecikirse tekrar dene
      setTimeout(function () { if (App.auctionUpdate) App.auctionUpdate(); if (document.querySelector(".fgrid") && Date.now() - pl2.at < pl2.total + 5000) back(); }, Math.max(60, pl2.total - (Date.now() - pl2.at)) + 80);
    })();
    return pl2;
  }
  // FIFA tarzı kart: ön yüz (güç, mevki, bayrak, fotoğraf, isim, 6 özellik), arka yüz (sınıf, istatistikler)
  function fStats(e) {
    return e.pos[0] === "GK" && e.pos.length === 1 ? [["KRT", e.gk], ["PAS", e.pas], ["HIZ", e.pac], ["GÜÇ", e.phy]]
      : [["HIZ", e.pac], ["ŞUT", e.sho], ["PAS", e.pas], ["DRİ", e.dri], ["SAV", e.def], ["GÜÇ", e.phy]];
  }
  function fifaCard(kind, o, d, leg) {
    var e = entity(kind, o.id), tr = App.tier(o.ovr), sts = fStats(e), pos = D.LABEL[e.pos[0]] || "";
    var row = sts.map(function (x) { return "<span><i>" + x[0] + "</i><b>" + x[1] + "</b></span>"; }).join("");
    var two = sts.map(function (x) { return "<span><b>" + x[1] + "</b>" + x[0] + "</span>"; }).join("");
    var img = '<img src="/photos/' + D.slug(e.name) + '.jpg" alt="" onerror="this.remove()">';
    var ini = e.name.split(" ").map(function (w) { return w[0]; }).slice(0, 2).join("").toUpperCase();
    return '<div class="fc t-' + tr + (leg ? " lg" : "") + '"><div class="in" style="--d:' + Math.round(d) + "ms;--fdur:" + (leg ? LEG_DUR : FLIP_DUR) + 'ms">' +
      '<div class="fa"><div class="fbg"></div><div class="fsh"></div><div class="fl"><b class="fo">' + o.ovr + '</b><span class="fpos">' + esc(pos) + "</span></div>" +
      '<div class="fph"><i>' + esc(ini) + "</i>" + img + '</div><div class="fn">' + esc(App.short(e.name)) + '</div><div class="fst" style="--n:' + sts.length + '">' + row + '</div><div class="ffl">' + e.flag + "</div></div>" +
      '<div class="fb"><div class="fbg"></div><div class="fbe">★</div><div class="fbt">' + TIER_NAME[tr] + '</div><div class="fbp">' + esc(App.tagsOf(e)) + '</div><div class="fbs">' + two + "</div></div>" +
      "</div></div>";
  }
  function revealHTML(kind, list, plan) {
    var el2 = Date.now() - plan.at;
    return '<div class="fgrid">' + list.map(function (o) { return fifaCard(kind, o, plan.dl[o.id] - el2, o.ovr >= 95); }).join("") + "</div>";
  }
  function offeredHTML(a, kind, list) {
    var rk = App.st.code + ":" + (a.tw ? "tw" : "") + a.rIdx + ":" + list.map(function (o) { return o.id; }).join(","), fresh = false;
    if (a.phase === "bid" && kind !== "coach") {
      var plan = planFor(rk, list), el3 = Date.now() - plan.at;
      if (el3 < plan.total) return revealHTML(kind, list, plan);
      fresh = el3 < plan.total + 1200;
    }
    return '<div class="au-list' + (fresh ? " ain" : "") + '">' + list.map(function (o) {
      var e = entity(kind, o.id), taken = o.by ? '<div class="stamp"><b>ALINDI</b><span>' + esc(o.by === me() ? "Sen" : pname(o.by)) + " · " + o.paid + C + "</span></div>" : "";
      return '<div class="ac t-' + App.tier(o.ovr) + " " + (o.by ? "tk " : "") + (o.by === me() ? "mine" : "") + '"><div class="nm">' + App.avatar(e) + e.flag + " " + esc(e.name) + "<small>" + subLine(kind, e) + '</small></div><div class="ov">' + o.ovr + "</div>" +
        '<div class="st">' + statsLine(kind, e) + "</div>" + taken + "</div>";
    }).join("") + "</div>";
  }
  // efsane kart açıldığı anda: ekran titrer, altın konfeti, tribün coşar
  function legendFx() {
    document.body.classList.remove("lgshake"); void document.body.offsetWidth; document.body.classList.add("lgshake");
    setTimeout(function () { document.body.classList.remove("lgshake"); }, 700);
    var box = document.createElement("div"); box.className = "lgconf";
    for (var i = 0; i < 46; i++) {
      var c = document.createElement("i");
      c.style.left = Math.random() * 100 + "%"; c.style.animationDelay = Math.random() * 400 + "ms";
      c.style.animationDuration = 1400 + Math.random() * 1200 + "ms"; c.style.background = ["#ffe27a", "#ffc93c", "#fff3b0", "#c99bff"][i % 4];
      c.style.setProperty("--x", (Math.random() * 120 - 60) + "px"); box.appendChild(c);
    }
    document.body.appendChild(box); setTimeout(function () { box.remove(); }, 3200);
    try { SFX.cheer(1.2); } catch (x) { /* */ }
  }

  // her katılımcının kutusu
  function peopleHTML(a, list) {
    var r = a.round, res = a.phase === "result";
    var ids = res && a.last && a.last.order ? a.last.order : r.order;
    return '<div class="au-ord mut">Teklif sırası soldan sağa</div><div class="au-ppl">' + ids.map(function (pid, ix) {
      var p = pl(pid); if (!p) return "";
      var turn = a.phase === "bid" && r.turn === p.id, st = '<span class="mut">—</span>', small = p.id === me() ? a.budget[p.id] + C : "", out = false;
      var got = list.filter(function (o) { return o.by === p.id; })[0];
      if (res) {
        var b = a.last.bids[p.id];
        st = (b !== null && b !== undefined) ? '<b class="bd">' + b + C + "</b>" : '<span class="mut">—</span>';
        if (got) small = got.paid + C + " ödedi";
      } else if (r.type === "std") {
        var active = r.active.indexOf(p.id) >= 0; out = !active;
        st = !active ? (a.tw && r.bids[p.id] > 0 ? '<b class="bd">' + r.bids[p.id] + C + "</b>" : '<span class="mut">' + (a.tw ? "Katılmadı" : "Pas geçti") + "</span>") : r.bids[p.id] > 0 ? '<b class="bd">' + r.bids[p.id] + C + "</b>" : '<span class="mut">—</span>';
      } else if (r.type === "sealed") {
        var ol = p.id === me() && opt && opt.k === a.rIdx, sub = (r.submitted && r.submitted[p.id]) || ol, mv = ol ? opt.v : r.mine;
        st = sub ? (p.id === me() ? '<b class="bd">' + mv + C + "</b>" : '<b class="bd">✓</b>') : '<span class="mut">Bekliyor</span>';
      } else {
        var bb = r.bids[p.id];
        st = bb === null || bb === undefined ? '<span class="mut">' + (turn ? "Teklif veriyor" : "Bekliyor") + "</span>" : '<b class="bd">' + bb + C + "</b>";
      }
      if (turn) small += (small ? " · " : "") + '<span class="tmr"></span> sn';
      return '<div class="pt ' + (turn ? "turn " : "") + (p.id === me() ? "me " : "") + (out ? "out" : "") + '"><i class="no">' + (ix + 1) + '</i><div class="pn">' + esc(p.id === me() ? "Sen" : p.name) + "</div><div>" + st + "</div><small>" + (small || "&nbsp;") + "</small></div>";
    }).join("") + "</div>";
  }

  function stepperHTML(canBid) {
    var dl = [-5, -3, -1, 1, 3, 5].map(function (d) {
      return '<button class="sec sm sb" data-d="' + d + '"' + (canBid ? "" : " disabled") + ">" + (d > 0 ? "+" : "−") + Math.abs(d) + "</button>";
    });
    return '<div class="stepper">' + dl.slice(0, 3).join("") + '<div class="bv"><span id="bv">' + myBid + "</span>" + C + "</div>" + dl.slice(3).join("") + "</div>";
  }

  var opt = null;   // gönderilen teklifin sunucudan onay gelmeden önceki yerel hali
  function holdBtn(a) {
    var lab = "Pas geç";
    if (a && a.tw) lab = a.round && a.round.bids[me()] > 0 ? "Çekil" : "Katılmıyorum";
    return '<button class="sec sp hold" id="apass"><i class="hf"></i><span>' + lab + ' (basılı tut)</span></button>';
  }
  // transfer: o mevkideki kendi oyuncuların (teklif vermeden önce karşılaştırmak için)
  function mineLine(a) {
    var rd = a.order[a.rIdx], p = pl(me()); if (!a.tw || !rd || !p || !p.squad) return "";
    var F = D.FORMATIONS[a.formation], list = [];
    F.slots.forEach(function (sl, i) { if (sl.role === rd.role) { var x = D.PLAYERS[p.squad.slots[i]]; if (x) list.push(esc(x.name) + " <b>" + x.ovr + "</b>"); } });
    return list.length ? '<p class="mut" style="margin:0 0 8px">Senin ' + esc(rd.lab) + ": " + list.join(", ") + "</p>" : "";
  }

  function actionHTML(a) {
    var r = a.round, you = me(), bud = a.budget[you], key = a.rIdx + ":" + r.type + ":" + r.turn + ":" + r.high;
    if (a.tw && r.order.indexOf(you) < 0) {
      return '<div class="card au-act"><b>Bu turda yoksun.</b> <span class="mut">' + (a.swap && !a.swap.kept ? "Transfer hakkını doldurdun." : "Bütçen kalmadığı için transfer yapamıyorsun.") + " Diğerleri bekleniyor…</span></div>";
    }
    if (r.type === "sealed") {
      var sent = (r.mine !== null && r.mine !== undefined) || (opt && opt.k === a.rIdx);
      var sv = (r.mine !== null && r.mine !== undefined) ? r.mine : (opt && opt.k === a.rIdx ? opt.v : 0);
      if (sent) {
        // gönderilen teklif kilitlenir: değiştirme yok, yalnızca kendi teklifini görürsün
        return '<div class="card au-act on"><div class="row"><b class="turnt">' + (sv === 0 ? "Pas geçtin" : "Teklifin gönderildi: " + sv + C) + '</b><span class="mut sp" style="text-align:right"><span class="tmr2"></span> sn</span></div>' +
          '<p class="mut" style="margin:6px 0 0">Diğerlerinin teklifi bekleniyor. Süre bitince ya da herkes verince teklifler açılır.</p></div>';
      }
      if (key !== bidKey) { bidKey = key; myBid = 0; }
      myBid = Math.max(0, Math.min(myBid, bud));
      return '<div class="card au-act on"><div class="row"><b class="turnt">Gizli teklifini ver</b><span class="mut sp" style="text-align:right"><span class="tmr2"></span> sn</span></div>' +
        '<p class="mut" style="margin:6px 0 0">' + (a.tw ? "Bu oyunculardan birini istemiyorsan pas geç, paran gitmez. Gönderdiğin teklif değiştirilemez." : "Süre bitince teklifler açılır. Gönderdiğin teklif değiştirilemez, vermezsen 0" + C + " sayılır.") + '</p>' +
        stepperHTML(true) + '<div class="row" style="margin-top:10px;gap:8px">' + holdBtn(a) + '<button class="sp" id="abid">Teklifi gönder <span id="bv2">' + myBid + "</span>" + C + "</button></div></div>";
    }
    var mine = r.turn === you;
    if (r.type === "single") {
      var pos = r.seq.indexOf(you), placed = r.bids[you] !== null && r.bids[you] !== undefined;
      var seqTxt = "";
      if (!mine) {
        return '<div class="card au-act">' + seqTxt + (placed ? "<b>Teklifin: " + r.bids[you] + C + ".</b> " : "") + '<span class="mut">Sıra</span> <b>' + esc(pname(r.turn)) + '</b> <span class="mut">kişisinde. Senin sıran ' + (pos + 1) + ".</span>" +
          (r.highBy ? " En yüksek: <b>" + r.high + C + "</b> (" + esc(r.highBy === you ? "sen" : pname(r.highBy)) + ")." : "") + "</div>";
      }
      if (key !== bidKey) { bidKey = key; myBid = Math.min(bud, r.high + 1); }
      myBid = Math.max(0, Math.min(myBid, bud));
      return '<div class="card au-act on">' + seqTxt + '<div class="row"><b class="turnt">Sıra sende (tek teklif)</b><span class="mut sp" style="text-align:right">' +
        (r.highBy ? "En yüksek: " + r.high + C + " (" + esc(pname(r.highBy)) + ")" : "Henüz teklif yok") + ' · <span class="tmr"></span> sn</span></div>' +
        stepperHTML(true) + '<div class="row" style="margin-top:10px;gap:8px">' + holdBtn(a) + '<button class="sp" id="abid">Teklif ver <span id="bv2">' + myBid + "</span>" + C + "</button></div>" +
        '<p class="mut" style="margin:8px 0 0">Tek hakkın var. Pas geçmek için "Pas geç"e basılı tut (0' + C + ' teklif sayılır).</p></div>';
    }
    // standart
    var active = r.active.indexOf(you) >= 0;
    if (!active) {
      var got = r.offered.filter(function (o) { return o.by === you; })[0];
      if (a.tw) return r.bids[you] > 0 ? '<div class="card au-act"><b>Çekildin, son teklifin ' + r.bids[you] + C + '.</b> <span class="mut">İkinci en yüksek teklif seninse diğer oyuncuyu bu fiyata alırsın.</span></div>'
        : '<div class="card au-act"><b>Bu tura katılmadın.</b> <span class="mut">Paran duruyor. Diğerleri bekleniyor…</span></div>';
      return '<div class="card au-act"><b>Pas geçtin.</b> ' + (got ? esc(entity(a.order[a.rIdx].kind, got.id).name) + " (" + got.ovr + ") senin oldu, " + got.paid + C + " ödedin." : "") + ' <span class="mut">Diğerleri bekleniyor…</span></div>';
    }
    if (!mine) {
      return '<div class="card au-act">' + mineLine(a) + '<span class="mut">Sıra</span> <b>' + esc(pname(r.turn)) + '</b> <span class="mut">kişisinde.</span>' +
        (r.high ? " En yüksek teklif: <b>" + r.high + C + "</b> (" + esc(r.highBy === you ? "sen" : pname(r.highBy)) + ")." : " Henüz teklif yok.") + "</div>";
    }
    var min = r.high + 1, canBid = bud >= min;
    if (key !== bidKey) { bidKey = key; myBid = min; }
    myBid = Math.max(min, Math.min(myBid, Math.max(min, bud)));
    return '<div class="card au-act on">' + mineLine(a) + '<div class="row"><b class="turnt">Sıra sende</b><span class="mut sp" style="text-align:right">' +
      (r.high ? "En yüksek: " + r.high + C + " (" + esc(pname(r.highBy)) + ")" : "Henüz teklif yok") + ' · <span class="tmr"></span> sn</span></div>' +
      stepperHTML(canBid) + '<div class="row" style="margin-top:10px;gap:8px">' + holdBtn(a) +
      '<button class="sp" id="abid"' + (canBid ? "" : " disabled") + '>Teklif ver <span id="bv2">' + myBid + "</span>" + C + "</button></div>" +
      (canBid ? "" : '<p class="mut" style="margin:8px 0 0">Bütçen bu teklife yetmiyor, pas geçebilirsin.</p>') + "</div>";
  }

  function resultHTML(a) {
    return '<div class="card au-act"><b>' + (a.rIdx + 1) + ". tur tamamlandı</b> " + (a.rIdx + 1 < a.order.length ? '<span class="mut">Sonraki tur </span><b id="rcd">' + secs(a.phaseEnds - App.now()) + '</b><span class="mut"> sn</span>' : '<span class="mut">' + (a.tw ? "Transfer penceresi bitti, ikinci yarı başlıyor…" : "Kadrolar tamam, lig başlıyor…") + "</span>") + "</div>";
  }

  /* ---------- devre arası çarkı: 🔴 x1 %40 · 🔵 x2 %40 · 🟡 x3 %10 · ⚪ Pas %10 ; sonucu sunucu belirler, çark sadece gösterir ---------- */
  function hashStr(s) { var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  // dilimler saat yönünde, 12'den başlayarak: [m, renk, yüzde, yazı]
  var SPIN_SEG = [[1, "#e5484d", 40, "x1"], [2, "#3b82f6", 40, "x2"], [3, "#eab308", 10, "x3"], [0, "#6b7280", 10, "Pas"]];
  function polar(a, r) { var t = a * Math.PI / 180; return [r * Math.sin(t), -r * Math.cos(t)]; }
  function wheelSVG() {
    var a0 = 0, out = "";
    SPIN_SEG.forEach(function (s) {
      var a1 = a0 + s[2] * 3.6, p0 = polar(a0, 92), p1 = polar(a1, 92), mid = (a0 + a1) / 2, tp = polar(mid, 56), small = s[2] < 20;
      out += '<path d="M0,0 L' + p0[0].toFixed(2) + "," + p0[1].toFixed(2) + " A92,92 0 " + (a1 - a0 > 180 ? 1 : 0) + " 1 " + p1[0].toFixed(2) + "," + p1[1].toFixed(2) + ' Z" fill="' + s[1] + '"/>' +
        '<text x="' + tp[0].toFixed(2) + '" y="' + tp[1].toFixed(2) + '" text-anchor="middle" dominant-baseline="middle" fill="#fff" font-size="' + (small ? 15 : 30) + '" font-weight="800">' + s[3] + "</text>";
      a0 = a1;
    });
    return '<svg viewBox="-100 -100 200 200" class="whsvg">' + out +
      '<circle r="92" fill="none" stroke="#fff" stroke-width="4"/>' +
      '<circle r="12" fill="#fff"/></svg>';
  }
  function wheelHTML(a) {
    var sp = a.spin || {}, m = sp.mine, id = String(App.st.code) + ":" + me();
    var head = '<div class="card" style="text-align:center"><div class="mut">Devre arası çarkı</div><div class="roll" style="font-size:26px">ÇARKINI ÇEVİR</div>' +
      '<p class="mut" style="margin:4px 0 10px">🔴 <b>x1</b> %40: 1 transfer · 🔵 <b>x2</b> %40: 2 transfer · 🟡 <b>x3</b> %10: 3 transfer · ⚪ <b>Pas</b> %10: transfer yok. Farklı turlarda.</p>';
    if (m == null) return head + '<div class="wheel"><div class="wptr"></div>' + wheelSVG() + '</div>' +
      (a.phase === "spin" ? '<button class="wide" id="spinb" style="margin-top:12px">🎡 Çevir</button><div class="mut spcd" style="margin-top:6px"></div>' : "") + "</div>";
    // sonucun dilimi üste gelsin: dilimin orta noktası -mid derece döner; dilim içinde küçük rastgele sapma
    var seg = SPIN_SEG.filter(function (s) { return s[0] === m; })[0], mid = 0, a0 = 0;
    SPIN_SEG.forEach(function (s) { if (s === seg) mid = a0 + s[2] * 1.8; a0 += s[2] * 3.6; });
    var width = seg[2] * 3.6, off = ((hashStr(id) % 1000) / 1000 - .5) * (width - 8), rot = 360 * 6 + ((360 - mid) % 360) + off, kf = "ws" + hashStr(id);
    var msg = { 1: '🔴 <b>x1</b> geldi. Bu devre arasında <b>1 transfer</b> yapabilirsin.', 2: '🔵 <b>x2</b> geldi! Bu devre arasında <b>2 transfer</b> yapabilirsin.',
      3: '🟡 <b>x3</b> geldi! Bu devre arasında <b>3 transfer</b> yapabilirsin.', 0: '⚪ <b>Pas</b> geldi. Bu devre arasında hiç teklif veremezsin.' }[m];
    return head + "<style>@keyframes " + kf + "{from{transform:rotate(0deg)}to{transform:rotate(" + rot + "deg)}}</style>" +
      '<div class="wheel"><div class="wptr"></div><div class="whr" style="animation:' + kf + ' 3.6s cubic-bezier(.15,.7,.2,1) forwards">' + wheelSVG() + "</div></div>" +
      '<div class="wres">' + msg + "</div></div>";
  }
  function spinListHTML(a) {
    var sp = a.spin || { list: [] };
    var tag = { 1: '<b style="color:#e5484d">🔴 x1</b>', 2: '<b style="color:#3b82f6">🔵 x2</b>', 3: '<b style="color:#eab308">🟡 x3</b>', 0: '<b style="color:#6b7280">⚪ Pas</b>' };
    return '<div class="card"><h3 style="margin:0 0 8px">Çark sonuçları</h3><ul class="plist">' + sp.list.map(function (x) {
      var t = x[1] == null ? '<span class="mut">çeviriyor…</span>' : tag[x[1]];
      return '<li><span class="sp">' + esc(pname(x[0])) + (x[0] === me() ? " (sen)" : "") + "</span>" + t + "</li>";
    }).join("") + "</ul></div>";
  }
  function sellHTML(a) {
    var sl = a.sell || {}, cd = '<span class="mut slcd" style="float:right">' + secs(a.phaseEnds - App.now()) + " sn</span>";
    if (sl.sold) {
      var sp = D.PLAYERS[sl.sold.id];
      return '<div class="card au-act"><b>' + esc(sp.name) + " " + sl.sold.price + C + " karşılığında satıldı.</b> " + cd + '<p class="mut" style="margin:6px 0 0">Bütçen: <b style="color:var(--tx)">' + a.budget[me()] + C + "</b> · O mevkiye bu pencerede yenisini al, almazsan havuzdan zayıf bir oyuncu girer. Diğerleri bekleniyor (" + sl.wait + ")…</p></div>";
    }
    if (sl.done || !sl.offers || !sl.offers.length) return '<div class="card au-act"><b>Satış yapmıyorsun.</b> ' + cd + ' <span class="mut">Diğerleri bekleniyor (' + (sl.wait || 0) + ")…</span></div>";
    var F = D.FORMATIONS[a.formation];
    return '<div class="card au-act on"><b class="turnt">Satış teklifleri</b>' + cd + '<p class="mut" style="margin:6px 0 8px">Oyun bu fiyatları teklif ediyor. En fazla 1 oyuncu satabilirsin, parası hemen bütçene eklenir.</p><div class="sll">' +
      sl.offers.slice().sort(function (x, y) { return y.price - x.price; }).map(function (o) {
        var p = D.PLAYERS[o.id];
        return '<div class="ac t-' + App.tier(p.ovr) + '" style="margin:6px 0"><div class="nm">' + App.avatar(p) + p.flag + " " + esc(p.name) + "<small>" + esc(F.slots[o.slot].lab) + '</small></div><div class="ov">' + p.ovr + '</div><div class="st"><button class="sec" data-sl="' + o.slot + '" style="padding:6px 12px">' + o.price + C + " karşılığında sat</button></div></div>";
      }).join("") + '</div><button class="wide" data-sl="-1" style="margin-top:10px">Satmıyorum</button></div>';
  }
  function swapHTML(a) {
    var sw = a.swap;
    if (!sw || sw.applied) return '<div class="card au-act"><b>Transfer yapanlar çıkaracağı oyuncuyu seçiyor</b> <span class="mut">(' + a.swapWait + " kişi)</span></div>";
    var meP = pl(me()), F = D.FORMATIONS[a.formation], np = D.PLAYERS[sw.id];
    return '<div class="card au-act on"><b class="turnt">' + esc(np.name) + " (" + np.ovr + ') senin! Kimi çıkarıyorsun?</b>' +
      '<p class="mut" style="margin:6px 0 8px">Seçmezsen yeni oyuncu o mevkideki en zayıf oyuncunun yerine girer. İade yoktur.</p><div class="swl">' + sw.slots.map(function (i) {
        var op = D.PLAYERS[meP.squad.slots[i]];
        return '<button class="sec wide" data-sw="' + i + '" style="margin-top:6px">' + esc(F.slots[i].lab) + " · " + (op ? esc(op.name) + " (" + op.ovr + ")" : "boş") + " çıksın</button>";
      }).join("") + "</div></div>";
  }
  function introHTML(a) {
    var rd = a.order[a.rIdx], t = rd.type;
    return '<div class="card au-intro"><div class="row" style="align-items:flex-start"><div><h3>' + (a.rIdx + 1) + '. tur başlıyor</h3><div class="mut">Sıradaki: <b style="color:var(--tx)">' + esc(roleName(a, rd)) + '</b></div></div>' +
      '<div class="sp" style="text-align:right"><div class="mut" style="font-size:12px">Başlamasına</div><b class="gcd" id="icd">' + secs(a.phaseEnds - App.now()) + "</b></div></div>" +
      '<div class="itype ty-' + t + '"><small>Sıradaki ihale</small><b>' + TYPE[t] + "</b></div>" + rulesList(t) + "</div>";
  }

  function squadHTML(a) {
    var tabs = App.st.players.map(function (p) {
      return '<button class="' + (teamSel === p.id ? "on" : "") + '" data-tm="' + p.id + '">' + esc(p.id === me() ? "Sen" : p.name) + "</button>";
    }).join("");
    var pp = pl(teamSel) || pl(me()), sq = pp && pp.squad, cur = null;
    var ro = a.order[a.rIdx];
    if (ro && ro.kind !== "coach" && a.phase !== "draw") cur = ro.idx;
    return '<h2>Kadrolar <span class="mut" style="font-size:16px">' + (sq ? sq.slots.filter(function (x) { return x != null; }).length : 0) + "/" + (a.tw ? 11 : a.order.length) + "</span></h2>" +
      '<div class="tabs" id="atabs">' + tabs + '</div><div class="card" style="margin-top:0">' + (sq ? App.squadPitch(sq, { cur: cur }) : "") + "</div>";
  }

  /* ---------- çizim ---------- */
  App.auctionUpdate = function () {
    var s = App.st, a = s.auction, el = $("#au");
    if (!a || !el) return;
    checkFx(a);
    var parts = [["h", headHTML(a)]];
    if (a.tw && a.phase === "draw") {
      parts.push(["d", '<div class="card" style="text-align:center"><div class="mut">İlk yarı bitti</div><div class="roll">DEVRE ARASI</div><div class="mut">Transfer penceresi açılıyor…</div></div>' + twRulesHTML(a)]);
    } else if (a.tw && (a.phase === "spin" || a.phase === "spinres")) {
      parts.push(["k", wheelHTML(a)], ["l", spinListHTML(a)]);
    } else if (a.tw && a.phase === "sell") {
      parts.push(["s", sellHTML(a)]);
    } else if (a.tw && a.phase === "swap") {
      parts.push(["w", swapHTML(a)]);
    } else if (a.phase === "draw") {
      parts.push(["d", '<div class="card" style="text-align:center"><div class="mut">Diziliş çekiliyor</div><div class="roll" id="roll">' + esc(a.formation) + '</div><div class="mut" id="dcd"></div>' +
        miniPitch(a.formation, true) + "</div>" + rulesHTML(a)]);
    } else if (a.phase === "intro") {
      parts.push(["i", introHTML(a)]);
    } else if (a.phase === "bid" || a.phase === "result") {
      var kind = a.order[a.rIdx].kind, list = a.phase === "result" && a.last ? a.last.items : a.round.offered;
      parts.push(["o", offeredHTML(a, kind, list)], ["p", peopleHTML(a, list)], ["a", a.phase === "bid" ? actionHTML(a) : resultHTML(a)]);
    }
    parts.push(["q", squadHTML(a)]);
    // her bölümü yalnızca değiştiyse yeniden çiz: oyuncu resimleri yanıp sönmesin
    var key = parts.map(function (x) { return x[0]; }).join(",");
    if (el._k !== key) {
      el.innerHTML = parts.map(function (x) { return '<div data-s="' + x[0] + '">' + x[1] + "</div>"; }).join("");
      el._k = key; el._hs = {}; parts.forEach(function (x) { el._hs[x[0]] = x[1]; });
    } else {
      parts.forEach(function (x) {
        if (el._hs[x[0]] === x[1]) return;
        el._hs[x[0]] = x[1];
        var d = el.querySelector('[data-s="' + x[0] + '"]'); if (d) d.innerHTML = x[1];
      });
    }
    bindUI(a);
    var mineTurn = a.phase === "bid" && a.round && (a.round.turn === me()) ? a.rIdx + ":" + a.round.turn : "";
    if (a.phase === "bid" && a.round && a.round.type === "sealed") mineTurn = "s" + a.rIdx;
    if (mineTurn && mineTurn !== lastTurnMine) { try { if (window.SFX) window.SFX.pop(); } catch (e) { /* */ } try { if (navigator.vibrate) navigator.vibrate(60); } catch (e2) { /* */ } }
    lastTurnMine = mineTurn;
    tickUI();
  };

  function bindUI(a) {
    var tabs = $("#atabs");
    if (tabs) tabs.onclick = function (e) { var b = e.target.closest("button[data-tm]"); if (b) { teamSel = b.dataset.tm; App.auctionUpdate(); } };
    var r = a.round;
    var sll = document.querySelector(".au-act.on");
    if (sll && a.phase === "sell") sll.onclick = function (e) { var b = e.target.closest("button[data-sl]"); if (b) { b.disabled = true; act({ type: "sell", slot: Number(b.dataset.sl) }); } };
    var spb = $("#spinb");
    if (spb && a.phase === "spin") spb.onclick = function () { spb.disabled = true; spb.textContent = "Dönüyor…"; act({ type: "spin" }); };
    var swl = document.querySelector(".swl");
    if (swl) swl.onclick = function (e) { var b = e.target.closest("button[data-sw]"); if (b) { act({ type: "swap", slot: Number(b.dataset.sw) }); swl.innerHTML = '<p class="mut">Seçildi…</p>'; } };
    if (a.phase !== "bid" || !r) return;
    var bud = a.budget[me()], std = r.type === "std";
    if (std && r.turn !== me()) return;
    if (r.type === "single" && r.turn !== me()) return;
    var min = std ? r.high + 1 : 0;
    document.querySelectorAll(".stepper .sb").forEach(function (b) {
      b.onclick = function () {
        myBid = Math.max(min, Math.min(bud, myBid + Number(b.dataset.d)));
        $("#bv").textContent = myBid; $("#bv2").textContent = myBid;
      };
    });
    var ab = $("#abid");
    if (ab) ab.onclick = function () {
      if (window.SFX) window.SFX.unlock();
      act({ type: "bid", amount: myBid });
      if (r.type === "sealed") { opt = { k: a.rIdx, v: myBid }; App.auctionUpdate(); }
      else { ab.disabled = true; ab.innerHTML = "✓ Gönderildi"; }
    };
    var pb = $("#apass");
    if (!pb) return;
    var timer2 = 0, fill = pb.querySelector(".hf"), HOLD = 900;
    function cancel() { clearTimeout(timer2); timer2 = 0; fill.style.transition = "none"; fill.style.width = "0"; }
    function done() {
      timer2 = 0; fill.style.width = "100%";
      try { if (navigator.vibrate) navigator.vibrate(40); } catch (e) { /* */ }
      if (std) { pb.disabled = true; act({ type: "pass" }); }
      else { myBid = 0; act({ type: "bid", amount: 0 }); if (r.type === "sealed") { opt = { k: a.rIdx, v: 0 }; App.auctionUpdate(); } else { pb.disabled = true; } }
    }
    function start(e) { if (e.cancelable) e.preventDefault(); cancel(); fill.style.transition = "width " + HOLD + "ms linear"; fill.style.width = "100%"; timer2 = setTimeout(done, HOLD); }
    pb.addEventListener("pointerdown", start);
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { pb.addEventListener(n, function () { if (timer2) cancel(); }); });
    pb.oncontextmenu = function (e) { e.preventDefault(); };
  }

  function tickUI() {
    var s = App.st, a = s && s.auction;
    if (!a) return;
    var now = App.now();
    if (a.phase === "draw") {
      var left = a.phaseEnds - now, roll = $("#roll"), cd = $("#dcd");
      if (roll) {
        if (left > 2200) { rollIdx++; roll.textContent = D.FORM_NAMES[rollIdx % D.FORM_NAMES.length]; roll.classList.remove("fin"); }
        else { roll.textContent = a.formation; roll.classList.add("fin"); }
      }
      if (cd) cd.textContent = secs(left) + " saniye içinde başlıyor";
    } else if (a.phase === "spin") {
      var spc = document.querySelector(".spcd"); if (spc) spc.textContent = secs(a.phaseEnds - now) + " saniye içinde çevirmezsen otomatik çevrilir";
    } else if (a.phase === "sell") {
      var sc2 = document.querySelector(".slcd"); if (sc2) sc2.textContent = secs(a.phaseEnds - now) + " sn";
    } else if (a.phase === "intro") {
      var ic = $("#icd"); if (ic) ic.textContent = secs(a.phaseEnds - now);
    } else if (a.phase === "bid" && a.round) {
      document.querySelectorAll(".tmr").forEach(function (t) { t.textContent = secs(a.round.turnEnds - now); });
      document.querySelectorAll(".tmr2").forEach(function (t) { t.textContent = secs(a.round.endsAt - now); });
    } else if (a.phase === "result") {
      var rc = $("#rcd"); if (rc) rc.textContent = secs(a.phaseEnds - now);
    }
  }
})();
