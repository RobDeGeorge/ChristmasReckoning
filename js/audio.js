// Procedural cartoon sound effects & cozy music-box Christmas tune using Web Audio API.

export class WorkshopAudio {
  constructor() {
    this.ctx = null;
    this.sfxEnabled = true;
    this.musicEnabled = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicTheme = 'workshop';
    this.noiseBuffer = null;
    this.lastSplatTime = 0;
    this.lastScreamTime = 0;
    this.lastSawTime = 0;
    this.lastSignBonkTime = 0;
    this.lastZapTime = 0;
    this.lastVoidFallTime = 0;
    this.lastCraftTime = 0;
    this.lastReindeerTime = 0;
    this.lastHayTime = 0;
    this.lastSplashTime = 0;
    this.lastMixerTime = 0;
    this.lastSnapTime = 0;
  }

  // Build the (suspended) audio graph ahead of the first tap so that first interaction —
  // grabbing an elf or switching scenes — doesn't pay the AudioContext start-up cost.
  prewarm() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this._createNoiseBuffer();
    } catch {
      this.ctx = null;
    }
  }

  unlock() {
    if (!this.ctx) {
      this.prewarm();
      if (!this.ctx) return;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    // iOS Safari reliably unlocks Web Audio when a silent 1-sample buffer plays inside a touch gesture
    if (!this._iosUnlocked && this.ctx) {
      this._iosUnlocked = true;
      try {
        const b = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = b;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {}
    }
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const length = this.ctx.sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setSfxEnabled(on) {
    this.sfxEnabled = on;
  }

  setMusicEnabled(on) {
    this.musicEnabled = on;
    if (on) {
      this.unlock();
      this._startMusicLoop();
    } else {
      this._stopMusicLoop();
    }
  }

  setMusicTheme(theme) {
    if (this.musicTheme === theme) return;
    this.musicTheme = theme;
    this.musicStep = 0;
    if (this.musicEnabled) {
      this._startMusicLoop();
    }
  }

  _canPlaySfx() {
    if (!this.sfxEnabled) return false;
    this.unlock();
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  // Cute high-pitched squeak when grabbing an elf
  playGrab() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 620 + Math.random() * 240;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.65, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(base * 1.2, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // Helium cartoon elf shriek!
  playScream(panicLevel = 1) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastScreamTime < 0.12) return;
    this.lastScreamTime = now;

    const dur = 0.24 + Math.random() * 0.18;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1500;
    filter.Q.value = 2.4;

    const f0 = 760 + Math.random() * 320 * panicLevel;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.38, now + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.85, now + dur);

    lfo.frequency.value = 28 + Math.random() * 14;
    lfoGain.gain.value = 48;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  // Wet meaty cartoon splat
  playSplat(intensity = 1) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplatTime < 0.045) return;
    this.lastSplatTime = now;

    const vol = Math.min(1, 0.4 + intensity * 0.6);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(950 + Math.random() * 450, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.16);
      filter.Q.value = 1.6;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.26 * vol, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.18);
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    g.gain.setValueAtTime(0.28 * vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  // Snappy bone crunch
  playCrunch() {
    if (!this._canPlaySfx() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.032;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800 + Math.random() * 1100;
      hp.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  // Dismemberment pop + wet rip
  playTear() {
    if (!this._canPlaySfx()) return;
    this.playCrunch();
    this.playSplat(1.2);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.1);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  // Spinning circular sawblade shred
  playSawHit() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSawTime < 0.08) return;
    this.lastSawTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.linearRampToValueAtTime(240, now + 0.18);
    osc.frequency.linearRampToValueAtTime(460, now + 0.28);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    filter.Q.value = 2.0;

    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);

    this.playSplat(0.9);
  }

  // Fireplace whoosh & sizzle
  playFireWhoosh() {
    if (!this._canPlaySfx() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(320, now);
    lp.frequency.exponentialRampToValueAtTime(1400, now + 0.12);
    lp.frequency.exponentialRampToValueAtTime(280, now + 0.42);
    lp.Q.value = 1.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.45);
  }

  // Sharp candy-cane impale shing + squelch
  playImpale() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1900, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.14);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
    this.playSplat(0.8);
  }

  // Hollow wooden thonk when hitting the hanging countdown sign
  playSignBonk(intensity = 1) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSignBonkTime < 0.07) return;
    this.lastSignBonkTime = now;

    const k = Math.max(0.4, Math.min(1.45, intensity));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195 + k * 24, now);
    osc.frequency.exponentialRampToValueAtTime(76 + k * 12, now + 0.13);
    g.gain.setValueAtTime(Math.min(0.32, 0.22 * k), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // Deep parade bass drum: a pitched thump with a short skin rattle on top
  playDrum(intensity = 1) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const k = Math.max(0.4, Math.min(1.5, intensity));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.5, 0.34 * k), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);

    const tap = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(310, now);
    tap.frequency.exponentialRampToValueAtTime(140, now + 0.05);
    tg.gain.setValueAtTime(Math.min(0.2, 0.13 * k), now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    tap.connect(tg);
    tg.connect(this.ctx.destination);
    tap.start(now);
    tap.stop(now + 0.08);
  }

  // Launch console countdown pip
  playBeep(freq = 660) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.07, now + 0.01);
    g.gain.setValueAtTime(0.07, now + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  // Rocket booster: a long filtered-noise roar that opens up and then tears away into the distance
  playRocketRoar() {
    if (!this._canPlaySfx() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = 1.6;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + 0.5);
    filter.frequency.exponentialRampToValueAtTime(500, now + dur);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.3, now + 0.12);
    ng.gain.setValueAtTime(0.3, now + 0.6);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.05);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(58, now);
    osc.frequency.exponentialRampToValueAtTime(150, now + 0.7);
    osc.frequency.exponentialRampToValueAtTime(90, now + dur);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  // Tactile hollow wood clack + rope creak when grabbing the countdown sign
  playSignGrab() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.075);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(920, now);
      bp.Q.value = 3.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.06, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.08);
    }
  }

  // Crisp twang + frayed rope snap when yanking a countdown sign rope free
  playRopeSnap() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    // Sharp snap crack
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850, now);
      bp.frequency.exponentialRampToValueAtTime(620, now + 0.09);
      bp.Q.value = 1.8;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.12);
    }

    // Taut hemp twang recoil
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.14);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // Bright North Pole shop bell ding!
  playBell() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const freqs = [1318.5, 2637.0, 3951.0];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const amp = 0.12 / (idx + 1);
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.7 / (idx + 1));
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.72);
    });
  }

  // Mop clean swoosh
  playMop() {
    if (!this._canPlaySfx() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(450, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.22);
    bp.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.25);
  }

  // High-voltage Christmas tree electric zap & crackle
  playZap() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastZapTime < 0.09) return;
    this.lastZapTime = now;

    // 1. Harsh 60Hz/120Hz electric buzz
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, now);
    lfo.type = 'square';
    lfo.frequency.value = 46;
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 1.4;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.20, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.27);
    lfo.stop(now + 0.27);

    // 2. Sharp electric arc crackle bursts
    if (this.noiseBuffer) {
      for (let i = 0; i < 3; i++) {
        const t = now + i * 0.045;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2600 + Math.random() * 1400;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.16, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.038);
        src.connect(hp);
        hp.connect(ng);
        ng.connect(this.ctx.destination);
        src.start(t);
        src.stop(t + 0.042);
      }
    }
  }

  // Sparkling cartoon window glass shatter!
  playGlassShatter() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3400, now);
      hp.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
      hp.Q.value = 1.1;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.32);
    }

    // Staggered crystalline glass shard tinkles
    for (let i = 0; i < 7; i++) {
      const t = now + i * 0.024 + Math.random() * 0.02;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      const f = 2200 + Math.random() * 3400;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, t + 0.14);
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    }
  }

  // Spring latch click as Toy Crusher Press triggers
  playPressArm() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.055);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // Heavy cast-iron Toy Crusher Press SLAM!
  playPressSlam() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    // Sub-bass anvil impact
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.30);

    // Metallic clang overtone
    const ring = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    ring.type = 'square';
    ring.frequency.setValueAtTime(420, now);
    ring.frequency.exponentialRampToValueAtTime(290, now + 0.16);
    rg.gain.setValueAtTime(0.11, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    ring.connect(rg);
    rg.connect(this.ctx.destination);
    ring.start(now);
    ring.stop(now + 0.19);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);
      lp.frequency.exponentialRampToValueAtTime(240, now + 0.22);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.25);
    }
  }

  // Hollow brick chimney drop slide + muffled thump
  playChimneyDrop() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    // Descending hollow tube slide
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.24);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.27);

    // Mid-shaft brick rattle bonks
    for (const delay of [0.16, 0.30]) {
      const t = now + delay;
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(150 + Math.random() * 40, t);
      thud.frequency.exponentialRampToValueAtTime(52, t + 0.08);
      tg.gain.setValueAtTime(0.16, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      thud.connect(tg);
      tg.connect(this.ctx.destination);
      thud.start(t);
      thud.stop(t + 0.10);
    }
  }

  // Fiery hearth cannon blast when an elf shoots out the bottom of the chimney!
  playChimneyBlast() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);

    this.playFireWhoosh();
  }

  // Descending cartoon Doppler falling whistle/wail into the starry void!
  playVoidFall() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastVoidFallTime < 0.25) return;
    this.lastVoidFallTime = now;

    const dur = 0.85;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(980 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(185, now + dur);

    lfo.frequency.value = 18;
    lfoGain.gain.value = 26;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.13, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  // Subtle wooden toy-maker hammer tap (only plays once audio is already unlocked!)
  playHammerTap() {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastCraftTime < 0.42) return;
    this.lastCraftTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 360 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.45, now + 0.045);
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.05);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // Soft metallic wrench clink / festive sparkle when finishing a toy
  playCraftClink() {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastCraftTime < 0.42) return;
    this.lastCraftTime = now;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 1180 + Math.random() * 420;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.12, now + 0.06);
    g.gain.setValueAtTime(0.032, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.10);
  }

  // Soft cozy mop swish while elves clean up messes (only plays once audio is unlocked)
  playMopSoft() {
    if (!this.sfxEnabled || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCraftTime < 0.45) return;
    this.lastCraftTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 + Math.random() * 180, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.16);
    bp.Q.value = 2.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.19);
  }

  // Startled cartoon reindeer honk-snort + collar jingle when grabbed!
  playReindeerGrab() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    const base = 210 + Math.random() * 55;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.21);

    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 2.2;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);

    // Quick sleigh-bell collar jingle
    this._playJingleChime(now + 0.02, 0.06);
  }

  // Panicked brassy cartoon reindeer bellow/bray!
  playReindeerBellow(panicLevel = 1) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastReindeerTime < 0.16) return;
    this.lastReindeerTime = now;

    const dur = 0.28 + Math.random() * 0.20;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    const f0 = 185 + Math.random() * 65 * panicLevel;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.32, now + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.72, now + dur);

    lfo.frequency.value = 20 + Math.random() * 10;
    lfoGain.gain.value = 22;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.value = 540 + Math.random() * 180;
    filter.Q.value = 2.0;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  // Splashy plop into the watering trough!
  playWaterSplash() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplashTime < 0.10) return;
    this.lastSplashTime = now;

    // Low bubbly plop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.16);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);

    // Filtered white-noise water spray
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(480, now + 0.28);
      bp.Q.value = 0.9;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.24, now + 0.02);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.32);
    }
  }

  // Crispy golden straw rustle & soft thump when tossed into a hay bay
  playHayPoof() {
    if (!this._canPlaySfx() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastHayTime < 0.09) return;
    this.lastHayTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900 + Math.random() * 500, now);
    bp.frequency.exponentialRampToValueAtTime(700, now + 0.22);
    bp.Q.value = 1.3;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.20, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.25);
  }

  // Crystalline ice spike crunch + impale squelch
  playIcicleImpale() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.022;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const f = 2400 + Math.random() * 2000;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, t + 0.14);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.15);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.16);
    }
    this.playSplat(0.95);
  }

  // Oil lantern glass clink + flame whoosh
  playLanternFlare() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.09);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
    this.playFireWhoosh();
  }

  // Barn gate wooden swing + cheerful sleigh-bell jingle!
  playBarnGate() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.linearRampToValueAtTime(195, now + 0.18);
    osc.frequency.linearRampToValueAtTime(130, now + 0.30);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.13, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);

    this._playJingleChime(now + 0.05, 0.09);
    this._playJingleChime(now + 0.15, 0.07);
  }

  _playJingleChime(startTime, vol = 0.08) {
    if (!this.ctx) return;
    for (const f of [2637, 3520, 4186]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f + (Math.random() - 0.5) * 60;
      g.gain.setValueAtTime(vol * 0.5, startTime);
      g.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.18);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + 0.19);
    }
  }

  // Crisp cookie snap when a gingerbread limb breaks off!
  playCookieSnap() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSnapTime < 0.05) return;
    this.lastSnapTime = now;

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800 + Math.random() * 900, now);
      bp.Q.value = 2.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.07);
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980 + Math.random() * 240, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.06);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // Cheerful metallic oven timer DING! + steam release
  playOvenDing() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    for (const [f, vol, dur] of [[2093, 0.16, 0.65], [4186, 0.07, 0.42], [3136, 0.05, 0.35]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
    this.playFireWhoosh();
  }

  // Heavy cast-iron oven door slam!
  playOvenSlam() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  // Planetary stand mixer whirr + frosting splat!
  playMixerWhirr() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastMixerTime < 0.11) return;
    this.lastMixerTime = now;

    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(340, now + 0.16);
    lfo.frequency.value = 26;
    lfoG.gain.value = 34;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 780;
    bp.Q.value = 1.8;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.23);
    lfo.stop(now + 0.23);
  }

  // Motorized dough sheeter / rolling pin squish!
  playRollSquish() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.24);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.27);
    this.playSplat(0.85);
  }

  // Squeaky cookie voice chirp when grabbing a gingerbread man!
  playGingerbreadSqueak() {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 920 + Math.random() * 280;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.075);
    osc.frequency.exponentialRampToValueAtTime(base * 1.08, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.15, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // Cute resonant nasal "noot!" chirp for sign-cleaning penguins
  playPenguinChirp(volume = 1.0) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const base = 460 + Math.random() * 140;
    osc.frequency.setValueAtTime(base * 0.92, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(base * 0.86, now + 0.13);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1180, now);
    bp.Q.value = 3.6;
    const amp = Math.min(0.18, 0.13 * volume);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // Panicked penguin squawk / honk-scream when grabbed or flung!
  playPenguinScream(panicLevel = 1.0) {
    if (!this._canPlaySfx()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastScreamTime < 0.12) return;
    this.lastScreamTime = now;

    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const base = 520 + Math.random() * 140 + panicLevel * 90;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.42, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(base * 0.78, now + 0.28);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.Q.value = 2.8;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.22, 0.15 * panicLevel), now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  // Cheerful, slightly eerie music-box rendition of "Deck the Halls", "Jingle Bells", or "Dance of the Sugar Plum Fairy"
  _playMusicBoxNote(midi) {
    if (!this.ctx || this.ctx.state !== 'running' || midi === null) return;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const og = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.value = freq;
    overtone.type = 'sine';
    overtone.frequency.value = freq * 2.0;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);

    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.018, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);

    osc.connect(g);
    overtone.connect(og);
    g.connect(this.ctx.destination);
    og.connect(this.ctx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 0.58);
    overtone.stop(now + 0.25);
  }

  _startMusicLoop() {
    this._stopMusicLoop();
    const deckTheHalls = [
      79, null, null, 77, 76, null, 74, null,
      72, null, 74, null, 76, null, 72, null,
      74, 76, 77, 74, 76, null, null, 74,
      72, null, 71, null, 72, null, null, null,
      79, null, null, 77, 76, null, 74, null,
      72, null, 74, null, 76, null, 72, null,
      74, 76, 77, 74, 76, null, null, 74,
      72, null, 71, null, 72, null, null, null,
      74, null, null, 76, 77, null, 74, null,
      76, null, null, 77, 79, null, 74, null,
      76, 77, 79, null, 81, 83, 84, null,
      83, null, 81, null, 79, null, null, null,
      79, null, null, 77, 76, null, 74, null,
      72, null, 74, null, 76, null, 72, null,
      81, 81, 81, 81, 79, null, null, 77,
      76, null, 74, null, 72, null, null, null,
    ];
    const jingleBells = [
      76, null, 76, null, 76, null, null, null,
      76, null, 76, null, 76, null, null, null,
      76, null, 79, null, 72, null, null, 74,
      76, null, null, null, null, null, null, null,
      77, null, 77, null, 77, null, null, 77,
      77, null, 76, null, 76, null, 76, 76,
      76, null, 74, null, 74, null, 76, null,
      74, null, null, null, 79, null, null, null,
      76, null, 76, null, 76, null, null, null,
      76, null, 76, null, 76, null, null, null,
      76, null, 79, null, 72, null, null, 74,
      76, null, null, null, null, null, null, null,
      77, null, 77, null, 77, null, null, 77,
      77, null, 76, null, 76, null, 76, 76,
      79, null, 79, null, 77, null, 74, null,
      72, null, null, null, null, null, null, null,
    ];
    const sugarPlumFairy = [
      79, 76, 79, null, 78, null, 75, null,
      76, null, 74, 74, 74, null, null, null,
      73, 73, 73, null, 72, 72, 72, null,
      71, 76, 72, 76, 71, null, null, null,
      79, 76, 79, null, 78, null, 83, null,
      79, null, 81, 81, 81, null, null, null,
      79, 79, 79, null, 78, 78, 78, null,
      76, 79, 76, 71, 76, null, null, null,
      79, 76, 79, null, 78, null, 75, null,
      76, null, 74, 74, 74, null, null, null,
      73, 73, 73, null, 72, 72, 72, null,
      71, 76, 72, 76, 71, null, null, null,
      83, 81, 79, 78, 76, 75, 76, 79,
      81, 79, 78, 76, 74, null, null, null,
      79, 76, 74, 72, 71, 74, 76, 78,
      76, null, null, null, null, null, null, null,
    ];
    // "Good King Wenceslas": a stately, march-like carol for the Guard Hall
    const goodKingWenceslas = [
      79, null, 79, null, 79, null, 81, null,
      79, null, 79, null, 74, null, null, null,
      76, null, 74, null, 76, null, 78, null,
      79, null, null, null, 79, null, null, null,
      79, null, 79, null, 79, null, 81, null,
      79, null, 79, null, 74, null, null, null,
      76, null, 74, null, 76, null, 78, null,
      79, null, null, null, 79, null, null, null,
      86, null, 84, null, 83, null, 81, null,
      83, null, 81, null, 79, null, null, null,
      76, null, 74, null, 76, null, 78, null,
      79, null, null, null, 79, null, null, null,
      74, null, 74, null, 76, null, 78, null,
      79, null, 79, null, 81, null, null, null,
      86, null, 84, null, 83, null, 81, null,
      79, null, null, null, 84, null, null, null,
      79, null, null, null, null, null, null, null,
    ];
    // "We Wish You a Merry Christmas": a cheerful send-off for the Sleigh Hangar
    const weWishYou = [
      74, null,
      79, null, 79, 81, 79, 78,
      76, null, 76, null, 76, null,
      81, null, 81, 83, 81, 79,
      78, null, 74, null, 74, null,
      83, null, 83, 84, 83, 81,
      79, null, 76, null, 74, 74,
      76, null, 81, null, 78, null,
      79, null, null, null, 74, null,
      79, null, 79, null, 79, null,
      78, null, null, null, 78, null,
      79, null, 78, null, 76, null,
      74, null, null, null, 81, null,
      83, null, 81, null, 79, null,
      86, null, 74, null, 74, 74,
      76, null, 81, null, 78, null,
      79, null, null, null, null, null,
      null, null,
    ];
    const melody = this.musicTheme === 'stables'
      ? jingleBells
      : this.musicTheme === 'bakery'
        ? sugarPlumFairy
        : this.musicTheme === 'guardhall'
          ? goodKingWenceslas
          : this.musicTheme === 'hangar'
            ? weWishYou
            : deckTheHalls;
    this.musicTimer = window.setInterval(() => {
      if (!this.musicEnabled) return;
      const note = melody[this.musicStep % melody.length];
      this._playMusicBoxNote(note);
      this.musicStep++;
    }, 215);
  }

  _stopMusicLoop() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
