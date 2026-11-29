// 2.5D Isometric 120 Hz Verlet Ragdoll Elf:
// True 3D room coordinates (x, y, z) with isometric projection, 2-bone analytical IK
// walking in any floor direction, smooth stand-up recovery, parent->child dismemberment,
// strain tearing, fireplace burning, sawblade shredding, candy-cane impalement, and storybook art.

import {
  SUB,
  GRAVITY,
  MAX_STEP_VEL,
  clamp,
  solveIK2D,
  isoToScreen,
  setPointVel3D,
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
const CHIMNEY_LINES = ['HO HO NOOO!!', 'TOO TIGHT!!', 'SOOT!!', 'NOT SANTA!!'];
const SHOCK_LINES = ['BZZZT!!', 'MY FILLINGS!', '1000 VOLTS!', 'SHOOOCK!!', 'ZAAAP!!'];
const VOID_HELD_LINES = ['NOT THE VOID!!', 'SO HIGH!!', "DON'T DROP ME!", 'PUT ME BACK!', 'VERTIGO!!'];
const VOID_FALL_LINES = ['WAAAAAAH!!', 'BYEEEE!!', 'SEEEE YAAA!', 'NOOOOOO!!'];
const SPLAT_WORDS = ['SPLAT!', 'CRUNCH!', 'BONK!', 'WHAM!', 'OUCH!', 'THWACK!'];

// Points: 0 head, 1 neck, 2 hip, 3/4 left elbow+hand, 5/6 right elbow+hand, 7/8 left knee+foot, 9/10 right knee+foot.
const BONES = [
  [1, 0, 0.20, 'neck'],
  [2, 1, 0.26, 'waist'],
  [1, 3, 0.14, 'lArm'],
  [3, 4, 0.13, 'lForearm'],
  [1, 5, 0.14, 'rArm'],
  [5, 6, 0.13, 'rForearm'],
  [2, 7, 0.16, 'lLeg'],
  [7, 8, 0.16, 'lShin'],
  [2, 9, 0.16, 'rLeg'],
  [9, 10, 0.16, 'rShin'],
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
  constructor(x, y, opts = {}) {
    this.id = nextElfId++;
    this.palette = pick(ELF_PALETTES);
    this.skin = pick(SKIN_TONES);
    this.hair = pick(HAIR_COLORS);
    this.scale = rand(0.90, 1.06);
    this.L = 94 * this.scale;

    // 2D floor position & heading in isometric room coordinates
    this.x = x;
    this.y = y;
    this.heading = opts.heading ?? rand(0, Math.PI * 2);
    this.dir = Math.cos(this.heading) - Math.sin(this.heading) >= 0 ? 1 : -1;
    this.phase = rand(0, Math.PI * 2);
    this.speed = rand(52, 76);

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
    this.inChimney = false;
    this.chimneyTimer = 0;
    this.chimneyCooldown = 0;
    this.shockTimer = 0;
    this.shockCooldown = 0;
    this.lastShockPopupTime = 0;
    this.windowExited = null;
    this.voidFalling = false;
    this.voidFallAnnounced = false;
    this.voidLineCooldown = 0;
    this.crushedFlat = false;
    this.hasImpaledPoint = false;
    this.lastSeverTime = 0;
    this.lastImpactPopupTime = 0;
    this.lastSawPopupTime = 0;

    // Floppy hat spring
    this.hatSway = -this.dir * 0.45;
    this.hatSwayVel = 0;

    // 3D Ragdoll points & bones
    this.p = [];
    this.tp = [];
    this.s = [];
    this.stumps = [];
    this.gore = [];

    for (let i = 0; i < 11; i++) {
      this.p.push({
        x: 0,
        y: 0,
        z: 0,
        px: 0,
        py: 0,
        pz: 0,
        r: RADII[i] * this.L,
        hit: 0,
        pin: false,
        impaledOn: null,
        bleedTimer: 0,
      });
      this.tp.push([0, 0, 0]);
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

    this.pose(0);
    const zOffset = opts.zOffset ?? 0;
    for (let i = 0; i < 11; i++) {
      const pt = this.p[i];
      pt.x = pt.px = this.tp[i][0];
      pt.y = pt.py = this.tp[i][1];
      pt.z = pt.pz = this.tp[i][2] + zOffset;
    }

    if (opts.spawnDrop) {
      this.toRag(opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
    }
  }

  get head() { return this.p[0]; }
  get neck() { return this.p[1]; }
  get hip() { return this.p[2]; }
  get centerX() { return (this.p[1].x + this.p[2].x) * 0.5; }
  get centerY() { return (this.p[1].y + this.p[2].y) * 0.5; }
  get centerZ() { return (this.p[1].z + this.p[2].z) * 0.5; }
  get isoDepth() { return this.p[2].x + this.p[2].y; }

  isOverFloor(iso) {
    const hip = this.p[2];
    return hip.x >= -2 && hip.x <= iso.roomW + 2 && hip.y >= -2 && hip.y <= iso.roomD + 2;
  }

  isBehindRoom(iso) {
    const cx = this.centerX;
    const cy = this.centerY;
    return (cx < -2 && cy <= iso.roomD + 4) || (cy < -2 && cx <= iso.roomW + 4);
  }

  // Tight 3D AABB of the elf's connected body (reachable from hip via uncut bones, so detached limbs
  // flung across the room don't inflate the bounding box for isometric depth sorting!).
  getBounds3D() {
    const P = this.p;
    const connected = new Set([2]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const bone of this.s) {
        if (bone.cut || bone.soft) continue;
        if (connected.has(bone.a) && !connected.has(bone.b)) {
          connected.add(bone.b);
          changed = true;
        } else if (connected.has(bone.b) && !connected.has(bone.a)) {
          connected.add(bone.a);
          changed = true;
        }
      }
    }

    let x0 = Infinity, x1 = -Infinity;
    let y0 = Infinity, y1 = -Infinity;
    let z0 = Infinity, z1 = -Infinity;
    for (const idx of connected) {
      const pt = P[idx];
      const padXY = Math.max(8, pt.r * 0.85);
      if (pt.x - padXY < x0) x0 = pt.x - padXY;
      if (pt.x + padXY > x1) x1 = pt.x + padXY;
      if (pt.y - padXY < y0) y0 = pt.y - padXY;
      if (pt.y + padXY > y1) y1 = pt.y + padXY;
      if (pt.z - pt.r < z0) z0 = pt.z - pt.r;
      // Head has pointy elf hat rising slightly above head radius
      const topPad = idx === 0 ? pt.r + 22 * this.scale : pt.r;
      if (pt.z + topPad > z1) z1 = pt.z + topPad;
    }

    return { x0, x1, y0, y1, z0: Math.max(-420, z0), z1 };
  }

  // 3D analytical 2-bone IK pose for standing / walking / working / panicking across the iso floor!
  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    // Side vector perpendicular to heading on floor plane
    const sx = -fy;
    const sy = fx;
    // Hysteresis on screen-facing sign so walking nearly vertical never flickers left/right
    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.14) {
      this.dir = screenDx > 0 ? 1 : -1;
    }

    const ph = this.phase;
    const T = this.tp;
    const fr = 0.06 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const working = this.state === 'work' && !scared;
    const moving = this.moving && !working;

    const stride = moving ? (scared ? 0.14 : 0.115) * L : 0.03 * L;
    const lift = moving ? (scared ? 0.085 : 0.065) * L : 0;
    const sn = moving ? Math.sin(ph) : 1;
    const cs = moving ? Math.cos(ph) : 0;
    const bob = moving
      ? Math.abs(sn) * (scared ? 0.026 : 0.018) * L
      : Math.sin(t * 4.2 + this.id) * 0.008 * L;
    const shiver = scared && !moving ? Math.sin(t * 28 + this.id) * 0.006 * L : 0;

    // Hip, neck, head in 3D room space (z = height above floor)
    const hx = this.x + sx * shiver;
    const hy = this.y + sy * shiver;
    const hz = fr + 0.30 * L + bob;
    const lean = (scared && moving ? 0.06 : 0.015) * L;

    T[2][0] = hx; T[2][1] = hy; T[2][2] = hz;
    T[1][0] = hx + fx * lean; T[1][1] = hy + fy * lean; T[1][2] = hz + 0.26 * L;
    T[0][0] = T[1][0] + fx * 0.015 * L; T[0][1] = T[1][1] + fy * 0.015 * L; T[0][2] = T[1][2] + 0.20 * L;

    // Helper: place an IK limb in its 2D (forward, up) plane anchored at (ax, ay, az)
    const placeLimb = (midIdx, endIdx, ax, ay, az, fwdOff, sideOff, endZ, l1, l2, bendSign) => {
      const ex = ax + fx * fwdOff + sx * sideOff;
      const ey = ay + fy * fwdOff + sy * sideOff;
      // Solve IK in local (along-plane, Z) coordinates!
      const [mFwd, mZ] = solveIK2D(0, az, fwdOff, endZ, l1, l2, bendSign);
      T[midIdx][0] = ax + fx * mFwd + sx * sideOff;
      T[midIdx][1] = ay + fy * mFwd + sy * sideOff;
      T[midIdx][2] = mZ;
      T[endIdx][0] = ex;
      T[endIdx][1] = ey;
      T[endIdx][2] = endZ;
    };

    // Legs (side offset ±0.065 * L so feet never collapse visually!)
    const lFootFwd = sn * stride;
    const lFootZ = fr + Math.max(0, cs) * lift;
    const rFootFwd = -sn * stride;
    const rFootZ = fr + Math.max(0, -cs) * lift;

    placeLimb(7, 8, hx, hy, hz, lFootFwd, -0.065 * L, lFootZ, 0.16 * L, 0.16 * L, 1);
    placeLimb(9, 10, hx, hy, hz, rFootFwd, 0.065 * L, rFootZ, 0.16 * L, 0.16 * L, 1);

    // Arms
    const nx = T[1][0];
    const ny = T[1][1];
    const nz = T[1][2];

    if (scared) {
      const w1 = Math.sin(t * 11 + this.id) * 0.035 * L;
      const w2 = Math.sin(t * 12.5 + this.id + 1.2) * 0.035 * L;
      placeLimb(3, 4, nx, ny, nz, w1, -0.15 * L, nz + 0.18 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, w2, 0.15 * L, nz + 0.18 * L, 0.14 * L, 0.13 * L, -1);
    } else if (working) {
      const swing = Math.sin(t * 9.5 + this.id);
      placeLimb(3, 4, nx, ny, nz, -0.05 * L, -0.12 * L, nz - 0.15 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, (0.16 + swing * 0.04) * L, 0.10 * L, nz + (swing * 0.14 - 0.02) * L, 0.14 * L, 0.13 * L, -1);
    } else if (this.prop === 'gift') {
      placeLimb(3, 4, nx, ny, nz, 0.14 * L, -0.07 * L, nz - 0.12 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, 0.16 * L, 0.07 * L, nz - 0.12 * L, 0.14 * L, 0.13 * L, -1);
    } else {
      const sw = moving ? sn * 0.11 * L : 0;
      placeLimb(3, 4, nx, ny, nz, -sw, -0.11 * L, nz - 0.22 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, sw, 0.11 * L, nz - 0.22 * L, 0.14 * L, 0.13 * L, -1);
    }
  }

  toRag(vx = 0, vy = 0, vz = 0) {
    this.state = 'rag';
    this.settle = 0;
    this.prop = null;
    for (const pt of this.p) {
      if (pt.pin) continue;
      setPointVel3D(pt, vx + rand(-45, 45), vy + rand(-45, 45), vz + rand(-35, 55));
    }
  }

  onGrab(pointIndex, iso, fx, audio) {
    if (this.state !== 'rag') {
      this.toRag(0, 0, 60);
    }
    this.settle = 0;
    this.prop = null;
    this.held++;
    this.p[pointIndex].pin = true;

    if (this.alive) {
      this.fear = Math.max(this.fear, 3.8);
      audio.playGrab();
      if (Math.random() < 0.78) {
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(GRAB_LINES), true, this.p[0]);
      }
      if (Math.random() < 0.52) {
        audio.playScream(1.0);
      }
    }
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(2.6, 4.8));
    this.pause = 0;
    this.prop = null;
    if (wasCalm) {
      this.state = 'panic';
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.25, 0.25);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.0, 4.2);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(PANIC_LINES), true, this.p[0]);
        if (Math.random() < 0.35) audio.playScream(0.92);
      }
    }
  }

  ignite(iso, fx, audio) {
    if (this.onFire) return;
    this.onFire = true;
    this.prop = null;
    audio.playFireWhoosh();
    if (this.alive) {
      this.fear = Math.max(this.fear, 5.5);
      if (this.state === 'walk' || this.state === 'work') {
        this.state = 'panic';
      }
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(FIRE_LINES), true, this.p[0]);
      audio.playScream(1.25);
    }
  }

  enterChimney(fireplace, iso, fx, audio, onChimneyRumble = null) {
    if (this.inChimney) return;
    this.inChimney = true;
    this.chimneyTimer = 0.48;
    this.state = 'rag';
    this.prop = null;
    if (onChimneyRumble) onChimneyRumble(0.55);

    audio.playChimneyDrop();
    fx.emitSmoke3D(fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 4, 6);
    fx.emitDust3D(fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 2, 6, '#3a302b');
    fx.addShake(4);

    const topScr = isoToScreen(iso, fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 14);
    fx.addImpactPopup(topScr.sx, topScr.sy - 14, 'FWOOMP!', '#ff9e00');
    if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      fx.addSpeechPopup(topScr.sx, topScr.sy - 42, pick(CHIMNEY_LINES), true, null);
      audio.playScream(1.15);
    }

    // Center body inside chimney flue top
    const hip = this.p[2];
    const dx = fireplace.chimCenterX - hip.x;
    const dy = fireplace.chimCenterY - hip.y;
    const dz = (fireplace.chimTopZ - 14) - hip.z;
    for (const pt of this.p) {
      if (pt.pin) continue;
      pt.x = pt.px = pt.x + dx * 0.7;
      pt.y = pt.py = pt.y + dy * 0.7;
      pt.z = pt.pz = pt.z + dz * 0.7;
    }
  }

  shock(treeX, treeY, treeZ, iso, fx, audio, onDeath, isHeld = false, onTreeShock = null) {
    if (this.shockCooldown > 0) return;
    this.shockCooldown = isHeld ? 0.22 : 0.34;
    this.shockTimer = Math.max(this.shockTimer, 0.72);
    this.prop = null;
    if (this.state !== 'rag') {
      this.toRag(0, 0, 120);
    }
    if (onTreeShock) onTreeShock();

    audio.playZap();
    const hip = this.p[2];
    fx.burstElectric3D(hip.x, hip.y, hip.z + 12, isHeld ? 10 : 16);
    fx.emitSmoke3D(this.p[0].x, this.p[0].y, this.p[0].z + 12, 2);
    fx.addShake(isHeld ? 4.5 : 6.5);

    this.burnAmount = Math.min(0.85, this.burnAmount + 0.16);
    this.hurtFlash = 0.22;
    this.dizzyTimer = Math.max(this.dizzyTimer, 1.5);

    const nowSec = performance.now() * 0.001;
    if (nowSec - this.lastShockPopupTime > 0.26) {
      this.lastShockPopupTime = nowSec;
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z + 16);
      fx.addImpactPopup(scr.sx + rand(-18, 18), scr.sy - 20, pick(['ZAP!', 'BZZZT!', '1000V!']), '#5ef2ff');
    }

    const wasAlive = this.alive;
    if (this.alive) {
      this.fear = Math.max(this.fear, 5.5);
      this.hp -= isHeld ? 26 : 36;
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(1.1, 2.2);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SHOCK_LINES), true, this.p[0]);
      }
      if (this.hp <= 0) {
        this.die(fx, audio, onDeath);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addImpactPopup(scr.sx, scr.sy - 30, 'FRIED!', '#ffe866');
      } else if (Math.random() < 0.65) {
        audio.playScream(1.3);
      }
    } else if (wasAlive) {
      this.die(fx, audio, onDeath);
    }

    // Jolt unpinned elves cleanly away from the tree back out into the workshop!
    if (!isHeld) {
      const dx = hip.x - treeX;
      const dy = hip.y - treeY;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx > 0 || dy > 0 ? dx / d : 0.707;
      const ny = dx > 0 || dy > 0 ? dy / d : 0.707;
      for (const pt of this.p) {
        if (pt.pin) continue;
        setPointVel3D(pt, nx * 460 + rand(-80, 80), ny * 460 + rand(-80, 80), 250 + rand(40, 140));
      }
    }
  }

  crushByPress(press, iso, fx, audio, onDeath) {
    if (this.state !== 'rag') {
      this.toRag(0, 0, 0);
    }
    this.crushedFlat = true;
    this.prop = null;

    // Flatten every body point under the ram onto the iron anvil bed & squirt blood out the sides!
    for (const pt of this.p) {
      if (pt.x >= press.x0 - 12 && pt.x <= press.x1 + 12 && pt.y >= press.y0 - 12 && pt.y <= press.y1 + 12) {
        if (!pt.pin) {
          pt.z = press.bedZ + pt.r * 0.45;
          pt.pz = pt.z;
          const ox = pt.x - press.centerX;
          const oy = pt.y - press.centerY;
          const d = Math.hypot(ox, oy) || 1;
          setPointVel3D(pt, (ox / d) * 280 + rand(-90, 90), (oy / d) * 280 + rand(-90, 90), 20);
        }
        pt.bleedTimer = Math.max(pt.bleedTimer, 3.0);
      }
    }

    // Big radial blood blowout around the anvil base!
    fx.burstBlood3D(press.centerX, press.centerY, press.bedZ + 8, 34, 0, 0, 120, 480, 1.15);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand(-0.4, 0.4);
      fx.splatFloor(iso, press.centerX + Math.cos(a) * 58, press.centerY + Math.sin(a) * 58, rand(14, 22), Math.cos(a) * 220, Math.sin(a) * 220);
    }

    // Pop 1-2 limbs flying out from under the ram!
    let popped = 0;
    for (const bone of this.s) {
      if (!bone.cut && !bone.soft && popped < 2 && Math.random() < 0.45) {
        this.lastSeverTime = 0;
        if (this.sever(bone, iso, fx, audio, onDeath)) popped++;
      }
    }

    this.hurt(120, 'head', this.p[2], 0, 0, 1, iso, fx, audio, onDeath, {
      popupText: pick(['SQUISH!', 'CRUNCH!', 'SMUSH!']),
    });
  }

  hurt(dmg, part, hitPoint, nx, ny, nz, iso, fx, audio, onDeath, opts = {}) {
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
    fx.burstBlood3D(
      pt.x,
      pt.y,
      pt.z,
      count,
      nx * (110 + intensity * 135),
      ny * (110 + intensity * 135),
      Math.max(40, nz * (110 + intensity * 135) + 90),
      200 + intensity * 130,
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
        const scr = isoToScreen(iso, pt.x, pt.y, pt.z);
        fx.addImpactPopup(scr.sx + rand(-18, 18), scr.sy - 22 + rand(-10, 6), opts.popupText || pick(SPLAT_WORDS));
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
      this.toRag(0, 0, 20);
    }
    if (!this.countedDead) {
      this.countedDead = true;
      if (onDeath) onDeath(this);
    }
  }

  sever(bone, iso, fx, audio, onDeath) {
    if (!bone || bone.cut || bone.soft) return false;
    const nowSec = performance.now() * 0.001;
    if (nowSec - this.lastSeverTime < 0.14) return false;
    this.lastSeverTime = nowSec;

    const a = this.p[bone.a];
    const b = this.p[bone.b];

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const popX = (dx / len) * 230 + rand(-130, 130);
    const popY = (dy / len) * 230 + rand(-130, 130);
    const popZ = (dz / len) * 210 + rand(150, 320);

    const stumpPt = {
      x: a.x,
      y: a.y,
      z: a.z,
      px: a.px,
      py: a.py,
      pz: a.pz,
      r: Math.max(4, a.r * 0.65),
      hit: 0,
      pin: false,
      impaledOn: null,
      bleedTimer: 3.5,
    };
    setPointVel3D(stumpPt, (a.x - a.px) / SUB + popX, (a.y - a.py) / SUB + popY, (a.z - a.pz) / SUB + popZ);
    this.p.push(stumpPt);

    this.stumps.push({ pi: bone.a, t: 3.5 });
    a.bleedTimer = 3.5;

    bone.a = this.p.length - 1;
    bone.cut = true;
    bone.spurt = 3.5;
    bone.strain = 0;
    this.bleed++;
    this.bloodiness = 1;

    const isVital = bone.kind === 'neck' || bone.kind === 'waist';
    if (isVital) this.soft.cut = true;

    if (this.gore.length < 14) {
      this.gore.push({ part: 'torso', u: rand(-1, 1), v: rand(-1, 1), r: 1.0 });
    }

    fx.sprayBlood3D(a.x, a.y, a.z, a.x - b.x, a.y - b.y, 120, 22, 420);
    fx.splatFloor(iso, a.x, a.y, rand(10, 16), popX * 0.4, popY * 0.4);
    fx.addShake(6);
    const scr = isoToScreen(iso, a.x, a.y, a.z);
    fx.addImpactPopup(scr.sx + rand(-20, 20), scr.sy - 26 + rand(-10, 6), bone.kind === 'neck' ? 'POP!' : 'RIP!', '#ff2424');
    audio.playTear();

    if (isVital) {
      this.die(fx, audio, onDeath);
    } else if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      audio.playScream(1.3);
      if (this.state !== 'rag') this.toRag(0, 0, 40);
    }
    return true;
  }

  findBoneForPoint(pi) {
    let bone = this.s.find((q) => !q.cut && !q.soft && q.b === pi);
    if (bone) return bone;
    bone = this.s.find((q) => !q.cut && !q.soft && q.a === pi);
    if (bone) return bone;
    return this.s.find((q) => !q.cut && !q.soft) || null;
  }

  impaleOn(ptIndex, spike, iso, fx, audio, onDeath) {
    const pt = this.p[ptIndex];
    if (pt.impaledOn) return;
    pt.impaledOn = spike;
    pt.pin = true;
    pt.x = spike.x;
    pt.y = spike.y;
    pt.z = spike.tipZ - 6;
    pt.px = pt.x;
    pt.py = pt.y;
    pt.pz = pt.z;
    pt.bleedTimer = 4.0;
    this.hasImpaledPoint = true;
    this.prop = null;

    audio.playImpale();
    fx.burstBlood3D(spike.x, spike.y, spike.tipZ, 24, 0, 0, 180, 300, 1.05);
    fx.splatFloor(iso, spike.x, spike.y, 15, 0, 0);
    const scr = isoToScreen(iso, spike.x, spike.y, spike.tipZ);
    fx.addImpactPopup(scr.sx, scr.sy - 26, 'SKEWERED!', '#ff2e2e');
    fx.addShake(7);

    if (ptIndex === 0 || ptIndex === 1 || ptIndex === 2) {
      this.die(fx, audio, onDeath);
    } else {
      this.hurt(45, 'torso', pt, 0, 0, 1, iso, fx, audio, onDeath, { silentSplat: true, noPopup: true });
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
    fx.burstBlood3D(pt.x, pt.y, pt.z, 14, 0, 0, 120, 210, 0.9);
  }

  _impact(ptIndex, speed, nx, ny, nz, surface, iso, fx, audio, onDeath, hitSign = null, door = null, doorOpen = 0) {
    const pt = this.p[ptIndex];
    const minSpeed = hitSign ? 420 : 520;
    if (speed < minSpeed || pt.hit > 0) return;
    pt.hit = 0.14;

    const isHead = ptIndex === 0;
    const isLimb = ptIndex >= 3;
    const dmg = (speed - (minSpeed - 60)) * 0.032 * (isHead ? 1.55 : isLimb ? 0.6 : 1.0);

    this.hurt(dmg, isHead ? 'head' : 'torso', pt, nx, ny, nz, iso, fx, audio, onDeath, {
      popupText: hitSign ? 'BONK!' : undefined,
    });

    const sr = Math.min(25, 5 + dmg * 0.30);
    if (hitSign) {
      audio.playSignBonk();
      if (dmg > 6) {
        fx.splatSign(hitSign.localX, hitSign.localY, sr, (pt.x - pt.px) * 16, -(pt.z - pt.pz) * 16);
      }
    } else if (dmg > 6) {
      if (surface === 'wallLeft') {
        fx.splatWall(iso, 2, pt.y, pt.z, sr, (pt.y - pt.py) * 14, -(pt.z - pt.pz) * 14, true);
      } else if (surface === 'wallRight') {
        fx.splatWall(iso, pt.x, 2, pt.z, sr, (pt.x - pt.px) * 14, -(pt.z - pt.pz) * 14, true, door, doorOpen);
      } else {
        const svx = ((pt.x - pt.px) - (pt.y - pt.py)) * iso.isoX * 16;
        const svy = ((pt.x - pt.px) + (pt.y - pt.py)) * iso.isoY * 16;
        fx.splatFloor(iso, pt.x, pt.y, sr, svx, svy);
      }
    }

    // Extreme-speed slams can pop a limb or head off!
    if (ptIndex < 11 && speed > (ptIndex === 1 ? 2550 : 1850) && Math.random() < 0.42) {
      const bone = this.s.find((q) => !q.cut && !q.soft && q.b === ptIndex);
      if (bone) this.sever(bone, iso, fx, audio, onDeath);
    }
  }

  // ---- 120 Hz 3D Isometric Ragdoll Physics Substep ----
  stepRag(dt, env, fx, audio, onDeath) {
    if (this.inChimney) return;
    const {
      iso,
      sign,
      tree,
      workbench,
      fireplace,
      sawblade,
      spikes,
      press,
      pressRamZ,
      pressState,
      windows,
      door,
      doorOpen,
      onTreeShock,
      onWindowBreak,
      onPressDetect,
      onChimneyRumble,
    } = env;
    const { roomW, roomD, roomH, wallH } = iso;
    const g = GRAVITY * dt * dt;
    const P = this.p;
    const leftWin = windows ? windows.find((w) => w.wall === 'left') : null;
    const rightWin = windows ? windows.find((w) => w.wall === 'right') : null;

    // 1. 3D Verlet integration
    for (const pt of P) {
      if (pt.pin) continue;
      let vx = (pt.x - pt.px) * 0.9985;
      let vy = (pt.y - pt.py) * 0.9985;
      let vz = (pt.z - pt.pz) * 0.9985;
      const spd = Math.hypot(vx, vy, vz);
      if (spd > MAX_STEP_VEL) {
        const s = MAX_STEP_VEL / spd;
        vx *= s; vy *= s; vz *= s;
      }
      pt.px = pt.x;
      pt.py = pt.y;
      pt.pz = pt.z;
      pt.x += vx;
      pt.y += vy;
      pt.z += vz - g;
    }

    // 2. 3D Constraint relaxation (8 iterations)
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
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const k = ((d - bone.len) / d) * bone.stiff / (wa + wb);
        a.x += dx * k * wa; a.y += dy * k * wa; a.z += dz * k * wa;
        b.x -= dx * k * wb; b.y -= dy * k * wb; b.z -= dz * k * wb;
      }

      if (this.hasImpaledPoint) {
        for (const pt of P) {
          if (pt.impaledOn) {
            pt.x = pt.impaledOn.x;
            pt.y = pt.impaledOn.y;
            pt.z = pt.impaledOn.tipZ - 6;
            pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
          }
        }
      }
    }

    // 3. Strain-based tearing while held (2-finger rip, impaled yank, or violent whip!)
    if (this.held > 0) {
      for (const bone of this.s) {
        if (bone.soft || bone.cut) continue;
        const a = P[bone.a];
        const b = P[bone.b];
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > bone.len * 1.62) {
          if (++bone.strain >= 4) {
            this.sever(bone, iso, fx, audio, onDeath);
          }
        } else {
          bone.strain = 0;
        }
      }
    }

    // 4. 3D Room, Cutaway Void, Breakable Windows, Furniture, Swinging Sign & Hazard Collisions
    for (let i = 0; i < P.length; i++) {
      const pt = P[i];
      const insideBackWalls = pt.x >= -6 && pt.y >= -6;

      if (insideBackWalls) {
        // HAZARD 1: Roaring Isometric Fireplace + Open Top Chimney Flue!
        if (fireplace) {
          if (
            this.held === 0 &&
            this.chimneyCooldown <= 0 &&
            i <= 2 &&
            pt.x >= fireplace.chimX0 - 8 && pt.x <= fireplace.chimX1 + 14 &&
            pt.y >= fireplace.chimY0 - 8 && pt.y <= fireplace.chimY1 + 8 &&
            pt.z >= fireplace.chimTopZ - 26 && pt.z <= fireplace.chimTopZ + 32 &&
            (pt.z - pt.pz) <= 0.8
          ) {
            this.enterChimney(fireplace, iso, fx, audio, onChimneyRumble);
            return;
          }
          if (
            pt.x >= fireplace.fireX0 && pt.x <= fireplace.fireX1 &&
            pt.y >= fireplace.fireY0 && pt.y <= fireplace.fireY1 &&
            pt.z >= fireplace.fireZ0 && pt.z <= fireplace.fireZ1
          ) {
            this.ignite(iso, fx, audio);
          }
        }

        // HAZARD 4: High-Voltage Electrified Christmas Tree!
        if (tree && this.shockCooldown <= 0) {
          const tdx = pt.x - tree.x;
          const tdy = pt.y - tree.y;
          if (Math.hypot(tdx, tdy) < tree.r + pt.r + 6 && pt.z >= 0 && pt.z <= tree.h) {
            this.shock(tree.x, tree.y, tree.centerZ, iso, fx, audio, onDeath, this.held > 0, onTreeShock);
          }
        }

        // HAZARD 5: Giant Spring-Loaded Toy Crusher Press detection!
        if (press && onPressDetect && i <= 2) {
          if (
            pt.x > press.x0 - 4 && pt.x < press.x1 + 4 &&
            pt.y > press.y0 - 4 && pt.y < press.y1 + 4 &&
            pt.z >= press.bedZ - 10 && pt.z < 112
          ) {
            const ptSpd = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
            if (this.alive || this.held > 0 || ptSpd > 55) {
              onPressDetect(this);
            }
          }
        }

        // HAZARD 2: Spinning Circular Toy Saw
        if (sawblade) {
          const dx = pt.x - sawblade.x;
          const dy = pt.y - sawblade.y;
          const dz = pt.z - sawblade.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < sawblade.r + pt.r + 4) {
            const nx = dx / (dist || 1);
            const ny = dy / (dist || 1);
            const nz = dz / (dist || 1);
            if (!pt.pin) {
              pt.x = sawblade.x + nx * (sawblade.r + pt.r + 6);
              pt.y = sawblade.y + ny * (sawblade.r + pt.r + 6);
              pt.z = Math.max(workbench.topZ + pt.r, sawblade.z + nz * (sawblade.r + pt.r + 6));
              setPointVel3D(pt, nx * 620 - ny * 720, ny * 620 + nx * 720, 480 + Math.random() * 240);
            }
            if (pt.hit <= 0) {
              pt.hit = 0.24;
              audio.playSawHit();
              fx.burstSparks3D(sawblade.x + nx * sawblade.r, sawblade.y + ny * sawblade.r, sawblade.z + 10, 12);
              fx.sprayBlood3D(pt.x, pt.y, pt.z, nx - ny * 0.4, ny + nx * 0.4, 0.7, 14, 450);
              fx.splatFloor(iso, pt.x + rand(-24, 24), pt.y + rand(-24, 24), rand(8, 14), 0, 0);
              fx.addShake(7);
              const nowSec = performance.now() * 0.001;
              if (nowSec - this.lastSawPopupTime > 0.28) {
                this.lastSawPopupTime = nowSec;
                const scr = isoToScreen(iso, sawblade.x, sawblade.y, sawblade.z + 44);
                fx.addImpactPopup(scr.sx + rand(-16, 16), scr.sy + rand(-8, 6), 'BZZZT!', '#ffea00');
              }
              const bone = this.findBoneForPoint(i);
              if (bone) {
                this.sever(bone, iso, fx, audio, onDeath);
              } else {
                this.hurt(55, i === 0 ? 'head' : 'torso', pt, nx, ny, nz, iso, fx, audio, onDeath, {
                  silentSplat: true,
                  noPopup: true,
                });
              }
            }
          }
        }
      }

      if (pt.pin) {
        if (sign && !pt.impaledOn) {
          const hit = sign.collideIsoPoint(pt, iso, dt, 0.4);
          if (hit && hit.impactSpeed > 560 && pt.hit <= 0) {
            this._impact(i, hit.impactSpeed, 0, 0, -1, 'sign', iso, fx, audio, onDeath, hit);
            pt.hit = 0.22;
          }
        }
        continue;
      }

      // Floor (ONLY over the floating isometric workshop slab; outside is the 2.5D void!)
      const overFloor = pt.x >= -2 && pt.x <= roomW + 2 && pt.y >= -2 && pt.y <= roomD + 2;
      if (overFloor && pt.z < pt.r && pt.pz >= -10) {
        const vn = pt.pz - pt.z; // positive when moving downward
        pt.z = pt.r;
        if (vn > 0) {
          pt.pz = pt.z - vn * 0.30;
          this._impact(i, vn / dt, 0, 0, 1, 'floor', iso, fx, audio, onDeath);
        }
        const svx = pt.x - pt.px;
        const svy = pt.y - pt.py;
        pt.px = pt.x - svx * 0.86;
        pt.py = pt.y - svy * 0.86;
        if ((this.bloodiness > 0.35 || pt.bleedTimer > 0) && Math.hypot(svx, svy) > 1.4 && Math.random() < 0.45) {
          fx.smearFloor(iso, pt.x - svx * 1.5, pt.y - svy * 1.5, pt.x, pt.y, pt.r * 0.85, 0.35);
        }
      } else if (pt.z > roomH + 340 - pt.r) {
        const vn = pt.z - pt.pz;
        pt.z = roomH + 340 - pt.r;
        if (vn > 0) {
          pt.pz = pt.z + vn * 0.32;
        }
      }

      // Subtle cutaway slab side deflection so elves falling off front edges tumble past the wooden slab thickness
      if (pt.z < 0 && pt.z > -24) {
        if (pt.px > roomW && pt.x < roomW + pt.r && pt.y >= 0 && pt.y <= roomD) {
          pt.x = roomW + pt.r;
        }
        if (pt.py > roomD && pt.y < roomD + pt.r && pt.x >= 0 && pt.x <= roomW) {
          pt.y = roomD + pt.r;
        }
      }

      // Back-Left wall (x = 0, spans y: 0..roomD, z: -22..wallH) with Breakable Left Window!
      const inLeftWallSpan = pt.y >= -4 && pt.y <= roomD + 4 && pt.z >= -22 && pt.z <= wallH;
      if (inLeftWallSpan && pt.x < pt.r + 4 && pt.px >= -6) {
        const inLeftWin = leftWin &&
          pt.y >= leftWin.a0 + 4 && pt.y <= leftWin.a1 - 4 &&
          pt.z >= leftWin.z0 + 4 && pt.z <= leftWin.z1 - 4;
        const vn = pt.px - pt.x;
        const spdInto = vn / dt;

        if (inLeftWin && (leftWin.broken || spdInto > 280 || this.windowExited === 'left')) {
          if (!leftWin.broken && onWindowBreak) {
            onWindowBreak(leftWin, pt, this);
          }
          if (this.windowExited !== 'left') {
            this.windowExited = 'left';
            // Give the whole elf crisp outward momentum through the shattered pane so limbs don't snag!
            for (const q of P) {
              if (q.pin) continue;
              const qvx = (q.x - q.px) / dt;
              const qvy = (q.y - q.py) / dt;
              const qvz = (q.z - q.pz) / dt;
              setPointVel3D(q, Math.min(qvx, -360), qvy * 0.7, Math.max(qvz, 130));
            }
          }
        } else if (this.windowExited !== 'left') {
          pt.x = pt.r + 4;
          if (vn > 0) {
            pt.px = pt.x - vn * 0.35;
            this._impact(i, spdInto, 1, 0, 0, 'wallLeft', iso, fx, audio, onDeath);
          }
          pt.py = pt.y - (pt.y - pt.py) * 0.90;
          pt.pz = pt.z - (pt.z - pt.pz) * 0.90;
        }
      } else if (inLeftWallSpan && pt.px < -6 && pt.x > -4) {
        // Already behind Back-Left wall: keep behind wall outside window
        const inLeftWin = leftWin &&
          pt.y >= leftWin.a0 + 4 && pt.y <= leftWin.a1 - 4 &&
          pt.z >= leftWin.z0 + 4 && pt.z <= leftWin.z1 - 4;
        if (!inLeftWin || !leftWin.broken) {
          pt.x = -4;
        }
      }

      // Back-Right wall (y = 0, spans x: 0..roomW, z: -22..wallH) with Breakable Right Window!
      const inRightWallSpan = pt.x >= -4 && pt.x <= roomW + 4 && pt.z >= -22 && pt.z <= wallH;
      if (inRightWallSpan && pt.y < pt.r + 4 && pt.py >= -6) {
        const inRightWin = rightWin &&
          pt.x >= rightWin.a0 + 4 && pt.x <= rightWin.a1 - 4 &&
          pt.z >= rightWin.z0 + 4 && pt.z <= rightWin.z1 - 4;
        const vn = pt.py - pt.y;
        const spdInto = vn / dt;

        if (inRightWin && (rightWin.broken || spdInto > 280 || this.windowExited === 'right')) {
          if (!rightWin.broken && onWindowBreak) {
            onWindowBreak(rightWin, pt, this);
          }
          if (this.windowExited !== 'right') {
            this.windowExited = 'right';
            for (const q of P) {
              if (q.pin) continue;
              const qvx = (q.x - q.px) / dt;
              const qvy = (q.y - q.py) / dt;
              const qvz = (q.z - q.pz) / dt;
              setPointVel3D(q, qvx * 0.7, Math.min(qvy, -360), Math.max(qvz, 130));
            }
          }
        } else if (this.windowExited !== 'right') {
          pt.y = pt.r + 4;
          if (vn > 0) {
            pt.py = pt.y - vn * 0.35;
            this._impact(i, spdInto, 0, 1, 0, 'wallRight', iso, fx, audio, onDeath, null, door, doorOpen);
          }
          pt.px = pt.x - (pt.x - pt.px) * 0.90;
          pt.pz = pt.z - (pt.z - pt.pz) * 0.90;
        }
      } else if (inRightWallSpan && pt.py < -6 && pt.y > -4) {
        const inRightWin = rightWin &&
          pt.x >= rightWin.a0 + 4 && pt.x <= rightWin.a1 - 4 &&
          pt.z >= rightWin.z0 + 4 && pt.z <= rightWin.z1 - 4;
        if (!inRightWin || !rightWin.broken) {
          pt.y = -4;
        }
      }

      // Interior furniture collisions (skipped once outside behind back walls!)
      if (!insideBackWalls) continue;

      // Solid 3D Workbench Box collision (land on tabletop OR bounce off front/sides!)
      if (workbench) {
        const wx0 = workbench.x0 - pt.r;
        const wx1 = workbench.x1 + pt.r;
        const wy0 = workbench.y0 - pt.r;
        const wy1 = workbench.y1 + pt.r;
        const wz1 = workbench.topZ + pt.r;
        if (pt.x > wx0 && pt.x < wx1 && pt.y > wy0 && pt.y < wy1 && pt.z < wz1) {
          const penTop = wz1 - pt.z;
          const penLeft = pt.x - wx0;
          const penRight = wx1 - pt.x;
          const penFront = wy1 - pt.y;
          const minPen = Math.min(penTop, penLeft, penRight, penFront);
          if (minPen === penTop && pt.pz >= workbench.topZ - 14) {
            const vn = pt.pz - pt.z;
            pt.z = wz1;
            if (vn > 0) {
              pt.pz = pt.z - vn * 0.28;
              this._impact(i, vn / dt, 0, 0, 1, 'floor', iso, fx, audio, onDeath);
            }
            pt.px = pt.x - (pt.x - pt.px) * 0.84;
            pt.py = pt.y - (pt.y - pt.py) * 0.84;
          } else if (minPen === penFront) {
            const vn = pt.py - pt.y;
            pt.y = wy1;
            if (vn > 0) {
              pt.py = pt.y - vn * 0.35;
              this._impact(i, vn / dt, 0, 1, 0, 'floor', iso, fx, audio, onDeath);
            }
          } else if (minPen === penLeft) {
            const vn = pt.x - pt.px;
            pt.x = wx0;
            if (vn > 0) {
              pt.px = pt.x + vn * 0.35;
              this._impact(i, vn / dt, -1, 0, 0, 'floor', iso, fx, audio, onDeath);
            }
          } else {
            const vn = pt.px - pt.x;
            pt.x = wx1;
            if (vn > 0) {
              pt.px = pt.x - vn * 0.35;
              this._impact(i, vn / dt, 1, 0, 0, 'floor', iso, fx, audio, onDeath);
            }
          }
        }
      }

      // Solid 3D Toy Crusher Press Anvil Bed collision (land cleanly on the iron bed!)
      if (press) {
        const px0 = press.x0 - pt.r * 0.5;
        const px1 = press.x1 + pt.r * 0.5;
        const py0 = press.y0 - pt.r * 0.5;
        const py1 = press.y1 + pt.r * 0.5;
        const pz1 = press.bedZ + pt.r;
        if (pt.x > px0 && pt.x < px1 && pt.y > py0 && pt.y < py1 && pt.z < pz1 && pt.pz >= press.bedZ - 12) {
          const vn = pt.pz - pt.z;
          pt.z = pz1;
          if (vn > 0) {
            pt.pz = pt.z - vn * 0.22;
            this._impact(i, vn / dt, 0, 0, 1, 'floor', iso, fx, audio, onDeath);
          }
          pt.px = pt.x - (pt.x - pt.px) * 0.82;
          pt.py = pt.y - (pt.y - pt.py) * 0.82;
        }
        // Keep squished points pinned down while the ram is clamped closed
        if (pressState === 'holding' && pressRamZ !== undefined) {
          if (pt.x > press.x0 + 4 && pt.x < press.x1 - 4 && pt.y > press.y0 + 4 && pt.y < press.y1 - 4) {
            const maxZ = pressRamZ + 2;
            if (pt.z > maxZ && pt.z < pressRamZ + press.ramH) {
              pt.z = Math.max(press.bedZ + 2, maxZ);
              pt.pz = pt.z;
            }
          }
        }
      }

      // Swinging Countdown Sign collision when airborne!
      if (sign) {
        const hit = sign.collideIsoPoint(pt, iso, dt, 0.40);
        if (hit && hit.impactSpeed > 420) {
          this._impact(i, hit.impactSpeed, 0, 0, -1, 'sign', iso, fx, audio, onDeath, hit);
        }
      }

      // HAZARD 3: Festive Candy-Cane Spikes!
      if (spikes && !pt.impaledOn && (i === 0 || i === 1 || i === 2 || i === 7 || i === 9)) {
        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (speed > 190) {
          for (const sp of spikes) {
            if (Math.hypot(pt.x - sp.x, pt.y - sp.y, pt.z - sp.tipZ) < 22) {
              this.impaleOn(i, sp, iso, fx, audio, onDeath);
              break;
            }
          }
        }
      }
    }
  }

  // ---- Frame-Rate AI, Fire, Bleed-Out, Stand-Up & Animation Update ----
  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso, walkBounds } = env;

    for (const pt of this.p) {
      if (pt.hit > 0) pt.hit -= dt;
      if (pt.bleedTimer > 0) {
        pt.bleedTimer -= dt;
        if (Math.random() < dt * 14) {
          fx.sprayBlood3D(pt.x, pt.y, pt.z, rand(-0.6, 0.6), rand(-0.6, 0.6), rand(0.4, 1.0), 1, rand(110, 220));
        }
      }
    }

    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.dizzyTimer > 0) this.dizzyTimer = Math.max(0, this.dizzyTimer - dt);
    if (this.speechCooldown > 0) this.speechCooldown -= dt;
    if (this.shockTimer > 0) this.shockTimer = Math.max(0, this.shockTimer - dt);
    if (this.shockCooldown > 0) this.shockCooldown = Math.max(0, this.shockCooldown - dt);
    if (this.voidLineCooldown > 0) this.voidLineCooldown -= dt;
    if (this.chimneyCooldown > 0) this.chimneyCooldown = Math.max(0, this.chimneyCooldown - dt);

    // Sliding down the brick chimney shaft -> fiery hearth cannon ejection!
    if (this.inChimney) {
      const fp = env.fireplace;
      this.chimneyTimer -= dt;
      if (fp) {
        if (Math.random() < dt * 26) {
          fx.emitSmoke3D(fp.chimCenterX, fp.chimCenterY, fp.chimTopZ + 4, 1);
        }
        if (Math.random() < dt * 16) {
          fx.emitFlame3D(fp.chimCenterX, fp.chimCenterY, fp.chimTopZ + 2, 1);
        }
        const frac = 1 - clamp(this.chimneyTimer / 0.48, 0, 1);
        const targetZ = fp.chimTopZ - 14 + (fp.centerZ - (fp.chimTopZ - 14)) * frac;
        const hip = this.p[2];
        const dz = targetZ - hip.z;
        for (const pt of this.p) {
          pt.x = pt.px = fp.chimCenterX;
          pt.y = pt.py = fp.chimCenterY;
          pt.z = pt.pz = pt.z + dz;
        }
      }
      if (this.chimneyTimer <= 0) {
        this.inChimney = false;
        this.chimneyCooldown = 1.2;
        if (fp) {
          // Shift entire ragdoll cleanly to the roaring hearth mouth and fire like a flaming cannonball!
          const hip = this.p[2];
          const sx = (fp.x1 + 6) - hip.x;
          const sy = fp.centerY - hip.y;
          const sz = (fp.centerZ + 4) - hip.z;
          for (const pt of this.p) {
            if (pt.pin) continue;
            pt.x += sx; pt.y += sy; pt.z = Math.max(pt.r + 4, pt.z + sz);
            pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
          }
          const launchVx = 560 + rand(0, 190);
          const launchVy = rand(-150, 150);
          const launchVz = 260 + rand(0, 120);
          for (const pt of this.p) {
            if (pt.pin) continue;
            setPointVel3D(pt, launchVx + rand(-50, 50), launchVy + rand(-50, 50), launchVz + rand(-40, 50));
          }

          this.burnAmount = Math.max(this.burnAmount, 0.34);
          this.dizzyTimer = Math.max(this.dizzyTimer, 1.5);
          this.ignite(iso, fx, audio);
          audio.playChimneyBlast();
          fx.emitFlame3D(fp.x1 + 6, fp.centerY, fp.centerZ, 10);
          fx.burstSparks3D(fp.x1 + 8, fp.centerY, fp.centerZ + 6, 14);
          fx.emitSmoke3D(fp.x1 + 8, fp.centerY, fp.centerZ + 10, 5);
          fx.addShake(9);
          const hScr = isoToScreen(iso, fp.x1 + 14, fp.centerY, fp.centerZ + 22);
          fx.addImpactPopup(hScr.sx, hScr.sy - 16, pick(['FOOM!!', 'HO HO HOT!!']), '#ff6b00');
          scares.push({ x: fp.x1 + 24, y: fp.centerY, t: 2.2 });
        }
      }
      return;
    }

    // Electric shock sparks & ozone smoke while convulsing!
    if (this.shockTimer > 0) {
      if (Math.random() < dt * 22) {
        const pt = pick([this.p[0], this.p[1], this.p[2]]);
        fx.burstElectric3D(pt.x, pt.y, pt.z, 2);
      }
      if (Math.random() < dt * 12) {
        fx.emitSmoke3D(this.p[0].x, this.p[0].y, this.p[0].z + 8, 1);
      }
    }

    // Isometric Void dangling & plummeting lifecycle!
    const overFloor = this.isOverFloor(iso);
    if (this.held > 0 && this.alive && (!overFloor || this.p[2].z > iso.wallH + 14)) {
      if (this.voidLineCooldown <= 0) {
        this.voidLineCooldown = rand(1.8, 3.2);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(VOID_HELD_LINES), true, this.p[0]);
        if (Math.random() < 0.45) audio.playScream(1.15);
      }
    }

    if (this.held === 0 && !overFloor && this.p[2].z < -42) {
      this.voidFalling = true;
      if (!this.voidFallAnnounced) {
        this.voidFallAnnounced = true;
        if (this.alive) {
          audio.playVoidFall();
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(VOID_FALL_LINES), true, this.p[0]);
        }
      }
    }

    if (this.held === 0 && this.p[2].z < -390) {
      if (this.alive) {
        this.die(fx, audio, onDeath);
      }
      this.alpha = 0;
      return;
    }

    // Fire burning logic
    if (this.onFire) {
      this.burnAmount = Math.min(1, this.burnAmount + dt * 0.28);
      if (Math.random() < dt * 36) {
        const pt = pick([this.p[0], this.p[1], this.p[2]]);
        fx.emitFlame3D(pt.x, pt.y, pt.z, 1);
      }
      if (Math.random() < dt * 18) {
        fx.emitSmoke3D(this.p[0].x, this.p[0].y, this.p[0].z + 10, 1);
      }
      if (Math.random() < dt * 5 && this.p[2].z < 48) {
        fx.scorchFloor(iso, this.p[2].x, this.p[2].y, rand(12, 22));
      }
      if (this.alive) {
        this.hp -= dt * 34;
        if (this.speechCooldown <= 0 && Math.random() < dt * 1.4) {
          this.speechCooldown = rand(1.4, 2.6);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(FIRE_LINES), true, this.p[0]);
        }
        if (this.hp <= 0) {
          this.die(fx, audio, onDeath);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addImpactPopup(scr.sx, scr.sy - 28, 'CRISPY!', '#ff9e00');
        }
      } else if (this.burnAmount >= 1 && Math.random() < dt * 0.9) {
        this.onFire = false;
      }
    }

    if (this.state === 'walk' || this.state === 'work' || this.state === 'panic') {
      this._updateWalkAI(dt, t, env, scares, grabs, fx, audio);
    } else if (this.state === 'up') {
      this.upT += dt;
      const f = Math.min(1, this.upT / 0.65);
      const k = f * f * (3 - 2 * f);
      this.pose(t);
      for (let i = 0; i < 11; i++) {
        const pt = this.p[i];
        pt.x = pt.px = this.from[i][0] + (this.tp[i][0] - this.from[i][0]) * k;
        pt.y = pt.py = this.from[i][1] + (this.tp[i][1] - this.from[i][1]) * k;
        pt.z = pt.pz = this.from[i][2] + (this.tp[i][2] - this.from[i][2]) * k + Math.sin(f * Math.PI) * 0.06 * this.L;
      }
      if (f >= 1) {
        this.state = (this.fear > 0 || this.onFire) ? 'panic' : 'walk';
      }
    } else {
      // 'rag': check floor settle -> smooth stand-up (only when over the room floor!)
      const hip = this.p[2];
      const sp = Math.hypot(hip.x - hip.px, hip.y - hip.py, hip.z - hip.pz) / SUB;
      if (this.alive && this.bleed === 0 && this.held === 0 && !this.hasImpaledPoint && this.isOverFloor(iso) && hip.z >= 0) {
        if (sp < 75 && hip.z < 0.36 * this.L && this.dizzyTimer < 0.35 && this.shockTimer <= 0) {
          this.settle += dt;
        } else {
          this.settle = 0;
        }
        if (this.settle > 0.95) {
          this.state = 'up';
          this.upT = 0;
          this.from = this.p.slice(0, 11).map((pt) => [pt.x, pt.y, pt.z]);
          this.x = clamp(hip.x, walkBounds.minX, walkBounds.maxX);
          this.y = clamp(hip.y, walkBounds.minY, walkBounds.maxY);
          this.heading = rand(0, Math.PI * 2);
          this.pause = this.fear > 0 || this.onFire ? 0 : rand(0.4, 1.0);
          this.moving = this.pause <= 0;
        }
      }

      // Blood loss bleed-out from severed limbs
      if (this.bleed > 0 && this.alive) {
        this.hp -= 18 * this.bleed * dt;
        if (this.hp <= 0) this.die(fx, audio, onDeath);
      }

      // Directional arterial spurts
      for (const bone of this.s) {
        if (!bone.cut || bone.soft || bone.spurt <= 0) continue;
        bone.spurt -= dt;
        if (Math.random() < dt * 15 * bone.spurt) {
          const a = this.p[bone.a];
          const b = this.p[bone.b];
          fx.sprayBlood3D(a.x, a.y, a.z, a.x - b.x, a.y - b.y, 120, 1, 260);
        }
      }
      for (const st of this.stumps) {
        if (st.t <= 0) continue;
        st.t -= dt;
        if (Math.random() < dt * 17 * st.t) {
          const pt = this.p[st.pi];
          fx.sprayBlood3D(pt.x, pt.y, pt.z, rand(-1, 1), rand(-1, 1), 1.3, 1, 300);
        }
      }

      // Corpse blood pool on floorboards
      if (this.dead) {
        if (this.held === 0) this.deadT += dt;
        if (hip.z < 0.28 * this.L && this.deadT < 5.5 && (this.bloodiness > 0.2 || this.bleed > 0) && (this.poolT -= dt) <= 0) {
          this.poolT = 0.22;
          fx.poolFloor(iso, hip.x + rand(-16, 16), hip.y + rand(-16, 16), 10 + this.deadT * 4.8);
        }
      }
    }

    // Update floppy hat visual spring from projected screen velocity of head
    const hp = this.p[0];
    const nk = this.p[this.s[0].a];
    const sH = isoToScreen(iso, hp.x, hp.y, hp.z);
    const sN = isoToScreen(iso, nk.x, nk.y, nk.z);
    const sPrevH = isoToScreen(iso, hp.px, hp.py, hp.pz);
    const headAng = Math.atan2(sH.sy - sN.sy, sH.sx - sN.sx) + Math.PI * 0.5;
    const hvx = (sH.sx - sPrevH.sx) / SUB;
    const hvy = (sH.sy - sPrevH.sy) / SUB;
    const lvx = hvx * Math.cos(-headAng) - hvy * Math.sin(-headAng);
    const targetSway = clamp(-lvx * 0.0014 - (this.state === 'rag' ? 0.2 : this.dir * 0.48), -1.35, 1.35);
    const hatAcc = (targetSway - this.hatSway) * 58 - this.hatSwayVel * 7.5;
    this.hatSwayVel += hatAcc * dt;
    this.hatSway = clamp(this.hatSway + this.hatSwayVel * dt, -1.55, 1.55);
  }

  _updateWalkAI(dt, t, env, scares, grabs, fx, audio) {
    const { iso, walkBounds, spikeBox, fireplace } = env;

    // Accumulate smooth flee direction away from nearby scares & grabs (never jittering heading every frame!)
    let fleeX = 0;
    let fleeY = 0;
    for (const sc of scares) {
      const dx = this.x - sc.x;
      const dy = this.y - sc.y;
      const d = Math.hypot(dx, dy);
      if (d < 280) {
        this.scare(sc.x, sc.y, iso, fx, audio);
        const w = (280 - d) / 280;
        fleeX += (dx / (d || 1)) * w;
        fleeY += (dy / (d || 1)) * w;
      }
    }
    for (const gr of grabs.values()) {
      const dx = this.x - gr.x;
      const dy = this.y - gr.y;
      const d = Math.hypot(dx, dy);
      if (d < 230) {
        this.scare(gr.x, gr.y, iso, fx, audio);
        const w = (230 - d) / 230;
        fleeX += (dx / (d || 1)) * w;
        fleeY += (dy / (d || 1)) * w;
      }
    }

    let sp = this.speed * (this.hp < 40 ? 0.58 : 1.0);
    if (this.fear > 0 || this.onFire) {
      if (!this.onFire) this.fear = Math.max(0, this.fear - dt);
      this.state = 'panic';
      sp = this.speed * 1.95;
      this.pause = 0;

      // Add smooth wall & hazard avoidance so cornered elves glide along the room edges instead of twitching!
      const margin = 52;
      if (this.x < walkBounds.minX + margin) fleeX += ((walkBounds.minX + margin - this.x) / margin) * 1.6;
      if (this.x > walkBounds.maxX - margin) fleeX -= ((this.x - (walkBounds.maxX - margin)) / margin) * 1.6;
      if (this.y < walkBounds.minY + margin) fleeY += ((walkBounds.minY + margin - this.y) / margin) * 1.6;
      if (this.y > walkBounds.maxY - margin) fleeY -= ((this.y - (walkBounds.maxY - margin)) / margin) * 1.6;

      if (Math.hypot(fleeX, fleeY) > 0.08) {
        const targetHeading = Math.atan2(fleeY, fleeX);
        const diff = Math.atan2(Math.sin(targetHeading - this.heading), Math.cos(targetHeading - this.heading));
        this.heading += diff * Math.min(1, dt * 6.5);
      }
    } else {
      if (this.state === 'panic') {
        this.state = 'walk';
        this.stateTimer = rand(1.8, 4.0);
      }
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        if (this.state === 'walk' && Math.random() < 0.36) {
          this.state = 'work';
          this.stateTimer = rand(1.6, 3.2);
          if (!this.prop && Math.random() < 0.65) this.prop = 'hammer';
        } else {
          this.state = 'walk';
          this.stateTimer = rand(2.2, 4.8);
          this.heading += rand(-1.6, 1.6);
        }
      }
      if (this.state === 'walk') {
        if (this.pause > 0) {
          this.pause -= dt;
          if (this.pause <= 0) this.heading += rand(-1.4, 1.4);
        } else if (Math.random() < dt * 0.16) {
          this.pause = rand(0.5, 1.8);
        }
      }
      if (this.speechCooldown <= 0 && Math.random() < dt * 0.25) {
        this.speechCooldown = rand(5.0, 10.5);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(CHEERFUL_LINES), false, this.p[0]);
      }
    }

    this.moving = this.state !== 'work' && this.pause <= 0;
    if (this.moving) {
      let nx = this.x + Math.cos(this.heading) * sp * dt;
      let ny = this.y + Math.sin(this.heading) * sp * dt;

      // Gently bounce off corridor bounds without locking up in corners
      if (nx < walkBounds.minX) {
        nx = walkBounds.minX;
        this.heading = Math.atan2(Math.sin(this.heading), Math.abs(Math.cos(this.heading)));
      } else if (nx > walkBounds.maxX) {
        nx = walkBounds.maxX;
        this.heading = Math.atan2(Math.sin(this.heading), -Math.abs(Math.cos(this.heading)));
      }
      if (ny < walkBounds.minY) {
        ny = walkBounds.minY;
        this.heading = Math.atan2(Math.abs(Math.sin(this.heading)), Math.cos(this.heading));
      } else if (ny > walkBounds.maxY) {
        ny = walkBounds.maxY;
        this.heading = Math.atan2(-Math.abs(Math.sin(this.heading)), Math.cos(this.heading));
      }

      // Steer smoothly around the spike planter, fireplace & toy crusher press!
      const { press } = env;
      const inSpikes = nx > spikeBox.x0 - 24 && nx < spikeBox.x1 + 24 && ny > spikeBox.y0 - 24 && ny < spikeBox.y1 + 24;
      const inFire = nx < fireplace.x1 + 28 && ny > fireplace.y0 - 22 && ny < fireplace.y1 + 22;
      const inPress = press && nx > press.x0 - 24 && nx < press.x1 + 24 && ny > press.y0 - 24 && ny < press.y1 + 24;
      if (inSpikes || inFire || inPress) {
        const obsX = inSpikes
          ? (spikeBox.x0 + spikeBox.x1) * 0.5
          : inPress
            ? press.centerX
            : fireplace.x0;
        const obsY = inSpikes
          ? (spikeBox.y0 + spikeBox.y1) * 0.5
          : inPress
            ? press.centerY
            : (fireplace.y0 + fireplace.y1) * 0.5;
        this.heading = Math.atan2(this.y - obsY, this.x - obsX);
      } else {
        this.x = nx;
        this.y = ny;
        this.phase += (sp * dt) / (0.092 * this.L);
      }
    }

    this.pose(t);
    for (let i = 0; i < 11; i++) {
      const pt = this.p[i];
      pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
      pt.x = this.tp[i][0]; pt.y = this.tp[i][1]; pt.z = this.tp[i][2];
    }

    if (this.hp < 40 && Math.random() < dt * 2.5) {
      fx.sprayBlood3D(this.p[0].x, this.p[0].y, this.p[0].z, 0, 0, -1, 1, 60);
    }
  }

  // ---- Storybook Isometric Cartoon Rendering ----
  render(ctx, iso, time) {
    const s = this.scale;
    const S = this.s;
    const P = this.p;
    const burn = this.burnAmount;
    const hip = P[2];
    const overFloor = this.isOverFloor(iso);
    const shocking = this.shockTimer > 0;
    const xray = shocking && Math.floor(time * 22) % 2 === 0;

    // Project every ragdoll point once for crisp 2D drawing (with electric jitter when shocked!)
    const scr = P.map((pt) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      if (shocking) {
        sp.sx += (Math.random() - 0.5) * 5.2;
        sp.sy += (Math.random() - 0.5) * 4.4;
      }
      return sp;
    });

    // Receding fade & slight perspective shrink when plunging deep into the isometric void
    let voidAlpha = 1;
    let voidScale = 1;
    if (!overFloor && hip.z < -60) {
      voidScale = clamp(1 + (hip.z + 60) / 560, 0.45, 1);
      voidAlpha = clamp(1 + (hip.z + 210) / 185, 0, 1);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, this.alpha * voidAlpha);

    if (voidScale < 0.995) {
      const c = scr[2];
      ctx.translate(c.sx, c.sy);
      ctx.scale(voidScale, voidScale);
      ctx.translate(-c.sx, -c.sy);
    }

    // Classic Cartoon X-Ray Skeleton Electrocution Flash!
    if (xray) {
      const c = scr[2];
      const aura = ctx.createRadialGradient(c.sx, c.sy - 14 * s, 6, c.sx, c.sy - 14 * s, 54 * s);
      aura.addColorStop(0, 'rgba(94, 242, 255, 0.85)');
      aura.addColorStop(0.6, 'rgba(56, 217, 255, 0.35)');
      aura.addColorStop(1, 'rgba(56, 217, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(c.sx, c.sy - 14 * s, 54 * s, 0, Math.PI * 2);
      ctx.fill();

      // Dark electric silhouette + glowing white skeleton bones
      const drawXrayBone = (bone, w) => {
        const a = scr[bone.a];
        const b = scr[bone.b];
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#0d1b2a';
        ctx.lineWidth = w + 6;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        ctx.strokeStyle = '#f2ffff';
        ctx.lineWidth = Math.max(2.6, w * 0.46);
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      };
      for (const bone of S) {
        if (bone.soft) continue;
        drawXrayBone(bone, bone.kind === 'waist' ? 16 * s : 6.5 * s);
      }

      // White ribcage on torso
      const bottom = scr[S[1].a];
      const top = scr[S[1].b];
      const torsoAng = Math.atan2(bottom.sy - top.sy, bottom.sx - top.sx) - Math.PI * 0.5;
      const torsoLen = Math.hypot(bottom.sx - top.sx, bottom.sy - top.sy);
      ctx.save();
      ctx.translate(top.sx, top.sy);
      ctx.rotate(torsoAng);
      ctx.fillStyle = '#0d1b2a';
      ctx.beginPath();
      ctx.roundRect(-12 * s, -1 * s, 24 * s, torsoLen + 3 * s, 6 * s);
      ctx.fill();
      ctx.strokeStyle = '#f2ffff';
      ctx.lineWidth = 2.6 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 1 * s); ctx.lineTo(0, torsoLen);
      for (const frac of [0.24, 0.48, 0.72]) {
        const ry = torsoLen * frac;
        ctx.moveTo(-7.5 * s, ry); ctx.quadraticCurveTo(0, ry - 2.2 * s, 7.5 * s, ry);
      }
      ctx.stroke();
      ctx.restore();

      // Cartoon skull with pointy ear halo & gritted teeth!
      const hp = scr[0];
      const nk = scr[S[0].a];
      const headAng = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;
      ctx.save();
      ctx.translate(hp.sx, hp.sy);
      ctx.rotate(headAng);
      ctx.fillStyle = '#0d1b2a';
      ctx.strokeStyle = '#5ef2ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 15.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f2ffff';
      ctx.beginPath(); ctx.arc(0, -1 * s, 11.2 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-6.5 * s, 5 * s, 13 * s, 6.5 * s);
      // Hollow skull eye sockets
      ctx.fillStyle = '#0d1b2a';
      ctx.beginPath();
      ctx.arc(-4.2 * s, -1.5 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.arc(4.2 * s, -1.5 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.fill();
      // Gritted teeth lines
      ctx.strokeStyle = '#0d1b2a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-5.5 * s, 8.2 * s); ctx.lineTo(5.5 * s, 8.2 * s);
      for (const tx of [-3, 0, 3]) {
        ctx.moveTo(tx * s, 5.5 * s); ctx.lineTo(tx * s, 11 * s);
      }
      ctx.stroke();
      ctx.restore();

      this._drawElectricArcs(ctx, scr, s);
      ctx.restore();
      return;
    }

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

    // True Isometric Grounding Shadow directly below hip on floor (ONLY when over the floorboards!)
    if (overFloor && hip.z >= -8) {
      const shadowPos = isoToScreen(iso, hip.x, hip.y, 0);
      const hgt = clamp(1 - hip.z / 320, 0.20, 1);
      ctx.fillStyle = `rgba(38, 20, 12, ${0.28 * hgt})`;
      ctx.beginPath();
      ctx.ellipse(shadowPos.sx, shadowPos.sy, 22 * s * hgt, 10.5 * s * hgt, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawStump = (idx, r = 5.2 * s) => {
      const sp = scr[idx];
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.fillStyle = BLOOD_DARK;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e6';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };

    const drawBoneSeg = (bone, width, color, striped = false) => {
      const a = scr[bone.a];
      const b = scr[bone.b];
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
      const len = Math.hypot(b.sx - a.sx, b.sy - a.sy);

      ctx.save();
      ctx.translate(a.sx, a.sy);
      ctx.rotate(ang);

      ctx.lineCap = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = width + 5.0;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();

      if (striped && len > 6) {
        ctx.strokeStyle = stripeCol;
        ctx.lineWidth = width * 0.86;
        ctx.lineCap = 'butt';
        const step = 6.0 * s;
        for (let x = 2.5 * s; x < len - 2 * s; x += step * 2) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(Math.min(len - 1, x + step), 0);
          ctx.stroke();
        }
      }
      ctx.restore();

      if (bone.cut) drawStump(bone.a, width * 0.65);
    };

    const drawShoe = (shinBone) => {
      const knee = scr[shinBone.a];
      const foot = scr[shinBone.b];
      const ang = Math.atan2(foot.sy - knee.sy, foot.sx - knee.sx) - Math.PI * 0.5;
      ctx.save();
      ctx.translate(foot.sx, foot.sy);
      ctx.rotate(ang);
      ctx.scale(this.dir, 1);

      ctx.fillStyle = shoeCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-6 * s, -4 * s);
      ctx.lineTo(8 * s, -3 * s);
      ctx.quadraticCurveTo(14.5 * s, -3 * s, 13.5 * s, -8.5 * s);
      ctx.quadraticCurveTo(10.5 * s, -5.5 * s, 8.5 * s, 4 * s);
      ctx.lineTo(-6.5 * s, 4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = shadeColor('#f4c542');
      ctx.beginPath(); ctx.arc(13.5 * s, -8.5 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    };

    const drawHand = (idx) => {
      const sp = scr[idx];
      ctx.fillStyle = skinCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.beginPath(); ctx.arc(sp.sx, sp.sy, 4.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };

    // Depth-order left vs right limbs based on actual 3D isometric depth!
    const lLegDepth = P[8].x + P[8].y;
    const rLegDepth = P[10].x + P[10].y;
    const lArmDepth = P[4].x + P[4].y;
    const rArmDepth = P[6].x + P[6].y;

    const drawLeftLeg = () => { drawBoneSeg(S[6], 7.0 * s, pantsCol, true); drawBoneSeg(S[7], 6.4 * s, pantsCol, true); drawShoe(S[7]); };
    const drawRightLeg = () => { drawBoneSeg(S[8], 7.0 * s, pantsCol, true); drawBoneSeg(S[9], 6.4 * s, pantsCol, true); drawShoe(S[9]); };
    const drawLeftArm = () => { drawBoneSeg(S[2], 6.5 * s, tunicCol, false); drawBoneSeg(S[3], 5.8 * s, tunicCol, false); drawHand(S[3].b); };
    const drawRightArm = () => {
      drawBoneSeg(S[4], 6.5 * s, tunicCol, false);
      drawBoneSeg(S[5], 5.8 * s, tunicCol, false);
      drawHand(S[5].b);

      if (this.prop === 'hammer' && !S[4].cut && !S[5].cut) {
        const rh = scr[6], re = scr[5];
        ctx.save();
        ctx.translate(rh.sx, rh.sy);
        ctx.rotate(Math.atan2(rh.sy - re.sy, rh.sx - re.sx) - 0.5 * this.dir);
        ctx.fillStyle = '#b97b45'; ctx.strokeStyle = INK; ctx.lineWidth = 2.1;
        ctx.fillRect(-2 * s, -15 * s, 4 * s, 17 * s); ctx.strokeRect(-2 * s, -15 * s, 4 * s, 17 * s);
        ctx.fillStyle = '#d9382e';
        ctx.beginPath(); ctx.roundRect(-7.5 * s, -21 * s, 15 * s, 7.5 * s, 3); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'gift' && !S[4].cut && !S[5].cut) {
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 - 4 * s;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.fillStyle = this.giftColor; ctx.strokeStyle = INK; ctx.lineWidth = 2.3;
        ctx.beginPath(); ctx.roundRect(-9.5 * s, -9.5 * s, 19 * s, 17 * s, 3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffe066';
        ctx.fillRect(-2.5 * s, -9.5 * s, 5 * s, 17 * s);
        ctx.fillRect(-9.5 * s, -3 * s, 19 * s, 4.2 * s);
        ctx.restore();
      }
    };

    // Draw back-most arm & legs
    if (lArmDepth < rArmDepth) drawLeftArm(); else drawRightArm();
    if (lLegDepth < rLegDepth) { drawLeftLeg(); drawRightLeg(); } else { drawRightLeg(); drawLeftLeg(); }

    // Torso
    {
      const bottom = scr[S[1].a];
      const top = scr[S[1].b];
      const torsoAng = Math.atan2(bottom.sy - top.sy, bottom.sx - top.sx) - Math.PI * 0.5;
      const torsoLen = Math.hypot(bottom.sx - top.sx, bottom.sy - top.sy);

      ctx.save();
      ctx.translate(top.sx, top.sy);
      ctx.rotate(torsoAng);

      ctx.fillStyle = tunicCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.9;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-9.5 * s, -2 * s);
      ctx.lineTo(9.5 * s, -2 * s);
      ctx.lineTo(14 * s, torsoLen + (S[1].cut ? 0 : 4.5 * s));
      ctx.lineTo(-14 * s, torsoLen + (S[1].cut ? 0 : 4.5 * s));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const beltY = torsoLen * 0.68;
      ctx.fillStyle = '#2d1b14';
      ctx.fillRect(-12.5 * s, beltY - 2.8 * s, 25 * s, 6 * s);
      ctx.fillStyle = shadeColor('#f4c542');
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.fillRect(-4.2 * s, beltY - 3.8 * s, 8.4 * s, 8 * s);
      ctx.strokeRect(-4.2 * s, beltY - 3.8 * s, 8.4 * s, 8 * s);

      ctx.fillStyle = trimCol;
      ctx.beginPath();
      ctx.moveTo(-10.5 * s, -1 * s);
      ctx.lineTo(-5.5 * s, 7.5 * s);
      ctx.lineTo(0, 2 * s);
      ctx.lineTo(5.5 * s, 7.5 * s);
      ctx.lineTo(10.5 * s, -1 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(185, 14, 20, 0.82)';
      for (const g of this.gore) {
        if (g.part !== 'torso') continue;
        ctx.beginPath();
        ctx.arc(g.v * 7 * s, torsoLen * (0.5 + g.u * 0.34), g.r * 4.5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (S[1].cut) drawStump(S[1].a, 6.2 * s);
    }

    for (const st of this.stumps) drawStump(st.pi, 5.2 * s);

    // Draw front-most arm
    if (lArmDepth < rArmDepth) drawRightArm(); else drawLeftArm();

    // Head, pointy elf ears, hair bangs, expressive face & bouncy floppy hat
    const hp = scr[0];
    const nk = scr[S[0].a];
    if (S[0].cut) drawStump(S[0].a, 5.0 * s);
    const headAng = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(headAng);

    // Pointy elf ears
    ctx.fillStyle = skinCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 11.5 * s, -2 * s);
      ctx.lineTo(dir * 21 * s, -6.5 * s);
      ctx.lineTo(dir * 12.5 * s, 4.5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Round storybook head
    ctx.fillStyle = this.hurtFlash > 0 ? '#ffb5b5' : skinCol;
    ctx.beginPath(); ctx.arc(0, 0, 14.2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Hair bangs
    ctx.fillStyle = shadeColor(this.hair);
    ctx.beginPath();
    ctx.arc(0, -3 * s, 13.5 * s, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(4 * s, -5 * s, 0, -8.5 * s);
    ctx.quadraticCurveTo(-5 * s, -5 * s, -12.5 * s, -6.5 * s);
    ctx.fill();

    // Rosy cheeks
    if (this.alive && burn < 0.5) {
      ctx.fillStyle = 'rgba(240, 98, 114, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-7.2 * s, 4 * s, 3 * s, 2 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(7.2 * s, 4 * s, 3 * s, 2 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local gore smudges on face
    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath();
      ctx.arc(g.u * 8 * s, g.v * 7 * s + 2 * s, g.r * 3.6 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expressions
    const eyeShift = (this.state === 'walk' || this.state === 'work' || this.state === 'panic') ? this.dir * 1.8 * s : 0;
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;
    if (!this.alive) {
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK;
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.6 * s, -2.8 * s); ctx.lineTo(ex + 2.6 * s, 2.4 * s);
        ctx.moveTo(ex + 2.6 * s, -2.8 * s); ctx.lineTo(ex - 2.6 * s, 2.4 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#5c1216';
      ctx.beginPath(); ctx.ellipse(eyeShift, 7 * s, 4.3 * s, 2.8 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6b81'; ctx.strokeStyle = INK; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.ellipse(eyeShift + 2 * s, 9.6 * s, 2.8 * s, 4 * s, 0.25, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (isScared) {
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.arc(ex, -0.8 * s, 4 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex + Math.sin(time * 42 + this.id) * 0.9, -0.8 * s, 1.4 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#6e1418'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.ellipse(eyeShift, 7 * s, 4 * s, 4.8 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (this.dizzyTimer > 0 || this.state === 'rag') {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
      for (const sd of [-1, 1]) {
        const ex = sd * 5 * s + eyeShift;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2.2 * s, -2.6 * s);
        ctx.lineTo(ex - sd * 1.7 * s, -0.5 * s);
        ctx.lineTo(ex + sd * 2.2 * s, 1.7 * s);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4 * s + eyeShift, 7 * s);
      ctx.quadraticCurveTo(eyeShift, 4.5 * s, 4 * s + eyeShift, 7 * s);
      ctx.stroke();
    } else if (this.hp < 40) {
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex, -0.6 * s, 2.2 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = INK; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(eyeShift, 10 * s, 4 * s, 1.2 * Math.PI, 1.8 * Math.PI); ctx.stroke();
    } else {
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex, -0.6 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ex - 0.8 * s, -1.5 * s, 0.95 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(eyeShift, 3.6 * s, 4.3 * s, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }

    // Floppy pointy hat cone
    const tipX = this.hatSway * 16 * s;
    const tipY = -(33.5 - Math.abs(this.hatSway) * 6.5) * s;
    ctx.fillStyle = hatCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.7; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-13 * s, -11 * s);
    ctx.quadraticCurveTo(tipX * 0.35, -30 * s, tipX, tipY);
    ctx.quadraticCurveTo(tipX * 0.55 + 7.5 * s, -19 * s, 13 * s, -11 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fluffy white brim & pom-pom
    ctx.fillStyle = shadeColor('#fff8eb'); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(-14.5 * s, -14.5 * s, 29 * s, 7.2 * s, 4 * s); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 2.3;
    ctx.beginPath(); ctx.arc(tipX, tipY, 5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.restore();

    // Dizzy stars
    if (this.alive && this.dizzyTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 5.2 + (i * Math.PI * 2) / 3;
        const sx = hp.sx + Math.cos(a) * 17 * s;
        const sy = hp.sy - 23 * s + Math.sin(a) * 5 * s;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const sa = (k * 4 * Math.PI) / 5 - Math.PI * 0.5;
          const px = Math.cos(sa) * 4.3;
          const py = Math.sin(sa) * 4.3;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }

    // Crackling lightning arcs around the elf during electric shock!
    if (shocking) {
      this._drawElectricArcs(ctx, scr, s);
    }

    ctx.restore();
  }

  _drawElectricArcs(ctx, scr, s) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pairs = [[0, 4], [0, 6], [2, 8], [2, 10]];
    for (let k = 0; k < 3; k++) {
      const [ia, ib] = pairs[(k + Math.floor(Math.random() * pairs.length)) % pairs.length];
      const a = scr[ia];
      const b = scr[ib];
      if (!a || !b) continue;
      if (Math.hypot(b.sx - a.sx, b.sy - a.sy) > 95 * s) continue;
      ctx.beginPath();
      ctx.moveTo(a.sx + rand(-10, 10) * s, a.sy + rand(-10, 10) * s);
      for (let st = 1; st < 4; st++) {
        const f = st / 4;
        ctx.lineTo(
          a.sx + (b.sx - a.sx) * f + rand(-14, 14) * s,
          a.sy + (b.sy - a.sy) * f + rand(-14, 14) * s
        );
      }
      ctx.lineTo(b.sx + rand(-10, 10) * s, b.sy + rand(-10, 10) * s);
      ctx.strokeStyle = k % 2 === 0 ? '#5ef2ff' : '#ffe866';
      ctx.lineWidth = 4.2;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.9;
      ctx.globalAlpha = 0.95;
      ctx.stroke();
    }
    ctx.restore();
  }
}
