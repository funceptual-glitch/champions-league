/* Sesler tarayıcıda üretilir (Web Audio). Kayıt dosyası yok, telif sorunu yok. */
(function () {
  "use strict";
  var ctx = null, master = null, crowdGain = null, noiseBuf = null;
  var soundOn = true, speechOn = true;
  var crowdTarget = 0.07;

  function ensure() {
    if (!soundOn) return null;
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      master = ctx.createGain(); master.gain.value = 0.85; master.connect(ctx.destination);
      var len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      startCrowd();
    }
    if (ctx.state === "suspended") { try { ctx.resume(); } catch (e) { /* */ } }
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
    var o = ctx.createOscillator(), l = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = 2950;
    l.frequency.value = 32; lg.gain.value = 140; l.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(peak, start + 0.03);
    g.gain.setValueAtTime(peak, start + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master);
    o.start(start); l.start(start); o.stop(start + dur + 0.05); l.stop(start + dur + 0.05);
  }

  var SFX = {
    unlock: function () { ensure(); },
    running: function () { return !!ctx && ctx.state === "running"; },
    setSound: function (on) {
      soundOn = !!on;
      if (ctx) { master.gain.value = on ? 0.85 : 0; if (on) ensure(); }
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
      for (var i = 0; i < (n || 1); i++) whistleOne(t + i * ((len || 0.35) + 0.12), len || 0.35, 0.22);
    },
    longWhistle: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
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
    goal: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      crowd(0.95, 0.35, 3.2);
      burst(900, 0.5, 2.2, 0.28, "bandpass", t + 0.05);
      var chord = [261.6, 329.6, 392, 523.3];
      chord.forEach(function (f, i) { tone(f, t + 0.1 + i * 0.07, 0.9, 0.12, "sawtooth"); });
      tone(130.8, t + 0.1, 1.0, 0.18, "square");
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
    pop: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      burst(1800, 0.7, 0.35, 0.3, "highpass");
      tone(600, t, 0.4, 0.12, "sine", 90);
    },
    say: function (text) {
      if (!speechOn || !soundOn || !window.speechSynthesis) return;
      try {
        var u = new window.SpeechSynthesisUtterance(text);
        u.lang = "tr-TR"; u.rate = 1.08; u.pitch = 1.05; u.volume = 1;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch (e) { /* */ }
    }
  };
  window.SFX = SFX;
})();
