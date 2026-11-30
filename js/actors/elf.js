// 2.5D Isometric Humanoid Ragdoll Elf extending RagdollActor:
// 11-point skeleton, 2-bone analytical IK walking/working/hiding/cleanup AI,
// workshop & stablehand props, chimney cannon ejection, and storybook cartoon art.

import {
  SUB,
  clamp,
  solveIK2D,
  isoToScreen,
  setPointVel3D,
} from '../physics.js';
import {
  RagdollActor,
  INK,
  pick,
  rand,
  angleDiff,
  resolveFloorPoint,
} from './ragdoll.js';

export { resolveFloorPoint };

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
const STABLE_CHEERFUL_LINES = ['♪', '♫', 'Good deer!', 'Fresh hay!', 'Whoa there!', 'Barn duty!'];
const CHEF_CHEERFUL_LINES = ['♪', '♫', 'Smells yum!', 'Fresh batch!', 'Warm & sweet!', 'Baking time!'];
const STABLE_DELIVER_LINES = ['Carrot run!', 'Fresh feed!', 'Coming through!', 'Dinner time!'];
const CHEF_DELIVER_LINES = ['Hot tray!', 'Fresh cookies!', 'Coming through!', 'Order up!'];
const WORK_LINES = {
  hammer_train: ['Tap tap!', 'Choo choo!', 'Almost done!', 'Nailed it!', 'Tight fit!'],
  saw_wood: ['Measure twice!', 'Watch the fingers!', 'Smooth cut!', 'Nice grain!'],
  hammer_bench: ["Fixin' up!", 'Tap tap!', 'Solid wood!', 'Tighten up!'],
  tune_press: ['All oiled up!', 'Tighten bolt!', 'Heavy duty!', 'Stamp ready!'],
  pack_crate: ['Packed tight!', 'Nice bow!', 'Ready for Santa!', 'Special delivery!'],
  decorate_tree: ['So sparkly!', 'Mind the wire!', 'Needs tinsel!', 'Ho ho!'],
  warm_fire: ['So cozy!', 'Warm paws!', 'Toasty fire!', 'Brrr outside!'],
  check_list: ['Checking twice!', 'On schedule!', 'Nice list!', 'Next batch!'],
  floor_craft: ['Paint time!', '♪', '♫', 'Toy time!', 'Pretty ribbon!'],
  deliver: ['Coming through!', 'Fresh toy!', 'Special delivery!', '♪'],
  fix_window: ['Drafty in here!', 'New glass!', 'Glazing it up!', 'Good as new!'],
  mop_mess: ['Mop mop mop!', 'Who spilled jam?!', 'Spotless!', 'Nothing to see!', 'Sparkling!'],
  clear_corpse: ['Tidying up...', 'Sweep sweep!', 'Back to normal!', 'Nothing happened!'],
  // Stablehand chores!
  pitch_hay: ['Fresh hay!', 'Fluff fluff!', 'Cozy stall!', 'Watch the lantern!'],
  feed_carrot: ['Who wants carrots?', 'Good deer!', 'Crunchy treat!', 'Dinner time!'],
  groom_stall: ['Brushing coats!', 'Shiny hooves!', 'Stable duty!', 'Nice & neat!'],
  fill_trough: ['Fresh water!', 'Fill it up!', 'Nice & cool!', 'Drink up, deer!'],
  check_gate: ['Latch looks good!', 'Roll call!', 'Ready to fly!', 'Sleigh prep!'],
  // Bakery chef chores!
  knead_dough: ['Roll it flat!', 'Pinch of spice!', 'More flour!', 'Smells yum!'],
  whip_frosting: ['Whip it good!', 'Sweet icing!', 'So fluffy!', 'Extra sugar!'],
  check_oven: ['Smells ready!', 'Golden brown!', 'Hot batch!', 'Mind the door!'],
  stir_cocoa: ['Extra marshmallows!', 'Nice & piping!', 'Stir stir!', 'Rich cocoa!'],
  pack_cookies: ['Fresh batch!', 'Gumdrop check!', 'For Santa!', 'Cool down!'],
  bake_roll: ['Paper thin!', 'Watch the fingers!', 'Smooth dough!', 'Nice sheet!'],
};
const HIDE_LINES = ['Shhh...', 'Hide!!', "Don't see me!", 'Stay low!', 'Quiet...'];
const PEEK_LINES = ['Coast clear?', 'Is it gone?', 'Psst...', 'Still there?!'];
const FLUSH_LINES = ['FOUND ME!!', 'ABORT!!', 'SCATTER!!', 'EEK!!', 'RUN!!'];
const GRAB_LINES = ['EEK!', 'HEY!!', 'PUT ME DOWN!', 'SANTA?!', 'NOOO!', 'MY HAT!'];
const PANIC_LINES = ['AAAH!!', 'HR!!', 'NOT AGAIN!', 'RUN!!', 'SANTA HELP!', 'OH NO!!'];
const FIRE_LINES = ['HOT!!', 'FIRE!!', 'TOASTY!', 'AAAHH!!'];
const OVEN_LINES = ['TOO HOT!!', 'NOT A COOKIE!!', '375 DEGREES!!', 'HALF BAKED!!'];
const CHIMNEY_LINES = ['HO HO NOOO!!', 'TOO TIGHT!!', 'SOOT!!', 'NOT SANTA!!'];
const SHOCK_LINES = ['BZZZT!!', 'MY FILLINGS!', '1000 VOLTS!', 'SHOOOCK!!', 'ZAAAP!!'];
const VOID_HELD_LINES = ['NOT THE VOID!!', 'SO HIGH!!', "DON'T DROP ME!", 'PUT ME BACK!', 'VERTIGO!!'];
const VOID_FALL_LINES = ['WAAAAAAH!!', 'BYEEEE!!', 'SEEEE YAAA!', 'NOOOOOO!!'];
const SPLAT_WORDS = ['SPLAT!', 'CRUNCH!', 'BONK!', 'WHAM!', 'OUCH!', 'THWACK!'];

const ELF_LINES = {
  grab: GRAB_LINES,
  fire: FIRE_LINES,
  oven: OVEN_LINES,
  shock: SHOCK_LINES,
  voidHeld: VOID_HELD_LINES,
  voidFall: VOID_FALL_LINES,
  splat: SPLAT_WORDS,
};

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

const CARROT_HUES = [
  ['#f58220', '#ffab52', '#c95f10'],
  ['#ee7417', '#fb9d45', '#bd560c'],
  ['#f9902e', '#ffb966', '#d06a16'],
];

// One plump tapered carrot: leafy top at (sx, sy), tip pointing along `ang`
export function drawCarrot(ctx, sx, sy, ang, len, hue = 0) {
  const [body, light, ridge] = CARROT_HUES[hue % CARROT_HUES.length];
  const w = len * 0.21;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ang);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // Feathery green top (three leaves fanning out behind the shoulder)
  for (const [la, ll, col] of [[-0.55, 0.42, '#2f8a3f'], [0.5, 0.40, '#2f8a3f'], [0, 0.52, '#49b35a']]) {
    ctx.save();
    ctx.rotate(la);
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.quadraticCurveTo(-len * ll * 0.5, -w * 0.75, -len * ll, 0);
    ctx.quadraticCurveTo(-len * ll * 0.5, w * 0.75, 1, 0);
    ctx.closePath();
    ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.fillStyle = col; ctx.fill();
    ctx.restore();
  }

  // Body
  const bodyPath = () => {
    ctx.beginPath();
    ctx.moveTo(0, -w);
    ctx.bezierCurveTo(len * 0.45, -w * 1.05, len * 0.8, -w * 0.35, len, 0);
    ctx.bezierCurveTo(len * 0.8, w * 0.35, len * 0.45, w * 1.05, 0, w);
    ctx.quadraticCurveTo(-w * 0.75, 0, 0, -w);
    ctx.closePath();
  };
  bodyPath();
  ctx.strokeStyle = INK; ctx.lineWidth = 3.8; ctx.stroke();
  ctx.fillStyle = body; ctx.fill();

  ctx.save();
  bodyPath();
  ctx.clip();
  // Highlight along the upper edge + little growth rings
  ctx.fillStyle = light;
  ctx.beginPath(); ctx.ellipse(len * 0.3, -w * 0.75, len * 0.36, w * 0.5, 0.05, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = ridge; ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [f, side] of [[0.24, 1], [0.46, -1], [0.64, 1]]) {
    ctx.moveTo(len * f, side * w);
    ctx.lineTo(len * f + 0.6, side * w * 0.15);
  }
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

export class Elf extends RagdollActor {
  constructor(x, y, opts = {}) {
    const scale = rand(0.90, 1.06);
    super(x, y, {
      ...opts,
      species: 'elf',
      mass: 1.0,
      scale,
      L: 94 * scale,
      maxHp: 100,
    });

    this.palette = pick(ELF_PALETTES);
    this.skin = pick(SKIN_TONES);
    this.hair = pick(HAIR_COLORS);
    this.isChef = Boolean(opts.isChef);
    this.isStablehand = Boolean(opts.isStablehand);
    this.overallColor = pick(['#4a6fa5', '#8a5a34', '#6b7a3a', '#5b6f8f', '#9a6238']);
    this.prop = opts.prop ?? (Math.random() < 0.42 ? (Math.random() < 0.55 ? 'hammer' : 'gift') : null);
    this.giftColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#94489e']);
    this.paintColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#4cd964', '#94489e']);

    // Smart Workshop / Stablehand & Hiding AI state
    this.aiMode = 'idle';
    this.stationId = opts.stationId ?? null;
    this.workKind = opts.workKind ?? null;
    this.workPoint = null;
    this.cleanupTarget = null;
    this.carryingGift = false;
    this.workActionCooldown = rand(0.25, 0.65);
    this.hidingSpotId = null;
    this.hideTimer = 0;
    this.crouch = 0;
    this.peek = 0;
    this.peekPhase = rand(0, Math.PI * 2);
    this.compromisedSpots = new Map();
    this.cursorNotice = 0;
    this.goalX = x;
    this.goalY = y;
    this.goalFace = null;
    this.stuckTimer = 0;
    this.lastPosX = x;
    this.lastPosY = y;
    this.avoidTurnDir = (this.id % 2 === 0 ? 1 : -1);
    this.smoothSteerX = Math.cos(this.heading);
    this.smoothSteerY = Math.sin(this.heading);

    // Floppy hat spring
    this.hatSway = -this.dir * 0.45;
    this.hatSwayVel = 0;

    this._initSkeleton(BONES, RADII, { a: 0, b: 2, len: 0.46, stiff: 0.12 }, opts);
  }

  getLines(category) {
    return ELF_LINES[category] || super.getLines(category);
  }

  _clearTasks() {
    this.stationId = null;
    this.workKind = null;
    this.workPoint = null;
    this.cleanupTarget = null;
    this.carryingGift = false;
    this.hidingSpotId = null;
    this.hideTimer = 0;
    this.crouch = 0;
    this.peek = 0;
  }

  // 3D analytical 2-bone IK pose for standing / walking / working / hiding / panicking!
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
    const hiding = this.state === 'hide' && !this.onFire;
    const scared = !hiding && (this.fear > 0 || this.state === 'panic' || this.onFire);
    const working = this.state === 'work' && !scared && !hiding;
    const moving = this.moving && !working && !hiding;
    const effCrouch = this.crouch * (1 - this.peek * 0.42);

    const stride = moving ? (scared ? 0.14 : 0.115) * L : 0.03 * L;
    const lift = moving ? (scared ? 0.085 : 0.065) * L : 0;
    const sn = moving ? Math.sin(ph) : 1;
    const cs = moving ? Math.cos(ph) : 0;
    const bob = moving
      ? Math.abs(sn) * (scared ? 0.026 : 0.018) * L
      : hiding
        ? Math.sin(t * 2.8 + this.id) * 0.004 * L
        : Math.sin(t * 4.2 + this.id) * 0.008 * L;
    const shiver = (scared && !moving)
      ? Math.sin(t * 28 + this.id) * 0.006 * L
      : hiding
        ? Math.sin(t * 24 + this.id) * 0.0045 * L
        : 0;

    const floorWorkDip = working && this.workKind === 'floor_craft' ? 0.075 * L : 0;
    const hx = this.x + sx * shiver;
    const hy = this.y + sy * shiver;
    const hz = fr + (0.30 - effCrouch * 0.145) * L - floorWorkDip + bob;
    const lean = (scared && moving ? 0.06 : effCrouch > 0.1 ? 0.045 * effCrouch : working ? 0.038 : 0.015) * L;
    const spineH = (0.26 - effCrouch * 0.035) * L;
    const neckH = (0.20 - effCrouch * 0.02) * L;

    T[2][0] = hx; T[2][1] = hy; T[2][2] = hz;
    T[1][0] = hx + fx * lean; T[1][1] = hy + fy * lean; T[1][2] = hz + spineH;
    T[0][0] = T[1][0] + fx * 0.018 * L; T[0][1] = T[1][1] + fy * 0.018 * L; T[0][2] = T[1][2] + neckH;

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

    const footSpread = (0.065 + effCrouch * 0.025) * L;
    const lFootFwd = hiding ? -0.02 * L : sn * stride;
    const lFootZ = fr + Math.max(0, cs) * lift;
    const rFootFwd = hiding ? 0.04 * L : -sn * stride;
    const rFootZ = fr + Math.max(0, -cs) * lift;

    placeLimb(7, 8, hx, hy, hz, lFootFwd, -footSpread, lFootZ, 0.16 * L, 0.16 * L, 1);
    placeLimb(9, 10, hx, hy, hz, rFootFwd, footSpread, rFootZ, 0.16 * L, 0.16 * L, 1);

    const nx = T[1][0];
    const ny = T[1][1];
    const nz = T[1][2];

    if (hiding) {
      const peekLift = this.peek * 0.04 * L;
      placeLimb(3, 4, nx, ny, nz, 0.08 * L, -0.09 * L, nz - 0.06 * L + peekLift, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, 0.07 * L, 0.09 * L, nz + 0.06 * L + peekLift, 0.14 * L, 0.13 * L, -1);
    } else if (scared) {
      const w1 = Math.sin(t * 11 + this.id) * 0.035 * L;
      const w2 = Math.sin(t * 12.5 + this.id + 1.2) * 0.035 * L;
      placeLimb(3, 4, nx, ny, nz, w1, -0.15 * L, nz + 0.18 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, w2, 0.15 * L, nz + 0.18 * L, 0.14 * L, 0.13 * L, -1);
    } else if (working) {
      if (this.workKind === 'saw_wood' || this.prop === 'plank' || this.workKind === 'knead_dough' || this.workKind === 'bake_roll' || this.prop === 'rollingPin') {
        const push = Math.sin(t * 7.2 + this.id) * 0.065 * L;
        placeLimb(3, 4, nx, ny, nz, 0.14 * L + push, -0.09 * L, nz - 0.05 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.14 * L + push, 0.09 * L, nz - 0.05 * L, 0.14 * L, 0.13 * L, -1);
      } else if (this.prop === 'brush' || this.prop === 'curryBrush' || this.prop === 'whisk' || this.workKind === 'whip_frosting' || this.workKind === 'stir_cocoa') {
        const strokeX = Math.sin(t * 9.5 + this.id) * 0.06 * L;
        const strokeZ = Math.cos(t * 9.5 + this.id) * 0.05 * L;
        placeLimb(3, 4, nx, ny, nz, 0.06 * L, -0.11 * L, nz - 0.12 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.18 * L, 0.08 * L + strokeX, nz - 0.01 * L + strokeZ, 0.14 * L, 0.13 * L, -1);
      } else if (this.prop === 'wrench' || this.workKind === 'tune_press') {
        const ang = t * 7.5 + this.id;
        placeLimb(3, 4, nx, ny, nz, 0.04 * L, -0.12 * L, nz - 0.14 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, (0.16 + Math.cos(ang) * 0.04) * L, 0.09 * L, nz + (Math.sin(ang) * 0.08 - 0.03) * L, 0.14 * L, 0.13 * L, -1);
      } else if (this.workKind === 'warm_fire') {
        const rub = Math.sin(t * 8.5 + this.id) * 0.025 * L;
        placeLimb(3, 4, nx, ny, nz, 0.18 * L, -0.05 * L, nz - 0.04 * L + rub, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.18 * L, 0.05 * L, nz - 0.04 * L - rub, 0.14 * L, 0.13 * L, -1);
      } else if (this.workKind === 'decorate_tree') {
        const reach = Math.sin(t * 4.2 + this.id) * 0.04 * L;
        placeLimb(3, 4, nx, ny, nz, 0.06 * L, -0.11 * L, nz - 0.12 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.15 * L, 0.08 * L, nz + 0.13 * L + reach, 0.14 * L, 0.13 * L, -1);
      } else if (this.workKind === 'check_list' || this.workKind === 'check_gate' || this.prop === 'list') {
        const tap = Math.sin(t * 6.0 + this.id) * 0.03 * L;
        placeLimb(3, 4, nx, ny, nz, 0.16 * L, -0.07 * L, nz - 0.03 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.15 * L, 0.04 * L, nz - 0.02 * L + tap, 0.14 * L, 0.13 * L, -1);
      } else if (this.prop === 'mop' || this.prop === 'pitchfork' || this.workKind === 'mop_mess' || this.workKind === 'clear_corpse' || this.workKind === 'pitch_hay') {
        const sweep = Math.sin(t * 8.4 + this.id);
        const reachHigh = Boolean(this.workPoint && this.workPoint.z > 55);
        const zOff = reachHigh ? 0.11 * L : -0.07 * L;
        placeLimb(3, 4, nx, ny, nz, (0.14 + sweep * 0.035) * L, (-0.07 + sweep * 0.055) * L, nz + zOff, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, (0.16 + sweep * 0.035) * L, (0.07 + sweep * 0.055) * L, nz + zOff - 0.03 * L, 0.14 * L, 0.13 * L, -1);
      } else if (this.prop === 'gift' || this.prop === 'carrot' || this.prop === 'cookieTray' || this.prop === 'bucket') {
        const bobGift = Math.sin(t * 6.0 + this.id) * 0.035 * L;
        placeLimb(3, 4, nx, ny, nz, 0.16 * L, -0.07 * L, nz - 0.09 * L + bobGift, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, 0.17 * L, 0.07 * L, nz - 0.09 * L + bobGift, 0.14 * L, 0.13 * L, -1);
      } else {
        const raw = Math.sin(t * 9.8 + this.id);
        const swing = raw >= 0 ? Math.pow(raw, 0.65) : -Math.pow(-raw, 1.35);
        placeLimb(3, 4, nx, ny, nz, 0.09 * L, -0.10 * L, nz - 0.12 * L, 0.14 * L, 0.13 * L, -1);
        placeLimb(5, 6, nx, ny, nz, (0.17 + swing * 0.04) * L, 0.09 * L, nz + (swing * 0.16 - 0.02) * L, 0.14 * L, 0.13 * L, -1);
      }
    } else if (this.prop === 'gift' || this.prop === 'plank' || this.prop === 'mop' || this.prop === 'pitchfork' || this.prop === 'carrot' || this.prop === 'rollingPin' || this.prop === 'cookieTray' || this.prop === 'bucket') {
      placeLimb(3, 4, nx, ny, nz, 0.14 * L, -0.07 * L, nz - 0.11 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, 0.16 * L, 0.07 * L, nz - 0.11 * L, 0.14 * L, 0.13 * L, -1);
    } else if (this.prop === 'list') {
      placeLimb(3, 4, nx, ny, nz, 0.14 * L, -0.08 * L, nz - 0.05 * L, 0.14 * L, 0.13 * L, -1);
      const sw = moving ? sn * 0.09 * L : 0;
      placeLimb(5, 6, nx, ny, nz, sw, 0.11 * L, nz - 0.20 * L, 0.14 * L, 0.13 * L, -1);
    } else {
      const sw = moving ? sn * 0.11 * L : 0;
      placeLimb(3, 4, nx, ny, nz, -sw, -0.11 * L, nz - 0.22 * L, 0.14 * L, 0.13 * L, -1);
      placeLimb(5, 6, nx, ny, nz, sw, 0.11 * L, nz - 0.22 * L, 0.14 * L, 0.13 * L, -1);
    }
  }

  scare(srcX, srcY, iso, fx, audio) {
    if (!this.alive) return;
    const wasCalm = this.state === 'walk' || this.state === 'work';
    this.fear = Math.max(this.fear, rand(4.5, 7.5));
    this.pause = 0;
    this.prop = null;
    this.stationId = null;
    this.workKind = null;
    this.workPoint = null;
    this.cleanupTarget = null;
    this.carryingGift = false;
    if (wasCalm) {
      this.state = 'panic';
      this.aiMode = 'to_hide';
      this.hidingSpotId = null;
      this.heading = Math.atan2(this.y - srcY, this.x - srcX) + rand(-0.25, 0.25);
      if (this.speechCooldown <= 0) {
        this.speechCooldown = rand(2.2, 4.4);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(Math.random() < 0.45 ? HIDE_LINES : PANIC_LINES), true, this.p[0]);
        if (Math.random() < 0.35) audio.playScream(0.92);
      }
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

  update(dt, t, env, scares, grabs, fx, audio, onDeath) {
    const { iso } = env;

    // Baking inside the brick cookie oven -> DING! fiery cannonball launch!
    if (this.inOven) {
      this._stepInOven(dt, env, fx, audio);
      return;
    }

    // Sliding down the brick chimney shaft -> fiery hearth cannon ejection!
    if (this.inChimney) {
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
      return;
    }

    if (this._updateCommonTimers(dt, env, fx, audio, onDeath)) return;

    if (this.state === 'walk' || this.state === 'work' || this.state === 'panic' || this.state === 'hide') {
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
        if (this.fear > 0 || this.onFire || (env.workshopThreat > 1.5)) {
          this.state = 'panic';
          this.aiMode = 'to_hide';
          this.fear = Math.max(this.fear, 3.8);
        } else {
          this.state = 'walk';
          this.aiMode = 'idle';
        }
      }
    } else {
      this._updateRagSettleAndBleed(dt, env, fx, audio, onDeath);
    }

    // Update floppy hat visual spring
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

  _pickCleanupTask(env) {
    const { iso, walkBounds, obstacles, windows = [], messes = [], actors = [] } = env;

    const claimedWindows = new Set();
    const claimedMesses = new Set();
    const claimedCorpses = new Set();
    for (const other of actors) {
      if (other === this || !other.alive || !other.cleanupTarget) continue;
      const ct = other.cleanupTarget;
      if (ct.kind === 'window') claimedWindows.add(ct.windowId);
      else if (ct.kind === 'mess') claimedMesses.add(ct.messId);
      else if (ct.kind === 'corpse') claimedCorpses.add(ct.corpseElf);
    }

    // 1. Repair broken windows first!
    const brokenWin = windows.find((w) => w.broken && !claimedWindows.has(w.id));
    if (brokenWin) {
      const stand = brokenWin.repairStand || (brokenWin.wall === 'left'
        ? { x: 30, y: clamp((brokenWin.a0 + brokenWin.a1) * 0.5, 40, 480), face: Math.PI, wp: { x: 6, y: (brokenWin.a0 + brokenWin.a1) * 0.5, z: 120 } }
        : { x: clamp((brokenWin.a0 + brokenWin.a1) * 0.5, 40, 480), y: 48, face: -Math.PI * 0.5, wp: { x: (brokenWin.a0 + brokenWin.a1) * 0.5, y: 6, z: 124 } });
      this.stationId = null;
      this.hidingSpotId = null;
      this.carryingGift = false;
      this.cleanupTarget = { kind: 'window', windowId: brokenWin.id };
      this.workKind = 'fix_window';
      this.workPoint = stand.wp;
      this.prop = 'hammer';
      this.goalX = stand.x;
      this.goalY = stand.y;
      this.goalFace = stand.face;
      this.aiMode = 'to_cleanup';
      this.state = 'walk';
      this.pause = 0;
      this.stuckTimer = 0;
      return true;
    }

    // 2. Sweep away settled fallen elves or reindeer!
    let bestCorpse = null;
    let bestCorpseD = Infinity;
    for (const deadActor of actors) {
      if (
        deadActor === this ||
        !deadActor.dead ||
        deadActor.held > 0 ||
        deadActor.inChimney ||
        deadActor.alpha <= 0.05 ||
        deadActor.deadT < 1.8 ||
        !deadActor.isOverFloor(iso) ||
        claimedCorpses.has(deadActor)
      ) {
        continue;
      }
      const d = Math.hypot(deadActor.p[2].x - this.x, deadActor.p[2].y - this.y);
      if (d < bestCorpseD) {
        bestCorpseD = d;
        bestCorpse = deadActor;
      }
    }
    if (bestCorpse) {
      const cx = bestCorpse.p[2].x;
      const cy = bestCorpse.p[2].y;
      const cz = Math.max(10, bestCorpse.p[2].z);
      const stand = resolveFloorPoint(cx + 24, cy + 20, walkBounds, obstacles, 12);
      this.stationId = null;
      this.hidingSpotId = null;
      this.carryingGift = false;
      this.cleanupTarget = { kind: 'corpse', corpseElf: bestCorpse };
      this.workKind = 'clear_corpse';
      this.workPoint = { x: cx, y: cy, z: cz };
      this.prop = 'mop';
      this.goalX = stand.x;
      this.goalY = stand.y;
      this.goalFace = Math.atan2(cy - stand.y, cx - stand.x);
      this.aiMode = 'to_cleanup';
      this.state = 'walk';
      this.pause = 0;
      this.stuckTimer = 0;
      return true;
    }

    // 3. Mop up blood splatters, smears, puddles & scorch marks!
    let bestMess = null;
    let bestMessD = Infinity;
    for (const m of messes) {
      if (claimedMesses.has(m.id)) continue;
      let tx, ty;
      if (m.target === 'floor') { tx = m.x; ty = m.y; }
      else if (m.target === 'wallLeft') { tx = 32; ty = clamp(m.x, 34, 486); }
      else if (m.target === 'wallRight') { tx = clamp(m.x, 34, 486); ty = 32; }
      else if (m.target === 'door') { tx = env.door ? env.door.spawnX : 148; ty = 42; }
      else { tx = 260; ty = 240; }
      const d = Math.hypot(tx - this.x, ty - this.y);
      if (d < bestMessD) {
        bestMessD = d;
        bestMess = m;
      }
    }
    if (bestMess) {
      let stand, face, wp;
      if (bestMess.target === 'floor') {
        stand = resolveFloorPoint(bestMess.x, bestMess.y, walkBounds, obstacles, 12);
        const dx = bestMess.x - stand.x;
        const dy = bestMess.y - stand.y;
        face = Math.hypot(dx, dy) > 4 ? Math.atan2(dy, dx) : rand(0, Math.PI * 2);
        wp = { x: bestMess.x, y: bestMess.y, z: 8 };
      } else if (bestMess.target === 'wallLeft') {
        const wy = clamp(bestMess.x, 34, 486);
        stand = resolveFloorPoint(28, wy, walkBounds, obstacles, 12);
        face = Math.PI;
        wp = { x: 4, y: wy, z: clamp(212 - bestMess.y, 18, 155) };
      } else if (bestMess.target === 'wallRight') {
        const wx = clamp(bestMess.x, 34, 486);
        stand = resolveFloorPoint(wx, 28, walkBounds, obstacles, 12);
        face = -Math.PI * 0.5;
        wp = { x: wx, y: 4, z: clamp(212 - bestMess.y, 18, 155) };
      } else if (bestMess.target === 'door') {
        const dx = env.door ? env.door.spawnX : 148;
        stand = resolveFloorPoint(dx, 42, walkBounds, obstacles, 12);
        face = -Math.PI * 0.5;
        wp = { x: dx, y: 4, z: 48 };
      } else {
        stand = resolveFloorPoint(260, 240, walkBounds, obstacles, 12);
        face = -Math.PI * 0.75;
        wp = { x: 260, y: 240, z: 120 };
      }
      this.stationId = null;
      this.hidingSpotId = null;
      this.carryingGift = false;
      this.cleanupTarget = { kind: 'mess', messId: bestMess.id, surface: bestMess.target };
      this.workKind = 'mop_mess';
      this.workPoint = wp;
      this.prop = 'mop';
      this.goalX = stand.x;
      this.goalY = stand.y;
      this.goalFace = face;
      this.aiMode = 'to_cleanup';
      this.state = 'walk';
      this.pause = 0;
      this.stuckTimer = 0;
      return true;
    }

    return false;
  }

  _pickNextCalmTask(env, preferredStationId = null, preferDelivery = false) {
    const { windows = [], messes = [], actors = [], iso } = env;
    const hasBroken = windows.some((w) => w.broken);
    const hasMess = messes.length > 0;
    const hasCorpse = actors.some(
      (e) => e.dead && e.held === 0 && !e.inChimney && e.alpha > 0.05 && e.deadT > 1.8 && e.isOverFloor(iso)
    );

    if (hasBroken || hasMess || hasCorpse) {
      const cleaners = actors.filter((e) => e !== this && e.alive && e.cleanupTarget).length;
      const cleanupChance = cleaners < 2 ? 0.92 : 0.72;
      if (!preferDelivery && Math.random() < cleanupChance) {
        if (this._pickCleanupTask(env)) return true;
      }
    }
    this.cleanupTarget = null;
    return this._pickWorkshopStation(env, preferredStationId, preferDelivery);
  }

  _pickWorkshopStation(env, preferredId = null, preferDelivery = false) {
    const stations = env.stations || [];
    if (stations.length === 0) return false;
    const actors = env.actors || [];

    const occupied = new Set();
    for (const other of actors) {
      if (other !== this && other.alive && other.stationId && other.state !== 'rag') {
        occupied.add(other.stationId);
      }
    }

    let chosen = null;
    if (preferredId) {
      const pref = stations.find((st) => st.id === preferredId && !occupied.has(st.id));
      if (pref) chosen = pref;
    }

    if (!chosen) {
      const candidates = stations.filter((st) => !occupied.has(st.id) && st.id !== this.stationId);
      const pool = candidates.length > 0 ? candidates : stations.filter((st) => !occupied.has(st.id));
      const finalPool = pool.length > 0 ? pool : stations;

      let totalW = 0;
      const weights = finalPool.map((st) => {
        let w = st.weight || 1;
        if (preferDelivery) {
          w = st.isDelivery ? w * 5.0 : w * 0.15;
        }
        totalW += w;
        return w;
      });
      let r = Math.random() * totalW;
      for (let i = 0; i < finalPool.length; i++) {
        r -= weights[i];
        if (r <= 0) {
          chosen = finalPool[i];
          break;
        }
      }
      if (!chosen) chosen = finalPool[finalPool.length - 1];
    }

    this.stationId = chosen.id;
    this.workKind = chosen.kind;
    this.workPoint = chosen.workPoint;
    this.goalX = chosen.x + rand(-4, 4);
    this.goalY = chosen.y + rand(-4, 4);
    this.goalFace = chosen.face;
    this.hidingSpotId = null;

    if (preferDelivery && chosen.isDelivery) {
      this.carryingGift = true;
      this.prop = chosen.deliveryProp || 'gift';
      this.giftColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#94489e', '#3c9a4c']);
      this.aiMode = 'deliver';
    } else {
      this.carryingGift = false;
      this.prop = chosen.tools && chosen.tools.length > 0 ? pick(chosen.tools) : null;
      if (this.prop === 'gift') {
        this.giftColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#94489e', '#3c9a4c']);
      } else if (this.prop === 'brush') {
        this.paintColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#4cd964', '#94489e']);
      }
      this.aiMode = 'to_station';
    }
    this.state = 'walk';
    this.pause = 0;
    this.stuckTimer = 0;
    return true;
  }

  _pickHidingSpot(env, threats, t) {
    const spots = env.hidingSpots || [];
    if (spots.length === 0) return false;
    const actors = env.actors || [];

    for (const [sid, exp] of this.compromisedSpots.entries()) {
      if (t > exp) this.compromisedSpots.delete(sid);
    }

    const occCounts = new Map();
    for (const other of actors) {
      if (other !== this && other.alive && other.hidingSpotId && (other.state === 'hide' || other.state === 'panic')) {
        occCounts.set(other.hidingSpotId, (occCounts.get(other.hidingSpotId) || 0) + 1);
      }
    }

    let best = null;
    let bestScore = -Infinity;

    for (const spot of spots) {
      let minThreatD = 500;
      let sumThreatD = 0;
      let coverBonus = 0;
      let pathRisk = 0;

      for (const th of threats) {
        const d = Math.hypot(spot.x - th.x, spot.y - th.y);
        if (d < minThreatD) minThreatD = d;
        sumThreatD += d;

        const toCoverX = spot.coverX - spot.x;
        const toCoverY = spot.coverY - spot.y;
        const toThreatX = th.x - spot.x;
        const toThreatY = th.y - spot.y;
        const cl = Math.hypot(toCoverX, toCoverY) || 1;
        const tl = Math.hypot(toThreatX, toThreatY) || 1;
        const align = (toCoverX * toThreatX + toCoverY * toThreatY) / (cl * tl);
        if (align > 0.15) coverBonus += 95 * align;

        const segX = spot.x - this.x;
        const segY = spot.y - this.y;
        const segL2 = segX * segX + segY * segY || 1;
        const proj = clamp(((th.x - this.x) * segX + (th.y - this.y) * segY) / segL2, 0, 1);
        const nearX = this.x + segX * proj;
        const nearY = this.y + segY * proj;
        const pathD = Math.hypot(th.x - nearX, th.y - nearY);
        if (pathD < 85) pathRisk += (85 - pathD) * 1.6;
      }

      const avgThreatD = threats.length > 0 ? sumThreatD / threats.length : 260;
      const distSelf = Math.hypot(spot.x - this.x, spot.y - this.y);
      const occ = occCounts.get(spot.id) || 0;
      const compromised = this.compromisedSpots.has(spot.id) ? 1 : 0;

      const score =
        minThreatD * 1.25 +
        avgThreatD * 0.4 +
        coverBonus -
        distSelf * 0.22 -
        occ * 480 -
        compromised * 360 -
        pathRisk +
        rand(-18, 18);

      if (score > bestScore) {
        bestScore = score;
        best = spot;
      }
    }

    if (!best) return false;
    this.hidingSpotId = best.id;
    this.stationId = null;
    this.workKind = null;
    this.workPoint = null;
    this.cleanupTarget = null;
    this.carryingGift = false;
    this.goalX = best.x;
    this.goalY = best.y;
    this.goalFace = best.peekFace;
    this.aiMode = 'to_hide';
    this.stuckTimer = 0;
    return true;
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

    const pad = 12;
    const lookPad = pad + 18;
    const avoidScale = clamp((goalDist - 12) / 52, 0.10, 1.0);
    if (obstacles) {
      for (const obs of obstacles) {
        if (obs.kind === 'circle') {
          const dx = this.x - obs.x;
          const dy = this.y - obs.y;
          const d = Math.hypot(dx, dy) || 1;
          const margin = obs.r + lookPad;
          if (d < margin) {
            const nx = dx / d;
            const ny = dy / d;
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
          const nx = dx / d;
          const ny = dy / d;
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

    if (actors) {
      for (const other of actors) {
        if (other === this || !other.alive || other.state === 'rag' || other.inChimney) continue;
        const sepR = other.species === 'reindeer' ? 42 : 28;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-3 && d < sepR) {
          const w = ((sepR - d) / sepR) * avoidScale;
          steerX += (dx / d) * w * 0.85;
          steerY += (dy / d) * w * 0.85;
        }
      }
    }

    if (dodgeThreats && threats.length > 0) {
      for (const th of threats) {
        const dx = this.x - th.x;
        const dy = this.y - th.y;
        const d = Math.hypot(dx, dy);
        const avoidR = th.avoidR || 150;
        if (d > 1e-3 && d < avoidR) {
          const w = (avoidR - d) / avoidR;
          steerX += (dx / d) * w * (th.kind === 'grab' ? 2.4 : 1.75);
          steerY += (dy / d) * w * (th.kind === 'grab' ? 2.4 : 1.75);
        }
      }
    }

    const wallM = 20;
    const wallScale = clamp((goalDist - 16) / 54, 0, 1);
    if (this.x < walkBounds.minX + wallM) steerX += ((walkBounds.minX + wallM - this.x) / wallM) * 0.9 * wallScale;
    if (this.x > walkBounds.maxX - wallM) steerX -= ((this.x - (walkBounds.maxX - wallM)) / wallM) * 0.9 * wallScale;
    if (this.y < walkBounds.minY + wallM) steerY += ((walkBounds.minY + wallM - this.y) / wallM) * 0.9 * wallScale;
    if (this.y > walkBounds.maxY - wallM) steerY -= ((this.y - (walkBounds.maxY - wallM)) / wallM) * 0.9 * wallScale;

    const steerLen = Math.hypot(steerX, steerY);
    if (steerLen > 0.05) {
      const blend = Math.min(1, dt * 10);
      this.smoothSteerX += (steerX / steerLen - this.smoothSteerX) * blend;
      this.smoothSteerY += (steerY / steerLen - this.smoothSteerY) * blend;
      if (Math.hypot(this.smoothSteerX, this.smoothSteerY) > 0.08) {
        const targetHeading = Math.atan2(this.smoothSteerY, this.smoothSteerX);
        const diff = angleDiff(targetHeading, this.heading);
        const maxTurn = dt * (dodgeThreats ? 8.2 : 6.2);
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
    this.phase += moved / (0.092 * this.L);
    return goalDist;
  }

  _emitWorkEffect(fx, audio) {
    const wp = this.workPoint || {
      x: this.x + Math.cos(this.heading) * 20,
      y: this.y + Math.sin(this.heading) * 20,
      z: 36,
    };

    if (this.workKind === 'saw_wood' || this.prop === 'plank') {
      fx.emitSawdust3D(wp.x, wp.y, wp.z, 5);
    } else if (this.workKind === 'knead_dough' || this.workKind === 'bake_roll' || this.prop === 'rollingPin') {
      fx.burstFlour3D(wp.x, wp.y, wp.z, 3);
    } else if (this.workKind === 'whip_frosting' || this.prop === 'whisk') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, pick(['#fff8f2', '#ff9ebc', '#a8edd0']), 3);
    } else if (this.workKind === 'stir_cocoa' || this.workKind === 'check_oven' || this.workKind === 'pack_cookies') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 3);
    } else if (this.workKind === 'pitch_hay' || this.prop === 'pitchfork') {
      fx.burstStraw3D(wp.x, wp.y, wp.z, 4);
    } else if (this.workKind === 'fill_trough' || this.prop === 'bucket') {
      fx.burstWater3D(wp.x, wp.y, wp.z, 5);
    } else if (this.workKind === 'feed_carrot' || this.workKind === 'groom_stall') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 3);
    } else if (this.prop === 'brush') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, this.paintColor, 3);
    } else if (this.workKind === 'tune_press' || this.prop === 'wrench') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 3);
      audio.playCraftClink();
    } else if (this.workKind === 'decorate_tree') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, pick(['#ffe066', '#5ef2ff', '#ff6b6b']), 3);
    } else if (this.workKind === 'pack_crate') {
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 3);
      if (this.prop === 'hammer') audio.playHammerTap();
    } else if (this.workKind === 'hammer_train' || this.workKind === 'hammer_bench' || (this.workKind === 'floor_craft' && this.prop === 'hammer')) {
      fx.emitSawdust3D(wp.x, wp.y, wp.z, 3);
      fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 2);
      audio.playHammerTap();
    }
  }

  _updateWalkAI(dt, t, env, scares, grabs, fx, audio) {
    const { iso, walkBounds, pointer, workshopThreat = 0 } = env;

    const threats = [];
    for (const sc of scares) {
      threats.push({ x: sc.x, y: sc.y, r: 280, avoidR: 165, kind: 'scare' });
    }
    for (const gr of grabs.values()) {
      threats.push({ x: gr.x, y: gr.y, r: 260, avoidR: 190, kind: 'grab' });
    }

    const panicActive =
      workshopThreat > 0.25 ||
      grabs.size > 0 ||
      this.fear > 0 ||
      this.state === 'panic' ||
      this.state === 'hide';
    const pointerMenacing = Boolean(pointer && pointer.active && pointer.inRoom && panicActive);
    if (pointerMenacing) {
      threats.push({ x: pointer.floorX, y: pointer.floorY, r: 145, avoidR: 155, kind: 'cursor' });
    }

    for (const sc of scares) {
      if (Math.hypot(this.x - sc.x, this.y - sc.y) < 280) {
        if (this.state !== 'hide') {
          this.scare(sc.x, sc.y, iso, fx, audio);
        } else {
          this.fear = Math.max(this.fear, 3.8);
          this.hideTimer = Math.max(this.hideTimer, 2.2);
        }
      }
    }
    for (const gr of grabs.values()) {
      const d = Math.hypot(this.x - gr.x, this.y - gr.y);
      if (d < 250) {
        if (this.state !== 'hide') {
          this.scare(gr.x, gr.y, iso, fx, audio);
        } else if (d < 118) {
          this._flushFromHide(t, iso, fx, audio);
        } else {
          this.fear = Math.max(this.fear, 4.2);
          this.hideTimer = Math.max(this.hideTimer, 2.4);
        }
      }
    }

    if (pointerMenacing) {
      const pd = Math.hypot(this.x - pointer.floorX, this.y - pointer.floorY);
      const triggerR = this.state === 'hide' ? 98 : (workshopThreat > 0.25 ? 142 : 108);
      if (pd < triggerR) {
        this.cursorNotice += dt;
        const noticeThresh = this.state === 'hide' ? 0.22 : 0.16;
        if (this.cursorNotice >= noticeThresh) {
          this.cursorNotice = 0;
          if (this.state === 'hide') {
            this._flushFromHide(t, iso, fx, audio);
          } else if (this.state !== 'panic') {
            this.scare(pointer.floorX, pointer.floorY, iso, fx, audio);
          } else {
            this.fear = Math.max(this.fear, 3.8);
          }
        }
      } else {
        this.cursorNotice = Math.max(0, this.cursorNotice - dt * 2.5);
      }
    } else {
      this.cursorNotice = Math.max(0, this.cursorNotice - dt * 3.0);
    }

    if ((this.state === 'walk' || this.state === 'work') && workshopThreat > 3.5 && this.fear <= 0) {
      if (Math.random() < dt * 0.85) {
        this.fear = rand(4.2, 6.8);
        this.state = 'panic';
        this.aiMode = 'to_hide';
        this.prop = null;
        this.stationId = null;
        this.workKind = null;
        this.workPoint = null;
        this.carryingGift = false;
        this.hidingSpotId = null;
        if (this.speechCooldown <= 0) {
          this.speechCooldown = rand(2.5, 5.0);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(HIDE_LINES), true, this.p[0]);
        }
      }
    }

    const targetCrouch = this.state === 'hide' ? 1 : 0;
    this.crouch += (targetCrouch - this.crouch) * Math.min(1, dt * 11);
    if (this.state === 'hide') {
      const peekWave = Math.sin(t * 2.1 + this.peekPhase);
      const targetPeek = peekWave > 0.55 ? (peekWave - 0.55) / 0.45 : 0;
      this.peek += (targetPeek - this.peek) * Math.min(1, dt * 8);
    } else {
      this.peek += (0 - this.peek) * Math.min(1, dt * 12);
    }

    let sp = this.speed * (this.hp < 40 ? 0.62 : 1.0);

    if (this.onFire) {
      this.state = 'panic';
      this.hidingSpotId = null;
      this.crouch = 0;
      sp = this.speed * 2.05;
      this.moving = true;
      if (Math.hypot(this.goalX - this.x, this.goalY - this.y) < 34 || Math.random() < dt * 1.4) {
        this.goalX = rand(walkBounds.minX + 36, walkBounds.maxX - 36);
        this.goalY = rand(walkBounds.minY + 36, walkBounds.maxY - 36);
      }
      this._steerStep(dt, sp, env, threats, true);
    } else if (this.state === 'hide') {
      this.moving = false;
      this.fear = Math.max(0, this.fear - dt * (workshopThreat > 1 ? 0.45 : 1.1));
      this.hideTimer -= dt;

      if (this.goalFace !== null) {
        const diff = angleDiff(this.goalFace, this.heading);
        this.heading += diff * Math.min(1, dt * 6);
      }

      if (this.speechCooldown <= 0 && Math.random() < dt * 0.24) {
        this.speechCooldown = rand(4.2, 8.0);
        const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
        fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(this.peek > 0.35 ? PEEK_LINES : HIDE_LINES), false, this.p[0]);
      }

      if (this.hideTimer <= 0 && this.fear <= 0 && workshopThreat <= 0.6 && grabs.size === 0) {
        this.hidingSpotId = null;
        this.state = 'walk';
        this.aiMode = 'idle';
        this._pickNextCalmTask(env);
      }
    } else if (this.fear > 0 || this.state === 'panic') {
      this.fear = Math.max(0, this.fear - dt * (workshopThreat > 1 ? 0.65 : 1.0));
      this.state = 'panic';
      this.pause = 0;
      sp = this.speed * 1.92;

      if (!this.hidingSpotId) {
        this._pickHidingSpot(env, threats, t);
      } else {
        for (const th of threats) {
          if (Math.hypot(this.goalX - th.x, this.goalY - th.y) < 92) {
            this.compromisedSpots.set(this.hidingSpotId, t + 5.0);
            this._pickHidingSpot(env, threats, t);
            break;
          }
        }
      }

      const distToCover = Math.hypot(this.goalX - this.x, this.goalY - this.y);
      if (this.hidingSpotId && distToCover < 16) {
        this.x = this.goalX;
        this.y = this.goalY;
        this.state = 'hide';
        this.aiMode = 'hiding';
        this.moving = false;
        this.hideTimer = rand(3.2, 6.2);
        this.peekPhase = rand(0, Math.PI * 2);
        if (this.speechCooldown <= 0 && Math.random() < 0.65) {
          this.speechCooldown = rand(3.0, 6.0);
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 36, pick(HIDE_LINES), false, this.p[0]);
        }
      } else if (this.fear <= 0 && workshopThreat <= 0.6 && grabs.size === 0) {
        this.hidingSpotId = null;
        this.state = 'walk';
        this.aiMode = 'idle';
        this._pickNextCalmTask(env);
      } else {
        this.moving = true;
        this._steerStep(dt, sp, env, threats, true);
        if (Math.hypot(this.x - this.lastPosX, this.y - this.lastPosY) < sp * dt * 0.2) {
          this.stuckTimer += dt;
          if (this.stuckTimer > 0.85) {
            if (this.hidingSpotId) this.compromisedSpots.set(this.hidingSpotId, t + 4.0);
            this._pickHidingSpot(env, threats, t);
          }
        } else {
          this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
        }
      }
    } else {
      if (!this.stationId && !this.cleanupTarget && this.state !== 'work') {
        this._pickNextCalmTask(env);
      }

      if (this.state === 'work') {
        this.moving = false;
        this.stateTimer -= dt;

        if (this.goalFace !== null) {
          const diff = angleDiff(this.goalFace, this.heading);
          this.heading += diff * Math.min(1, dt * 8.5);
        }

        if (this.cleanupTarget) {
          const ct = this.cleanupTarget;
          const wp = this.workPoint || { x: this.x, y: this.y, z: 24 };

          if (ct.kind === 'corpse') {
            const corpse = ct.corpseElf;
            if (!corpse || corpse.held > 0 || corpse.alpha <= 0.02 || !corpse.isOverFloor(iso)) {
              this.cleanupTarget = null;
              this._pickNextCalmTask(env);
            } else {
              corpse.alpha = Math.max(0, corpse.alpha - dt * 0.55);
              if (corpse.alpha < 0.5 && corpse.hasImpaledPoint) {
                for (const pt of corpse.p) {
                  pt.impaledOn = null;
                  pt.pin = false;
                }
                corpse.hasImpaledPoint = false;
              }
              this.workActionCooldown -= dt;
              if (this.workActionCooldown <= 0) {
                this.workActionCooldown = rand(0.32, 0.48);
                fx.emitSoapBubbles3D(corpse.p[2].x, corpse.p[2].y, Math.max(10, corpse.p[2].z), 3);
                fx.emitCraftSparkle3D(corpse.p[2].x, corpse.p[2].y, Math.max(12, corpse.p[2].z), '#dff7ff', 2);
                audio.playMopSoft();
              }
              if (corpse.alpha <= 0.02) {
                fx.emitCraftSparkle3D(corpse.p[2].x, corpse.p[2].y, Math.max(14, corpse.p[2].z), '#ffe066', 6);
                this.cleanupTarget = null;
                this._pickNextCalmTask(env);
              }
            }
          } else if (ct.kind === 'mess') {
            this.workActionCooldown -= dt;
            if (this.workActionCooldown <= 0) {
              this.workActionCooldown = rand(0.28, 0.40);
              fx.emitSoapBubbles3D(wp.x, wp.y, wp.z, 3);
              audio.playMopSoft();
              const finished = fx.scrubMess(ct.messId, 0.36);
              if (finished) {
                fx.emitCraftSparkle3D(wp.x, wp.y, wp.z + 8, '#dff7ff', 6);
                this.cleanupTarget = null;
                this._pickNextCalmTask(env);
              }
            }
          } else if (ct.kind === 'window') {
            const win = (env.windows || []).find((w) => w.id === ct.windowId);
            if (!win || !win.broken) {
              this.cleanupTarget = null;
              this._pickNextCalmTask(env);
            } else {
              this.workActionCooldown -= dt;
              if (this.workActionCooldown <= 0) {
                this.workActionCooldown = rand(0.45, 0.65);
                fx.emitSawdust3D(wp.x, wp.y, wp.z, 3);
                fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#b8eeff', 3);
                audio.playHammerTap();
              }
              if (this.stateTimer <= 0) {
                if (env.onRepairWindow) env.onRepairWindow(ct.windowId);
                fx.emitCraftSparkle3D(wp.x, wp.y, wp.z, '#ffe066', 8);
                audio.playCraftClink();
                const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
                fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Good as new!', false, this.p[0]);
                this.speechCooldown = rand(3.5, 6.5);
                this.cleanupTarget = null;
                this._pickNextCalmTask(env);
              }
            }
          }
        } else {
          this.workActionCooldown -= dt;
          if (this.workActionCooldown <= 0) {
            this.workActionCooldown = this.workKind === 'saw_wood'
              ? rand(0.32, 0.52)
              : this.prop === 'hammer'
                ? rand(0.58, 0.82)
                : rand(0.68, 1.05);
            this._emitWorkEffect(fx, audio);
          }

          if (this.stateTimer <= 0) {
            const finishedStation = (env.stations || []).find((st) => st.id === this.stationId);
            if (this.carryingGift && this.workPoint) {
              fx.emitCraftSparkle3D(this.workPoint.x, this.workPoint.y, this.workPoint.z + 6, '#ffe066', 6);
              audio.playCraftClink();
            }
            if (finishedStation && finishedStation.nextChain && finishedStation.nextChain !== 'deliver' && Math.random() < 0.65) {
              this._pickNextCalmTask(env, finishedStation.nextChain, false);
            } else if (finishedStation && finishedStation.nextChain === 'deliver' && Math.random() < 0.72) {
              this._pickNextCalmTask(env, null, true);
            } else {
              this._pickNextCalmTask(env, null, false);
            }
          }
        }

        if (this.speechCooldown <= 0 && Math.random() < dt * 0.28) {
          this.speechCooldown = rand(5.2, 10.5);
          const fallback = this.isStablehand ? STABLE_CHEERFUL_LINES : this.isChef ? CHEF_CHEERFUL_LINES : CHEERFUL_LINES;
          const lines = WORK_LINES[this.workKind] || fallback;
          const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(lines), false, this.p[0]);
        }
      } else {
        if (this.cleanupTarget) {
          const ct = this.cleanupTarget;
          const stillValid = ct.kind === 'window'
            ? (env.windows || []).some((w) => w.id === ct.windowId && w.broken)
            : ct.kind === 'mess'
              ? (env.messes || []).some((m) => m.id === ct.messId)
              : Boolean(ct.corpseElf && ct.corpseElf.dead && ct.corpseElf.held === 0 && ct.corpseElf.alpha > 0.05 && ct.corpseElf.isOverFloor(iso));
          if (!stillValid) {
            this.cleanupTarget = null;
            this._pickNextCalmTask(env);
          }
        }

        const distToGoal = Math.hypot(this.goalX - this.x, this.goalY - this.y);
        const arriveR = this.cleanupTarget ? 24 : 16;
        if (distToGoal < arriveR) {
          this.state = 'work';
          this.aiMode = this.cleanupTarget ? 'cleaning' : 'working';
          this.moving = false;
          this.stateTimer = this.cleanupTarget
            ? (this.cleanupTarget.kind === 'window' ? rand(2.0, 2.8) : rand(2.6, 3.6))
            : (this.carryingGift ? rand(2.0, 3.4) : rand(3.6, 6.8));
          this.workActionCooldown = rand(0.18, 0.36);
        } else {
          this.moving = true;
          this._steerStep(dt, this.cleanupTarget ? sp * 1.18 : sp, env, threats, false);

          if (this.speechCooldown <= 0 && Math.random() < dt * 0.14) {
            this.speechCooldown = rand(6.0, 12.0);
            const fallback = this.isStablehand ? STABLE_CHEERFUL_LINES : this.isChef ? CHEF_CHEERFUL_LINES : CHEERFUL_LINES;
            const deliverLines = this.isStablehand ? STABLE_DELIVER_LINES : this.isChef ? CHEF_DELIVER_LINES : WORK_LINES.deliver;
            const lines = this.cleanupTarget
              ? (WORK_LINES[this.workKind] || fallback)
              : (this.carryingGift ? deliverLines : fallback);
            const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
            fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(lines), false, this.p[0]);
          }

          if (Math.hypot(this.x - this.lastPosX, this.y - this.lastPosY) < sp * dt * 0.18) {
            this.stuckTimer += dt;
            if (this.stuckTimer > 1.15) {
              if (this.cleanupTarget && distToGoal < 70) {
                this.state = 'work';
                this.aiMode = 'cleaning';
                this.moving = false;
                this.stateTimer = this.cleanupTarget.kind === 'window' ? rand(2.0, 2.8) : rand(2.6, 3.6);
                this.workActionCooldown = 0.2;
              } else {
                this.cleanupTarget = null;
                this._pickNextCalmTask(env);
              }
            }
          } else {
            this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2);
          }
        }
      }
    }

    this.lastPosX = this.x;
    this.lastPosY = this.y;

    this.pose(t);
    for (let i = 0; i < 11; i++) {
      const pt = this.p[i];
      pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
      pt.x = this.tp[i][0]; pt.y = this.tp[i][1]; pt.z = this.tp[i][2];
    }

    if (this.alive && this.bleed === 0 && !this.onFire && this.fear <= 0 && workshopThreat <= 0.6 && (this.state === 'walk' || this.state === 'work')) {
      if (this.hp < 100) this.hp = Math.min(100, this.hp + dt * 22);
      if (this.bloodiness > 0) this.bloodiness = Math.max(0, this.bloodiness - dt * 0.35);
      if (this.burnAmount > 0) this.burnAmount = Math.max(0, this.burnAmount - dt * 0.22);
      for (const pt of this.p) {
        if (pt.bleedTimer > 0) pt.bleedTimer = 0;
      }
      if (this.hp >= 85 && this.bloodiness < 0.08 && this.gore.length > 0) {
        this.gore.length = 0;
      }
    }

    if (this.hp < 40 && (this.fear > 0 || workshopThreat > 0.6) && Math.random() < dt * 2.5) {
      fx.sprayBlood3D(this.p[0].x, this.p[0].y, this.p[0].z, 0, 0, -1, 1, 60);
    }
  }

  _flushFromHide(t, iso, fx, audio) {
    if (this.hidingSpotId) {
      this.compromisedSpots.set(this.hidingSpotId, t + 7.5);
    }
    this.hidingSpotId = null;
    this.state = 'panic';
    this.aiMode = 'to_hide';
    this.fear = Math.max(this.fear, rand(4.5, 6.8));
    this.hideTimer = 0;
    if (this.speechCooldown <= 0) {
      this.speechCooldown = rand(1.8, 3.6);
      const scr = isoToScreen(iso, this.p[0].x, this.p[0].y, this.p[0].z);
      fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(FLUSH_LINES), true, this.p[0]);
      if (Math.random() < 0.45) audio.playScream(1.05);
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

    const scr = P.map((pt) => {
      const sp = isoToScreen(iso, pt.x, pt.y, pt.z);
      if (shocking) {
        sp.sx += (Math.random() - 0.5) * 5.2;
        sp.sy += (Math.random() - 0.5) * 4.4;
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
      ctx.fillStyle = '#0d1b2a';
      ctx.beginPath();
      ctx.arc(-4.2 * s, -1.5 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.arc(4.2 * s, -1.5 * s, 3.1 * s, 0, Math.PI * 2);
      ctx.fill();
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

    const shadeColor = (hex) => this._shadeBurn(hex, burn);
    const tunicCol = shadeColor(this.palette.tunic);
    const trimCol = shadeColor(this.palette.trim);
    const hatCol = shadeColor(this.palette.hat);
    const skinCol = shadeColor(this.skin);
    const pantsCol = shadeColor(this.palette.pants);
    const stripeCol = shadeColor(this.palette.stripe);
    const shoeCol = shadeColor(this.palette.shoe);
    const stable = this.isStablehand;
    const overallCol = shadeColor(this.overallColor);

    if (overFloor && hip.z >= -8) {
      const shadowPos = isoToScreen(iso, hip.x, hip.y, 0);
      const hgt = clamp(1 - hip.z / 320, 0.20, 1);
      ctx.fillStyle = `rgba(38, 20, 12, ${0.28 * hgt})`;
      ctx.beginPath();
      ctx.ellipse(shadowPos.sx, shadowPos.sy, 22 * s * hgt, 10.5 * s * hgt, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const drawStump = (idx, r = 5.2 * s) => this._drawStump(ctx, scr[idx], r);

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

    // Stablehands wear tall rubber mucking boots instead of curly bell shoes.
    const drawBoot = (shinBone) => {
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
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-5.8 * s, -11 * s);
      ctx.lineTo(5.4 * s, -11 * s);
      ctx.lineTo(5.6 * s, -3.6 * s);
      ctx.quadraticCurveTo(13.5 * s, -4 * s, 12.8 * s, 4 * s);
      ctx.lineTo(-6.4 * s, 4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(-5.2 * s, -10.2 * s, 10 * s, 2.4 * s);
      ctx.fillStyle = 'rgba(30, 16, 10, 0.45)';
      ctx.fillRect(-5.6 * s, 1.6 * s, 17.6 * s, 1.9 * s);
      ctx.restore();
    };

    const gloveCol = shadeColor('#d9a55c');
    const drawHand = (idx) => {
      const sp = scr[idx];
      ctx.fillStyle = stable ? gloveCol : skinCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.beginPath(); ctx.arc(sp.sx, sp.sy, 4.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };

    const lLegDepth = P[8].x + P[8].y;
    const rLegDepth = P[10].x + P[10].y;
    const lArmDepth = P[4].x + P[4].y;
    const rArmDepth = P[6].x + P[6].y;

    const drawLeg = (thigh, shin) => {
      if (stable) {
        drawBoneSeg(thigh, 7.6 * s, overallCol, false);
        drawBoneSeg(shin, 7.0 * s, overallCol, false);
        drawBoot(shin);
      } else {
        drawBoneSeg(thigh, 7.0 * s, pantsCol, true);
        drawBoneSeg(shin, 6.4 * s, pantsCol, true);
        drawShoe(shin);
      }
    };
    const drawLeftLeg = () => drawLeg(S[6], S[7]);
    const drawRightLeg = () => drawLeg(S[8], S[9]);
    const drawLeftArm = () => {
      drawBoneSeg(S[2], 6.5 * s, tunicCol, false);
      drawBoneSeg(S[3], 5.8 * s, tunicCol, false);
      drawHand(S[3].b);

      if (this.prop === 'list' && !S[2].cut && !S[3].cut) {
        const lh = scr[4];
        ctx.save();
        ctx.translate(lh.sx, lh.sy - 2 * s);
        ctx.rotate(-0.14 * this.dir);
        ctx.fillStyle = '#fff5d8'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.roundRect(-7 * s, -9 * s, 14 * s, 17 * s, 2.5); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-4 * s, -4.5 * s); ctx.lineTo(4 * s, -4.5 * s);
        ctx.moveTo(-4 * s, 0); ctx.lineTo(3 * s, 0);
        ctx.stroke();
        ctx.strokeStyle = '#3c9a4c';
        ctx.beginPath();
        ctx.moveTo(-4 * s, 4.5 * s); ctx.lineTo(4 * s, 4.5 * s);
        ctx.stroke();
        ctx.restore();
      }
    };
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
      } else if (this.prop === 'curryBrush' && !S[4].cut && !S[5].cut) {
        // Oval wooden horse-grooming curry brush with tan bristles (no paint!)
        const rh = scr[6], re = scr[5];
        ctx.save();
        ctx.translate(rh.sx, rh.sy);
        ctx.rotate(Math.atan2(rh.sy - re.sy, rh.sx - re.sx) - 0.25 * this.dir);
        ctx.fillStyle = '#e6c88a'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.ellipse(0, -4 * s, 6.2 * s, 4.2 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#a66232';
        ctx.beginPath(); ctx.ellipse(0, -6.5 * s, 5.8 * s, 3.4 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#5c2f14'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(-4 * s, -6.5 * s); ctx.lineTo(4 * s, -6.5 * s); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'bucket' && !S[4].cut && !S[5].cut) {
        // Wooden & iron-banded stable water bucket!
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 + 3 * s;
        ctx.save();
        ctx.translate(gx, gy);
        // Wire bail handle
        ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.arc(0, -5 * s, 6.5 * s, Math.PI, 0); ctx.stroke();
        // Tapered wooden pail
        ctx.fillStyle = '#a86b3a'; ctx.strokeStyle = INK; ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(-7.5 * s, -4 * s); ctx.lineTo(7.5 * s, -4 * s);
        ctx.lineTo(5.8 * s, 8 * s); ctx.lineTo(-5.8 * s, 8 * s);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Water surface glint inside rim + iron band
        ctx.fillStyle = '#6ec8e8';
        ctx.beginPath(); ctx.ellipse(0, -4 * s, 6.6 * s, 2.2 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#4a525c'; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(-6.6 * s, 2.5 * s); ctx.lineTo(6.6 * s, 2.5 * s); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'brush' && !S[4].cut && !S[5].cut) {
        const rh = scr[6], re = scr[5];
        ctx.save();
        ctx.translate(rh.sx, rh.sy);
        ctx.rotate(Math.atan2(rh.sy - re.sy, rh.sx - re.sx) - 0.35 * this.dir);
        ctx.fillStyle = '#c4864b'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.fillRect(-1.7 * s, -13 * s, 3.4 * s, 14 * s); ctx.strokeRect(-1.7 * s, -13 * s, 3.4 * s, 14 * s);
        ctx.fillStyle = '#c5d0d8';
        ctx.fillRect(-2.4 * s, -16 * s, 4.8 * s, 3.5 * s); ctx.strokeRect(-2.4 * s, -16 * s, 4.8 * s, 3.5 * s);
        ctx.fillStyle = this.paintColor;
        ctx.beginPath();
        ctx.moveTo(-3 * s, -16 * s); ctx.lineTo(0, -23 * s); ctx.lineTo(3 * s, -16 * s);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'wrench' && !S[4].cut && !S[5].cut) {
        const rh = scr[6], re = scr[5];
        ctx.save();
        ctx.translate(rh.sx, rh.sy);
        ctx.rotate(Math.atan2(rh.sy - re.sy, rh.sx - re.sx) - 0.4 * this.dir);
        ctx.fillStyle = '#b9c6d0'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.fillRect(-2.1 * s, -15 * s, 4.2 * s, 16 * s); ctx.strokeRect(-2.1 * s, -15 * s, 4.2 * s, 16 * s);
        ctx.beginPath();
        ctx.arc(0, -17.5 * s, 5.2 * s, 0.35 * Math.PI, 2.15 * Math.PI);
        ctx.lineTo(0, -16 * s);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'ornament' && !S[4].cut && !S[5].cut) {
        const rh = scr[6];
        ctx.save();
        ctx.translate(rh.sx, rh.sy - 2 * s);
        ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.fillRect(-2 * s, -7.5 * s, 4 * s, 3 * s); ctx.strokeRect(-2 * s, -7.5 * s, 4 * s, 3 * s);
        ctx.fillStyle = this.giftColor;
        ctx.beginPath(); ctx.arc(0, 0, 5.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath(); ctx.arc(-1.8 * s, -1.8 * s, 1.7 * s, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (this.prop === 'plank' && !S[4].cut && !S[5].cut) {
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 - 2 * s;
        const ang = Math.atan2(scr[6].sy - scr[4].sy, scr[6].sx - scr[4].sx);
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(ang);
        ctx.fillStyle = '#dfb070'; ctx.strokeStyle = INK; ctx.lineWidth = 2.1;
        ctx.beginPath(); ctx.roundRect(-14 * s, -3.6 * s, 28 * s, 7.2 * s, 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'pitchfork' && !S[4].cut && !S[5].cut) {
        const lh = scr[4], rh = scr[6];
        const mx = (lh.sx + rh.sx) * 0.5;
        const my = (lh.sy + rh.sy) * 0.5;
        const tilt = (this.state === 'work' ? Math.sin(time * 8.4 + this.id) * 0.28 : 0.22) * this.dir;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(tilt);
        ctx.fillStyle = '#b97b45'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.fillRect(-1.8 * s, -12 * s, 3.6 * s, 34 * s);
        ctx.strokeRect(-1.8 * s, -12 * s, 3.6 * s, 34 * s);
        // Steel 3-prong fork head
        ctx.strokeStyle = INK; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-6.5 * s, 22 * s); ctx.lineTo(6.5 * s, 22 * s);
        ctx.moveTo(-6.5 * s, 22 * s); ctx.lineTo(-6.5 * s, 30 * s);
        ctx.moveTo(0, 22 * s); ctx.lineTo(0, 31 * s);
        ctx.moveTo(6.5 * s, 22 * s); ctx.lineTo(6.5 * s, 30 * s);
        ctx.stroke();
        ctx.strokeStyle = '#c5d0d8'; ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'carrot' && !S[4].cut && !S[5].cut) {
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 - 2 * s;
        ctx.save();
        ctx.translate(gx, gy);
        if (this.dir < 0) ctx.scale(-1, 1);
        drawCarrot(ctx, -9 * s, -1 * s, 0.25, 20 * s, this.id);
        ctx.restore();
      } else if (this.prop === 'mop' && !S[4].cut && !S[5].cut) {
        const lh = scr[4], rh = scr[6];
        const mx = (lh.sx + rh.sx) * 0.5;
        const my = (lh.sy + rh.sy) * 0.5;
        const reachHigh = Boolean(this.workPoint && this.workPoint.z > 55 && this.state === 'work');
        const dirSign = reachHigh ? -1 : 1;
        const tilt = (this.state === 'work' ? Math.sin(time * 8.4 + this.id) * 0.28 : 0.18) * this.dir;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(tilt);
        ctx.fillStyle = '#c4864b'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.fillRect(-1.8 * s, dirSign > 0 ? -10 * s : -26 * s, 3.6 * s, 34 * s);
        ctx.strokeRect(-1.8 * s, dirSign > 0 ? -10 * s : -26 * s, 3.6 * s, 34 * s);
        const hy = dirSign > 0 ? 24 * s : -26 * s;
        ctx.fillStyle = '#e8f7ff';
        ctx.beginPath();
        ctx.roundRect(-8.5 * s, hy - 3.5 * s, 17 * s, 8.5 * s, 4 * s);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#8ad8f5';
        ctx.fillRect(-6 * s, hy - 1 * s, 12 * s, 2.6 * s);
        ctx.restore();
      } else if (this.prop === 'rollingPin' && !S[4].cut && !S[5].cut) {
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 - 1 * s;
        const ang = Math.atan2(scr[6].sy - scr[4].sy, scr[6].sx - scr[4].sx);
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(ang);
        ctx.fillStyle = '#c47a38'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.roundRect(-14 * s, -2 * s, 28 * s, 4 * s, 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e8ba78';
        ctx.beginPath(); ctx.roundRect(-9.5 * s, -4.2 * s, 19 * s, 8.4 * s, 3); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'whisk' && !S[4].cut && !S[5].cut) {
        const rh = scr[6], re = scr[5];
        ctx.save();
        ctx.translate(rh.sx, rh.sy);
        ctx.rotate(Math.atan2(rh.sy - re.sy, rh.sx - re.sx) - 0.3 * this.dir);
        ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
        ctx.beginPath(); ctx.roundRect(-2.2 * s, -10 * s, 4.4 * s, 12 * s, 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#d8e4ec'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(0, -16 * s, 4.6 * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0, -16 * s, 2.2 * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = INK; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.ellipse(0, -16 * s, 5.2 * s, 8 * s, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (this.prop === 'cookieTray' && !S[4].cut && !S[5].cut) {
        const gx = (scr[4].sx + scr[6].sx) * 0.5;
        const gy = (scr[4].sy + scr[6].sy) * 0.5 - 3 * s;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.fillStyle = '#9aa8b4'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.roundRect(-13 * s, -4 * s, 26 * s, 8 * s, 2); ctx.fill(); ctx.stroke();
        for (const cx of [-6.5, 0, 6.5]) {
          ctx.fillStyle = '#c47a38';
          ctx.beginPath(); ctx.arc(cx * s, -2 * s, 3.2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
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

      if (stable) {
        // Checked work shirt under bib overalls with a knotted neckerchief
        const bot = torsoLen + (S[1].cut ? 0 : 4.5 * s);
        const bibY = torsoLen * 0.3;
        const waistY = torsoLen * 0.62;
        const edgeAt = (y) => (9.5 + 4.5 * clamp(y / Math.max(1, bot), 0, 1)) * s;
        ctx.strokeStyle = 'rgba(30, 16, 10, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-4.5 * s, 0); ctx.lineTo(-5.5 * s, waistY);
        ctx.moveTo(4.5 * s, 0); ctx.lineTo(5.5 * s, waistY);
        ctx.moveTo(-edgeAt(bibY * 0.55) + 1.5, bibY * 0.55); ctx.lineTo(edgeAt(bibY * 0.55) - 1.5, bibY * 0.55);
        ctx.moveTo(-edgeAt(waistY * 0.8) + 1.5, waistY * 0.8); ctx.lineTo(edgeAt(waistY * 0.8) - 1.5, waistY * 0.8);
        ctx.stroke();

        ctx.fillStyle = overallCol;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.1;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-7.2 * s, bibY);
        ctx.lineTo(7.2 * s, bibY);
        ctx.lineTo(8 * s, waistY);
        ctx.lineTo(edgeAt(waistY), waistY);
        ctx.lineTo(14 * s, bot);
        ctx.lineTo(-14 * s, bot);
        ctx.lineTo(-edgeAt(waistY), waistY);
        ctx.lineTo(-8 * s, waistY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Shoulder straps
        ctx.lineCap = 'round';
        for (const sd of [-1, 1]) {
          ctx.strokeStyle = INK; ctx.lineWidth = 5.4 * s;
          ctx.beginPath(); ctx.moveTo(sd * 5.6 * s, bibY + 1 * s); ctx.lineTo(sd * 7.4 * s, -0.5 * s); ctx.stroke();
          ctx.strokeStyle = overallCol; ctx.lineWidth = 2.8 * s;
          ctx.beginPath(); ctx.moveTo(sd * 5.6 * s, bibY + 1 * s); ctx.lineTo(sd * 7.4 * s, -0.5 * s); ctx.stroke();
        }
        // Bib pocket and brass buttons
        ctx.strokeStyle = 'rgba(30, 16, 10, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(-3.6 * s, bibY + 3.4 * s, 7.2 * s, Math.max(2, waistY - bibY - 4.6 * s), 1.5 * s);
        ctx.stroke();
        ctx.fillStyle = shadeColor('#f4c542');
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        for (const sd of [-1, 1]) {
          ctx.beginPath(); ctx.arc(sd * 5.6 * s, bibY + 1.8 * s, 1.7 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        // Neckerchief
        ctx.fillStyle = trimCol;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(-9.5 * s, -1.6 * s);
        ctx.lineTo(9.5 * s, -1.6 * s);
        ctx.lineTo(0, 7.4 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        const beltY = torsoLen * 0.68;
        ctx.fillStyle = '#2d1b14';
        ctx.fillRect(-12.5 * s, beltY - 2.8 * s, 25 * s, 6 * s);
        ctx.fillStyle = shadeColor('#f4c542');
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.fillRect(-4.2 * s, beltY - 3.8 * s, 8.4 * s, 8 * s);
        ctx.strokeRect(-4.2 * s, beltY - 3.8 * s, 8.4 * s, 8 * s);

        if (this.isChef) {
          // Crisp white baker's apron over tunic!
          ctx.fillStyle = shadeColor('#fffaf2');
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(-7 * s, 4 * s);
          ctx.lineTo(7 * s, 4 * s);
          ctx.lineTo(11 * s, torsoLen + (S[1].cut ? -1 : 3.5 * s));
          ctx.lineTo(-11 * s, torsoLen + (S[1].cut ? -1 : 3.5 * s));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Little red pocket on apron
          ctx.fillStyle = shadeColor('#e03c31');
          ctx.beginPath();
          ctx.roundRect(-4.2 * s, torsoLen * 0.56, 8.4 * s, 6.2 * s, 2 * s);
          ctx.fill();
          ctx.stroke();
        }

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
      }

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

    if (lArmDepth < rArmDepth) drawRightArm(); else drawLeftArm();

    // Head, pointy elf ears, hair bangs, expressive face & bouncy floppy hat
    const hp = scr[0];
    const nk = scr[S[0].a];
    if (S[0].cut) drawStump(S[0].a, 5.0 * s);
    const headAng = Math.atan2(hp.sy - nk.sy, hp.sx - nk.sx) + Math.PI * 0.5;

    ctx.save();
    ctx.translate(hp.sx, hp.sy);
    ctx.rotate(headAng);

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

    ctx.fillStyle = this.hurtFlash > 0 ? '#ffb5b5' : skinCol;
    ctx.beginPath(); ctx.arc(0, 0, 14.2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = shadeColor(this.hair);
    ctx.beginPath();
    ctx.arc(0, -3 * s, 13.5 * s, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(4 * s, -5 * s, 0, -8.5 * s);
    ctx.quadraticCurveTo(-5 * s, -5 * s, -12.5 * s, -6.5 * s);
    ctx.fill();

    if (this.alive && burn < 0.5) {
      ctx.fillStyle = 'rgba(240, 98, 114, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-7.2 * s, 4 * s, 3 * s, 2 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(7.2 * s, 4 * s, 3 * s, 2 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(195, 16, 22, 0.78)';
    for (const g of this.gore) {
      if (g.part !== 'head') continue;
      ctx.beginPath();
      ctx.arc(g.u * 8 * s, g.v * 7 * s + 2 * s, g.r * 3.6 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    const eyeShift = (this.state === 'walk' || this.state === 'work' || this.state === 'panic' || this.state === 'hide') ? this.dir * 1.8 * s : 0;
    const isHiding = this.state === 'hide' && this.held === 0 && !this.onFire && !this.hasImpaledPoint;
    const isScared = !isHiding && (this.held > 0 || this.fear > 0 || this.state === 'panic' || this.hasImpaledPoint || this.onFire);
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
    } else if (isHiding) {
      const dart = Math.sin(time * 3.8 + this.id * 1.7) * 1.6 * s;
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(ex, -0.8 * s, 3.6 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(ex + dart, -0.8 * s, 1.35 * s, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = INK; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3.2 * s + eyeShift, 6.2 * s);
      ctx.quadraticCurveTo(-1 * s + eyeShift, 4.8 * s, 0.5 * s + eyeShift, 6.4 * s);
      ctx.quadraticCurveTo(2 * s + eyeShift, 7.6 * s, 3.5 * s + eyeShift, 6.0 * s);
      ctx.stroke();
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

    if (stable) {
      // Wide-brimmed straw hat with a coloured band
      const strawCol = shadeColor('#ecc866');
      const strawDeep = shadeColor('#c99a3c');
      ctx.save();
      ctx.rotate(this.hatSway * 0.13);
      ctx.fillStyle = strawCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-11.5 * s, -10 * s);
      ctx.quadraticCurveTo(-12.5 * s, -25.5 * s, 0, -26 * s);
      ctx.quadraticCurveTo(12.5 * s, -25.5 * s, 11.5 * s, -10 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = strawDeep; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-7 * s, -22 * s); ctx.quadraticCurveTo(0, -24.5 * s, 7 * s, -22 * s);
      ctx.moveTo(-5 * s, -24.2 * s); ctx.lineTo(5 * s, -24.2 * s);
      ctx.stroke();
      ctx.fillStyle = hatCol;
      ctx.fillRect(-11.3 * s, -20 * s, 22.6 * s, 4.6 * s);
      ctx.fillStyle = strawCol; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(0, -10.6 * s, 22.5 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = strawDeep; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.ellipse(0, -10.2 * s, 17 * s, 2.6 * s, 0, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
      ctx.restore();
    } else if (this.isChef) {
      // Puffy storybook white chef toque!
      const puffShift = this.hatSway * 5.5 * s;
      ctx.fillStyle = shadeColor('#fffdf8'); ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(-8.5 * s + puffShift * 0.7, -20 * s, 8.5 * s, 0, Math.PI * 2);
      ctx.arc(8.5 * s + puffShift * 0.7, -20 * s, 8.5 * s, 0, Math.PI * 2);
      ctx.arc(puffShift, -25.5 * s, 10.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-12.5 * s, -12 * s);
      ctx.quadraticCurveTo(-18 * s + puffShift * 0.5, -23 * s, -7 * s + puffShift * 0.8, -28 * s);
      ctx.quadraticCurveTo(puffShift, -37 * s, 7 * s + puffShift * 0.8, -28 * s);
      ctx.quadraticCurveTo(18 * s + puffShift * 0.5, -23 * s, 12.5 * s, -12 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shadeColor('#f5efe2'); ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.roundRect(-13.5 * s, -15.5 * s, 27 * s, 7.5 * s, 3 * s); ctx.fill(); ctx.stroke();
      // Festive red stripe on chef hat band
      ctx.fillStyle = shadeColor('#d9382e');
      ctx.fillRect(-12.2 * s, -12.6 * s, 24.4 * s, 2.3 * s);
    } else {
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

      ctx.fillStyle = shadeColor('#fff8eb'); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.roundRect(-14.5 * s, -14.5 * s, 29 * s, 7.2 * s, 4 * s); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 2.3;
      ctx.beginPath(); ctx.arc(tipX, tipY, 5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    ctx.restore();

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

    if (shocking) {
      this._drawElectricArcs(ctx, scr, s);
    }

    ctx.restore();
  }
}
