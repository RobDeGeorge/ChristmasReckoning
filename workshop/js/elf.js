// Upgraded 120 Hz Verlet Ragdoll Elf:
// Combines Experiment 2's crisp 120 Hz Verlet ragdoll, analytical 2-bone IK locomotion,
// smooth stand-up recovery, parent->child dismemberment & strain tearing
// with Experiment 1's storybook cartoon art, expressions, quotes, comic popups,
// fire burning, sawblade shredding, candy-cane impalement, and rich gore.

import {
  SUB,
  GRAVITY,
  MAX_STEP_VEL,
  clamp,
  solveIK,
  setPointVelPx,
} from './physics.js';

const INK = '#2a1710';
const BLOOD_DARK = '#8c0a12';

const ELF_PALETTES = [
  { name: 'Holly', tunic: '#3c9a4c', trim: '#e03c31', pants: '#ffffff', stripe: '#d9382e', hat: '#3c9a4c', shoe: '#8b4513' },
  { name: 'Berry', tunic: '#d9382e', trim: '#f4c542', pants: '#fff5e1', stripe: '#3c9a4c', hat: '#d9382e', shoe: '#2c5f34' },
  { name: 'Frost', tunic: '#3b8ec4', trim: '#fff5e1', pants: '#ffffff', stripe: '#3b8ec4', hat: '#3b8ec4', shoe: '#7c3f1d' },
  { name: 'Plum', tunic: '#94489e', trim: '#f4c542', pants: '#fff5e1', stripe: '#d9382e', hat: '#94489e', shoe: '#4e2a1e' },
  { name: 'Ginger', tunic: '#d9822b', trim: '#3c9a4c', pants: '#fff5e1', stripe: '#c94c24', hat: '#3c9a4c', shoe: '#5e2c14' },
];

const SKIN_TONES = ['#ffd6b5', '#f5be95', '#e4a374', '#ffe1c6'];
const HAIR_COLORS = ['#6b3e26', '#d48c3b', '#3b2416', '#b84624', '#e8c05a'];

const CHEERFUL_LINES = ['♪', '♫', 'Ho ho!', 'Almost done!', 'Paint!', 'Toy time!'];
const GRAB_LINES = ['EEK!', 'HEY!!', 'PUT ME DOWN!', 'SANTA?!', 'NOOO!', 'MY HAT!'];
const PANIC_LINES = ['AAAH!!', 'HR!!', 'NOT AGAIN!', 'RUN!!', 'SANTA HELP!', 'OH NO!!'];
const FIRE_LINES = ['HOT!!', 'FIRE!!', 'TOASTY!', 'AAAHH!!'];
const SPLAT_WORDS = ['SPLAT!', 'CRUNCH!', 'BONK!', 'WHAM!', 'OUCH!', 'THWACK!'];

// Points: 0 head, 1 neck, 2 hip, 3/4 left elbow+hand, 5/6 right elbow+hand, 7/8 left knee+foot, 9/10 right knee+foot.
// Bones run strictly parent -> child so cutting any bone frees everything downstream!
const BONES = [
  [1, 0, 0.20, 'neck'],     // 0: neck -> head
  [2, 1, 0.26, 'waist'],    // 1: hip -> neck (torso)
  [1, 3, 0.14, 'lArm'],     // 2: neck -> lElbow
  [3, 4, 0.13, 'lForearm'], // 3: lElbow -> lHand
  [1, 5, 0.14, 'rArm'],     // 4: neck -> rElbow
  [5, 6, 0.13, 'rForearm'], // 5: rElbow -> rHand
  [2, 7, 0.16, 'lLeg'],     // 6: hip -> lKnee
  [7, 8, 0.16, 'lShin'],    // 7: lKnee -> lFoot
  [2, 9, 0.16, 'rLeg'],     // 8: hip -> rKnee
  [9, 10, 0.16, 'rShin'],   // 9: rKnee -> rFoot
];

const RADII = [0.155, 0.075, 0.095, 0.045, 0.05, 0.045, 0.05, 0.05, 0.06, 0.05, 0.06];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

let nextElfId = 1;

export class Elf {
  constructor(x, floorY, opts = {}) {
    this.id = nextElfId++;
    this.palette = pick(ELF_PALETTES);
    this.skin = pick(SKIN_TONES);
    this.hair = pick(HAIR_COLORS);
    this.scale = rand(0.92, 1.08);
    this.L = 100 * this.scale;
    this.x = x;
    this.dir = opts.dir ?? (Math.random() < 0.5 ? 1 : -1);
    this.z = rand(-5, 9); // subtle depth lane on floor
    this.phase = rand(0, Math.PI * 2);
    this.speed = rand(48, 72);

    // State machine: 'walk' | 'work' | 'panic' | 'rag' | 'up'
    this.state = opts.spawnDrop ? 'rag' : 'walk';
    this.stateTimer = rand(1.6, 4.4);
    this.pause = 0;
    this.moving = true;
    this.fear = 0;
    this.settle = 0;
    this.upT = 0;
    this.from = null;
    this.speechCooldown = rand(1.4, 4.8);
    this.prop = Math.random() < 0.42 ? (Math.random() < 0.55 ? 'hammer' : 'gift') : null;
    this.giftColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#94489e']);

    // Health, gore, fire, impalement & lifecycle
    this.hp = 100;
    this.alive = true;
    this.dead = false;
    this.countedDead = false;
    this.deadT = 0;
    this.poolT = 0;
    this.alpha = 1;
    this.held = 0;
    this.bleed = 0;
    this.bloodiness = 0;
    this.hurtFlash = 0;
    this.dizzyTimer = 0;
    this.onFire = false;
    this.burnAmount = 0;
    this.hasImpaledPoint = false;
    this.lastSeverTime = 0;
    this.lastImpactPopupTime = 0;
    this.lastSawPopupTime = 0;

    // Floppy hat spring (visual only, reacts to head velocity without snagging on walls)
    this.hatSway = -this.dir * 0.45;
    this.hatSwayVel = 0;

    // Ragdoll points, bones, target pose, stumps & local blood splatters
    this.p = [];
    this.tp = [];
    this.s = [];
    this.stumps = [];
    this.gore = [];

    for (let i = 0; i < 11; i++) {
      this.p.push({
        x: 0,
        y: 0,
        px: 0,
        py: 0,
        r: RADII[i] * this.L,
        hit: 0,
        pin: false,
        impaledOn: null,
        bleedTimer: 0,
      });
      this.tp.push([0, 0]);
    }

    for (const [a, b, len, kind] of BONES) {
      this.s.push({
        a,
        b,
        len: len * this.L,
        stiff: 1.0,
        kind,
        cut: false,
        soft: false,
        strain: 0,
        spurt: 0,
      });
    }
    // Loose head-to-hip posture spring (from Exp 2: keeps head from collapsing through torso)
    this.soft = {
      a: 0,
      b: 2,
      len: 0.46 * this.L,
      stiff: 0.12,
      kind: null,
      cut: false,
      soft: true,
      strain: 0,
      spurt: 0,
    };
    this.s.push(this.soft);

    this.pose(floorY, 0);
    for (let i = 0; i < 11; i++) {
      const pt = this.p[i];
      pt.x = pt.px = this.tp[i][0];
      pt.y = pt.py = this.tp[i][1];
    }

    if (opts.spawnDrop) {
      this.toRag(opts.vx ?? 0, opts.vy ?? 0);
    }
  }

  get head() { return this.p[0]; }
  get neck() { return this.p[1]; }
  get hip() { return this.p[2]; }
  get centerX() { return (this.p[1].x + this.p[2].x) * 0.5; }
  get centerY() { return (this.p[1].y + this.p[2].y) * 0.5; }

  // Analytical 2-bone IK pose for standing / walking / working / panicking
  pose(floorY, t) {
    const L = this.L;
    const d = this.dir;
    const ph = this.phase;
    const T = this.tp;
    const fy = floorY + this.z;
    const fr = 0.06 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const working = this.state === 'work' && !scared;
    const moving = this.moving && !working;

    const stride = moving ? (scared ? 0.16 : 0.115) * L : 0.04 * L;
    const lift = moving ? (scared ? 0.095 : 0.065) * L : 0;
    const sn = moving ? Math.sin(ph) : 1;
    const cs = moving ? Math.cos(ph) : 0;
    const bob = moving
      ? Math.abs(sn) * (scared ? 0.032 : 0.018) * L
      : Math.sin(t * 4.2 + this.id) * 0.008 * L;
    const shiver = scared && !moving ? Math.sin(t * 55 + this.id) * 0.008 * L : 0;

    const hx = this.x + shiver;
    const hy = fy - fr - 0.31 * L - bob;
    T[2][0] = hx;
    T[2][1] = hy;
    T[1][0] = hx + d * (scared && moving ? 0.06 : 0.015) * L;
    T[1][1] = hy - 0.26 * L;
    T[0][0] = T[1][0] + d * 0.015 * L;
    T[0][1] = T[1][1] - 0.20 * L;

    // Feet + analytical knee IK
    T[8][0] = this.x + sn * stride * d;
    T[8][1] = fy - fr - Math.max(0, cs) * lift;
    T[10][0] = this.x - sn * stride * d;
    T[10][1] = fy - fr - Math.max(0, -cs) * lift;

    let k = solveIK(hx, hy, T[8][0], T[8][1], 0.16 * L, 0.16 * L, -d);
    T[7][0] = k[0]; T[7][1] = k[1];
    k = solveIK(hx, hy, T[10][0], T[10][1], 0.16 * L, 0.16 * L, -d);
    T[9][0] = k[0]; T[9][1] = k[1];

    // Hands + analytical elbow IK
    const nx = T[1][0];
    const ny = T[1][1];
    if (scared) {
      T[4][0] = nx - 0.15 * L + Math.sin(t * 19 + this.id) * 0.04 * L;
      T[4][1] = ny - 0.20 * L + Math.cos(t * 23 + this.id) * 0.025 * L;
      T[6][0] = nx + 0.15 * L + Math.sin(t * 21 + this.id) * 0.04 * L;
      T[6][1] = ny - 0.20 * L + Math.cos(t * 17 + this.id) * 0.025 * L;
      k = solveIK(nx, ny, T[4][0], T[4][1], 0.14 * L, 0.13 * L, -1);
      T[3][0] = k[0]; T[3][1] = k[1];
      k = solveIK(nx, ny, T[6][0], T[6][1], 0.14 * L, 0.13 * L, 1);
      T[5][0] = k[0]; T[5][1] = k[1];
    } else if (working) {
      const hammerSwing = Math.sin(t * 9.5 + this.id);
      T[4][0] = nx - 0.11 * L * d;
      T[4][1] = ny + 0.16 * L;
      T[6][0] = nx + (0.18 + hammerSwing * 0.05) * L * d;
      T[6][1] = ny + (0.04 - hammerSwing * 0.15) * L;
      k = solveIK(nx, ny, T[4][0], T[4][1], 0.14 * L, 0.13 * L, d);
      T[3][0] = k[0]; T[3][1] = k[1];
      k = solveIK(nx, ny, T[6][0], T[6][1], 0.14 * L, 0.13 * L, d);
      T[5][0] = k[0]; T[5][1] = k[1];
    } else if (this.prop === 'gift') {
      T[4][0] = nx + 0.12 * L * d;
      T[4][1] = ny + 0.14 * L;
      T[6][0] = nx + 0.19 * L * d;
      T[6][1] = ny + 0.12 * L;
      k = solveIK(nx, ny, T[4][0], T[4][1], 0.14 * L, 0.13 * L, d);
      T[3][0] = k[0]; T[3][1] = k[1];
      k = solveIK(nx, ny, T[6][0], T[6][1], 0.14 * L, 0.13 * L, d);
      T[5][0] = k[0]; T[5][1] = k[1];
    } else {
      const sw = moving ? sn * 0.11 * L : 0;
      T[4][0] = nx - sw * d - d * 0.015 * L;
      T[4][1] = ny + 0.23 * L;
      T[6][0] = nx + sw * d + d * 0.015 * L;
      T[6][1] = ny + 0.23 * L;
      k = solveIK(nx, ny, T[4][0], T[4][1], 0.14 * L, 0.13 * L, d);
      T[3][0] = k[0]; T[3][1] = k[1];
      k = solveIK(nx, ny, T[6][0], T[6][1], 0.14 * L, 0.13 * L, d);
      T[5][0] = k[0]; T[5][1] = k[1];
    }
  }

  toRag(vx = 0, vy = 0) {
    this.state = 'rag';
    this.settle = 0;
    this.prop = null;
    for (const pt of this.p) {
      if (pt.pin) continue;
      setPointVelPx(pt, vx + rand(-45, 45), vy + rand(-45, 45));
    }
  }

  onGrab(pointIndex, fx, audio) {
    if (this.state !== 'rag') {
      this.toRag(0, 0);
    }
    this.settle = 0;
    this.prop = null;
    this.held++;
    this.p[pointIndex].pin = true;

    if (this.alive) {
      this.fear = Math.max(this.fear, 3.8);
      audio.playGrab();
      if (Math.random() < 0.78) {
        fx.addSpeechPopup(this.p[0].x, this.p[0].y - 42, pick(GRAB_LINES), true, this.p[0]);
      }
      if (Math.random() < 0.52) {
        audio.playScream(1.0);
      }
    }
  }

  scare(sourceX, fx, audio) {
    if (!this.alive) return;
    this.fear = Math.max(this.fear, rand(2.5, 4.8));
    this.dir = this.centerX >= sourceX ? 1 : -1;
    this.pause = 0;
    this.prop = null;
    if (this.state === 'walk' || this.state === 'work') {
      this.state = 'panic';
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.0, 4.2);
        fx.addSpeechPopup(this.p[0].x, this.p[0].y - 42, pick(PANIC_LINES), true, this.p[0]);
        if (Math.random() < 0.35) audio.playScream(0.92);
      }
    }
  }

  ignite(fx, audio) {
    if (this.onFire) return;
    this.onFire = true;
    this.prop = null;
    audio.playFireWhoosh();
    if (this.alive) {
      this.fear = Math.max(this.fear, 5.5);
      if (this.state === 'walk' || this.state === 'work') {
        this.state = 'panic';
      }
      fx.addSpeechPopup(this.p[0].x, this.p[0].y - 42, pick(FIRE_LINES), true, this.p[0]);
      audio.playScream(1.25);
    }
  }

  hurt(dmg, part, hitPoint, nx, ny, fx, audio, onDeath, opts = {}) {
    if (dmg <= 0) return;

    this.hurtFlash = 0.22;
    this.bloodiness = Math.min(1, this.bloodiness + dmg * 0.012);
    if (dmg > 4 && this.gore.length < 14) {
      this.gore.push({
        part: part === 'head' ? 'head' : 'torso',
        u: rand(-1, 1),
        v: rand(-1, 1),
        r: rand(0.42, 1.0) * Math.min(1, 0.4 + dmg / 40),
      });
    }

    const wasAlive = this.alive;
    if (this.alive) {
      this.hp -= dmg;
      this.dizzyTimer = Math.max(this.dizzyTimer, dmg > 22 ? 1.5 : 0.55);
      this.fear = Math.max(this.fear, 3.6);
    }

    const intensity = Math.min(1.5, dmg / 36);
    const pt = hitPoint || this.p[2];
    const count = Math.round(4 + intensity * 12);
    fx.burstBlood(
      pt.x,
      pt.y,
      count,
      nx * (110 + intensity * 145),
      ny * (110 + intensity * 145) - 55,
      210 + intensity * 135,
      0.75 + intensity * 0.28
    );

    if (!opts.silentSplat) {
      audio.playSplat(intensity);
    }
    if (dmg > 26) {
      audio.playCrunch();
      fx.addShake(Math.min(12, dmg * 0.16));
      const nowSec = performance.now() * 0.001;
      if (!opts.noPopup && nowSec - this.lastImpactPopupTime > 0.18) {
        this.lastImpactPopupTime = nowSec;
        fx.addImpactPopup(pt.x + rand(-18, 18), pt.y - 22 + rand(-10, 6), opts.popupText || pick(SPLAT_WORDS));
      }
    }

    if (wasAlive && this.hp <= 0) {
      this.die(fx, audio, onDeath);
    } else if (wasAlive && dmg > 18 && Math.random() < 0.48) {
      audio.playScream(1.1);
    }
  }

  die(fx, audio, onDeath) {
    if (this.dead) return;
    this.dead = true;
    this.alive = false;
    this.deadT = 0;
    this.hp = 0;
    this.prop = null;
    if (this.state !== 'rag') {
      this.toRag(0, 0);
    }
    if (!this.countedDead) {
      this.countedDead = true;
      if (onDeath) onDeath(this);
    }
  }

  // Parent -> child bone severing (from Exp 2) with Exp 1 gore, audio, and comic popups!
  sever(bone, fx, audio, onDeath) {
    if (!bone || bone.cut || bone.soft) return false;
    const nowSec = performance.now() * 0.001;
    if (nowSec - this.lastSeverTime < 0.14) return false;
    this.lastSeverTime = nowSec;

    const a = this.p[bone.a];
    const b = this.p[bone.b];

    // Spawn a detached stump point at the cut end of the child bone
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const popX = (dx / len) * 260 + rand(-140, 140);
    const popY = (dy / len) * 260 - rand(140, 320);

    const stumpPt = {
      x: a.x,
      y: a.y,
      px: a.px,
      py: a.py,
      r: Math.max(4, a.r * 0.65),
      hit: 0,
      pin: false,
      impaledOn: null,
      bleedTimer: 3.5,
    };
    setPointVelPx(stumpPt, (a.x - a.px) / SUB + popX, (a.y - a.py) / SUB + popY);
    this.p.push(stumpPt);

    // Record bleeding stump on parent point
    this.stumps.push({ pi: bone.a, t: 3.5 });
    a.bleedTimer = 3.5;

    bone.a = this.p.length - 1;
    bone.cut = true;
    bone.spurt = 3.5;
    bone.strain = 0;
    this.bleed++;
    this.bloodiness = 1;

    // Fatal vitals disable the soft posture brace & kill immediately
    const isVital = bone.kind === 'neck' || bone.kind === 'waist';
    if (isVital) {
      this.soft.cut = true;
    }

    if (this.gore.length < 14) {
      this.gore.push({ part: 'torso', u: rand(-1, 1), v: rand(-1, 1), r: 1.0 });
    }

    fx.sprayBlood(a.x, a.y, a.x - b.x, a.y - b.y - 40, 22, 460, 1.4);
    fx.splatRoom(a.x, a.y, rand(10, 16), popX * 0.6, popY * 0.6, true);
    fx.addShake(6);
    fx.addImpactPopup(a.x + rand(-20, 20), a.y - 26 + rand(-12, 6), bone.kind === 'neck' ? 'POP!' : 'RIP!', '#ff2424');
    audio.playTear();

    if (isVital) {
      this.die(fx, audio, onDeath);
    } else if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      audio.playScream(1.3);
      if (this.state !== 'rag') this.toRag(0, 0);
    }
    return true;
  }

  // Find the most relevant intact bone attached to point index `pi`
  findBoneForPoint(pi) {
    // Prefer bone where `b === pi` (the joint directly holding that part)
    let bone = this.s.find((q) => !q.cut && !q.soft && q.b === pi);
    if (bone) return bone;
    // Otherwise check parent bone where `a === pi`
    bone = this.s.find((q) => !q.cut && !q.soft && q.a === pi);
    if (bone) return bone;
    // Fallback to any intact non-soft bone
    return this.s.find((q) => !q.cut && !q.soft) || null;
  }

  impaleOn(ptIndex, spike, fx, audio, onDeath) {
    const pt = this.p[ptIndex];
    if (pt.impaledOn) return;
    pt.impaledOn = spike;
    pt.pin = true;
    pt.x = spike.tipX;
    pt.y = spike.tipY + 6;
    pt.px = pt.x;
    pt.py = pt.y;
    pt.bleedTimer = 4.0;
    this.hasImpaledPoint = true;
    this.prop = null;

    audio.playImpale();
    fx.burstBlood(spike.tipX, spike.tipY, 24, 0, -140, 320, 1.1);
    fx.splatRoom(spike.tipX, spike.tipY + 4, 15, 0, 120, true);
    fx.addImpactPopup(spike.tipX, spike.tipY - 26, 'SKEWERED!', '#ff2e2e');
    fx.addShake(7);

    if (ptIndex === 0 || ptIndex === 1 || ptIndex === 2) {
      this.die(fx, audio, onDeath);
    } else {
      this.hurt(45, 'torso', pt, 0, -1, fx, audio, onDeath, { silentSplat: true, noPopup: true });
    }
  }

  unimpalePoint(ptIndex, fx, audio) {
    const pt = this.p[ptIndex];
    if (!pt || !pt.impaledOn) return;
    pt.impaledOn = null;
    pt.pin = false;
    pt.bleedTimer = 2.5;
    this.hasImpaledPoint = this.p.some((p) => p.impaledOn !== null);
    audio.playSplat(0.9);
    fx.burstBlood(pt.x, pt.y, 14, 0, -90, 220, 0.9);
  }

  // Handle a surface impact (walls, floor, ceiling, workbench, swinging sign)
  _impact(ptIndex, speedPx, x, y, nx, ny, fx, audio, onDeath, hitSign = null) {
    const pt = this.p[ptIndex];
    const minSpeed = hitSign ? 420 : 520;
    if (speedPx < minSpeed || pt.hit > 0) return;
    pt.hit = 0.14;

    const isHead = ptIndex === 0;
    const isLimb = ptIndex >= 3;
    const dmg = (speedPx - (minSpeed - 60)) * 0.032 * (isHead ? 1.55 : isLimb ? 0.6 : 1.0);

    this.hurt(dmg, isHead ? 'head' : 'torso', pt, nx, ny, fx, audio, onDeath, {
      popupText: hitSign ? 'BONK!' : undefined,
    });

    const sr = Math.min(26, 5 + dmg * 0.32);
    if (hitSign) {
      audio.playSignBonk();
      if (dmg > 6) {
        fx.splatSign(hitSign.localX, hitSign.localY, sr, (pt.x - pt.px) * 18, (pt.y - pt.py) * 18);
      }
    } else if (dmg > 6) {
      fx.splatRoom(x, y, sr, (pt.x - pt.px) * 18, (pt.y - pt.py) * 18, ny === 0);
    }

    // Extreme-speed slams can pop a limb or head right off!
    if (ptIndex < 11 && speedPx > (ptIndex === 1 ? 2550 : 1850) && Math.random() < 0.42) {
      const bone = this.s.find((q) => !q.cut && !q.soft && q.b === ptIndex);
      if (bone) this.sever(bone, fx, audio, onDeath);
    }
  }

  // ---- 120 Hz Ragdoll Physics Substep (from Exp 2 + Exp 1 hazards & swinging sign!) ----
  stepRag(dt, env, fx, audio, onDeath) {
    const { worldW, floorY, ceilingY, sign, workbench, fireplace, sawblade, spikes } = env;
    const g = GRAVITY * dt * dt;
    const fy = floorY + this.z;
    const P = this.p;

    // 1. Verlet integration (air damping 0.9985, speed clamped)
    for (const pt of P) {
      if (pt.pin) continue;
      let vx = (pt.x - pt.px) * 0.9985;
      let vy = (pt.y - pt.py) * 0.9985;
      const spd = Math.hypot(vx, vy);
      if (spd > MAX_STEP_VEL) {
        const s = MAX_STEP_VEL / spd;
        vx *= s;
        vy *= s;
      }
      pt.px = pt.x;
      pt.py = pt.y;
      pt.x += vx;
      pt.y += vy + g;
    }

    // 2. Constraint relaxation (8 iterations for crisp, solid ragdoll bones!)
    for (let it = 0; it < 8; it++) {
      for (const bone of this.s) {
        if (bone.soft && bone.cut) continue;
        const a = P[bone.a];
        const b = P[bone.b];
        const wa = a.pin ? 0 : 1;
        const wb = b.pin ? 0 : 1;
        if (wa + wb === 0) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const k = ((d - bone.len) / d) * bone.stiff / (wa + wb);
        a.x += dx * k * wa;
        a.y += dy * k * wa;
        b.x -= dx * k * wb;
        b.y -= dy * k * wb;
      }

      // Keep impaled points locked to spike tips
      if (this.hasImpaledPoint) {
        for (const pt of P) {
          if (pt.impaledOn) {
            pt.x = pt.impaledOn.tipX;
            pt.y = pt.impaledOn.tipY + 6;
            pt.px = pt.x;
            pt.py = pt.y;
          }
        }
      }
    }

    // 3. Strain-based limb tearing when pulled hard (2 fingers, impaled yank, or violent whip!)
    if (this.held > 0) {
      for (const bone of this.s) {
        if (bone.soft || bone.cut) continue;
        const a = P[bone.a];
        const b = P[bone.b];
        if (Math.hypot(b.x - a.x, b.y - a.y) > bone.len * 1.62) {
          if (++bone.strain >= 4) {
            this.sever(bone, fx, audio, onDeath);
          }
        } else {
          bone.strain = 0;
        }
      }
    }

    // 4. Collisions with room bounds, workbench, swinging sign & workshop hazards!
    for (let i = 0; i < P.length; i++) {
      const pt = P[i];

      // HAZARD 1: Fireplace (even held elves catch fire if dipped into the flames!)
      if (fireplace) {
        if (
          pt.x > fireplace.fireX &&
          pt.x < fireplace.fireX + fireplace.fireW &&
          pt.y > fireplace.fireY &&
          pt.y < fireplace.fireY + fireplace.fireH
        ) {
          this.ignite(fx, audio);
        }
      }

      // HAZARD 2: Spinning Circular Toy Saw (shreds held OR flying elves!)
      if (sawblade) {
        const dx = pt.x - sawblade.cx;
        const dy = pt.y - sawblade.cy;
        const dist = Math.hypot(dx, dy);
        if (dist < sawblade.r + pt.r + 2) {
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          if (!pt.pin) {
            pt.x = sawblade.cx + nx * (sawblade.r + pt.r + 4);
            pt.y = sawblade.cy + ny * (sawblade.r + pt.r + 4);
            setPointVelPx(pt, nx * 640 - ny * 920, ny * 640 + nx * 920 - 520);
          }

          if (pt.hit <= 0) {
            pt.hit = 0.24;
            audio.playSawHit();
            fx.burstSparks(sawblade.cx + nx * sawblade.r, sawblade.cy + ny * sawblade.r, 12);
            fx.sprayBlood(pt.x, pt.y, nx - ny * 0.5, ny + nx * 0.5 - 0.5, 14, 460, 0.8);
            fx.splatRoom(pt.x + rand(-22, 22), pt.y - rand(10, 42), rand(8, 14), nx * 180, -160, true);
            fx.addShake(7);
            const nowSec = performance.now() * 0.001;
            if (nowSec - this.lastSawPopupTime > 0.28) {
              this.lastSawPopupTime = nowSec;
              fx.addImpactPopup(sawblade.cx + rand(-16, 16), sawblade.cy - 48 + rand(-8, 6), 'BZZZT!', '#ffea00');
            }

            const bone = this.findBoneForPoint(i);
            if (bone) {
              this.sever(bone, fx, audio, onDeath);
            } else {
              this.hurt(55, i === 0 ? 'head' : 'torso', pt, nx, ny, fx, audio, onDeath, {
                silentSplat: true,
                noPopup: true,
              });
            }
          }
        }
      }

      if (pt.pin) {
        // Still allow swinging sign kick/splat when bashing a held elf directly into the sign!
        if (sign && !pt.impaledOn) {
          const hit = sign.collidePoint(pt, dt, 0.4);
          if (hit && hit.impactSpeed > 560 && pt.hit <= 0) {
            this._impact(i, hit.impactSpeed, pt.x, pt.y, hit.nx, hit.ny, fx, audio, onDeath, hit);
            pt.hit = 0.22;
          }
        }
        continue;
      }

      // Floor collision + bloody drag smear
      if (pt.y > fy - pt.r) {
        const vn = pt.y - pt.py;
        pt.y = fy - pt.r;
        if (vn > 0) {
          pt.py = pt.y + vn * 0.30;
          this._impact(i, vn / dt, pt.x, fy, 0, -1, fx, audio, onDeath);
        }
        const slideVx = pt.x - pt.px;
        pt.px = pt.x - slideVx * 0.86;
        if ((this.bloodiness > 0.35 || pt.bleedTimer > 0) && Math.abs(slideVx) > 1.4 && Math.random() < 0.45) {
          fx.smearRoom(pt.x - slideVx * 1.5, fy + 1, pt.x, fy + 1, pt.r * 0.85, 0.35);
        }
      } else if (pt.y < ceilingY + pt.r) {
        // Ceiling beam collision
        const vn = pt.py - pt.y;
        pt.y = ceilingY + pt.r;
        if (vn > 0) {
          pt.py = pt.y - vn * 0.32;
          this._impact(i, vn / dt, pt.x, ceilingY + 2, 0, 1, fx, audio, onDeath);
        }
      }

      // Left / Right walls
      const leftWall = 14;
      const rightWall = worldW - 14;
      if (pt.x < leftWall + pt.r) {
        const vn = pt.px - pt.x;
        pt.x = leftWall + pt.r;
        if (vn > 0) {
          pt.px = pt.x - vn * 0.35;
          this._impact(i, vn / dt, leftWall, pt.y, 1, 0, fx, audio, onDeath);
        }
        const slideVy = pt.y - pt.py;
        pt.py = pt.y - slideVy * 0.9;
        if ((this.bloodiness > 0.35 || pt.bleedTimer > 0) && Math.abs(slideVy) > 1.4 && Math.random() < 0.4) {
          fx.smearRoom(leftWall - 2, pt.y - slideVy * 1.5, leftWall - 2, pt.y, pt.r * 0.85, 0.35);
        }
      } else if (pt.x > rightWall - pt.r) {
        const vn = pt.x - pt.px;
        pt.x = rightWall - pt.r;
        if (vn > 0) {
          pt.px = pt.x + vn * 0.35;
          this._impact(i, vn / dt, rightWall, pt.y, -1, 0, fx, audio, onDeath);
        }
        const slideVy = pt.y - pt.py;
        pt.py = pt.y - slideVy * 0.9;
        if ((this.bloodiness > 0.35 || pt.bleedTimer > 0) && Math.abs(slideVy) > 1.4 && Math.random() < 0.4) {
          fx.smearRoom(rightWall + 2, pt.y - slideVy * 1.5, rightWall + 2, pt.y, pt.r * 0.85, 0.35);
        }
      }

      // Workbench top platform (one-way from above)
      if (workbench) {
        if (pt.x > workbench.x - pt.r && pt.x < workbench.x + workbench.w + pt.r) {
          const vy = pt.y - pt.py;
          if (pt.py + pt.r <= workbench.topY + 14 && pt.y + pt.r >= workbench.topY && vy >= 0) {
            pt.y = workbench.topY - pt.r;
            pt.py = pt.y + vy * 0.30;
            pt.px = pt.x - (pt.x - pt.px) * 0.84;
            this._impact(i, vy / dt, pt.x, workbench.topY, 0, -1, fx, audio, onDeath);
          }
        }
      }

      // Swinging Countdown Sign collision!
      if (sign) {
        const hit = sign.collidePoint(pt, dt, 0.40);
        if (hit && hit.impactSpeed > 420) {
          this._impact(i, hit.impactSpeed, pt.x, pt.y, hit.nx, hit.ny, fx, audio, onDeath, hit);
        }
      }

      // HAZARD 3: Festive Candy-Cane Spikes!
      if (spikes && !pt.impaledOn && (i === 0 || i === 1 || i === 2 || i === 7 || i === 9)) {
        const speedPx = Math.hypot(pt.x - pt.px, pt.y - pt.py) / dt;
        if (speedPx > 210) {
          for (const sp of spikes) {
            if (Math.hypot(pt.x - sp.tipX, pt.y - sp.tipY) < 17) {
              this.impaleOn(i, sp, fx, audio, onDeath);
              break;
            }
          }
        }
      }
    }
  }

  // ---- Frame-Rate AI, Fire, Bleed-Out, Stand-Up & Animation Update ----
  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { floorY, walkMinX, walkMaxX } = env;

    for (const pt of this.p) {
      if (pt.hit > 0) pt.hit -= dt;
      if (pt.bleedTimer > 0) {
        pt.bleedTimer -= dt;
        if (Math.random() < dt * 14) {
          fx.sprayBlood(pt.x, pt.y, rand(-0.6, 0.6), rand(-1.0, -0.15), 1, rand(110, 240), 0.7);
        }
      }
    }

    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.dizzyTimer > 0) this.dizzyTimer = Math.max(0, this.dizzyTimer - dt);
    if (this.speechCooldown > 0) this.speechCooldown -= dt;

    // Fire burning logic
    if (this.onFire) {
      this.burnAmount = Math.min(1, this.burnAmount + dt * 0.28);
      if (Math.random() < dt * 36) {
        const pt = pick([this.p[0], this.p[1], this.p[2]]);
        fx.emitFlame(pt.x, pt.y, 1);
      }
      if (Math.random() < dt * 18) {
        fx.emitSmoke(this.p[0].x, this.p[0].y - 10, 1);
      }
      if (Math.random() < dt * 5 && Math.abs(this.p[2].y - (floorY + this.z)) < 46) {
        fx.scorchRoom(this.p[2].x, floorY + this.z + 2, rand(10, 20));
      }
      if (this.alive) {
        this.hp -= dt * 34;
        if (this.speechCooldown <= 0 && Math.random() < dt * 1.4) {
          this.speechCooldown = rand(1.4, 2.6);
          fx.addSpeechPopup(this.p[0].x, this.p[0].y - 42, pick(FIRE_LINES), true, this.p[0]);
        }
        if (this.hp <= 0) {
          this.die(fx, audio, onDeath);
          fx.addImpactPopup(this.p[0].x, this.p[0].y - 28, 'CRISPY!', '#ff9e00');
        }
      } else if (this.burnAmount >= 1 && Math.random() < dt * 0.9) {
        this.onFire = false;
      }
    }

    // State-specific update
    if (this.state === 'walk' || this.state === 'work' || this.state === 'panic') {
      this._updateWalkAI(dt, t, floorY, walkMinX, walkMaxX, scares, grabs, fx, audio);
    } else if (this.state === 'up') {
      // Smooth Hermite stand-up transition from ragdoll lying pose -> standing IK pose!
      this.upT += dt;
      const f = Math.min(1, this.upT / 0.65);
      const k = f * f * (3 - 2 * f);
      this.pose(floorY, t);
      for (let i = 0; i < 11; i++) {
        const pt = this.p[i];
        pt.x = pt.px = this.from[i][0] + (this.tp[i][0] - this.from[i][0]) * k;
        pt.y = pt.py = this.from[i][1] + (this.tp[i][1] - this.from[i][1]) * k - Math.sin(f * Math.PI) * 0.06 * this.L;
      }
      if (f >= 1) {
        this.state = (this.fear > 0 || this.onFire) ? 'panic' : 'walk';
      }
    } else {
      // 'rag': check settle -> stand up, bleed-out, arterial spurts, corpse pooling
      const hip = this.p[2];
      const sp = Math.hypot(hip.x - hip.px, hip.y - hip.py) / SUB;
      if (this.alive && this.bleed === 0 && this.held === 0 && !this.hasImpaledPoint) {
        if (sp < 75 && hip.y > floorY + this.z - 0.38 * this.L && this.dizzyTimer < 0.35) {
          this.settle += dt;
        } else {
          this.settle = 0;
        }
        if (this.settle > 0.95) {
          this.state = 'up';
          this.upT = 0;
          this.from = this.p.slice(0, 11).map((pt) => [pt.x, pt.y]);
          this.x = clamp(hip.x, walkMinX, walkMaxX);
          this.dir = Math.random() < 0.5 ? 1 : -1;
          this.pause = this.fear > 0 || this.onFire ? 0 : rand(0.4, 1.0);
          this.moving = this.pause <= 0;
        }
      }

      // Blood loss bleed-out from severed limbs
      if (this.bleed > 0 && this.alive) {
        this.hp -= 18 * this.bleed * dt;
        if (this.hp <= 0) this.die(fx, audio, onDeath);
      }

      // Directional arterial spurts from cut bones & body stumps
      for (const bone of this.s) {
        if (!bone.cut || bone.soft || bone.spurt <= 0) continue;
        bone.spurt -= dt;
        if (Math.random() < dt * 15 * bone.spurt) {
          const a = this.p[bone.a];
          const b = this.p[bone.b];
          fx.sprayBlood(a.x, a.y, a.x - b.x, a.y - b.y, 1, 270, 0.85);
        }
      }
      for (const st of this.stumps) {
        if (st.t <= 0) continue;
        st.t -= dt;
        if (Math.random() < dt * 17 * st.t) {
          const pt = this.p[st.pi];
          fx.sprayBlood(pt.x, pt.y, rand(-1, 1), -1.2, 1, 310, 1.0);
        }
      }

      // Dead elf floor pooling
      if (this.dead) {
        if (this.held === 0) this.deadT += dt;
        const onFloor = hip.y > floorY + this.z - 0.28 * this.L;
        if (onFloor && this.deadT < 5.5 && (this.bloodiness > 0.2 || this.bleed > 0) && (this.poolT -= dt) <= 0) {
          this.poolT = 0.22;
          fx.poolFloor(hip.x + rand(-18, 18), floorY + this.z + 2, 10 + this.deadT * 5.0);
        }
      }
    }

    // Update floppy hat visual spring from head local velocity
    const hp = this.p[0];
    const nk = this.p[this.s[0].a];
    const headAng = Math.atan2(hp.y - nk.y, hp.x - nk.x) + Math.PI * 0.5;
    const hvx = (hp.x - hp.px) / SUB;
    const hvy = (hp.y - hp.py) / SUB;
    const lvx = hvx * Math.cos(-headAng) - hvy * Math.sin(-headAng);
    const targetSway = clamp(-lvx * 0.0014 - (this.state === 'rag' ? 0.2 : this.dir * 0.48), -1.35, 1.35);
    const hatAcc = (targetSway - this.hatSway) * 58 - this.hatSwayVel * 7.5;
    this.hatSwayVel += hatAcc * dt;
    this.hatSway = clamp(this.hatSway + this.hatSwayVel * dt, -1.55, 1.55);
  }

  _updateWalkAI(dt, t, floorY, walkMinX, walkMaxX, scares, grabs, fx, audio) {
    // Check scare zones (recent deaths + nearby held elves!)
    for (const sc of scares) {
      if (Math.abs(this.x - sc.x) < 320) {
        this.scare(sc.x, fx, audio);
      }
    }
    for (const gr of grabs.values()) {
      if (Math.abs(this.x - gr.x) < 260) {
        this.scare(gr.x, fx, audio);
      }
    }

    let sp = this.speed * (this.hp < 40 ? 0.58 : 1.0);
    if (this.fear > 0 || this.onFire) {
      if (!this.onFire) this.fear = Math.max(0, this.fear - dt);
      this.state = 'panic';
      sp = this.speed * 2.85;
      this.pause = 0;
    } else {
      if (this.state === 'panic') {
        this.state = 'walk';
        this.stateTimer = rand(1.8, 4.0);
      }
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        if (this.state === 'walk' && Math.random() < 0.38) {
          this.state = 'work';
          this.stateTimer = rand(1.6, 3.2);
          if (!this.prop && Math.random() < 0.65) this.prop = 'hammer';
        } else {
          this.state = 'walk';
          this.stateTimer = rand(2.2, 4.8);
          if (Math.random() < 0.45) this.dir *= -1;
        }
      }
      if (this.state === 'walk') {
        if (this.pause > 0) {
          this.pause -= dt;
          if (this.pause <= 0 && Math.random() < 0.45) this.dir *= -1;
        } else if (Math.random() < dt * 0.16) {
          this.pause = rand(0.5, 2.0);
        }
      }
      // Occasional cheerful quote or musical note
      if (this.speechCooldown <= 0 && Math.random() < dt * 0.25) {
        this.speechCooldown = rand(5.0, 10.5);
        fx.addSpeechPopup(this.p[0].x, this.p[0].y - 42, pick(CHEERFUL_LINES), false, this.p[0]);
      }
    }

    this.moving = this.state !== 'work' && this.pause <= 0;
    if (this.moving) {
      const nx = this.x + this.dir * sp * dt;
      if (nx < walkMinX || nx > walkMaxX) {
        if (this.fear > 0 || this.onFire) {
          // Bounce off corridor edge frantically when panicking!
          this.dir *= -1;
          this.x = clamp(nx, walkMinX, walkMaxX);
        } else {
          this.dir *= -1;
        }
      } else {
        this.x = nx;
        this.phase += (sp * dt) / (0.078 * this.L);
      }
    }

    this.pose(floorY, t);
    for (let i = 0; i < 11; i++) {
      const pt = this.p[i];
      pt.px = pt.x;
      pt.py = pt.y;
      pt.x = this.tp[i][0];
      pt.y = this.tp[i][1];
    }

    // Injured elves drip occasional blood while limping
    if (this.hp < 40 && Math.random() < dt * 2.5) {
      fx.sprayBlood(this.p[0].x, this.p[0].y, 0, 1, 1, 70, 0.8);
    }
  }

  // ---- Storybook Cartoon Rendering (Experiment 1 charm + Experiment 2 bone-cut & shadow polish!) ----
  render(ctx, floorY, time) {
    const s = this.scale;
    const L = this.L;
    const S = this.s;
    const P = this.p;
    const burn = this.burnAmount;

    ctx.save();
    ctx.globalAlpha = Math.max(0, this.alpha);

    const shadeColor = (hex) => {
      if (burn < 0.08) return hex;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const k = Math.min(0.84, burn * 0.88);
      return `rgb(${Math.round(r * (1 - k) + 38 * k)},${Math.round(g * (1 - k) + 27 * k)},${Math.round(b * (1 - k) + 24 * k)})`;
    };

    const tunicCol = shadeColor(this.palette.tunic);
    const trimCol = shadeColor(this.palette.trim);
    const hatCol = shadeColor(this.palette.hat);
    const skinCol = shadeColor(this.skin);
    const pantsCol = shadeColor(this.palette.pants);
    const stripeCol = shadeColor(this.palette.stripe);
    const shoeCol = shadeColor(this.palette.shoe);

    // Grounding floor shadow (scales cleanly with elf height above floor)
    const hip = P[2];
    const fy = floorY + this.z;
    const hgt = clamp(1 - (fy - hip.y) / 480, 0.16, 1);
    ctx.fillStyle = 'rgba(42, 23, 16, 0.22)';
    ctx.beginPath();
    ctx.ellipse(hip.x, fy + 2, 24 * s * hgt, 5.2 * s * hgt, 0, 0, Math.PI * 2);
    ctx.fill();

    const drawStump = (pt, r = 5.4 * s) => {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.fillStyle = BLOOD_DARK;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff5e6';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawBoneSeg = (bone, width, color, striped = false) => {
      const a = P[bone.a];
      const b = P[bone.b];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const len = Math.hypot(b.x - a.x, b.y - a.y);

      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(ang);

      ctx.lineCap = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = width + 5.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();

      if (striped && len > 6) {
        ctx.strokeStyle = stripeCol;
        ctx.lineWidth = width * 0.86;
        ctx.lineCap = 'butt';
        const step = 6.2 * s;
        for (let x = 2.5 * s; x < len - 2 * s; x += step * 2) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(Math.min(len - 1, x + step), 0);
          ctx.stroke();
        }
      }
      ctx.restore();

      if (bone.cut) drawStump(a, width * 0.65);
    };

    const drawShoe = (shinBone) => {
      const knee = P[shinBone.a];
      const foot = P[shinBone.b];
      const ang = Math.atan2(foot.y - knee.y, foot.x - knee.x) - Math.PI * 0.5;
      ctx.save();
      ctx.translate(foot.x, foot.y);
      ctx.rotate(ang);
      ctx.scale(this.dir, 1);

      ctx.fillStyle = shoeCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-6 * s, -4 * s);
      ctx.lineTo(8 * s, -3 * s);
      ctx.quadraticCurveTo(15 * s, -3 * s, 14 * s, -9 * s);
      ctx.quadraticCurveTo(11 * s, -6 * s, 9 * s, 4 * s);
      ctx.lineTo(-7 * s, 4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny jingle bell on curly toe
      ctx.fillStyle = shadeColor('#f4c542');
      ctx.beginPath();
      ctx.arc(14 * s, -9 * s, 2.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    const drawHand = (pt) => {
      ctx.fillStyle = skinCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.8 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };

    // 1. Back leg (left: bones 6 & 7)
    drawBoneSeg(S[6], 7.4 * s, pantsCol, true);
    drawBoneSeg(S[7], 6.8 * s, pantsCol, true);
    drawShoe(S[7]);

    // 2. Back arm (left: bones 2 & 3)
    drawBoneSeg(S[2], 6.8 * s, tunicCol, false);
    drawBoneSeg(S[3], 6.0 * s, tunicCol, false);
    drawHand(P[S[3].b]);

    // 3. Front leg (right: bones 8 & 9)
    drawBoneSeg(S[8], 7.4 * s, pantsCol, true);
    drawBoneSeg(S[9], 6.8 * s, pantsCol, true);
    drawShoe(S[9]);

    // 4. Torso (bone 1: hip/stump -> neck)
    {
      const bottom = P[S[1].a];
      const top = P[S[1].b];
      const torsoAng = Math.atan2(bottom.y - top.y, bottom.x - top.x) - Math.PI * 0.5;
      const torsoLen = Math.hypot(bottom.x - top.x, bottom.y - top.y);

      ctx.save();
      ctx.translate(top.x, top.y);
      ctx.rotate(torsoAng);

      ctx.fillStyle = tunicCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-10 * s, -2 * s);
      ctx.lineTo(10 * s, -2 * s);
      ctx.lineTo(14.5 * s, torsoLen + (S[1].cut ? 0 : 5 * s));
      ctx.lineTo(-14.5 * s, torsoLen + (S[1].cut ? 0 : 5 * s));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Leather belt + gold buckle
      const beltY = torsoLen * 0.68;
      ctx.fillStyle = '#2d1b14';
      ctx.fillRect(-13 * s, beltY - 3 * s, 26 * s, 6.5 * s);
      ctx.fillStyle = shadeColor('#f4c542');
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.fillRect(-4.5 * s, beltY - 4 * s, 9 * s, 8.5 * s);
      ctx.strokeRect(-4.5 * s, beltY - 4 * s, 9 * s, 8.5 * s);

      // Zigzag festive collar
      ctx.fillStyle = trimCol;
      ctx.beginPath();
      ctx.moveTo(-11 * s, -1 * s);
      ctx.lineTo(-6 * s, 8 * s);
      ctx.lineTo(0, 2 * s);
      ctx.lineTo(6 * s, 8 * s);
      ctx.lineTo(11 * s, -1 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Local gore splatters stuck on tunic!
      ctx.fillStyle = 'rgba(185, 14, 20, 0.82)';
      for (const g of this.gore) {
        if (g.part !== 'torso') continue;
        ctx.beginPath();
        ctx.arc(g.v * 7.5 * s, torsoLen * (0.5 + g.u * 0.34), g.r * 4.8 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (S[1].cut) {
        drawStump(bottom, 6.5 * s);
      }
    }

    // Draw parent-side bleeding stumps
    for (const st of this.stumps) {
      drawStump(P[st.pi], 5.4 * s);
    }

    // 5. Front arm (right: bones 4 & 5) + cute prop (toy hammer or wrapped gift)
    drawBoneSeg(S[4], 6.8 * s, tunicCol, false);
    drawBoneSeg(S[5], 6.0 * s, tunicCol, false);
    drawHand(P[S[5].b]);

    if (this.prop === 'hammer' && !S[4].cut && !S[5].cut) {
      const rHand = P[6];
      const rElbow = P[5];
      ctx.save();
      ctx.translate(rHand.x, rHand.y);
      const hang = Math.atan2(rHand.y - rElbow.y, rHand.x - rElbow.x);
      ctx.rotate(hang - 0.5 * this.dir);
      ctx.fillStyle = '#b97b45';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.fillRect(-2 * s, -16 * s, 4 * s, 18 * s);
      ctx.strokeRect(-2 * s, -16 * s, 4 * s, 18 * s);
      ctx.fillStyle = '#d9382e';
      ctx.beginPath();
      ctx.roundRect(-8 * s, -22 * s, 16 * s, 8 * s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (this.prop === 'gift' && !S[4].cut && !S[5].cut) {
      const gx = (P[4].x + P[6].x) * 0.5;
      const gy = (P[4].y + P[6].y) * 0.5 - 4 * s;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.fillStyle = this.giftColor;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-10 * s, -10 * s, 20 * s, 18 * s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(-2.5 * s, -10 * s, 5 * s, 18 * s);
      ctx.fillRect(-10 * s, -3 * s, 20 * s, 4.5 * s);
      ctx.restore();
    }

    // 6. Head, pointy elf ears, hair bangs, expressive face & bouncy floppy hat!
    const hp = P[0];
    const nk = P[S[0].a];
    if (S[0].cut) drawStump(nk, 5.2 * s);
    const headAng = Math.atan2(hp.y - nk.y, hp.x - nk.x) + Math.PI * 0.5;

    ctx.save();
    ctx.translate(hp.x, hp.y);
    ctx.rotate(headAng);

    // Pointy elf ears
    ctx.fillStyle = skinCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 12 * s, -2 * s);
      ctx.lineTo(dir * 22 * s, -7 * s);
      ctx.lineTo(dir * 13 * s, 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Adorable round storybook head
    ctx.fillStyle = this.hurtFlash > 0 ? '#ffb5b5' : skinCol;
    ctx.beginPath();
    ctx.arc(0, 0, 14.8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair bangs peeking under hat
    ctx.fillStyle = shadeColor(this.hair);
    ctx.beginPath();
    ctx.arc(0, -3 * s, 14 * s, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(4 * s, -5 * s, 0, -9 * s);
    ctx.quadraticCurveTo(-5 * s, -5 * s, -13 * s, -7 * s);
    ctx.fill();

    // Rosy cartoon cheeks
    if (this.alive && burn < 0.5) {
      ctx.fillStyle = 'rgba(240, 98, 114, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-7.5 * s, 4.2 * s, 3.2 * s, 2.1 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(7.5 * s, 4.2 * s, 3.2 * s, 2.1 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local gore smudges on face
    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath();
      ctx.arc(g.u * 8.5 * s, g.v * 7.5 * s + 2 * s, g.r * 3.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Facial expressions!
    const eyeShift = (this.state === 'walk' || this.state === 'work' || this.state === 'panic') ? this.dir * 1.8 * s : 0;
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;
    if (!this.alive) {
      // DEAD: classic X_X eyes + floppy pink tongue
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.8 * s, -3 * s);
        ctx.lineTo(ex + 2.8 * s, 2.6 * s);
        ctx.moveTo(ex + 2.8 * s, -3 * s);
        ctx.lineTo(ex - 2.8 * s, 2.6 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#5c1216';
      ctx.beginPath();
      ctx.ellipse(eyeShift, 7.2 * s, 4.5 * s, 3 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff6b81';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(eyeShift + 2 * s, 10 * s, 3 * s, 4.2 * s, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (isScared) {
      // TERRIFIED: huge O_O saucer eyes + screaming mouth
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ex, -0.8 * s, 4.2 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex + Math.sin(time * 42 + this.id) * 0.9, -0.8 * s, 1.5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#6e1418';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(eyeShift, 7.2 * s, 4.2 * s, 5.0 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (this.dizzyTimer > 0 || this.state === 'rag') {
      // PAIN / DAZED: > < squint eyes + wavy grimace
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (const sd of [-1, 1]) {
        const ex = sd * 5.2 * s + eyeShift;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2.4 * s, -2.8 * s);
        ctx.lineTo(ex - sd * 1.8 * s, -0.5 * s);
        ctx.lineTo(ex + sd * 2.4 * s, 1.8 * s);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4.2 * s + eyeShift, 7.2 * s);
      ctx.quadraticCurveTo(eyeShift, 4.6 * s, 4.2 * s + eyeShift, 7.2 * s);
      ctx.stroke();
    } else if (this.hp < 40) {
      // INJURED / SAD: worried eyes + frown
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex, -0.6 * s, 2.3 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(eyeShift, 10.5 * s, 4.2 * s, 1.2 * Math.PI, 1.8 * Math.PI);
      ctx.stroke();
    } else {
      // HAPPY & WHOLESOME: sparkling cartoon eyes + sweet grin!
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex, -0.6 * s, 2.6 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex - 0.8 * s, -1.6 * s, 1.0 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(eyeShift, 3.8 * s, 4.5 * s, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    // Floppy pointy elf hat cone (reacts bouncily to head velocity!)
    const tipX = this.hatSway * 16.5 * s;
    const tipY = -(35 - Math.abs(this.hatSway) * 7) * s;
    ctx.fillStyle = hatCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-13.5 * s, -11.5 * s);
    ctx.quadraticCurveTo(tipX * 0.35, -31 * s, tipX, tipY);
    ctx.quadraticCurveTo(tipX * 0.55 + 8 * s, -20 * s, 13.5 * s, -11.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fluffy white hat brim
    ctx.fillStyle = shadeColor('#fff8eb');
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-15 * s, -15 * s, 30 * s, 7.5 * s, 4 * s);
    ctx.fill();
    ctx.stroke();

    // Fluffy white pom-pom at hat tip
    ctx.fillStyle = shadeColor('#fff8eb');
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 5.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // 7. Spinning cartoon dizzy stars above head when stunned!
    if (this.alive && this.dizzyTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 5.2 + (i * Math.PI * 2) / 3;
        const sx = hp.x + Math.cos(a) * 18 * s;
        const sy = hp.y - 24 * s + Math.sin(a) * 5 * s;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = '#ffe066';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const sa = (k * 4 * Math.PI) / 5 - Math.PI / 2;
          const px = Math.cos(sa) * 4.5;
          const py = Math.sin(sa) * 4.5;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }
}
