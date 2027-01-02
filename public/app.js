/* Çekirdek: oturum, sunucu bağlantısı, giriş, oda ve kadro ekranları. Maç ekranı match.js içinde. */
(function () {
  "use strict";
  var D = window.CL;
  var app = document.getElementById("app");
  var App = window.App = { D: D, app: app, st: null, sess: null, offset: 0 };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  App.$ = $; App.esc = esc;
  var C = '<i class="cn"></i>'; App.coin = C;
  App.now = function () { return Date.now() + App.offset; };

  function toast(t) {
    var d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 2600);
  }
  App.toast = toast;

  // "Cristiano Ronaldo" -> "Ronaldo", "Kevin De Bruyne" -> "De Bruyne"
  App.short = function (name) {
    var t = String(name).split(" ");
    if (t.length <= 1) return name;
    var last = t[t.length - 1], prev = t[t.length - 2];
    if (t.length >= 3 && /^(de|di|van|da|dos|el|le)$/i.test(prev)) return prev + " " + last;
    if (/^(Bot|Jr\.)$/.test(t[0])) return name;
    return last;
  };

  /* ---------- oturum ---------- */
  function loadSess() { try { return JSON.parse(localStorage.getItem("cl_sess") || "null"); } catch (e) { return null; } }
  function saveSess(s) { try { if (s) localStorage.setItem("cl_sess", JSON.stringify(s)); else localStorage.removeItem("cl_sess"); } catch (e) { /* */ } }
  function loadNick() { try { return localStorage.getItem("cl_nick") || ""; } catch (e) { return ""; } }
  function saveNick(n) { try { localStorage.setItem("cl_nick", n); } catch (e) { /* */ } }

  function post(path, body) {
    return fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Bir hata oldu"); return j; });
    });
  }
  function act(body) {
    var s = App.sess;
    if (!s) return Promise.resolve();
    return post("/api/act", Object.assign({ code: s.code, id: s.id, token: s.token }, body)).catch(function (e) { toast(e.message); });
  }
  App.act = act;

  /* ---------- saat eşitleme ---------- */
  var samples = [];
  function sync() {
    var t0 = Date.now();
    return fetch("/api/ping", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      var t1 = Date.now();
      samples.push(j.t + (t1 - t0) / 2 - t1);
      if (samples.length > 7) samples.shift();
      var s = samples.slice().sort(function (a, b) { return a - b; });
      App.offset = s[Math.floor(s.length / 2)];
      // sunucu yeniden başlatılıp yeni sürüm yüklendiyse sayfa eski kodla kalmasın: kendini yeniler
      if (j.v) { if (App.ver && App.ver !== j.v) { try { location.reload(); } catch (e) { /* */ } } App.ver = j.v; }
    }).catch(function () { /* */ });
  }
  setInterval(sync, 20000);   // aynı zamanda sunucuyu uyanık tutar
  sync();

  /* ---------- sunucu bağlantısı ---------- */
  var es = null, lastPhase = null, deadCheck = 0;
  function connect() {
    if (es) { try { es.close(); } catch (e) { /* */ } es = null; }
    var s = App.sess;
    if (!s) return;
    es = new EventSource("/api/stream?code=" + encodeURIComponent(s.code) + "&id=" + encodeURIComponent(s.id) + "&token=" + encodeURIComponent(s.token));
    es.onmessage = function (ev) { try { onState(JSON.parse(ev.data)); } catch (e) { /* */ } };
    es.addEventListener("react", function (ev) { try { if (App.onReact) App.onReact(JSON.parse(ev.data)); } catch (e) { /* */ } });
    es.addEventListener("kicked", function () { leave("Odadan çıkarıldın"); });
    es.onerror = function () {
      if (Date.now() - deadCheck < 4000) return;
      deadCheck = Date.now();
      fetch("/api/state?code=" + encodeURIComponent(s.code) + "&id=" + encodeURIComponent(s.id) + "&token=" + encodeURIComponent(s.token), { cache: "no-store" })
        .then(function (r) { if (r.status === 404 || r.status === 403) { if (s.pl) plRejoin(s.name); else leave("Oda artık yok"); } })
        .catch(function () { /* ağ yok, EventSource tekrar dener */ });
    };
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && App.sess) {
      sync();
      if (!es || es.readyState !== 1) connect();
    }
  });
  function leave(msg) {
    saveSess(null); App.sess = null; App.st = null; lastPhase = null;
    if (es) { try { es.close(); } catch (e) { /* */ } es = null; }
    if (App.leagueStop) App.leagueStop();
    if (App.auctionStop) App.auctionStop();
    window.SFX.music(true);
    if (msg) toast(msg);
    renderHome();
  }
  App.leave = leave;


  // Maçtan/kadro ekranından çıkış: yanlışlıkla çıkılmasın diye telefonun kendi onay penceresi sorulur. Yerine otomatik bot geçer.
  App.bindLeave = function (btn) {
    if (App.st && App.st.pl && !App.st.spec) {
      btn.textContent = "Ana ekran";
      btn.onclick = function () { leave(); renderPL(); };
      return;
    }
    btn.onclick = function () {
      if (App.st && App.st.spec) {   // izleyici: bot devralmaz, sadece izlemeyi bırakır
        if (!window.confirm("İzlemeyi bırakmak istediğine emin misin?")) return;
        act({ type: "leave" }).then(function () { leave("İzlemeyi bıraktın"); });
        return;
      }
      if (!window.confirm("Odadan çıkarsan yerine bot geçer ve senin adına oynar. Aynı takma adla odaya tekrar girersen takımını geri alabilirsin. Çıkmak istediğine emin misin?")) return;
      act({ type: "leave" }).then(function () { leave("Odadan çıktın, yerine bot geçti"); });
    };
  };

  // izleyici: kadro kurma ve açık artırma sürerken bekleme ekranı, maçlar başlayınca canlı maç ekranı
  function renderSpecWait() {
    var s = App.st;
    App.app.innerHTML = '<div style="margin:0 0 8px"><button class="sec sm" id="slv">İzlemeyi bırak</button></div>' +
      '<div class="card" style="text-align:center"><div class="mut">İzleyici</div><h2 style="margin:6px 0">Oda ' + esc(s.code) + "</h2>" +
      '<p class="mut">' + (s.phase === "auction" ? "Açık artırma sürüyor." : s.phase === "draft" ? "Oyuncular kadrolarını kuruyor." : "Oyun birazdan başlıyor.") +
      " Maçlar başlayınca burada canlı izleyeceksin ve emoji atabileceksin.</p>" +
      '<div class="mut" style="margin-top:10px">' + s.players.map(function (p) { return esc(p.name) + (p.bot ? " (bot)" : ""); }).join(" · ") + "</div></div>";
    App.bindLeave($("#slv"));
  }

  var firstState = true;
  function onState(s) {
    if (firstState && !samples.length) App.offset = s.now - Date.now();
    firstState = false;
    App.st = s;
    if (s && s.champRec) keepChamps([s.champRec]);
    if (s && s.pl) plKeep(s.pl);
    if (s.phase !== lastPhase) {
      if (lastPhase === "league" || lastPhase === "done") { if (App.leagueStop) App.leagueStop(); }
      if (lastPhase === "auction" && App.auctionStop) App.auctionStop();
      lastPhase = s.phase;
      if (s.spec && s.phase !== "league" && s.phase !== "done") renderSpecWait();
      else if (s.phase === "lobby") renderLobby();
      else if (s.phase === "draft") { Dr.slot = null; Dr.tab = "ST"; renderDraft(); }
      else if (s.phase === "auction") App.renderAuction();
      else App.renderLeague();
    } else {
      if (s.spec && s.phase !== "league" && s.phase !== "done") renderSpecWait();
      else if (s.phase === "lobby") renderLobby();
      else if (s.phase === "draft") refreshDraft();
      else if (s.phase === "auction") App.auctionUpdate();
      else if (App.leagueUpdate) App.leagueUpdate();
    }
  }

  /* ---------- giriş ---------- */
  var Ro = { open: false, tab: "ST" };
  function rosterHTML() {
    var tabs = TABS.map(function (t) { return '<button class="' + (Ro.tab === t ? "on" : "") + '" data-rt="' + t + '">' + D.LABEL[t] + "</button>"; }).join("");
    var out;
    {
      out = D.PLAYERS.filter(function (p) { return !p.auc && p.pos.indexOf(Ro.tab) >= 0; }).sort(function (a, b) { return b.ovr - a.ovr || a.price - b.price; }).map(function (p) {
        return '<div class="pc ro"><div class="nm">' + avatar(p) + p.flag + " " + esc(p.name) + "<small>" + tagsOf(p) + '</small></div><div class="ov">' + p.ovr + "</div>" +
          '<div class="st">' + statsHTML(p) + '</div><div class="pr">' + p.price + C + "</div></div>";
      }).join("");
    }
    return '<div class="tabs" id="rtabs">' + tabs + "</div>" + out;
  }
  function renderHome() {
    document.body.classList.add("home");
    var code = new URLSearchParams(location.search).get("oda") || "";
    app.innerHTML =
      '<div class="hero"><div class="stars">★ ★ ★ ★ ★ ★ ★ ★</div><h1>Champions<em>League</em></h1>' +
      '</div>' +
      '<div class="card"><label for="nick">Takma adın</label><input id="nick" maxlength="14" autocomplete="off" value="' + esc(loadNick()) + '">' +
      '<button class="wide" id="mk" style="margin-top:14px">Oda kur</button></div>' +
      '<div class="card"><label for="cd">Oda numarası</label><input id="cd" inputmode="numeric" maxlength="4" autocomplete="off" value="' + esc(code) + '">' +
      '<button class="wide sec" id="jn" style="margin-top:14px">Odaya katıl</button></div>' +
      '<p class="mut" style="text-align:center">Kurduğun odanın numarasını arkadaşlarına yolla.</p>' +
      (PL_ON ? '<button class="wide plbtn" id="plb">⚽ ŞAMPİYONLAR LİGİ</button>' : "") +
      '<div class="hbtns"><button class="sec" id="chb">🏆 Şampiyonlar</button><button class="sec" id="tub">❓ Nasıl oynanır</button></div>' +
      '<div class="card"><button class="sec wide rost-h" id="rtog"><span>Oyuncu listesi</span><span>' + (Ro.open ? "−" : "+") + '</span></button>' +
      '<div id="rbody"' + (Ro.open ? "" : ' style="display:none"') + ">" + (Ro.open ? rosterHTML() : "") + "</div></div>";
    $("#rtog").onclick = function () {
      Ro.open = !Ro.open;
      $("#rbody").style.display = Ro.open ? "" : "none";
      $("#rbody").innerHTML = Ro.open ? rosterHTML() : "";
      $("#rtog").lastChild.textContent = Ro.open ? "−" : "+";
    };
    $("#rbody").onclick = function (e) {
      var b = e.target.closest("button[data-rt]"); if (!b) return;
      Ro.tab = b.dataset.rt; $("#rbody").innerHTML = rosterHTML();
      var tb = $("#rtabs"); var on = tb && tb.querySelector(".on"); if (on && on.scrollIntoView) { try { on.scrollIntoView({ block: "nearest", inline: "center" }); } catch (x) { /* */ } }
    };
    $("#chb").onclick = showChamps;
    if ($("#plb")) $("#plb").onclick = function () { var n = $("#nick").value.trim(); if (n) saveNick(n); renderPL(); };
    $("#tub").onclick = function () { showTutorial(0); };
    try { if (!localStorage.getItem("cl_tut")) { localStorage.setItem("cl_tut", "1"); setTimeout(function () { showTutorial(0); }, 400); } } catch (x) { /* */ }
    function nick() { var n = $("#nick").value.trim(); if (!n) { toast("Önce bir takma ad yaz"); return null; } saveNick(n); return n; }
    $("#mk").onclick = function () {
      var n = nick(); if (!n) return;
      post("/api/create", { name: n }).then(function (r) { start(r); }).catch(function (e) { toast(e.message); });
    };
    $("#jn").onclick = function () {
      var n = nick(); if (!n) return;
      var c = $("#cd").value.trim(); if (!/^\d{4}$/.test(c)) { toast("4 haneli oda numarasını yaz"); return; }
      post("/api/join", { name: n, code: c }).then(function (r) {
        start(r);
        if (r.reclaimed) toast("Takımını geri aldın, kaldığın yerden devam");
        else if (r.spec) toast("Oyun başlamış, izleyici olarak katıldın");
      }).catch(function (e) { toast(e.message); });
    };
  }
  /* ---------- kalıcı lig ---------- */
  function plLocal() { try { return JSON.parse(localStorage.getItem("cl_pl") || "null"); } catch (x) { return null; } }
  var plFetching = false;
  function plKeep(P) {   // sunucudaki kayıt telefondakinden yeniyse indir ve sakla
    var loc = plLocal();
    if (plFetching || (loc && (loc.season > P.season || (loc.season === P.season && loc.v >= P.v)))) return;
    plFetching = true;
    fetch("/api/pl/rec", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (b) {
      var l2 = plLocal();
      if (!l2 || b.season > l2.season || (b.season === l2.season && b.v > l2.v)) localStorage.setItem("cl_pl", JSON.stringify(b));
    }).catch(function () { /* */ }).then(function () { plFetching = false; });
  }
  // Şampiyonlar Ligi ana ekrandan kaldırıldı (26 Aralık 2026); kod duruyor, geri açmak için true yap
  var PL_ON = false;
  function plSync() {   // sunucu sıfırlandıysa telefondaki kayıt geri yüklenir
    return fetch("/api/pl", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var loc = plLocal();
      if (loc && (loc.season > d.season || (loc.season === d.season && loc.v !== d.v))) {   // farklıysa gönder; sunucu menajer menajer birleştirir
        return post("/api/pl/sync", loc).then(function () { return fetch("/api/pl", { cache: "no-store" }).then(function (r) { return r.json(); }); });
      }
      if (d.v) plKeep(d);
      return d;
    });
  }
  function plRejoin(name) {
    plSync().catch(function () { /* */ }).then(function () { return post("/api/pl/join", { name: name }); })
      .then(function (r) { if (r && r.token) start(Object.assign(r, { pl: true, name: r.name || name })); else leave(r && r.error ? r.error : "Lige bağlanılamadı"); })
      .catch(function (e) { if (e && e.message && e.message !== "Failed to fetch") leave(e.message); else setTimeout(function () { plRejoin(name); }, 3000); });
  }
  /* ---------- telefon bildirimleri (Android: Chrome; iPhone: ana ekrana eklenmiş uygulama, iOS 16.4+) ---------- */
  var IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function isStandalone() { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  function pushOK() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function u8(s) { var b = atob((s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function b64u(buf) { var a = new Uint8Array(buf), s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function pushReg() { return navigator.serviceWorker.register("/sw.js").then(function () { return navigator.serviceWorker.ready; }); }
  // aboneliği kur ya da tazele; sunucu anahtarı değiştiyse yeniden abone olur. ask: kullanıcı dokundu (izin sorulabilir)
  function pushSubscribe(name, ask) {
    return fetch("/api/push/key", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (k) {
      return pushReg().then(function (reg) {
        return reg.pushManager.getSubscription().then(function (s) {
          var cur = s && s.options && s.options.applicationServerKey;
          if (s && cur && b64u(cur) !== k.key) return s.unsubscribe().then(function () { return null; });
          return s;
        }).then(function (s) {
          if (s) return s;
          if (!ask && Notification.permission !== "granted") return null;
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(k.key) });
        });
      });
    }).then(function (s) {
      if (!s) return null;
      var j = s.toJSON();
      return post("/api/push/sub", { name: name, sub: { endpoint: j.endpoint, keys: j.keys } }).then(function () { return s; });
    });
  }
  function pushCard(name) {
    var el = $("#plpush"); if (!el) return;
    var head = '<h3 style="margin:0 0 6px">🔔 Bildirimler</h3><p class="mut" style="font-size:13px;margin:0 0 10px">Maçından 10 dakika önce, transfer penceresi açılınca ve kapanmadan 1 saat önce telefonuna haber gelir.</p>';
    var draw = function (body) { if ($("#plpush")) $("#plpush").innerHTML = head + body; };
    if (!pushOK()) {
      if (IOS && !isStandalone()) draw('<ol class="au-rules" style="margin:0;padding-left:18px"><li>Bu sayfayı <b>Safari</b>\'de aç.</li><li>Alttaki <b>Paylaş</b> düğmesine (□↑) dokun.</li><li><b>Ana Ekrana Ekle</b>\'yi seç.</li><li>Ana ekrandaki <b>Champions</b> simgesinden oyunu aç, aynı takma adla gir ve buradan <b>Bildirimleri aç</b>\'a dokun.</li></ol><p class="mut" style="font-size:12px;margin:8px 0 0">iPhone bildirimleri yalnızca ana ekrana eklenen uygulamada çalışır (iOS 16.4 ve üstü).</p>');
      else if (IOS) draw('<p class="mut" style="margin:0">Bildirimler için iOS 16.4 veya üstü gerekiyor. Ayarlar → Genel → Yazılım Güncelleme.</p>');
      else draw('<p class="mut" style="margin:0">Bu tarayıcı bildirim desteklemiyor. Oyunu <b>Chrome</b> ile aç.</p>');
      return;
    }
    if (Notification.permission === "denied") { draw('<p class="mut" style="margin:0">Bildirim izni kapalı. Telefon ayarlarından bu uygulamaya (ya da tarayıcıda bu siteye) bildirim izni ver, sonra sayfayı yenile.</p>'); return; }
    pushReg().then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) {
      if (s && Notification.permission === "granted") {
        draw('<div class="row" style="justify-content:space-between;align-items:center"><b style="color:var(--acc)">✓ Bildirimler açık</b><button class="sec sm" id="pushoff">Kapat</button></div>');
        $("#pushoff").onclick = function () {
          var ep = s.endpoint;
          s.unsubscribe().catch(function () { /* */ }).then(function () { return post("/api/push/unsub", { endpoint: ep }); }).catch(function () { /* */ }).then(function () { toast("Bildirimler kapatıldı"); pushCard(name); });
        };
        return;
      }
      draw('<button class="wide" id="pushon">🔔 Bildirimleri aç</button>');
      $("#pushon").onclick = function () {
        var b = $("#pushon"); b.disabled = true; b.textContent = "Açılıyor…";
        var ask = Notification.permission === "granted" ? Promise.resolve("granted") : Notification.requestPermission();
        Promise.resolve(ask).then(function (p) {
          if (p !== "granted") { toast("Bildirim izni verilmedi"); pushCard(name); return; }
          return pushSubscribe(name, true).then(function (sub) { toast(sub ? "Bildirimler açıldı 🔔" : "Bildirimler açılamadı"); pushCard(name); });
        }).catch(function (e) { toast(e && e.message ? e.message : "Bildirimler açılamadı"); pushCard(name); });
      };
    }).catch(function () { draw('<p class="mut" style="margin:0">Bildirimler şu an kurulamadı, sayfayı yenileyip tekrar dene.</p>'); });
  }
  // saat eki: 19:00'da, 12:00'de, 15:00'te, 11:59'da
  function plAt(t) { var x = plDay(t), m = /(\d\d):(\d\d)$/.exec(x), n = m ? (+m[2] || +m[1]) : 0, l = n % 10 || n % 100 || 0;
    var E = { 0: "da", 1: "de", 2: "de", 3: "te", 4: "te", 5: "te", 6: "da", 7: "de", 8: "de", 9: "da", 10: "da", 20: "de", 30: "da", 40: "ta", 50: "de" };
    return x + "'" + (E[l] || "da"); }
  function plHours(d, bold) {
    var h = (d.hours || [12, 15, 19]).map(function (x) { var s = (x < 10 ? "0" : "") + x + ":00"; return bold ? "<b>" + s + "</b>" : s; });
    return h.length > 1 ? h.slice(0, -1).join(", ") + " ve " + h[h.length - 1] : h.join("");
  }
  function plDay(t) { return new Date(t).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }); }
  function renderPL() {
    document.body.classList.remove("home");
    app.innerHTML = '<div style="margin:0 0 8px"><button class="sec sm" id="plback">← Ana ekran</button></div><div class="card"><p class="mut">Lig yükleniyor…</p></div>';
    $("#plback").onclick = renderHome;
    plSync().then(function (d) {
      var nick = loadNick(), nk = nick.toLocaleLowerCase("tr");
      var mine = d.managers.some(function (m) { return m.name.toLocaleLowerCase("tr") === nk; });
      var build = d.phase === "draft" && !d.tw, now = App.now();
      var st = build ? "Kadro kurma açık · İlk maç <b>" + plWhen(d.start) + '</b><div class="plcd"><small>Kadro kurmanın bitmesine</small><b id="plcd">' + fmtClock(d.start - now) + "</b></div>"
        : d.tw ? "Devre arası transfer açık · Kapanış <b>" + plWhen(d.until) + "</b>"
        : d.phase === "done" ? "Sezon bitti · Yeni sezon birazdan açılacak"
        : "Lig sürüyor · Maçlar her gün " + plHours(d, true) + " · Son hafta " + plWhen(d.end);
      var btn = mine ? "Ligime gir" : build ? (d.managers.length >= d.teams ? "Lig dolu · İzle" : "Lige katıl") : "Ligi izle";
      var mg = d.managers.map(function (m) { return '<span class="chip ' + (m.ready ? "ok" : "") + '">' + (m.ready ? "✓ " : "") + esc(m.name) + (build && !m.ready ? " " + m.filled + "/11" : "") + "</span>"; }).join("") || '<span class="mut">Henüz kimse katılmadı</span>';
      var ch = d.champs.slice().reverse().map(function (c) {
        return "<li><b>Sezon " + c.season + "</b> · " + esc(c.name) + (c.bot ? ' <span class="mut">(bot)</span>' : "") + (c.unbeaten ? ' <span class="unb">YENİLMEZ</span>' : "") + ' <span class="mut">· ' + c.pts + " puan</span></li>";
      }).join("");
      app.innerHTML = '<div style="margin:0 0 8px"><button class="sec sm" id="plback">← Ana ekran</button></div>' +
        '<div class="card"><h2 style="margin:0 0 6px">⚽ Şampiyonlar Ligi · Sezon ' + d.season + '</h2><div style="margin:0 0 10px">' + st + "</div>" +
        '<label for="pln">Takma adın</label><input id="pln" maxlength="14" autocomplete="off" value="' + esc(nick) + '">' +
        '<button class="wide" id="plgo" style="margin-top:10px">' + btn + "</button>" +
        '<p class="mut" style="font-size:12px;margin:8px 0 0">Aynı takma adla her girişinde kendi takımına ulaşırsın.</p></div>' +
        (mine ? '<div class="card" id="plpush"></div>' : "") +
        '<div class="card"><h3 style="margin:0 0 8px">Menajerler (' + d.managers.length + "/" + d.teams + ')</h3><div class="chips">' + mg + "</div>" +
        (build ? '<p class="mut" style="font-size:12px;margin:8px 0 0">İlk maç saatinde eksik kalan yerler orta seviye botlarla tamamlanır.</p>' : "") + "</div>" +
        '<div class="card"><h3 style="margin:0 0 6px">📜 Lig kuralları</h3><ul class="au-rules">' +
        "<li><b>Bütçe:</b> Herkese 100 M€. Oyuncu fiyatları güce göre (ör. 88 güç 8 M€, 95 güç 23 M€). Aynı oyuncu birden fazla takımda olabilir, diziliş serbest.</li>" +
        "<li><b>Kadro kurma:</b> İlk maç saatine kadar istediğin kadar değiştirebilirsin. Kadrolar o saate kadar gizli; eksik kalan yerlere ucuz oyuncu girer, 14 takıma tamamlanmayan yerler orta seviye botlarla dolar.</li>" +
        "<li><b>Maç saatleri:</b> Her gün " + plHours(d) + " saatlerinde ligin bir haftası (" + (d.teams / 2) + " maç, arka arkaya yaklaşık 6 dakika) oynanır. Günde " + (d.hours || [0, 0, 0]).length + " hafta." + (d.end ? " Son hafta: " + plDay(d.end) + "." : "") + (d.fin ? " 1. ve 2. eşit puanla biterse final " + plDay(d.fin) + "." : "") + " Ekranda olmasan da maçlar oynanır; puan tablosu, fikstür ve tekrarlar her zaman açık.</li>" +
        "<li><b>Maç primi:</b> Ev galibiyeti 1 M€, deplasman galibiyeti 2 M€, beraberlik 0,5 M€. Para maç biter bitmez eklenir; ilk yarının parası devre arası bütçene katılır.</li>" +
        "<li><b>Güç dengesi:</b> Takım gücü 11'in ortalaması. Güçlü takımın kazanma oranı: 1-2 fark %50, 2-3 fark %60, 3-4 fark %70, 4-5 fark %80, 5+ fark %90. 1'den az farkta maç tamamen açık.</li>" +
        "<li><b>Kırmızı kart:</b> Ligde daha seyrek çıkar ama cezası ağırdır: atılan oyuncu ne kadar iyiyse takım o maç o kadar zayıflar.</li>" +
        "<li><b>Kilit:</b> İlk maçtan devre arasına kadar kadro değişmez.</li>" +
        (d.half ? "<li><b>Devreler:</b> İlk yarı 1–" + d.half + ". hafta, ikinci yarı " + (d.half + 1) + "–" + d.rounds + ". hafta. Her takım herkesle bir kez evinde, bir kez deplasmanda oynar.</li>" : "") +
        "<li><b>Devre arası:</b> " + (d.twFrom ? d.half + ". hafta (" + plDay(d.twFrom) + ") maçları bitince transfer açılır, " + plAt(d.twTo - 60000) + " kapanır; ikinci yarı " + plAt(d.twTo) + " başlar." : "İlk yarı bitince bir sonraki maç saatine kadar transfer açık.") + " Kalan paranla sınırsız alım-satım; satılan oyuncunun alış fiyatının %90'ı geri gelir.</li>" +
        "<li><b>Şampiyonluk:</b> 1. ve 2. eşit puanla biterse final oynanır (berabere biterse uzatma ve penaltılar). Şampiyon aşağıdaki listeye yazılır, sonra yeni sezonun kadro kurma dönemi açılır.</li>" +
        "<li><b>Giriş:</b> Aynı takma adla her girişinde kendi takımına ulaşırsın.</li></ul></div>" +
        '<div class="card"><h3 style="margin:0 0 6px">🏆 Lig şampiyonları</h3>' + (ch ? '<ul class="chl">' + ch + "</ul>" : '<p class="mut">İlk şampiyon bu sezon belli olacak.</p>') + "</div>";
      $("#plback").onclick = renderHome;
      if (mine) {
        pushCard(nick);
        // izin daha önce verildiyse abonelik sessizce tazelenir (sunucu anahtarı değiştiyse yeniden kurulur)
        if (pushOK() && Notification.permission === "granted") pushSubscribe(nick, false).catch(function () { /* */ });
      }
      if (build) {   // canlı geri sayım
        var cdT = setInterval(function () {
          var el = $("#plcd"); if (!el) { clearInterval(cdT); return; }
          var lft = d.start - App.now(); el.textContent = fmtClock(lft);
          if (lft <= 0) { clearInterval(cdT); renderPL(); }
        }, 1000);
      }
      $("#plgo").onclick = function () {
        var n = $("#pln").value.trim(); if (!n) { toast("Önce bir takma ad yaz"); return; }
        saveNick(n); window.SFX.unlock();
        post("/api/pl/join", { name: n }).then(function (r) {
          if (!r || !r.token) { toast(r && r.error ? r.error : "Lige girilemedi"); return; }
          start(Object.assign(r, { pl: true, name: r.name || n }));
        }).catch(function (e) { toast(e.message); });
      };
    }).catch(function () { app.innerHTML = '<div class="card"><p>Lig bilgisi alınamadı.</p><button class="wide" id="plr">Tekrar dene</button></div>'; $("#plr").onclick = renderPL; });
  }
  App.renderPL = renderPL;
  if (PL_ON) setTimeout(function () { plSync().catch(function () { /* */ }); }, 2500);

  /* ---------- şampiyonlar (kalıcı kayıt) ---------- */
  function modal(html) {
    var m = document.createElement("div"); m.className = "mdl";
    m.innerHTML = '<div class="mdc">' + html + "</div>";
    m.onclick = function (e) { if (e.target === m || e.target.closest("[data-x]")) m.remove(); };
    document.body.appendChild(m); return m;
  }
  // telefondaki yedek: sunucu sıfırlanırsa kayıtlar buradan geri yüklenir
  function localChamps() { try { return JSON.parse(localStorage.getItem("cl_champs") || "[]"); } catch (x) { return []; } }
  function keepChamps(list) {
    var cur = localChamps(), ids = {}; cur.forEach(function (c) { ids[c.id] = 1; });
    var add = (list || []).filter(function (c) { return c && c.id && !ids[c.id]; });
    if (!add.length) return;
    cur = cur.concat(add).sort(function (a, b) { return a.at - b.at; }).slice(-150);
    try { localStorage.setItem("cl_champs", JSON.stringify(cur)); } catch (x) { /* */ }
  }
  // sunucudaki listeyi al, telefonda olup sunucuda olmayanları geri gönder, iki tarafı eşitle
  function syncChamps() {
    var get = function () { return fetch("/api/champs", { cache: "no-store" }).then(function (r) { return r.json(); }); };
    return get().then(function (d) {
      var have = {}; (d.all || []).forEach(function (c) { have[c.id] = 1; });
      keepChamps(d.all);
      var miss = localChamps().filter(function (c) { return !have[c.id]; });
      if (!miss.length) return d;
      return post("/api/champs", { list: miss }).then(function (r) { return r && r.added ? get() : d; }).catch(function () { return d; });
    });
  }
  setTimeout(function () { syncChamps().catch(function () { /* */ }); }, 1500);
  function showChamps() {
    var m = modal('<h3>🏆 Şampiyonlar</h3><p class="mut">Yükleniyor…</p>');
    syncChamps().then(function (d) {
      var c = m.querySelector(".mdc");
      if (!d.table.length) { c.innerHTML = '<h3>🏆 Şampiyonlar</h3><p class="mut">Henüz kayıtlı şampiyonluk yok. İlk kupayı kim kaldıracak?</p><button class="wide" data-x>Kapat</button>'; return; }
      var medal = ["🥇", "🥈", "🥉"];
      c.innerHTML = '<h3>🏆 Şampiyonlar</h3><table class="cht"><tr><th></th><th>Menajer</th><th>Kupa</th></tr>' +
        d.table.map(function (r, i) {
          return "<tr><td>" + (medal[i] || i + 1) + "</td><td>" + esc(r.name) + (r.unb ? ' <span class="unb" title="Yenilmez şampiyonluk">YENİLMEZ' + (r.unb > 1 ? " ×" + r.unb : "") + "</span>" : "") + '</td><td class="pt">' + r.n + "</td></tr>";
        }).join("") + "</table>" +
        '<h4 style="margin:14px 0 6px">Son şampiyonlar</h4><ul class="chl">' + d.recent.map(function (r) {
          var dt = new Date(r.at);
          return "<li><b>" + esc(r.name) + "</b>" + (r.unbeaten ? ' <span class="unb">YENİLMEZ</span>' : "") + '<span class="mut"> · ' + dt.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }) + " · " + r.players + " kişi</span></li>";
        }).join("") + "</ul>" +
        '<button class="wide" data-x style="margin-top:10px">Kapat</button>';
    }).catch(function () { var c = m.querySelector(".mdc"); c.innerHTML = '<h3>🏆 Şampiyonlar</h3><p class="mut">Liste alınamadı, biraz sonra tekrar dene.</p><button class="wide" data-x>Kapat</button>'; });
  }
  /* ---------- kısa öğretici ---------- */
  var TUT = [
    ["⚽ Hoş geldin!", "Arkadaşlarınla kadro kurup lig oynadığın bir menajerlik oyunu. Biri oda kurar, diğerleri 4 haneli oda numarasıyla katılır. Eksik kişinin yerine bot eklenebilir."],
    ["🧩 Kadro türleri", "<b>Kendi kadronu kur:</b> dizilişini ve 11'ini kendin seçersin.<br><b>Rastgele kadro:</b> kadro ve diziliş kurayla gelir.<br><b>Açık artırma:</b> herkes aynı bütçeyle oyuncular için yarışır."],
    ["💰 Açık artırma", "Kaleciden forvete her mevki için bir tur yapılır. <b>Standart turda</b> sırayla teklif verirsin; pas geçersen kalan en düşük oyuncuyu alır, teklifinin yarısını geri alırsın. <b>Kapalı teklifte</b> herkes gizli teklif verir. <b>Tek teklifte</b> herkes bir kez açık teklif verir."],
    ["🔁 Devre arası transferi", "Açık artırma modunda ligin ilk yarısı bitince transfer penceresi açılır. Oyun oyuncularına fiyat teklif eder, istersen birini satarsın. Sonra her mevki için turlar yapılır; parası olan 1 oyuncu alıp kimi çıkaracağını seçer. İstemeyen \"Katılmıyorum\" der."],
    ["🏆 Lig ve şampiyonluk", "Herkes herkesle iç ve dış sahada oynar. Galibiyet 3, beraberlik 1 puan. 1. ve 2. eşit puanla biterse final oynanır; final berabere biterse 2x15 uzatma, yine eşitse penaltılar. Şampiyonluklar ana ekrandaki 🏆 Şampiyonlar listesine kalıcı olarak yazılır (en az 4 takımlı oyunlarda; botlar da sayılır, şampiyon gerçek oyuncu olmalı)."]
  ];
  function showTutorial(i) {
    var old = document.querySelector(".mdl.tut"); if (old) old.remove();
    var t = TUT[i], last = i === TUT.length - 1;
    var m = modal('<div class="tdots">' + TUT.map(function (x, k) { return '<i class="' + (k === i ? "on" : "") + '"></i>'; }).join("") + "</div><h3>" + t[0] + '</h3><p class="tx">' + t[1] + "</p>" +
      '<div class="tnav">' + (i > 0 ? '<button class="sec" data-tp>Geri</button>' : '<button class="sec" data-x>Atla</button>') + '<button data-tn>' + (last ? "Başla" : "İleri") + "</button></div>");
    m.classList.add("tut");
    m.querySelector("[data-tn]").onclick = function () { m.remove(); if (!last) showTutorial(i + 1); };
    var bp = m.querySelector("[data-tp]"); if (bp) bp.onclick = function () { m.remove(); showTutorial(i - 1); };
  }
  App.showTutorial = showTutorial;
  function start(r) {
    App.sess = { code: r.code, id: r.id, token: r.token, pl: !!r.pl, name: r.name || "" };
    saveSess(App.sess); firstState = true; lastPhase = null;
    try { history.replaceState(null, "", location.pathname + "?oda=" + r.code); } catch (e) { /* */ }
    window.SFX.unlock();
    connect();
  }

  /* ---------- oda ---------- */
  function renderLobby() {
    document.body.classList.remove("home");
    var s = App.st, host = s.host === s.you;
    var link = location.origin + location.pathname + "?oda=" + s.code;
    var list = s.players.map(function (p) {
      var kick = host && p.id !== s.you ? '<button class="sec sm" data-kick="' + p.id + '">Çıkar</button>' : "";
      return '<li><span class="dot ' + (p.on ? "on" : "") + '"></span><span class="sp">' + esc(p.name) + (p.id === s.you ? " (sen)" : "") + '</span>' +
        (p.id === s.host ? '<span class="tag host">Kurucu</span>' : "") + (p.bot ? '<span class="tag">Bot</span>' : "") + kick + '</li>';
    }).join("");
    var BMTXT = { mix: "Karışık", sealed: "Hepsi kapalı teklif", single: "Hepsi tek teklif" };
    var modeTxt = s.mode === "random" ? "Rastgele kadro, Rastgele diziliş" : s.mode === "auction" ? "Açık artırma ile kur" : "Kendi kadronu kur";
    var durTxt = { 600: "10 dakika", 120: "2 dakika", 30: "30 saniye (deneme)" }[s.draftSec] || "";
    var hostUI = host ?
      '<div class="row" style="margin-top:12px"><button class="sec sm sp" id="addbot">+ Bot ekle</button></div>' +
      '<label for="mode">Kadro türü</label><select id="mode"><option value="normal">Kendi kadronu kur</option><option value="random">Rastgele kadro, Rastgele diziliş</option><option value="auction">Açık artırma ile kur</option></select>' +
      (s.mode !== "auction" ? "" : '<label for="bm">Teklif türü</label><select id="bm"><option value="mix">Karışık (standart + kapalı + tek teklif)</option><option value="sealed">Hepsi kapalı teklif</option><option value="single">Hepsi tek teklif</option></select>') +
      (s.mode !== "normal" ? "" : '<label for="dur">Kadro kurma süresi</label><select id="dur"><option value="600">10 dakika</option><option value="120">2 dakika</option><option value="30">30 saniye (deneme)</option></select>') +
      '<button class="wide" id="go" style="margin-top:14px"' + (s.players.length < 2 ? " disabled" : "") + '>' + (s.mode === "random" ? "Rastgele kadrolarla başlat" : s.mode === "auction" ? "Açık artırmayı başlat" : "Kadro kurmayı başlat") + '</button>' +
      (s.players.length < 2 ? '<p class="mut">En az 2 menajer gerekir, bot ekleyebilirsin.</p>' : "") :
      '<p class="mut" style="margin-top:12px">Kadro türü: <b>' + modeTxt + '</b>' + (s.mode !== "auction" ? "" : " · Teklif: <b>" + BMTXT[s.bidMode || "mix"] + "</b>") + (s.mode !== "normal" ? "" : " · Süre: <b>" + durTxt + "</b>") + '</p>' +
      '<p class="mut">Odayı kuran kişinin başlatması bekleniyor…</p>';
    app.innerHTML =
      '<div class="topbar"><div class="sp">ODA</div><button class="sec sm" id="lv">Çık</button></div>' +
      '<div class="card"><div class="mut" style="text-align:center">Oda numarası</div><div class="code">' + esc(s.code) + '</div>' +
      '<div class="row" style="margin-top:10px"><button class="sec sm sp" id="cp">Linki kopyala</button>' +
      (navigator.share ? '<button class="sec sm sp" id="sh">Paylaş</button>' : "") + '</div>' +
      '<p class="mut" style="word-break:break-all;margin:10px 0 0;text-align:center">' + esc(link) + '</p></div>' +
      '<h2>Menajerler (' + s.players.length + '/' + (s.mode === "auction" ? 12 : 10) + ')</h2><div class="card"><ul class="plist">' + list + '</ul>' + hostUI + '</div>';
    if (host) { $("#mode").value = s.mode || "normal"; if ($("#dur")) $("#dur").value = String(s.draftSec); if ($("#bm")) $("#bm").value = s.bidMode || "mix"; }
    $("#cp").onclick = function () {
      var ok = function () { toast("Link kopyalandı"); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(ok).catch(function () { toast("Linki elle kopyala"); });
      else toast("Linki elle kopyala");
    };
    var sh = $("#sh"); if (sh) sh.onclick = function () { navigator.share({ title: "Champions League", text: "Odaya gel: " + s.code, url: link }).catch(function () { /* */ }); };
    $("#lv").onclick = function () { act({ type: "leave" }).then(function () { leave(); }); };
    if (host) {
      $("#addbot").onclick = function () { act({ type: "bot" }); };
      $("#mode").onchange = function (e) { act({ type: "cfg", mode: e.target.value }); };
      if ($("#bm")) $("#bm").onchange = function (e) { act({ type: "cfg", bidMode: e.target.value }); };
      if ($("#dur")) $("#dur").onchange = function (e) { act({ type: "cfg", draftSec: Number(e.target.value) }); };
      $("#go").onclick = function () { window.SFX.unlock(); act({ type: "start" }); };
    }
    document.querySelectorAll("[data-kick]").forEach(function (b) { b.onclick = function () { act({ type: "kick", pid: b.dataset.kick }); }; });
  }

  /* ---------- kadro kurma ---------- */
  var Dr = { slot: null, tab: "ST" };
  var SIDE_L = ["LB", "LW", "LWB"], SIDE_R = ["RB", "RW", "RWB"];
  var ROLE_TAB = { GK: "GK", CB: "CB", RB: "RB", LB: "LB", RWB: "RB", LWB: "LB", DM: "DM", CM: "CM", AM: "AM", RW: "RW", LW: "LW", ST: "ST" };
  var TABS = ["GK", "CB", "RB", "LB", "DM", "CM", "AM", "RW", "LW", "ST"];
  var roleMin = {};
  Object.keys(D.ACCEPT).forEach(function (r) { roleMin[r] = Math.min.apply(null, D.PLAYERS.filter(function (p) { return D.eligible(r, p); }).map(function (p) { return p.price; })); });

  function me() { return App.st.players.find(function (p) { return p.id === App.st.you; }); }
  // kalıcı lig: M€ fiyatları, 100 M€ bütçe; devre arasında satılan oyuncunun alış fiyatının %10'u kesilir
  function isPL() { return !!(App.st && App.st.pl); }
  function priceOf(p) { return isPL() ? D.plPrice(p.ovr) : p.price; }
  function capOf() { return isPL() ? App.st.pl.budget : D.BUDGET; }   // ligde 100 M€ + ilk yarı maç parası
  function money(v) { return isPL() ? (Math.round(v * 10) / 10) + " M€" : v + C; }
  function sqCost(sq) {
    var c = 0;
    sq.slots.forEach(function (id) { if (id != null) c += priceOf(D.PLAYERS[id]); });
    var h1 = isPL() && App.st.pl.h1;
    if (h1) h1.forEach(function (id) { if (id != null && sq.slots.indexOf(id) < 0) c += Math.round(D.plPrice(D.PLAYERS[id].ovr) * 10) / 100; });
    return Math.round(c * 10) / 10;
  }
  function reserve(sq, skip) {
    var F = D.FORMATIONS[sq.formation], r = 0;
    F.slots.forEach(function (s, i) { if (sq.slots[i] == null && i !== skip) r += isPL() ? 1 : roleMin[s.role]; });
    return r;
  }
  function pickError(sq, idx, p) {
    var F = D.FORMATIONS[sq.formation];
    if (idx < 0 || !F.slots[idx]) return "Boş uygun slot yok";
    if (!D.eligible(F.slots[idx].role, p)) return "Bu mevkide oynayamaz";
    if (sq.slots.some(function (x, i) { return x === p.id && i !== idx; })) return "Zaten kadronda";
    var nx = { formation: sq.formation, slots: sq.slots.slice() }; nx.slots[idx] = p.id;
    if (sqCost(nx) + reserve(nx, -1) > capOf() + 1e-9) return "Bütçe yetmez";
    return null;
  }
  function targetSlot(sq, p) {
    var F = D.FORMATIONS[sq.formation], i;
    if (Dr.slot != null && D.eligible(F.slots[Dr.slot].role, p)) return Dr.slot;
    for (i = 0; i < 11; i++) if (sq.slots[i] == null && D.eligible(F.slots[i].role, p)) return i;
    // dolu ama uygun slot: seçili değilse ilk uygun dolu slota yazmayız
    return -1;
  }
  function fmtClock(ms) {   // geri sayım: 1g 02:03:04 / 02:03:04
    var s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (d ? d + "g " : "") + p(h) + ":" + p(m) + ":" + p(x);
  }
  App.fmtClock = fmtClock;
  function fmtLong(ms) { var m = Math.floor(ms / 60000), h = Math.floor(m / 60); return h >= 24 ? Math.floor(h / 24) + "g " + (h % 24) + "sa" : h + "sa " + (m % 60) + "dk"; }
  App.fmtLong = fmtLong;
  function plWhen(t) { return new Date(t).toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }); }
  App.plWhen = plWhen;
  function fmtT(ms) { ms = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(ms / 60)).padStart(2, "0") + ":" + String(ms % 60).padStart(2, "0"); }

  function renderDraft() {
    document.body.classList.remove("home");
    app.innerHTML =
      '<div style="margin:0 0 8px"><button class="sec sm" id="dlv">Odadan çık</button></div>' +
      '<div class="sticky"><div class="row"><div class="stat"><small>Süre</small><b id="tm">--:--</b></div><div class="sp"></div>' +
      '<div class="stat"><small>Bütçe</small><b id="bd">' + money(capOf()) + '</b></div><div class="stat"><small>Kadro</small><b id="ct">0/12</b></div>' +
      '<div class="stat"><small>Ort. güç</small><b id="av">–</b></div></div><div class="forms" id="forms"></div></div>' +
      (isPL() ? '<div class="card plinfo" id="plinfo"></div>' : "") +
      '<div class="chips" id="others" style="margin-top:8px"></div>' +
      '<div class="pitch" id="pitch"></div><div class="bar" id="sbar"></div>' +
      '<div class="tabs" id="tabs"></div><div id="plist"></div>' +
      '<div class="foot"><button id="rd" class="wide">Hazırım</button></div>';
    $("#forms").onclick = function (e) { var b = e.target.closest("button[data-f]"); if (b) { Dr.slot = null; act({ type: "formation", f: b.dataset.f }); } };
    $("#pitch").onclick = function (e) {
      var b = e.target.closest("button[data-i]"); if (!b) return;
      var i = Number(b.dataset.i), F = D.FORMATIONS[me().squad.formation];
      Dr.slot = Dr.slot === i ? null : i;
      if (Dr.slot != null) Dr.tab = ROLE_TAB[F.slots[i].role];
      refreshDraft();
    };
    $("#tabs").onclick = function (e) { var b = e.target.closest("button[data-t]"); if (b) { Dr.tab = b.dataset.t; refreshDraft(); } };
    $("#plist").onclick = onListClick;
    $("#sbar").onclick = function (e) {
      if (e.target.closest("#clr") && Dr.slot != null) { act({ type: "clear", slot: Dr.slot }); }
    };
    App.bindLeave($("#dlv"));
    $("#rd").onclick = function () {
      var m = me();
      window.SFX.unlock();
      if (m.ready) act({ type: "ready", v: false });
      else act({ type: "ready", v: true });
    };
    refreshDraft();
  }

  function onListClick(e) {
    var sq = me().squad;
    var pb = e.target.closest("[data-p]");
    if (!pb) return;
    var p = D.PLAYERS[Number(pb.dataset.p)];
    var at = sq.slots.indexOf(p.id);
    if (at >= 0) { act({ type: "clear", slot: at }); return; }
    var idx = targetSlot(sq, p);
    var err = pickError(sq, idx, p);
    if (err) { toast(idx < 0 ? "Bu oyuncu için boş slot yok. Önce bir slota dokun" : err); return; }
    Dr.slot = null;
    act({ type: "pick", slot: idx, pid: p.id });
  }

  function slotPos(F, i) {
    var s = F.slots[i], rowRoles = F.rows[s.row];
    var y = 9 + s.row * (82 / (F.rows.length - 1));
    var x;
    if (SIDE_L.indexOf(s.role) >= 0) x = 11;
    else if (SIDE_R.indexOf(s.role) >= 0) x = 89;
    else {
      var centers = rowRoles.filter(function (r) { return SIDE_L.indexOf(r) < 0 && SIDE_R.indexOf(r) < 0; });
      var j = 0;
      for (var c = 0; c < s.col; c++) if (SIDE_L.indexOf(rowRoles[c]) < 0 && SIDE_R.indexOf(rowRoles[c]) < 0) j++;
      var hasSide = centers.length < rowRoles.length;
      var a = hasSide ? 32 : 18, b = hasSide ? 68 : 82;
      x = centers.length === 1 ? 50 : a + (b - a) * j / (centers.length - 1);
    }
    return { x: x, y: y };
  }
  // Oyuncu avatarı: public/photos/<ad>.jpg varsa fotoğraf, yoksa baş harfli renkli daire
  function tier(o) { return o >= 95 ? "g t-e" : o >= 90 ? "g" : o >= 82 ? "s" : "b"; }   // efsane (95+) / altın / gümüş / bronz
  App.tier = tier;
  function avatar(p) {
    var ini = p.name.split(" ").map(function (w) { return w[0]; }).slice(0, 2).join("").toUpperCase();
    var hue = (p.id * 47) % 360;
    return '<span class="av' + (p.ovr ? " t-" + tier(p.ovr) : "") + '" style="background:hsl(' + hue + ',45%,32%)"><i>' + esc(ini) + '</i><img src="/photos/' + D.slug(p.name) + '.jpg" alt="" loading="lazy" onerror="this.remove()"></span>';
  }
  /* salt okunur saha dizilişi (kadro kurma ekranındaki gibi): fotoğraflı oyuncular */
  // takım gücü: ilk 11'in ortalama gücü (kadro tanıtımı ve Kadrolar sekmesi aynı hesabı kullanır)
  App.sqPower = function (sq) {
    var t = 0, n = 0;
    (sq.slots || []).forEach(function (pid) { var p = pid != null && D.PLAYERS[pid]; if (p) { t += p.ovr; n++; } });
    return n ? t / n : 0;
  };
  App.squadPitch = function (sq, o) {
    o = o || {};
    var F = D.FORMATIONS[sq.formation], html = "";
    F.slots.forEach(function (sl, i) {
      var pos = slotPos(F, i), pid = sq.slots[i], p = pid != null ? D.PLAYERS[pid] : null;
      var rt = p && o.ratings ? o.ratings[i] : null;
      html += '<div class="slot ' + (p ? "f " : "") + (o.cur === i ? "cur" : "") + '" style="left:' + pos.x + "%;top:" + pos.y + '%">' +
        '<div class="c' + (p ? " t-" + tier(p.ovr) : "") + '">' + (p ? '<em>' + esc(p.name.split(" ").map(function (w) { return w[0]; }).slice(0, 2).join("").toUpperCase()) + '</em><img src="/photos/' + D.slug(p.name) + '.jpg" alt="" onerror="this.remove()"><b class="ob">' + p.ovr + "</b>" : sl.lab) + "</div><span>" + (p ? esc(App.short(p.name)) : "boş") + "</span>" +
        (rt != null ? '<span class="rt ' + (rt >= 9 ? "mx" : rt >= 7.5 ? "hi" : rt >= 6.3 ? "md" : "lo") + '">' + rt.toFixed(1) + "</span>" : "") + "</div>";
    });
    return '<div class="row sqh" style="margin:4px 0"><b style="font:800 24px var(--fd)">' + esc(sq.formation) + "</b>" + (o.power ? '<span class="sqp">Güç <b>' + App.sqPower(sq).toFixed(1) + "</b></span>" : "") + "</div>" +
      '<div class="pitch ro">' + html + "</div>";
  };
  App.setHTML = function (el, h) { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } };   // aynıysa yeniden çizme
  App.avatar = avatar;
  function tagsOf(p) { return p.pos.map(function (t) { return D.LABEL[t]; }).join("/"); }
  App.tagsOf = tagsOf;
  function statsHTML(p) {
    var items = p.pos[0] === "GK" && p.pos.length === 1 ?
      [["KRT", p.gk], ["PAS", p.pas], ["HIZ", p.pac], ["GÜÇ", p.phy]] :
      [["HIZ", p.pac], ["ŞUT", p.sho], ["PAS", p.pas], ["DRİ", p.dri], ["SAV", p.def], ["GÜÇ", p.phy]];
    return items.map(function (x) { return x[0] + " <b" + (x[1] >= 90 ? ' class="hi"' : "") + ">" + x[1] + "</b>"; }).join(" ") + " BOY <b>" + p.h + "</b>";
  }

  App.statsHTML = statsHTML;
  function refreshDraft() {
    var s = App.st, m = me(), sq = m.squad, F = D.FORMATIONS[sq.formation];
    var filled = sq.slots.filter(function (x) { return x != null; }).length;
    var left = Math.round((capOf() - sqCost(sq)) * 10) / 10;
    $("#bd").innerHTML = money(left); $("#bd").className = left < 0 ? "warn" : "";
    var pli = $("#plinfo");
    if (pli && isPL()) {
      var P = App.st.pl;
      pli.innerHTML = P.tw ? "<b>Devre arası transfer</b> · İlk yarıda maçlardan <b>" + money(P.earnedH1) + "</b> kazandın, bütçene eklendi. Kalan paranla istediğin oyuncuyu al. Sattığın oyuncunun alış fiyatının %90'ı geri gelir. Pencere kapanınca ikinci yarı yeni kadrolarla başlar."
        : "<b>Şampiyonlar Ligi · Sezon " + P.season + "</b> · 100 M€ ile 11'ini kur. İlk maç " + plWhen(P.start) + ". O saate kadar kimse kimsenin kadrosunu göremez; eksik kalan yerlere ucuz oyuncu girer.";
    }
    $("#ct").textContent = filled + "/11";
    var ps = sq.slots.filter(function (x) { return x != null; });
    var avg = ps.length ? ps.reduce(function (a, id) { return a + D.PLAYERS[id].ovr; }, 0) / ps.length : 0;
    if (isPL()) $("#av").innerHTML = ps.length ? avg.toFixed(1).replace(".", ",") + (ps.length < 11 ? '<small class="avn">' + ps.length + "/11</small>" : "") : "–";   // ligde maçlar bu değerle hesaplanır
    else $("#av").textContent = ps.length ? Math.round(avg) : "–";
    $("#forms").innerHTML = D.FORM_NAMES.map(function (n) { return '<button class="' + (n === sq.formation ? "on" : "sec") + '" data-f="' + n + '">' + n + "</button>"; }).join("");
    $("#others").innerHTML = s.players.filter(function (p) { return p.id !== s.you; }).map(function (p) {
      return '<span class="chip ' + (p.ready ? "ok" : "") + '">' + (p.ready ? "✓ " : "") + esc(p.name) + (p.ready || p.bot ? "" : " " + p.filled + "/11") + "</span>";
    }).join("");

    // saha
    var html = "";
    F.slots.forEach(function (sl, i) {
      var pos = slotPos(F, i), pid = sq.slots[i], p = pid != null ? D.PLAYERS[pid] : null;
      html += '<button class="slot ' + (p ? "f " : "") + (Dr.slot === i ? "sel" : "") + '" style="left:' + pos.x + "%;top:" + pos.y + '%" data-i="' + i + '">' +
        '<div class="c' + (p ? " t-" + tier(p.ovr) : "") + '">' + (p ? '<em>' + esc(p.name.split(" ").map(function (w) { return w[0]; }).slice(0, 2).join("").toUpperCase()) + '</em><img src="/photos/' + D.slug(p.name) + '.jpg" alt="" onerror="this.remove()"><b class="ob">' + p.ovr + "</b>" : sl.lab) + "</div><span>" + (p ? esc(App.short(p.name)) : "boş") + "</span></button>";
    });
    App.setHTML($("#pitch"), html);

    // seçili slot çubuğu
    var sb = "";
    if (Dr.slot == null) sb = '<span class="mut">Saha üzerinde bir slota dokun, sonra aşağıdan oyuncu seç. Slot seçmezsen oyuncu ilk uygun boş slota yerleşir.</span>';
    else {
      var role = F.slots[Dr.slot].role, cur = sq.slots[Dr.slot];
      sb = '<span class="sp"><b>' + F.slots[Dr.slot].labLong + "</b>" + (cur != null ? " — " + esc(D.PLAYERS[cur].name) : " — boş") + "</span>" +
        (cur != null ? '<button class="sec sm" id="clr">Çıkar</button>' : "");
    }
    App.setHTML($("#sbar"), sb);

    // sekmeler
    $("#tabs").innerHTML = TABS.map(function (t) { return '<button class="' + (Dr.tab === t ? "on" : "") + '" data-t="' + t + '">' + D.LABEL[t] + "</button>"; }).join("");

    // liste
    var out = "";
    {
      var list = D.PLAYERS.filter(function (p) { return !p.auc && p.pos.indexOf(Dr.tab) >= 0; }).sort(function (a, b) { return b.ovr - a.ovr || priceOf(a) - priceOf(b); });
      out = list.map(function (p) {
        var inSq = sq.slots.indexOf(p.id) >= 0, idx = inSq ? -2 : targetSlot(sq, p);
        var ok = inSq || (idx >= 0 && !pickError(sq, idx, p));
        return '<div class="pc t-' + tier(p.ovr) + ' ' + (inSq ? "in " : "") + (ok ? "" : "dis") + '" data-p="' + p.id + '"><div class="nm">' + avatar(p) + p.flag + " " + esc(p.name) + "<small>" + tagsOf(p) + '</small></div><div class="ov">' + p.ovr + "</div>" +
          '<div class="st">' + statsHTML(p) + '</div><div class="pr">' + (inSq ? "✓ " : "") + money(priceOf(p)) + "</div></div>";
      }).join("");
    }
    App.setHTML($("#plist"), out);

    // hazır düğmesi
    var rd = $("#rd"), full = sq.slots.every(function (x) { return x != null; });
    rd.textContent = m.ready ? "Hazırsın ✓ (bozmak için dokun)" : "Hazırım";
    rd.className = "wide" + (m.ready ? " sec" : "");
    rd.disabled = !m.ready && !full;
    rd.style.display = isPL() && App.st.pl.tw ? "none" : "";
    tickDraft();
  }
  function tickDraft() {
    var s = App.st; if (!s || s.phase !== "draft") return;
    var t = $("#tm"); if (!t) return;
    var left = (s.pl ? s.pl.until : s.draftEndsAt) - App.now();
    t.textContent = left > 3600e3 ? fmtClock(left) : fmtT(left); t.className = left < 30000 ? "warn" : "";
  }
  setInterval(tickDraft, 250);

  // ilk dokunuşta sesleri aç

  /* ---------- ses ayarları (her ekranda sağ altta) ---------- */
  (function () {
    var btn = document.createElement("button"), pan = document.createElement("div");
    btn.id = "vbtn"; btn.type = "button"; btn.setAttribute("aria-label", "Ses ayarları"); var SPK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/></svg>',
      MUT = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
    function icon() { var v = window.SFX.getVol(); btn.innerHTML = (v.mus + v.fan + v.fx) <= 0 ? MUT : SPK; }
    icon();
    pan.id = "vpan"; pan.style.display = "none";
    var rows = [["mus", "Müzik"], ["fan", "Taraftar"], ["fx", "Efektler (gol, düdük…)"]];
    function build() {
      var v = window.SFX.getVol();
      pan.innerHTML = '<div class="vh"><b>Ses ayarları</b><button type="button" id="vx">✕</button></div>' + rows.map(function (r) {
        return '<label><span>' + r[1] + ' <em id="vn-' + r[0] + '">' + v[r[0]] + '</em></span><input type="range" min="0" max="100" step="1" value="' + v[r[0]] + '" data-k="' + r[0] + '"></label>';
      }).join("");
    }
    btn.onclick = function () { if (pan.style.display === "none") { build(); pan.style.display = ""; } else pan.style.display = "none"; };
    pan.addEventListener("input", function (e) {
      var k = e.target.dataset && e.target.dataset.k; if (!k) return;
      window.SFX.setVol(k, Number(e.target.value)); icon(); var n = document.getElementById("vn-" + k); if (n) n.textContent = e.target.value;
    });
    pan.addEventListener("change", function (e) {
      var k = e.target.dataset && e.target.dataset.k; if (!k) return;
      window.SFX.unlock();
      if (k === "fx") window.SFX.pop();
    });
    pan.addEventListener("click", function (e) { if (e.target.id === "vx") pan.style.display = "none"; });
    document.body.appendChild(btn); document.body.appendChild(pan);
  })();

  window.SFX.music(true);   // oyun açılır açılmaz (ilk dokunuştan itibaren) maçlar başlayana kadar çalar
  ["pointerdown", "touchend", "click"].forEach(function (ev) { document.addEventListener(ev, function () { window.SFX.unlock(); }, { passive: true }); });

  App.sync = sync;
  /* ---------- başlangıç ---------- */
  var saved = loadSess();
  if (saved) {
    App.sess = saved;
    fetch("/api/state?code=" + encodeURIComponent(saved.code) + "&id=" + encodeURIComponent(saved.id) + "&token=" + encodeURIComponent(saved.token), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) { saveSess(null); App.sess = null; renderHome(); return; }
        firstState = true; connect();
      }).catch(function () { renderHome(); });
    app.innerHTML = '<div class="hero"><h1>Champions<em>League</em></h1><p>Odaya bağlanılıyor…</p></div>';
  } else renderHome();
})();
