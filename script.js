(() => {
  'use strict';

  /* =========================================================
     DOM REFERENCES
     ========================================================= */
  const canvas = document.getElementById('fx-canvas');
  const ctx = canvas.getContext('2d');
  const flashOverlay = document.getElementById('flash-overlay');
  const barWrapper = document.getElementById('bar-wrapper');
  const barShell = document.getElementById('bar-shell');
  const barFill = document.getElementById('bar-fill');
  const barValue = document.getElementById('bar-value');
  const nameForm = document.getElementById('name-form');
  const nameInput = document.getElementById('name-input');
  const submitBtn = document.getElementById('submit-btn');
  const soundToggle = document.getElementById('sound-toggle');
  const resetBtn = document.getElementById('reset-btn');

  /* =========================================================
     STATE
     ========================================================= */
  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let mode = 'idle'; // 'idle' | 'overcharging' | 'finale'
  let currentLevel = 0;
  let displayedNumber = 0;
  let lastSubmittedNormalized = '';
  let debounceTimer = null;
  let sequenceTimers = [];
  let numberRafId = null;

  /* =========================================================
     WEB AUDIO API PROCEDURAL SFX (No external files needed)
     ========================================================= */
  const audio = {
    ctx: null,
    muted: false,

    ensure() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    playRise(level) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      const baseFreq = 260;
      const targetFreq = 320 + level * 4.2;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.35);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.46);
    },

    playOvercharge(durationSec = 1.45) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      // Rising harmonic hum
      const osc1 = ac.createOscillator();
      const osc2 = ac.createOscillator();
      const gain = ac.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sawtooth';

      osc1.frequency.setValueAtTime(160, now);
      osc1.frequency.exponentialRampToValueAtTime(880, now + durationSec);

      osc2.frequency.setValueAtTime(162, now);
      osc2.frequency.exponentialRampToValueAtTime(1320, now + durationSec);

      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(3400, now + durationSec);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + durationSec * 0.85);
      gain.gain.linearRampToValueAtTime(0.14, now + durationSec);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.05);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + durationSec + 0.06);
      osc2.stop(now + durationSec + 0.06);
    },

    playExplosion() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      // Sub boom
      const boomOsc = ac.createOscillator();
      const boomGain = ac.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(140, now);
      boomOsc.frequency.exponentialRampToValueAtTime(28, now + 0.65);

      boomGain.gain.setValueAtTime(0.28, now);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

      boomOsc.connect(boomGain);
      boomGain.connect(ac.destination);
      boomOsc.start(now);
      boomOsc.stop(now + 0.75);

      // Shatter + blast noise
      const bufferSize = Math.floor(ac.sampleRate * 0.75);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.8);
      }

      const noise = ac.createBufferSource();
      noise.buffer = buffer;

      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.65);
      filter.Q.value = 0.7;

      const noiseGain = ac.createGain();
      noiseGain.gain.setValueAtTime(0.24, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ac.destination);
      noise.start(now);
    },

    playFireworkPop(volume = 0.14) {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const bufferSize = Math.floor(ac.sampleRate * 0.55);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const decay = Math.pow(1 - i / bufferSize, 2.3);
        const crackle = Math.random() > 0.94 ? 1.8 : 1;
        data[i] = (Math.random() * 2 - 1) * decay * crackle;
      }

      const noise = ac.createBufferSource();
      noise.buffer = buffer;

      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200 + Math.random() * 1200, now);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.5);

      const gain = ac.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      noise.start(now);

      // Soft resonant thump
      const osc = ac.createOscillator();
      const oscGain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115 + Math.random() * 40, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.25);
      oscGain.gain.setValueAtTime(volume * 0.75, now);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      osc.connect(oscGain);
      oscGain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    },

    playLaunch() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const bufferSize = Math.floor(ac.sampleRate * 0.38);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = ac.createBufferSource();
      noise.buffer = buffer;

      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(2800, now + 0.35);
      filter.Q.value = 3.5;

      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.035, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.37);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      noise.start(now);
    }
  };

  soundToggle.addEventListener('click', () => {
    audio.muted = !audio.muted;
    soundToggle.classList.toggle('muted', audio.muted);
  });

  /* =========================================================
     NAME NORMALIZATION & SCORING
     ========================================================= */
  function normalizeTurkish(raw) {
    return raw.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
  }

  function isGokceName(raw) {
    const normalized = normalizeTurkish(raw);
    if (!normalized) return false;
    const ascii = normalized
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/ğ/g, 'g')
      .replace(/ı/g, 'i')
      .replace(/ş/g, 's')
      .replace(/ü/g, 'u')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const lettersOnly = ascii.replace(/[^a-z]/g, '');
    return lettersOnly === 'gokce';
  }

  function computeNameLevel(raw) {
    const str = normalizeTurkish(raw);
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash = Math.abs(hash);
    // Maps any non-Gökçe name cleanly between 18% and 64%
    return 18 + (hash % 47);
  }

  function applyBarPalette(level) {
    const root = document.documentElement;
    if (level < 35) {
      root.style.setProperty('--fill-hue-1', '#3b82f6');
      root.style.setProperty('--fill-hue-2', '#6366f1');
      root.style.setProperty('--fill-hue-3', '#a78bfa');
      root.style.setProperty('--fill-glow', 'rgba(99, 102, 241, 0.45)');
    } else if (level < 52) {
      root.style.setProperty('--fill-hue-1', '#6366f1');
      root.style.setProperty('--fill-hue-2', '#a855f7');
      root.style.setProperty('--fill-hue-3', '#ec4899');
      root.style.setProperty('--fill-glow', 'rgba(168, 85, 247, 0.48)');
    } else {
      root.style.setProperty('--fill-hue-1', '#8b5cf6');
      root.style.setProperty('--fill-hue-2', '#d946ef');
      root.style.setProperty('--fill-hue-3', '#fb7185');
      root.style.setProperty('--fill-glow', 'rgba(236, 72, 153, 0.48)');
    }
  }

  function animateValueNumber(target, duration = 700, suffix = '') {
    if (numberRafId) cancelAnimationFrame(numberRafId);
    const startVal = displayedNumber;
    const startTime = performance.now();

    function step(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = Math.round(startVal + (target - startVal) * eased);
      displayedNumber = val;
      barValue.textContent = suffix || `%${val}`;
      if (progress < 1) {
        numberRafId = requestAnimationFrame(step);
      }
    }
    numberRafId = requestAnimationFrame(step);
  }

  /* =========================================================
     CANVAS PARTICLE & FIREWORK HEART ENGINE
     ========================================================= */
  const stars = [];
  const shards = [];
  const shockwaves = [];
  const rockets = [];
  const sparks = [];
  const heartAnchorParticles = [];

  let heartActive = false;
  let heartRevealProgress = 0;
  let finaleStartTime = 0;
  let lastAmbientLaunch = 0;
  let lastHeartBurstTime = 0;
  let overchargeSparkEmitter = null;

  // Parametric heart curve centered at (0, 0), normalized roughly to [-1, 1]
  function heartPoint(t) {
    const s = Math.sin(t);
    const x = 16 * s * s * s;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    return { x: x / 17, y: y / 17 };
  }

  function getHeartCenterAndScale() {
    const cx = width * 0.5;
    const cy = height * 0.46;
    const minDim = Math.min(width, height);
    const scale = Math.max(95, Math.min(minDim * 0.33, 240));
    return { cx, cy, scale };
  }

  function initStars() {
    stars.length = 0;
    const count = Math.min(140, Math.floor((width * height) / 9000));
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.45 + 0.35,
        baseAlpha: Math.random() * 0.55 + 0.15,
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.015 + 0.005
      });
    }
  }

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initStars();
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // Firework color palettes (warm rose, ruby, gold, pink, pearl)
  const HEART_PALETTE = [
    { h: 342, s: 100, l: 64 }, // vibrant rose
    { h: 352, s: 100, l: 60 }, // crimson pink
    { h: 325, s: 100, l: 68 }, // hot magenta-pink
    { h: 38,  s: 100, l: 70 }, // champagne gold
    { h: 12,  s: 100, l: 68 }, // coral ember
    { h: 345, s: 95,  l: 82 }  // soft blush sparkle
  ];

  function pickHeartColor() {
    return HEART_PALETTE[Math.floor(Math.random() * HEART_PALETTE.length)];
  }

  function spawnSpark(opts) {
    sparks.push({
      x: opts.x,
      y: opts.y,
      hist: [{ x: opts.x, y: opts.y }],
      maxHist: opts.maxHist || (opts.trail === false ? 1 : 6),
      vx: opts.vx,
      vy: opts.vy,
      gravity: opts.gravity !== undefined ? opts.gravity : 0.045,
      drag: opts.drag !== undefined ? opts.drag : 0.972,
      size: opts.size || 2.2,
      h: opts.h,
      s: opts.s !== undefined ? opts.s : 100,
      l: opts.l !== undefined ? opts.l : 65,
      alpha: opts.alpha !== undefined ? opts.alpha : 1,
      decay: opts.decay || (0.011 + Math.random() * 0.01),
      twinkle: opts.twinkle !== undefined ? opts.twinkle : Math.random() < 0.45,
      phase: Math.random() * Math.PI * 2,
      trail: opts.trail !== undefined ? opts.trail : true
    });
  }

  function spawnBarExplosion(rect) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    // Expanding luminous shockwaves
    shockwaves.push({ x: cx, y: cy, r: 10, maxR: Math.max(width, height) * 0.55, alpha: 0.95, lineWidth: 5, color: '255, 220, 235' });
    shockwaves.push({ x: cx, y: cy, r: 4, maxR: Math.max(width, height) * 0.38, alpha: 0.85, lineWidth: 3, color: '255, 110, 175' });

    // Glass shards tumbling outward from all along the bar column
    for (let i = 0; i < 48; i++) {
      const sy = rect.top + Math.random() * rect.height;
      const sx = rect.left + Math.random() * rect.width;
      const angle = Math.atan2(sy - cy, sx - cx) + (Math.random() - 0.5) * 0.95;
      const speed = 4.5 + Math.random() * 11.5;
      const pts = [];
      const sides = 3 + Math.floor(Math.random() * 3);
      const radius = 5 + Math.random() * 11;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + Math.random() * 0.45;
        const rad = radius * (0.55 + Math.random() * 0.55);
        pts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
      }
      shards.push({
        x: sx,
        y: sy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.34,
        gravity: 0.16,
        alpha: 0.95,
        pts,
        tint: Math.random() > 0.35 ? 'rgba(255, 215, 238, ' : 'rgba(255, 240, 200, '
      });
    }

    // Blazing energy sparks bursting out of the shattered bar
    for (let i = 0; i < 210; i++) {
      const sy = rect.top + Math.random() * rect.height;
      const sx = rect.left + Math.random() * rect.width;
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.5 + Math.random() * 13.5;
      const col = pickHeartColor();
      spawnSpark({
        x: sx,
        y: sy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        gravity: 0.055,
        drag: 0.958,
        size: 1.6 + Math.random() * 2.8,
        h: col.h,
        s: col.s,
        l: col.l + 8,
        decay: 0.012 + Math.random() * 0.014,
        twinkle: true
      });
    }
  }

  function launchRocket(startX, startY, targetX, targetY, onExplode, hue = 345) {
    const dx = targetX - startX;
    const dy = targetY - startY;
    const frames = 28 + Math.floor(Math.random() * 14);
    const gravity = 0.09;
    const vx = dx / frames;
    const vy = (dy - 0.5 * gravity * frames * frames) / frames;

    rockets.push({
      x: startX,
      y: startY,
      hist: [{ x: startX, y: startY }],
      vx,
      vy,
      gravity,
      age: 0,
      maxAge: frames,
      hue,
      onExplode
    });
    audio.playLaunch();
  }

  // Real Hanabi-style heart firework shell: particles blast outward directly along the parametric heart shape
  function explodeHeartFirework(cx, cy, scaleFactor = 1, count = 240, volume = 0.17) {
    audio.playFireworkPop(volume);

    shockwaves.push({
      x: cx,
      y: cy,
      r: 6,
      maxR: 130 * scaleFactor,
      alpha: 0.65,
      lineWidth: 2.5,
      color: '255, 165, 205'
    });

    const baseSpeed = 8.4 * scaleFactor;
    const layers = [
      { mult: 1.0, share: 0.62, size: 2.7, decay: 0.0085 },
      { mult: 0.78, share: 0.24, size: 2.1, decay: 0.0105 },
      { mult: 1.12, share: 0.14, size: 1.7, decay: 0.0125 }
    ];

    for (const layer of layers) {
      const n = Math.floor(count * layer.share);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.03;
        const p = heartPoint(t);
        const jitter = 0.96 + Math.random() * 0.08;
        const col = pickHeartColor();
        spawnSpark({
          x: cx,
          y: cy,
          vx: p.x * baseSpeed * layer.mult * jitter,
          vy: p.y * baseSpeed * layer.mult * jitter,
          gravity: 0.026,
          drag: 0.962,
          size: layer.size * (0.8 + Math.random() * 0.45),
          h: col.h,
          s: col.s,
          l: col.l,
          decay: layer.decay * (0.85 + Math.random() * 0.35),
          twinkle: true
        });
      }
    }

    // Golden center core flash sparks
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1 + Math.random() * 3.8 * scaleFactor;
      spawnSpark({
        x: cx,
        y: cy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        gravity: 0.03,
        drag: 0.95,
        size: 1.8,
        h: 42,
        s: 100,
        l: 82,
        decay: 0.018 + Math.random() * 0.012,
        twinkle: true
      });
    }
  }

  // Round chrysanthemum/peony firework burst (used along heart perimeter & ambient celebration)
  function explodePeonyFirework(cx, cy, radiusScale = 1, count = 75, volume = 0.08, customHue = null) {
    if (volume > 0) audio.playFireworkPop(volume);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.12;
      const speed = (1.8 + Math.random() * 4.4) * radiusScale;
      const col = customHue !== null
        ? { h: customHue + (Math.random() - 0.5) * 22, s: 100, l: 68 }
        : pickHeartColor();
      spawnSpark({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.042,
        drag: 0.96,
        size: 1.5 + Math.random() * 1.9,
        h: col.h,
        s: col.s,
        l: col.l,
        decay: 0.013 + Math.random() * 0.012,
        twinkle: true
      });
    }
  }

  // Living firework heart contour made of sparkling pyrotechnic emitters
  function initLivingHeart() {
    heartAnchorParticles.length = 0;
    const total = 150;
    for (let i = 0; i < total; i++) {
      const t = (i / total) * Math.PI * 2;
      const col = pickHeartColor();
      heartAnchorParticles.push({
        t,
        offsetR: (Math.random() - 0.5) * 0.075,
        size: 1.8 + Math.random() * 2.1,
        h: col.h,
        s: col.s,
        l: col.l + 8,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.05 + Math.random() * 0.08,
        sparkTimer: Math.random() * 40
      });
    }
    heartActive = true;
    heartRevealProgress = 0;
  }

  // Cascade firework pops symmetrically down both sides of the heart outline
  function runHeartPerimeterCascade() {
    const { cx, cy, scale } = getHeartCenterAndScale();
    const pairs = 11;
    for (let i = 0; i <= pairs; i++) {
      const t = (i / pairs) * Math.PI; // 0 (top center dip) -> PI (bottom tip)
      const delay = i * 95;
      scheduleTimeout(() => {
        if (mode !== 'finale') return;
        const rightPt = heartPoint(t);
        const rx = cx + rightPt.x * scale;
        const ry = cy + rightPt.y * scale;
        explodePeonyFirework(rx, ry, 0.58, 32, i % 2 === 0 ? 0.065 : 0);

        if (i > 0 && i < pairs) {
          const leftPt = heartPoint(-t);
          const lx = cx + leftPt.x * scale;
          const ly = cy + leftPt.y * scale;
          explodePeonyFirework(lx, ly, 0.58, 32, 0);
        }
      }, delay);
    }
  }

  /* =========================================================
     GÖKÇE EXPLOSION & FIREWORK HEART CHOREOGRAPHY
     ========================================================= */
  function scheduleTimeout(fn, ms) {
    const id = setTimeout(fn, ms);
    sequenceTimers.push(id);
    return id;
  }

  function clearSequenceTimers() {
    for (const id of sequenceTimers) clearTimeout(id);
    sequenceTimers.length = 0;
    if (overchargeSparkEmitter) {
      clearInterval(overchargeSparkEmitter);
      overchargeSparkEmitter = null;
    }
  }

  function triggerGokceSequence() {
    if (mode !== 'idle') return;
    mode = 'overcharging';
    clearSequenceTimers();
    nameInput.blur();

    // Begin overcharge visually and audibly
    barWrapper.classList.add('active', 'overcharging');
    barValue.classList.add('visible');
    barFill.style.height = 'calc(100% - 8px)';
    barShell.setAttribute('aria-valuenow', '100');
    audio.playOvercharge(1.48);

    // Ramp percentage past 100% -> 999% -> ∞
    animateValueNumber(100, 420);
    scheduleTimeout(() => {
      if (mode !== 'overcharging') return;
      barWrapper.classList.add('cracking');
      animateValueNumber(999, 620);
    }, 440);

    scheduleTimeout(() => {
      if (mode !== 'overcharging') return;
      barWrapper.classList.add('overcharging-critical');
      if (numberRafId) cancelAnimationFrame(numberRafId);
      barValue.textContent = '∞';
    }, 1050);

    // Continuous sparks leaking out of the trembling, cracking bar
    overchargeSparkEmitter = setInterval(() => {
      if (mode !== 'overcharging') return;
      const rect = barShell.getBoundingClientRect();
      const burstCount = barWrapper.classList.contains('overcharging-critical') ? 7 : 3;
      for (let i = 0; i < burstCount; i++) {
        const edgeX = rect.left + Math.random() * rect.width;
        const edgeY = rect.top + Math.random() * rect.height;
        const angle = (Math.random() - 0.5) * Math.PI * 2;
        const spd = 1.8 + Math.random() * 4.5;
        const col = Math.random() > 0.4 ? { h: 342, s: 100, l: 72 } : { h: 42, s: 100, l: 78 };
        spawnSpark({
          x: edgeX,
          y: edgeY,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 1.2,
          gravity: 0.08,
          drag: 0.96,
          size: 1.5 + Math.random() * 1.8,
          h: col.h,
          s: col.s,
          l: col.l,
          decay: 0.03 + Math.random() * 0.025,
          twinkle: true
        });
      }
    }, 45);

    // PHASE 2: BAR EXPLOSION! (at 1.50s)
    scheduleTimeout(() => {
      if (mode !== 'overcharging') return;
      mode = 'finale';
      finaleStartTime = performance.now();
      lastAmbientLaunch = finaleStartTime;
      lastHeartBurstTime = finaleStartTime;

      if (overchargeSparkEmitter) {
        clearInterval(overchargeSparkEmitter);
        overchargeSparkEmitter = null;
      }

      const barRect = barShell.getBoundingClientRect();
      const originX = barRect.left + barRect.width / 2;
      const originY = barRect.top + barRect.height / 2;

      // Shatter bar UI + flash + screen shake
      barWrapper.classList.add('exploded');
      nameForm.classList.add('hidden-finale');
      flashOverlay.classList.add('flash');
      document.body.classList.add('shaking');

      audio.playExplosion();
      spawnBarExplosion(barRect);

      scheduleTimeout(() => flashOverlay.classList.remove('flash'), 90);
      scheduleTimeout(() => document.body.classList.remove('shaking'), 520);

      // PHASE 3: Launch firework rockets directly into the sky to form the giant firework heart!
      const { cx, cy, scale } = getHeartCenterAndScale();
      const scaleFactor = Math.max(0.85, Math.min(scale / 170, 1.35));

      // Main central heart firework rocket launching right out of the exploded bar
      scheduleTimeout(() => {
        if (mode !== 'finale') return;
        launchRocket(originX, originY, cx, cy, (x, y) => {
          explodeHeartFirework(x, y, scaleFactor * 1.15, 300, 0.2);
          initLivingHeart();
          // Trigger cascading mini firework blooms along the entire heart contour
          scheduleTimeout(() => {
            if (mode === 'finale') runHeartPerimeterCascade();
          }, 260);
        }, 345);
      }, 140);

      // Accompanying wing rockets launching from lower-left and lower-right for true sky-show depth
      const wingTargets = [
        { sx: width * 0.24, sy: height + 10, tx: cx - scale * 0.72, ty: cy - scale * 0.45, delay: 320, hue: 38 },
        { sx: width * 0.76, sy: height + 10, tx: cx + scale * 0.72, ty: cy - scale * 0.45, delay: 380, hue: 340 },
        { sx: width * 0.35, sy: height + 10, tx: cx - scale * 0.48, ty: cy + scale * 0.35, delay: 620, hue: 325 },
        { sx: width * 0.65, sy: height + 10, tx: cx + scale * 0.48, ty: cy + scale * 0.35, delay: 680, hue: 45 }
      ];

      wingTargets.forEach((w) => {
        scheduleTimeout(() => {
          if (mode !== 'finale') return;
          launchRocket(w.sx, w.sy, w.tx, w.ty, (x, y) => {
            explodePeonyFirework(x, y, 0.85 * scaleFactor, 65, 0.09, w.hue);
          }, w.hue);
        }, w.delay);
      });

      // Second grand heart burst echo to amplify the firework heart brilliance
      scheduleTimeout(() => {
        if (mode !== 'finale') return;
        launchRocket(cx, height + 12, cx, cy, (x, y) => {
          explodeHeartFirework(x, y, scaleFactor * 1.05, 240, 0.16);
        }, 352);
      }, 2150);

      // Gently reveal the minimal replay button once the user has enjoyed the heart
      scheduleTimeout(() => {
        if (mode === 'finale') {
          resetBtn.classList.add('visible');
          resetBtn.setAttribute('aria-hidden', 'false');
          resetBtn.tabIndex = 0;
        }
      }, 4200);
    }, 1500);
  }

  /* =========================================================
     NORMAL NAME SUBMISSION (VERTICAL BAR RISES UPWARD)
     ========================================================= */
  function setNormalBarLevel(rawName) {
    if (mode !== 'idle') return;
    const trimmed = rawName.trim();
    if (!trimmed) {
      resetBarToZero();
      return;
    }

    const level = computeNameLevel(trimmed);
    currentLevel = level;
    applyBarPalette(level);
    barWrapper.classList.add('active');
    barFill.style.height = `calc(${level}% - 4px)`;
    barShell.setAttribute('aria-valuenow', String(level));
    barValue.classList.add('visible');
    animateValueNumber(level, 780);
    audio.playRise(level);

    // Subtle rising shimmer sparks at the top of the bar
    const rect = barShell.getBoundingClientRect();
    const surfaceY = rect.bottom - (rect.height * level) / 100;
    for (let i = 0; i < 12; i++) {
      spawnSpark({
        x: rect.left + rect.width * (0.2 + Math.random() * 0.6),
        y: surfaceY,
        vx: (Math.random() - 0.5) * 1.8,
        vy: -(1.2 + Math.random() * 2.4),
        gravity: 0.02,
        drag: 0.96,
        size: 1.5 + Math.random() * 1.3,
        h: 315 + Math.random() * 45,
        s: 95,
        l: 78,
        decay: 0.025 + Math.random() * 0.02,
        twinkle: false,
        trail: false
      });
    }
  }

  function resetBarToZero() {
    currentLevel = 0;
    displayedNumber = 0;
    lastSubmittedNormalized = '';
    barWrapper.classList.remove('active', 'overcharging', 'overcharging-critical', 'cracking', 'exploded');
    barFill.style.height = '0%';
    barShell.setAttribute('aria-valuenow', '0');
    barValue.classList.remove('visible');
    barValue.textContent = '';
  }

  function fullReset() {
    clearSequenceTimers();
    mode = 'idle';
    heartActive = false;
    heartRevealProgress = 0;
    heartAnchorParticles.length = 0;
    rockets.length = 0;
    resetBtn.classList.remove('visible');
    resetBtn.setAttribute('aria-hidden', 'true');
    resetBtn.tabIndex = -1;
    nameForm.classList.remove('hidden-finale');
    resetBarToZero();
    nameInput.value = '';
    submitBtn.classList.remove('ready');
    setTimeout(() => nameInput.focus(), 120);
  }

  function evaluateName(raw, isExplicitSubmit = false) {
    if (mode !== 'idle') return;
    const normalized = normalizeTurkish(raw);
    if (!normalized) {
      resetBarToZero();
      return;
    }

    // Avoid redundant re-trigger on identical text from debounce unless user explicitly presses submit
    if (!isExplicitSubmit && normalized === lastSubmittedNormalized) {
      return;
    }

    lastSubmittedNormalized = normalized;

    if (isGokceName(raw)) {
      triggerGokceSequence();
    } else {
      setNormalBarLevel(raw);
    }
  }

  /* =========================================================
     INPUT & INTERACTION EVENTS
     ========================================================= */
  nameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounceTimer);
    evaluateName(nameInput.value, true);
  });

  nameInput.addEventListener('input', () => {
    const val = nameInput.value;
    const trimmed = val.trim();
    submitBtn.classList.toggle('ready', trimmed.length > 0);
    clearTimeout(debounceTimer);

    if (!trimmed) {
      resetBarToZero();
      return;
    }

    // Immediate snappy reaction once "Gökçe" is typed, or smooth auto-update after pausing on any name
    if (isGokceName(trimmed)) {
      debounceTimer = setTimeout(() => evaluateName(nameInput.value, false), 360);
    } else if (trimmed.length >= 2) {
      debounceTimer = setTimeout(() => evaluateName(nameInput.value, false), 620);
    }
  });

  resetBtn.addEventListener('click', fullReset);

  // Interactive delight: clicking/tapping anywhere in the sky during the firework heart finale launches a mini heart firework!
  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'finale') return;
    const tx = e.clientX;
    const ty = e.clientY;
    const startX = tx + (Math.random() - 0.5) * 140;
    launchRocket(startX, height + 10, tx, ty, (x, y) => {
      explodeHeartFirework(x, y, 0.58 + Math.random() * 0.25, 110, 0.11);
    }, 342);
  });

  /* =========================================================
     MAIN 60FPS RENDER LOOP
     ========================================================= */
  function render(now) {
    requestAnimationFrame(render);

    // Clean transparent clear every frame (eliminates 8-bit canvas banding & shard ghosts)
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, width, height);

    // 1. Twinkling background stars
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.phase += s.speed;
      const alpha = s.baseAlpha * (0.55 + 0.45 * Math.sin(s.phase));
      ctx.fillStyle = `rgba(235, 228, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Ambient & periodic heart fireworks during finale
    if (mode === 'finale' && heartActive) {
      const { cx, cy, scale } = getHeartCenterAndScale();
      const scaleFactor = Math.max(0.85, Math.min(scale / 170, 1.3));

      // Gentle ambient fireworks in the surrounding sky
      if (now - lastAmbientLaunch > 1550) {
        lastAmbientLaunch = now + Math.random() * 750;
        const side = Math.random() > 0.5 ? 1 : -1;
        const tx = cx + side * (scale * (0.65 + Math.random() * 0.85));
        const clampedTx = Math.max(60, Math.min(width - 60, tx));
        const ty = Math.max(85, Math.min(height * 0.62, cy + (Math.random() - 0.55) * scale * 1.1));
        const sx = clampedTx + (Math.random() - 0.5) * 120;
        const hue = [342, 355, 325, 38, 18][Math.floor(Math.random() * 5)];
        const isMiniHeart = Math.random() < 0.45;
        launchRocket(sx, height + 10, clampedTx, ty, (x, y) => {
          if (isMiniHeart) {
            explodeHeartFirework(x, y, 0.48 * scaleFactor, 95, 0.08);
          } else {
            explodePeonyFirework(x, y, 0.72 * scaleFactor, 58, 0.075, hue);
          }
        }, hue);
      }

      // Grand recurring central heart firework pulse every ~4.6 seconds
      if (now - lastHeartBurstTime > 4600) {
        lastHeartBurstTime = now;
        launchRocket(cx + (Math.random() - 0.5) * 70, height + 12, cx, cy, (x, y) => {
          explodeHeartFirework(x, y, scaleFactor * 1.05, 220, 0.14);
        }, 345);
      }
    }

    // 3. Living sparkling firework heart (radiates soft golden-rose embers & beats gently)
    if (heartActive) {
      heartRevealProgress = Math.min(1, heartRevealProgress + 0.022);
      const { cx, cy, scale } = getHeartCenterAndScale();
      // Organic double-heartbeat pulse
      const beatCycle = ((now - finaleStartTime) * 0.0028) % (Math.PI * 2);
      const beat = 1 + 0.036 * Math.pow(Math.max(0, Math.sin(beatCycle)), 4) + 0.018 * Math.pow(Math.max(0, Math.sin(beatCycle - 0.55)), 4);

      // Soft warm ambient halo behind the heart
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(cx, cy, scale * 0.1, cx, cy, scale * 1.45);
      halo.addColorStop(0, `rgba(255, 70, 140, ${(0.11 * heartRevealProgress).toFixed(3)})`);
      halo.addColorStop(0.5, `rgba(255, 110, 165, ${(0.045 * heartRevealProgress).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(255, 70, 140, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.45, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < heartAnchorParticles.length; i++) {
        const hp = heartAnchorParticles[i];
        hp.phase += hp.twinkleSpeed;
        const p = heartPoint(hp.t);
        const rScale = scale * (1 + hp.offsetR) * beat;
        const x = cx + p.x * rScale;
        const y = cy + p.y * rScale;

        const twinkle = 0.45 + 0.55 * Math.sin(hp.phase);
        const alpha = heartRevealProgress * (0.52 + 0.48 * twinkle);
        const radius = hp.size * (0.75 + 0.5 * twinkle);

        // Glowing firework sparkler node
        ctx.fillStyle = `hsla(${hp.h}, ${hp.s}%, ${hp.l}%, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        // Bright white-hot core on peak twinkle
        if (twinkle > 0.72) {
          ctx.fillStyle = `rgba(255, 250, 245, ${(alpha * 0.85).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, radius * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }

        // Shed gentle downward falling firework embers along the heart contour
        hp.sparkTimer -= 1;
        if (hp.sparkTimer <= 0) {
          hp.sparkTimer = 26 + Math.random() * 58;
          if (sparks.length < 1350) {
            const outwardAngle = Math.atan2(p.y, p.x) + (Math.random() - 0.5) * 0.7;
            const spd = 0.4 + Math.random() * 1.35;
            spawnSpark({
              x,
              y,
              vx: Math.cos(outwardAngle) * spd,
              vy: Math.sin(outwardAngle) * spd - 0.25,
              gravity: 0.032,
              drag: 0.965,
              size: 1.1 + Math.random() * 1.3,
              h: Math.random() > 0.3 ? hp.h : 42,
              s: 100,
              l: 76,
              alpha: 0.85,
              decay: 0.022 + Math.random() * 0.018,
              twinkle: true
            });
          }
        }
      }
    }

    // 4. Shockwaves
    ctx.globalCompositeOperation = 'lighter';
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.r += (sw.maxR - sw.r) * 0.14 + 3.5;
      sw.alpha *= 0.89;
      if (sw.alpha < 0.015 || sw.r >= sw.maxR) {
        shockwaves.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(${sw.color}, ${sw.alpha.toFixed(3)})`;
      ctx.lineWidth = sw.lineWidth * sw.alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 5. Flying firework rockets
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.vy += r.gravity;
      r.x += r.vx;
      r.y += r.vy;
      r.age++;

      r.hist.push({ x: r.x, y: r.y });
      if (r.hist.length > 9) r.hist.shift();

      // Luminous tapering comet tail
      if (r.hist.length > 1) {
        ctx.lineCap = 'round';
        for (let k = 1; k < r.hist.length; k++) {
          const ratio = k / (r.hist.length - 1);
          ctx.strokeStyle = `hsla(${r.hue}, 100%, ${72 + ratio * 20}%, ${(ratio * 0.85).toFixed(3)})`;
          ctx.lineWidth = 0.8 + ratio * 2.2;
          ctx.beginPath();
          ctx.moveTo(r.hist[k - 1].x, r.hist[k - 1].y);
          ctx.lineTo(r.hist[k].x, r.hist[k].y);
          ctx.stroke();
        }
      }

      ctx.fillStyle = '#fff9f0';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Golden comet tail sparks
      for (let t = 0; t < 2; t++) {
        spawnSpark({
          x: r.x,
          y: r.y,
          vx: -r.vx * 0.18 + (Math.random() - 0.5) * 0.9,
          vy: -r.vy * 0.18 + (Math.random() - 0.5) * 0.9,
          gravity: 0.03,
          drag: 0.94,
          size: 1.3 + Math.random() * 1.1,
          h: 38 + Math.random() * 16,
          s: 100,
          l: 78,
          alpha: 0.85,
          decay: 0.045 + Math.random() * 0.03,
          twinkle: false,
          maxHist: 4
        });
      }

      if (r.age >= r.maxAge) {
        const explodeFn = r.onExplode;
        const ex = r.x;
        const ey = r.y;
        rockets.splice(i, 1);
        if (explodeFn) explodeFn(ex, ey);
      }
    }

    // 6. Firework & explosion sparks (additive glow with crisp multi-point trails)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vy += p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;

      if (p.alpha <= 0.01) {
        sparks.splice(i, 1);
        continue;
      }

      if (p.trail) {
        p.hist.push({ x: p.x, y: p.y });
        if (p.hist.length > p.maxHist) p.hist.shift();
      }

      let drawAlpha = p.alpha;
      if (p.twinkle) {
        p.phase += 0.35;
        drawAlpha *= 0.6 + 0.4 * Math.sin(p.phase);
      }

      if (p.trail && p.hist.length > 1) {
        const tail = p.hist[0];
        const grad = ctx.createLinearGradient(tail.x, tail.y, p.x, p.y);
        grad.addColorStop(0, `hsla(${p.h}, ${p.s}%, ${p.l}%, 0)`);
        grad.addColorStop(1, `hsla(${p.h}, ${p.s}%, ${p.l}%, ${(drawAlpha * 0.92).toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(0.85, p.size * Math.min(1, p.alpha + 0.2));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        for (let k = 1; k < p.hist.length; k++) {
          ctx.lineTo(p.hist[k].x, p.hist[k].y);
        }
        ctx.stroke();
      }

      ctx.fillStyle = `hsla(${p.h}, ${p.s}%, ${Math.min(96, p.l + 15)}%, ${drawAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.6, p.size * 0.65 * Math.min(1, p.alpha + 0.25)), 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Shattered glass shards from the exploded bar
    ctx.globalCompositeOperation = 'source-over';
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.vy += sh.gravity;
      sh.vx *= 0.992;
      sh.x += sh.vx;
      sh.y += sh.vy;
      sh.rot += sh.vrot;
      sh.alpha -= 0.012;

      if (sh.alpha <= 0.01 || sh.y > height + 60) {
        shards.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.beginPath();
      sh.pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = `${sh.tint}${(sh.alpha * 0.42).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${(sh.alpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }
  }

  requestAnimationFrame(render);

  // Focus input cleanly on load
  nameInput.focus();
})();
