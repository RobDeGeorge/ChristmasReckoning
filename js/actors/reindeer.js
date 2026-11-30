// 2.5D Isometric Quadruped Ragdoll Reindeer extending RagdollActor:
// 13-point skeleton (head, chest, rump, 4× knee+hoof, 2× tearable antlers),
// analytical 2-bone IK diagonal trot & stampede gallop, hay-grazing AI,
// Rudolph glowing-nose variant, and storybook cartoon + quadruped X-ray rendering.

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

const REINDEER_PALETTES = [
  { name: 'Dasher', coat: '#8c5530', belly: '#c99768', muzzle: '#d9b186', hoof: '#2c1b12', collar: '#d9382e', nose: '#3a2216' },
  { name: 'Dancer', coat: '#a06438', belly: '#d9aa7a', muzzle: '#e3be95', hoof: '#332016', collar: '#3c9a4c', nose: '#3a2216' },
  { name: 'Prancer', coat: '#784626', belly: '#b88658', muzzle: '#cf9f74', hoof: '#251710', collar: '#d9382e', nose: '#3a2216' },
  { name: 'Vixen', coat: '#b06d3c', belly: '#e2b88c', muzzle: '#ebd0ad', hoof: '#3b2418', collar: '#3b8ec4', nose: '#3a2216' },
  { name: 'Comet', coat: '#6e4429', belly: '#b2855c', muzzle: '#caa07a', hoof: '#261811', collar: '#94489e', nose: '#3a2216' },
  { name: 'Blitzen', coat: '#945630', belly: '#cf9c6d', muzzle: '#dfb891', hoof: '#2b1a12', collar: '#d9382e', nose: '#3a2216' },
];

const REINDEER_LINES = {
  calm: ['Munch...', '*snort*', 'Jingle!', '♪', 'Good hay!', '*chomp*'],
  grab: ['HONK!!', 'HEY!!', 'MY ANTLERS!', 'HOOF!!', 'SANTA?!', 'UNHAND ME!'],
  panic: ['STAMPEDE!!', '*BRAY!!*', 'RUN!!', 'OH DEER!!', 'NOT THE ICICLES!'],
  fire: ['HOT HOOVES!!', 'ROASTING!!', 'CHESTNUTS?!', 'AAAHH!!'],
  shock: ['1000 VOLTS!', 'ANTLER ROD!!', 'BZZZT!!', 'NOSE OVERLOAD!'],
  voidHeld: ['I CAN FLY?!', 'NOT WITHOUT SLEIGH!', 'TOO HIGH!!', 'PUT ME DOWN!'],
  voidFall: ['FORGOT HOW TO FLYYY!!', 'BYEEEE!!', 'OH DEEEER!!'],
  splat: ['THUD!', 'CRUNCH!', 'BONK!', 'WHAM!', 'HOOF!', 'SPLAT!'],
};

// Points:
// 0 head, 1 chest, 2 rump,
// 3/4 front-left knee+hoof, 5/6 front-right knee+hoof,
// 7/8 back-left knee+hoof,  9/10 back-right knee+hoof,
// 11 left antler crown, 12 right antler crown
const BONES = [
  [1, 0, 0.24, 'neck'],
  [2, 1, 0.36, 'spine'],
  [1, 3, 0.17, 'flLeg'],
  [3, 4, 0.17, 'flShin'],
  [1, 5, 0.17, 'frLeg'],
  [5, 6, 0.17, 'frShin'],
  [2, 7, 0.17, 'blLeg'],
  [7, 8, 0.17, 'blShin'],
  [2, 9, 0.17, 'brLeg'],
  [9, 10, 0.17, 'brShin'],
  [0, 11, 0.20, 'lAntler'],
  [0, 12, 0.20, 'rAntler'],
];

function mixHex(a, b, k) {
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  let out = '#';
  for (const i of [1, 3, 5]) {
    out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0');
  }
  return out;
}

const RADII = [
  0.145, 0.135, 0.135,
  0.055, 0.06, 0.055, 0.06,
  0.055, 0.06, 0.055, 0.06,
  0.075, 0.075,
];

export class Reindeer extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.95, 1.07);
    super(x, y, {
      ...opts,
      species: 'reindeer',
      mass: 2.5,
      scale,
      L: 108 * scale,
      maxHp: 135,
      speed: rand(64, 86),
    });

    this.palette = opts.palette ?? pick(REINDEER_PALETTES);
    this.isRudolph = opts.isRudolph ?? (Math.random() < 0.22);
    this.reindeerName = this.isRudolph ? 'Rudolph' : this.palette.name;

    this.aiMode = 'wander'; // 'to_bay' | 'to_stall_entry' | 'to_stall' | 'graze' | 'wander' | 'stampede'
    this.bayId = opts.bayId ?? null;
    this.stallId = opts.stallId ?? null;
    this.nextGoal = null;
    this.goalX = x;
    this.goalY = y;
    this.goalFace = null;
    this.grazeDip = 0;
    this.stuckTimer = 0;
    this.lastPosX = x;
    this.lastPosY = y;
    this.avoidTurnDir = (this.id % 2 === 0 ? 1 : -1);
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);
    this.workActionCooldown = rand(0.5, 1.2);
    this.bellyFlip = 1; // which side of the spine the underside is drawn on (render-only)

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.54, stiff: 0.14 }, opts);
  }

  get coreIndices() { return [0, 1, 2]; }

  getHeadTopPad() {
    return 30 * this.scale;
  }

  getSettleMaxZ() {
    return 0.44 * this.L;
  }

  getBowlingReach() {
    return 0.50 * this.L;
  }

  isVitalBone(bone) {
    return bone.kind === 'neck' || bone.kind === 'spine';
  }

  isImpaleEligiblePoint(ptIndex) {
    return ptIndex === 0 || ptIndex === 1 || ptIndex === 2 || ptIndex === 3 || ptIndex === 5 || ptIndex === 7 || ptIndex === 9;
  }

  getLines(category) {
    return REINDEER_LINES[category] || super.getLines(category);
  }

  getElectricArcPairs() {
    return [[11, 12], [0, 1], [1, 2], [1, 4], [2, 10]];
  }

  playGrabSfx(audio) {
    audio.playReindeerGrab();
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playReindeerBellow(panicLevel);
  }

  _clearTasks() {
    this.bayId = null;
    this.stallId = null;
    this.nextGoal = null;
    this.grazeDip = 0;
  }

  // Quadruped 4-leg analytical IK pose (diagonal trot, frantic gallop, and hay-bay grazing!)
  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const sx = -fy;
    const sy = fx;

    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.14) {
      this.dir = screenDx > 0 ? 1 : -1;
    }

    const ph = this.phase;
    const T = this.tp;
    const fr = 0.06 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const grazing = this.state === 'work' && !scared;
    const moving = this.moving && !grazing;

    const stride = moving ? (scared ? 0.16 : 0.115) * L : 0.02 * L;
    const lift = moving ? (scared ? 0.095 : 0.065) * L : 0;
    const sn = moving ? Math.sin(ph) : 0;
    const cs = moving ? Math.cos(ph) : 0;
    const bob = moving
      ? Math.abs(sn) * (scared ? 0.032 : 0.018) * L
      : Math.sin(t * 3.4 + this.id) * 0.007 * L;

    const halfSpine = 0.18 * L;
    const bodyZ = fr + 0.315 * L + bob;

    // Chest (1) forward, Rump (2) behind
    const cx = this.x + fx * halfSpine;
    const cy = this.y + fy * halfSpine;
    const cz = bodyZ + 0.015 * L;
    const rx = this.x - fx * halfSpine;
    const ry = this.y - fy * halfSpine;
    const rz = bodyZ;

    T[1][0] = cx; T[1][1] = cy; T[1][2] = cz;
    T[2][0] = rx; T[2][1] = ry; T[2][2] = rz;

    // Head rises above chest normally, dips into hay when grazing!
    const munchBob = grazing ? Math.sin(t * 7.2 + this.id) * 0.03 * L : 0;
    const headFwd = (0.10 + this.grazeDip * 0.14) * L;
    const headZ = cz + (0.22 - this.grazeDip * 0.25) * L + munchBob;
    T[0][0] = cx + fx * headFwd;
    T[0][1] = cy + fy * headFwd;
    T[0][2] = Math.max(fr + 0.10 * L, headZ);

    // Antler tips crown left & right above head
    const antUp = 0.175 * L;
    const antSide = 0.11 * L;
    const antBack = -0.025 * L;
    T[11][0] = T[0][0] + fx * antBack - sx * antSide;
    T[11][1] = T[0][1] + fy * antBack - sy * antSide;
    T[11][2] = T[0][2] + antUp;
    T[12][0] = T[0][0] + fx * antBack + sx * antSide;
    T[12][1] = T[0][1] + fy * antBack + sy * antSide;
    T[12][2] = T[0][2] + antUp;

    const placeLeg = (midIdx, endIdx, ax, ay, az, fwdOff, sideOff, endZ, bendSign) => {
      const ex = ax + fx * fwdOff + sx * sideOff;
      const ey = ay + fy * fwdOff + sy * sideOff;
      const [mFwd, mZ] = solveIK2D(0, az, fwdOff, endZ, 0.17 * L, 0.17 * L, bendSign);
      T[midIdx][0] = ax + fx * mFwd + sx * sideOff;
      T[midIdx][1] = ay + fy * mFwd + sy * sideOff;
      T[midIdx][2] = mZ;
      T[endIdx][0] = ex;
      T[endIdx][1] = ey;
      T[endIdx][2] = endZ;
    };

    const spread = 0.085 * L;
    // Diagonal gait: FL + BR together, FR + BL together
    const flFwd = scared ? Math.sin(ph) * stride : sn * stride;
    const frFwd = scared ? Math.sin(ph + 0.45) * stride : -sn * stride;
    const blFwd = scared ? Math.sin(ph + Math.PI) * stride : -sn * stride;
    const brFwd = scared ? Math.sin(ph + Math.PI + 0.45) * stride : sn * stride;

    const flZ = fr + Math.max(0, scared ? Math.cos(ph) : cs) * lift;
    const frZ = fr + Math.max(0, scared ? Math.cos(ph + 0.45) : -cs) * lift;
    const blZ = fr + Math.max(0, scared ? Math.cos(ph + Math.PI) : -cs) * lift;
    const brZ = fr + Math.max(0, scared ? Math.cos(ph + Math.PI + 0.45) : cs) * lift;

    placeLeg(3, 4, cx, cy, cz, flFwd, -spread, flZ, 1);
    placeLeg(5, 6, cx, cy, cz, frFwd, spread, frZ, 1);
    placeLeg(7, 8, rx, ry, rz, blFwd, -spread, blZ, -1);
    placeLeg(9, 10, rx, ry, rz, brFwd, spread, brZ, -1);
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(4.0, 6.8));
    this.bayId = null;
    if (wasCalm) {
      this.state = 'panic';
      this.aiMode = 'stampede';
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.35, 0.35);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.4, 4.8);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(REINDEER_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.45) audio.playReindeerBellow(1.0);
      }
    }
  }

  _pickNextGoal(env) {
    const { walkBounds, hayBays = [], stalls = [], actors = [], obstacles } = env;

    // If currently deep inside a stall, walk cleanly out through its entrance first!
    const currentStall = stalls.find(
      (st) => this.x < st.x1 + 10 && this.y > st.y0 && this.y < st.y1
    );

    const occupiedStalls = new Set();
    for (const other of actors) {
      if (other !== this && other.species === 'reindeer' && other.alive && other.stallId) {
        occupiedStalls.add(other.stallId);
      }
    }
    const openStalls = stalls.filter((st) => !occupiedStalls.has(st.id) && (!currentStall || st.id !== currentStall.id));
    const safeBays = hayBays.filter((b) => !b.burning);

    const setFinalOrViaExit = (target) => {
      if (currentStall) {
        this.goalX = currentStall.entryX;
        this.goalY = currentStall.entryY;
        this.goalFace = null;
        this.aiMode = 'exit_stall';
        this.nextGoal = target;
      } else {
        this.goalX = target.x;
        this.goalY = target.y;
        this.goalFace = target.face;
        this.aiMode = target.mode;
        this.nextGoal = target.after || null;
      }
    };

    const roll = Math.random();
    if (openStalls.length > 0 && roll < 0.52) {
      const st = pick(openStalls);
      this.stallId = st.id;
      this.bayId = null;
      setFinalOrViaExit({
        x: st.entryX,
        y: st.entryY,
        face: Math.PI,
        mode: 'to_stall_entry',
        after: { x: st.insideX + rand(-8, 8), y: st.insideY + rand(-10, 10), face: st.face, mode: 'to_stall' },
      });
    } else if (safeBays.length > 0 && roll < 0.80) {
      const bay = pick(safeBays);
      this.bayId = bay.id;
      this.stallId = null;
      setFinalOrViaExit({
        x: bay.grazeX + rand(-12, 12),
        y: bay.grazeY + rand(-14, 14),
        face: bay.grazeFace,
        mode: 'to_bay',
      });
    } else {
      this.bayId = null;
      this.stallId = null;
      const safe = resolveFloorPoint(
        rand(175, walkBounds.maxX - 50),
        rand(walkBounds.minY + 60, walkBounds.maxY - 60),
        walkBounds,
        obstacles,
        22
      );
      setFinalOrViaExit({ x: safe.x, y: safe.y, face: null, mode: 'wander' });
    }
    this.state = 'walk';
    this.stateTimer = rand(3.5, 7.0);
    this.stuckTimer = 0;
  }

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

    const pad = 20;
    const lookPad = pad + 20;
    const avoidScale = clamp((goalDist - 14) / 56, 0.12, 1.0);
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
            steerX += tx1 * this.avoidTurnDir * w * 1.3;
            steerY += ty1 * this.avoidTurnDir * w * 1.3;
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
          steerX += tx1 * this.avoidTurnDir * w * 1.4;
          steerY += ty1 * this.avoidTurnDir * w * 1.4;
        }
      }
    }

    if (actors) {
      for (const other of actors) {
        if (other === this || !other.alive || other.state === 'rag') continue;
        const sepR = other.species === 'reindeer' ? 54 : 36;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-3 && d < sepR) {
          const w = ((sepR - d) / sepR) * avoidScale;
          steerX += (dx / d) * w * 0.95;
          steerY += (dy / d) * w * 0.95;
        }
      }
    }

    if (dodgeThreats && threats.length > 0) {
      for (const th of threats) {
        const dx = this.x - th.x;
        const dy = this.y - th.y;
        const d = Math.hypot(dx, dy);
        const avoidR = th.avoidR || 160;
        if (d > 1e-3 && d < avoidR) {
          const w = (avoidR - d) / avoidR;
          steerX += (dx / d) * w * 2.1;
          steerY += (dy / d) * w * 2.1;
        }
      }
    }

    const wallM = 28;
    const wallScale = clamp((goalDist - 18) / 54, 0, 1);
    if (this.x < walkBounds.minX + wallM) steerX += ((walkBounds.minX + wallM - this.x) / wallM) * 0.95 * wallScale;
    if (this.x > walkBounds.maxX - wallM) steerX -= ((this.x - (walkBounds.maxX - wallM)) / wallM) * 0.95 * wallScale;
    if (this.y < walkBounds.minY + wallM) steerY += ((walkBounds.minY + wallM - this.y) / wallM) * 0.95 * wallScale;
    if (this.y > walkBounds.maxY - wallM) steerY -= ((this.y - (walkBounds.maxY - wallM)) / wallM) * 0.95 * wallScale;

    const steerLen = Math.hypot(steerX, steerY);
    if (steerLen > 0.05) {
      const blend = Math.min(1, dt * 8.5);
      this.smoothSteerX += (steerX / steerLen - this.smoothSteerX) * blend;
      this.smoothSteerY += (steerY / steerLen - this.smoothSteerY) * blend;
      if (Math.hypot(this.smoothSteerX, this.smoothSteerY) > 0.08) {
        const targetHeading = Math.atan2(this.smoothSteerY, this.smoothSteerX);
        const diff = angleDiff(targetHeading, this.heading);
        const maxTurn = dt * (dodgeThreats ? 6.5 : 4.5);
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
    this.phase += moved / (0.098 * this.L);
    return goalDist;
  }

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso, walkBounds, hayBays = [], workshopThreat = 0 } = env;

    if (this._updateCommonTimers(dt, env, fx, audio, onDeath)) return;

    if (this.state === 'walk' || this.state === 'work' || this.state === 'panic') {
      const threats = [];
      for (const sc of scares) threats.push({ x: sc.x, y: sc.y, avoidR: 165 });
      for (const gr of grabs.values()) threats.push({ x: gr.x, y: gr.y, avoidR: 195 });
      for (const bay of hayBays) {
        if (bay.burning) threats.push({ x: bay.centerX, y: bay.centerY, avoidR: 150 });
      }

      for (const sc of scares) {
        if (Math.hypot(this.x - sc.x, this.y - sc.y) < 280) {
          this.scare(sc.x, sc.y, iso, fx, audio);
        }
      }
      for (const gr of grabs.values()) {
        if (Math.hypot(this.x - gr.x, this.y - gr.y) < 240) {
          this.scare(gr.x, gr.y, iso, fx, audio);
        }
      }

      // If standing in a burning hay bay, catch fire!
      for (const bay of hayBays) {
        if (bay.burning && this.x > bay.x0 - 16 && this.x < bay.x1 + 16 && this.y > bay.y0 - 16 && this.y < bay.y1 + 16) {
          this.ignite(iso, fx, audio);
        }
      }

      const targetDip = this.state === 'work' && !this.onFire && this.fear <= 0 ? 1 : 0;
      this.grazeDip += (targetDip - this.grazeDip) * Math.min(1, dt * 6);

      if (this.onFire || this.fear > 0 || this.state === 'panic') {
        this.state = 'panic';
        this.fear = Math.max(0, this.fear - dt * (workshopThreat > 1 ? 0.65 : 1.0));
        this.moving = true;
        const sp = this.speed * (this.onFire ? 2.15 : 1.9);
        if (Math.hypot(this.goalX - this.x, this.goalY - this.y) < 42 || Math.random() < dt * 1.1) {
          const safe = resolveFloorPoint(
            rand(walkBounds.minX + 46, walkBounds.maxX - 46),
            rand(walkBounds.minY + 46, walkBounds.maxY - 46),
            walkBounds,
            env.obstacles,
            22
          );
          this.goalX = safe.x;
          this.goalY = safe.y;
        }
        this._steerStep(dt, sp, env, threats, true);

        // Stampeding reindeer can bowl right over calm elves!
        if (env.actors && sp > 120) {
          for (const other of env.actors) {
            if (other === this || other.species !== 'elf' || !other.alive || other.state === 'rag') continue;
            if (Math.hypot(other.x - this.x, other.y - this.y) < 34) {
              other.toRag(Math.cos(this.heading) * 380, Math.sin(this.heading) * 380, 210);
              other.hurt(18, 'torso', other.p[2], Math.cos(this.heading), Math.sin(this.heading), 0.3, iso, fx, audio, onDeath, { popupText: 'HOOF!' });
            }
          }
        }

        if (!this.onFire && this.fear <= 0 && workshopThreat <= 0.6 && grabs.size === 0) {
          this._pickNextGoal(env);
        }
      } else if (this.state === 'work') {
        this.moving = false;
        this.stateTimer -= dt;
        if (this.goalFace !== null) {
          this.heading += angleDiff(this.goalFace, this.heading) * Math.min(1, dt * 6);
        }
        this.workActionCooldown -= dt;
        if (this.workActionCooldown <= 0) {
          this.workActionCooldown = rand(0.9, 1.8);
          fx.burstStraw3D(this.p[0].x, this.p[0].y, this.p[0].z - 4, 3);
        }
        if (this.speechCooldown <= 0 && Math.random() < dt * 0.22) {
          this.speechCooldown = rand(5.5, 11.0);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(REINDEER_LINES.calm), false, this.p[0]);
        }
        if (this.stateTimer <= 0) {
          this._pickNextGoal(env);
        }
      } else {
        const dist = Math.hypot(this.goalX - this.x, this.goalY - this.y);
        if (dist < 24) {
          if (this.nextGoal) {
            const nxt = this.nextGoal;
            this.goalX = nxt.x;
            this.goalY = nxt.y;
            this.goalFace = nxt.face;
            this.aiMode = nxt.mode;
            this.nextGoal = nxt.after || null;
          } else if (this.aiMode === 'to_bay' || this.aiMode === 'to_stall') {
            this.state = 'work';
            this.aiMode = this.aiMode === 'to_stall' ? 'in_stall' : 'graze';
            this.moving = false;
            this.stateTimer = rand(4.5, 8.5);
          } else {
            this._pickNextGoal(env);
          }
        } else {
          this.moving = true;
          this._steerStep(dt, this.speed, env, threats, false);
          if (Math.hypot(this.x - this.lastPosX, this.y - this.lastPosY) < this.speed * dt * 0.16) {
            this.stuckTimer += dt;
            if (this.stuckTimer > 1.2) this._pickNextGoal(env);
          } else {
            this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
          }
        }
      }

      this.lastPosX = this.x;
      this.lastPosY = this.y;

      this.pose(t);
      for (let i = 0; i < this.basePointCount; i++) {
        const pt = this.p[i];
        pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
        pt.x = this.tp[i][0]; pt.y = this.tp[i][1]; pt.z = this.tp[i][2];
      }

      // Calm reindeer recover scuffs when stable is peaceful
      if (this.alive && this.bleed === 0 && !this.onFire && this.fear <= 0 && workshopThreat <= 0.6) {
        if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + dt * 18);
        if (this.bloodiness > 0) this.bloodiness = Math.max(0, this.bloodiness - dt * 0.3);
        if (this.burnAmount > 0) this.burnAmount = Math.max(0, this.burnAmount - dt * 0.2);
      }
    } else if (this.state === 'up') {
      this.upT += dt;
      const f = Math.min(1, this.upT / 0.70);
      const k = f * f * (3 - 2 * f);
      this.pose(t);
      for (let i = 0; i < this.basePointCount; i++) {
        const pt = this.p[i];
        pt.x = pt.px = this.from[i][0] + (this.tp[i][0] - this.from[i][0]) * k;
        pt.y = pt.py = this.from[i][1] + (this.tp[i][1] - this.from[i][1]) * k;
        pt.z = pt.pz = this.from[i][2] + (this.tp[i][2] - this.from[i][2]) * k + Math.sin(f * Math.PI) * 0.06 * this.L;
      }
      if (f >= 1) {
        this.state = (this.fear > 0 || this.onFire || workshopThreat > 1.5) ? 'panic' : 'walk';
        if (this.state === 'walk') this._pickNextGoal(env);
      }
    } else {
      this._updateRagSettleAndBleed(dt, env, fx, audio, onDeath);
    }
  }

  // ---- Storybook Isometric Quadruped Reindeer Rendering ----
  render(ctx, iso, time) {
    const s = this.scale;
    const S = this.s;
    const P = this.p;
    const burn = this.burnAmount;
    const hip = P[2];
    const chest = P[1];
    const overFloor = this.isOverFloor(iso);
    const shk = this._shockFlags();
    const shocking = !!shk;
    const partialShock = shocking && shk.includes(false);
    const xray = shocking && Math.floor(time * 22) % 2 === 0;

    const scr = P.map((pt, i) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      if (shocking && shk[i]) {
        sp.sx += (Math.random() - 0.5) * 5.8;
        sp.sy += (Math.random() - 0.5) * 4.8;
      }
      return sp;
    });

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

    // ---- Quadruped Cartoon X-Ray Skeleton Electrocution Flash (with Glowing Antlers!) ----
    // `only` limits the skeleton to the live points; null draws the whole reindeer.
    const drawXray = (only) => {
      const on = (i) => !only || only[i];
      const mid = on(2) ? null : this._shockCentre(scr, only);
      const cx = mid ? mid.sx : (scr[1].sx + scr[2].sx) * 0.5;
      const cy = mid ? mid.sy : (scr[1].sy + scr[2].sy) * 0.5;
      const auraR = (mid ? 34 : 68) * s;
      const aura = ctx.createRadialGradient(cx, cy, auraR * 0.12, cx, cy, auraR);
      aura.addColorStop(0, 'rgba(94, 242, 255, 0.85)');
      aura.addColorStop(0.6, 'rgba(56, 217, 255, 0.35)');
      aura.addColorStop(1, 'rgba(56, 217, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(cx, cy, auraR, 0, Math.PI * 2); ctx.fill();

      for (const bone of S) {
        if (bone.soft || !on(bone.b)) continue;
        const a = scr[bone.a], b = scr[bone.b];
        const w = bone.kind === 'spine' ? 18 * s : (bone.kind === 'lAntler' || bone.kind === 'rAntler') ? 5.5 * s : 7 * s;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#0d1b2a'; ctx.lineWidth = w + 6;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        ctx.strokeStyle = (bone.kind === 'lAntler' || bone.kind === 'rAntler') ? '#a8ffff' : '#f2ffff';
        ctx.lineWidth = Math.max(2.6, w * 0.42);
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      }

      // Quadruped ribcage between chest & rump
      if (on(S[1].b)) {
        const sChest = scr[S[1].b], sRump = scr[S[1].a];
        const ang = Math.atan2(sChest.sy - sRump.sy, sChest.sx - sRump.sx);
        const len = Math.hypot(sChest.sx - sRump.sx, sChest.sy - sRump.sy);
        ctx.save();
        ctx.translate(sRump.sx, sRump.sy);
        ctx.rotate(ang);
        ctx.fillStyle = '#0d1b2a';
        ctx.beginPath(); ctx.roundRect(-8 * s, -15 * s, len + 16 * s, 30 * s, 12 * s); ctx.fill();
        ctx.strokeStyle = '#f2ffff'; ctx.lineWidth = 2.6 * s; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -4 * s); ctx.lineTo(len, -4 * s);
        for (const f of [0.22, 0.42, 0.62, 0.82]) {
          const rx = len * f;
          ctx.moveTo(rx, -9 * s); ctx.quadraticCurveTo(rx + 2 * s, 0, rx, 9 * s);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Glowing deer skull
      if (on(0)) {
        const hp = scr[0];
        ctx.save();
        ctx.translate(hp.sx, hp.sy);
        ctx.fillStyle = '#0d1b2a'; ctx.strokeStyle = '#5ef2ff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(0, 0, 17 * s, 13 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f2ffff';
        ctx.beginPath(); ctx.ellipse(0, -1 * s, 12 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0d1b2a';
        ctx.beginPath(); ctx.arc(-4.5 * s, -2 * s, 3 * s, 0, Math.PI * 2); ctx.arc(4.5 * s, -2 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };

    if (xray && !partialShock) {
      drawXray(null);
      this._drawElectricArcs(ctx, scr, s, shk);
      ctx.restore();
      return;
    }

    const shade = (hex) => this._shadeBurn(hex, burn);
    // Damage flash: briefly brighten the whole coat (fur stays fur — no bare-skin pink!)
    const flash = this.hurtFlash > 0 ? Math.min(1, this.hurtFlash / 0.22) * 0.36 : 0;
    const tone = (hex) => shade(flash > 0 ? mixHex(hex, '#ffe6bd', flash) : hex);
    const pal = this.palette;
    const coatCol = tone(pal.coat);
    const coatDeep = tone(mixHex(pal.coat, INK, 0.26));
    const bellyCol = tone(pal.belly);
    const muzzleCol = tone(pal.muzzle);
    const hoofCol = shade(pal.hoof);
    const collarCol = shade(pal.collar);
    const antlerCol = shade('#e2caa0');
    const antlerFarCol = shade('#bfa57c');
    const creamCol = tone('#f6e8d2');
    const bellCol = shade('#f4c542');
    const OUT = 2.7; // visible ink outline thickness

    // Stroke-then-fill so only the outer half of the ink line shows
    const inkFill = (col, out = OUT) => {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = out * 2; ctx.stroke();
      ctx.fillStyle = col; ctx.fill();
    };
    // Tapered round-capped limb segment from a (width wa) to b (width wb)
    const taperPath = (a, b, wa, wb) => {
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
      ctx.beginPath();
      ctx.arc(a.sx, a.sy, wa * 0.5, ang + Math.PI * 0.5, ang - Math.PI * 0.5);
      ctx.arc(b.sx, b.sy, wb * 0.5, ang - Math.PI * 0.5, ang + Math.PI * 0.5);
      ctx.closePath();
    };

    // Ground shadow directly beneath center of reindeer
    if (overFloor && Math.min(hip.z, chest.z) >= -8 && !(this.inBasinT > 0)) {
      const midX = (hip.x + chest.x) * 0.5;
      const midY = (hip.y + chest.y) * 0.5;
      const midZ = (hip.z + chest.z) * 0.5;
      const shadowPos = isoToScreen(iso, midX, midY, 0);
      const hgt = clamp(1 - midZ / 320, 0.22, 1);
      ctx.fillStyle = `rgba(38, 20, 12, ${0.30 * hgt})`;
      ctx.beginPath();
      ctx.ellipse(shadowPos.sx, shadowPos.sy, 36 * s * hgt, 15 * s * hgt, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // ---- Torso frame (rump -> chest), belly always on the side the legs are on ----
    const rSp = scr[S[1].a];
    const cSp = scr[S[1].b];
    const bodyAng = Math.atan2(cSp.sy - rSp.sy, cSp.sx - rSp.sx);
    const bodyLen = Math.hypot(cSp.sx - rSp.sx, cSp.sy - rSp.sy);
    const axX = Math.cos(bodyAng), axY = Math.sin(bodyAng);
    {
      let kx = 0, ky = 0, n = 0;
      for (const bi of [2, 4, 6, 8]) {
        if (S[bi].cut) continue;
        kx += scr[S[bi].b].sx; ky += scr[S[bi].b].sy; n++;
      }
      if (n > 0) {
        const cross = axX * (ky / n - (rSp.sy + cSp.sy) * 0.5) - axY * (kx / n - (rSp.sx + cSp.sx) * 0.5);
        if (Math.abs(cross) > 5 * s) this.bellyFlip = cross > 0 ? 1 : -1;
      }
    }
    const flip = this.bellyFlip;
    const bellyX = -axY * flip, bellyY = axX * flip; // screen direction of the underside

    const torsoPath = () => {
      const len = bodyLen;
      ctx.beginPath();
      ctx.moveTo(-8 * s, -13.5 * s);
      ctx.bezierCurveTo(len * 0.3, -15 * s, len * 0.7, -12.5 * s, len + 4 * s, -15 * s);       // back -> withers
      ctx.bezierCurveTo(len + 12 * s, -14.5 * s, len + 16 * s, 3 * s, len + 7 * s, 13 * s);     // proud chest
      ctx.bezierCurveTo(len + 2 * s, 18 * s, len * 0.6, 16 * s, len * 0.32, 12.5 * s);          // deep brisket -> tuck
      ctx.bezierCurveTo(len * 0.12, 10.5 * s, -5 * s, 13.5 * s, -10 * s, 9.5 * s);              // flank -> haunch
      ctx.bezierCurveTo(-17 * s, 4 * s, -16 * s, -12 * s, -8 * s, -13.5 * s);                   // rounded rump
      ctx.closePath();
    };
    const inTorsoFrame = (fn) => {
      ctx.save();
      ctx.translate(rSp.sx, rSp.sy);
      ctx.rotate(bodyAng);
      ctx.scale(1, flip);
      fn();
      ctx.restore();
    };

    // ---- Legs: tapered thigh + slim cannon + cloven hoof; far-side legs sit in shadow ----
    const midDepth = (hip.x + hip.y + chest.x + chest.y) * 0.5;
    const drawHoof = (shinBone) => {
      const a = scr[shinBone.a], b = scr[shinBone.b];
      ctx.save();
      ctx.translate(b.sx, b.sy);
      // Planted hooves sit flat on the ground; ragdolled ones follow the shin
      const tilt = Math.atan2(b.sy - a.sy, b.sx - a.sx) - Math.PI * 0.5;
      ctx.rotate(this.state === 'rag' ? tilt : clamp(tilt, -0.9, 0.9) * 0.3);
      ctx.beginPath();
      ctx.moveTo(-3.0 * s, -2.2 * s);
      ctx.lineTo(3.0 * s, -2.2 * s);
      ctx.lineTo(4.5 * s, 3.2 * s);
      ctx.quadraticCurveTo(4.5 * s, 4.6 * s, 3.0 * s, 4.6 * s);
      ctx.lineTo(-3.0 * s, 4.6 * s);
      ctx.quadraticCurveTo(-4.5 * s, 4.6 * s, -4.5 * s, 3.2 * s);
      ctx.closePath();
      inkFill(hoofCol, 2.0);
      ctx.restore();
    };
    // `otherTi` is the same girdle's opposite leg. Shading and draw order are decided within
    // each pair (front pair, hind pair), so there is always one front and one hind leg on the
    // far side of the body and one of each on the near side, whichever way the deer faces.
    const legDepth = (ti) => { const knee = P[S[ti].b]; return (knee.x + knee.y) - midDepth; };
    // Body axis on the floor plane (rump -> chest) and the sideways direction across it.
    // `away` runs from -1 (facing the camera) to +1 (seen straight from behind).
    const spineX = chest.x - hip.x, spineY = chest.y - hip.y;
    const spineLen = Math.hypot(spineX, spineY) || 1;
    const fwdX = spineX / spineLen, fwdY = spineY / spineLen;
    const sideX = -fwdY, sideY = fwdX;
    const away = -(fwdX + fwdY) * Math.SQRT1_2;
    // Where a leg leaves the body: half a hip (or shoulder) width out to the side it hangs on,
    // so the pair straddles the body instead of both sprouting from its centre line.
    const legRoot = (ti, isHind) => {
      const thigh = S[ti];
      const joint = scr[thigh.a];
      if (thigh.cut || (isHind && S[1].cut && thigh.a !== 2)) return joint;
      const jp = P[thigh.a], knee = P[thigh.b];
      let side = (knee.x - jp.x) * sideX + (knee.y - jp.y) * sideY;
      if (Math.abs(side) < 0.02 * this.L) side = (ti === 2 || ti === 6) ? -1 : 1;   // left legs are bones 2 and 6
      const half = (isHind ? 0.066 : 0.052) * this.L * Math.sign(side);
      return {
        sx: joint.sx + (sideX - sideY) * half * iso.isoX,
        sy: joint.sy + (sideX + sideY) * half * iso.isoY,
      };
    };
    const makeLeg = (ti, otherTi, isHind) => {
      const thigh = S[ti], shin = S[ti + 1];
      const rel = legDepth(ti);
      const behindBy = legDepth(otherTi) - rel;                 // > 0 when this is the far leg of its pair
      const isFar = behindBy > 0 || (behindBy === 0 && ti < otherTi);
      const dark = clamp(behindBy / (0.12 * this.L), 0, 1) * 0.34;
      const col = tone(mixHex(pal.coat, INK, dark));
      const root = legRoot(ti, isHind);
      const wTop = (isHind ? 11.5 : 10) * s;
      const wKnee = (isHind ? 6.6 : 6.2) * s;
      const wAnk = 4.6 * s;
      return {
        rel,
        isFar,
        root,
        thigh,
        isHind,
        draw: () => {
          taperPath(scr[shin.a], scr[shin.b], wKnee, wAnk); inkFill(col);
          drawHoof(shin);
          taperPath(root, scr[thigh.b], wTop, wKnee); inkFill(col);
          if (!shin.cut) {
            // Hide the ink seam across the knee/hock joint
            const k = scr[thigh.b];
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(k.sx, k.sy, wKnee * 0.5 - 0.2, 0, Math.PI * 2); ctx.fill();
          }
          if (thigh.cut) this._drawStump(ctx, scr[thigh.a], wTop * 0.42);
          if (shin.cut) this._drawStump(ctx, scr[shin.a], wKnee * 0.5);
        },
      };
    };
    const allLegs = [makeLeg(2, 4, false), makeLeg(4, 2, false), makeLeg(6, 8, true), makeLeg(8, 6, true)];
    // legs[0..1] are drawn behind the torso, legs[2..3] in front of it.
    //   Side-on:      the far front + far hind leg go behind, the near two in front.
    //   From behind:  both front legs are hidden beyond the body, both hind legs are in front.
    //   Head-on:      the reverse.
    const REAR_VIEW = 0.55;
    const byDepth = (a, b) => a.rel - b.rel;
    let legs;
    if (away > REAR_VIEW) legs = allLegs.slice(0, 2).sort(byDepth).concat(allLegs.slice(2).sort(byDepth));
    else if (away < -REAR_VIEW) legs = allLegs.slice(2).sort(byDepth).concat(allLegs.slice(0, 2).sort(byDepth));
    else legs = allLegs.filter((l) => l.isFar).sort(byDepth).concat(allLegs.filter((l) => !l.isFar).sort(byDepth));

    // Far-side pair behind the torso
    legs[0].draw();
    legs[1].draw();

    // ---- Neck geometry (chest -> head), merged into the torso silhouette ----
    const nA = scr[S[0].a], nB = scr[S[0].b];
    const neckLen = Math.hypot(nB.sx - nA.sx, nB.sy - nA.sy) || 1;
    const nkX = (nB.sx - nA.sx) / neckLen, nkY = (nB.sy - nA.sy) / neckLen;
    // Throat side = whichever perpendicular leans toward belly + forward
    let thX = -nkY, thY = nkX;
    if (thX * (bellyX + axX) + thY * (bellyY + axY) < 0) { thX = -thX; thY = -thY; }
    const neckW0 = 21 * s, neckW1 = 12.5 * s;
    const neckPath = () => taperPath(nA, nB, neckW0, neckW1);

    // Short upturned tail with a cream underside, tucked behind the rump
    inTorsoFrame(() => {
      const wag = Math.sin(time * (this.fear > 0 ? 22 : 5) + this.id) * (this.fear > 0 ? 0.3 : 0.16);
      ctx.translate(-12 * s, -8 * s);
      ctx.rotate(-0.55 + wag);
      ctx.beginPath();
      ctx.moveTo(2 * s, -4 * s);
      ctx.quadraticCurveTo(-8 * s, -6.5 * s, -12.5 * s, -1 * s);
      ctx.quadraticCurveTo(-8 * s, 5 * s, 2 * s, 4 * s);
      ctx.closePath();
      inkFill(coatCol, 2.3);
      ctx.fillStyle = creamCol;
      ctx.beginPath(); ctx.ellipse(-6 * s, 1.4 * s, 4.6 * s, 2.1 * s, -0.15, 0, Math.PI * 2); ctx.fill();
    });

    // Pass 1: one continuous ink silhouette for torso + neck
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK; ctx.lineWidth = OUT * 2 + 0.6;
    inTorsoFrame(() => { torsoPath(); ctx.stroke(); });
    neckPath(); ctx.stroke();

    // Pass 2: torso fill + markings (clipped to the body shape)
    inTorsoFrame(() => {
      const len = bodyLen;
      torsoPath();
      ctx.fillStyle = coatCol; ctx.fill();
      ctx.clip();

      // Darker saddle along the back
      ctx.fillStyle = coatDeep;
      ctx.globalAlpha *= 0.55;
      ctx.beginPath(); ctx.ellipse(len * 0.42, -15 * s, len * 0.5 + 9 * s, 6.5 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha /= 0.55;

      // Pale underbelly + cream rump patch
      ctx.fillStyle = bellyCol;
      ctx.beginPath(); ctx.ellipse(len * 0.5, 17.5 * s, len * 0.5 + 10 * s, 7.6 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = creamCol;
      ctx.beginPath(); ctx.ellipse(-15.5 * s, -2 * s, 5.2 * s, 9 * s, 0.12, 0, Math.PI * 2); ctx.fill();

      // Sleigh-harness girth strap behind the shoulder
      const gx = len - 13.5 * s;
      ctx.fillStyle = collarCol;
      ctx.fillRect(gx - 2.6 * s, -20 * s, 5.2 * s, 40 * s);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(gx - 2.6 * s, -20 * s); ctx.lineTo(gx - 2.6 * s, 20 * s);
      ctx.moveTo(gx + 2.6 * s, -20 * s); ctx.lineTo(gx + 2.6 * s, 20 * s);
      ctx.stroke();

      // Gore splatters on body
      ctx.fillStyle = 'rgba(185, 14, 20, 0.82)';
      for (const g of this.gore) {
        if (g.part !== 'torso') continue;
        ctx.beginPath();
        ctx.arc(len * (0.5 + g.u * 0.38), g.v * 9 * s, g.r * 5.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    if (S[1].cut) this._drawStump(ctx, scr[S[1].a], 7.2 * s);

    // Neck fill + shaggy pale throat ruff
    ctx.save();
    neckPath();
    ctx.fillStyle = coatCol; ctx.fill();
    ctx.clip();
    taperPath(
      { sx: nA.sx + thX * 8.5 * s, sy: nA.sy + thY * 8.5 * s },
      { sx: nB.sx + thX * 5.5 * s, sy: nB.sy + thY * 5.5 * s },
      11 * s, 6 * s
    );
    ctx.fillStyle = bellyCol; ctx.fill();
    ctx.restore();
    if (S[0].cut) this._drawStump(ctx, nA, 7 * s);

    // Near-side pair in front of the torso, blended in with a shoulder / haunch muscle
    for (const leg of [legs[2], legs[3]]) {
      leg.draw();
      if (leg.thigh.cut || (leg.isHind && S[1].cut)) continue;
      const j = leg.root;
      ctx.fillStyle = coatCol;
      ctx.beginPath();
      ctx.ellipse(j.sx, j.sy + 1 * s, (leg.isHind ? 9.5 : 8.6) * s, (leg.isHind ? 9.5 : 8.8) * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Seen from behind: round haunches over the tops of both hind legs, with the cream rump
    // patch and the little tail sitting in the middle of them.
    if (away > REAR_VIEW && !S[1].cut) {
      const c = scr[2];
      const rw = 17 * s, rh = 13.5 * s;
      ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.ellipse(c.sx, c.sy, rw, rh, 0, -0.12 * Math.PI, 1.12 * Math.PI);
      ctx.strokeStyle = INK; ctx.lineWidth = OUT * 2; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(c.sx, c.sy, rw, rh, 0, 0, Math.PI * 2);
      ctx.fillStyle = coatCol; ctx.fill();
      ctx.fillStyle = creamCol;
      ctx.beginPath(); ctx.ellipse(c.sx, c.sy + 2.2 * s, 8.6 * s, 8.4 * s, 0, 0, Math.PI * 2); ctx.fill();
      const wag = Math.sin(time * (this.fear > 0 ? 22 : 5) + this.id) * (this.fear > 0 ? 2.4 : 1.2) * s;
      ctx.beginPath();
      ctx.moveTo(c.sx - 3.6 * s, c.sy - 6.5 * s);
      ctx.quadraticCurveTo(c.sx - 4.4 * s + wag, c.sy + 1 * s, c.sx + wag, c.sy + 5.2 * s);
      ctx.quadraticCurveTo(c.sx + 4.4 * s + wag, c.sy + 1 * s, c.sx + 3.6 * s, c.sy - 6.5 * s);
      ctx.closePath();
      inkFill(coatCol, 2.1);
    }

    for (const st of this.stumps) this._drawStump(ctx, scr[st.pi], 5.8 * s);

    // Jingle-bell collar around the base of the neck
    {
      const t = 0.30;
      const w = (neckW0 + (neckW1 - neckW0) * t) * 0.5 + 0.6 * s;
      const px = nA.sx + nkX * neckLen * t, py = nA.sy + nkY * neckLen * t;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - thX * w, py - thY * w); ctx.lineTo(px + thX * w, py + thY * w);
      ctx.strokeStyle = INK; ctx.lineWidth = 7.6 * s; ctx.stroke();
      ctx.strokeStyle = collarCol; ctx.lineWidth = 4.2 * s; ctx.stroke();
      const bx = px + thX * (w + 2.2 * s), by = py + thY * (w + 2.2 * s) + 1.5 * s;
      ctx.beginPath(); ctx.arc(bx, by, 3.9 * s, 0, Math.PI * 2);
      inkFill(bellCol, 1.9);
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(bx, by + 1.2 * s, 1.1 * s, 0, Math.PI * 2); ctx.fill();
    }

    // ---- Head orientation ----
    const hp = scr[0];
    const neckAng = Math.atan2(hp.sy - nA.sy, hp.sx - nA.sx);
    const isRag = this.state === 'rag';
    const faceDir = isRag ? (hp.sx >= nA.sx ? 1 : -1) : this.dir;
    const headRot = isRag
      ? neckAng + Math.PI * 0.5
      : clamp(neckAng + Math.PI * 0.5, -1.2, 1.2) * 0.3 + faceDir * this.grazeDip * 0.55;
    // Muzzle foreshortens as the deer turns toward / away from the camera
    const turn = isRag ? 1 : clamp(Math.abs(Math.cos(this.heading) - Math.sin(this.heading)) / 1.1, 0, 1);
    const m = 0.62 + 0.38 * turn;

    // Tearable branched antlers: curved main beam, brow tine + two crown tines
    const drawAntler = (bone, sideSign, col, browTine) => {
      const a = scr[bone.a], b = scr[bone.b];
      const dx = (b.sx - a.sx) * 1.28, dy = (b.sy - a.sy) * 1.28;
      const dl = Math.hypot(dx, dy) || 1;
      const px = -dy * 0.30 * sideSign, py = dx * 0.30 * sideSign;
      const cx = a.sx + dx * 0.58 + px, cy = a.sy + dy * 0.58 + py;
      const ex = a.sx + dx, ey = a.sy + dy;
      const q = (t) => {
        const u = 1 - t;
        return [u * u * a.sx + 2 * u * t * cx + t * t * ex, u * u * a.sy + 2 * u * t * cy + t * t * ey];
      };
      const [t1x, t1y] = q(0.46);
      const [t2x, t2y] = q(0.74);
      const [t0x, t0y] = q(0.2);
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.moveTo(t1x, t1y);
        ctx.lineTo(t1x + dx * 0.30 - px * 1.0, t1y + dy * 0.30 - py * 1.0);
        ctx.moveTo(t2x, t2y);
        ctx.lineTo(t2x + dx * 0.24 - px * 0.9, t2y + dy * 0.24 - py * 0.9);
        if (!browTine) return;
        ctx.moveTo(t0x, t0y);
        ctx.quadraticCurveTo(t0x + faceDir * dl * 0.2, t0y + dl * 0.04, t0x + faceDir * dl * 0.36, t0y - dl * 0.1);
      };
      ctx.strokeStyle = INK; ctx.lineWidth = 7.6 * s; trace(); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 3.6 * s; trace(); ctx.stroke();
      ctx.restore();
      if (bone.cut) this._drawStump(ctx, a, 4.5 * s);
    };
    const lNear = (P[S[10].b].x + P[S[10].b].y) >= (P[S[11].b].x + P[S[11].b].y);
    if (lNear) {
      drawAntler(S[11], 1, antlerFarCol, false);
      drawAntler(S[10], -1, antlerCol, true);
    } else {
      drawAntler(S[10], -1, antlerFarCol, false);
      drawAntler(S[11], 1, antlerCol, true);
    }

    // ---- Head: side-profile deer skull with tapered muzzle, swept-back ears & big eye ----
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;
    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(headRot);
    ctx.scale(faceDir, 1);

    const earFlick = this.alive ? Math.sin(time * 2.3 + this.id * 1.7) * 0.07 : 0;
    const earBack = !this.alive ? 0.75 : isScared ? 0.5 : 0;
    const drawEar = (ex, ey, rot, col, inner) => {
      ctx.save();
      ctx.translate(ex * s, ey * s);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(-3.6 * s, 1 * s);
      ctx.quadraticCurveTo(-7.4 * s, -8 * s, 0, -15 * s);
      ctx.quadraticCurveTo(7.4 * s, -8 * s, 3.6 * s, 1 * s);
      ctx.closePath();
      inkFill(col, 2.3);
      if (inner) {
        ctx.fillStyle = inner;
        ctx.beginPath();
        ctx.moveTo(-1.6 * s, -1 * s);
        ctx.quadraticCurveTo(-3.8 * s, -7.5 * s, 0, -11.5 * s);
        ctx.quadraticCurveTo(3.8 * s, -7.5 * s, 1.6 * s, -1 * s);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    };

    // Far ear peeks out behind the skull
    drawEar(-2.5, -8, -0.42 - earBack - earFlick, coatDeep, null);

    const headPath = () => {
      ctx.beginPath();
      ctx.moveTo(-11 * s, -1 * s);
      ctx.bezierCurveTo(-11 * s, -9.5 * s, -4 * s, -12 * s, 2 * s, -11.5 * s);                                   // crown
      ctx.bezierCurveTo(7 * s, -11 * s, 9 * s, -6.5 * s, (9 + 5 * m) * s, -4 * s);                                // forehead -> bridge
      ctx.bezierCurveTo((9 + 9 * m) * s, -2.6 * s, (12 + 10 * m) * s, -2.4 * s, (12.5 + 10 * m) * s, 2 * s);       // down to nose tip
      ctx.bezierCurveTo((13 + 10 * m) * s, 6.5 * s, (10 + 9 * m) * s, 9.4 * s, (7 + 7 * m) * s, 9.4 * s);          // lips
      ctx.bezierCurveTo((5 + 3 * m) * s, 9.6 * s, 4 * s, 10.2 * s, 0, 10.6 * s);                                  // jaw
      ctx.bezierCurveTo(-6 * s, 11.4 * s, -11 * s, 7 * s, -11 * s, -1 * s);                                       // cheek
      ctx.closePath();
    };
    headPath();
    inkFill(coatCol);

    ctx.save();
    headPath();
    ctx.clip();
    // Pale muzzle + soft jaw
    ctx.fillStyle = muzzleCol;
    ctx.beginPath(); ctx.ellipse((12 + 8.5 * m) * s, 5.5 * s, (7 + 3.5 * m) * s, 7.6 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(2 * s, 12.5 * s, 11 * s, 4.2 * s, 0, 0, Math.PI * 2); ctx.fill();
    // Local gore smudges on face
    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath(); ctx.arc((2 + g.u * 8) * s, g.v * 6 * s, g.r * 3.8 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Near ear on top
    drawEar(-7, -6.5, -0.95 - earBack + earFlick, coatCol, shade('#e7a58f'));

    // Mouth
    const mouthX = (6.5 + 7 * m) * s;
    if (!this.alive) {
      // Lolling pink tongue
      ctx.beginPath(); ctx.ellipse(mouthX - 1 * s, 10.8 * s, 2.6 * s, 4.4 * s, -0.2, 0, Math.PI * 2);
      inkFill('#ff6b81', 1.7);
    } else if (isScared) {
      ctx.beginPath(); ctx.ellipse(mouthX - 1.5 * s, 7.4 * s, 3.2 * s, 2.3 * s, 0.15, 0, Math.PI * 2);
      inkFill('#7a1c22', 1.6);
    } else {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo((9.5 + 9 * m) * s, 6.6 * s);
      ctx.quadraticCurveTo((6 + 7 * m) * s, 7.6 * s, (3.5 + 5 * m) * s, 5.6 * s);
      ctx.stroke();
    }

    // Shiny dark nose OR Glowing Red Rudolph Nose!
    const noseX = (11.6 + 10 * m) * s;
    const noseY = 0.6 * s;
    const noseR = this.isRudolph ? 4.7 * s : 3.7 * s;
    if (this.isRudolph && this.alive) {
      const glow = 0.75 + 0.25 * Math.sin(time * 7 + this.id);
      const rg = ctx.createRadialGradient(noseX, noseY, 2, noseX, noseY, 18 * s);
      rg.addColorStop(0, `rgba(255, 55, 45, ${0.72 * glow})`);
      rg.addColorStop(1, 'rgba(255, 55, 45, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(noseX, noseY, 18 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath(); ctx.ellipse(noseX, noseY, noseR, noseR * 0.84, 0, 0, Math.PI * 2);
    inkFill(this.isRudolph ? (this.alive ? '#ff2a24' : '#8a1b18') : shade(pal.nose), 2.0);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.beginPath(); ctx.arc(noseX - 1.1 * s, noseY - 1.2 * s, noseR * 0.3, 0, Math.PI * 2); ctx.fill();

    // Expressive eye!
    const eyeX = 3.6 * s;
    const eyeY = -3.4 * s;
    if (!this.alive) {
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK; ctx.lineWidth = 2.3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeX - 3 * s, eyeY - 3 * s); ctx.lineTo(eyeX + 3 * s, eyeY + 3 * s);
      ctx.moveTo(eyeX + 3 * s, eyeY - 3 * s); ctx.lineTo(eyeX - 3 * s, eyeY + 3 * s);
      ctx.stroke();
    } else if (isScared) {
      ctx.beginPath(); ctx.arc(eyeX, eyeY, 4.7 * s, 0, Math.PI * 2);
      inkFill('#ffffff', 1.9);
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(eyeX + Math.sin(time * 40 + this.id) * 1.1, eyeY, 1.7 * s, 0, Math.PI * 2); ctx.fill();
    } else if (this.dizzyTimer > 0 || isRag) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeX - 2.6 * s, eyeY - 2.6 * s); ctx.lineTo(eyeX + 2.2 * s, eyeY); ctx.lineTo(eyeX - 2.6 * s, eyeY + 2.6 * s);
      ctx.stroke();
    } else {
      const blink = (time * 0.31 + this.id * 0.37) % 1 < 0.035;
      if (blink) {
        ctx.strokeStyle = INK; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(eyeX - 2.8 * s, eyeY + 0.4 * s); ctx.quadraticCurveTo(eyeX, eyeY + 2 * s, eyeX + 2.8 * s, eyeY + 0.4 * s); ctx.stroke();
      } else {
        // Big glossy doe eye
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.ellipse(eyeX, eyeY, 2.9 * s, 3.5 * s, 0.12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(eyeX + 0.9 * s, eyeY - 1.3 * s, 1.15 * s, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(eyeX - 0.9 * s, eyeY + 1.2 * s, 0.55 * s, 0, Math.PI * 2); ctx.fill();
      }
    }

    ctx.restore();

    if (shocking) {
      if (xray) drawXray(shk);
      this._drawElectricArcs(ctx, scr, s, shk);
    }

    ctx.restore();
  }
}
