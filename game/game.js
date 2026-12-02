/* EMBERFALL — an original arcade game.
 * You are a small flame spirit gliding along the night ground.
 * Catch falling embers to feed your flame and score. Dodge the rain:
 * every drop that hits you costs a life. Golden embers are worth more.
 * Chains of catches build a combo multiplier; every 25 catches the
 * night deepens into a new wave and the sky falls faster. Every 20
 * catches a FIRESTORM ignites: double points for 8 seconds.
 * Controls: mouse / Left-Right (or A/D) to move, Space / click to dash,
 * P pause, M mute, Enter to start, R to restart.
 * No libraries, no network, no external assets. Canvas 2D + WebAudio.
 * A `?shot=title|play|storm|over&seed=N` URL param composes a frozen
 * demo frame (used for screenshots); normal play ignores it.
 */
'use strict';

(function () {
  var W = 1280;
  var H = 720;
  var GROUND_Y = H - 64;

  // ---------- tiny utils ----------
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mulberry32(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var params = {};
  try {
    var qs = new URLSearchParams(window.location.search);
    qs.forEach(function (v, k) { params[k] = v; });
  } catch (e) { /* no URL API: ignore */ }
  var SHOT = params.shot || null;               // title | play | storm | over
  var SEED = params.seed ? (parseInt(params.seed, 10) || 1) : ((Date.now() % 2147483647) || 1);
  var rng = mulberry32(SEED);

  // ---------- canvas ----------
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;

  // ---------- audio (WebAudio synth, no files) ----------
  var AudioSys = {
    ctx: null, master: null, muted: false,
    ensure: function () {
      if (this.ctx) return;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.35;
        this.master.connect(this.ctx.destination);
      } catch (e) { this.ctx = null; }
    },
    tone: function (freq, dur, type, vol, slideTo) {
      if (!this.ctx || this.muted) return;
      try {
        var t = this.ctx.currentTime;
        var o = this.ctx.createOscillator();
        var g = this.ctx.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(freq, t);
        if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
        g.gain.setValueAtTime(vol || 0.2, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g); g.connect(this.master);
        o.start(t); o.stop(t + dur + 0.02);
      } catch (e) { /* ignore */ }
    },
    noise: function (dur, vol, freq) {
      if (!this.ctx || this.muted) return;
      try {
        var t = this.ctx.currentTime;
        var len = Math.floor(this.ctx.sampleRate * dur);
        var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        var src = this.ctx.createBufferSource();
        src.buffer = buf;
        var f = this.ctx.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.value = freq || 800;
        var g = this.ctx.createGain();
        g.gain.setValueAtTime(vol || 0.2, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(f); f.connect(g); g.connect(this.master);
        src.start(t);
      } catch (e) { /* ignore */ }
    },
    catchNote: function (combo) {
      var base = 420 + Math.min(combo, 20) * 22;
      this.tone(base, 0.12, 'sine', 0.22);
      this.tone(base * 1.5, 0.1, 'sine', 0.12);
    },
    gold: function () {
      var self = this;
      [660, 880, 1320].forEach(function (f, i) {
        setTimeout(function () { self.tone(f, 0.14, 'triangle', 0.2); }, i * 60);
      });
    },
    hit: function () { this.noise(0.25, 0.3, 500); this.tone(140, 0.3, 'sawtooth', 0.18, 60); },
    dash: function () { this.noise(0.16, 0.16, 2400); },
    wave: function () { this.tone(523, 0.12, 'triangle', 0.18); this.tone(784, 0.18, 'triangle', 0.18); },
    over: function () {
      var self = this;
      [392, 330, 262, 196].forEach(function (f, i) {
        setTimeout(function () { self.tone(f, 0.3, 'triangle', 0.2); }, i * 160);
      });
    }
  };

  // ---------- pre-rendered sprites (glow without per-frame shadowBlur) ----------
  function makeSprite(size, draw) {
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    draw(c.getContext('2d'), size);
    return c;
  }
  function radial(glow, core, r0, r1) {
    return function (g, s) {
      var grad = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
      grad.addColorStop(0, core);
      grad.addColorStop(0.35, glow);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    };
  }
  var SPR = {
    ember: makeSprite(64, radial('rgba(255,140,40,0.85)', 'rgba(255,230,160,1)')),
    gold: makeSprite(80, radial('rgba(255,210,60,0.9)', 'rgba(255,250,200,1)')),
    drop: makeSprite(48, function (g, s) {
      var grad = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(190,230,255,0.95)');
      grad.addColorStop(0.5, 'rgba(90,160,255,0.75)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.ellipse(s / 2, s / 2, s * 0.26, s * 0.38, 0, 0, Math.PI * 2); g.fill();
    }),
    flame: makeSprite(96, function (g, s) {
      var grad = g.createRadialGradient(s / 2, s * 0.62, 2, s / 2, s * 0.55, s * 0.48);
      grad.addColorStop(0, 'rgba(255,246,200,1)');
      grad.addColorStop(0.35, 'rgba(255,176,66,0.95)');
      grad.addColorStop(0.7, 'rgba(255,90,20,0.55)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(s / 2, s * 0.06);
      g.bezierCurveTo(s * 0.78, s * 0.3, s * 0.86, s * 0.55, s * 0.72, s * 0.8);
      g.bezierCurveTo(s * 0.62, s * 0.92, s * 0.38, s * 0.92, s * 0.28, s * 0.8);
      g.bezierCurveTo(s * 0.14, s * 0.55, s * 0.22, s * 0.3, s / 2, s * 0.06);
      g.fill();
    }),
    heart: makeSprite(48, function (g, s) {
      var grad = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,240,180,1)');
      grad.addColorStop(0.4, 'rgba(255,150,50,0.95)');
      grad.addColorStop(1, 'rgba(255,60,10,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(s / 2, s * 0.1);
      g.bezierCurveTo(s * 0.75, s * 0.32, s * 0.82, s * 0.55, s * 0.68, s * 0.76);
      g.bezierCurveTo(s * 0.6, s * 0.86, s * 0.4, s * 0.86, s * 0.32, s * 0.76);
      g.bezierCurveTo(s * 0.18, s * 0.55, s * 0.25, s * 0.32, s / 2, s * 0.1);
      g.fill();
    })
  };

  // ---------- background: stars + ridges (precomputed, seeded) ----------
  var bgRng = mulberry32(1337);
  var stars = [];
  for (var li = 0; li < 3; li++) {
    for (var i = 0; i < 46; i++) {
      stars.push({
        x: bgRng() * W, y: bgRng() * (H * 0.55),
        r: 0.6 + bgRng() * (li + 1) * 0.7,
        tw: bgRng() * Math.PI * 2, sp: 0.4 + bgRng() * 1.2,
        layer: li
      });
    }
  }
  function ridge(seed, base, amp) {
    var r = mulberry32(seed);
    var pts = [];
    var x = 0;
    while (x <= W) {
      pts.push([x, base - r() * amp]);
      x += 60 + r() * 120;
    }
    pts.push([W, H]); pts.push([0, H]);
    return pts;
  }
  var ridgeFar = ridge(77, H - 150, 90);
  var ridgeNear = ridge(913, H - 96, 60);

  function drawBackground(t) {
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#070a1c');
    grad.addColorStop(0.55, '#141b3d');
    grad.addColorStop(0.85, '#2c1e4e');
    grad.addColorStop(1, '#120e24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // stars
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = 0.35 + 0.6 * Math.abs(Math.sin(t * s.sp + s.tw));
      ctx.globalAlpha = a * (0.5 + s.layer * 0.25);
      ctx.fillStyle = '#dfe8ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // moon
    var mg = ctx.createRadialGradient(W - 180, 110, 4, W - 180, 110, 90);
    mg.addColorStop(0, 'rgba(240,236,255,0.95)');
    mg.addColorStop(0.25, 'rgba(210,205,255,0.35)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.arc(W - 180, 110, 90, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2eeff';
    ctx.beginPath(); ctx.arc(W - 180, 110, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(190,185,220,0.5)';
    ctx.beginPath(); ctx.arc(W - 192, 100, 7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W - 168, 122, 5, 0, Math.PI * 2); ctx.fill();

    // ridges
    ctx.fillStyle = '#1a1440';
    poly(ridgeFar);
    ctx.fillStyle = '#100c28';
    poly(ridgeNear);

    // ground
    var gg = ctx.createLinearGradient(0, GROUND_Y, 0, H);
    gg.addColorStop(0, '#241a3a');
    gg.addColorStop(1, '#0a0716');
    ctx.fillStyle = gg;
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
    ctx.fillStyle = 'rgba(255,150,60,0.25)';
    ctx.fillRect(0, GROUND_Y, W, 2);
  }
  function poly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  }

  // ---------- game state ----------
  var STATE = {
    mode: 'title',            // title | playing | paused | over
    score: 0,
    best: 0,
    lives: 3,
    wave: 1,
    catches: 0,
    combo: 0,
    mult: 1,
    flame: 1,                 // flame size level 0.7..1.6
    storm: 0,                 // firestorm seconds left
    stormTotal: 0,
    time: 0,
    shake: 0,
    flash: 0,
    banner: null,             // {text, sub, t}
    wind: 0,                  // current gust strength (-1..1)
    windT: 0,
    spawnT: 0,
    dashCd: 0,
    dashT: 0,
    overT: 0,
    frozen: false             // screenshot mode: render a composed frame, do not update
  };
  try { STATE.best = parseInt(window.localStorage.getItem('emberfall_best') || '0', 10) || 0; } catch (e) {}

  var player = { x: W / 2, y: GROUND_Y - 34, tx: W / 2, vx: 0, face: 1, dashDir: 0 };
  var entities = [];   // {kind:'ember'|'gold'|'rain', x,y,vy,vx,r,sway,phase,spin}
  var particles = [];  // {x,y,vx,vy,life,max,size,color}
  var keys = {};

  function waveSpeed() { return 1 + (STATE.wave - 1) * 0.16; }
  function spawnInterval() {
    var base = 0.62 - Math.min(0.34, (STATE.wave - 1) * 0.045);
    return STATE.storm > 0 ? base * 0.55 : base;
  }

  function spawnEntity(forceKind) {
    var roll = rng();
    var kind = forceKind;
    if (!kind) {
      if (roll < 0.72) kind = 'ember';
      else if (roll < 0.82) kind = 'gold';
      else kind = 'rain';
    }
    var sp = (120 + rng() * 90) * waveSpeed() * (STATE.storm > 0 ? 1.25 : 1);
    entities.push({
      kind: kind,
      x: 30 + rng() * (W - 60),
      y: -30,
      vy: sp,
      vx: 0,
      r: kind === 'gold' ? 22 : (kind === 'rain' ? 13 : 16),
      sway: (rng() - 0.5) * 60,
      phase: rng() * Math.PI * 2,
      spin: rng() * Math.PI * 2
    });
  }

  function burst(x, y, color, n, speed) {
    for (var i = 0; i < n; i++) {
      var a = rng() * Math.PI * 2;
      var v = (0.3 + rng() * 0.7) * speed;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
        life: 0.5 + rng() * 0.4, max: 0.9,
        size: 2 + rng() * 4, color: color
      });
    }
  }

  function showBanner(text, sub) {
    STATE.banner = { text: text, sub: sub || '', t: 0 };
  }

  function startGame() {
    AudioSys.ensure();
    STATE.mode = 'playing';
    STATE.score = 0; STATE.lives = 3; STATE.wave = 1;
    STATE.catches = 0; STATE.combo = 0; STATE.mult = 1; STATE.flame = 1;
    STATE.storm = 0; STATE.time = 0; STATE.shake = 0; STATE.flash = 0;
    STATE.spawnT = 0.3; STATE.dashCd = 0; STATE.dashT = 0;
    entities.length = 0; particles.length = 0;
    player.x = W / 2; player.tx = W / 2; player.vx = 0;
    showBanner('WAVE 1', 'catch the embers — dodge the rain');
    AudioSys.wave();
  }

  function gameOver() {
    STATE.mode = 'over';
    STATE.overT = 0;
    if (STATE.score > STATE.best) {
      STATE.best = STATE.score;
      try { window.localStorage.setItem('emberfall_best', String(STATE.best)); } catch (e) {}
    }
    AudioSys.over();
    burst(player.x, player.y, 'rgba(255,140,40,0.9)', 40, 260);
  }

  function loseLife(x, y) {
    STATE.lives -= 1;
    STATE.combo = 0; STATE.mult = 1;
    STATE.flame = Math.max(0.7, STATE.flame - 0.25);
    STATE.shake = 14; STATE.flash = 0.55;
    burst(x, y, 'rgba(120,180,255,0.9)', 22, 200);
    AudioSys.hit();
    if (STATE.lives <= 0) gameOver();
  }

  function catchEmber(e) {
    STATE.catches += 1;
    STATE.combo += 1;
    STATE.mult = Math.min(5, 1 + Math.floor(STATE.combo / 4));
    var pts = (e.kind === 'gold' ? 50 : 10) * STATE.mult * (STATE.storm > 0 ? 2 : 1);
    STATE.score += pts;
    STATE.flame = Math.min(1.6, STATE.flame + (e.kind === 'gold' ? 0.12 : 0.05));
    burst(e.x, e.y, e.kind === 'gold' ? 'rgba(255,215,90,0.95)' : 'rgba(255,150,60,0.95)', e.kind === 'gold' ? 26 : 14, 180);
    if (e.kind === 'gold') AudioSys.gold(); else AudioSys.catchNote(STATE.combo);
    var waveNow = 1 + Math.floor(STATE.catches / 25);
    if (waveNow > STATE.wave) {
      STATE.wave = waveNow;
      showBanner('WAVE ' + STATE.wave, 'the sky falls faster');
      AudioSys.wave();
    }
    if (STATE.catches % 20 === 0 && STATE.storm <= 0) {
      STATE.storm = 8; STATE.stormTotal = 8;
      showBanner('FIRESTORM!', 'double points — 8 seconds');
      AudioSys.wave();
    }
  }

  // ---------- update ----------
  function update(dt) {
    STATE.time += dt;
    if (STATE.banner) {
      STATE.banner.t += dt;
      if (STATE.banner.t > 2.2) STATE.banner = null;
    }
    if (STATE.shake > 0) STATE.shake = Math.max(0, STATE.shake - dt * 30);
    if (STATE.flash > 0) STATE.flash = Math.max(0, STATE.flash - dt * 1.6);
    if (STATE.storm > 0) STATE.storm = Math.max(0, STATE.storm - dt);
    if (STATE.dashCd > 0) STATE.dashCd = Math.max(0, STATE.dashCd - dt);
    if (STATE.dashT > 0) STATE.dashT = Math.max(0, STATE.dashT - dt);

    // wind gusts
    STATE.windT -= dt;
    if (STATE.windT <= 0) {
      STATE.windT = 4 + rng() * 4;
      STATE.wind = (rng() < 0.5 ? -1 : 1) * (0.25 + rng() * 0.45);
      if (rng() < 0.3) STATE.wind = 0;
    }
    var windNow = STATE.wind * (0.6 + 0.4 * Math.sin(STATE.time * 1.3));

    // player movement
    var speed = 560;
    var move = 0;
    if (keys['ArrowLeft'] || keys['a'] || keys['A']) move -= 1;
    if (keys['ArrowRight'] || keys['d'] || keys['D']) move += 1;
    if (move !== 0) {
      player.tx = clamp(player.tx + move * speed * dt, 44, W - 44);
      player.face = move;
    }
    var dx = player.tx - player.x;
    var maxStep = (STATE.dashT > 0 ? speed * 2.6 : speed) * dt;
    player.x += clamp(dx, -maxStep, maxStep);
    player.x = clamp(player.x, 44, W - 44);
    // dash trail
    if (STATE.dashT > 0 && rng() < 0.7) {
      particles.push({ x: player.x + (rng() - 0.5) * 30, y: player.y + 10 + rng() * 14,
        vx: (rng() - 0.5) * 40, vy: -30 - rng() * 50, life: 0.4, max: 0.4,
        size: 3 + rng() * 4, color: 'rgba(255,170,70,0.8)' });
    }

    // spawn
    STATE.spawnT -= dt;
    if (STATE.spawnT <= 0) {
      spawnEntity();
      if (STATE.wave >= 3 && rng() < 0.3) spawnEntity();
      if (STATE.storm > 0 && rng() < 0.4) spawnEntity();
      STATE.spawnT = spawnInterval() * (0.75 + rng() * 0.5);
    }

    // entities
    var pr = 30 * STATE.flame + 6; // catch radius
    for (var i = entities.length - 1; i >= 0; i--) {
      var e = entities[i];
      e.phase += dt * 2;
      e.y += e.vy * dt;
      e.x += (Math.sin(e.phase) * e.sway + windNow * 70) * dt;
      e.x = clamp(e.x, 16, W - 16);
      var ddx = e.x - player.x;
      var ddy = e.y - player.y;
      var dist = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dist < pr + e.r * 0.55) {
        if (e.kind === 'rain') { loseLife(e.x, e.y); }
        else { catchEmber(e); }
        entities.splice(i, 1);
        continue;
      }
      if (e.y > GROUND_Y + 10) {
        // it hit the ground
        if (e.kind !== 'rain') {
          STATE.combo = 0; STATE.mult = 1;
          burst(e.x, GROUND_Y, 'rgba(255,150,60,0.5)', 6, 90);
        } else {
          burst(e.x, GROUND_Y, 'rgba(120,180,255,0.5)', 5, 80);
        }
        entities.splice(i, 1);
      }
    }

    // particles
    for (var j = particles.length - 1; j >= 0; j--) {
      var p = particles[j];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(j, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 160 * dt;
    }
    if (particles.length > 400) particles.splice(0, particles.length - 400);
  }

  // ---------- render ----------
  function drawPlayer(t) {
    var bob = Math.sin(t * 3) * 3;
    var size = 74 * STATE.flame;
    var glow = 0.75 + 0.25 * Math.sin(t * 5);
    ctx.save();
    ctx.globalAlpha = glow;
    ctx.drawImage(SPR.flame, player.x - size / 2, player.y - size / 2 + bob - 8, size, size);
    ctx.restore();
    // eyes
    ctx.fillStyle = '#1a0e02';
    var ex = player.face * 4;
    ctx.beginPath(); ctx.arc(player.x - 8 + ex, player.y - 6 + bob, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(player.x + 8 + ex, player.y - 6 + bob, 3.2, 0, Math.PI * 2); ctx.fill();
    // dash cooldown ring
    if (STATE.dashCd > 0) {
      ctx.strokeStyle = 'rgba(255,200,120,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(player.x, player.y + 26, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - STATE.dashCd / 1.2));
      ctx.stroke();
    }
  }

  function drawEntities() {
    for (var i = 0; i < entities.length; i++) {
      var e = entities[i];
      if (e.kind === 'ember') {
        var s = 44 + Math.sin(e.phase * 2) * 4;
        ctx.drawImage(SPR.ember, e.x - s / 2, e.y - s / 2, s, s);
      } else if (e.kind === 'gold') {
        var g = 56 + Math.sin(e.phase * 2.4) * 6;
        ctx.drawImage(SPR.gold, e.x - g / 2, e.y - g / 2, g, g);
        ctx.fillStyle = 'rgba(255,240,180,0.9)';
        ctx.font = 'bold 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', e.x, e.y + 5);
      } else {
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(0.12);
        ctx.drawImage(SPR.drop, -22, -26, 44, 52);
        ctx.restore();
      }
    }
  }

  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawHUD() {
    // score — top center
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,240,200,0.95)';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('S C O R E', W / 2, 34);
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText(String(STATE.score), W / 2, 76);
    // combo
    if (STATE.combo >= 3) {
      ctx.fillStyle = 'rgba(255,180,80,0.95)';
      ctx.font = '800 20px system-ui, sans-serif';
      ctx.fillText('COMBO x' + STATE.mult + '  ·  ' + STATE.combo + ' in a row', W / 2, 104);
      var cw = 150;
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(W / 2 - cw / 2, 114, cw, 5);
      ctx.fillStyle = '#ffb03c';
      ctx.fillRect(W / 2 - cw / 2, 114, cw * Math.min(1, STATE.combo / 20), 5);
    }
    // lives — top left
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,240,200,0.9)';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('L I V E S', 28, 34);
    for (var i = 0; i < 3; i++) {
      var hx = 40 + i * 40, hy = 56;
      if (i < STATE.lives) {
        ctx.drawImage(SPR.heart, hx - 15, hy - 15, 30, 30);
      } else {
        ctx.globalAlpha = 0.25;
        ctx.drawImage(SPR.heart, hx - 15, hy - 15, 30, 30);
        ctx.globalAlpha = 1;
      }
    }
    // wave — top right
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,240,200,0.9)';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('W A V E', W - 28, 34);
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(String(STATE.wave), W - 28, 76);
    // storm timer
    if (STATE.storm > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff9d2e';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText('🔥 FIRESTORM  ' + STATE.storm.toFixed(1) + 's  ·  2× POINTS', W / 2, 140);
    }
    // wind indicator
    if (STATE.wind !== 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(180,210,255,0.8)';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(STATE.wind > 0 ? 'wind →' : '← wind', W - 28, 108);
    }
  }

  function drawBanner() {
    if (!STATE.banner) return;
    var b = STATE.banner;
    var a = b.t < 0.2 ? b.t / 0.2 : (b.t > 1.7 ? Math.max(0, (2.2 - b.t) / 0.5) : 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '800 56px system-ui, sans-serif';
    ctx.fillText(b.text, W / 2, H / 2 - 60);
    if (b.sub) {
      ctx.fillStyle = 'rgba(255,240,200,0.85)';
      ctx.font = '500 20px system-ui, sans-serif';
      ctx.fillText(b.sub, W / 2, H / 2 - 24);
    }
    ctx.restore();
  }

  function drawTitle(t) {
    ctx.fillStyle = 'rgba(5,6,18,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    var pulse = 1 + Math.sin(t * 2.2) * 0.03;
    ctx.save();
    ctx.translate(W / 2, 240);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffcf6e';
    ctx.font = '800 96px system-ui, sans-serif';
    ctx.fillText('EMBERFALL', 0, 0);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,230,180,0.9)';
    ctx.font = '500 24px system-ui, sans-serif';
    ctx.fillText('catch the falling embers · dodge the rain', W / 2, 292);
    ctx.fillStyle = 'rgba(220,228,255,0.85)';
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('Move  —  mouse or ← → / A D        Dash  —  Space or click', W / 2, 360);
    ctx.fillText('Gold embers are worth 5× · chains build your combo · every 20 catches: FIRESTORM', W / 2, 392);
    ctx.fillStyle = '#ffd76a';
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.fillText(STATE.best > 0 ? 'BEST  ' + STATE.best + '      —      CLICK OR PRESS ENTER TO PLAY' : 'CLICK OR PRESS ENTER TO PLAY', W / 2, 452);
    ctx.fillStyle = 'rgba(200,210,240,0.6)';
    ctx.font = '400 15px system-ui, sans-serif';
    ctx.fillText('P pause · M mute · R restart', W / 2, 500);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(5,6,18,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2 - 10);
    ctx.fillStyle = 'rgba(255,240,200,0.85)';
    ctx.font = '500 22px system-ui, sans-serif';
    ctx.fillText('press P to keep playing', W / 2, H / 2 + 34);
  }

  function drawOver() {
    ctx.fillStyle = 'rgba(8,4,16,0.62)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb066';
    ctx.font = '800 72px system-ui, sans-serif';
    ctx.fillText('THE FLAME WENT OUT', W / 2, 250);
    ctx.fillStyle = '#fff3d6';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('F I N A L   S C O R E', W / 2, 320);
    ctx.font = '800 84px system-ui, sans-serif';
    ctx.fillText(String(STATE.score), W / 2, 410);
    ctx.fillStyle = 'rgba(255,230,180,0.9)';
    ctx.font = '500 22px system-ui, sans-serif';
    var line = 'wave ' + STATE.wave + '  ·  ' + STATE.catches + ' embers caught  ·  best ' + STATE.best;
    ctx.fillText(line, W / 2, 460);
    if (STATE.score >= STATE.best && STATE.score > 0) {
      ctx.fillStyle = '#ffd76a';
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.fillText('★ NEW BEST ★', W / 2, 500);
    }
    ctx.fillStyle = 'rgba(220,228,255,0.85)';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText('PRESS R OR CLICK TO PLAY AGAIN', W / 2, 552);
  }

  function render(t) {
    ctx.save();
    if (STATE.shake > 0) {
      ctx.translate((rng() - 0.5) * STATE.shake, (rng() - 0.5) * STATE.shake);
    }
    drawBackground(t);
    if (STATE.storm > 0) {
      var sg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
      sg.addColorStop(0, 'rgba(0,0,0,0)');
      sg.addColorStop(1, 'rgba(255,90,20,0.28)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, H);
    }
    drawEntities();
    drawParticles();
    if (STATE.mode !== 'title' && STATE.mode !== 'over') drawPlayer(t);
    if (STATE.mode === 'playing' || STATE.mode === 'paused') drawHUD();
    drawBanner();
    if (STATE.mode === 'title') drawTitle(t);
    if (STATE.mode === 'paused') drawPaused();
    if (STATE.mode === 'over') drawOver();
    ctx.restore();
    if (STATE.flash > 0) {
      ctx.fillStyle = 'rgba(120,170,255,' + (STATE.flash * 0.4).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- shot mode: compose a frozen frame for screenshots ----------
  function composeShot() {
    var steps = 0;
    if (SHOT === 'title') {
      STATE.mode = 'title';
      return;
    }
    if (SHOT === 'over') {
      STATE.mode = 'over';
      STATE.score = 2840; STATE.best = 2840; STATE.wave = 4; STATE.catches = 96;
      STATE.lives = 0; STATE.overT = 1;
      return;
    }
    // play / storm: build a live mid-game scene, then freeze it
    startGame();
    player.x = 620; player.tx = 620;
    // pre-populate the sky deterministically
    for (var i = 0; i < 9; i++) spawnEntity(i % 4 === 0 ? 'rain' : (i % 5 === 0 ? 'gold' : 'ember'));
    for (i = 0; i < entities.length; i++) {
      entities[i].y = 60 + rng() * 420;
      entities[i].x = 60 + rng() * (W - 120);
    }
    steps = 100;
    var dt = 1 / 60;
    STATE.lives = 99; // compose-time shield: a stray drop must not end the demo frame
    for (var s = 0; s < steps; s++) {
      // freeze the clock-dependent bits that would move the frame away
      update(dt);
      if (STATE.mode !== 'playing') break;
    }
    STATE.banner = null;
    // Final display values for the frozen frame (set after the steps, so
    // nothing the simulation did can drift them: the combo meter shows,
    // the firestorm clock reads full, the score is the intended one).
    STATE.score = SHOT === 'storm' ? 1730 : 1250;
    STATE.wave = SHOT === 'storm' ? 3 : 2;
    STATE.catches = SHOT === 'storm' ? 61 : 33;
    STATE.combo = SHOT === 'storm' ? 12 : 9;
    STATE.mult = Math.min(5, 1 + Math.floor(STATE.combo / 4));
    STATE.lives = SHOT === 'storm' ? 2 : 3;
    STATE.flame = 1.35;
    if (SHOT === 'storm') { STATE.storm = 5.4; STATE.stormTotal = 8; }
    STATE.frozen = true; // keep mode 'playing' so the HUD renders, but stop updating
  }

  // ---------- main loop ----------
  var last = 0;
  function frame(ts) {
    var t = ts / 1000;
    var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
    last = ts;
    if (STATE.mode === 'playing' && !STATE.frozen) update(dt);
    else if (STATE.mode === 'over') STATE.overT += dt;
    render(t);
    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  function doDash() {
    if (STATE.mode !== 'playing' || STATE.dashCd > 0) return;
    STATE.dashCd = 1.2;
    STATE.dashT = 0.18;
    player.tx = clamp(player.tx + player.face * 130, 44, W - 44);
    AudioSys.dash();
  }
  function primaryAction() {
    AudioSys.ensure();
    if (STATE.mode === 'title') startGame();
    else if (STATE.mode === 'over') startGame();
    else if (STATE.mode === 'playing') doDash();
  }

  window.addEventListener('keydown', function (ev) {
    if (['ArrowLeft', 'ArrowRight', ' '].indexOf(ev.key) >= 0) ev.preventDefault();
    keys[ev.key] = true;
    if (ev.key === ' ' ) { primaryAction(); }
    if (ev.key === 'Enter') { if (STATE.mode === 'title' || STATE.mode === 'over') primaryAction(); }
    if (ev.key === 'p' || ev.key === 'P') {
      if (STATE.mode === 'playing') { STATE.mode = 'paused'; }
      else if (STATE.mode === 'paused') { STATE.mode = 'playing'; }
    }
    if (ev.key === 'm' || ev.key === 'M') { AudioSys.muted = !AudioSys.muted; }
    if (ev.key === 'r' || ev.key === 'R') {
      if (STATE.mode === 'over' || STATE.mode === 'paused') startGame();
    }
  });
  window.addEventListener('keyup', function (ev) { keys[ev.key] = false; });
  canvas.addEventListener('pointermove', function (ev) {
    var rect = canvas.getBoundingClientRect();
    var scale = W / rect.width;
    player.tx = clamp((ev.clientX - rect.left) * scale, 44, W - 44);
    player.face = player.tx >= player.x ? 1 : -1;
  });
  canvas.addEventListener('pointerdown', function (ev) {
    ev.preventDefault();
    primaryAction();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && STATE.mode === 'playing') STATE.mode = 'paused';
  });

  // ---------- boot ----------
  // ambient embers drifting on the title screen
  (function titleAmbient() {
    if (STATE.mode !== 'title') return;
    if (rng() < 0.12 && entities.length < 14) {
      var e = { kind: 'ember', x: 30 + rng() * (W - 60), y: -20, vy: 40 + rng() * 60,
        vx: 0, r: 14, sway: 30, phase: rng() * 6, spin: 0 };
      entities.push(e);
    }
    for (var i = entities.length - 1; i >= 0; i--) {
      entities[i].y += entities[i].vy * 0.016;
      entities[i].x += Math.sin(entities[i].phase) * 0.4;
      if (entities[i].y > H + 20) entities.splice(i, 1);
    }
    setTimeout(titleAmbient, 16);
  })();

  if (SHOT) composeShot();
  requestAnimationFrame(frame);

  // Debug hook for automated play-testing (read-only state, no network).
  try { window.__emberfall = { state: STATE, player: player, entities: entities }; } catch (e) {}
})();
