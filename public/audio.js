/* Sesler tarayıcıda üretilir (Web Audio). Kayıt dosyası yok, telif sorunu yok. */
(function () {
  "use strict";
  var ctx = null, master = null, crowdGain = null, noiseBuf = null;
  var soundOn = true, speechOn = true;
  var VOL = { mus: 50, fan: 50, fx: 50, spk: 100 };
  try { var sv = JSON.parse(localStorage.getItem("clvol") || "null"); if (sv) for (var k in VOL) if (typeof sv[k] === "number") VOL[k] = Math.max(0, Math.min(100, sv[k])); } catch (e) { /* */ }
  var topG = null;
  VOL.spk = 100;   // spiker ses ayarı kaldırıldı, hep tam seviye
  function musBase() { return 0.32 * VOL.mus / 100; }
  var crowdTarget = 0;   // sürekli kalabalık uğultusu kapalı; sadece gol/olay anlarında kısa tezahürat

  function ensure() {
    if (!soundOn) return null;
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      try { ctx.onstatechange = function () { /* durum değişince banner kendiliğinden güncellenir */ }; } catch (e) { /* */ }
      master = ctx.createGain(); var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 10; comp.attack.value = 0.003; comp.release.value = 0.2; topG = ctx.createGain(); master.gain.value = 1.7 * VOL.fx / 100; master.connect(topG); topG.connect(comp); comp.connect(ctx.destination);
      var len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== "running") { try { ctx.resume(); } catch (e) { /* */ } return null; } // çalmıyorsa sesi kuyruğa alma, sonradan birikmiş sesler patlamasın
    return ctx;
  }
  function noise() { var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s; }
  function startCrowd() {
    var n = noise(), bp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 520; bp.Q.value = 0.4;
    lp.type = "lowpass"; lp.frequency.value = 1800;
    crowdGain = ctx.createGain(); crowdGain.gain.value = crowdTarget;
    n.connect(bp); bp.connect(lp); lp.connect(crowdGain); crowdGain.connect(master);
    n.start();
  }
  function crowd(level, rise, fall) {
    return;   // uğultu/tezahürat gürültüsü kapalı
    if (!ensure()) return;
    var t = ctx.currentTime, g = crowdGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level, t + (rise || 0.2));
    g.linearRampToValueAtTime(crowdTarget, t + (rise || 0.2) + (fall || 1.5));
  }
  function burst(freq, q, dur, peak, type, when) {
    var t = (when || ctx.currentTime), n = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q || 1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(g); g.connect(master); n.start(t); n.stop(t + dur + 0.05);
  }
  function tone(freq, start, dur, peak, type, slideTo) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master); o.start(start); o.stop(start + dur + 0.05);
  }
  function whistleOne(start, dur, peak) {
    peak = peak * 0.95;   // tüm düdükler %5 kısık
    var o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = 2950;
    l.frequency.value = 32; lg.gain.value = 140; l.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(peak, start + 0.03);
    g.gain.setValueAtTime(peak, start + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master);
    o.start(start); l.start(start); o.stop(start + dur + 0.05); l.stop(start + dur + 0.05);
  }

  // Kendi ses dosyaların: public/sounds/ içine konursa çalınır, yoksa sentetik ses kullanılır
  /* maç ortamı sesi (taraftar.mp3): kısık, döngüde; spiker ve efektlerde daha da kısılır */
  var ambOn = false, ambSrc = null, ambG = null, ambBase = 0.32 * VOL.fan / 100, ambLow = 0.32 * VOL.fan / 400, ambUntil = 0, ambTimer = 0;
  function ambLevel(v, sec) { if (!ambG) return; try { var t = ctx.currentTime; ambG.gain.cancelScheduledValues(t); ambG.gain.setValueAtTime(ambG.gain.value, t); ambG.gain.linearRampToValueAtTime(v, t + sec); } catch (e) { /* */ } }
  function duck(ms) {
    if (!ambG) return;
    var end = Date.now() + ms;
    if (end > ambUntil) ambUntil = end;
    ambLevel(ambLow, 0.12);
    clearTimeout(ambTimer);
    ambTimer = setTimeout(function () { if (Date.now() >= ambUntil - 20) ambLevel(ambBase, 0.8); else duck(ambUntil - Date.now()); }, Math.max(50, ambUntil - Date.now()));
  }
  function ambTry() {
    if (!ambOn || !soundOn || ambSrc) return;
    if (!ensure()) return;
    if (!clips.taraftar) { loadClip("taraftar"); return; }
    ambSrc = ctx.createBufferSource(); ambG = ctx.createGain();
    ambSrc.buffer = clips.taraftar; ambSrc.loop = true;
    ambG.gain.setValueAtTime(0.0001, ctx.currentTime); ambG.gain.linearRampToValueAtTime(ambBase, ctx.currentTime + 1.5);
    ambSrc.connect(ambG); ambG.connect(topG); ambSrc.start();
  }
  function ambStop() {
    if (!ambSrc) return;
    var sr = ambSrc, g = ambG; ambSrc = null; ambG = null;
    try { var t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + 0.8); sr.stop(t + 0.9); } catch (e) { try { sr.stop(); } catch (e2) { /* */ } }
  }
  setInterval(function () { if (ambOn && !ambSrc && ctx) ambTry(); }, 1500);

  var clips = {}, clipTried = {};
  function loadClip(name, tries) {
    if (clipTried[name] || !ctx) return;
    clipTried[name] = true;
    var exts = ["mp3", "m4a", "wav", "ogg"], i = 0, netFail = false;
    (function next() {
      if (i >= exts.length) {
        // ağ hatası olduysa (dosya yok değil) birkaç kez tekrar dene, böylece ses kalıcı olarak eksik kalmaz
        if (netFail && (tries || 0) < 4) setTimeout(function () { clipTried[name] = false; loadClip(name, (tries || 0) + 1); }, 3000);
        return;
      }
      fetch("/sounds/" + name + "." + exts[i++], { cache: "force-cache" }).then(function (r) {
        if (!r.ok) throw 0;
        return r.arrayBuffer();
      }).then(function (buf) {
        return new Promise(function (ok, no) { ctx.decodeAudioData(buf, ok, no); });
      }).then(function (b) { clips[name] = b; }).catch(function (e) { if (e !== 0) netFail = true; next(); });
    })();
  }
  // tek gol sesi: yeni gol klibi başlarken öncekini kısıp keser, üst üste binmesin
  var goalSrc = null, goalG = null, sayTimer = 0;
  function fadeGoal(sec) {
    if (!goalSrc || !ctx) return;
    var s0 = goalSrc, g0 = goalG, t = ctx.currentTime;
    goalSrc = null; goalG = null;
    try { g0.gain.cancelScheduledValues(t); g0.gain.setValueAtTime(g0.gain.value, t); g0.gain.linearRampToValueAtTime(0, t + sec); s0.stop(t + sec + 0.03); } catch (e) { /* */ }
  }
  function playClip(name, vol, track) {
    if (!ensure() || !clips[name]) return false;
    if (track === "goal") fadeGoal(0.18);
    var src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = clips[name]; g.gain.value = vol || 1; src.connect(g); g.connect(master); src.start();
    if (track === "goal") { goalSrc = src; goalG = g; src.onended = function () { if (goalSrc === src) { goalSrc = null; goalG = null; } }; }
    duck(clips[name].duration * 1000 + 300);
    return true;
  }

  // iPhone: ses motoru ancak dokunuş sırasında gerçekten bir ses çalınırsa açılır
  function silentKick() {
    try {
      var b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.start(0);
      if (ctx.state !== "running") ctx.resume();
    } catch (e) { /* */ }
  }
  var voice = null, primed = false;
  function pickVoice() {
    if (voice || !window.speechSynthesis) return;
    try {
      var vs = window.speechSynthesis.getVoices() || [];
      voice = vs.filter(function (v) { return /^tr/i.test(v.lang); })[0] || null;
    } catch (e) { /* */ }
  }
  if (window.speechSynthesis) {
    try { window.speechSynthesis.onvoiceschanged = pickVoice; } catch (e) { /* */ }
    pickVoice();
  }
  // iPhone'da konuşma ancak dokunuş sırasında bir kez başlatılırsa sonradan çalışır
  function primeSpeech() {
    if (primed || !window.speechSynthesis) return;
    primed = true;
    try {
      var u = new window.SpeechSynthesisUtterance("a");
      u.volume = 0; u.lang = "tr-TR";
      window.speechSynthesis.speak(u);
    } catch (e) { /* */ }
  }

  var SFX = {
    unlock: function () { ensure(); if (ctx) { silentKick(); loadClip("gol"); loadClip("sampiyon"); loadClip("hatrick"); loadClip("ronaldo"); loadClip("quaresma"); loadClip("messi"); loadClip("muzik"); loadClip("doktor"); loadClip("taraftar"); for (var q = 1; q <= 12; q++) { loadClip("giris" + q); loadClip("gol" + q); } } primeSpeech(); },
    clip: function (name, vol) { return playClip(name, vol); },
    // gol sesini ve spikeri hemen sustur (özel klip girmeden önce)
    hush: function () {
      fadeGoal(0.12);
      clearTimeout(sayTimer); sayTimer = 0;
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* */ }
    },
    hasClip: function (name) { return !!clips[name]; },
    // şampiyon müziği: sampiyon.mp3 varsa çalar (son saniyede kısılır), yoksa false
    champMusic: function (sec, nm) {
      nm = nm || "sampiyon";
      if (!ensure() || !clips[nm]) return false;
      var t = ctx.currentTime, src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = clips[nm];
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.6, t + 0.15);
      g.gain.setValueAtTime(1.6, t + sec - 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
      src.connect(g); g.connect(master); src.start(t); src.stop(t + sec + 0.05);
      return true;
    },
    // maç girişi: yüklenen giris1..giris12 arasından maç sırasına göre seçer (herkes aynı maçta aynı sesi duyar)
    intro: function (matchIdx, roomCode) {
      var names = Object.keys(clips).filter(function (k) { return /^giris\d+$/.test(k); }).sort();
      if (!names.length) return false;
      // oda ve maç sırasına bağlı sahte rastgelelik: herkes aynı maçta aynı sesi duyar, üst üste aynı klip gelmez
      function pick(i) {
        var h = 2166136261, str = String(roomCode) + ":" + i;
        for (var q = 0; q < str.length; q++) { h ^= str.charCodeAt(q); h = Math.imul(h, 16777619); }
        return (h >>> 0) % names.length;
      }
      var k = pick(matchIdx);
      if (names.length > 1 && matchIdx > 0 && k === pick(matchIdx - 1)) k = (k + 1) % names.length;
      return playClip(names[k], 1);
    },

    hasIntro: function () { return Object.keys(clips).some(function (k) { return /^giris\d+$/.test(k); }); },
    running: function () { return !!ctx && ctx.state === "running"; },
    setSound: function (on) {
      soundOn = !!on;
      if (ctx) { topG.gain.value = on ? 1 : 0; if (on) ensure(); }
      if (!on && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* */ } }
    },
    setSpeech: function (on) { speechOn = !!on; if (!on && window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* */ } } },
    isSound: function () { return soundOn; },
    isSpeech: function () { return speechOn; },
    pass: function () {
      if (!ensure()) return;
      burst(700, 1.2, 0.05, 0.16, "bandpass");
      tone(130, ctx.currentTime, 0.07, 0.12, "sine", 80);
    },
    shot: function () {
      if (!ensure()) return;
      burst(380, 0.8, 0.14, 0.4, "lowpass");
      tone(100, ctx.currentTime, 0.14, 0.3, "sine", 60);
      crowd(0.16, 0.15, 1.2);
    },
    whistle: function (n, len) {
      if (!ensure()) return;
      var t = ctx.currentTime;
      duck((n || 1) * 700 + 400);
      for (var i = 0; i < (n || 1); i++) whistleOne(t + i * ((len || 0.35) + 0.12), len || 0.35, 0.22);
    },
    longWhistle: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      duck(2500);
      whistleOne(t, 0.45, 0.24); whistleOne(t + 0.6, 0.45, 0.24); whistleOne(t + 1.2, 0.9, 0.26);
    },
    save: function () {
      if (!ensure()) return;
      burst(300, 0.8, 0.12, 0.3, "lowpass");
      crowd(0.3, 0.25, 1.4);
    },
    post: function () {
      if (!ensure()) return;
      tone(1150, ctx.currentTime, 0.5, 0.25, "triangle", 900);
      tone(1710, ctx.currentTime, 0.4, 0.12, "sine");
      crowd(0.34, 0.2, 1.4);
    },
    miss: function () { if (!ensure()) return; crowd(0.2, 0.2, 1.2); },
    card: function () { if (!ensure()) return; SFX.whistle(2, 0.18); },
    goal: function (seed, special, who) {
      if (!ensure()) return;
      var t = ctx.currentTime;
      // gol5 yalnızca özel oyuncu (Arda Güler) gol atınca çalar, diğer goller gol1-gol4 arasından seçilir
      var gn = Object.keys(clips).filter(function (k) { return /^gol\d*$/.test(k) && k !== "gol5"; }).sort();
      // öncelik: hat-trick > Cristiano Ronaldo / Messi > Arda Güler (gol5) > rastgele gol1-4
      if (who === "hat" && !clips.hatrick) loadClip("hatrick");   // yüklenmediyse bir sonraki sefere hazır olsun
      var name = (who === "hat" && clips.hatrick) ? "hatrick" : (who === "quaresma" && clips.quaresma) ? "quaresma" : (who === "cr7" && clips.ronaldo) ? "ronaldo" : (who === "messi" && clips.messi) ? "messi" :
        (special && clips.gol5) ? "gol5" : (gn.length ? gn[Math.abs(seed | 0) % gn.length] : null);
      if (name && clips[name]) {
        // kendi klibin çalarken diğer sesler kısık kalır ki spiker net duyulsun
        playClip(name, name === "gol5" ? 2.0 : 1.8, "goal");
        return;
      }
      crowd(1.0, 0.3, 4.5);
      burst(900, 0.5, 2.2, 0.28, "bandpass", t + 0.05);
      var chord = [261.6, 329.6, 392, 523.3];
      chord.forEach(function (f, i) { tone(f, t + 0.1 + i * 0.07, 0.9, 0.1, "sawtooth"); });
      tone(130.8, t + 0.1, 1.0, 0.16, "square");
      SFX.cheer();
      SFX.goalCry();
    },
    // taraftar sevinci: kalabalık uğultusu, bağırışlar, alkış
    cheer: function (sc) {
      if (!ensure()) return;
      sc = sc == null ? 1 : sc;
      var t = ctx.currentTime, i;
      // büyüyen kalabalık gürültüsü
      var n = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = "bandpass"; f.frequency.value = 1100; f.Q.value = 0.5;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.55 * sc, t + 0.5);
      g.gain.setValueAtTime(0.55 * sc, t + 1.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 5);
      n.connect(f); f.connect(g); g.connect(master); n.start(t); n.stop(t + 5.2);
      // "aaa" diyen seyirciler: bir sürü hafif detune edilmiş ses
      for (i = 0; i < 9; i++) {
        var o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), og = ctx.createGain();
        var base = 150 + Math.random() * 120, st = t + Math.random() * 0.35;
        o.type = "sawtooth"; o.frequency.setValueAtTime(base, st); o.frequency.linearRampToValueAtTime(base * 1.25, st + 1.2);
        o.frequency.linearRampToValueAtTime(base * 1.1, st + 3);
        bp.type = "bandpass"; bp.frequency.value = 700 + Math.random() * 300; bp.Q.value = 2.2;
        og.gain.setValueAtTime(0.0001, st); og.gain.linearRampToValueAtTime(0.05 * sc, st + 0.4); og.gain.exponentialRampToValueAtTime(0.0001, st + 3.2);
        o.connect(bp); bp.connect(og); og.connect(master); o.start(st); o.stop(st + 3.3);
      }
      // alkış
      for (i = 0; i < 26; i++) burst(1800 + Math.random() * 2500, 1.5, 0.05, (0.1 + Math.random() * 0.08) * sc, "bandpass", t + 0.6 + i * 0.09 + Math.random() * 0.05);
    },
    // sentetik "gooool" bağırışı (ses sentezi, kayıt değil)
    goalCry: function () {
      if (!ensure()) return;
      var t = ctx.currentTime + 0.02, dur = 1.9;
      var o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(150, t); o.frequency.linearRampToValueAtTime(215, t + 0.3); o.frequency.linearRampToValueAtTime(190, t + dur);
      lfo.frequency.value = 6; lg.gain.value = 7; lfo.connect(lg); lg.connect(o.frequency);
      var f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), m = ctx.createGain();
      f1.type = "bandpass"; f1.frequency.value = 470; f1.Q.value = 5;
      f2.type = "bandpass"; f2.frequency.value = 860; f2.Q.value = 6;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
      g.gain.setValueAtTime(0.5, t + dur - 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(m); m.gain.value = 0.55; m.connect(master);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
      burst(250, 2, 0.08, 0.2, "lowpass", t); // "g" patlaması
    },
    fanfare: function () {
      if (!ensure()) return;
      var t = ctx.currentTime + 0.1;
      // kendi küçük melodimiz
      var notes = [[392, 0, .3], [392, .35, .3], [392, .7, .3], [523.3, 1.05, .8], [440, 1.95, .3], [440, 2.3, .3], [440, 2.65, .3],
                   [587.3, 3.0, .8], [523.3, 3.9, .4], [659.3, 4.35, .4], [783.99, 4.8, 1.6]];
      notes.forEach(function (n) {
        tone(n[0], t + n[1], n[2], 0.16, "sawtooth");
        tone(n[0] / 2, t + n[1], n[2], 0.12, "square");
      });
      crowd(0.9, 0.5, 8);
    },
    coin: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      tone(1318, t, 0.12, 0.22, "square"); tone(1760, t + 0.09, 0.3, 0.2, "square"); tone(2349, t + 0.2, 0.35, 0.12, "triangle");
      burst(7000, 2, 0.25, 0.1, "highpass", t + 0.05);
    },
    pop: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      burst(1800, 0.7, 0.35, 0.3, "highpass");
      tone(600, t, 0.4, 0.12, "sine", 90);
    },
    hasSpeech: function () { return !!window.speechSynthesis && !!window.SpeechSynthesisUtterance; },
    say: function (text, opts) {
      if (!speechOn || !soundOn || !SFX.hasSpeech() || VOL.spk <= 0) return;
      try {
        opts = opts || {};
        duck(text.length * 85 + 1200);
        var u = new window.SpeechSynthesisUtterance(text);
        u.lang = "tr-TR"; u.rate = opts.rate || 1.05; u.pitch = opts.pitch || 1.1; u.volume = VOL.spk / 100;
        pickVoice(); if (voice) u.voice = voice;
        var ss = window.speechSynthesis;
        try { if (ss.speaking || ss.pending) ss.cancel(); ss.resume(); } catch (e) { /* */ }
        var go = function () { try { ss.speak(u); } catch (e) { /* */ } };
        clearTimeout(sayTimer); sayTimer = 0;
        if (opts.delay) sayTimer = setTimeout(go, opts.delay); else go();
      } catch (e) { /* */ }
    },
    sayGoal: function (name) {
      SFX.say("Gol! " + name + "!", { rate: 1.0, pitch: 1.2, delay: 350 });
    }
  };
  /* arka plan müziği: Web Audio ile (diğer sesler gibi), oyun açılışından maçlar başlayana kadar */
  var musWant = false, musSrc = null, musG = null;
  function musTry() {
    if (!soundOn) musWant && musStop();
    if (!musWant || !soundOn) return;
    if (!ensure()) return;                      // ses motoru henüz çalışmıyor, sonraki dokunuşta tekrar
    if (!clips.muzik) { loadClip("muzik"); return; }
    if (musSrc) return;
    musSrc = ctx.createBufferSource(); musG = ctx.createGain();
    musSrc.buffer = clips.muzik; musSrc.loop = true;
    musG.gain.setValueAtTime(0.0001, ctx.currentTime); musG.gain.linearRampToValueAtTime(Math.max(0.0002, musBase()), ctx.currentTime + 1.5);
    musSrc.connect(musG); musG.connect(topG); musSrc.start();
  }
  function musStop() {
    if (!musSrc) return;
    var s = musSrc, g = musG; musSrc = null; musG = null;
    try { var t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + 0.6); s.stop(t + 0.7); } catch (e) { try { s.stop(); } catch (e2) { /* */ } }
  }
  SFX.ambience = function (on) { ambOn = !!on; if (on) ambTry(); else ambStop(); };
  SFX.getVol = function () { return { mus: VOL.mus, fan: VOL.fan, fx: VOL.fx, spk: VOL.spk }; };
  SFX.setVol = function (k, v) {
    if (!(k in VOL)) return;
    VOL[k] = Math.max(0, Math.min(100, Number(v) || 0));
    try { localStorage.setItem("clvol", JSON.stringify(VOL)); } catch (e) { /* */ }
    if (k === "fx" && master) master.gain.value = 1.7 * VOL.fx / 100;
    if (k === "mus" && musG) { try { musG.gain.cancelScheduledValues(ctx.currentTime); musG.gain.setValueAtTime(Math.max(0.0002, musBase()), ctx.currentTime); } catch (e) { /* */ } }
    if (k === "fan") { ambBase = 0.32 * VOL.fan / 100; ambLow = ambBase / 4; if (ambG) { try { ambG.gain.cancelScheduledValues(ctx.currentTime); ambG.gain.setValueAtTime(Math.max(0.0002, Date.now() < ambUntil ? ambLow : ambBase), ctx.currentTime); } catch (e) { /* */ } } }
  };
  SFX.music = function (on) { musWant = !!on; if (on) musTry(); else musStop(); };
  SFX.musicRetry = function () { if (musWant) { if (ctx && clips.muzik) musTry(); else if (ctx) { loadClip("muzik"); } } };
  setInterval(function () { if (musWant && !musSrc && ctx) musTry(); }, 1500);
  window.SFX = SFX;
})();
