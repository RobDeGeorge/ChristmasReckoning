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
    const headFwd = (0.13 + this.grazeDip * 0.11) * L;
    const headZ = cz + (0.21 - this.grazeDip * 0.24) * L + munchBob;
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

    placeLeg(3, 4, cx, cy, cz, flFwd, -spread, flZ, -1);
    placeLeg(5, 6, cx, cy, cz, frFwd, spread, frZ, -1);
    placeLeg(7, 8, rx, ry, rz, blFwd, -spread, blZ, 1);
    placeLeg(9, 10, rx, ry, rz, brFwd, spread, brZ, 1);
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
    const shocking = this.shockTimer > 0;
    const xray = shocking && Math.floor(time * 22) % 2 === 0;

    const scr = P.map((pt) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      if (shocking) {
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
    if (xray) {
      const cx = (scr[1].sx + scr[2].sx) * 0.5;
      const cy = (scr[1].sy + scr[2].sy) * 0.5;
      const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, 68 * s);
      aura.addColorStop(0, 'rgba(94, 242, 255, 0.85)');
      aura.addColorStop(0.6, 'rgba(56, 217, 255, 0.35)');
      aura.addColorStop(1, 'rgba(56, 217, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(cx, cy, 68 * s, 0, Math.PI * 2); ctx.fill();

      for (const bone of S) {
        if (bone.soft) continue;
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

      // Glowing deer skull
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

      this._drawElectricArcs(ctx, scr, s);
      ctx.restore();
      return;
    }

    const shade = (hex) => this._shadeBurn(hex, burn);
    const coatCol = shade(this.palette.coat);
    const bellyCol = shade(this.palette.belly);
    const muzzleCol = shade(this.palette.muzzle);
    const hoofCol = shade(this.palette.hoof);
    const collarCol = shade(this.palette.collar);
    const antlerCol = shade('#dfc69c');

    // Ground shadow directly beneath center of reindeer
    if (overFloor && Math.min(hip.z, chest.z) >= -8) {
      const midX = (hip.x + chest.x) * 0.5;
      const midY = (hip.y + chest.y) * 0.5;
      const midZ = (hip.z + chest.z) * 0.5;
      const shadowPos = isoToScreen(iso, midX, midY, 0);
      const hgt = clamp(1 - midZ / 320, 0.22, 1);
      ctx.fillStyle = `rgba(38, 20, 12, ${0.30 * hgt})`;
      ctx.beginPath();
      ctx.ellipse(shadowPos.sx, shadowPos.sy, 34 * s * hgt, 15 * s * hgt, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawLegBone = (bone, width, col) => {
      const a = scr[bone.a], b = scr[bone.b];
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = width + 5.0;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.restore();
      if (bone.cut) this._drawStump(ctx, scr[bone.a], width * 0.65);
    };

    const drawHoof = (shinBone) => {
      const sp = scr[shinBone.b];
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.fillStyle = hoofCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-5.5 * s, -3 * s, 11 * s, 7.5 * s, 3 * s);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    };

    const legs = [
      { depth: P[4].x + P[4].y, draw: () => { drawLegBone(S[2], 7.4 * s, coatCol); drawLegBone(S[3], 6.2 * s, coatCol); drawHoof(S[3]); } },
      { depth: P[6].x + P[6].y, draw: () => { drawLegBone(S[4], 7.4 * s, coatCol); drawLegBone(S[5], 6.2 * s, coatCol); drawHoof(S[5]); } },
      { depth: P[8].x + P[8].y, draw: () => { drawLegBone(S[6], 8.0 * s, coatCol); drawLegBone(S[7], 6.4 * s, coatCol); drawHoof(S[7]); } },
      { depth: P[10].x + P[10].y, draw: () => { drawLegBone(S[8], 8.0 * s, coatCol); drawLegBone(S[9], 6.4 * s, coatCol); drawHoof(S[9]); } },
    ].sort((a, b) => a.depth - b.depth);

    // Draw back two legs behind torso
    legs[0].draw();
    legs[1].draw();

    // Barrel Reindeer Torso (Rump -> Chest) + Fluffy Tail + Sleigh Collar & Bell
    {
      const rSp = scr[S[1].a];
      const cSp = scr[S[1].b];
      const ang = Math.atan2(cSp.sy - rSp.sy, cSp.sx - rSp.sx);
      const len = Math.hypot(cSp.sx - rSp.sx, cSp.sy - rSp.sy);

      ctx.save();
      ctx.translate(rSp.sx, rSp.sy);
      ctx.rotate(ang);

      // Cute fluffy white-tipped deer tail wagging at the rump
      const tailWag = Math.sin(time * (this.fear > 0 ? 22 : 6) + this.id) * 0.22;
      ctx.save();
      ctx.translate(-12 * s, -4 * s);
      ctx.rotate(tailWag);
      ctx.fillStyle = coatCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(-5 * s, -3 * s, 8 * s, 5 * s, -0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = shade('#fff5e6');
      ctx.beginPath(); ctx.ellipse(-8 * s, -2 * s, 4.5 * s, 3.2 * s, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Main sturdy deer body capsule
      ctx.fillStyle = this.hurtFlash > 0 ? '#d88c82' : coatCol;
      ctx.strokeStyle = INK; ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.roundRect(-14 * s, -15 * s, len + 28 * s, 30 * s, 15 * s);
      ctx.fill(); ctx.stroke();

      // Soft lighter belly patch
      ctx.fillStyle = bellyCol;
      ctx.beginPath();
      ctx.ellipse(len * 0.5, 8.5 * s, Math.max(8, len * 0.44), 6.2 * s, 0, 0, Math.PI * 2);
      ctx.fill();

      // Festive red/green sleigh harness strap across chest
      ctx.fillStyle = collarCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(len - 5 * s, -15 * s, 10 * s, 30 * s, 4 * s);
      ctx.fill(); ctx.stroke();

      // Golden jingle bells along harness!
      ctx.fillStyle = shade('#f4c542'); ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      for (const by of [-8 * s, 0, 8 * s]) {
        ctx.beginPath(); ctx.arc(len, by, 3.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }

      // Gore splatters on body
      ctx.fillStyle = 'rgba(185, 14, 20, 0.82)';
      for (const g of this.gore) {
        if (g.part !== 'torso') continue;
        ctx.beginPath();
        ctx.arc(len * (0.5 + g.u * 0.38), g.v * 9 * s, g.r * 5.2 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (S[1].cut) this._drawStump(ctx, scr[S[1].a], 7.2 * s);
    }

    // Draw front two legs in front of torso
    legs[2].draw();
    legs[3].draw();

    // Neck connecting Chest -> Head
    drawLegBone(S[0], 13 * s, coatCol);

    for (const st of this.stumps) this._drawStump(ctx, scr[st.pi], 5.8 * s);

    // Tearable Branched Antlers (Bones 10 & 11)!
    const drawAntler = (bone, sideSign) => {
      const a = scr[bone.a], b = scr[bone.b];
      const dx = b.sx - a.sx, dy = b.sy - a.sy;
      const mx = a.sx + dx * 0.52, my = a.sy + dy * 0.52;
      const perpX = -dy * 0.34 * sideSign;
      const perpY = dx * 0.34 * sideSign;

      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.quadraticCurveTo(mx + perpX * 0.3, my + perpY * 0.3, b.sx, b.sy);
        // Inner tine
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + dx * 0.28 - perpX * 0.65, my + dy * 0.28 - perpY * 0.65);
        // Outer tine
        ctx.moveTo(a.sx + dx * 0.68, a.sy + dy * 0.68);
        ctx.lineTo(b.sx + perpX * 0.65, b.sy + perpY * 0.45);
      };
      ctx.strokeStyle = INK; ctx.lineWidth = 7.4 * s; trace(); ctx.stroke();
      ctx.strokeStyle = antlerCol; ctx.lineWidth = 3.8 * s; trace(); ctx.stroke();
      ctx.restore();
      if (bone.cut) this._drawStump(ctx, scr[bone.a], 4.5 * s);
    };
    drawAntler(S[10], -1);
    drawAntler(S[11], 1);

    // Head, floppy deer ears, expressive eyes & snout (with glowing Rudolph nose!)
    const hp = scr[0];
    const nk = scr[S[0].a];
    const headAng = clamp(Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5, -1.2, 1.2);
    const faceDir = this.state === 'rag' ? (hp.sx >= nk.sx ? 1 : -1) : this.dir;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(this.state === 'rag' ? Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5 : headAng * 0.35);

    // Cute leaf-shaped reindeer ears
    ctx.fillStyle = coatCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(d * 10.5 * s, -7.5 * s);
      ctx.rotate(d * 0.55);
      ctx.beginPath(); ctx.ellipse(d * 4 * s, 0, 7.5 * s, 4.0 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = shade('#e8b498');
      ctx.beginPath(); ctx.ellipse(d * 4 * s, 0, 4.2 * s, 2.0 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Main round skull
    ctx.fillStyle = this.hurtFlash > 0 ? '#e59c94' : coatCol;
    ctx.strokeStyle = INK; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.ellipse(0, -1 * s, 13.5 * s, 11.5 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Lighter muzzle snout projecting in facing direction
    const snoutX = faceDir * 9.5 * s;
    const snoutY = 3.5 * s;
    ctx.fillStyle = muzzleCol;
    ctx.beginPath(); ctx.ellipse(snoutX, snoutY, 9.5 * s, 7.2 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Local gore smudges on face
    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath(); ctx.arc(g.u * 7 * s, g.v * 6 * s, g.r * 3.8 * s, 0, Math.PI * 2); ctx.fill();
    }

    // Shiny dark nose OR Glowing Red Rudolph Nose!
    const noseX = snoutX + faceDir * 6.5 * s;
    const noseY = snoutY - 1.5 * s;
    if (this.isRudolph && this.alive) {
      const glow = 0.75 + 0.25 * Math.sin(time * 7 + this.id);
      const rg = ctx.createRadialGradient(noseX, noseY, 2, noseX, noseY, 17 * s);
      rg.addColorStop(0, `rgba(255, 55, 45, ${0.72 * glow})`);
      rg.addColorStop(1, 'rgba(255, 55, 45, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(noseX, noseY, 17 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = this.isRudolph ? (this.alive ? '#ff2a24' : '#8a1b18') : shade(this.palette.nose);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(noseX, noseY, 4.8 * s, 3.8 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath(); ctx.arc(noseX - 1.2 * s, noseY - 1.2 * s, 1.4 * s, 0, Math.PI * 2); ctx.fill();

    // Expressive eyes!
    const eyeX = faceDir * 4.5 * s;
    const eyeY = -3.8 * s;
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;
    if (!this.alive) {
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK; ctx.lineWidth = 2.3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeX - 3 * s, eyeY - 3 * s); ctx.lineTo(eyeX + 3 * s, eyeY + 3 * s);
      ctx.moveTo(eyeX + 3 * s, eyeY - 3 * s); ctx.lineTo(eyeX - 3 * s, eyeY + 3 * s);
      ctx.stroke();
      // Lolling pink tongue
      ctx.fillStyle = '#ff6b81'; ctx.strokeStyle = INK; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.ellipse(snoutX + faceDir * 1 * s, snoutY + 7.5 * s, 3 * s, 4.5 * s, faceDir * 0.25, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (isScared) {
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.arc(eyeX, eyeY, 4.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(eyeX + Math.sin(time * 40 + this.id) * 1.1, eyeY, 1.7 * s, 0, Math.PI * 2); ctx.fill();
    } else if (this.dizzyTimer > 0 || this.state === 'rag') {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeX - 2.6 * s, eyeY - 2.6 * s); ctx.lineTo(eyeX + 2.2 * s, eyeY); ctx.lineTo(eyeX - 2.6 * s, eyeY + 2.6 * s);
      ctx.stroke();
    } else {
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(eyeX, eyeY, 2.9 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(eyeX - 0.9 * s, eyeY - 1.0 * s, 1.1 * s, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();

    if (shocking) {
      this._drawElectricArcs(ctx, scr, s);
    }

    ctx.restore();
  }
}
