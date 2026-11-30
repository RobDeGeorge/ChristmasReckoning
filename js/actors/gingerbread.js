// 2.5D Isometric Humanoid Ragdoll Gingerbread Man extending RagdollActor:
// 11-point brittle-limb cookie skeleton, smooth taunt-and-dart AI with actor separation,
// royal icing trim, colorful gumdrop buttons, crunchy SNAP!/CRUMB! dismemberment,
// independent depth-sorted detached limbs, oven-baked hardening, and storybook cartoon art.

import {
  SUB,
  clamp,
  solveIK2D,
  isoToScreen,
} from '../physics.js';
import {
  RagdollActor,
  INK,
  pick,
  rand,
  angleDiff,
  resolveFloorPoint,
} from './ragdoll.js';

const GINGERBREAD_PALETTES = [
  { name: 'Gingy', dough: '#c57736', edge: '#9a5420', icing: '#fffaf2', bow: '#d9382e', buttons: ['#d9382e', '#3c9a4c'] },
  { name: 'Snicker', dough: '#d48a44', edge: '#a66224', icing: '#fff8f2', bow: '#3c9a4c', buttons: ['#ff6b8b', '#52c48c'] },
  { name: 'Molasses', dough: '#a65c28', edge: '#7d3e14', icing: '#fff4e0', bow: '#f4c542', buttons: ['#e03c31', '#f4c542'] },
  { name: 'Peppermint', dough: '#cc7f3c', edge: '#9e5822', icing: '#fffdf8', bow: '#3b8ec4', buttons: ['#ff7096', '#56b4e9'] },
  { name: 'Spice', dough: '#bc6d30', edge: '#8f4b1a', icing: '#fffaf0', bow: '#94489e', buttons: ['#ffe066', '#d9382e'] },
];

const GINGERBREAD_LINES = {
  calm: ["Can't catch me!", 'Run run run!', 'Fresh baked!', 'Smell that spice?', '♪', 'Gumdrops intact!'],
  grab: ['NOT MY GUMDROPS!!', 'HEY!!', "I'M CRUMBLING!", 'UNHAND ME!', 'TOO FRAGILE!', 'NOOO!!'],
  panic: ['SCATTER!!', "CAN'T CATCH ME!!", 'NOT THE OVEN!!', 'SAVE THE ICING!', 'EEK!!', 'CRUMB ALERT!!'],
  fire: ['OVERBAKED!!', 'BURNT CRUST!!', 'TOO CRISPY!!', 'HOT COOKIE!!'],
  oven: ['ALREADY BAKED!!', 'NOT AGAIN!!', 'EXTRA CRISPY!!', '375 DEGREES!!'],
  shock: ['SUGAR RUSH!!', 'CARAMELIZED!!', 'BZZZT!!', '1000 VOLTS!!'],
  voidHeld: ['NOT THE MILK!!', 'TOO HIGH!!', 'I WILL SHATTER!!', 'PUT ME DOWN!'],
  voidFall: ['CRUUUUMBLING!!', 'BYEEEE!!', 'NOOOOOO!!'],
  splat: ['CRUNCH!', 'CRUMB!', 'SNAP!', 'BONK!', 'SMACK!', 'THWACK!'],
};

// Points: 0 head, 1 neck, 2 hip, 3/4 left elbow+hand, 5/6 right elbow+hand, 7/8 left knee+foot, 9/10 right knee+foot.
const BONES = [
  [1, 0, 0.21, 'neck'],
  [2, 1, 0.26, 'waist'],
  [1, 3, 0.14, 'lArm'],
  [3, 4, 0.13, 'lForearm'],
  [1, 5, 0.14, 'rArm'],
  [5, 6, 0.13, 'rForearm'],
  [2, 7, 0.16, 'lLeg'],
  [7, 8, 0.15, 'lShin'],
  [2, 9, 0.16, 'rLeg'],
  [9, 10, 0.15, 'rShin'],
];

// Limb pairs as [upper bone index, lower bone index, upper width, lower width] (widths in scale units).
const LIMBS = [
  [2, 3, 10.5, 11.5],
  [4, 5, 10.5, 11.5],
  [6, 7, 12.2, 13.2],
  [8, 9, 12.2, 13.2],
];
const HEAD_RX = 15.6;
const HEAD_RY = 14.4;
const TORSO_HW = 12.6;

// The cookie is flat, so it always shows its decorated face: limbs spread along the
// world axis that runs straight across the screen.
const FLAT_X = Math.SQRT1_2;
const FLAT_Y = -Math.SQRT1_2;

function mixHex(a, b, k) {
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  let out = '#';
  for (const i of [1, 3, 5]) {
    out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0');
  }
  return out;
}

const RADII = [0.165, 0.08, 0.10, 0.052, 0.055, 0.052, 0.055, 0.058, 0.062, 0.058, 0.062];

export class Gingerbread extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.78, 0.90);
    super(x, y, {
      ...opts,
      species: 'gingerbread',
      mass: 0.68,
      scale,
      L: 82 * scale,
      maxHp: 78,
      speed: rand(78, 100),
    });

    this.palette = opts.palette ?? pick(GINGERBREAD_PALETTES);
    this.cookieName = this.palette.name;
    this.aiMode = 'roam'; // 'roam' | 'taunt' | 'flee'
    this.goalX = x;
    this.goalY = y;
    this.goalFace = null;
    this.hidingSpotId = null;
    this.crouch = 0;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    this.avoidTurnDir = (this.id % 2 === 0 ? 1 : -1);
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.46, stiff: 0.12 }, opts);
  }

  getLines(category) {
    return GINGERBREAD_LINES[category] || super.getLines(category);
  }

  getHeadTopPad() {
    return 14 * this.scale;
  }

  getTearStretchFactor() {
    return this.bakedHard ? 1.50 : 1.34;
  }

  getSeverWord(bone) {
    if (bone.kind === 'neck' || bone.kind === 'waist') return 'CRACK!';
    return pick(['SNAP!', 'CRUMB!']);
  }

  playGrabSfx(audio) {
    audio.playGingerbreadSqueak();
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playScream(panicLevel * 1.18);
  }

  playTearSfx(audio) {
    audio.playCookieSnap();
  }

  emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx) {
    const count = Math.round(4 + intensity * 9);
    fx.burstCrumbs3D(
      pt.x,
      pt.y,
      pt.z,
      count,
      nx * (90 + intensity * 120),
      ny * (90 + intensity * 120),
      Math.max(40, nz * 110 + 95)
    );
    if (intensity > 0.55) {
      fx.burstFrosting3D(pt.x, pt.y, pt.z, 3, nx * 80, ny * 80, 120);
    }
  }

  emitSeverParticles(a, b, popX, popY, _isAntler, iso, fx) {
    fx.burstCrumbs3D(a.x, a.y, a.z, 18, popX * 0.45, popY * 0.45, 170);
    fx.burstFrosting3D(a.x, a.y, a.z, 7, popX * 0.3, popY * 0.3, 150);
    fx.splatCustomFloor(iso, a.x, a.y, rand(7, 12), this.palette.icing, 0.78);
  }

  emitStumpParticle(pt, dx, dy, fx) {
    fx.burstCrumbs3D(pt.x, pt.y, pt.z, 1, dx * 0.35, dy * 0.35, 90);
  }

  _clearTasks() {
    this.hidingSpotId = null;
    this.crouch = 0;
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(4.5, 7.2));
    this.pause = 0;
    if (wasCalm) {
      this.state = 'panic';
      this.aiMode = 'flee';
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.25, 0.25);
      this.smoothSteerX = Math.cos(this.heading);
      this.smoothSteerY = Math.sin(this.heading);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.2, 4.4);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 38, pick(GINGERBREAD_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.35) this.playScreamSfx(audio, 0.95);
      }
    }
  }

  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const sx = FLAT_X;
    const sy = FLAT_Y;
    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.22) {
      this.dir = screenDx > 0 ? 1 : -1;
    }

    const ph = this.phase;
    const T = this.tp;
    const fr = 0.062 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const taunting = this.state === 'work' && !scared;
    const moving = this.moving && !taunting;

    const stride = moving ? (scared ? 0.145 : 0.12) * L : 0.025 * L;
    const lift = moving ? (scared ? 0.088 : 0.068) * L : 0;
    const sn = moving ? Math.sin(ph) : 1;
    const cs = moving ? Math.cos(ph) : 0;
    const bob = moving
      ? Math.abs(sn) * (scared ? 0.03 : 0.02) * L
      : taunting
        ? Math.abs(Math.sin(t * 7.0 + this.id)) * 0.028 * L
        : Math.sin(t * 4.4 + this.id) * 0.008 * L;

    const hx = this.x;
    const hy = this.y;
    const hz = fr + 0.29 * L + bob;
    const lean = (scared && moving ? 0.065 : 0.02) * L;

    T[2][0] = hx; T[2][1] = hy; T[2][2] = hz;
    T[1][0] = hx + fx * lean; T[1][1] = hy + fy * lean; T[1][2] = hz + 0.26 * L;
    T[0][0] = T[1][0] + fx * 0.018 * L; T[0][1] = T[1][1] + fy * 0.018 * L; T[0][2] = T[1][2] + 0.21 * L;

    const placeLimb = (midIdx, endIdx, ax, ay, az, fwdOff, sideOff, endZ, l1, l2, bendSign) => {
      const ex = ax + fx * fwdOff + sx * sideOff;
      const ey = ay + fy * fwdOff + sy * sideOff;
      const [mFwd, mZ] = solveIK2D(0, az, fwdOff, endZ, l1, l2, bendSign);
      T[midIdx][0] = ax + fx * mFwd + sx * sideOff;
      T[midIdx][1] = ay + fy * mFwd + sy * sideOff;
      T[midIdx][2] = mZ;
      T[endIdx][0] = ex;
      T[endIdx][1] = ey;
      T[endIdx][2] = endZ;
    };

    const footSpread = 0.105 * L;
    placeLimb(7, 8, hx, hy, hz, sn * stride, -footSpread, fr + Math.max(0, cs) * lift, 0.16 * L, 0.15 * L, 1);
    placeLimb(9, 10, hx, hy, hz, -sn * stride, footSpread, fr + Math.max(0, -cs) * lift, 0.16 * L, 0.15 * L, 1);

    // Arms reach out to the sides like a cookie-cutter shape; the elbow is solved in the flat plane.
    const nx = T[1][0], ny = T[1][1], nz = T[1][2];
    const placeArm = (midIdx, endIdx, side, out, endZ, fwdOff) => {
      const [mOut, mZ] = solveIK2D(0, nz, out, endZ, 0.14 * L, 0.13 * L, -1);
      T[midIdx][0] = nx + sx * side * mOut + fx * fwdOff * 0.5;
      T[midIdx][1] = ny + sy * side * mOut + fy * fwdOff * 0.5;
      T[midIdx][2] = mZ;
      T[endIdx][0] = nx + sx * side * out + fx * fwdOff;
      T[endIdx][1] = ny + sy * side * out + fy * fwdOff;
      T[endIdx][2] = endZ;
    };
    if (scared) {
      const w1 = Math.sin(t * 11 + this.id) * 0.04 * L;
      const w2 = Math.sin(t * 12.5 + this.id + 1.1) * 0.04 * L;
      placeArm(3, 4, -1, 0.235 * L, nz + 0.085 * L + w1, 0);
      placeArm(5, 6, 1, 0.235 * L, nz + 0.085 * L + w2, 0);
    } else if (taunting) {
      const wave = Math.sin(t * 8.5 + this.id) * 0.06 * L;
      placeArm(3, 4, -1, 0.24 * L, nz + 0.03 * L + wave, 0.03 * L);
      placeArm(5, 6, 1, 0.24 * L, nz + 0.03 * L - wave, 0.03 * L);
    } else {
      const sw = moving ? sn : 0;
      const idle = moving ? 0 : Math.sin(t * 2.2 + this.id) * 0.012 * L;
      placeArm(3, 4, -1, 0.225 * L, nz - 0.085 * L - sw * 0.045 * L + idle, -sw * 0.09 * L);
      placeArm(5, 6, 1, 0.225 * L, nz - 0.085 * L + sw * 0.045 * L + idle, sw * 0.09 * L);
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

  // Smooth steering matching Elf._steerStep: tangent hysteresis, actor separation & rate-limited turns (no twitching!)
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

    // Actor-to-actor separation so gingerbread men never clump into a twitching pile!
    if (actors) {
      for (const other of actors) {
        if (other === this || !other.alive || other.state === 'rag' || other.inOven || other.inChimney) continue;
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

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso, walkBounds, obstacles, actors, pointer, workshopThreat = 0 } = env;

    if (this.inOven) {
      this._stepInOven(dt, env, fx, audio);
      return;
    }

    if (this._updateCommonTimers(dt, env, fx, audio, onDeath)) return;

    if (this.state === 'rag') {
      this._updateRagSettleAndBleed(dt, env, fx, audio, onDeath);
      return;
    }

    if (this.state === 'up') {
      this.crushedFlat = false;
      this.upT = Math.min(1, this.upT + dt / 0.42);
      const ease = 1 - Math.pow(1 - this.upT, 3);
      this.pose(t);
      for (let i = 0; i < this.basePointCount; i++) {
        const pt = this.p[i];
        const f = this.from[i];
        const tp = this.tp[i];
        pt.x = pt.px = f[0] + (tp[0] - f[0]) * ease;
        pt.y = pt.py = f[1] + (tp[1] - f[1]) * ease;
        pt.z = pt.pz = f[2] + (tp[2] - f[2]) * ease;
      }
      if (this.upT >= 1) {
        this.state = this.fear > 0 || this.onFire ? 'panic' : 'walk';
        this.smoothSteerX = Math.cos(this.heading);
        this.smoothSteerY = Math.sin(this.heading);
        this._pickRoamGoal(walkBounds, obstacles, actors);
      }
      return;
    }

    if (this.fear > 0) this.fear = Math.max(0, this.fear - dt);

    const threats = [];
    for (const sc of scares) {
      threats.push({ x: sc.x, y: sc.y, avoidR: 175, kind: 'scare' });
      if (Math.hypot(this.x - sc.x, this.y - sc.y) < 250) {
        this.scare(sc.x, sc.y, iso, fx, audio);
      }
    }
    for (const gr of grabs.values()) {
      threats.push({ x: gr.x, y: gr.y, avoidR: 185, kind: 'grab' });
    }
    if (pointer && pointer.active && pointer.inRoom && (workshopThreat > 0.25 || grabs.size > 0 || this.fear > 0)) {
      threats.push({ x: pointer.floorX, y: pointer.floorY, avoidR: 150, kind: 'cursor' });
    }

    const panicked = this.fear > 0 || this.onFire;
    if (panicked) {
      this.state = 'panic';
      this.moving = true;
      const dist = this._steerStep(dt, this.speed * 1.48, env, threats, true);
      if (dist < 32 || this.stuckTimer > 0.75) {
        this._pickRoamGoal(walkBounds, obstacles, actors);
      } else if (dist < this.lastProgressDist - 4) {
        this.lastProgressDist = dist;
        this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
      } else {
        this.stuckTimer += dt;
      }
    } else if (this.state === 'work') {
      this.moving = false;
      this.stateTimer -= dt;
      if (this.speechCooldown <= 0 && Math.random() < dt * 0.55) {
        this.speechCooldown = rand(3.2, 6.4);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(GINGERBREAD_LINES.calm), false, this.p[0]);
      }
      if (this.stateTimer <= 0) {
        this.state = 'walk';
        this.moving = true;
        this._pickRoamGoal(walkBounds, obstacles, actors);
      }
    } else {
      if (this.state === 'panic') {
        this._pickRoamGoal(walkBounds, obstacles, actors);
      }
      this.state = 'walk';
      this.moving = true;
      const dist = this._steerStep(dt, this.speed, env, threats, false);
      if (dist < 26 || this.stuckTimer > 0.95) {
        if (Math.random() < 0.36 && dist < 26) {
          this.state = 'work';
          this.moving = false;
          this.stateTimer = rand(1.1, 2.3);
        } else {
          this._pickRoamGoal(walkBounds, obstacles, actors);
        }
      } else if (dist < this.lastProgressDist - 3) {
        this.lastProgressDist = dist;
        this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
      } else {
        this.stuckTimer += dt;
      }
    }

    this.pose(t);
    for (let i = 0; i < this.basePointCount; i++) {
      const pt = this.p[i];
      const tp = this.tp[i];
      pt.x = pt.px = tp[0];
      pt.y = pt.py = tp[1];
      pt.z = pt.pz = tp[2];
    }
  }

  _getConnectedSet() {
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
    return connected;
  }

  // Shared colours for this frame: burn darkening plus a warm whole-cookie brighten when hit.
  _cookieColours() {
    const burn = this.burnAmount;
    const flash = this.hurtFlash > 0 ? Math.min(1, this.hurtFlash / 0.22) * 0.4 : 0;
    const tone = (hex) => this._shadeBurn(flash > 0 ? mixHex(hex, '#ffe9c4', flash) : hex, burn);
    const doughHex = this.bakedHard ? '#8e491c' : this.palette.dough;
    const edgeHex = this.bakedHard ? '#632e0f' : this.palette.edge;
    return {
      tone,
      burn,
      dough: tone(doughHex),
      edge: tone(edgeHex),
      crumb: tone(mixHex(doughHex, '#f3cf96', 0.5)),
      icing: tone(this.palette.icing),
      bow: tone(this.palette.bow),
      bowDeep: tone(mixHex(this.palette.bow, INK, 0.3)),
    };
  }

  // Emit independently depth-sorted renderables for any snapped-off limbs/head lying in a floor pile!
  getDetachedRenderables(iso, time) {
    if (this.alpha <= 0.01 || this.bleed === 0) return null;
    const connected = this._getConnectedSet();
    const P = this.p;
    const S = this.s;
    const s = this.scale;
    const col = this._cookieColours();

    const out = [];
    const pushSeg = (bone, w, withIcingCuff) => {
      const pa = P[bone.a], pb = P[bone.b];
      const pad = 6;
      out.push({
        x0: Math.min(pa.x, pb.x) - pad,
        x1: Math.max(pa.x, pb.x) + pad,
        y0: Math.min(pa.y, pb.y) - pad,
        y1: Math.max(pa.y, pb.y) + pad,
        z0: Math.min(pa.z, pb.z) - pa.r,
        z1: Math.max(pa.z, pb.z) + pa.r,
        sortTie: this.id + bone.b * 0.01,
        draw: (ctx) => {
          const sa = isoToScreen(iso, pa.x, pa.y, pa.z);
          const sb = isoToScreen(iso, pb.x, pb.y, pb.z);
          ctx.save();
          ctx.globalAlpha = this.alpha;
          this._drawCookieSeg(ctx, sa, sb, w, col, withIcingCuff);
          if (bone.cut) this._drawCookieStump(ctx, sa, w * 0.42, col);
          ctx.restore();
        },
      });
    };

    for (const [i1, i2, w1, w2] of LIMBS) {
      if (!connected.has(S[i1].b)) pushSeg(S[i1], w1 * s, false);
      if (!connected.has(S[i2].b)) pushSeg(S[i2], w2 * s, true);
    }

    // Detached head
    if (!connected.has(0)) {
      const hp = P[0];
      const nk = P[S[0].a];
      const pad = 10;
      out.push({
        x0: hp.x - pad, x1: hp.x + pad,
        y0: hp.y - pad, y1: hp.y + pad,
        z0: hp.z - hp.r, z1: hp.z + hp.r + 6,
        sortTie: this.id + 0.005,
        draw: (ctx) => {
          const scrH = isoToScreen(iso, hp.x, hp.y, hp.z);
          const scrN = isoToScreen(iso, nk.x, nk.y, nk.z);
          const ang = this._headAngle(scrH, scrN);
          ctx.save();
          ctx.globalAlpha = this.alpha;
          for (const [grow, c] of [[2.5, INK], [0, col.edge], [-1.5 * s, col.dough]]) {
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.ellipse(scrH.sx, scrH.sy, HEAD_RX * s + grow, HEAD_RY * s + grow, ang, 0, Math.PI * 2);
            ctx.fill();
          }
          if (S[0].cut) {
            const k = HEAD_RY * s * 0.86;
            this._drawCookieStump(ctx, { sx: scrH.sx - Math.sin(ang) * k, sy: scrH.sy + Math.cos(ang) * k }, 4.6 * s, col);
          }
          this._drawFace(ctx, scrH, ang, col, time);
          ctx.restore();
        },
      });
    }

    return out.length > 0 ? out : null;
  }

  _headAngle(hp, nk) {
    return Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;
  }

  // Wavy royal-icing piping across a wrist or ankle.
  _drawCuff(ctx, a, b, w, icingCol) {
    const s = this.scale;
    const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
    const k = 0.5;
    const h = w * 0.38;
    ctx.save();
    ctx.translate(a.sx + (b.sx - a.sx) * k, a.sy + (b.sy - a.sy) * k);
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.strokeStyle = icingCol;
    ctx.lineWidth = 2.5 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-h, 0);
    ctx.quadraticCurveTo(-h * 0.5, -2.6 * s, 0, 0);
    ctx.quadraticCurveTo(h * 0.5, 2.6 * s, h, 0);
    ctx.stroke();
    ctx.restore();
  }

  // A single free-standing cookie piece (used for snapped-off limbs).
  _drawCookieSeg(ctx, a, b, w, col, withIcingCuff) {
    ctx.lineCap = 'round';
    for (const [lw, c] of [[w + 5, INK], [w, col.edge], [Math.max(2, w - 3 * this.scale), col.dough]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    if (withIcingCuff) this._drawCuff(ctx, a, b, w, col.icing);
  }

  // Pale crumbly cross-section where a piece snapped off.
  _drawCookieStump(ctx, sp, r, col) {
    ctx.save();
    ctx.translate(sp.sx, sp.sy);
    ctx.fillStyle = col.crumb;
    ctx.strokeStyle = col.edge;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + this.id;
      const rr = r * (i % 2 ? 1.08 : 0.82);
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col.edge;
    ctx.beginPath();
    ctx.arc(-r * 0.3, -r * 0.15, r * 0.16, 0, Math.PI * 2);
    ctx.arc(r * 0.28, r * 0.24, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Frosting hair, candy-bead eyes and piped smile. Drawn on top of an already-filled head.
  _drawFace(ctx, hp, headAng, col, time) {
    const s = this.scale;
    const icingCol = col.icing;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(headAng);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Dripping frosting cap hugging the top of the head
    const capRx = (HEAD_RX - 2.7) * s;
    const capRy = (HEAD_RY - 2.7) * s;
    const a0 = -2.66, a1 = -0.48;
    const capPt = (a, k) => [Math.cos(a) * capRx * k, Math.sin(a) * capRy * k];
    ctx.fillStyle = icingCol;
    ctx.beginPath();
    ctx.ellipse(0, 0, capRx, capRy, 0, a0, a1);
    const drips = 3;
    for (let i = 0; i < drips; i++) {
      const from = a1 + ((a0 - a1) * i) / drips;
      const to = a1 + ((a0 - a1) * (i + 1)) / drips;
      const [cx, cy] = capPt((from + to) * 0.5, i === 1 ? 0.36 : 0.5);
      const [ex, ey] = capPt(to, i === drips - 1 ? 1 : 0.8);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
    }
    ctx.closePath();
    ctx.fill();

    if (this.alive && col.burn < 0.55) {
      ctx.fillStyle = 'rgba(255, 120, 140, 0.5)';
      ctx.beginPath();
      ctx.ellipse(-8.6 * s, 4.4 * s, 2.7 * s, 1.8 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(8.6 * s, 4.4 * s, 2.7 * s, 1.8 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const upright = this.state === 'walk' || this.state === 'work' || this.state === 'panic';
    const eyeShift = upright ? this.dir * 1.5 * s : 0;
    const eyeY = 0.4 * s;
    const eyeX = 5.3 * s;
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;

    if (!this.alive) {
      // Cracked clean through, piped X eyes and a wobbly frown
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(3 * s, -HEAD_RY * s);
      ctx.lineTo(0.5 * s, -8 * s);
      ctx.lineTo(3.5 * s, -4.5 * s);
      ctx.lineTo(0.5 * s, -1 * s);
      ctx.stroke();
      ctx.strokeStyle = icingCol;
      ctx.lineWidth = 2.2 * s;
      for (const ex of [-eyeX, eyeX]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.3 * s, eyeY - 2.3 * s); ctx.lineTo(ex + 2.3 * s, eyeY + 2.3 * s);
        ctx.moveTo(ex + 2.3 * s, eyeY - 2.3 * s); ctx.lineTo(ex - 2.3 * s, eyeY + 2.3 * s);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4.2 * s, 8.4 * s);
      ctx.quadraticCurveTo(0, 5 * s, 4.2 * s, 8.4 * s);
      ctx.stroke();
    } else if (isScared) {
      for (const ex of [-eyeX + eyeShift, eyeX + eyeShift]) {
        ctx.fillStyle = icingCol; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ex, eyeY - 0.6 * s, 3.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex + Math.sin(time * 40 + this.id) * 0.7, eyeY - 0.6 * s, 1.25 * s, 0, Math.PI * 2); ctx.fill();
      }
      // Worried piped brows
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5 * s;
      ctx.beginPath();
      ctx.moveTo(-eyeX - 3 * s + eyeShift, eyeY - 5.2 * s); ctx.lineTo(-eyeX + 2.2 * s + eyeShift, eyeY - 6.6 * s);
      ctx.moveTo(eyeX + 3 * s + eyeShift, eyeY - 5.2 * s); ctx.lineTo(eyeX - 2.2 * s + eyeShift, eyeY - 6.6 * s);
      ctx.stroke();
      ctx.fillStyle = '#4a1612'; ctx.strokeStyle = icingCol; ctx.lineWidth = 1.7 * s;
      ctx.beginPath(); ctx.ellipse(eyeShift, 7.6 * s, 2.9 * s, 3.5 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (this.dizzyTimer > 0 || this.state === 'rag') {
      ctx.strokeStyle = icingCol; ctx.lineWidth = 2.1 * s;
      for (const sd of [-1, 1]) {
        const ex = sd * eyeX + eyeShift;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2.3 * s, eyeY - 2.2 * s);
        ctx.lineTo(ex - sd * 1.7 * s, eyeY);
        ctx.lineTo(ex + sd * 2.3 * s, eyeY + 2.2 * s);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4.4 * s + eyeShift, 7.2 * s);
      ctx.quadraticCurveTo(-2.2 * s + eyeShift, 5.2 * s, eyeShift, 7.2 * s);
      ctx.quadraticCurveTo(2.2 * s + eyeShift, 9.2 * s, 4.4 * s + eyeShift, 7.2 * s);
      ctx.stroke();
    } else {
      const blink = Math.sin(time * 0.9 + this.id * 2.3) > 0.985;
      for (const ex of [-eyeX + eyeShift, eyeX + eyeShift]) {
        if (blink) {
          ctx.strokeStyle = INK; ctx.lineWidth = 1.8 * s;
          ctx.beginPath(); ctx.moveTo(ex - 2 * s, eyeY); ctx.lineTo(ex + 2 * s, eyeY); ctx.stroke();
          continue;
        }
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.ellipse(ex, eyeY, 2.2 * s, 2.8 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ex - 0.7 * s, eyeY - 1.1 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = icingCol; ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.arc(eyeShift, 3.4 * s, 5.4 * s, 0.17 * Math.PI, 0.83 * Math.PI); ctx.stroke();
    }

    ctx.restore();
  }

  render(ctx, iso, time) {
    if (this.alpha <= 0.01) return;

    const P = this.p;
    const S = this.s;
    const s = this.scale;
    const col = this._cookieColours();
    const connected = this.bleed > 0 ? this._getConnectedSet() : null;
    const has = (pi) => !connected || connected.has(pi);

    const shk = this._shockFlags();
    const shocking = !!shk;
    const partialShock = shocking && shk.includes(false);
    const shockXray = shocking && Math.floor(time * 28) % 2 === 0;
    const jitterX = shocking ? (Math.random() - 0.5) * 4.5 * s : 0;
    const jitterY = shocking ? (Math.random() - 0.5) * 4.5 * s : 0;

    const scr = P.map((pt, i) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      return shocking && shk[i] ? { sx: sp.sx + jitterX, sy: sp.sy + jitterY } : { sx: sp.sx, sy: sp.sy };
    });

    ctx.save();
    ctx.globalAlpha = this.alpha;

    // Ground shadow
    if (this.isOverFloor(iso) && P[2].z >= -10) {
      const sh = isoToScreen(iso, P[2].x, P[2].y, 0);
      const lift = Math.max(0, P[2].z - 22);
      const shScale = Math.max(0.32, 1 - lift / 260);
      ctx.fillStyle = 'rgba(42, 23, 16, 0.25)';
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy + 3, 21 * s * shScale, 8.5 * s * shScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // `only` limits the skeleton to the live points; null draws the whole cookie.
    const drawXray = (only) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const bone of S) {
        if (bone.soft || (only ? !only[bone.b] : bone.cut)) continue;
        const a = scr[bone.a], b = scr[bone.b];
        ctx.strokeStyle = '#0e1929'; ctx.lineWidth = 10 * s;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 3.5 * s;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      }
      if (only && !only[0]) return;
      const hp = scr[0];
      ctx.fillStyle = '#0e1929'; ctx.strokeStyle = '#5ef2ff'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(hp.sx, hp.sy, 13.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8fbff';
      ctx.beginPath(); ctx.arc(hp.sx - 4.5 * s, hp.sy - 1 * s, 2.5 * s, 0, Math.PI * 2); ctx.arc(hp.sx + 4.5 * s, hp.sy - 1 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
    };

    if (shockXray && !partialShock) {
      drawXray(null);
      this._drawElectricArcs(ctx, scr, s, shk);
      ctx.restore();
      return;
    }

    // --- One-piece cookie silhouette -------------------------------------------------
    // Every attached piece is drawn in three shared passes (ink, baked rim, dough) so the
    // outline wraps the whole cookie and there are no seams where limbs meet the body.
    const segs = [];
    for (const [i1, i2, w1, w2] of LIMBS) {
      const b1 = S[i1], b2 = S[i2];
      if (has(b1.b)) segs.push({ a: scr[b1.a], b: scr[b1.b], w: w1 * s, bone: b1, cuff: false });
      if (has(b2.b)) segs.push({ a: scr[b2.a], b: scr[b2.b], w: w2 * s, bone: b2, cuff: true });
    }

    const top = scr[S[1].b];
    const bottom = scr[S[1].a];
    const torsoAng = Math.atan2(bottom.sy - top.sy, bottom.sx - top.sx) - Math.PI * 0.5;
    const torsoLen = Math.hypot(bottom.sx - top.sx, bottom.sy - top.sy);
    const torsoH = torsoLen + (S[1].cut ? 6 : 10) * s;
    const headOn = has(0);
    const headAng = this._headAngle(scr[0], scr[S[0].a]);

    const pass = (grow, colour) => {
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineCap = 'round';
      for (const sg of segs) {
        ctx.lineWidth = Math.max(1.5, sg.w + grow * 2);
        ctx.beginPath(); ctx.moveTo(sg.a.sx, sg.a.sy); ctx.lineTo(sg.b.sx, sg.b.sy); ctx.stroke();
      }
      ctx.save();
      ctx.translate(top.sx, top.sy);
      ctx.rotate(torsoAng);
      ctx.beginPath();
      ctx.roundRect(
        -TORSO_HW * s - grow, -5 * s - grow,
        TORSO_HW * 2 * s + grow * 2, Math.max(4, torsoH + grow * 2),
        Math.max(1, 10 * s + grow)
      );
      ctx.fill();
      ctx.restore();
      if (headOn) {
        ctx.beginPath();
        ctx.ellipse(scr[0].sx, scr[0].sy, HEAD_RX * s + grow, HEAD_RY * s + grow, headAng, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    pass(2.5, INK);
    pass(0, col.edge);
    pass(-1.5 * s, col.dough);

    // --- Torso decorations -----------------------------------------------------------
    ctx.save();
    ctx.translate(top.sx, top.sy);
    ctx.rotate(torsoAng);

    // Bow tie
    const bowY = 2.6 * s;
    ctx.fillStyle = col.bow;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, bowY);
      ctx.quadraticCurveTo(sd * 4 * s, bowY - 4.6 * s, sd * 8 * s, bowY - 3.6 * s);
      ctx.quadraticCurveTo(sd * 9.2 * s, bowY, sd * 8 * s, bowY + 3.6 * s);
      ctx.quadraticCurveTo(sd * 4 * s, bowY + 4.6 * s, 0, bowY);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = col.bowDeep;
    ctx.beginPath(); ctx.arc(0, bowY, 2.2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Glossy gumdrop buttons
    for (let bi = 0; bi < 2; bi++) {
      const by = Math.max(bowY + 8 * s, torsoLen * (0.52 + bi * 0.36));
      const hex = this.palette.buttons[bi % this.palette.buttons.length];
      ctx.fillStyle = col.tone(mixHex(hex, INK, 0.28));
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, by, 3.3 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col.tone(hex);
      ctx.beginPath(); ctx.arc(-0.3 * s, by - 0.5 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath(); ctx.arc(-1.1 * s, by - 1.2 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // A ragdolled limb flopped across the chest gets a soft baked edge so it still reads.
    if (this.state === 'rag') {
      const torsoDepth = (P[1].x + P[2].x + P[1].y + P[2].y) * 0.5 + (P[1].z + P[2].z) * 0.12;
      ctx.lineCap = 'round';
      for (const sg of segs) {
        const pa = P[sg.bone.a], pb = P[sg.bone.b];
        const d = (pa.x + pb.x + pa.y + pb.y) * 0.5 + (pa.z + pb.z) * 0.12;
        if (d <= torsoDepth) continue;
        for (const [lw, c] of [[sg.w, col.edge], [Math.max(2, sg.w - 3 * s), col.dough]]) {
          ctx.strokeStyle = c;
          ctx.lineWidth = lw;
          ctx.beginPath(); ctx.moveTo(sg.a.sx, sg.a.sy); ctx.lineTo(sg.b.sx, sg.b.sy); ctx.stroke();
        }
      }
    }

    for (const sg of segs) {
      if (sg.cuff) this._drawCuff(ctx, sg.a, sg.b, sg.w, col.icing);
    }

    // Snapped-off ends
    for (const sg of segs) {
      if (sg.bone.cut) this._drawCookieStump(ctx, sg.a, sg.w * 0.42, col);
    }
    if (S[1].cut) this._drawCookieStump(ctx, scr[S[1].a], 5.6 * s, col);
    for (const st of this.stumps) {
      if (has(st.pi)) this._drawCookieStump(ctx, scr[st.pi], 4.8 * s, col);
    }

    if (headOn) this._drawFace(ctx, scr[0], headAng, col, time);

    if (this.alive && this.dizzyTimer > 0 && headOn) {
      const hp = scr[0];
      for (let i = 0; i < 3; i++) {
        const a = time * 5.6 + (i * Math.PI * 2) / 3;
        const sx = hp.sx + Math.cos(a) * 15 * s;
        const sy = hp.sy - 19 * s + Math.sin(a) * 4.5 * s;
        ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(sx, sy, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    if (shocking) {
      if (shockXray) drawXray(shk);
      this._drawElectricArcs(ctx, scr, s, shk);
    }

    ctx.restore();
  }
}
