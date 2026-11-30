// Shared 120 Hz 2.5D Isometric Verlet Ragdoll Actor base class:
// Handles 3D Verlet integration, constraint relaxation, strain tearing, limb severing,
// fire/electric/impale/crush damage, void falling, room wall/floor/window collisions,
// and delegates scene-specific furniture & hazards to the active scene.

import {
  SUB,
  GRAVITY,
  MAX_STEP_VEL,
  clamp,
  isoToScreen,
  setPointVel3D,
} from '../physics.js';

export const INK = '#2a1710';
export const BLOOD_DARK = '#8c0a12';

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function rand(min, max) {
  return min + Math.random() * (max - min);
}

export function angleDiff(target, current) {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

// Push a floor coordinate (x, y) cleanly outside all solid scene obstacles and inside room bounds
export function resolveFloorPoint(x, y, walkBounds, obstacles, pad = 12) {
  let rx = clamp(x, walkBounds.minX, walkBounds.maxX);
  let ry = clamp(y, walkBounds.minY, walkBounds.maxY);
  if (!obstacles) return { x: rx, y: ry };

  for (let pass = 0; pass < 2; pass++) {
    for (const obs of obstacles) {
      if (obs.kind === 'circle') {
        const dx = rx - obs.x;
        const dy = ry - obs.y;
        const minD = obs.r + pad;
        const d = Math.hypot(dx, dy);
        if (d < minD) {
          const ang = d > 1e-4 ? Math.atan2(dy, dx) : Math.PI * 0.25;
          let candX = obs.x + Math.cos(ang) * minD;
          let candY = obs.y + Math.sin(ang) * minD;
          if (candX < walkBounds.minX || candX > walkBounds.maxX || candY < walkBounds.minY || candY > walkBounds.maxY) {
            const openAng = Math.atan2(260 - obs.y, 260 - obs.x);
            candX = obs.x + Math.cos(openAng) * minD;
            candY = obs.y + Math.sin(openAng) * minD;
          }
          rx = candX;
          ry = candY;
        }
      } else {
        const x0 = obs.x0 - pad;
        const x1 = obs.x1 + pad;
        const y0 = obs.y0 - pad;
        const y1 = obs.y1 + pad;
        if (rx > x0 && rx < x1 && ry > y0 && ry < y1) {
          const dL = x0 >= walkBounds.minX ? (rx - x0) : Infinity;
          const dR = x1 <= walkBounds.maxX ? (x1 - rx) : Infinity;
          const dT = y0 >= walkBounds.minY ? (ry - y0) : Infinity;
          const dB = y1 <= walkBounds.maxY ? (y1 - ry) : Infinity;
          const m = Math.min(dL, dR, dT, dB);
          if (m === dL) rx = x0;
          else if (m === dR) rx = x1;
          else if (m === dT) ry = y0;
          else if (m === dB) ry = y1;
        }
      }
    }
    rx = clamp(rx, walkBounds.minX, walkBounds.maxX);
    ry = clamp(ry, walkBounds.minY, walkBounds.maxY);
  }
  return { x: rx, y: ry };
}

const DEFAULT_LINES = {
  grab: ['HEY!!', 'PUT ME DOWN!', 'NOOO!'],
  fire: ['HOT!!', 'FIRE!!', 'AAAHH!!'],
  chimney: ['HO HO NOOO!!', 'TOO TIGHT!!', 'SOOT!!', 'NOT SANTA!!'],
  shock: ['BZZZT!!', '1000 VOLTS!', 'ZAAAP!!'],
  voidHeld: ['NOT THE VOID!!', 'SO HIGH!!', "DON'T DROP ME!"],
  voidFall: ['WAAAAAAH!!', 'BYEEEE!!', 'NOOOOOO!!'],
  splat: ['SPLAT!', 'CRUNCH!', 'BONK!', 'WHAM!', 'OUCH!', 'THWACK!'],
};

let nextActorId = 1;

export class RagdollActor {
  constructor(x, y, opts = {}) {
    this.id = nextActorId++;
    this.species = opts.species ?? 'actor';
    // Cookies and wooden soldiers shed crumbs or splinters instead of blood.
    this.bloodless = Boolean(opts.bloodless);
    this.mass = opts.mass ?? 1.0;
    this.scale = opts.scale ?? 1.0;
    this.L = opts.L ?? 94 * this.scale;

    // 2D floor position & heading in isometric room coordinates
    this.x = x;
    this.y = y;
    this.heading = opts.heading ?? rand(0, Math.PI * 2);
    this.dir = Math.cos(this.heading) - Math.sin(this.heading) >= 0 ? 1 : -1;
    this.phase = rand(0, Math.PI * 2);
    this.speed = opts.speed ?? rand(56, 78);

    // State machine: 'walk' | 'work' | 'panic' | 'hide' | 'rag' | 'up'
    this.state = opts.spawnDrop ? 'rag' : 'walk';
    this.stateTimer = rand(1.6, 4.4);
    this.pause = 0;
    this.moving = true;
    this.fear = 0;
    this.settle = 0;
    this.upT = 0;
    this.from = null;
    this.speechCooldown = rand(1.4, 4.8);
    this.prop = null;

    // Health, gore, fire, impalement & lifecycle
    this.maxHp = opts.maxHp ?? 100;
    this.hp = this.maxHp;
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
    this.inOven = false;
    this.inCannon = false;
    // Set by the scene while the hip is down inside an open container (trough, vat, bin)
    this.basin = null;
    this.basinRim = 0;
    this.inBasinT = 0;
    this.ovenTimer = 0;
    this.ovenCooldown = 0;
    this.mixerCooldown = 0;
    this.rollerCooldown = 0;
    this.cocoaCooldown = 0;
    this.flourCooldown = 0;
    this.bakedHard = false;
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
    this.hayCooldown = 0;
    this.waterCooldown = 0;

    // 3D Ragdoll points & bones (initialized via _initSkeleton)
    this.basePointCount = 0;
    this.p = [];
    this.tp = [];
    this.s = [];
    this.soft = null;
    this.stumps = [];
    this.gore = [];
  }

  _initSkeleton(bones, radii, softSpec, opts = {}) {
    this.basePointCount = radii.length;
    this.p = [];
    this.tp = [];
    this.s = [];
    for (let i = 0; i < radii.length; i++) {
      this.p.push({
        x: 0,
        y: 0,
        z: 0,
        px: 0,
        py: 0,
        pz: 0,
        r: radii[i] * this.L,
        hit: 0,
        pin: false,
        impaledOn: null,
        bleedTimer: 0,
        shock: 0,
        shockCd: 0,
        fire: false,
        fireT: 0,
      });
      this.tp.push([0, 0, 0]);
    }
    for (const [a, b, len, kind] of bones) {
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
    if (softSpec) {
      this.soft = {
        a: softSpec.a,
        b: softSpec.b,
        len: softSpec.len * this.L,
        stiff: softSpec.stiff ?? 0.12,
        kind: null,
        cut: false,
        soft: true,
        strain: 0,
        spurt: 0,
      };
      this.s.push(this.soft);
    }

    this.pose(0);
    const zOffset = opts.zOffset ?? 0;
    for (let i = 0; i < this.basePointCount; i++) {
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
  get coreIndices() { return [0, 1, 2]; }
  get centerX() { return (this.p[1].x + this.p[2].x) * 0.5; }
  get centerY() { return (this.p[1].y + this.p[2].y) * 0.5; }
  get centerZ() { return (this.p[1].z + this.p[2].z) * 0.5; }
  get isoDepth() { return this.p[2].x + this.p[2].y; }

  getHeadTopPad() {
    return 22 * this.scale;
  }

  getSettleMaxZ() {
    return 0.36 * this.L;
  }

  getBowlingReach() {
    return 0.42 * this.L;
  }

  isVitalBone(bone) {
    return bone.kind === 'neck' || bone.kind === 'waist';
  }

  isVitalImpalePoint(ptIndex) {
    return ptIndex === 0 || ptIndex === 1 || ptIndex === 2;
  }

  isImpaleEligiblePoint(ptIndex) {
    return ptIndex === 0 || ptIndex === 1 || ptIndex === 2 || ptIndex === 7 || ptIndex === 9;
  }

  getLines(category) {
    return DEFAULT_LINES[category] || DEFAULT_LINES.splat;
  }

  getElectricArcPairs() {
    return [[0, 4], [0, 6], [2, 8], [2, 10]];
  }

  // Floor mark left by a hard landing when the actor is bloodless.
  getCrumbSplatColor() {
    return this.palette?.icing || '#fffaf2';
  }

  // Every point still physically joined to ptIndex. A severed bone keeps its far half tied to
  // the new stump point, so a torn-off head or limb forms its own piece, separate from the body.
  _pieceOf(ptIndex) {
    // Pieces only change when something is severed, so cache them until the next cut.
    if (this._pieceCacheCuts !== this.bleed || !this._pieceCache) {
      this._pieceCache = new Map();
      this._pieceCacheCuts = this.bleed;
    }
    const cached = this._pieceCache.get(ptIndex);
    if (cached) return cached;
    const seen = new Set([ptIndex]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const bone of this.s) {
        if (bone.soft) continue;
        const hasA = seen.has(bone.a);
        if (hasA === seen.has(bone.b)) continue;
        seen.add(hasA ? bone.b : bone.a);
        changed = true;
      }
    }
    for (const i of seen) this._pieceCache.set(i, seen);
    return seen;
  }

  // True when ptIndex sits on a torn-off part rather than the main body.
  isLoosePoint(ptIndex) {
    return !this._pieceOf(ptIndex).has(2);
  }

  canShockPoint(ptIndex) {
    const pt = this.p[ptIndex];
    return !!pt && !(pt.shockCd > 0);
  }

  // Per-point "is being electrocuted" flags for rendering, or null when nothing is.
  _shockFlags() {
    let any = false;
    const flags = this.p.map((pt) => {
      const on = pt.shock > 0;
      if (on) any = true;
      return on;
    });
    return any ? flags : null;
  }

  _shockCentre(scr, flags) {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < scr.length; i++) {
      if (!flags[i]) continue;
      sx += scr[i].sx;
      sy += scr[i].sy;
      n++;
    }
    return n ? { sx: sx / n, sy: sy / n } : scr[2];
  }

  playGrabSfx(audio) {
    audio.playGrab();
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playScream(panicLevel);
  }

  getTearStretchFactor() {
    return 1.62;
  }

  getSeverWord(bone) {
    const isAntler = bone.kind === 'lAntler' || bone.kind === 'rAntler';
    return isAntler ? 'SNAP!' : (bone.kind === 'neck' ? 'POP!' : 'RIP!');
  }

  playTearSfx(audio) {
    audio.playTear();
  }

  emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx) {
    const count = Math.round((4 + intensity * 12) * Math.min(1.4, 0.8 + this.mass * 0.2));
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
  }

  emitSeverParticles(a, b, popX, popY, isAntler, iso, fx) {
    fx.sprayBlood3D(a.x, a.y, a.z, a.x - b.x, a.y - b.y, 120, isAntler ? 12 : 22, 420);
    fx.splatFloor(iso, a.x, a.y, rand(10, 16), popX * 0.4, popY * 0.4);
  }

  emitStumpParticle(pt, dx, dy, fx) {
    fx.sprayBlood3D(pt.x, pt.y, pt.z, dx, dy, 120, 1, 280);
  }

  enterChimney(fireplace, iso, fx, audio, onChimneyRumble = null) {
    if (this.inChimney) return;
    this.inChimney = true;
    this.chimneyTimer = 0.48;
    this.state = 'rag';
    this.prop = null;
    this._clearTasks();
    if (onChimneyRumble) onChimneyRumble(0.55);

    audio.playChimneyDrop();
    fx.emitSmoke3D(fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 4, 6);
    fx.emitDust3D(fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 2, 6, '#3a302b');
    fx.addShake(4);

    const topScr = isoToScreen(iso, fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ + 14);
    fx.addImpactPopup(topScr.sx, topScr.sy - 14, 'FWOOMP!', '#ff9e00');
    if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      fx.addSpeechPopup(topScr.sx, topScr.sy - 42, pick(this.getLines('chimney')), true, null);
      this.playScreamSfx(audio, 1.15);
    }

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

  _stepInChimney(dt, env, scares, fx, audio) {
    const { iso } = env;
    const fp = env.fireplace;
    this.chimneyTimer -= dt;
    if (fp) {
      if (Math.random() < dt * 26) fx.emitSmoke3D(fp.chimCenterX, fp.chimCenterY, fp.chimTopZ + 4, 1);
      if (Math.random() < dt * 16) fx.emitFlame3D(fp.chimCenterX, fp.chimCenterY, fp.chimTopZ + 2, 1);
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
  }

  enterOven(oven, iso, fx, audio, onOvenStart = null) {
    if (this.inOven) return;
    this.inOven = true;
    this.ovenTimer = 0.85;
    this.state = 'rag';
    this.prop = null;
    this._clearTasks();
    if (onOvenStart) onOvenStart(0.95);

    audio.playOvenSlam();
    fx.emitSmoke3D(oven.mouthX, oven.mouthY, oven.mouthZ + 8, 6);
    fx.emitFlame3D(oven.mouthX, oven.mouthY, oven.mouthZ + 4, 6);
    fx.addShake(5);

    const scr = isoToScreen(iso, oven.mouthX, oven.mouthY, oven.mouthZ + 18);
    fx.addImpactPopup(scr.sx, scr.sy - 14, 'BAKING!', '#ff8822');
    if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('oven') || this.getLines('fire')), true, null);
      this.playScreamSfx(audio, 1.2);
    }

    const hip = this.p[2];
    const dx = oven.centerX - hip.x;
    const dy = oven.centerY - hip.y;
    const dz = oven.mouthZ - hip.z;
    for (const pt of this.p) {
      if (pt.pin) continue;
      pt.x = pt.px = pt.x + dx * 0.85;
      pt.y = pt.py = pt.y + dy * 0.85;
      pt.z = pt.pz = pt.z + dz * 0.85;
    }
  }

  _stepInOven(dt, env, fx, audio) {
    const ov = env.oven;
    this.ovenTimer -= dt;
    if (ov) {
      if (Math.random() < dt * 22) {
        fx.emitSmoke3D(ov.chimX, ov.chimY, ov.chimTopZ + 4, 1);
      }
      if (Math.random() < dt * 14) {
        fx.emitFlame3D(ov.mouthX + 4, ov.mouthY + rand(-18, 18), ov.mouthZ, 1);
      }
    }
    if (this.ovenTimer <= 0 && ov) {
      this.inOven = false;
      this.ovenCooldown = 1.15;
      this.burnAmount = Math.min(0.92, this.burnAmount + 0.45);
      if (this.species === 'gingerbread') {
        this.bakedHard = true;
        this.mass = 1.85; // Baked rock-hard into a bowling-ball cookie!
      }
      this.ignite(env.iso, fx, audio, { silent: true });
      audio.playOvenDing();
      fx.addShake(9);
      fx.emitFlame3D(ov.mouthX + 12, ov.mouthY, ov.mouthZ, 18);
      fx.emitSmoke3D(ov.mouthX + 12, ov.mouthY, ov.mouthZ + 12, 8);
      fx.burstSparks3D(ov.mouthX + 14, ov.mouthY, ov.mouthZ + 4, 14);
      const outScr = isoToScreen(env.iso, ov.mouthX + 16, ov.mouthY, ov.mouthZ + 20);
      fx.addImpactPopup(outScr.sx, outScr.sy - 14, this.species === 'gingerbread' ? 'DING! BAKED!' : 'DING! TOASTY!', '#ffaa22');

      const hip = this.p[2];
      const dirX = ov.ejectDirX ?? 1;
      const dirY = ov.ejectDirY ?? 0;
      const perpX = -dirY;
      const perpY = dirX;
      const ex = ov.mouthX + dirX * 26 + perpX * rand(-12, 12);
      const ey = ov.mouthY + dirY * 26 + perpY * rand(-12, 12);
      const ez = ov.mouthZ + 6;
      const dx = ex - hip.x;
      const dy = ey - hip.y;
      const dz = ez - hip.z;
      const fwdSpd = 560 + rand(40, 170);
      const sideSpd = rand(-180, 180);
      const outVx = dirX * fwdSpd + perpX * sideSpd;
      const outVy = dirY * fwdSpd + perpY * sideSpd;
      const outVz = 260 + rand(40, 150);
      for (const pt of this.p) {
        if (pt.pin) continue;
        pt.x = Math.max(pt.r + 12, pt.x + dx);
        pt.y = Math.max(pt.r + 12, pt.y + dy);
        pt.z = Math.max(pt.r + 10, pt.z + dz);
        setPointVel3D(pt, outVx + rand(-55, 55), outVy + rand(-55, 55), outVz + rand(-35, 55));
      }
      if (this.alive) {
        this.hp = Math.max(12, this.hp - 28);
        this.playScreamSfx(audio, 1.3);
      }
      if (env.onOvenEject) env.onOvenEject();
    }
  }

  isOverFloor(iso) {
    const hip = this.p[2];
    return hip.x >= -2 && hip.x <= iso.roomW + 2 && hip.y >= -2 && hip.y <= iso.roomD + 2;
  }

  isBehindRoom(iso) {
    const cx = this.centerX;
    const cy = this.centerY;
    return (cx < -2 && cy <= iso.roomD + 4) || (cy < -2 && cx <= iso.roomW + 4);
  }

  // Tight 3D AABB of connected body (reachable from core point 2 via uncut bones)
  // True while the hip is down inside an open container. The scene then keeps the rest of
  // the body within that container too, so the whole sprite can be treated as "inside".
  isInBasin() {
    return Boolean(this.basin) && this.inBasinT > 0;
  }

  // A body inside a container is depth-sorted as if it ended at the inner walls, so the
  // container's near walls are drawn over it instead of the body over the walls.
  clampBoundsToBasin(bounds) {
    if (!this.isInBasin()) return bounds;
    const b = this.basin;
    const rim = this.basinRim;
    const x0 = Math.max(bounds.x0, b.x0 + rim);
    const y0 = Math.max(bounds.y0, b.y0 + rim);
    return {
      ...bounds,
      x0, x1: Math.max(x0 + 1, Math.min(bounds.x1, b.x1 - rim - 0.5)),
      y0, y1: Math.max(y0 + 1, Math.min(bounds.y1, b.y1 - rim - 0.5)),
    };
  }

  getBounds3D() {
    const P = this.p;
    let x0 = Infinity, x1 = -Infinity;
    let y0 = Infinity, y1 = -Infinity;
    let z0 = Infinity, z1 = -Infinity;
    const headPad = this.getHeadTopPad();

    if (this.bleed === 0) {
      const n = this.basePointCount;
      for (let idx = 0; idx < n; idx++) {
        const pt = P[idx];
        const padXY = Math.max(8, pt.r * 0.85);
        if (pt.x - padXY < x0) x0 = pt.x - padXY;
        if (pt.x + padXY > x1) x1 = pt.x + padXY;
        if (pt.y - padXY < y0) y0 = pt.y - padXY;
        if (pt.y + padXY > y1) y1 = pt.y + padXY;
        if (pt.z - pt.r < z0) z0 = pt.z - pt.r;
        const topPad = idx === 0 ? pt.r + headPad : pt.r;
        if (pt.z + topPad > z1) z1 = pt.z + topPad;
      }
    } else {
      const connected = this._pieceOf(2);
      for (const idx of connected) {
        const pt = P[idx];
        const padXY = Math.max(8, pt.r * 0.85);
        if (pt.x - padXY < x0) x0 = pt.x - padXY;
        if (pt.x + padXY > x1) x1 = pt.x + padXY;
        if (pt.y - padXY < y0) y0 = pt.y - padXY;
        if (pt.y + padXY > y1) y1 = pt.y + padXY;
        if (pt.z - pt.r < z0) z0 = pt.z - pt.r;
        const topPad = idx === 0 ? pt.r + headPad : pt.r;
        if (pt.z + topPad > z1) z1 = pt.z + topPad;
      }
    }

    return { x0, x1, y0, y1, z0: Math.max(-420, z0), z1 };
  }

  pose() {}
  _clearTasks() {}
  scare() {}

  toRag(vx = 0, vy = 0, vz = 0) {
    this.state = 'rag';
    this.settle = 0;
    this.prop = null;
    this._clearTasks();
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
    this._clearTasks();
    this.held++;
    this.p[pointIndex].pin = true;

    if (this.alive) {
      this.fear = Math.max(this.fear, 5.2);
      this.playGrabSfx(audio);
      if (Math.random() < 0.78) {
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('grab')), true, this.p[0]);
      }
      if (Math.random() < 0.52) {
        this.playScreamSfx(audio, 1.0);
      }
    }
  }

  // Put out the piece that ptIndex belongs to. Only dousing the main body (the hip's piece)
  // stops the actor itself burning; a severed part is put out on its own.
  extinguishPiece(ptIndex = 2) {
    const piece = this._pieceOf(this.p[ptIndex] ? ptIndex : 2);
    for (const i of piece) {
      this.p[i].fire = false;
      this.p[i].fireT = 0;
    }
    if (piece.has(2)) this.onFire = false;
  }

  // opts.ptIndex is the point that touched the flames; only its connected piece catches fire.
  ignite(iso, fx, audio, opts = {}) {
    const piece = this._pieceOf(this.p[opts.ptIndex] ? opts.ptIndex : 2);
    let fresh = false;
    for (const i of piece) {
      if (!this.p[i].fire) {
        this.p[i].fire = true;
        this.p[i].fireT = 0;
        fresh = true;
      }
    }
    if (!piece.has(2)) {
      // A severed part burns by itself; the body it came from is unaffected.
      if (fresh && !opts.silent) audio.playFireWhoosh();
      return;
    }
    if (this.onFire) return;
    this.onFire = true;
    this.prop = null;
    this._clearTasks();
    if (!opts.silent) audio.playFireWhoosh();
    if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      if (this.state === 'walk' || this.state === 'work' || this.state === 'hide') {
        this.state = 'panic';
      }
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('fire')), true, this.p[0]);
      this.playScreamSfx(audio, 1.25);
    }
  }

  shock(srcX, srcY, srcZ, iso, fx, audio, onDeath, isHeld = false, onShockCb = null, ptIndex = 2) {
    const src = this.p[ptIndex] || this.p[2];
    if (src.shockCd > 0) return;
    // Only the piece that actually touched the source gets electrocuted.
    const piece = this._pieceOf(this.p[ptIndex] ? ptIndex : 2);
    const cooldown = isHeld ? 0.22 : 0.34;
    for (const i of piece) {
      const pt = this.p[i];
      pt.shock = Math.max(pt.shock || 0, 0.72);
      pt.shockCd = cooldown;
    }

    if (!piece.has(2)) {
      // A severed part on its own: sparks and noise, but the body it came from feels nothing.
      if (onShockCb) onShockCb();
      audio.playZap();
      fx.burstElectric3D(src.x, src.y, src.z + 4, isHeld ? 6 : 9);
      fx.emitSmoke3D(src.x, src.y, src.z + 8, 1);
      fx.addShake(isHeld ? 2.5 : 3.5);
      const tNow = performance.now() * 0.001;
      if (tNow - this.lastShockPopupTime > 0.26) {
        this.lastShockPopupTime = tNow;
        const scr = isoToScreen(iso, src.x, src.y, src.z + 12);
        fx.addImpactPopup(scr.sx + rand(-18, 18), scr.sy - 16, pick(['ZAP!', 'BZZZT!', '1000V!']), '#5ef2ff');
      }
      return;
    }

    this.shockCooldown = cooldown;
    this.shockTimer = Math.max(this.shockTimer, 0.72);
    this.prop = null;
    if (this.state !== 'rag') {
      this.toRag(0, 0, 120);
    }
    if (onShockCb) onShockCb();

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
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('shock')), true, this.p[0]);
      }
      if (this.hp <= 0) {
        this.die(fx, audio, onDeath);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addImpactPopup(scr.sx, scr.sy - 30, 'FRIED!', '#ffe866');
      } else if (Math.random() < 0.65) {
        this.playScreamSfx(audio, 1.3);
      }
    } else if (wasAlive) {
      this.die(fx, audio, onDeath);
    }

    if (!isHeld) {
      const dx = hip.x - srcX;
      const dy = hip.y - srcY;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx !== 0 || dy !== 0 ? dx / d : 0.707;
      const ny = dx !== 0 || dy !== 0 ? dy / d : 0.707;
      for (const pt of this.p) {
        if (pt.pin) continue;
        setPointVel3D(pt, nx * 460 + rand(-80, 80), ny * 460 + rand(-80, 80), 250 + rand(40, 140));
      }
    }
  }

  crushByPress(press, iso, fx, audio, onDeath) {
    // If only a torn-off part is under the ram, squash that part and leave the body alone.
    const body = this._pieceOf(2);
    const inZone = (pt) => pt.x >= press.x0 - 12 && pt.x <= press.x1 + 12 && pt.y >= press.y0 - 12 && pt.y <= press.y1 + 12;
    let bodyUnder = false;
    for (const i of body) if (inZone(this.p[i])) { bodyUnder = true; break; }
    if (!bodyUnder) {
      for (const pt of this.p) {
        if (!inZone(pt) || pt.pin) continue;
        pt.z = pt.pz = press.bedZ + pt.r * 0.45;
        pt.bleedTimer = Math.max(pt.bleedTimer, 2.0);
      }
      fx.burstBlood3D(press.centerX, press.centerY, press.bedZ + 8, 14, 0, 0, 120, 360, 1.0);
      return;
    }

    if (this.state !== 'rag') {
      this.toRag(0, 0, 0);
    }
    this.crushedFlat = true;
    this.prop = null;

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

    fx.burstBlood3D(press.centerX, press.centerY, press.bedZ + 8, 34, 0, 0, 120, 480, 1.15);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand(-0.4, 0.4);
      fx.splatFloor(iso, press.centerX + Math.cos(a) * 58, press.centerY + Math.sin(a) * 58, rand(14, 22), Math.cos(a) * 220, Math.sin(a) * 220);
    }

    let popped = 0;
    for (const bone of this.s) {
      if (!bone.cut && !bone.soft && popped < 2 && Math.random() < 0.45) {
        this.lastSeverTime = 0;
        if (this.sever(bone, iso, fx, audio, onDeath)) popped++;
      }
    }

    this.hurt(140, 'head', this.p[2], 0, 0, 1, iso, fx, audio, onDeath, {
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
    this.emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx);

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
        fx.addImpactPopup(scr.sx + rand(-18, 18), scr.sy - 22 + rand(-10, 6), opts.popupText || pick(this.getLines('splat')));
      }
    }

    if (wasAlive && this.hp <= 0) {
      this.die(fx, audio, onDeath);
    } else if (wasAlive && dmg > 18 && Math.random() < 0.48) {
      this.playScreamSfx(audio, 1.1);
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
      shock: a.shock || 0,
      shockCd: a.shockCd || 0,
      fire: false,
      fireT: 0,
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

    const isVital = this.isVitalBone(bone);
    if (isVital && this.soft) this.soft.cut = true;

    if (this.gore.length < 14) {
      this.gore.push({ part: 'torso', u: rand(-1, 1), v: rand(-1, 1), r: 1.0 });
    }

    const isAntler = bone.kind === 'lAntler' || bone.kind === 'rAntler';
    this.emitSeverParticles(a, b, popX, popY, isAntler, iso, fx);
    fx.addShake(6);
    const scr = isoToScreen(iso, a.x, a.y, a.z);
    const word = this.getSeverWord(bone);
    fx.addImpactPopup(scr.sx + rand(-20, 20), scr.sy - 26 + rand(-10, 6), word, this.bloodless ? '#ffae42' : '#ff2424');
    this.playTearSfx(audio);

    if (isVital) {
      this.die(fx, audio, onDeath);
    } else if (this.alive) {
      this.fear = Math.max(this.fear, 6.0);
      this.playScreamSfx(audio, 1.3);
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
    const pinZ = spike.pinZ ?? (spike.hanging ? spike.tipZ + 6 : spike.tipZ - 6);
    pt.impaledOn = { ...spike, pinZ };
    pt.pin = true;
    pt.x = spike.x;
    pt.y = spike.y;
    pt.z = pinZ;
    pt.px = pt.x;
    pt.py = pt.y;
    pt.pz = pt.z;
    pt.bleedTimer = 4.5;
    this.hasImpaledPoint = true;
    this.prop = null;
    if (this.state !== 'rag') this.toRag(0, 0, 0);

    const isIcicle = spike.kind === 'icicle';
    if (isIcicle) {
      audio.playIcicleImpale();
      fx.burstIce3D(spike.x, spike.y, spike.tipZ, 16);
    } else {
      audio.playImpale();
    }
    fx.burstBlood3D(spike.x, spike.y, spike.tipZ, 24, 0, 0, spike.hanging ? -60 : 180, 300, 1.05);
    fx.splatFloor(iso, spike.x, spike.y, 15, 0, 0);
    const scr = isoToScreen(iso, spike.x, spike.y, spike.tipZ);
    fx.addImpactPopup(
      scr.sx,
      scr.sy - 26,
      isIcicle ? pick(['ICED!', 'SKEWERED!']) : 'SKEWERED!',
      isIcicle ? '#7ce8ff' : '#ff2e2e'
    );
    fx.addShake(7);

    if (this.isVitalImpalePoint(ptIndex)) {
      this.die(fx, audio, onDeath);
    } else {
      this.hurt(50, 'torso', pt, 0, 0, spike.hanging ? -1 : 1, iso, fx, audio, onDeath, {
        silentSplat: true,
        noPopup: true,
      });
    }
  }

  unimpalePoint(ptIndex, fx, audio) {
    const pt = this.p[ptIndex];
    if (!pt || !pt.impaledOn) return;
    const wasIcicle = pt.impaledOn.kind === 'icicle';
    pt.impaledOn = null;
    pt.pin = false;
    pt.bleedTimer = 2.5;
    this.hasImpaledPoint = this.p.some((p) => p.impaledOn !== null);
    audio.playSplat(0.9);
    if (wasIcicle) fx.burstIce3D(pt.x, pt.y, pt.z, 10);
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

    const sr = Math.min(28, (5 + dmg * 0.30) * Math.min(1.35, 0.85 + this.mass * 0.15));
    if (hitSign) {
      audio.playSignBonk();
      if (dmg > 6) {
        fx.splatSign(hitSign.localX, hitSign.localY, sr, (pt.x - pt.px) * 16, -(pt.z - pt.pz) * 16);
      }
    } else if (dmg > 6) {
      if (this.bloodless) {
        if (surface === 'floor') {
          fx.splatCustomFloor(iso, pt.x, pt.y, sr * 0.72, this.getCrumbSplatColor(), 0.65);
        }
      } else if (surface === 'wallLeft') {
        fx.splatWall(iso, 2, pt.y, pt.z, sr, (pt.y - pt.py) * 14, -(pt.z - pt.pz) * 14, true);
      } else if (surface === 'wallRight') {
        fx.splatWall(iso, pt.x, 2, pt.z, sr, (pt.x - pt.px) * 14, -(pt.z - pt.pz) * 14, true, door, doorOpen);
      } else {
        const svx = ((pt.x - pt.px) - (pt.y - pt.py)) * iso.isoX * 16;
        const svy = ((pt.x - pt.px) + (pt.y - pt.py)) * iso.isoY * 16;
        fx.splatFloor(iso, pt.x, pt.y, sr, svx, svy);
      }
    }

    // Extreme-speed slams can pop a limb, antler, or head off!
    if (ptIndex < this.basePointCount && speed > (ptIndex === 1 ? 2550 : 1850) && Math.random() < 0.42) {
      const bone = this.s.find((q) => !q.cut && !q.soft && q.b === ptIndex);
      if (bone) this.sever(bone, iso, fx, audio, onDeath);
    }
  }

  // ---- 120 Hz 3D Isometric Ragdoll Physics Substep ----
  stepRag(dt, env, fx, audio, onDeath) {
    if (this.inChimney || this.inOven) return;
    const { iso, sign, windows, door, doorOpen, onWindowBreak, scene } = env;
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
            pt.z = pt.impaledOn.pinZ;
            pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
          }
        }
      }
    }

    // 3. Strain-based tearing while held (2-finger rip, impaled yank, or violent whip!)
    if (this.held > 0) {
      const tearFactor = this.getTearStretchFactor();
      for (const bone of this.s) {
        if (bone.soft || bone.cut) continue;
        const a = P[bone.a];
        const b = P[bone.b];
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > bone.len * tearFactor) {
          if (++bone.strain >= 4) {
            this.sever(bone, iso, fx, audio, onDeath);
          }
        } else {
          bone.strain = 0;
        }
      }
    }

    // 4. 3D Room, Cutaway Void, Breakable Windows, Swinging Sign & Scene-Owned Hazards/Furniture
    for (let i = 0; i < P.length; i++) {
      const pt = P[i];
      const insideBackWalls = pt.x >= -6 && pt.y >= -6;

      if (insideBackWalls && scene) {
        const stopStep = scene.collideActorHazards(this, pt, i, dt, env, fx, audio, onDeath);
        if (stopStep) return;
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

      // Floor (ONLY over the floating isometric slab; outside is the 2.5D void!)
      const overFloor = pt.x >= -2 && pt.x <= roomW + 2 && pt.y >= -2 && pt.y <= roomD + 2;
      if (overFloor && pt.z < pt.r && pt.pz >= -10) {
        const vn = pt.pz - pt.z;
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

      // Cutaway slab side deflection
      if (pt.z < 0 && pt.z > -24) {
        if (pt.px > roomW && pt.x < roomW + pt.r && pt.y >= 0 && pt.y <= roomD) {
          pt.x = roomW + pt.r;
        }
        if (pt.py > roomD && pt.y < roomD + pt.r && pt.x >= 0 && pt.x <= roomW) {
          pt.y = roomD + pt.r;
        }
      }

      // Back-Left wall (x = 0) with optional Breakable Left Window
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
        const inLeftWin = leftWin &&
          pt.y >= leftWin.a0 + 4 && pt.y <= leftWin.a1 - 4 &&
          pt.z >= leftWin.z0 + 4 && pt.z <= leftWin.z1 - 4;
        if (!inLeftWin || !leftWin.broken) {
          pt.x = -4;
        }
      }

      // Back-Right wall (y = 0) with optional Breakable Right Window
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

      if (!insideBackWalls) continue;

      // Scene-specific solid furniture & spike/icicle/hay collisions
      if (scene) {
        scene.collideActorFurniture(this, pt, i, dt, env, fx, audio, onDeath);
      }

      // Swinging Countdown Sign collision when airborne (a body lifted by magic dust drifts
      // straight past it, up and back down, rather than getting pinned under it or stranded on top)
      if (sign && !(this.floatT > 0) && !this.dustFall) {
        const hit = sign.collideIsoPoint(pt, iso, dt, 0.40);
        if (hit && hit.impactSpeed > 420) {
          this._impact(i, hit.impactSpeed, 0, 0, -1, 'sign', iso, fx, audio, onDeath, hit);
        }
      }
    }
  }

  _pickRoamGoal(walkBounds, obstacles, actors = null) {
    for (let tries = 0; tries < 14; tries++) {
      const gx = rand(walkBounds.minX + 34, walkBounds.maxX - 34);
      const gy = rand(walkBounds.minY + 34, walkBounds.maxY - 34);
      const safe = resolveFloorPoint(gx, gy, walkBounds, obstacles, 18);
      if (Math.hypot(safe.x - this.x, safe.y - this.y) < 85) continue;
      // Avoid picking a goal right on top of another living actor
      if (actors && actors.some((a) => a !== this && a.alive && Math.hypot(a.x - safe.x, a.y - safe.y) < 44)) {
        continue;
      }
      this.goalX = safe.x;
      this.goalY = safe.y;
      this.lastProgressDist = Math.hypot(this.goalX - this.x, this.goalY - this.y);
      this.stuckTimer = 0;
      return;
    }
    const safe = resolveFloorPoint(rand(120, 400), rand(120, 400), walkBounds, obstacles, 18);
    this.goalX = safe.x;
    this.goalY = safe.y;
    this.lastProgressDist = Math.hypot(this.goalX - this.x, this.goalY - this.y);
    this.stuckTimer = 0;
  }

  // Smooth steering for simple walkers (gingerbread men, nutcrackers): tangent hysteresis around
  // obstacles, actor separation & rate-limited turns. Elves, reindeer and penguins override it.
  _steerStep(dt, sp, env, threats, dodgeThreats) {
    const { walkBounds, obstacles, actors } = env;
    let desX = this.goalX - this.x;
    let desY = this.goalY - this.y;
    const goalDist = Math.hypot(desX, desY);
    if (goalDist > 1e-3) {
      desX /= goalDist;
      desY /= goalDist;
    } else {
      desX = Math.cos(this.heading);
      desY = Math.sin(this.heading);
    }

    let steerX = desX * 1.45;
    let steerY = desY * 1.45;

    const pad = 14;
    const lookPad = pad + 18;
    const avoidScale = clamp((goalDist - 12) / 52, 0.12, 1.0);
    if (obstacles) {
      for (const obs of obstacles) {
        if (obs.kind === 'circle') {
          const dx = this.x - obs.x;
          const dy = this.y - obs.y;
          const d = Math.hypot(dx, dy) || 1;
          const margin = obs.r + lookPad;
          if (d < margin) {
            const nx = dx / d, ny = dy / d;
            const w = ((margin - d) / lookPad) * avoidScale;
            steerX += nx * w * 1.9;
            steerY += ny * w * 1.9;
            const tx1 = -ny, ty1 = nx;
            const dot = tx1 * desX + ty1 * desY;
            if (Math.abs(dot) > 0.35) this.avoidTurnDir = dot > 0 ? 1 : -1;
            steerX += tx1 * this.avoidTurnDir * w * 1.35;
            steerY += ty1 * this.avoidTurnDir * w * 1.35;
          }
          continue;
        }

        const nearX = clamp(this.x, obs.x0, obs.x1);
        const nearY = clamp(this.y, obs.y0, obs.y1);
        const dx = this.x - nearX;
        const dy = this.y - nearY;
        const d = Math.hypot(dx, dy);
        if (d < lookPad && d > 1e-4) {
          const nx = dx / d, ny = dy / d;
          const w = ((lookPad - d) / lookPad) * avoidScale;
          steerX += nx * w * 1.95;
          steerY += ny * w * 1.95;
          const tx1 = -ny, ty1 = nx;
          const dot = tx1 * desX + ty1 * desY;
          if (Math.abs(dot) > 0.35) this.avoidTurnDir = dot > 0 ? 1 : -1;
          steerX += tx1 * this.avoidTurnDir * w * 1.45;
          steerY += ty1 * this.avoidTurnDir * w * 1.45;
        }
      }
    }

    // Actor-to-actor separation so walkers never clump into a twitching pile!
    if (actors) {
      for (const other of actors) {
        if (other === this || !other.alive || other.state === 'rag' || other.inOven || other.inChimney || other.inCannon) continue;
        const sepR = other.species === 'reindeer' ? 42 : 32;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-3 && d < sepR) {
          const w = ((sepR - d) / sepR) * Math.max(0.35, avoidScale);
          steerX += (dx / d) * w * 1.15;
          steerY += (dy / d) * w * 1.15;
        }
      }
    }

    if (dodgeThreats && threats.length > 0) {
      for (const th of threats) {
        const dx = this.x - th.x;
        const dy = this.y - th.y;
        const d = Math.hypot(dx, dy);
        const avoidR = th.avoidR || 155;
        if (d > 1e-3 && d < avoidR) {
          const w = (avoidR - d) / avoidR;
          steerX += (dx / d) * w * (th.kind === 'grab' ? 2.3 : 1.7);
          steerY += (dy / d) * w * (th.kind === 'grab' ? 2.3 : 1.7);
        }
      }
    }

    const wallM = 22;
    const wallScale = clamp((goalDist - 16) / 54, 0, 1);
    if (this.x < walkBounds.minX + wallM) steerX += ((walkBounds.minX + wallM - this.x) / wallM) * 0.9 * wallScale;
    if (this.x > walkBounds.maxX - wallM) steerX -= ((this.x - (walkBounds.maxX - wallM)) / wallM) * 0.9 * wallScale;
    if (this.y < walkBounds.minY + wallM) steerY += ((walkBounds.minY + wallM - this.y) / wallM) * 0.9 * wallScale;
    if (this.y > walkBounds.maxY - wallM) steerY -= ((this.y - (walkBounds.maxY - wallM)) / wallM) * 0.9 * wallScale;

    const steerLen = Math.hypot(steerX, steerY);
    if (steerLen > 0.05) {
      const blend = Math.min(1, dt * 8.5);
      this.smoothSteerX += (steerX / steerLen - this.smoothSteerX) * blend;
      this.smoothSteerY += (steerY / steerLen - this.smoothSteerY) * blend;
      if (Math.hypot(this.smoothSteerX, this.smoothSteerY) > 0.08) {
        const targetHeading = Math.atan2(this.smoothSteerY, this.smoothSteerX);
        const diff = angleDiff(targetHeading, this.heading);
        const maxTurn = dt * (dodgeThreats ? 7.2 : 5.4);
        this.heading += clamp(diff, -maxTurn, maxTurn);
      }
    }

    const step = Math.min(goalDist, sp * dt);
    const rawX = this.x + Math.cos(this.heading) * step;
    const rawY = this.y + Math.sin(this.heading) * step;
    const resolved = resolveFloorPoint(rawX, rawY, walkBounds, obstacles, pad);
    const moved = Math.hypot(resolved.x - this.x, resolved.y - this.y);
    this.x = resolved.x;
    this.y = resolved.y;
    this.phase += moved / (0.086 * this.L);
    return goalDist;
  }

  _updateCommonTimers(dt, env, fx, audio, onDeath) {
    const { iso } = env;

    for (const pt of this.p) {
      if (pt.hit > 0) pt.hit -= dt;
      if (pt.bleedTimer > 0) {
        pt.bleedTimer -= dt;
        if (Math.random() < dt * 14) {
          if (this.bloodless) this.emitStumpParticle(pt, rand(-1, 1), rand(-1, 1), fx);
          else fx.sprayBlood3D(pt.x, pt.y, pt.z, rand(-0.6, 0.6), rand(-0.6, 0.6), rand(0.4, 1.0), 1, rand(110, 220));
        }
      }
    }

    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.dizzyTimer > 0) this.dizzyTimer = Math.max(0, this.dizzyTimer - dt);
    if (this.speechCooldown > 0) this.speechCooldown -= dt;
    if (this.inBasinT > 0) this.inBasinT = Math.max(0, this.inBasinT - dt);
    if (this.shockTimer > 0) this.shockTimer = Math.max(0, this.shockTimer - dt);
    if (this.shockCooldown > 0) this.shockCooldown = Math.max(0, this.shockCooldown - dt);
    if (this.voidLineCooldown > 0) this.voidLineCooldown -= dt;
    if (this.chimneyCooldown > 0) this.chimneyCooldown = Math.max(0, this.chimneyCooldown - dt);
    if (this.ovenCooldown > 0) this.ovenCooldown = Math.max(0, this.ovenCooldown - dt);
    if (this.mixerCooldown > 0) this.mixerCooldown = Math.max(0, this.mixerCooldown - dt);
    if (this.rollerCooldown > 0) this.rollerCooldown = Math.max(0, this.rollerCooldown - dt);
    if (this.cocoaCooldown > 0) this.cocoaCooldown = Math.max(0, this.cocoaCooldown - dt);
    if (this.flourCooldown > 0) this.flourCooldown = Math.max(0, this.flourCooldown - dt);
    if (this.hayCooldown > 0) this.hayCooldown = Math.max(0, this.hayCooldown - dt);
    if (this.waterCooldown > 0) this.waterCooldown = Math.max(0, this.waterCooldown - dt);

    // Electric shock sparks & ozone smoke, only from the pieces that are actually live
    let shockedPts = null;
    for (const pt of this.p) {
      if (pt.shockCd > 0) pt.shockCd = Math.max(0, pt.shockCd - dt);
      if (pt.shock > 0) {
        pt.shock = Math.max(0, pt.shock - dt);
        if (pt.shock > 0) (shockedPts || (shockedPts = [])).push(pt);
      }
    }
    if (shockedPts) {
      if (Math.random() < dt * 22) {
        const pt = pick(shockedPts);
        fx.burstElectric3D(pt.x, pt.y, pt.z, 2);
      }
      if (Math.random() < dt * 12) {
        const pt = this.p[0].shock > 0 ? this.p[0] : pick(shockedPts);
        fx.emitSmoke3D(pt.x, pt.y, pt.z + 8, 1);
      }
    }

    // Isometric Void dangling & plummeting lifecycle
    const overFloor = this.isOverFloor(iso);
    if (this.held > 0 && this.alive && (!overFloor || this.p[2].z > iso.wallH + 14)) {
      if (this.voidLineCooldown <= 0) {
        this.voidLineCooldown = rand(1.8, 3.2);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('voidHeld')), true, this.p[0]);
        if (Math.random() < 0.45) this.playScreamSfx(audio, 1.15);
      }
    }

    if (this.held === 0 && !overFloor && this.p[2].z < -42) {
      this.voidFalling = true;
      if (!this.voidFallAnnounced) {
        this.voidFallAnnounced = true;
        if (this.alive) {
          audio.playVoidFall();
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('voidFall')), true, this.p[0]);
        }
      }
    }

    if (this.held === 0 && this.p[2].z < -390) {
      if (this.alive) {
        this.die(fx, audio, onDeath);
      }
      this.alpha = 0;
      return true;
    }

    // Fire burning logic
    // Fire is tracked per connected piece: `onFire` is the main body (the hip's piece), while a
    // severed part can burn, or stay unburnt, independently of it.
    let burningPts = null;
    for (const pt of this.p) if (pt.fire) (burningPts || (burningPts = [])).push(pt);
    if (burningPts) {
      const body = this._pieceOf(2);
      const loose = [];
      for (let i = 0; i < this.p.length; i++) {
        const pt = this.p[i];
        if (!pt.fire) continue;
        if (body.has(i)) {
          if (!this.onFire) { pt.fire = false; pt.fireT = 0; }   // body was put out elsewhere
          continue;
        }
        pt.fireT += dt;
        if (pt.fireT > 3.6 && Math.random() < dt * 0.9) { pt.fire = false; pt.fireT = 0; continue; }
        loose.push(pt);
      }
      if (loose.length) {
        if (Math.random() < dt * 22) {
          const pt = pick(loose);
          fx.emitFlame3D(pt.x, pt.y, pt.z, 1);
        }
        if (Math.random() < dt * 9) {
          const pt = pick(loose);
          fx.emitSmoke3D(pt.x, pt.y, pt.z + 8, 1);
        }
        if (Math.random() < dt * 3) {
          const pt = pick(loose);
          if (pt.z < 30) fx.scorchFloor(iso, pt.x, pt.y, rand(6, 12));
        }
      }
    }

    if (this.onFire) {
      this.burnAmount = Math.min(1, this.burnAmount + dt * 0.28);
      if (Math.random() < dt * 36) {
        const core = [this.p[0], this.p[1], this.p[2]].filter((pt) => pt.fire);
        const pt = core.length ? pick(core) : this.p[2];
        fx.emitFlame3D(pt.x, pt.y, pt.z, 1);
      }
      if (Math.random() < dt * 18) {
        const top = this.p[0].fire ? this.p[0] : this.p[1];
        fx.emitSmoke3D(top.x, top.y, top.z + 10, 1);
      }
      if (Math.random() < dt * 5 && this.p[2].z < 48) {
        fx.scorchFloor(iso, this.p[2].x, this.p[2].y, rand(12, 22));
      }
      if (this.alive) {
        this.hp -= dt * 34;
        if (this.speechCooldown <= 0 && Math.random() < dt * 1.4) {
          this.speechCooldown = rand(1.4, 2.6);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(this.getLines('fire')), true, this.p[0]);
        }
        if (this.hp <= 0) {
          this.die(fx, audio, onDeath);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addImpactPopup(scr.sx, scr.sy - 28, 'CRISPY!', '#ff9e00');
        }
      } else if (this.burnAmount >= 1 && Math.random() < dt * 0.9) {
        this.extinguishPiece(2);
      }
    }

    return false;
  }

  _updateRagSettleAndBleed(dt, env, fx, audio, onDeath) {
    const { iso, walkBounds } = env;
    const hip = this.p[2];
    const sp = Math.hypot(hip.x - hip.px, hip.y - hip.py, hip.z - hip.pz) / SUB;
    const vzAbs = Math.abs(hip.z - hip.pz) / SUB;

    if (this.alive && this.bleed === 0 && this.held === 0 && !this.hasImpaledPoint && this.isOverFloor(iso) && hip.z >= 0) {
      // Allow settling both on the floor AND when resting stationary on elevated props (hay bay, workbench, water trough!)
      const restingOnProp = sp < 48 && vzAbs < 22 && hip.z < 96;
      const restingOnFloor = sp < 75 && hip.z < this.getSettleMaxZ();
      if ((restingOnFloor || restingOnProp) && this.dizzyTimer < 0.35 && this.shockTimer <= 0) {
        this.settle += dt;
      } else {
        this.settle = 0;
      }
      if (this.settle > 0.85) {
        this.state = 'up';
        this.upT = 0;
        this.from = this.p.slice(0, this.basePointCount).map((pt) => [pt.x, pt.y, pt.z]);
        const pad = this.species === 'reindeer' ? 22 : 14;
        const safe = resolveFloorPoint(hip.x, hip.y, walkBounds, env.obstacles, pad);
        this.x = safe.x;
        this.y = safe.y;
        this.heading = rand(0, Math.PI * 2);
        this.pause = this.fear > 0 || this.onFire ? 0 : rand(0.25, 0.7);
        this.moving = this.pause <= 0;
      }
    }

    // Blood loss bleed-out from severed limbs
    if (this.bleed > 0 && this.alive) {
      this.hp -= 18 * this.bleed * dt;
      if (this.hp <= 0) this.die(fx, audio, onDeath);
    }

    // Directional arterial spurts (or cookie crumbs!)
    for (const bone of this.s) {
      if (!bone.cut || bone.soft || bone.spurt <= 0) continue;
      bone.spurt -= dt;
      if (Math.random() < dt * 15 * bone.spurt) {
        const a = this.p[bone.a];
        const b = this.p[bone.b];
        this.emitStumpParticle(a, a.x - b.x, a.y - b.y, fx);
      }
    }
    for (const st of this.stumps) {
      if (st.t <= 0) continue;
      st.t -= dt;
      if (Math.random() < dt * 17 * st.t) {
        const pt = this.p[st.pi];
        this.emitStumpParticle(pt, rand(-1, 1), rand(-1, 1), fx);
      }
    }

    // Corpse blood pool on floorboards (skip crimson pools for crunchy gingerbread!)
    if (this.dead) {
      if (this.held === 0) this.deadT += dt;
      if (!this.bloodless && hip.z < 0.30 * this.L && this.deadT < 5.5 && (this.bloodiness > 0.2 || this.bleed > 0) && (this.poolT -= dt) <= 0) {
        this.poolT = 0.22;
        fx.poolFloor(iso, hip.x + rand(-16, 16), hip.y + rand(-16, 16), (10 + this.deadT * 4.8) * Math.min(1.3, 0.85 + this.mass * 0.15));
      }
    }
  }

  _shadeBurn(hex, burn = this.burnAmount) {
    if (burn < 0.08) return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const k = Math.min(0.84, burn * 0.88);
    return `rgb(${Math.round(r * (1 - k) + 38 * k)},${Math.round(g * (1 - k) + 27 * k)},${Math.round(b * (1 - k) + 24 * k)})`;
  }

  _drawStump(ctx, sp, r) {
    ctx.save();
    ctx.translate(sp.sx, sp.sy);
    ctx.fillStyle = BLOOD_DARK;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff5e6';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawElectricArcs(ctx, scr, s, flags = this._shockFlags()) {
    if (!flags) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Arcs only jump between points that are both live; a lone severed part crackles in place.
    const pairs = this.getElectricArcPairs().filter(([ia, ib]) => flags[ia] && flags[ib]);
    const live = [];
    for (let i = 0; i < flags.length; i++) if (flags[i] && scr[i]) live.push(i);
    for (let k = 0; k < 3; k++) {
      let a;
      let b;
      if (pairs.length) {
        const [ia, ib] = pairs[(k + Math.floor(Math.random() * pairs.length)) % pairs.length];
        a = scr[ia];
        b = scr[ib];
      } else if (live.length) {
        a = scr[pick(live)];
        b = { sx: a.sx + rand(-26, 26) * s, sy: a.sy + rand(-26, 26) * s };
      }
      if (!a || !b) continue;
      if (Math.hypot(b.sx - a.sx, b.sy - a.sy) > 125 * s) continue;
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
