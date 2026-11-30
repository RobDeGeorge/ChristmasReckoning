// 2.5D Isometric Wooden Nutcracker Soldier extending RagdollActor:
// 11-point stiff-jointed toy-soldier skeleton that marches a patrol route in step, snaps to
// attention when the hall drum sounds, splinters into wood chips instead of bleeding, and has
// a working jaw: hold one by the body and its head becomes a pair of nutcrackers.

import {
  clamp,
  isoToScreen,
} from '../physics.js';
import {
  RagdollActor,
  INK,
  pick,
  rand,
} from './ragdoll.js';

export const NUTCRACKER_COATS = {
  red: { id: 'red', coat: '#cf3a30', deep: '#96241d', plume: '#f4c542' },
  blue: { id: 'blue', coat: '#2f62bd', deep: '#1f4285', plume: '#e8f1ff' },
  green: { id: 'green', coat: '#2f8a48', deep: '#1d5e30', plume: '#d9382e' },
  gold: { id: 'gold', coat: '#dfa722', deep: '#a57511', plume: '#d9382e' },
  purple: { id: 'purple', coat: '#7d47b8', deep: '#552e83', plume: '#f4c542' },
};

const NUTCRACKER_NAMES = ['Sgt. Walnut', 'Cpl. Pecan', 'Pvt. Hazel', 'Maj. Chestnut', 'Capt. Almond', 'Pvt. Filbert', 'Lt. Cashew'];

const NUTCRACKER_LINES = {
  calm: ['Hup! Two! Three! Four!', 'Left… left… left right left!', 'Eyes front!', 'Chin up!', '*clack clack*', 'All quiet, sir!'],
  attention: ['ATTEN-SHUN!', 'SIR YES SIR!', 'PRESENT ARMS!', 'FALL IN!'],
  grab: ['UNHAND ME!', 'INSUBORDINATION!', 'MY HINGES!!', 'I SAY!!', 'THIS IS MUTINY!', 'COURT MARTIAL!!'],
  panic: ['RETREAT!!', 'BREAK RANKS!!', 'THE MOUSE KING!!', 'FALL BACK!!', 'SPLINTERS!!', 'EVERY TOY FOR HIMSELF!'],
  fire: ["I'M KINDLING!!", 'FIREWOOD!!', 'MY VARNISH!!', 'TIMBERRR!!'],
  oven: ['TOASTED!!', 'CHARCOAL!!'],
  shock: ['SPLIT MY GRAIN!!', 'BZZZT!!', '1000 VOLTS!!', 'KNOCK ON WOOD!!'],
  voidHeld: ['PUT ME DOWN, GIANT!', 'TOO HIGH, SIR!!', 'I OUTRANK YOU!', 'STEADY… STEADY…'],
  voidFall: ['DISMISSEEEED!!', 'FOR THE HAAALL!!', 'TIMBERRRR!!'],
  splat: ['CLACK!', 'CRACK!', 'THUNK!', 'KNOCK!', 'BONK!', 'CLONK!'],
};

// Points: 0 head, 1 neck, 2 hip, 3/4 left elbow+hand, 5/6 right elbow+hand, 7/8 left knee+foot, 9/10 right knee+foot.
const BONES = [
  [1, 0, 0.17, 'neck'],
  [2, 1, 0.27, 'waist'],
  [1, 3, 0.14, 'lArm'],
  [3, 4, 0.13, 'lForearm'],
  [1, 5, 0.14, 'rArm'],
  [5, 6, 0.13, 'rForearm'],
  [2, 7, 0.18, 'lLeg'],
  [7, 8, 0.17, 'lShin'],
  [2, 9, 0.18, 'rLeg'],
  [9, 10, 0.17, 'rShin'],
];
const RADII = [0.15, 0.08, 0.10, 0.05, 0.055, 0.05, 0.055, 0.058, 0.062, 0.058, 0.062];

// Limb pairs as [upper bone index, lower bone index]; 0-1 are arms, 2-3 are legs.
const LIMBS = [[2, 3], [4, 5], [6, 7], [8, 9]];
const TORSO_HW = 11.5;

// Like the gingerbread men, the soldier always shows his painted front: limbs spread along the
// world axis that runs straight across the screen.
const FLAT_X = Math.SQRT1_2;
const FLAT_Y = -Math.SQRT1_2;

const SKIN = '#f3c9a2';
const SKIN_DEEP = '#d99f72';
const WOOD_RAW = '#f0d5a2';
const BOOT = '#24252e';
const TROUSER = '#f6f1e4';
const GOLD = '#f4c542';

function mixHex(a, b, k) {
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  let out = '#';
  for (const i of [1, 3, 5]) {
    out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0');
  }
  return out;
}

export class Nutcracker extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.86, 0.98);
    super(x, y, {
      ...opts,
      species: 'nutcracker',
      bloodless: true,
      mass: 1.25,
      scale,
      L: 96 * scale,
      maxHp: 120,
      speed: rand(50, 56),
    });

    this.palette = { ...(opts.coat ? NUTCRACKER_COATS[opts.coat] : pick([NUTCRACKER_COATS.red, NUTCRACKER_COATS.red, NUTCRACKER_COATS.blue, NUTCRACKER_COATS.green])) };
    this.palette.name = opts.name ?? pick(NUTCRACKER_NAMES);
    this.soldierName = this.palette.name;

    // Patrol / drill AI
    this.aiMode = 'patrol'; // 'patrol' | 'attention' | 'flee'
    this.routeIdx = opts.routeIdx ?? 0;
    this.haltT = 0;
    this.attnT = 0;
    this.attnX = x;
    this.attnY = y;
    this.saluting = false;
    this.goalX = x;
    this.goalY = y;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    this.avoidTurnDir = (this.id % 2 === 0 ? 1 : -1);
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);

    // Working jaw: 0 shut .. 1 wide open
    this.jaw = 0;
    this.chompT = 0;
    this.chompCooldown = 0;

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.44, stiff: 0.2 }, opts);
  }

  getLines(category) {
    return NUTCRACKER_LINES[category] || super.getLines(category);
  }

  getHeadTopPad() {
    return 34 * this.scale;
  }

  getTearStretchFactor() {
    return 1.5;
  }

  getSeverWord(bone) {
    if (bone.kind === 'neck' || bone.kind === 'waist') return 'CRACK!';
    return pick(['SNAP!', 'SPLINTER!']);
  }

  getCrumbSplatColor() {
    return '#e8c88f';
  }

  playGrabSfx(audio) {
    audio.playCraftClink();
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playScream(panicLevel * 0.82);
  }

  playTearSfx(audio) {
    audio.playCookieSnap();
  }

  emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx) {
    fx.emitSawdust3D(pt.x, pt.y, pt.z, Math.round(4 + intensity * 9));
    if (intensity > 0.5) {
      fx.burstCrumbs3D(pt.x, pt.y, pt.z, 4, nx * 120, ny * 120, Math.max(40, nz * 110 + 90));
    }
  }

  emitSeverParticles(a, b, popX, popY, _isAntler, iso, fx) {
    fx.emitSawdust3D(a.x, a.y, a.z, 16);
    fx.burstCrumbs3D(a.x, a.y, a.z, 10, popX * 0.45, popY * 0.45, 170);
    fx.splatCustomFloor(iso, a.x, a.y, rand(7, 12), this.getCrumbSplatColor(), 0.7);
  }

  emitStumpParticle(pt, dx, dy, fx) {
    fx.emitSawdust3D(pt.x, pt.y, pt.z, 1);
  }

  _clearTasks() {
    this.saluting = false;
    this.haltT = 0;
  }

  // Repaint the uniform (paint vats). Returns false if he already wears that colour.
  setCoat(coatId) {
    const coat = NUTCRACKER_COATS[coatId];
    if (!coat || this.palette.id === coatId) return false;
    this.palette = { ...coat, name: this.palette.name };
    return true;
  }

  // Snap the jaw open and bite down. Returns false while it is still recovering.
  chomp(cooldown = 0.5) {
    if (this.chompCooldown > 0) return false;
    this.chompCooldown = cooldown;
    this.chompT = 0.3;
    return true;
  }

  // The hall drum calls every soldier who can still walk to form up near (x, y).
  callToAttention(x, y, seconds, iso, fx) {
    if (!this.alive || this.state === 'rag' || this.state === 'up' || this.fear > 0 || this.onFire) return;
    this.attnT = seconds;
    this.attnX = x;
    this.attnY = y;
    this.aiMode = 'attention';
    this.haltT = 0;
    this.saluting = false;
    if (fx && this.speechCooldown <= 0 && Math.random() < 0.6) {
      this.speechCooldown = rand(2.4, 4.2);
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(NUTCRACKER_LINES.attention), true, this.p[0]);
    }
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(3.6, 5.8));
    this.pause = 0;
    this.attnT = 0;
    this.saluting = false;
    if (wasCalm) {
      this.state = 'panic';
      this.aiMode = 'flee';
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.25, 0.25);
      this.smoothSteerX = Math.cos(this.heading);
      this.smoothSteerY = Math.sin(this.heading);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.2, 4.4);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(NUTCRACKER_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.3) this.playScreamSfx(audio, 0.95);
      }
    }
  }

  // Stiff toy-soldier pose: straight-legged goose step, arms swinging like pendulums.
  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const sx = FLAT_X;
    const sy = FLAT_Y;
    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.22) this.dir = screenDx > 0 ? 1 : -1;

    const T = this.tp;
    const fr = 0.062 * L;
    const scared = this.fear > 0 || this.state === 'panic' || this.onFire;
    const moving = this.moving;
    const ph = this.phase;
    const sn = moving ? Math.sin(ph) : 0;
    const cs = moving ? Math.cos(ph) : 0;

    const stride = (scared ? 0.15 : 0.125) * L;
    const lift = (scared ? 0.07 : 0.10) * L;
    // Marching on the spot while halted at a corner of the route
    const markTime = !moving && this.haltT > 0 ? Math.sin(t * 9 + this.id) : 0;
    const bob = moving ? Math.abs(sn) * 0.012 * L : 0;

    const hx = this.x;
    const hy = this.y;
    const hz = fr + 0.35 * L + bob;
    T[2][0] = hx; T[2][1] = hy; T[2][2] = hz;
    T[1][0] = hx; T[1][1] = hy; T[1][2] = hz + 0.27 * L;
    T[0][0] = hx; T[0][1] = hy; T[0][2] = T[1][2] + 0.17 * L;

    const placeStraight = (midIdx, endIdx, ax, ay, az, ex, ey, ez) => {
      T[endIdx][0] = ex; T[endIdx][1] = ey; T[endIdx][2] = ez;
      T[midIdx][0] = (ax + ex) * 0.5; T[midIdx][1] = (ay + ey) * 0.5; T[midIdx][2] = (az + ez) * 0.5;
    };

    const spread = 0.085 * L;
    const lf = sn * stride;
    const rf = -sn * stride;
    const lLift = moving ? Math.max(0, cs) * lift : Math.max(0, markTime) * 0.07 * L;
    const rLift = moving ? Math.max(0, -cs) * lift : Math.max(0, -markTime) * 0.07 * L;
    placeStraight(7, 8, hx, hy, hz, hx + fx * lf - sx * spread, hy + fy * lf - sy * spread, fr + lLift);
    placeStraight(9, 10, hx, hy, hz, hx + fx * rf + sx * spread, hy + fy * rf + sy * spread, fr + rLift);

    const nx = T[1][0], ny = T[1][1], nz = T[1][2];
    const shoulder = 0.135 * L;
    if (scared) {
      // Arms thrown straight up, rattling
      for (const [mid, end, side, ph2] of [[3, 4, -1, 0], [5, 6, 1, 1.3]]) {
        const w = Math.sin(t * 13 + this.id + ph2) * 0.03 * L;
        placeStraight(mid, end, nx + sx * side * shoulder * 0.6, ny + sy * side * shoulder * 0.6, nz,
          nx + sx * side * (shoulder + 0.07 * L) + w * sx, ny + sy * side * (shoulder + 0.07 * L) + w * sy, nz + 0.25 * L);
      }
    } else {
      const sw = moving ? sn : markTime * 0.5;
      // Left arm swings; right arm swings too unless saluting
      placeStraight(3, 4, nx - sx * shoulder * 0.6, ny - sy * shoulder * 0.6, nz,
        nx - sx * shoulder + fx * (-sw * 0.13 * L), ny - sy * shoulder + fy * (-sw * 0.13 * L), nz - 0.26 * L + Math.abs(sw) * 0.05 * L);
      if (this.saluting) {
        // Elbow out, flat hand to the brim of the hat
        T[5][0] = nx + sx * (shoulder + 0.07 * L); T[5][1] = ny + sy * (shoulder + 0.07 * L); T[5][2] = nz + 0.03 * L;
        T[6][0] = nx + sx * 0.10 * L; T[6][1] = ny + sy * 0.10 * L; T[6][2] = nz + 0.20 * L;
      } else {
        placeStraight(5, 6, nx + sx * shoulder * 0.6, ny + sy * shoulder * 0.6, nz,
          nx + sx * shoulder + fx * (sw * 0.13 * L), ny + sy * shoulder + fy * (sw * 0.13 * L), nz - 0.26 * L + Math.abs(sw) * 0.05 * L);
      }
    }
  }

  _stepJaw(dt) {
    if (this.chompCooldown > 0) this.chompCooldown = Math.max(0, this.chompCooldown - dt);
    let target = 0;
    if (this.chompT > 0) {
      this.chompT = Math.max(0, this.chompT - dt);
      // Fling open for the first two thirds, then snap shut
      target = this.chompT > 0.1 ? 1 : 0;
    } else if (this.alive && (this.held > 0 || this.fear > 0 || this.onFire || this.state === 'panic')) {
      target = 0.75;
    } else if (!this.alive) {
      target = 0.55;
    }
    const rate = target < this.jaw ? 34 : 22;
    this.jaw += (target - this.jaw) * Math.min(1, dt * rate);
  }

  _snapToPose(t) {
    this.pose(t);
    for (let i = 0; i < this.basePointCount; i++) {
      const pt = this.p[i];
      const tp = this.tp[i];
      pt.x = pt.px = tp[0];
      pt.y = pt.py = tp[1];
      pt.z = pt.pz = tp[2];
    }
  }

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso, walkBounds, obstacles, actors, pointer, workshopThreat = 0 } = env;
    this._stepJaw(dt);

    if (this.inCannon) return;
    if (this._updateCommonTimers(dt, env, fx, audio, onDeath)) return;

    if (this.state === 'rag') {
      this._updateRagSettleAndBleed(dt, env, fx, audio, onDeath);
      return;
    }

    if (this.state === 'up') {
      this.crushedFlat = false;
      this.upT = Math.min(1, this.upT + dt / 0.5);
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
        this._rejoinRoute(env);
      }
      return;
    }

    if (this.fear > 0) this.fear = Math.max(0, this.fear - dt);
    if (this.attnT > 0) this.attnT = Math.max(0, this.attnT - dt);

    const threats = [];
    for (const sc of scares) {
      threats.push({ x: sc.x, y: sc.y, avoidR: 165, kind: 'scare' });
      if (Math.hypot(this.x - sc.x, this.y - sc.y) < 230) this.scare(sc.x, sc.y, iso, fx, audio);
    }
    for (const gr of grabs.values()) threats.push({ x: gr.x, y: gr.y, avoidR: 170, kind: 'grab' });
    if (pointer && pointer.active && pointer.inRoom && (workshopThreat > 0.25 || grabs.size > 0 || this.fear > 0)) {
      threats.push({ x: pointer.floorX, y: pointer.floorY, avoidR: 140, kind: 'cursor' });
    }

    const route = env.layout && env.layout.patrolRoute;
    const panicked = this.fear > 0 || this.onFire;

    if (panicked) {
      // Even a wooden soldier breaks rank: a stiff, rattling run
      if (this.aiMode !== 'flee') {
        this.aiMode = 'flee';
        this._pickRoamGoal(walkBounds, obstacles, actors);
      }
      this.state = 'panic';
      this.moving = true;
      this.saluting = false;
      const dist = this._steerStep(dt, this.speed * 2.0, env, threats, true);
      if (dist < 32 || this.stuckTimer > 0.75) {
        this._pickRoamGoal(walkBounds, obstacles, actors);
      } else if (dist < this.lastProgressDist - 4) {
        this.lastProgressDist = dist;
        this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
      } else {
        this.stuckTimer += dt;
      }
    } else if (this.attnT > 0) {
      // Drum call: fall in beside the drum, then stand saluting
      this.goalX = this.attnX;
      this.goalY = this.attnY;
      const d = Math.hypot(this.goalX - this.x, this.goalY - this.y);
      if (d > 16 && !this.saluting) {
        this.state = 'walk';
        this.moving = true;
        this._steerStep(dt, this.speed * 1.7, env, threats, false);
        this.stuckTimer += dt;
        if (this.stuckTimer > 2.2) this.saluting = true;   // close enough, salute where you stand
      } else {
        this.state = 'work';
        this.moving = false;
        this.saluting = true;
      }
    } else {
      if (this.aiMode !== 'patrol') {
        this.aiMode = 'patrol';
        this.saluting = false;
        this._rejoinRoute(env);
      }
      this.state = 'walk';
      if (this.haltT > 0) {
        // Square corner: halt, mark time, then step off on the new heading
        this.haltT -= dt;
        this.moving = false;
      } else {
        this.moving = true;
        const dist = this._steerStep(dt, this.speed, env, threats, false);
        if (dist < 12 || this.stuckTimer > 1.6) {
          if (route && route.length) {
            this.routeIdx = (this.routeIdx + 1) % route.length;
            this.goalX = route[this.routeIdx].x;
            this.goalY = route[this.routeIdx].y;
            this.haltT = 0.34;
          } else {
            this._pickRoamGoal(walkBounds, obstacles, actors);
          }
          this.lastProgressDist = Infinity;
          this.stuckTimer = 0;
        } else if (dist < this.lastProgressDist - 2) {
          this.lastProgressDist = dist;
          this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
        } else {
          this.stuckTimer += dt;
        }
        if (this.speechCooldown <= 0 && Math.random() < dt * 0.16) {
          this.speechCooldown = rand(4.5, 9);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(NUTCRACKER_LINES.calm), false, this.p[0]);
        }
      }
    }

    this._snapToPose(t);
  }

  // Head for the nearest corner of the patrol route (after a fall, a fright or a drum call).
  _rejoinRoute(env) {
    const route = env.layout && env.layout.patrolRoute;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    if (!route || !route.length) {
      this._pickRoamGoal(env.walkBounds, env.obstacles, env.actors);
      return;
    }
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < route.length; i++) {
      const d = Math.hypot(route[i].x - this.x, route[i].y - this.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    this.routeIdx = best;
    this.goalX = route[best].x;
    this.goalY = route[best].y;
  }

  // ---- Rendering ----
  _colours() {
    const burn = this.burnAmount;
    const flash = this.hurtFlash > 0 ? Math.min(1, this.hurtFlash / 0.22) * 0.45 : 0;
    const tone = (hex) => this._shadeBurn(flash > 0 ? mixHex(hex, '#fff3d8', flash) : hex, burn);
    return {
      burn,
      coat: tone(this.palette.coat),
      deep: tone(this.palette.deep),
      plume: tone(this.palette.plume),
      skin: tone(SKIN),
      skinDeep: tone(SKIN_DEEP),
      raw: tone(WOOD_RAW),
      boot: tone(BOOT),
      trouser: tone(TROUSER),
      gold: tone(GOLD),
      white: tone('#fbf7ee'),
    };
  }

  _seg(ctx, a, b, w, color) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK; ctx.lineWidth = w + 4.6;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
  }

  // Pale splintered wood where a part snapped off.
  _stump(ctx, sp, r, col) {
    ctx.save();
    ctx.translate(sp.sx, sp.sy);
    ctx.fillStyle = col.raw; ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.lineJoin = 'miter';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + this.id;
      const rr = r * (i % 2 ? 1.35 : 0.7);
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawLeg(ctx, scr, S, upper, lower, piece, col) {
    const s = this.scale;
    if (piece.has(S[upper].b)) {
      this._seg(ctx, scr[S[upper].a], scr[S[upper].b], 9.5 * s, col.trouser);
      if (S[upper].cut) this._stump(ctx, scr[S[upper].a], 4.6 * s, col);
    }
    if (piece.has(S[lower].b)) {
      const a = scr[S[lower].a], b = scr[S[lower].b];
      // White trouser runs on past the knee; the tall boot covers the lower part of the shin
      const k = 0.42;
      const tx = a.sx + (b.sx - a.sx) * k, ty = a.sy + (b.sy - a.sy) * k;
      this._seg(ctx, a, b, 9.5 * s, col.trouser);
      this._seg(ctx, { sx: tx, sy: ty }, b, 10.5 * s, col.boot);
      // Gold trim round the top of the boot
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx) + Math.PI * 0.5;
      ctx.strokeStyle = col.gold; ctx.lineWidth = 2.2 * s; ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(tx - Math.cos(ang) * 5 * s, ty - Math.sin(ang) * 5 * s);
      ctx.lineTo(tx + Math.cos(ang) * 5 * s, ty + Math.sin(ang) * 5 * s);
      ctx.stroke();
      // Boot toe
      ctx.fillStyle = col.boot; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(b.sx, b.sy + 1.5 * s, 7.2 * s, 4.2 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (S[lower].cut) this._stump(ctx, a, 4.8 * s, col);
    }
  }

  _drawArm(ctx, scr, S, upper, lower, piece, col) {
    const s = this.scale;
    if (piece.has(S[upper].b)) {
      this._seg(ctx, scr[S[upper].a], scr[S[upper].b], 8.2 * s, col.coat);
      if (S[upper].cut) this._stump(ctx, scr[S[upper].a], 4 * s, col);
    }
    if (piece.has(S[lower].b)) {
      const a = scr[S[lower].a], b = scr[S[lower].b];
      this._seg(ctx, a, b, 8.2 * s, col.coat);
      const k = 0.74;
      const tx = a.sx + (b.sx - a.sx) * k, ty = a.sy + (b.sy - a.sy) * k;
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx) + Math.PI * 0.5;
      ctx.strokeStyle = col.gold; ctx.lineWidth = 3 * s; ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(tx - Math.cos(ang) * 4.1 * s, ty - Math.sin(ang) * 4.1 * s);
      ctx.lineTo(tx + Math.cos(ang) * 4.1 * s, ty + Math.sin(ang) * 4.1 * s);
      ctx.stroke();
      // White glove
      ctx.fillStyle = col.white; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.arc(b.sx, b.sy, 4.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (S[lower].cut) this._stump(ctx, a, 4 * s, col);
    }
  }

  _drawTorso(ctx, scr, S, col) {
    const s = this.scale;
    const top = scr[S[1].b];
    const bottom = scr[S[1].a];
    const len = Math.max(8 * s, Math.hypot(bottom.sx - top.sx, bottom.sy - top.sy));
    const hw = TORSO_HW * s;
    ctx.save();
    ctx.translate(top.sx, top.sy);
    ctx.rotate(Math.atan2(bottom.sy - top.sy, bottom.sx - top.sx) - Math.PI * 0.5);
    ctx.lineJoin = 'round';

    const bodyPath = () => { ctx.beginPath(); ctx.roundRect(-hw, -3 * s, hw * 2, len + 6 * s, 4 * s); };
    ctx.fillStyle = col.coat; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    bodyPath(); ctx.fill();
    ctx.save();
    bodyPath(); ctx.clip();
    // Coat skirt below the belt, white cross-belts, black belt and brass buckle
    ctx.fillStyle = col.deep;
    ctx.fillRect(-hw, len * 0.8, hw * 2, len);
    ctx.strokeStyle = col.white; ctx.lineWidth = 3.4 * s; ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(-hw, -2 * s); ctx.lineTo(hw, len * 0.74);
    ctx.moveTo(hw, -2 * s); ctx.lineTo(-hw, len * 0.74);
    ctx.stroke();
    ctx.fillStyle = col.boot;
    ctx.fillRect(-hw, len * 0.72, hw * 2, 4.6 * s);
    ctx.restore();
    bodyPath(); ctx.stroke();
    ctx.fillStyle = col.gold; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(-3 * s, len * 0.72 - 0.8 * s, 6 * s, 6.2 * s, 1.2 * s); ctx.fill(); ctx.stroke();
    for (const k of [0.16, 0.5]) {
      ctx.beginPath(); ctx.arc(0, len * k, 2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Fringed gold epaulettes
    for (const dir of [-1, 1]) {
      ctx.fillStyle = col.gold; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(dir * (hw + 0.5 * s), 0, 6 * s, 3.6 * s, dir * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    if (S[1].cut) this._stump(ctx, bottom, 6.5 * s, col);
  }

  _drawHead(ctx, scr, S, col, time) {
    const s = this.scale;
    const hp = scr[0];
    const nk = scr[S[0].a];
    const ang = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;
    const j = this.jaw * 6.2 * s;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(ang);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // White hair tufts and long beard hanging off the jaw
    ctx.fillStyle = col.white; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    for (const dir of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(dir * 11.6 * s, 1.5 * s, 4.4 * s, 8.4 * s, dir * 0.12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-8.6 * s, 9 * s + j);
    ctx.quadraticCurveTo(-8 * s, 20 * s + j, 0, 23 * s + j);
    ctx.quadraticCurveTo(8 * s, 20 * s + j, 8.6 * s, 9 * s + j);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Lower jaw block (drops when the lever is pulled) and the dark mouth behind it
    ctx.fillStyle = '#4a1612';
    ctx.beginPath(); ctx.rect(-8 * s, 4.5 * s, 16 * s, j + 4 * s); ctx.fill();
    ctx.fillStyle = col.skinDeep; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-8.8 * s, 6.8 * s + j, 17.6 * s, 6.6 * s, 2 * s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col.white; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-6.6 * s, 6.2 * s + j, 13.2 * s, 2.8 * s); ctx.fill(); ctx.stroke();

    // Face block
    ctx.fillStyle = col.skin; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.roundRect(-10.6 * s, -9.6 * s, 21.2 * s, 15.8 * s, 3 * s); ctx.fill(); ctx.stroke();
    // Upper teeth
    ctx.fillStyle = col.white; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-6.6 * s, 3.2 * s, 13.2 * s, 3.2 * s); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    for (const tx of [-3.3, 0, 3.3]) { ctx.moveTo(tx * s, 3.2 * s); ctx.lineTo(tx * s, 6.4 * s); }
    ctx.stroke();

    if (this.alive && col.burn < 0.55) {
      ctx.fillStyle = 'rgba(226, 70, 60, 0.55)';
      ctx.beginPath();
      ctx.arc(-7.4 * s, 0.6 * s, 2.3 * s, 0, Math.PI * 2);
      ctx.arc(7.4 * s, 0.6 * s, 2.3 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    // Curled black moustache and wooden nose
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(-4.4 * s, 2.2 * s, 4.6 * s, 1.7 * s, 0.28, 0, Math.PI * 2);
    ctx.ellipse(4.4 * s, 2.2 * s, 4.6 * s, 1.7 * s, -0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col.skinDeep; ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(0, 0.2 * s, 2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Eyes
    const eyeX = 4.7 * s;
    const eyeY = -3.8 * s;
    const scared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire;
    if (!this.alive) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2 * s;
      for (const ex of [-eyeX, eyeX]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.3 * s, eyeY - 2.3 * s); ctx.lineTo(ex + 2.3 * s, eyeY + 2.3 * s);
        ctx.moveTo(ex + 2.3 * s, eyeY - 2.3 * s); ctx.lineTo(ex - 2.3 * s, eyeY + 2.3 * s);
        ctx.stroke();
      }
    } else if (this.dizzyTimer > 0 && !scared) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.9 * s;
      for (const sd of [-1, 1]) {
        const ex = sd * eyeX;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2.3 * s, eyeY - 2.2 * s); ctx.lineTo(ex - sd * 1.7 * s, eyeY); ctx.lineTo(ex + sd * 2.3 * s, eyeY + 2.2 * s);
        ctx.stroke();
      }
    } else {
      const blink = !scared && Math.sin(time * 0.8 + this.id * 2.3) > 0.985;
      for (const ex of [-eyeX, eyeX]) {
        if (blink) {
          ctx.strokeStyle = INK; ctx.lineWidth = 1.8 * s;
          ctx.beginPath(); ctx.moveTo(ex - 2.2 * s, eyeY); ctx.lineTo(ex + 2.2 * s, eyeY); ctx.stroke();
          continue;
        }
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(ex, eyeY, (scared ? 3.5 : 3) * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        const jit = scared ? Math.sin(time * 40 + this.id) * 0.7 : 0;
        ctx.beginPath(); ctx.arc(ex + jit, eyeY + (scared ? 0 : 0.4 * s), (scared ? 1.2 : 1.6) * s, 0, Math.PI * 2); ctx.fill();
      }
      // Stern brows (they lift when he is frightened)
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4 * s;
      const inner = scared ? -9.4 : -6.8;
      const outer = scared ? -7.6 : -8.4;
      ctx.beginPath();
      ctx.moveTo(-eyeX - 3.2 * s, outer * s); ctx.lineTo(-eyeX + 2.6 * s, inner * s);
      ctx.moveTo(eyeX + 3.2 * s, outer * s); ctx.lineTo(eyeX - 2.6 * s, inner * s);
      ctx.stroke();
    }

    // Tall black shako with brim, gold band, badge and plume
    ctx.fillStyle = col.boot; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.roundRect(-11.4 * s, -30 * s, 22.8 * s, 21 * s, 2.6 * s); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-12.8 * s, -11.4 * s, 25.6 * s, 3.4 * s, 1.5 * s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col.gold; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.rect(-11.4 * s, -16.4 * s, 22.8 * s, 3.2 * s); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -22.4 * s, 3.3 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col.plume; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(0, -33 * s, 4.2 * s, 5.6 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.restore();
    if (S[0].cut) this._stump(ctx, nk, 4.6 * s, col);
  }

  // Draw every part that belongs to one connected piece of the soldier.
  _drawPiece(ctx, scr, piece, col, time) {
    const S = this.s;
    const s = this.scale;
    this._drawLeg(ctx, scr, S, LIMBS[2][0], LIMBS[2][1], piece, col);
    this._drawLeg(ctx, scr, S, LIMBS[3][0], LIMBS[3][1], piece, col);
    if (piece.has(S[1].b)) {
      this._drawTorso(ctx, scr, S, col);
    } else if (piece.has(2) && S[1].cut) {
      // Legs left standing on their own: a little pelvis block with a splintered top
      const hp = scr[2];
      ctx.fillStyle = col.deep; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.roundRect(hp.sx - 10 * s, hp.sy - 5 * s, 20 * s, 10 * s, 3 * s); ctx.fill(); ctx.stroke();
      this._stump(ctx, { sx: hp.sx, sy: hp.sy - 5 * s }, 6 * s, col);
    }
    this._drawArm(ctx, scr, S, LIMBS[0][0], LIMBS[0][1], piece, col);
    this._drawArm(ctx, scr, S, LIMBS[1][0], LIMBS[1][1], piece, col);
    if (piece.has(0)) this._drawHead(ctx, scr, S, col, time);
  }

  _screenPoints(iso, shk) {
    const jx = shk ? (Math.random() - 0.5) * 4.6 * this.scale : 0;
    const jy = shk ? (Math.random() - 0.5) * 4.6 * this.scale : 0;
    return this.p.map((pt, i) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      return shk && shk[i] ? { sx: sp.sx + jx, sy: sp.sy + jy } : { sx: sp.sx, sy: sp.sy };
    });
  }

  // Cartoon X-ray flash over whichever points are currently live.
  _drawXray(ctx, scr, shk) {
    const s = this.scale;
    ctx.lineCap = 'round';
    for (const bone of this.s) {
      if (bone.soft || !shk[bone.b]) continue;
      const a = scr[bone.a], b = scr[bone.b];
      ctx.strokeStyle = '#0e1929'; ctx.lineWidth = 10 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 3.4 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    if (shk[0]) {
      const hp = scr[0];
      ctx.fillStyle = '#0e1929'; ctx.strokeStyle = '#5ef2ff'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.roundRect(hp.sx - 11 * s, hp.sy - 11 * s, 22 * s, 24 * s, 4 * s); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e8fbff';
      ctx.beginPath();
      ctx.arc(hp.sx - 4.6 * s, hp.sy - 3 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.arc(hp.sx + 4.6 * s, hp.sy - 3 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(hp.sx - 6 * s, hp.sy + 4 * s, 12 * s, 4.5 * s);
    }
  }

  render(ctx, iso, time) {
    if (this.alpha <= 0.01) return;
    const P = this.p;
    const s = this.scale;
    const col = this._colours();
    const shk = this._shockFlags();
    const scr = this._screenPoints(iso, shk);
    const body = this._pieceOf(2);
    const overFloor = this.isOverFloor(iso);

    let voidAlpha = 1;
    let voidScale = 1;
    if (!overFloor && P[2].z < -60) {
      voidScale = clamp(1 + (P[2].z + 60) / 560, 0.45, 1);
      voidAlpha = clamp(1 + (P[2].z + 210) / 185, 0, 1);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, this.alpha * voidAlpha);
    if (voidScale < 0.995) {
      const c = scr[2];
      ctx.translate(c.sx, c.sy);
      ctx.scale(voidScale, voidScale);
      ctx.translate(-c.sx, -c.sy);
    }

    if (overFloor && P[2].z >= -10 && !(this.inBasinT > 0)) {
      const sh = isoToScreen(iso, P[2].x, P[2].y, 0);
      const lift = Math.max(0, P[2].z - 0.42 * this.L);
      const k = Math.max(0.32, 1 - lift / 260);
      ctx.fillStyle = 'rgba(30, 18, 12, 0.26)';
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy + 3, 20 * s * k, 8 * s * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    this._drawPiece(ctx, scr, body, col, time);

    if (shk) {
      if (Math.floor(time * 24) % 2 === 0) {
        const bodyShk = shk.map((on, i) => on && body.has(i));
        this._drawXray(ctx, scr, bodyShk);
      }
      this._drawElectricArcs(ctx, scr, s, shk.map((on, i) => on && body.has(i)));
    }
    ctx.restore();
  }

  // Each snapped-off part (or cluster of parts) is depth-sorted on its own so it can lie
  // across the room from the rest of the soldier.
  getDetachedRenderables(iso, time) {
    if (this.alpha <= 0.01 || this.bleed === 0) return null;
    const body = this._pieceOf(2);
    const seen = new Set();
    const out = [];
    for (let i = 0; i < this.basePointCount; i++) {
      if (body.has(i)) continue;
      const piece = this._pieceOf(i);
      if (seen.has(piece)) continue;
      seen.add(piece);

      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const pi of piece) {
        const pt = this.p[pi];
        x0 = Math.min(x0, pt.x); x1 = Math.max(x1, pt.x);
        y0 = Math.min(y0, pt.y); y1 = Math.max(y1, pt.y);
        z0 = Math.min(z0, pt.z - pt.r); z1 = Math.max(z1, pt.z + pt.r);
      }
      out.push({
        x0: x0 - 7, x1: x1 + 7, y0: y0 - 7, y1: y1 + 7, z0, z1: z1 + (piece.has(0) ? 14 : 0),
        sortTie: this.id + i * 0.01,
        draw: (ctx) => {
          const col = this._colours();
          const shk = this._shockFlags();
          const scr = this._screenPoints(iso, shk);
          ctx.save();
          ctx.globalAlpha = this.alpha;
          this._drawPiece(ctx, scr, piece, col, time);
          if (shk) {
            const pieceShk = shk.map((on, k) => on && piece.has(k));
            if (pieceShk.includes(true)) {
              if (Math.floor(time * 24) % 2 === 0) this._drawXray(ctx, scr, pieceShk);
              this._drawElectricArcs(ctx, scr, this.scale, pieceShk);
            }
          }
          ctx.restore();
        },
      });
    }
    return out.length > 0 ? out : null;
  }
}
