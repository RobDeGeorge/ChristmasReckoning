// 2.5D Isometric Snowman Ground Crew extending RagdollActor:
// 7-point three-snowball skeleton with twig arms. The hangar's ground crew shuffle from post
// to post in hi-vis vests and ear defenders, wave glowing marshalling batons when the sleigh
// is about to launch, crumble into powder instead of bleeding, and melt instead of burning.

import {
  clamp,
  isoToScreen,
} from '../physics.js';
import {
  RagdollActor,
  INK,
  pick,
  rand,
  resolveFloorPoint,
} from './ragdoll.js';

const SNOWMAN_SCARVES = [
  { scarf: '#d9382e', stripe: '#fff5e0' },
  { scarf: '#2f8a48', stripe: '#f4e8c1' },
  { scarf: '#2f62bd', stripe: '#e8f5ff' },
  { scarf: '#7d47b8', stripe: '#ffe588' },
];

const SNOWMAN_NAMES = ['Flurry', 'Slushy', 'Drift', 'Powder', 'Sleet', 'Blizz', 'Nippy', 'Hailey'];

const SNOWMAN_LINES = {
  calm: ['Runway clear!', 'Chocks away!', 'Mind the rail!', 'Brrr-illiant.', 'Hi-vis on, chaps!', 'Cold enough for you?', '*shuffle shuffle*'],
  marshal: ['CLEAR THE RAIL!', 'STAND BACK!', 'READY FOR LAUNCH!', 'THIS WAY! THIS WAY!', 'ALL CLEAR!'],
  grab: ['MIND THE CARROT!!', 'I AM VERY FRAGILE!!', 'PUT ME DOWN!!', 'NOT THE HANDS!!', 'I BRUISE LIKE SLUSH!!', 'HEALTH AND SAFETY!!'],
  panic: ['ABANDON RUNWAY!!', 'SNOW DAY IS CANCELLED!!', 'RUN! WELL… SHUFFLE!!', 'EVERY FLAKE FOR HIMSELF!!', 'MAYDAY!!'],
  fire: ["I'M MELTING!!", 'TOO WARM!! TOO WARM!!', 'I AM BECOMING A PUDDLE!!', 'SLUSH! I AM SLUSH!!', 'NOT THE HOT STUFF!!'],
  shock: ['BRRRZZT!!', 'FROSTBITE!!', '1000 VOLTS!!'],
  voidHeld: ['I DO NOT FLY!!', 'SNOW FALLS, YES, BUT STILL!!', 'TOO HIGH!!', 'PUT ME BACK ON THE GROUND CREW!!'],
  voidFall: ['SNOWFAAAALL!!', 'LET IT SNOOOOW!!', 'AVALAAANCHE!!'],
  splat: ['PAFF!', 'FLUMP!', 'POOF!', 'SPLOSH!', 'WHUMP!', 'CRUNCH!'],
};

// Points: 0 head, 1 chest ball, 2 base ball, 3/4 left twig elbow + hand, 5/6 right twig elbow + hand.
const BONES = [
  [1, 0, 0.27, 'neck'],
  [2, 1, 0.31, 'waist'],
  [1, 3, 0.17, 'lArm'],
  [3, 4, 0.16, 'lForearm'],
  [1, 5, 0.17, 'rArm'],
  [5, 6, 0.16, 'rForearm'],
];
const RADII = [0.15, 0.17, 0.21, 0.04, 0.045, 0.04, 0.045];
const ARM_BONES = [2, 3, 4, 5];
const ARM_LEN = 0.33;

// The snowman always shows his face: arms spread along the world axis that runs across the screen.
const FLAT_X = Math.SQRT1_2;
const FLAT_Y = -Math.SQRT1_2;

const SNOW = '#fbfdff';
const SNOW_SHADE = '#d6e4f0';
const SLUSH = '#b9d3e6';
const TWIG = '#7a4d28';
const CARROT = '#f28c28';
const VEST = '#ff7a1a';
const VEST_STRIPE = '#ffe066';
const COAL = '#22232b';

function mixHex(a, b, k) {
  const ch = (h, i) => parseInt(h.slice(i, i + 2), 16);
  let out = '#';
  for (const i of [1, 3, 5]) {
    out += Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0');
  }
  return out;
}

export class Snowman extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.9, 1.02);
    super(x, y, {
      ...opts,
      species: 'snowman',
      bloodless: true,
      mass: 1.1,
      scale,
      L: 88 * scale,
      maxHp: 95,
      speed: rand(40, 48),
    });

    this.palette = { ...pick(SNOWMAN_SCARVES), name: opts.name ?? pick(SNOWMAN_NAMES) };
    this.snowmanName = this.palette.name;

    // Ground crew AI
    this.aiMode = 'crew'; // 'crew' | 'marshal' | 'flee'
    this.postIdx = opts.postIdx ?? -1;
    this.waving = false;
    this.marshalT = 0;
    this.marshalX = x;
    this.marshalY = y;
    this.goalX = x;
    this.goalY = y;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    this.avoidTurnDir = (this.id % 2 === 0 ? 1 : -1);
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);

    // Snow does not burn. Heat melts it: heatT is how long he keeps melting, melt is 0..1.
    this.heatT = 0;
    this.melt = 0;

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.58, stiff: 0.2 }, opts);
  }

  getLines(category) {
    return SNOWMAN_LINES[category] || super.getLines(category);
  }

  getHeadTopPad() {
    return 12 * this.scale;
  }

  getTearStretchFactor() {
    return 1.55;
  }

  isImpaleEligiblePoint(ptIndex) {
    return ptIndex === 0 || ptIndex === 1 || ptIndex === 2;
  }

  getElectricArcPairs() {
    return [[0, 4], [0, 6], [2, 4], [2, 6]];
  }

  getSeverWord(bone) {
    if (bone.kind === 'neck') return 'POP!';
    if (bone.kind === 'waist') return 'CRUMBLE!';
    return 'SNAP!';
  }

  getCrumbSplatColor() {
    return '#f2f9ff';
  }

  playGrabSfx(audio) {
    audio.playHayPoof();
  }

  playScreamSfx(audio, panicLevel = 1.0) {
    audio.playScream(panicLevel * 0.9);
  }

  playTearSfx(audio) {
    audio.playHayPoof();
    audio.playCookieSnap();
  }

  emitHurtParticles(pt, nx, ny, nz, intensity, iso, fx) {
    fx.burstFlour3D(pt.x, pt.y, pt.z, Math.round(3 + intensity * 8));
    if (intensity > 0.5) fx.burstIce3D(pt.x, pt.y, pt.z, 4);
  }

  emitSeverParticles(a, b, popX, popY, _isAntler, iso, fx) {
    fx.burstFlour3D(a.x, a.y, a.z, 14);
    fx.burstIce3D(a.x, a.y, a.z, 8);
    fx.splatCustomFloor(iso, a.x, a.y, rand(8, 13), this.getCrumbSplatColor(), 0.75);
  }

  emitStumpParticle(pt, dx, dy, fx) {
    fx.emitDust3D(pt.x, pt.y, pt.z, 1, '#ffffff');
  }

  _clearTasks() {
    this.waving = false;
    this.pause = 0;
  }

  // ---- Heat ----
  // Fire never takes hold of a snowman. Flames, rocket exhaust and hot de-icer all melt him.
  ignite(iso, fx, audio, opts = {}) {
    const piece = this._pieceOf(this.p[opts.ptIndex] ? opts.ptIndex : 2);
    if (!piece.has(2)) return;                 // a loose snowball just sits there
    this.applyHeat(opts.seconds ?? 1.5, iso, fx, audio);
  }

  applyHeat(seconds, iso, fx, audio) {
    const fresh = this.heatT <= 0;
    this.heatT = Math.max(this.heatT, seconds);
    if (!fresh) return;
    this.prop = null;
    this._clearTasks();
    if (!this.alive) return;
    this.fear = Math.max(this.fear, 5.0);
    if (this.state === 'walk' || this.state === 'work') this.state = 'panic';
    if (fx && iso) {
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SNOWMAN_LINES.fire), true, this.p[0]);
    }
    if (audio) this.playScreamSfx(audio, 1.2);
  }

  // Anything that would put out a fire also cools a snowman down.
  extinguishPiece(ptIndex = 2) {
    super.extinguishPiece(ptIndex);
    if (this._pieceOf(this.p[ptIndex] ? ptIndex : 2).has(2)) this.heatT = 0;
  }

  _stepMelt(dt, env, fx, audio, onDeath) {
    if (this.heatT <= 0) return;
    const { iso } = env;
    this.heatT = Math.max(0, this.heatT - dt);
    this.melt = Math.min(1, this.melt + dt * 0.4);
    const core = this.p[pick([0, 1, 2])];
    if (Math.random() < dt * 26) fx.burstWater3D(core.x, core.y, core.z, 1);
    if (Math.random() < dt * 8) fx.emitDust3D(core.x, core.y, core.z + 10, 1, '#ffffff');
    if (Math.random() < dt * 5 && this.p[2].z < 60 && this.isOverFloor(iso)) {
      fx.splatCustomFloor(iso, this.p[2].x + rand(-14, 14), this.p[2].y + rand(-14, 14), rand(8, 15), '#a9d4ec', 0.5);
    }
    if (!this.alive) return;
    this.hp -= dt * 32;
    if (this.speechCooldown <= 0 && Math.random() < dt * 1.4) {
      this.speechCooldown = rand(1.4, 2.6);
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SNOWMAN_LINES.fire), true, this.p[0]);
    }
    if (this.hp <= 0) {
      this.melt = Math.max(this.melt, 0.85);
      this.die(fx, audio, onDeath);
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addImpactPopup(scr.sx, scr.sy - 28, 'MELTED!', '#8ed6ff');
    }
  }

  // The launch console calls every snowman still on his feet to wave the sleigh off from (x, y).
  marshal(x, y, seconds, iso, fx) {
    if (!this.alive || this.state === 'rag' || this.state === 'up' || this.fear > 0 || this.heatT > 0) return;
    this.marshalT = seconds;
    this.marshalX = x;
    this.marshalY = y;
    this.aiMode = 'marshal';
    this.pause = 0;
    this.waving = false;
    this.stuckTimer = 0;
    if (fx && this.speechCooldown <= 0 && Math.random() < 0.6) {
      this.speechCooldown = rand(2.4, 4.2);
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SNOWMAN_LINES.marshal), true, this.p[0]);
    }
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(3.6, 5.8));
    this.pause = 0;
    this.marshalT = 0;
    this.waving = false;
    if (wasCalm) {
      this.state = 'panic';
      this.aiMode = 'flee';
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.25, 0.25);
      this.smoothSteerX = Math.cos(this.heading);
      this.smoothSteerY = Math.sin(this.heading);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.2, 4.4);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SNOWMAN_LINES.panic), true, this.p[0]);
        if (Math.random() < 0.3) this.playScreamSfx(audio, 0.95);
      }
    }
  }

  // Three stacked snowballs that rock from side to side as he shuffles along.
  pose(t) {
    const L = this.L;
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const sx = FLAT_X;
    const sy = FLAT_Y;
    const screenDx = fx - fy;
    if (Math.abs(screenDx) > 0.22) this.dir = screenDx > 0 ? 1 : -1;

    const T = this.tp;
    const scared = this.fear > 0 || this.state === 'panic' || this.heatT > 0;
    const moving = this.moving;
    const sn = moving ? Math.sin(this.phase) : 0;
    const rock = sn * (scared ? 0.05 : 0.03) * L;
    const hop = moving ? Math.abs(Math.cos(this.phase)) * (scared ? 0.035 : 0.018) * L : 0;

    const bz = RADII[2] * L + hop;
    T[2][0] = this.x; T[2][1] = this.y; T[2][2] = bz;
    T[1][0] = this.x + sx * rock * 0.5; T[1][1] = this.y + sy * rock * 0.5; T[1][2] = bz + 0.31 * L;
    T[0][0] = this.x + sx * rock; T[0][1] = this.y + sy * rock; T[0][2] = T[1][2] + 0.27 * L;

    const cx = T[1][0], cy = T[1][1], cz = T[1][2];
    const arms = [[3, 4, -1, 0], [5, 6, 1, Math.PI]];
    for (const [mid, end, side, ph] of arms) {
      let lift;
      let fwd = 0;
      if (scared) {
        lift = 1.05 + Math.sin(t * 15 + this.id + ph) * 0.18;
      } else if (this.waving) {
        // Marshalling: batons sweep up and down, out of step with each other
        lift = 0.25 + Math.sin(t * 7 + this.id + ph) * 0.85;
        fwd = 0.04 * L;
      } else {
        lift = -0.3 + (moving ? Math.sin(this.phase + ph) * 0.14 : Math.sin(t * 1.6 + this.id + ph) * 0.05);
      }
      const shX = cx + sx * side * 0.12 * L;
      const shY = cy + sy * side * 0.12 * L;
      const out = Math.cos(lift) * ARM_LEN * L;
      const up = Math.sin(lift) * ARM_LEN * L;
      T[end][0] = shX + sx * side * out + fx * fwd;
      T[end][1] = shY + sy * side * out + fy * fwd;
      T[end][2] = cz + up;
      T[mid][0] = (shX + T[end][0]) * 0.5;
      T[mid][1] = (shY + T[end][1]) * 0.5;
      T[mid][2] = (cz + T[end][2]) * 0.5 + 0.015 * L;
    }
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

  // Head for another crew post (or anywhere, if the scene has none).
  _pickPost(env) {
    const posts = env.layout && env.layout.crewPosts;
    this.stuckTimer = 0;
    this.lastProgressDist = Infinity;
    if (!posts || !posts.length) {
      this._pickRoamGoal(env.walkBounds, env.obstacles, env.actors);
      return;
    }
    let idx = Math.floor(Math.random() * posts.length);
    if (idx === this.postIdx) idx = (idx + 1) % posts.length;
    this.postIdx = idx;
    const spot = resolveFloorPoint(posts[idx].x + rand(-16, 16), posts[idx].y + rand(-16, 16), env.walkBounds, env.obstacles, 16);
    this.goalX = spot.x;
    this.goalY = spot.y;
  }

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso, walkBounds, obstacles, actors, pointer, workshopThreat = 0 } = env;

    if (this.inCannon) return;
    this._stepMelt(dt, env, fx, audio, onDeath);
    if (this._updateCommonTimers(dt, env, fx, audio, onDeath)) return;

    if (this.state === 'rag') {
      this._updateRagSettleAndBleed(dt, env, fx, audio, onDeath);
      return;
    }

    if (this.state === 'up') {
      this.crushedFlat = false;
      this.upT = Math.min(1, this.upT + dt / 0.55);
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
        this.state = this.fear > 0 || this.heatT > 0 ? 'panic' : 'walk';
        this.smoothSteerX = Math.cos(this.heading);
        this.smoothSteerY = Math.sin(this.heading);
        this._pickPost(env);
      }
      return;
    }

    if (this.fear > 0) this.fear = Math.max(0, this.fear - dt);
    if (this.marshalT > 0) this.marshalT = Math.max(0, this.marshalT - dt);

    const threats = [];
    for (const sc of scares) {
      threats.push({ x: sc.x, y: sc.y, avoidR: 165, kind: 'scare' });
      if (Math.hypot(this.x - sc.x, this.y - sc.y) < 230) this.scare(sc.x, sc.y, iso, fx, audio);
    }
    for (const gr of grabs.values()) threats.push({ x: gr.x, y: gr.y, avoidR: 170, kind: 'grab' });
    if (pointer && pointer.active && pointer.inRoom && (workshopThreat > 0.25 || grabs.size > 0 || this.fear > 0)) {
      threats.push({ x: pointer.floorX, y: pointer.floorY, avoidR: 140, kind: 'cursor' });
    }

    const panicked = this.fear > 0 || this.heatT > 0;

    if (panicked) {
      if (this.aiMode !== 'flee') {
        this.aiMode = 'flee';
        this._pickRoamGoal(walkBounds, obstacles, actors);
      }
      this.state = 'panic';
      this.moving = true;
      this.waving = false;
      const dist = this._steerStep(dt, this.speed * 2.3, env, threats, true);
      if (dist < 32 || this.stuckTimer > 0.75) {
        this._pickRoamGoal(walkBounds, obstacles, actors);
        this.stuckTimer = 0;
        this.lastProgressDist = Infinity;
      } else if (dist < this.lastProgressDist - 4) {
        this.lastProgressDist = dist;
        this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
      } else {
        this.stuckTimer += dt;
      }
    } else if (this.marshalT > 0) {
      // Launch call: hurry to the edge of the rail and wave the sleigh off
      this.goalX = this.marshalX;
      this.goalY = this.marshalY;
      const d = Math.hypot(this.goalX - this.x, this.goalY - this.y);
      if (d > 16 && !this.waving) {
        this.state = 'walk';
        this.moving = true;
        this._steerStep(dt, this.speed * 2.0, env, threats, false);
        this.stuckTimer += dt;
        if (this.stuckTimer > 1.6) this.waving = true;   // close enough, wave from here
      } else {
        this.state = 'work';
        this.moving = false;
        this.waving = true;
        this.heading = Math.atan2(150 - this.y, 0.001);   // face the rail
      }
    } else {
      if (this.aiMode !== 'crew') {
        this.aiMode = 'crew';
        this.waving = false;
        this.pause = 0;
        this._pickPost(env);
      }
      if (this.pause > 0) {
        // At a post: stand and wave the batons for a bit
        this.pause -= dt;
        this.state = 'work';
        this.moving = false;
        if (this.pause <= 0) {
          this.waving = false;
          this._pickPost(env);
        }
      } else {
        this.state = 'walk';
        this.moving = true;
        const dist = this._steerStep(dt, this.speed, env, threats, false);
        if (dist < 12 || this.stuckTimer > 1.8) {
          this.pause = rand(1.8, 4.4);
          this.waving = Math.random() < 0.7;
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
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(SNOWMAN_LINES.calm), false, this.p[0]);
        }
      }
    }

    this._snapToPose(t);
  }

  // ---- Rendering ----
  _colours() {
    const flash = this.hurtFlash > 0 ? Math.min(1, this.hurtFlash / 0.22) * 0.4 : 0;
    const wet = this.melt * 0.75;
    const tone = (hex, wetK = wet) => {
      let c = wetK > 0.02 ? mixHex(hex, SLUSH, wetK) : hex;
      if (flash > 0) c = mixHex(c, '#ffd0c4', flash);
      return c;
    };
    return {
      snow: tone(SNOW),
      shade: tone(SNOW_SHADE),
      twig: TWIG,
      carrot: CARROT,
      vest: tone(VEST, wet * 0.3),
      stripe: tone(VEST_STRIPE, wet * 0.3),
      scarf: tone(this.palette.scarf, wet * 0.3),
      scarfStripe: tone(this.palette.stripe, wet * 0.3),
    };
  }

  // A snowball: melting makes it smaller, flatter and wider.
  _ball(ctx, sp, r, col) {
    const m = this.melt;
    const rx = r * (1 - m * 0.3) * (1 + m * 0.35);
    const ry = r * (1 - m * 0.3) * (1 - m * 0.4);
    ctx.fillStyle = col.snow; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(sp.sx, sp.sy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    // Soft blue shading round the lower right
    ctx.save();
    ctx.beginPath(); ctx.ellipse(sp.sx, sp.sy, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = col.shade;
    ctx.beginPath(); ctx.ellipse(sp.sx + rx * 0.3, sp.sy + ry * 0.5, rx * 1.05, ry * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.snow;
    ctx.beginPath(); ctx.ellipse(sp.sx - rx * 0.12, sp.sy - ry * 0.12, rx * 0.98, ry * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(sp.sx, sp.sy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    return { rx, ry };
  }

  _drawArm(ctx, scr, S, upper, lower, piece, time) {
    const s = this.scale;
    const stick = (a, b) => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 6.4 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = TWIG; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    };
    if (piece.has(S[upper].b)) stick(scr[S[upper].a], scr[S[upper].b]);
    if (piece.has(S[lower].b)) {
      const a = scr[S[lower].a], b = scr[S[lower].b];
      stick(a, b);
      const ang = Math.atan2(b.sy - a.sy, b.sx - a.sx);
      // Twig fingers
      ctx.strokeStyle = INK; ctx.lineWidth = 4.4 * s;
      for (const off of [-0.6, 0.6]) {
        ctx.beginPath(); ctx.moveTo(b.sx, b.sy); ctx.lineTo(b.sx + Math.cos(ang + off) * 5 * s, b.sy + Math.sin(ang + off) * 5 * s); ctx.stroke();
      }
      ctx.strokeStyle = TWIG; ctx.lineWidth = 2 * s;
      for (const off of [-0.6, 0.6]) {
        ctx.beginPath(); ctx.moveTo(b.sx, b.sy); ctx.lineTo(b.sx + Math.cos(ang + off) * 5 * s, b.sy + Math.sin(ang + off) * 5 * s); ctx.stroke();
      }
      // Marshalling baton: a glowing orange wand carried in the fist
      const tx = b.sx + Math.cos(ang) * 15 * s, ty = b.sy + Math.sin(ang) * 15 * s;
      const lit = this.alive && (this.waving ? Math.floor(time * 8) % 2 === 0 : true);
      if (lit && this.waving) {
        ctx.fillStyle = 'rgba(255, 150, 40, 0.3)';
        ctx.beginPath(); ctx.arc(tx, ty, 9 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = INK; ctx.lineWidth = 6 * s;
      ctx.beginPath(); ctx.moveTo(b.sx, b.sy); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.strokeStyle = lit ? '#ff8c1a' : '#8a4a1a'; ctx.lineWidth = 3.2 * s;
      ctx.beginPath(); ctx.moveTo(b.sx + Math.cos(ang) * 3 * s, b.sy + Math.sin(ang) * 3 * s); ctx.lineTo(tx, ty); ctx.stroke();
    }
  }

  _drawChest(ctx, sp, col) {
    const s = this.scale;
    const { rx, ry } = this._ball(ctx, sp, 13.5 * s, col);
    // Hi-vis vest wrapped round the middle snowball, with a reflective stripe
    ctx.save();
    ctx.beginPath(); ctx.ellipse(sp.sx, sp.sy, rx - 1.2, ry - 1.2, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = col.vest;
    ctx.fillRect(sp.sx - rx, sp.sy - ry * 0.62, rx * 2, ry * 1.2);
    ctx.fillStyle = col.stripe;
    ctx.fillRect(sp.sx - rx, sp.sy - ry * 0.1, rx * 2, ry * 0.3);
    // Open front showing the snow and coal buttons
    ctx.fillStyle = col.snow;
    ctx.fillRect(sp.sx - rx * 0.2, sp.sy - ry, rx * 0.4, ry * 2);
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(sp.sx, sp.sy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = COAL;
    for (const k of [-0.38, 0.3]) {
      ctx.beginPath(); ctx.arc(sp.sx, sp.sy + ry * k, 1.9 * s, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawHead(ctx, scr, S, col, time) {
    const s = this.scale;
    const hp = scr[0];
    const nk = scr[S[0].a];
    const ang = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;
    const dir = this.dir;
    const scared = this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.heatT > 0;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(ang);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Scarf tucked under the chin, with a tail hanging on the side he is facing
    const r0 = 10.5 * s;
    ctx.fillStyle = col.scarf; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(dir * 3 * s - 3.4 * s, r0 * 0.7, 6.8 * s, 13 * s, 2 * s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col.scarfStripe;
    ctx.fillRect(dir * 3 * s - 2.4 * s, r0 * 0.7 + 8.4 * s, 4.8 * s, 2.2 * s);
    ctx.fillStyle = col.scarf;
    ctx.beginPath(); ctx.roundRect(-r0 * 0.86, r0 * 0.58, r0 * 1.72, 6 * s, 3 * s); ctx.fill(); ctx.stroke();

    const { rx, ry } = this._ball(ctx, { sx: 0, sy: 0 }, r0, col);

    // Ear defenders: a band over the top of the head and a red cup on each side
    ctx.strokeStyle = INK; ctx.lineWidth = 5 * s;
    ctx.beginPath(); ctx.ellipse(0, 0, rx + 1.5 * s, ry + 1.5 * s, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.strokeStyle = '#4a4f5c'; ctx.lineWidth = 2.4 * s;
    ctx.beginPath(); ctx.ellipse(0, 0, rx + 1.5 * s, ry + 1.5 * s, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    for (const sd of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(sd * (rx + 0.5 * s) - 3 * s, -4.5 * s, 6 * s, 9.5 * s, 2.6 * s); ctx.fill(); ctx.stroke();
    }

    // Coal eyes
    const eyeX = 3.9 * s;
    const eyeY = -2.6 * s;
    if (!this.alive) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.9 * s;
      for (const ex of [-eyeX, eyeX]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2 * s, eyeY - 2 * s); ctx.lineTo(ex + 2 * s, eyeY + 2 * s);
        ctx.moveTo(ex + 2 * s, eyeY - 2 * s); ctx.lineTo(ex - 2 * s, eyeY + 2 * s);
        ctx.stroke();
      }
    } else if (this.dizzyTimer > 0 && !scared) {
      ctx.strokeStyle = INK; ctx.lineWidth = 1.8 * s;
      for (const sd of [-1, 1]) {
        const ex = sd * eyeX;
        ctx.beginPath();
        ctx.moveTo(ex + sd * 2 * s, eyeY - 2 * s); ctx.lineTo(ex - sd * 1.5 * s, eyeY); ctx.lineTo(ex + sd * 2 * s, eyeY + 2 * s);
        ctx.stroke();
      }
    } else {
      const blink = !scared && Math.sin(time * 0.8 + this.id * 2.3) > 0.985;
      for (const ex of [-eyeX, eyeX]) {
        if (blink) {
          ctx.strokeStyle = INK; ctx.lineWidth = 1.8 * s;
          ctx.beginPath(); ctx.moveTo(ex - 2 * s, eyeY); ctx.lineTo(ex + 2 * s, eyeY); ctx.stroke();
          continue;
        }
        if (scared) {
          ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.arc(ex, eyeY, 3.1 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = COAL;
        const jit = scared ? Math.sin(time * 40 + this.id) * 0.6 : 0;
        ctx.beginPath(); ctx.arc(ex + jit, eyeY, (scared ? 1.3 : 2) * s, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Coal mouth: a dotted smile, or a round "o" when frightened
    ctx.fillStyle = COAL;
    if (this.alive && scared) {
      ctx.beginPath(); ctx.ellipse(0, 5.2 * s, 2.4 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      const smile = this.alive ? 1 : -1;
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath(); ctx.arc(k * 2.3 * s, (5.6 - smile * Math.abs(k) * 0.9) * s, 1 * s, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Carrot nose pointing the way he is facing
    ctx.fillStyle = col.carrot; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-dir * 0.5 * s, -0.8 * s);
    ctx.lineTo(dir * 11.5 * s, 1.6 * s);
    ctx.lineTo(-dir * 0.5 * s, 3 * s);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  // Draw every part that belongs to one connected piece of the snowman.
  _drawPiece(ctx, scr, piece, col, time) {
    const S = this.s;
    const s = this.scale;
    this._drawArm(ctx, scr, S, ARM_BONES[0], ARM_BONES[1], piece, time);
    this._drawArm(ctx, scr, S, ARM_BONES[2], ARM_BONES[3], piece, time);
    if (piece.has(2)) this._ball(ctx, scr[2], 17 * s, col);
    if (piece.has(1)) this._drawChest(ctx, scr[1], col);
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
      const lift = Math.max(0, P[2].z - RADII[2] * this.L);
      const k = Math.max(0.32, 1 - lift / 260);
      ctx.fillStyle = 'rgba(30, 18, 12, 0.26)';
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy + 3, 21 * s * k, 8.5 * s * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    this._drawPiece(ctx, scr, body, col, time);
    if (shk) this._drawElectricArcs(ctx, scr, s, shk.map((on, i) => on && body.has(i)));
    ctx.restore();
  }

  // Each broken-off part is depth-sorted on its own so it can lie across the room from the rest.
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
        x0: x0 - 7, x1: x1 + 7, y0: y0 - 7, y1: y1 + 7, z0, z1: z1 + (piece.has(0) ? 8 : 0),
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
            if (pieceShk.includes(true)) this._drawElectricArcs(ctx, scr, this.scale, pieceShk);
          }
          ctx.restore();
        },
      });
    }
    return out.length > 0 ? out : null;
  }
}
