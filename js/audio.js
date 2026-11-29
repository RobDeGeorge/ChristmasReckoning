// Procedural Web Audio API synthesizer + sweet Christmas music-box player
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const STORAGE_KEY = 'cr_workshop_audio_v1';

  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let musicGain = null;
  let noiseBuffer = null;

  let sfxEnabled = true;
  let musicEnabled = true;
  let unlocked = false;

  // Cooldown map to prevent clipping when 5 elves explode on the same frame
  const lastPlayed = {};
  function throttle(key, ms) {
    const now = performance.now();
    if (lastPlayed[key] && now - lastPlayed[key] < ms) return false;
    lastPlayed[key] = now;
    return true;
  }

  // Load persisted audio prefs
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (typeof saved.sfx === 'boolean') sfxEnabled = saved.sfx;
    if (typeof saved.music === 'boolean') musicEnabled = saved.music;
  } catch (_) {}

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ sfx: sfxEnabled, music: musicEnabled }));
    } catch (_) {}
  }

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.88;

      sfxGain = ctx.createGain();
      sfxGain.gain.value = sfxEnabled ? 1.0 : 0.0;

      musicGain = ctx.createGain();
      musicGain.gain.value = musicEnabled ? 0.24 : 0.0;

      sfxGain.connect(comp);
      musicGain.connect(comp);
      comp.connect(masterGain);
      masterGain.connect(ctx.destination);

      // Shared white noise buffer (1.5s)
      const len = Math.floor(ctx.sampleRate * 1.5);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // ---------------- Sweet Music-Box Christmas Tunes ----------------
  // Format: [midiNote (0=rest), beats, optionalBassMidi]
  const SONGS = [
    // Jingle Bells (chorus)
    {
      bpm: 156,
      notes: [
        [76, 1, 60], [76, 1, 0], [76, 2, 64],
        [76, 1, 60], [76, 1, 0], [76, 2, 64],
        [76, 1, 60], [79, 1, 0], [72, 1.5, 64], [74, 0.5, 0],
        [76, 3, 60], [0, 1, 0],
        [77, 1, 65], [77, 1, 0], [77, 1.5, 69], [77, 0.5, 0],
        [77, 1, 60], [76, 1, 0], [76, 1, 64], [76, 0.5, 0], [76, 0.5, 0],
        [76, 1, 62], [74, 1, 0], [74, 1, 67], [76, 1, 0],
        [74, 2, 67], [79, 2, 67],
        [76, 1, 60], [76, 1, 0], [76, 2, 64],
        [76, 1, 60], [76, 1, 0], [76, 2, 64],
        [76, 1, 60], [79, 1, 0], [72, 1.5, 64], [74, 0.5, 0],
        [76, 3, 60], [0, 1, 0],
        [77, 1, 65], [77, 1, 0], [77, 1.5, 69], [77, 0.5, 0],
        [77, 1, 60], [76, 1, 0], [76, 1, 64], [76, 0.5, 0], [76, 0.5, 0],
        [79, 1, 67], [79, 1, 0], [77, 1, 65], [74, 1, 62],
        [72, 3, 60], [0, 1, 0]
      ]
    },
    // Dance of the Sugar Plum Fairy (classic spooky-cute music box contrast!)
    {
      bpm: 132,
      notes: [
        [79, 0.5, 64], [76, 0.5, 0], [79, 1, 64], [78, 1, 63],
        [75, 1, 63], [76, 1, 64], [74, 0.5, 0], [74, 0.5, 0], [74, 1, 62],
        [73, 0.5, 61], [73, 0.5, 0], [73, 1, 61], [72, 0.5, 60], [72, 0.5, 0], [72, 1, 60],
        [71, 0.5, 59], [76, 0.5, 0], [72, 0.5, 0], [76, 0.5, 0], [71, 2, 59],
        [79, 0.5, 64], [76, 0.5, 0], [79, 1, 64], [81, 1, 66],
        [83, 1, 67], [79, 1, 64], [78, 1, 63], [76, 1, 64],
        [74, 1, 62], [72, 1, 60], [71, 2, 59], [0, 2, 0]
      ]
    },
    // We Wish You a Merry Christmas
    {
      bpm: 148,
      notes: [
        [74, 1, 62],
        [79, 1, 67], [79, 0.5, 0], [81, 0.5, 0], [79, 0.5, 0], [78, 0.5, 0],
        [76, 1, 64], [76, 1, 0], [76, 1, 64],
        [81, 1, 69], [81, 0.5, 0], [83, 0.5, 0], [81, 0.5, 0], [79, 0.5, 0],
        [78, 1, 66], [74, 1, 62], [74, 1, 0],
        [83, 1, 71], [83, 0.5, 0], [84, 0.5, 0], [83, 0.5, 0], [81, 0.5, 0],
        [79, 1, 67], [76, 1, 64], [74, 0.5, 0], [74, 0.5, 0],
        [76, 1, 60], [81, 1, 66], [78, 1, 62],
        [79, 2, 67], [0, 1, 0]
      ]
    },
    // Deck the Halls
    {
      bpm: 152,
      notes: [
        [79, 1.5, 67], [77, 0.5, 0], [76, 1, 64], [74, 1, 62],
        [72, 1, 60], [74, 1, 62], [76, 1, 64], [72, 1, 60],
        [74, 0.5, 62], [76, 0.5, 0], [77, 0.5, 0], [74, 0.5, 0], [76, 1.5, 64], [74, 0.5, 0],
        [72, 1, 60], [71, 1, 59], [72, 2, 60],
        [74, 1.5, 62], [76, 0.5, 0], [77, 1, 65], [74, 1, 62],
        [76, 1.5, 64], [77, 0.5, 0], [79, 1, 67], [74, 1, 62],
        [76, 0.5, 64], [77, 0.5, 0], [79, 1, 67], [81, 0.5, 69], [83, 0.5, 0], [84, 1, 72],
        [83, 1, 71], [81, 1, 69], [79, 2, 67]
      ]
    }
  ];

  let songIdx = 0;
  let noteIdx = 0;
  let nextNoteTime = 0;
  let musicTimer = null;

  function playMusicBoxPluck(freq, time, vol, isBass) {
    if (!ctx || !musicGain) return;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const g = ctx.createGain();
    const g2 = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    // Tiny cute metallic music-box tine ping
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * (isBass ? 2 : 3.005), time);

    const decay = isBass ? 0.85 : 0.72;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, time + decay);

    g2.gain.setValueAtTime(0.0001, time);
    g2.gain.linearRampToValueAtTime(vol * 0.22, time + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0005, time + 0.14);

    osc.connect(g);
    overtone.connect(g2);
    g.connect(musicGain);
    g2.connect(musicGain);

    osc.start(time);
    overtone.start(time);
    osc.stop(time + decay + 0.05);
    overtone.stop(time + 0.18);
  }

  function musicScheduler() {
    if (!ctx || !musicEnabled || !unlocked) return;
    const lookahead = 0.2;
    if (nextNoteTime < ctx.currentTime - 0.1) {
      nextNoteTime = ctx.currentTime + 0.05;
    }
    while (nextNoteTime < ctx.currentTime + lookahead) {
      const song = SONGS[songIdx];
      const [midi, beats, bass] = song.notes[noteIdx];
      const dur = (60 / song.bpm) * beats;
      if (midi > 0) {
        playMusicBoxPluck(midiToFreq(midi), nextNoteTime, 0.5, false);
      }
      if (bass > 0) {
        playMusicBoxPluck(midiToFreq(bass), nextNoteTime, 0.26, true);
      }
      nextNoteTime += dur;
      noteIdx++;
      if (noteIdx >= song.notes.length) {
        noteIdx = 0;
        songIdx = (songIdx + 1) % SONGS.length;
        nextNoteTime += 0.55; // Brief sweet breath between tunes
      }
    }
  }

  function startMusicLoop() {
    if (musicTimer) return;
    if (!ctx) return;
    nextNoteTime = ctx.currentTime + 0.06;
    musicTimer = setInterval(musicScheduler, 60);
  }

  function stopMusicLoop() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  // ---------------- Helper Noise & Synth Building Blocks ----------------
  function playNoiseBurst(opts) {
    if (!ctx || !sfxEnabled || !noiseBuffer) return;
    const t = ctx.currentTime + (opts.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType || 'bandpass';
    filter.frequency.setValueAtTime(opts.freq || 900, t);
    if (opts.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), t + (opts.dur || 0.15));
    }
    filter.Q.value = opts.q || 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(opts.vol || 0.3, t + (opts.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0005, t + (opts.dur || 0.15));

    src.connect(filter);
    filter.connect(g);
    g.connect(sfxGain);

    src.start(t, Math.random() * 0.5, (opts.dur || 0.15) + 0.05);
  }

  // ---------------- Public Audio API ----------------
  const Audio = {
    unlock() {
      const c = ensureContext();
      if (!c) return;
      unlocked = true;
      if (musicEnabled) startMusicLoop();
      this.syncUI();
    },

    isSfxEnabled() { return sfxEnabled; },
    isMusicEnabled() { return musicEnabled; },

    toggleSfx() {
      ensureContext();
      unlocked = true;
      sfxEnabled = !sfxEnabled;
      if (sfxGain && ctx) {
        sfxGain.gain.setTargetAtTime(sfxEnabled ? 1.0 : 0.0, ctx.currentTime, 0.02);
      }
      savePrefs();
      this.syncUI();
      if (sfxEnabled) this.doorJingle();
    },

    toggleMusic() {
      ensureContext();
      unlocked = true;
      musicEnabled = !musicEnabled;
      if (musicGain && ctx) {
        musicGain.gain.setTargetAtTime(musicEnabled ? 0.24 : 0.0, ctx.currentTime, 0.04);
      }
      if (musicEnabled) startMusicLoop();
      else stopMusicLoop();
      savePrefs();
      this.syncUI();
    },

    syncUI() {
      const btnM = document.getElementById('btn-music');
      const btnS = document.getElementById('btn-sfx');
      if (btnM) {
        btnM.classList.toggle('muted', !musicEnabled);
        btnM.classList.toggle('playing', musicEnabled && unlocked);
        btnM.setAttribute('aria-pressed', String(musicEnabled));
      }
      if (btnS) {
        btnS.classList.toggle('muted', !sfxEnabled);
        btnS.setAttribute('aria-pressed', String(sfxEnabled));
      }
    },

    // Innocent rubber-toy squeak when grabbing an elf!
    grabSqueak(pitchMul) {
      if (!sfxEnabled || !ctx || !throttle('grab', 45)) return;
      const t = ctx.currentTime;
      const p = pitchMul || (0.9 + Math.random() * 0.35);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 * p, t);
      osc.frequency.exponentialRampToValueAtTime(1180 * p, t + 0.055);
      osc.frequency.exponentialRampToValueAtTime(760 * p, t + 0.11);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.13);

      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.14);
    },

    // Hilarious tiny helium chipmunk panic scream!
    elfScream(pitchMul, intensity) {
      if (!sfxEnabled || !ctx || !throttle('scream', 120)) return;
      const t = ctx.currentTime;
      const p = pitchMul || (0.88 + Math.random() * 0.42);
      const dur = 0.22 + Math.min(0.28, (intensity || 0.5) * 0.25);

      const osc = ctx.createOscillator();
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      const formant = ctx.createBiquadFilter();
      const g = ctx.createGain();

      osc.type = 'sawtooth';
      const base = (660 + Math.random() * 180) * p;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.45, t + dur * 0.35);
      osc.frequency.exponentialRampToValueAtTime(base * 0.88, t + dur);

      vib.frequency.value = 26 + Math.random() * 14;
      vibGain.gain.value = 38;
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);

      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(1750 * p, t);
      formant.Q.value = 2.8;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.02);
      g.gain.setValueAtTime(0.21, t + dur * 0.65);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

      osc.connect(formant);
      formant.connect(g);
      g.connect(sfxGain);

      osc.start(t);
      vib.start(t);
      osc.stop(t + dur + 0.03);
      vib.stop(t + dur + 0.03);
    },

    // Cute wholesome elf giggle / chime
    elfGiggle(pitchMul) {
      if (!sfxEnabled || !ctx || !throttle('giggle', 260)) return;
      const t = ctx.currentTime;
      const p = pitchMul || 1;
      [0, 0.07, 0.14].forEach((off, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime((620 + i * 110) * p, t + off);
        osc.frequency.exponentialRampToValueAtTime((840 + i * 110) * p, t + off + 0.05);
        g.gain.setValueAtTime(0.001, t + off);
        g.gain.linearRampToValueAtTime(0.09, t + off + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.06);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t + off);
        osc.stop(t + off + 0.07);
      });
    },

    // Crunchy thud + wet cartoon splat!
    splat(force) {
      if (!sfxEnabled || !ctx || !throttle('splat', 38)) return;
      const f = Math.min(1.6, Math.max(0.35, force || 0.8));
      const t = ctx.currentTime;

      // Sub punch thump
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145 * (0.9 + Math.random() * 0.2), t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.13);
      g.gain.setValueAtTime(0.48 * f, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.16);

      // Wet squelch splash
      playNoiseBurst({
        filterType: 'bandpass',
        freq: 1450 + Math.random() * 500,
        freqEnd: 340,
        q: 2.0,
        vol: 0.36 * f,
        dur: 0.14
      });
      playNoiseBurst({
        delay: 0.025,
        filterType: 'bandpass',
        freq: 2600,
        freqEnd: 780,
        q: 3.0,
        vol: 0.2 * f,
        dur: 0.09
      });
    },

    // Crisp cartoon bone snap / dismemberment pop!
    boneCrunch() {
      if (!sfxEnabled || !ctx || !throttle('crunch', 45)) return;
      const t = ctx.currentTime;
      // Snappy pop
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.06);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.08);

      // 3 crisp bone crackle pops
      [0, 0.022, 0.05].forEach((d, idx) => {
        playNoiseBurst({
          delay: d,
          filterType: 'highpass',
          freq: 1700 + idx * 550,
          q: 1.5,
          vol: 0.42 - idx * 0.08,
          attack: 0.002,
          dur: 0.042
        });
      });
    },

    // Buzzsaw tearing through an elf!
    sawShred() {
      if (!sfxEnabled || !ctx || !throttle('saw', 70)) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.linearRampToValueAtTime(340, t + 0.08);
      osc.frequency.linearRampToValueAtTime(165, t + 0.22);

      f.type = 'bandpass';
      f.frequency.value = 1100;
      f.Q.value = 2.2;

      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc.connect(f);
      f.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.25);

      playNoiseBurst({ filterType: 'bandpass', freq: 2400, freqEnd: 800, q: 1.4, vol: 0.3, dur: 0.18 });
    },

    // Fireplace ignition whoosh & sizzle!
    fireIgnite() {
      if (!sfxEnabled || !ctx || !throttle('fire', 90)) return;
      playNoiseBurst({ filterType: 'lowpass', freq: 950, freqEnd: 220, vol: 0.44, dur: 0.34, attack: 0.02 });
      playNoiseBurst({ delay: 0.04, filterType: 'highpass', freq: 2800, vol: 0.24, dur: 0.42, attack: 0.03 });
    },

    // Bowling pin clatter + deep ball thud!
    bowlingStrike(hits) {
      if (!sfxEnabled || !ctx || !throttle('bowl', 70)) return;
      const t = ctx.currentTime;
      const count = Math.min(5, Math.max(2, hits || 3));
      for (let i = 0; i < count; i++) {
        const d = i * 0.032 + Math.random() * 0.015;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const f = 540 + i * 165 + Math.random() * 140;
        osc.frequency.setValueAtTime(f, t + d);
        osc.frequency.exponentialRampToValueAtTime(f * 0.72, t + d + 0.08);
        g.gain.setValueAtTime(0.28, t + d);
        g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.11);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t + d);
        osc.stop(t + d + 0.12);
      }
      playNoiseBurst({ filterType: 'bandpass', freq: 720, vol: 0.28, dur: 0.12 });
    },

    // Cartoon falling slide-whistle for Anvil / Giant Bauble!
    anvilWhistle() {
      if (!sfxEnabled || !ctx || !throttle('whistle', 120)) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, t);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.32);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.33);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.35);
    },

    // Massive metallic CLANG / shatter!
    anvilClang(isGlass) {
      if (!sfxEnabled || !ctx || !throttle('clang', 60)) return;
      const t = ctx.currentTime;
      // Heavy bass impact
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(115, t);
      sub.frequency.exponentialRampToValueAtTime(28, t + 0.24);
      sg.gain.setValueAtTime(0.55, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      sub.connect(sg);
      sg.connect(sfxGain);
      sub.start(t);
      sub.stop(t + 0.28);

      const partials = isGlass ? [1820, 2640, 3890, 5120] : [380, 615, 920, 1480];
      partials.forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = isGlass ? 'sine' : 'square';
        o.frequency.setValueAtTime(freq, t + i * 0.006);
        g.gain.setValueAtTime((isGlass ? 0.16 : 0.11) / (1 + i * 0.3), t + i * 0.006);
        g.gain.exponentialRampToValueAtTime(0.0008, t + (isGlass ? 0.28 : 0.42));
        o.connect(g);
        g.connect(sfxGain);
        o.start(t + i * 0.006);
        o.stop(t + 0.46);
      });
      if (isGlass) {
        playNoiseBurst({ filterType: 'highpass', freq: 3200, vol: 0.35, dur: 0.22 });
      }
    },

    // Present bomb countdown tick
    presentTick(urgent) {
      if (!sfxEnabled || !ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(urgent ? 1560 : 1040, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.075);
    },

    // Big festive Present Bomb explosion!
    explosion() {
      if (!sfxEnabled || !ctx || !throttle('boom', 80)) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(24, t + 0.42);
      g.gain.setValueAtTime(0.62, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.48);

      playNoiseBurst({ filterType: 'lowpass', freq: 1400, freqEnd: 160, vol: 0.56, dur: 0.48, attack: 0.005 });
      playNoiseBurst({ delay: 0.03, filterType: 'bandpass', freq: 3200, vol: 0.22, dur: 0.22 });
    },

    // Candy-cane spikes spring deploy/retract
    spikeDeploy(open) {
      if (!sfxEnabled || !ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(open ? 240 : 620, t);
      osc.frequency.exponentialRampToValueAtTime(open ? 780 : 190, t + 0.14);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.18);
    },

    // Impale skewer sound
    impale() {
      if (!sfxEnabled || !ctx || !throttle('impale', 60)) return;
      playNoiseBurst({ filterType: 'bandpass', freq: 1850, freqEnd: 460, q: 2.5, vol: 0.36, dur: 0.11 });
      this.boneCrunch();
    },

    // Innocent workshop shopkeeper sleigh-bell door jingle
    doorJingle() {
      if (!sfxEnabled || !ctx || !throttle('door', 180)) return;
      const t = ctx.currentTime;
      [1318, 1568, 2093].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + i * 0.045);
        g.gain.setValueAtTime(0.11, t + i * 0.045);
        g.gain.exponentialRampToValueAtTime(0.0008, t + i * 0.045 + 0.22);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t + i * 0.045);
        osc.stop(t + i * 0.045 + 0.24);
      });
    },

    // Rising-pitch dopamine combo glockenspiel chime!
    comboChime(combo) {
      if (!sfxEnabled || !ctx || !throttle('combo', 55)) return;
      const t = ctx.currentTime;
      // Major pentatonic climb across 2.5 octaves!
      const scale = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103];
      const idx = Math.min(scale.length - 1, Math.max(0, (combo || 1) - 1));
      const freq = midiToFreq(scale[idx]);

      const osc = ctx.createOscillator();
      const bell = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      bell.type = 'triangle';
      bell.frequency.setValueAtTime(freq * 2, t);

      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.36);

      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.09, t);
      bg.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);

      osc.connect(g);
      bell.connect(bg);
      g.connect(sfxGain);
      bg.connect(sfxGain);

      osc.start(t);
      bell.start(t);
      osc.stop(t + 0.38);
      bell.stop(t + 0.18);
    },

    // Festive triumphant rank-up / unlock fanfare!
    fanfare(isUnlock) {
      if (!sfxEnabled || !ctx) return;
      const t = ctx.currentTime;
      const notes = isUnlock ? [72, 76, 79, 84] : [67, 72, 76, 79, 84];
      notes.forEach((m, i) => {
        const st = t + i * 0.065;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(midiToFreq(m), st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(0.24, st + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.45);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(st);
        osc.stop(st + 0.48);
      });
    },

    // Squeaky-clean cartoon squeegee wipe + sparkle chime for Tidy Up!
    tidySqueegee() {
      if (!sfxEnabled || !ctx) return;
      const t = ctx.currentTime;
      // Squeegee rubber squeak
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, t);
      osc.frequency.exponentialRampToValueAtTime(1420, t + 0.22);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.36);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.4);

      // Sparkle harp glissando
      [84, 88, 91, 96].forEach((m, i) => {
        const st = t + 0.22 + i * 0.055;
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(midiToFreq(m), st);
        og.gain.setValueAtTime(0.14, st);
        og.gain.exponentialRampToValueAtTime(0.001, st + 0.35);
        o.connect(og);
        og.connect(sfxGain);
        o.start(st);
        o.stop(st + 0.37);
      });
    },

    // Overtime brass bell clanger!
    overtimeBell() {
      if (!sfxEnabled || !ctx) return;
      const t = ctx.currentTime;
      for (let k = 0; k < 4; k++) {
        const st = t + k * 0.095;
        [980, 1520, 2340].forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'triangle';
          o.frequency.setValueAtTime(f, st);
          g.gain.setValueAtTime(0.15 / (i + 1), st);
          g.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
          o.connect(g);
          g.connect(sfxGain);
          o.start(st);
          o.stop(st + 0.24);
        });
      }
    }
  };

  CR.Audio = Audio;
})();
