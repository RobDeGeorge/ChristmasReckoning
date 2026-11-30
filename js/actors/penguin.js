// 2.5D Isometric Sign-Cleaning Penguin extending RagdollActor:
// Pops out cautiously from behind the shared "CHRISTMAS RECKONING" countdown sign once
// all scenes are calm, rappels onto the sign face with a soapy sponge to scrub blood stains,
// retreats behind the sign when done (or when chaos erupts), and seamlessly converts into a
// full 120 Hz 3D ragdoll when grabbed off the sign or shaken loose — waddling, squawking,
// shedding feathers, and interacting with every hazard across all scenes!

import {
  SUB,
  clamp,
  solveIK2D,
  isoToScreen,
  screenToIsoGrabTarget,
  setPointVel3D,
} from '../physics.js';
import {
  RagdollActor,
  INK,
  BLOOD_DARK,
  pick,
  rand,
  angleDiff,
  resolveFloorPoint,
} from './ragdoll.js';

const PENGUIN_PALETTES = [
  { name: 'Puddles', scarf: '#d9382e', stripe: '#fff5e0', sponge: '#ffe052', spongeEdge: '#d4a11e', feather: '#232e3c', belly: '#fffdf6' },
  { name: 'Squeaky', scarf: '#2e8b4e', stripe: '#f4e8c1', sponge: '#8ce8c4', spongeEdge: '#44a882', feather: '#1f2936', belly: '#fffdf8' },
  { name: 'Waddles', scarf: '#2e7bb8', stripe: '#e8f5ff', sponge: '#ffe052', spongeEdge: '#d4a11e', feather: '#283444', belly: '#fffdf6' },
  { name: 'Pip', scarf: '#e39d25', stripe: '#b82924', sponge: '#ff9ec4', spongeEdge: '#c95c88', feather: '#222c38', belly: '#fffdf4' },
  { name: 'Tux', scarf: '#8a3c8f', stripe: '#ffe588', sponge: '#ffe052', spongeEdge: '#d4a11e', feather: '#1d2633', belly: '#fffdf6' },
];

const PENGUIN_LINES = {
  peek: ['Coast clear?', 'Noot?', 'Is it safe?', 'Sign duty!', 'Hmm...'],
  clean: ['Scrub scrub!', 'Spic & span!', 'Noot noot!', 'Who made this mess?', 'Squeaky clean!', 'Almost spotless!', '♪'],
  done: ['Sparkling!', 'All clean!', 'Noot noot!', 'Job done!'],
  retreat: ['NOPE!!', 'ABORT!!', 'NOT AGAIN!!', 'TOO MUCH CHAOS!!'],
  calm: ['Noot noot!', 'Where is my sign?!', 'Waddle waddle...', 'Lost my sponge!', '♪'],
  grab: ['NOOOOT!!', 'MY SPONGE!!', 'UNHAND THE JANITOR!!', 'HEY!!', 'I JUST CLEANED THAT!!', 'SQUAWK!!'],
  panic: ['NOOT NOOT!!', 'WADDLE FASTER!!', 'ABORT!!', 'MY FEATHERS!!', 'HALP!!'],
  fire: ['ROAST PENGUIN!!', 'HOT FEET!!', 'MELTING!!', 'NOOOOT!!'],
  chimney: ['NOT THE CHIMNEY!!', 'SOOTY TUXEDO!!', 'TOO NARROW!!', 'NOOOOT!!'],
  oven: ['NOT A TURKEY!!', 'TOO WARM!!', '375 DEGREES?!', 'BAKED BIRD!!'],
  shock: ['FRIED FEATHERS!!', 'BZZZT!!', 'NOOT-ZAP!!', '1000 VOLTS!!'],
  voidHeld: ['I CANNOT FLYYY!!', 'FLIGHTLESS BIRD!!', 'PUT ME DOWN!!', 'SO HIGH!!'],
  voidFall: ['I STILL CANNOT FLYYY!!', 'NOOOOOOOT!!', 'BYEEEE!!'],
  splat: ['NOOT!', 'SPLAT!', 'BONK!', 'SQUAWK!', 'WHAM!', 'THWACK!'],
};

// 11-point compact penguin skeleton:
// 0 head, 1 chest/neck, 2 hip, 3/4 left flipper, 5/6 right flipper, 7/8 left foot, 9/10 right foot.
const BONES = [
  [1, 0, 0.21, 'neck'],
  [2, 1, 0.25, 'waist'],
  [1, 3, 0.13, 'lArm'],
  [3, 4, 0.12, 'lForearm'],
  [1, 5, 0.13, 'rArm'],
  [5, 6, 0.12, 'rForearm'],
  [2, 7, 0.11, 'lLeg'],
  [7, 8, 0.10, 'lShin'],
  [2, 9, 0.11, 'rLeg'],
  [9, 10, 0.10, 'rShin'],
];

const RADII = [0.165, 0.11, 0.13, 0.055, 0.058, 0.055, 0.058, 0.052, 0.060, 0.052, 0.060];

const BEAK = '#f59b23';
const BEAK_DARK = '#d6761a';
const FOOT = '#f2951d';
const HAT_RED = '#d6262b';
const HAT_SHADE = '#a3161f';
const FUR = '#fff8eb';
const FUR_SHADE = '#dfd3bd';

// Blend a #rrggbb colour toward white (k > 0) or black (k < 0), returning #rrggbb.
function tint(hex, k) {
  const t = k >= 0 ? 255 : 0;
  const a = Math.abs(k);
  let out = '#';
  for (let i = 1; i < 7; i += 2) {
    const v = Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - a) + t * a);
    out += v.toString(16).padStart(2, '0');
  }
  return out;
}

// Tapered capsule between two screen points (radius ra at a, rb at b).
function taperPath(ctx, a, b, ra, rb) {
  const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
  ctx.beginPath();
  ctx.arc(a.sx, a.sy, ra, ang + Math.PI * 0.5, ang + Math.PI * 1.5);
  ctx.arc(b.sx, b.sy, rb, ang - Math.PI * 0.5, ang + Math.PI * 0.5);
  ctx.closePath();
}

export class Penguin extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.84, 0.94);
    super(x, y, {
      ...opts,
      species: 'penguin',
      mass: 0.78,
      scale,
      L: 78 * scale,
      maxHp: 82,
      speed: rand(48, 66),
    });

    this.palette = opts.palette ?? pick(PENGUIN_PALETTES);
    this.penguinName = this.palette.name;

    // Sign-cleaning state (when perched behind/on the shared countdown sign!)
    this.onSign = Boolean(opts.onSign);
    this.signMode = this.onSign ? 'peek' : null; // 'peek' | 'hopOver' | 'clean' | 'retreat'
    this.behindSign = this.onSign;
    this.doneOnSign = false;
    this.signSide = opts.signSide ?? (Math.random() < 0.5 ? -1 : 1); // -1 left edge, +1 right edge
    this.signLx = opts.signLx ?? this.signSide * 192;
    this.signLy = opts.signLy ?? rand(-18, 22);
    this.signTargetLx = this.signLx;
    this.signTargetLy = this.signLy;
    this.signMessId = null;
    this.peekTimer = 0;
    this.hopProg = 0;
    this.scrubTimer = 0;
    this.scrubActionTimer = 0;
    this.isScrubbing = false;
    this.panicRetreat = false;
    this.hasSponge = this.onSign;
    this.signRopeX = this.signLx;

    // Floor AI state (once detached into a room)
    this.aiMode = 'roam';
    this.goalX = x;
    this.goalY = y;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);

    // Floppy Santa-hat spring (stepped in _stepHat at render time)
    this.hatSway = -this.dir * 0.5;
    this.hatSwayVel = 0;
    this._hatT = null;
    this._hatPx = 0;
    this._hatPy = 0;

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.44, stiff: 0.14 }, opts);
  }

  getLines(category) {
    return PENGUIN_LINES[category] || super.getLines(category);
  }

  getHeadTopPad() {
    return 22 * this.scale; // room for the Santa hat
  }

  getTearStretchFactor() {
    return 1.38;
  }

  getSeverWord(bone) {
    if (bone.kind === 'neck') return 'DECAP!';
    if (bone.kind === 'lArm' || bone.kind === 'rArm' || bone.kind === 'lForearm' || bone.kind === 'rForearm') {
      return 'FLIP!';
    }
    return pick(['RIP!', 'NOOT!', 'SPLAT!']);
  }

  playGrabSfx(audio) {
    audio.playPenguinScream(1.05);
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playPenguinScream(panicLevel);
  }

  emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx) {
    super.emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx);
    const fCount = Math.round(2 + intensity * 5);
    fx.burstFeathers3D(pt.x, pt.y, pt.z, fCount, nx * 95, ny * 95, Math.max(50, nz * 90 + 90));
  }

  emitSeverParticles(a, b, popX, popY, isAntler, iso, fx) {
    super.emitSeverParticles(a, b, popX, popY, isAntler, iso, fx);
    fx.burstFeathers3D(a.x, a.y, a.z, 10, popX * 0.4, popY * 0.4, 150);
  }

  // Convert a sign-perched penguin cleanly into a live 3D room ragdoll!
  detachFromSign(sign, iso, fx, audio, opts = {}) {
    if (!this.onSign) return;
    this.onSign = false;
    this.behindSign = false;
    this.signMode = null;
    this.signMessId = null;
    this.hasSponge = false;
    this.isScrubbing = false;

    // Sync one last time so all 11 points sit at exact screen pixels on the sign before detaching
    this.syncSignPose(sign, iso, performance.now() * 0.001);

    const svx = (opts.svx ?? sign.vx) || 0;
    const svy = (opts.svy ?? sign.vy) || 0;
    const vx3 = clamp((svx / (2 * iso.isoX)) * 0.65 + rand(-90, 90), -900, 900);
    const vy3 = clamp((-svx / (2 * iso.isoX)) * 0.65 + rand(-90, 90), -900, 900);
    const vz3 = clamp(-svy * 0.55 + rand(60, 170), -300, 650);

    this.state = 'rag';
    this.fear = Math.max(this.fear, rand(5.5, 8.5));
    this.settle = 0;
    for (const pt of this.p) {
      pt.pin = false;
      setPointVel3D(pt, vx3 + rand(-55, 55), vy3 + rand(-55, 55), vz3 + rand(-40, 40));
    }

    if (!opts.silent && fx && audio) {
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 32, pick(PENGUIN_LINES.grab), true, this.p[0]);
      audio.playPenguinScream(1.1);
    }
  }

  // Place all 11 Verlet points in 3D space so their screen projection sits at exact sign-local coords.
  syncSignPose(sign, iso, t) {
    const s = this.scale;
    const wp = sign.localToWorld(this.signLx, this.signLy);
    const base = screenToIsoGrabTarget(iso, wp.x, wp.y, 200, 14);
    const baseScr = isoToScreen(iso, base.x, base.y, base.z);
    // Keep exact pixel alignment with (wp.x, wp.y)
    const errX = wp.x - baseScr.sx;
    const errY = wp.y - baseScr.sy;
    const bx = base.x + errX / (2 * iso.isoX);
    const by = base.y - errX / (2 * iso.isoX);
    const bz = base.z - errY;

    const ang = sign.angle;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const waddle = this.signMode === 'clean' && !this.isScrubbing
      ? Math.sin(t * 9.5 + this.id) * 0.14
      : this.signMode === 'peek'
        ? this.signSide * 0.24 // Cute curious lean sideways out from behind the sign edge!
        : 0;
    const totalAng = ang + waddle;
    const c = Math.cos(totalAng);
    const sn = Math.sin(totalAng);

    // Map local upright penguin pixel offsets (lx right, ly down) into 3D iso coords
    const setPt = (idx, lx, ly) => {
      const dsx = lx * c - ly * sn;
      const dsy = lx * sn + ly * c;
      const dxIso = dsx / (2 * iso.isoX);
      const pt = this.p[idx];
      pt.x = bx + dxIso;
      pt.y = by - dxIso;
      pt.z = bz - dsy;
      pt.px = pt.x;
      pt.py = pt.y;
      pt.pz = pt.z;
    };

    const bob = this.isScrubbing
      ? Math.sin(t * 14 + this.id) * 1.6 * s
      : Math.sin(t * 4.5 + this.id) * 1.0 * s;

    // 0 head, 1 chest, 2 hip (matched to BONES rest lengths so grabbing off sign never stretches!)
    setPt(2, 0, 9 * s + bob);
    setPt(1, 0, -9 * s + bob);
    setPt(0, this.dir * 0.8 * s, -24 * s + bob);

    // Flippers (left = 3/4, right = 5/6)
    if (this.isScrubbing) {
      const sx = Math.cos(t * 16 + this.id) * 4.8 * s;
      const sy = Math.sin(t * 16 + this.id) * 3.8 * s;
      // Left flipper bracing on the sign
      setPt(3, -9.5 * s, -5 * s + bob);
      setPt(4, -14 * s, 2 * s + bob);
      // Right flipper scrubbing vigorously with sponge!
      setPt(5, 9.5 * s + sx * 0.45, -6 * s + sy * 0.45 + bob);
      setPt(6, 14.5 * s + sx, -2 * s + sy + bob);
    } else if (this.signMode === 'peek') {
      // Peeking flippers gripping the side rim of the sign
      setPt(3, -9.5 * s, -6 * s);
      setPt(4, -13 * s, 1 * s);
      setPt(5, 9.5 * s, -6 * s);
      setPt(6, 13 * s, 1 * s);
    } else {
      const flap = Math.sin(t * 11 + this.id) * 3.8 * s;
      setPt(3, -9.5 * s, -5 * s + bob);
      setPt(4, -15 * s, 1 * s - flap + bob);
      setPt(5, 9.5 * s, -5 * s + bob);
      setPt(6, 15 * s, 1 * s + flap + bob);
    }

    // Short dangling webbed feet (7/8 left, 9/10 right)
    const kick = this.signMode === 'hopOver' || this.panicRetreat
      ? Math.sin(t * 18 + this.id) * 4 * s
      : Math.sin(t * 6 + this.id) * 1.5 * s;
    setPt(7, -5.5 * s, 15.5 * s + bob);
    setPt(8, -6 * s, 22 * s + kick + bob);
    setPt(9, 5.5 * s, 15.5 * s + bob);
    setPt(10, 6 * s, 22 * s - kick + bob);

    this.x = bx;
    this.y = by;
    // Save top-rim attachment point for safety rope
    const topRim = sign.localToWorld(this.signLx, -sign.h * 0.5 + 3);
    this.signRopeAnchorX = topRim.x;
    this.signRopeAnchorY = topRim.y;
    this.signCos = cosA;
    this.signSin = sinA;
  }

  // Update AI while perched on the shared countdown sign.
  // Returns 'detach' if shaken loose, 'done' if cleanly retreated behind the sign, or null.
  updateOnSign(dt, t, sign, iso, fx, audio, otherSignPenguins, chaosNow) {
    const halfW = sign.w * 0.5;
    const halfH = sign.h * 0.5;
    this.speechCooldown = Math.max(0, this.speechCooldown - dt);

    // 1. Shaken off or sign grabbed/detached -> tumble straight into the room as a 3D ragdoll!
    const signShaken =
      sign.intactRopeCount < 2 ||
      sign.reeling ||
      Math.hypot(sign.vx, sign.vy) > 175 ||
      Math.abs(sign.vAngle) > 1.45 ||
      Math.abs(sign.angle) > 0.32;

    if (signShaken) {
      this.detachFromSign(sign, iso, fx, audio);
      return 'detach';
    }

    // 2. If chaos erupts in the room while peacefully cleaning, panic-retreat behind the sign!
    if (chaosNow && this.signMode !== 'retreat') {
      this.signMode = 'retreat';
      this.panicRetreat = true;
      this.isScrubbing = false;
      this.signMessId = null;
      if (this.speechCooldown <= 0) {
        this.speechCooldown = 2.5;
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, Math.max(36, scr.sy - 34), pick(PENGUIN_LINES.retreat), true, this.p[0], -34);
        audio.playPenguinChirp(0.85);
      }
    }

    const messes = fx.signMesses || [];

    if (this.signMode === 'peek') {
      this.behindSign = true;
      this.isScrubbing = false;
      this.peekTimer += dt;
      // Peek sideways out from behind the left or right edge of the wooden sign!
      const targetX = this.signSide * (halfW + 13 * this.scale);
      this.signLx += (targetX - this.signLx) * Math.min(1, dt * 6.5);
      this.dir = this.signSide;

      if (this.peekTimer > 0.28 && this.speechCooldown <= 0) {
        this.speechCooldown = rand(4.5, 8.0);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, Math.max(36, scr.sy - 34), pick(PENGUIN_LINES.peek), false, this.p[0], -34);
        audio.playPenguinChirp(0.55);
      }

      if (messes.length === 0) {
        this.signMode = 'retreat';
      } else if (this.peekTimer >= 0.95) {
        this.signMode = 'hopOver';
        this.hopProg = 0;
      }
    } else if (this.signMode === 'hopOver') {
      this.isScrubbing = false;
      this.hopProg = Math.min(1, this.hopProg + dt / 0.36);
      const arc = Math.sin(this.hopProg * Math.PI);
      const startX = this.signSide * (halfW + 13 * this.scale);
      const endX = this.signSide * (halfW - 22 * this.scale);
      this.signLx = startX + (endX - startX) * this.hopProg + this.signSide * arc * 16 * this.scale;
      this.dir = -this.signSide;
      if (this.hopProg >= 0.45) {
        this.behindSign = false;
      }
      if (this.hopProg >= 1) {
        this.signMode = 'clean';
        this.behindSign = false;
        this.hasSponge = true;
      }
    } else if (this.signMode === 'clean') {
      this.behindSign = false;
      this.hasSponge = true;

      // Pick or validate a target blood stain on the sign
      let mess = messes.find((m) => m.id === this.signMessId) || null;
      if (!mess && messes.length > 0) {
        const claimed = new Set();
        for (const other of otherSignPenguins) {
          if (other !== this && other.onSign && other.signMessId != null) claimed.add(other.signMessId);
        }
        let best = null;
        let bestD = Infinity;
        for (const m of messes) {
          if (claimed.has(m.id) && messes.length > claimed.size) continue;
          const mx = m.x - halfW;
          const my = m.y - halfH;
          const d = Math.hypot(mx - this.signLx, my - this.signLy);
          if (d < bestD) { bestD = d; best = m; }
        }
        mess = best || messes[0];
        this.signMessId = mess ? mess.id : null;
      }

      if (!mess) {
        this.isScrubbing = false;
        this.signMode = 'retreat';
        if (this.speechCooldown <= 0) {
          this.speechCooldown = 3.0;
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, Math.max(36, scr.sy - 34), pick(PENGUIN_LINES.done), false, this.p[0], -34);
          audio.playPenguinChirp(0.6);
        }
      } else {
        const tx = clamp(mess.x - halfW - 10 * this.scale, -halfW + 24, halfW - 24);
        const ty = clamp(mess.y - halfH + 8 * this.scale, -halfH + 18, halfH - 12);
        const dx = tx - this.signLx;
        const dy = ty - this.signLy;
        const dist = Math.hypot(dx, dy);

        if (dist > 14) {
          this.isScrubbing = false;
          const spd = 112;
          const step = Math.min(dist, spd * dt);
          this.signLx += (dx / dist) * step;
          this.signLy += (dy / dist) * step;
          if (Math.abs(dx) > 4) this.dir = dx >= 0 ? 1 : -1;
        } else {
          this.isScrubbing = true;
          this.dir = 1;
          this.scrubActionTimer += dt;
          if (this.scrubActionTimer >= 0.42) {
            this.scrubActionTimer = 0;
            const finished = fx.scrubSignMess(mess.id, 0.28);
            audio.playMopSoft();

            // Emit soap bubbles & sparkles right at the sponge!
            const spongePt = this.p[6];
            fx.emitSoapBubbles3D(spongePt.x, spongePt.y, spongePt.z, 3);
            if (Math.random() < 0.45) {
              fx.emitCraftSparkle3D(spongePt.x, spongePt.y, spongePt.z, '#c7f4ff', 2);
            }

            if (this.speechCooldown <= 0 && Math.random() < 0.28) {
              this.speechCooldown = rand(4.5, 8.5);
              const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
              fx.addSpeechPopup(scr.sx, Math.max(36, scr.sy - 34), pick(PENGUIN_LINES.clean), false, this.p[0], -34);
              if (Math.random() < 0.45) audio.playPenguinChirp(0.45);
            }
            if (finished) {
              this.signMessId = null;
              this.isScrubbing = false;
            }
          }
        }
      }
    } else if (this.signMode === 'retreat') {
      this.isScrubbing = false;
      const retreatSpd = this.panicRetreat ? 260 : 155;
      const exitSide = this.signLx >= 0 ? 1 : -1;
      this.signSide = exitSide;
      if (!this.behindSign) {
        const edgeX = exitSide * (halfW + 14 * this.scale);
        const dx = edgeX - this.signLx;
        this.dir = exitSide;
        if (Math.abs(dx) > 5) {
          this.signLx += Math.sign(dx) * Math.min(Math.abs(dx), retreatSpd * dt);
        } else {
          this.behindSign = true;
        }
      } else {
        const hideX = exitSide * (halfW - 34 * this.scale);
        const dx = hideX - this.signLx;
        this.signLx += Math.sign(dx) * Math.min(Math.abs(dx), retreatSpd * dt);
        if (Math.abs(hideX - this.signLx) < 4) {
          this.doneOnSign = true;
          return 'done';
        }
      }
    }

    this.syncSignPose(sign, iso, t);
    return null;
  }

  onGrab(pointIndex, iso, fx, audio) {
    if (this.onSign) {
      this.onSign = false;
      this.behindSign = false;
      this.signMode = null;
      this.signMessId = null;
      this.hasSponge = false;
      this.isScrubbing = false;
    }
    super.onGrab(pointIndex, iso, fx, audio);
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive || this.onSign) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(4.5, 7.5));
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
        fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(PENGUIN_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.45) this.playScreamSfx(audio, 0.9);
      }
    }
  }

  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const sx = -fy;
    const sy = fx;
    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.22) {
      this.dir = screenDx > 0 ? 1 : -1;
    }

    const ph = this.phase;
    const T = this.tp;
    const fr = 0.060 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const moving = this.moving;

    const stride = moving ? (scared ? 0.11 : 0.085) * L : 0.015 * L;
    const lift = moving ? (scared ? 0.068 : 0.048) * L : 0;
    const sn = moving ? Math.sin(ph) : 1;
    const cs = moving ? Math.cos(ph) : 0;
    const waddleTilt = moving ? Math.sin(ph) * (scared ? 0.06 : 0.045) * L : 0;
    const bob = moving ? Math.abs(sn) * 0.025 * L : Math.sin(t * 4.5 + this.id) * 0.008 * L;

    const hx = this.x;
    const hy = this.y;
    const hz = 0.20 * L + bob;

    // 2 hip, 1 chest, 0 head (with cute side-to-side waddle lean!)
    T[2][0] = hx; T[2][1] = hy; T[2][2] = hz;
    T[1][0] = hx + sx * waddleTilt * 0.6;
    T[1][1] = hy + sy * waddleTilt * 0.6;
    T[1][2] = hz + 0.24 * L;
    T[0][0] = T[1][0] + sx * waddleTilt * 0.5 + fx * 0.02 * L;
    T[0][1] = T[1][1] + sy * waddleTilt * 0.5 + fy * 0.02 * L;
    T[0][2] = T[1][2] + 0.21 * L;

    const placeLimb = (midIdx, endIdx, ax, ay, az, endFwd, endSide, endZ, l1, l2, bend) => {
      const ex = ax + fx * endFwd + sx * endSide;
      const ey = ay + fy * endFwd + sy * endSide;
      const dx = ex - ax;
      const dy = ey - ay;
      const horiz = Math.hypot(dx, dy) || 1e-4;
      const [mf, mz] = solveIK2D(0, az, horiz, endZ, l1, l2, bend);
      const u = mf / horiz;
      T[midIdx][0] = ax + dx * u;
      T[midIdx][1] = ay + dy * u;
      T[midIdx][2] = mz;
      T[endIdx][0] = ex;
      T[endIdx][1] = ey;
      T[endIdx][2] = endZ;
    };

    const lFootFwd = moving ? cs * stride : 0.015 * L;
    const rFootFwd = moving ? -cs * stride : -0.015 * L;
    const lFootZ = moving ? fr + Math.max(0, sn) * lift : fr;
    const rFootZ = moving ? fr + Math.max(0, -sn) * lift : fr;
    placeLimb(7, 8, hx, hy, hz, lFootFwd, -0.075 * L, lFootZ, 0.11 * L, 0.10 * L, 1);
    placeLimb(9, 10, hx, hy, hz, rFootFwd, 0.075 * L, rFootZ, 0.11 * L, 0.10 * L, 1);

    const nx = T[1][0], ny = T[1][1], nz = T[1][2];
    if (scared) {
      const flap = Math.sin(t * 24 + this.id) * 0.11 * L;
      placeLimb(3, 4, nx, ny, nz, 0.02 * L, -0.22 * L, nz + 0.08 * L + flap, 0.13 * L, 0.12 * L, -1);
      placeLimb(5, 6, nx, ny, nz, 0.02 * L, 0.22 * L, nz + 0.08 * L - flap, 0.13 * L, 0.12 * L, -1);
    } else {
      const swing = moving ? Math.sin(ph) * 0.05 * L : Math.sin(t * 4 + this.id) * 0.02 * L;
      placeLimb(3, 4, nx, ny, nz, 0.01 * L, -0.19 * L, nz - 0.10 * L + swing, 0.13 * L, 0.12 * L, -1);
      placeLimb(5, 6, nx, ny, nz, 0.01 * L, 0.19 * L, nz - 0.10 * L - swing, 0.13 * L, 0.12 * L, -1);
    }
  }

  _pickRoamGoal(walkBounds, obstacles) {
    const pad = 16;
    for (let attempt = 0; attempt < 10; attempt++) {
      const rx = rand(walkBounds.minX + 26, walkBounds.maxX - 26);
      const ry = rand(walkBounds.minY + 26, walkBounds.maxY - 26);
      const safe = resolveFloorPoint(rx, ry, walkBounds, obstacles, pad);
      if (Math.hypot(safe.x - this.x, safe.y - this.y) > 70) {
        this.goalX = safe.x;
        this.goalY = safe.y;
        this.stuckTimer = 0;
        this.lastProgressDist = Math.hypot(safe.x - this.x, safe.y - this.y);
        return;
      }
    }
    this.goalX = clamp(this.x + rand(-90, 90), walkBounds.minX + 20, walkBounds.maxX - 20);
    this.goalY = clamp(this.y + rand(-90, 90), walkBounds.minY + 20, walkBounds.maxY - 20);
  }

  _steerStep(dt, speed, env, threats, isPanic) {
    const { walkBounds, obstacles, actors = [] } = env;
    let desX = 0;
    let desY = 0;

    if (isPanic) {
      let awayX = 0;
      let awayY = 0;
      for (const th of threats) {
        const dx = this.x - th.x;
        const dy = this.y - th.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < th.avoidR) {
          const w = (1 - d / th.avoidR) * (1 - d / th.avoidR) * 3.0;
          awayX += (dx / d) * w;
          awayY += (dy / d) * w;
        }
      }
      if (Math.hypot(awayX, awayY) > 0.05) {
        desX = awayX;
        desY = awayY;
      } else {
        desX = Math.cos(this.heading);
        desY = Math.sin(this.heading);
      }
    } else {
      const gx = this.goalX - this.x;
      const gy = this.goalY - this.y;
      const gd = Math.hypot(gx, gy) || 1;
      desX = gx / gd;
      desY = gy / gd;
    }

    // Softly keep away from walls & other actors
    const edgePad = 36;
    if (this.x < walkBounds.minX + edgePad) desX += 1.4;
    if (this.x > walkBounds.maxX - edgePad) desX -= 1.4;
    if (this.y < walkBounds.minY + edgePad) desY += 1.4;
    if (this.y > walkBounds.maxY - edgePad) desY -= 1.4;

    for (const other of actors) {
      if (other === this || !other.alive || other.state === 'rag' || other.onSign) continue;
      const dx = this.x - other.x;
      const dy = this.y - other.y;
      const d = Math.hypot(dx, dy);
      if (d > 1 && d < 42) {
        const w = (1 - d / 42) * 1.4;
        desX += (dx / d) * w;
        desY += (dy / d) * w;
      }
    }

    const dm = Math.hypot(desX, desY);
    if (dm > 1e-4) {
      desX /= dm;
      desY /= dm;
    } else {
      desX = Math.cos(this.heading);
      desY = Math.sin(this.heading);
    }

    const blend = Math.min(1, dt * (isPanic ? 10 : 7));
    this.smoothSteerX += (desX - this.smoothSteerX) * blend;
    this.smoothSteerY += (desY - this.smoothSteerY) * blend;
    const sm = Math.hypot(this.smoothSteerX, this.smoothSteerY) || 1;
    const targetAng = Math.atan2(this.smoothSteerY / sm, this.smoothSteerX / sm);
    this.heading += angleDiff(targetAng, this.heading) * Math.min(1, dt * (isPanic ? 11 : 7.5));

    const nx = this.x + Math.cos(this.heading) * speed * dt;
    const ny = this.y + Math.sin(this.heading) * speed * dt;
    const safe = resolveFloorPoint(nx, ny, walkBounds, obstacles, 14);
    const moved = Math.hypot(safe.x - this.x, safe.y - this.y);
    this.x = safe.x;
    this.y = safe.y;
    this.moving = moved > speed * dt * 0.12;
    this.phase += dt * (isPanic ? 15.5 : 9.8);
  }

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    if (this.onSign) return; // Managed by updateOnSign while perched on the countdown sign

    const { iso, walkBounds, obstacles, pointer, workshopThreat = 0 } = env;

    if (this.inOven) {
      this._stepInOven(dt, env, fx, audio);
      return;
    }

    if (this.inChimney) {
      this._stepInChimney(dt, env, scares, fx, audio);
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
        this.aiMode = this.fear > 0 ? 'flee' : 'roam';
        this.smoothSteerX = Math.cos(this.heading);
        this.smoothSteerY = Math.sin(this.heading);
        this._pickRoamGoal(walkBounds, obstacles);
      }
      return;
    }

    // Floor waddling AI (panicked or calm waddle around the room!)
    const threats = [];
    for (const sc of scares) threats.push({ x: sc.x, y: sc.y, avoidR: 180 });
    for (const gr of grabs.values()) threats.push({ x: gr.x, y: gr.y, avoidR: 210 });
    if (pointer && pointer.active && pointer.inRoom && (workshopThreat > 0.25 || grabs.size > 0 || this.fear > 0)) {
      threats.push({ x: pointer.floorX, y: pointer.floorY, avoidR: 150 });
    }

    if (this.fear > 0) this.fear = Math.max(0, this.fear - dt);
    const inDanger = this.onFire || this.fear > 0 || workshopThreat > 1.2 || grabs.size > 0;

    if (inDanger) {
      this.state = 'panic';
      this.aiMode = 'flee';
      this._steerStep(dt, this.speed * (this.onFire ? 2.1 : 1.7), env, threats, true);
      if (this.speechCooldown <= 0 && Math.random() < dt * 0.55) {
        this.speechCooldown = rand(2.6, 5.2);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(this.onFire ? PENGUIN_LINES.fire : PENGUIN_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.35) audio.playPenguinChirp(0.75);
      }
    } else {
      this.state = 'walk';
      this.aiMode = 'roam';
      if (this.pause > 0) {
        this.pause -= dt;
        this.moving = false;
      } else {
        const dist = Math.hypot(this.goalX - this.x, this.goalY - this.y);
        if (dist < 18 || this.stuckTimer > 1.8) {
          this.pause = rand(0.5, 1.4);
          this._pickRoamGoal(walkBounds, obstacles);
        } else {
          if (dist < this.lastProgressDist - 6) {
            this.lastProgressDist = dist;
            this.stuckTimer = 0;
          } else {
            this.stuckTimer += dt;
          }
          this._steerStep(dt, this.speed, env, threats, false);
        }
      }
      if (this.speechCooldown <= 0 && Math.random() < dt * 0.22) {
        this.speechCooldown = rand(4.5, 9.0);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(PENGUIN_LINES.calm), false, this.p[0]);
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
    // Root at chest/torso (1 = S[1].b) so cutting the waist cleanly detaches hip+legs without stretching the body!
    const connected = new Set([1]);
    if (!this.s[1].cut) connected.add(2);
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

  // Floppy Santa-hat spring, stepped from render time so it keeps swaying on the sign, on the
  // floor, mid-ragdoll and on a severed head alike.
  _stepHat(hp, headAng, time) {
    const dt = this._hatT == null ? 0 : clamp(time - this._hatT, 0, 0.05);
    if (dt > 0) {
      const hvx = (hp.sx - this._hatPx) / dt;
      const hvy = (hp.sy - this._hatPy) / dt;
      const lvx = hvx * Math.cos(-headAng) - hvy * Math.sin(-headAng);
      const rest = this.state === 'rag' && !this.onSign ? 0.2 : this.dir * 0.5;
      const target = clamp(-lvx * 0.0014 - rest, -1.35, 1.35);
      const acc = (target - this.hatSway) * 58 - this.hatSwayVel * 7.5;
      this.hatSwayVel += acc * dt;
      this.hatSway = clamp(this.hatSway + this.hatSwayVel * dt, -1.55, 1.55);
    }
    this._hatT = time;
    this._hatPx = hp.sx;
    this._hatPy = hp.sy;
  }

  _cols() {
    const sh = (hex) => this._shadeBurn(hex);
    const pal = this.palette;
    return {
      feather: sh(pal.feather),
      featherLite: sh(tint(pal.feather, 0.2)),
      belly: sh(pal.belly),
      bellyShade: sh('#d3dfee'),
      beak: sh(BEAK),
      beakDark: sh(BEAK_DARK),
      foot: sh(FOOT),
      scarf: sh(pal.scarf),
      scarfDark: sh(tint(pal.scarf, -0.22)),
      stripe: sh(pal.stripe),
      // The Santa hat is red unless the penguin has been dunked in a paint vat (palette.hat)
      hat: sh(pal.hat || HAT_RED),
      hatShade: sh(pal.hat ? tint(pal.hat, -0.25) : HAT_SHADE),
      fur: sh(FUR),
      furShade: sh(FUR_SHADE),
    };
  }

  // Independent depth-sorted detached flippers, legs & head when torn apart!
  getDetachedRenderables(iso, time) {
    if (!this.s.some((b) => b.cut && !b.soft)) return null;
    const connected = this._getConnectedSet();
    const P = this.p;
    const S = this.s;
    const s = this.scale;
    const out = [];

    const pushSeg = (bone, kind) => {
      const pa = P[bone.a];
      const pb = P[bone.b];
      const pad = 8;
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
          const c = this._cols();
          ctx.save();
          ctx.globalAlpha = this.alpha;
          if (kind === 'upper') this._drawFlipper(ctx, [[sa, sb, 4.6 * s, 4.4 * s]], c, s);
          else if (kind === 'lower') this._drawFlipper(ctx, [[sa, sb, 4.4 * s, 2.6 * s]], c, s);
          else {
            this._drawSeg(ctx, sa, sb, (kind === 'shin' ? 5.0 : 5.6) * s, c.foot);
            if (kind === 'shin') this._drawWebbedFoot(ctx, sa, sb, s, c);
          }
          if (bone.cut || (S[1].cut && bone.a === 2)) this._drawStump(ctx, sa, 3.6 * s);
          ctx.restore();
        },
      });
    };

    const segSpecs = [
      [2, 'upper'], [3, 'lower'], [4, 'upper'], [5, 'lower'],
      [6, 'thigh'], [7, 'shin'], [8, 'thigh'], [9, 'shin'],
    ];
    for (const [bIdx, kind] of segSpecs) {
      if (!connected.has(S[bIdx].b)) pushSeg(S[bIdx], kind);
    }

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
          ctx.save();
          ctx.globalAlpha = this.alpha;
          this._drawStump(ctx, scrN, 4.6 * s);
          this._drawHead(ctx, scrH, scrN, time);
          ctx.restore();
        },
      });
    }

    return out.length > 0 ? out : null;
  }

  _drawSeg(ctx, a, b, w, color) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = w + 4.4;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
  }

  // Tapered flipper built from one or two [from, to, radiusFrom, radiusTo] parts. All outlines are
  // inked before any fill so the elbow joint reads as one smooth paddle.
  _drawFlipper(ctx, parts, c, s) {
    if (parts.length === 0) return;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.0;
    for (const [a, b, ra, rb] of parts) { taperPath(ctx, a, b, ra, rb); ctx.stroke(); }
    ctx.fillStyle = c.feather;
    for (const [a, b, ra, rb] of parts) { taperPath(ctx, a, b, ra, rb); ctx.fill(); }
    // Soft sheen along the paddle
    const [a, b] = parts[parts.length - 1];
    ctx.strokeStyle = c.featherLite;
    ctx.lineWidth = 1.5 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.sx + (b.sx - a.sx) * 0.1, a.sy + (b.sy - a.sy) * 0.1);
    ctx.lineTo(a.sx + (b.sx - a.sx) * 0.75, a.sy + (b.sy - a.sy) * 0.75);
    ctx.stroke();
  }

  // Three-toed webbed foot fanning out along the shin direction.
  _drawWebbedFoot(ctx, ankle, foot, s, c, splay = 0) {
    // Toes turn outward (duck-footed) on whichever side of the body the foot sits
    const ang = Math.atan2(foot.sy - ankle.sy, foot.sx - ankle.sx) - splay * 0.55;
    const toes = [[3.4, -3.5, -0.55], [5.0, 0, 0], [3.4, 3.5, 0.55]];
    ctx.save();
    ctx.translate(foot.sx, foot.sy);
    ctx.rotate(ang);
    const lobes = (paint) => {
      ctx.beginPath(); ctx.arc(0, 0, 3.3 * s, 0, Math.PI * 2); paint();
      for (const [tx, ty, rot] of toes) {
        ctx.beginPath(); ctx.ellipse(tx * s, ty * s, 4.5 * s, 2.2 * s, rot, 0, Math.PI * 2); paint();
      }
    };
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.4;
    lobes(() => ctx.stroke());
    ctx.fillStyle = c.foot;
    lobes(() => ctx.fill());
    // Webbing creases
    ctx.strokeStyle = c.beakDark;
    ctx.lineWidth = 1.1 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1.5 * s, -1.2 * s); ctx.lineTo(5.2 * s, -2.1 * s);
    ctx.moveTo(1.5 * s, 1.2 * s); ctx.lineTo(5.2 * s, 2.1 * s);
    ctx.stroke();
    ctx.restore();
  }

  _drawHead(ctx, hp, nk, time) {
    const s = this.scale;
    const c = this._cols();
    const burn = this.burnAmount;
    const headAng = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;
    this._stepHat(hp, headAng, time);

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(headAng);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Round glossy head
    ctx.fillStyle = c.feather;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14.4 * s, 13.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = c.featherLite;
    ctx.lineWidth = 1.7 * s;
    ctx.beginPath();
    ctx.arc(0, 0, 11.6 * s, Math.PI * (this.dir >= 0 ? 0.92 : -0.14), Math.PI * (this.dir >= 0 ? 1.14 : 0.08));
    ctx.stroke();

    // Heart-shaped snowy face mask
    ctx.fillStyle = this.hurtFlash > 0 ? '#ffd9d9' : c.belly;
    ctx.beginPath();
    ctx.moveTo(0, -4.4 * s);
    ctx.bezierCurveTo(3 * s, -8.8 * s, 11.7 * s, -7.2 * s, 11.3 * s, 0.4 * s);
    ctx.bezierCurveTo(10.9 * s, 6.6 * s, 5 * s, 9.9 * s, 0, 10.3 * s);
    ctx.bezierCurveTo(-5 * s, 9.9 * s, -10.9 * s, 6.6 * s, -11.3 * s, 0.4 * s);
    ctx.bezierCurveTo(-11.7 * s, -7.2 * s, -3 * s, -8.8 * s, 0, -4.4 * s);
    ctx.fill();

    if (this.alive && burn < 0.5) {
      ctx.fillStyle = 'rgba(255, 122, 148, 0.5)';
      ctx.beginPath();
      ctx.ellipse(-8 * s, 4.3 * s, 2.6 * s, 1.7 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(8 * s, 4.3 * s, 2.6 * s, 1.7 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath();
      ctx.arc(g.u * 8 * s, g.v * 6 * s + 2.5 * s, g.r * 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    const calmLook = this.onSign || this.state === 'walk' || this.state === 'panic';
    const eyeShift = calmLook ? this.dir * 1.4 * s : 0;
    const eyeY = -1.2 * s;
    const eyes = [-5.0 * s + eyeShift, 5.0 * s + eyeShift];
    const isScared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.panicRetreat || this.hasImpaledPoint || this.onFire;
    const beakX = eyeShift * 0.7;
    let beakOpen = false;
    let tongueOut = false;

    if (!this.alive) {
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK;
      ctx.lineWidth = 2.1 * s;
      for (const ex of eyes) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.4 * s, eyeY - 2.4 * s); ctx.lineTo(ex + 2.4 * s, eyeY + 2.4 * s);
        ctx.moveTo(ex + 2.4 * s, eyeY - 2.4 * s); ctx.lineTo(ex - 2.4 * s, eyeY + 2.4 * s);
        ctx.stroke();
      }
      beakOpen = true;
      tongueOut = true;
    } else if (isScared) {
      for (const ex of eyes) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.arc(ex, eyeY, 3.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex + Math.sin(time * 38 + this.id) * 0.7, eyeY, 1.25 * s, 0, Math.PI * 2); ctx.fill();
      }
      beakOpen = true;
    } else if (this.dizzyTimer > 0 || (this.state === 'rag' && !this.onSign)) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.9 * s;
      for (const sd of [-1, 1]) {
        const ex = sd * 5 * s + eyeShift;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2.2 * s, eyeY - 2.2 * s);
        ctx.lineTo(ex - sd * 1.6 * s, eyeY);
        ctx.lineTo(ex + sd * 2.2 * s, eyeY + 2.2 * s);
        ctx.stroke();
      }
    } else if (this.isScrubbing) {
      // Happy squinty "^ ^" eyes while scrubbing away
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.9 * s;
      for (const ex of eyes) {
        ctx.beginPath();
        ctx.arc(ex, eyeY + 1.2 * s, 2.6 * s, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    } else {
      const blink = ((time + this.id * 0.37) % 3.4) < 0.11;
      for (const ex of eyes) {
        if (blink) {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.8 * s;
          ctx.beginPath(); ctx.moveTo(ex - 2.3 * s, eyeY); ctx.lineTo(ex + 2.3 * s, eyeY); ctx.stroke();
          continue;
        }
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.ellipse(ex, eyeY, 2.4 * s, 2.9 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ex - 0.8 * s, eyeY - 1.1 * s, 0.95 * s, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex + 0.9 * s, eyeY + 1.0 * s, 0.45 * s, 0, Math.PI * 2); ctx.fill();
      }
      if (this.hp < this.maxHp * 0.4) {
        // Worried little brows when badly hurt
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5 * s;
        for (const sd of [-1, 1]) {
          const ex = sd * 5 * s + eyeShift;
          ctx.beginPath();
          ctx.moveTo(ex - sd * 2.6 * s, eyeY - 5.2 * s);
          ctx.lineTo(ex + sd * 2.4 * s, eyeY - 3.8 * s);
          ctx.stroke();
        }
      }
    }

    // Two-tone beak (gapes wide in a squawk when scared, tongue lolling when dead)
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    if (beakOpen) {
      ctx.fillStyle = '#7d1a22';
      ctx.beginPath();
      ctx.ellipse(beakX, 5.6 * s, 4.1 * s, 4.2 * s, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff7f95';
      ctx.beginPath();
      if (tongueOut) ctx.ellipse(beakX + 1.6 * s, 8.6 * s, 2.2 * s, 3.2 * s, 0.25, 0, Math.PI * 2);
      else ctx.ellipse(beakX, 7.6 * s, 2.4 * s, 1.6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      if (tongueOut) ctx.stroke();
      ctx.fillStyle = c.beak;
      ctx.beginPath();
      ctx.moveTo(beakX - 5.2 * s, 3.5 * s);
      ctx.quadraticCurveTo(beakX, -1.3 * s, beakX + 5.2 * s, 3.5 * s);
      ctx.quadraticCurveTo(beakX, 5.3 * s, beakX - 5.2 * s, 3.5 * s);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = c.beak;
      ctx.beginPath();
      ctx.moveTo(beakX - 4.9 * s, 2.7 * s);
      ctx.quadraticCurveTo(beakX, 0.5 * s, beakX + 4.9 * s, 2.7 * s);
      ctx.quadraticCurveTo(beakX + 2.4 * s, 6.8 * s, beakX, 8.1 * s);
      ctx.quadraticCurveTo(beakX - 2.4 * s, 6.8 * s, beakX - 4.9 * s, 2.7 * s);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = c.beakDark;
      ctx.lineWidth = 1.2 * s;
      ctx.beginPath();
      ctx.moveTo(beakX - 3.1 * s, 4.3 * s);
      ctx.quadraticCurveTo(beakX, 5.7 * s, beakX + 3.1 * s, 4.3 * s);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(beakX - 1.7 * s, 2.5 * s, 1.5 * s, 0.75 * s, -0.2, 0, Math.PI * 2);
    ctx.fill();

    this._drawSantaHat(ctx, s, c);
    ctx.restore();
  }

  // Floppy red Santa hat with fluffy fur trim and a bouncy pom-pom (head-local coordinates).
  _drawSantaHat(ctx, s, c) {
    const sway = this.hatSway;
    const tipX = sway * 21 * s;
    const tipY = -(32 - Math.abs(sway) * 11.5) * s;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = c.hat;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    ctx.moveTo(-12.4 * s, -11.5 * s);
    ctx.quadraticCurveTo(-9 * s + tipX * 0.45, -36 * s, tipX, tipY);
    ctx.quadraticCurveTo(tipX * 0.5 + 8.5 * s, -23 * s, 12.4 * s, -11.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fold shadow along the droop
    ctx.strokeStyle = c.hatShade;
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(4.5 * s, -17 * s);
    ctx.quadraticCurveTo(tipX * 0.45 + 5.5 * s, -23.5 * s, tipX * 0.8, tipY + 3.2 * s);
    ctx.stroke();

    // Fluffy fur brim: a row of overlapping puffs, inked first then filled as one cloud
    const puffs = [];
    for (let i = 0; i < 7; i++) {
      const u = i / 6 - 0.5;
      puffs.push([u * 24.5 * s, (-12.4 + Math.abs(u) * 2.4 - (i % 2) * 0.6) * s, 3.4 * s]);
    }
    const cloud = (list, paint) => {
      for (const [px, py, pr] of list) {
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); paint();
      }
    };
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.0;
    cloud(puffs, () => ctx.stroke());
    ctx.fillStyle = c.fur;
    cloud(puffs, () => ctx.fill());
    ctx.strokeStyle = c.furShade;
    ctx.lineWidth = 1.2 * s;
    for (const [px, py, pr] of puffs) {
      ctx.beginPath(); ctx.arc(px, py, pr * 0.58, Math.PI * 0.15, Math.PI * 0.7); ctx.stroke();
    }

    // Pom-pom
    const pom = [[tipX, tipY, 4.3 * s]];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      pom.push([tipX + Math.cos(a) * 3.1 * s, tipY + Math.sin(a) * 3.1 * s, 2.5 * s]);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.6;
    cloud(pom, () => ctx.stroke());
    ctx.fillStyle = c.fur;
    cloud(pom, () => ctx.fill());
    ctx.strokeStyle = c.furShade;
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath(); ctx.arc(tipX, tipY, 2.9 * s, Math.PI * 0.1, Math.PI * 0.7); ctx.stroke();
  }

  _drawSponge(ctx, hand, s) {
    ctx.save();
    ctx.translate(hand.sx, hand.sy);
    ctx.rotate(-0.22);
    ctx.fillStyle = this.palette.sponge;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.roundRect(-8.5 * s, -5.5 * s, 17 * s, 11 * s, 3.5);
    ctx.fill();
    ctx.stroke();
    // Little sponge pores + soap suds
    ctx.fillStyle = this.palette.spongeEdge;
    for (const [px, py, pr] of [[-4, -1.5, 1.3], [1.5, 1.5, 1.5], [4.5, -2, 1.1], [-1, -2.5, 1.0]]) {
      ctx.beginPath(); ctx.arc(px * s, py * s, pr * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(235, 252, 255, 0.92)';
    ctx.strokeStyle = '#6ec8e8';
    ctx.lineWidth = 1.2;
    for (const [bx, by, br] of [[-6, -5, 3.0], [-2, -6.2, 2.6], [3, -5.5, 2.8]]) {
      ctx.beginPath(); ctx.arc(bx * s, by * s, br * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // Pear-shaped body outline in torso-local coords: origin at the chest, +y running down to the hip.
  _bodyPath(ctx, tl, s) {
    ctx.beginPath();
    ctx.moveTo(0, -7.5 * s);
    ctx.bezierCurveTo(10 * s, -7.5 * s, 15 * s, tl * 0.2, 15.6 * s, tl * 0.68);
    ctx.bezierCurveTo(16.2 * s, tl + 6.5 * s, 8 * s, tl + 9.5 * s, 0, tl + 9.5 * s);
    ctx.bezierCurveTo(-8 * s, tl + 9.5 * s, -16.2 * s, tl + 6.5 * s, -15.6 * s, tl * 0.68);
    ctx.bezierCurveTo(-15 * s, tl * 0.2, -10 * s, -7.5 * s, 0, -7.5 * s);
    ctx.closePath();
  }

  _bellyPath(ctx, bx, tl, s) {
    ctx.beginPath();
    ctx.moveTo(bx, -3.5 * s);
    ctx.bezierCurveTo(bx + 8.5 * s, -3.5 * s, bx + 11.4 * s, tl * 0.3, bx + 11.4 * s, tl * 0.72);
    ctx.bezierCurveTo(bx + 11.4 * s, tl + 5.4 * s, bx + 5 * s, tl + 7.6 * s, bx, tl + 7.6 * s);
    ctx.bezierCurveTo(bx - 5 * s, tl + 7.6 * s, bx - 11.4 * s, tl + 5.4 * s, bx - 11.4 * s, tl * 0.72);
    ctx.bezierCurveTo(bx - 11.4 * s, tl * 0.3, bx - 8.5 * s, -3.5 * s, bx, -3.5 * s);
    ctx.closePath();
  }

  _drawBody(ctx, nk, hp, s, c) {
    const dir = this.dir;
    const tl = clamp(Math.hypot(hp.sx - nk.sx, hp.sy - nk.sy), 12 * s, 23 * s);
    ctx.save();
    ctx.translate(nk.sx, nk.sy);
    ctx.rotate(Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) - Math.PI * 0.5);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Stubby tail feathers poking out behind
    ctx.fillStyle = c.feather;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-dir * 7 * s, tl + 3.5 * s);
    ctx.lineTo(-dir * 17.5 * s, tl + 10.8 * s);
    ctx.lineTo(-dir * 3 * s, tl + 9.2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    this._bodyPath(ctx, tl, s);
    ctx.fillStyle = c.feather;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // Sheen down the back
    ctx.fillStyle = c.featherLite;
    ctx.beginPath();
    ctx.ellipse(-dir * 13.6 * s, tl * 0.5, 2.3 * s, tl * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Snowy belly with a soft shaded underside
    const bx = dir * 1.5 * s;
    this._bellyPath(ctx, bx, tl, s);
    ctx.fillStyle = c.bellyShade;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = c.belly;
    ctx.beginPath();
    ctx.ellipse(bx + dir * 1.6 * s, tl * 0.42 - 2 * s, 11.2 * s, tl * 0.58 + 6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Fluffy chest ticks
    ctx.strokeStyle = c.bellyShade;
    ctx.lineWidth = 1.3 * s;
    for (const [tx, ty] of [[-3.4, 0], [3.4, 0], [0, 4.4]]) {
      ctx.beginPath();
      ctx.arc(bx + tx * s, tl * 0.5 + ty * s, 2.1 * s, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }

    // Blood stains & wounds soaking into the white belly
    if (this.bloodiness > 0.15) {
      const k = Math.min(1.2, this.bloodiness);
      ctx.fillStyle = 'rgba(184, 14, 24, 0.8)';
      ctx.beginPath();
      ctx.ellipse(bx - 2 * s, tl * 0.55, 5.2 * s * k, 4.0 * s * k, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(185, 14, 20, 0.82)';
    for (const g of this.gore) {
      if (g.part !== 'torso') continue;
      ctx.beginPath();
      ctx.arc(g.v * 8 * s, tl * (0.55 + g.u * 0.36), g.r * 3.6 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.hurtFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${this.hurtFlash * 0.55})`;
      ctx.fillRect(-20 * s, -10 * s, 40 * s, tl + 24 * s);
    }
    ctx.restore();

    this._bodyPath(ctx, tl, s);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    this._drawScarf(ctx, s, c);
    ctx.restore();
  }

  // Cosy striped scarf with a knot and two fringed tails (torso-local coords, wrapped at the chest).
  _drawScarf(ctx, s, c) {
    const dir = this.dir;
    const kx = dir * 7.6 * s;
    const ky = 1.6 * s;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';

    const tail = (rot, len) => {
      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate(rot);
      ctx.fillStyle = c.scarf;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.roundRect(-2.8 * s, 0, 5.6 * s, len * s, 1.6 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.stripe;
      ctx.fillRect(-1.9 * s, (len - 4.4) * s, 3.8 * s, 2.0 * s);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const fxp of [-1.6, 0, 1.6]) {
        ctx.moveTo(fxp * s, len * s); ctx.lineTo(fxp * s, (len + 1.9) * s);
      }
      ctx.stroke();
      ctx.restore();
    };
    const swing = -this.hatSway * 0.16;
    tail(-dir * 0.42 + swing, 8.4);
    tail(dir * 0.1 + swing, 12);

    const band = () => {
      ctx.beginPath();
      ctx.moveTo(-12.4 * s, -3.8 * s);
      ctx.quadraticCurveTo(0, -0.8 * s, 12.4 * s, -3.8 * s);
      ctx.lineTo(12.9 * s, 2.6 * s);
      ctx.quadraticCurveTo(0, 6.6 * s, -12.9 * s, 2.6 * s);
      ctx.closePath();
    };
    band();
    ctx.fillStyle = c.scarf;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = c.stripe;
    for (const sxp of [-9.2, -2.6, 4.0, 10.6]) {
      ctx.beginPath();
      ctx.moveTo((sxp - 0.4) * s, -6 * s);
      ctx.lineTo((sxp + 2.6) * s, -6 * s);
      ctx.lineTo((sxp + 1.2) * s, 8 * s);
      ctx.lineTo((sxp - 1.8) * s, 8 * s);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    band();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Knot
    ctx.fillStyle = c.scarfDark;
    ctx.beginPath();
    ctx.ellipse(kx, ky, 3.5 * s, 3.1 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Classic cartoon X-ray skeleton flash while being electrocuted.
  // `only` limits the skeleton to the live points; null draws the whole (still attached) penguin.
  _renderXray(ctx, scr, s, connected, only = null) {
    const S = this.s;
    const bodyOn = !only || only[S[1].b];
    const c0 = bodyOn ? scr[1] : this._shockCentre(scr, only);
    const auraR = (bodyOn ? 46 : 28) * s;
    const aura = ctx.createRadialGradient(c0.sx, c0.sy, auraR * 0.11, c0.sx, c0.sy, auraR);
    aura.addColorStop(0, 'rgba(94, 242, 255, 0.85)');
    aura.addColorStop(0.6, 'rgba(56, 217, 255, 0.35)');
    aura.addColorStop(1, 'rgba(56, 217, 255, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(c0.sx, c0.sy, auraR, 0, Math.PI * 2); ctx.fill();

    if (bodyOn) {
      const nk = scr[S[1].b];
      const hp = scr[S[1].a];
      const tl = clamp(Math.hypot(hp.sx - nk.sx, hp.sy - nk.sy), 12 * s, 23 * s);
      ctx.save();
      ctx.translate(nk.sx, nk.sy);
      ctx.rotate(Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) - Math.PI * 0.5);
      this._bodyPath(ctx, tl, s);
      ctx.fillStyle = '#0d1b2a';
      ctx.fill();
      ctx.strokeStyle = '#5ef2ff';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.strokeStyle = '#f2ffff';
      ctx.lineWidth = 2.3 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -3 * s); ctx.lineTo(0, tl + 4 * s);
      for (const frac of [0.2, 0.5, 0.8]) {
        const ry = tl * frac + 1 * s;
        ctx.moveTo(-8.5 * s, ry); ctx.quadraticCurveTo(0, ry - 2.4 * s, 8.5 * s, ry);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.lineCap = 'round';
    for (let i = 2; i < S.length; i++) {
      const bone = S[i];
      if (bone.soft) continue;
      if (only ? !only[bone.b] : (bone.cut || !connected.has(bone.a) || !connected.has(bone.b))) continue;
      const a = scr[bone.a];
      const b = scr[bone.b];
      ctx.strokeStyle = '#0d1b2a';
      ctx.lineWidth = 9.5 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = '#f2ffff';
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    if (only ? only[0] : (connected.has(0) && !S[0].cut)) {
      const h = scr[0];
      const n = scr[S[0].a];
      ctx.save();
      ctx.translate(h.sx, h.sy);
      ctx.rotate(Math.atan2(h.sy - n.sy, h.sx - n.sx) + Math.PI * 0.5);
      ctx.fillStyle = '#0d1b2a';
      ctx.strokeStyle = '#5ef2ff';
      ctx.lineWidth = 2.3;
      ctx.beginPath(); ctx.ellipse(0, 0, 14.4 * s, 13.4 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f2ffff';
      ctx.beginPath(); ctx.arc(0, -1 * s, 10.2 * s, 0, Math.PI * 2); ctx.fill();
      // Bony beak
      ctx.beginPath();
      ctx.moveTo(-4.6 * s, 6 * s); ctx.lineTo(4.6 * s, 6 * s); ctx.lineTo(0, 12.6 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0d1b2a';
      ctx.beginPath();
      ctx.arc(-4.4 * s, -1.6 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.arc(4.4 * s, -1.6 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  render(ctx, iso, time) {
    if (this.alpha <= 0.01) return;
    const P = this.p;
    const S = this.s;
    const s = this.scale;
    const c = this._cols();
    const shk = this._shockFlags();
    const shocking = !!shk;
    const partialShock = shocking && shk.includes(false);
    const xray = shocking && Math.floor(time * 22) % 2 === 0;
    const overFloor = this.isOverFloor(iso);

    const scr = P.map((pt, i) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      if (shocking && shk[i]) {
        sp.sx += (Math.random() - 0.5) * 4.6;
        sp.sy += (Math.random() - 0.5) * 4.0;
      }
      return sp;
    });
    const connected = this._getConnectedSet();

    // Shrink & fade when plummeting into the void outside the room
    let voidAlpha = 1;
    let voidScale = 1;
    const hipPt = P[2];
    if (!this.onSign && !overFloor && hipPt.z < -60) {
      voidScale = clamp(1 + (hipPt.z + 60) / 560, 0.45, 1);
      voidAlpha = clamp(1 + (hipPt.z + 210) / 185, 0, 1);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, this.alpha * voidAlpha);
    ctx.lineJoin = 'round';

    if (voidScale < 0.995) {
      const vc = scr[2];
      ctx.translate(vc.sx, vc.sy);
      ctx.scale(voidScale, voidScale);
      ctx.translate(-vc.sx, -vc.sy);
    }

    // Window-washer safety harness rope clipped to the top rim of the countdown sign!
    if (this.onSign && !this.behindSign && this.signRopeAnchorX !== undefined) {
      const hip = scr[2];
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.signRopeAnchorX, this.signRopeAnchorY);
      ctx.lineTo(hip.sx, hip.sy - 2 * s);
      ctx.stroke();
      ctx.strokeStyle = '#f2d99b';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(this.signRopeAnchorX, this.signRopeAnchorY);
      ctx.lineTo(hip.sx, hip.sy - 2 * s);
      ctx.stroke();
      ctx.restore();
    }

    // Ground contact shadow when over the room floor (not while perched on the sign)
    const torsoBasePt = P[S[1].a];
    if (!this.onSign && overFloor && torsoBasePt.z >= -4 && !(this.inBasinT > 0)) {
      const sh = isoToScreen(iso, torsoBasePt.x, torsoBasePt.y, 0);
      const lift = Math.max(0, torsoBasePt.z);
      const k = Math.max(0.25, 1 - lift / 260);
      ctx.fillStyle = `rgba(20, 10, 8, ${0.26 * k})`;
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy, 17 * s * k, 8.5 * s * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crushed paper-thin pancake transform if flattened by crusher press / dough roller
    if (this.crushedFlat && !this.onSign) {
      const mid = scr[S[1].a];
      ctx.translate(mid.sx, mid.sy);
      ctx.scale(1.38, 0.36);
      ctx.translate(-mid.sx, -mid.sy);
    }

    if (xray && !partialShock) {
      this._renderXray(ctx, scr, s, connected);
      this._drawElectricArcs(ctx, scr, s, shk);
      ctx.restore();
      return;
    }

    // Legs & webbed feet (only if connected to the torso; detached legs draw via getDetachedRenderables!)
    for (const [b1, b2, legIdx, footIdx] of [[6, 7, 7, 8], [8, 9, 9, 10]]) {
      if (connected.has(legIdx) && !S[b1].cut) {
        this._drawSeg(ctx, scr[S[b1].a], scr[S[b1].b], 5.6 * s, c.foot);
      }
      if (connected.has(footIdx) && !S[b2].cut) {
        this._drawSeg(ctx, scr[S[b2].a], scr[S[b2].b], 5.0 * s, c.foot);
        const ft = scr[S[b2].b];
        const splay = clamp((ft.sx - scr[2].sx) / (5 * s), -1, 1);
        this._drawWebbedFoot(ctx, scr[S[b2].a], ft, s, c, splay);
      }
    }

    // Flippers are drawn as one paddle from a shoulder on the edge of the body out to the flipper
    // tip, so they hang at the penguin's sides instead of sprouting from the chest centre.
    const chest = scr[S[1].b];
    const hipS = scr[S[1].a];
    const bl = Math.hypot(hipS.sx - chest.sx, hipS.sy - chest.sy) || 1;
    const downX = (hipS.sx - chest.sx) / bl;
    const downY = (hipS.sy - chest.sy) / bl;
    const drawArm = (b1, b2, eIdx, hIdx) => {
      if (!connected.has(eIdx) || S[b1].cut) return;
      const whole = connected.has(hIdx) && !S[b2].cut;
      const end = whole ? scr[S[b2].b] : scr[S[b1].b];
      // Tip position across the body's own left-right axis picks which edge the shoulder sits on
      const across = (end.sx - chest.sx) * downY - (end.sy - chest.sy) * downX;
      const side = clamp(across / (7 * s), -1, 1);
      const shoulder = {
        sx: chest.sx + downY * side * 10.5 * s + downX * 2.5 * s,
        sy: chest.sy - downX * side * 10.5 * s + downY * 2.5 * s,
      };
      this._drawFlipper(ctx, [[shoulder, end, 4.9 * s, whole ? 2.9 * s : 4.2 * s]], c, s);
    };
    const leftArm = [2, 3, 3, 4];
    const rightArm = [4, 5, 5, 6];
    const backArm = this.dir >= 0 ? leftArm : rightArm;
    const frontArm = this.dir >= 0 ? rightArm : leftArm;

    drawArm(...backArm);

    // Chubby pear-shaped torso strictly bounded by S[1] (so cutting the waist NEVER stretches the body!)
    const nk = scr[S[1].b];
    const hp = scr[S[1].a];
    this._drawBody(ctx, nk, hp, s, c);

    // Severed stumps on the torso (including a cut waist!)
    if (S[1].cut) this._drawStump(ctx, hp, 6.2 * s);
    for (const st of this.stumps) {
      if (connected.has(st.pi)) this._drawStump(ctx, scr[st.pi], 4.4 * s);
    }

    // Head + Santa hat (if attached)
    if (connected.has(0) && !S[0].cut) {
      this._drawHead(ctx, scr[0], scr[S[0].a], time);
    }

    // Front flipper + soapy sponge when cleaning the sign!
    drawArm(...frontArm);
    if (this.hasSponge && connected.has(6) && !S[5].cut) {
      this._drawSponge(ctx, scr[6], s);
    }

    // Dizzy stars when recovering
    if (this.dizzyTimer > 0 && this.alive && connected.has(0)) {
      const h = scr[0];
      ctx.fillStyle = '#ffe066';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const a = time * 5.2 + (i * Math.PI * 2) / 3;
        const cx = h.sx + Math.cos(a) * 16 * s;
        const cy = h.sy - 30 * s + Math.sin(a) * 4.5 * s;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const sa = (k * 4 * Math.PI) / 5 - Math.PI * 0.5;
          const px = cx + Math.cos(sa) * 4.2;
          const py = cy + Math.sin(sa) * 4.2;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }

    if (shocking) {
      if (xray) this._renderXray(ctx, scr, s, connected, shk);
      this._drawElectricArcs(ctx, scr, s, shk);
    }

    ctx.restore();
  }
}
