// Storybook 2.5D Isometric Nutcracker Guard Hall diorama extending BaseIsoScene:
// The parade hall where the wooden soldiers drill. Along the Back-Right wall: the door, a
// towering Giant Nutcracker statue with a working jaw and his bin of walnuts. On the Back-Left
// wall a toy cannon is aimed across the hall, next to the wood lathe. The parade square in the
// middle is ringed by a patrol route around the big bass drum, five vats of uniform paint are
// scattered round the edges of the room, and a candelabra burns in the front corner.

import { clamp, isoToScreen, setPointVel3D } from '../physics.js';
import { BaseIsoScene, INK } from './baseScene.js';
import { Elf, resolveFloorPoint } from '../actors/elf.js';
import { Nutcracker, NUTCRACKER_COATS } from '../actors/nutcracker.js';
import { pick, rand } from '../actors/ragdoll.js';

const MAX_HALL_ACTORS = 16;
const CANNON_CAPACITY = 10;     // how many bodies (or loose parts) can be rammed down the barrel
const BIN_WOOD = { top: '#b98350', left: '#8f5d31', right: '#774a25', innerLeft: '#7a4d28', innerRight: '#653d1e' };
const VAT_STEEL = { top: '#c9d2dc', left: '#8d99a8', right: '#75818f', innerLeft: '#6f7a88', innerRight: '#5d6773' };
const VAT_RIM = 7;
const BIN_RIM = 8;

export class GuardHallScene extends BaseIsoScene {
  constructor() {
    super({
      id: 'guardhall',
      name: 'Nutcracker Guard Hall',
      shortName: 'Guard Hall',
      plaqueTitle: 'FALLEN SOLDIERS',
      hintText: 'psst… you can pick up the nutcrackers',
      spawnLabel: 'More Guards',
      spawnLabelShort: 'Guards',
      musicTheme: 'guardhall',
    });

    this.windows = [
      {
        id: 'left', wall: 'left', a0: 388, a1: 500, z0: 92, z1: 182, hasMoon: true, broken: false,
        repairStand: { x: 44, y: 444, face: Math.PI, wp: { x: 6, y: 444, z: 120 } },
      },
    ];

    // Live hazard animation states
    this.statueChomp = 0;        // counts down from 0.5 while the giant jaw slams and reopens
    this.statueCooldown = 0;
    this.cannonLoad = null;      // { items: [{ actor, pts, wholeBody }], lit, t, wait, nag } while the barrel is loaded
    this.cannonBodiesFired = 0;
    this.cannonCooldown = 0;
    this.cannonRecoil = 0;
    this.cannonShots = 0;
    this.latheSpin = 0;
    this.latheBoost = 0;
    this.walnutRattle = 0;
    this.walnutsCracked = 0;
    this.paintSplash = { red: 0, green: 0, blue: 0, gold: 0, purple: 0 };
    this.candleFlare = 0;
    this.drumBoom = 0;
    this.drumCooldown = 0;
    this.drumHits = 0;
  }

  getEffectsConfig() {
    return { roomW: 520, roomD: 520, wallH: 212, doorW: 88, doorH: 98, doorShape: 'arch' };
  }

  breakWindow(id) {
    const win = this.windows.find((w) => w.id === id);
    if (win && !win.broken) {
      win.broken = true;
      return true;
    }
    return false;
  }

  repairWindow(id) {
    const win = this.windows.find((w) => w.id === id);
    if (win && win.broken) {
      win.broken = false;
      return true;
    }
    return false;
  }

  // 0 = jaw hanging open, 1 = slammed shut
  get statueJawClosed() {
    if (this.statueChomp <= 0) return 0;
    const phase = 1 - this.statueChomp / 0.5;
    if (phase < 0.16) return phase / 0.16;
    if (phase < 0.5) return 1;
    return 1 - (phase - 0.5) / 0.5;
  }

  getLayout(worldW, worldH, opts = {}) {
    const base = this.computeBaseLayout(worldW, worldH, opts);

    // Arched door at the near end of the Back-Right wall (y = 0), beside the statue
    const door = { x0: 84, x1: 172, y: 0, h: 98, spawnX: 128, spawnY: 46, shape: 'arch' };

    // HAZARD 1: Giant Nutcracker statue against the Back-Right wall. The lower jaw is a tray
    // that sticks out in front of the chest; anything resting on it gets cracked.
    const statue = {
      x0: 196, x1: 296, y0: 0, y1: 58,
      centerX: 246, centerY: 30,
      jawX0: 224, jawX1: 268, jawY0: 58, jawY1: 84,
      jawOpenZ: 114, jawClosedZ: 128, jawH: 12, headZ: 140,
      mouthX: 246, mouthY: 71, mouthZ: 134,
    };

    // Open bin of walnuts right beside the statue
    const walnutBin = {
      x0: 302, x1: 390, y0: 8, y1: 96,
      floorZ: 10, fillZ: 30, topZ: 40,
      centerX: 346, centerY: 52,
    };

    // HAZARD 2: Toy cannon tucked toward the back corner and angled to fire diagonally across
    // the whole hall. Positions along the barrel are measured in its own frame: `a` runs from
    // the trail (a0) to the muzzle (a1) and `side` is sideways; see _cw() / _cl().
    const cannonAng = 0.68;
    const cannon = {
      cx: 54, cy: 112, ang: cannonAng, dirX: Math.cos(cannonAng), dirY: Math.sin(cannonAng),
      a0: 20, a1: 94, aRef: 57, z: 47, muzzleA: 96, breechA: 30,
    };
    cannon.muzzle = this._cw(cannon, cannon.muzzleA + 8);
    {
      const ends = [this._cw(cannon, cannon.a0 - 10), this._cw(cannon, cannon.a1)];
      cannon.x0 = Math.min(ends[0].x, ends[1].x) - 16;
      cannon.x1 = Math.max(ends[0].x, ends[1].x) + 16;
      cannon.y0 = Math.min(ends[0].y, ends[1].y) - 16;
      cannon.y1 = Math.max(ends[0].y, ends[1].y) + 16;
    }

    // HAZARD 3: Wood lathe on the lower Back-Left wall, turning a new soldier
    const lathe = {
      x0: 14, x1: 92, y0: 262, y1: 372, topZ: 50,
      spinX: 53, spinZ: 67, spinY0: 286, spinY1: 348,
      centerX: 53, centerY: 317,
    };

    // HAZARD 4: Uniform-paint vats scattered round the edges of the hall, clear of the patrol
    // square: far-right corner, right edge (in the cannon's line of fire), front-left, front
    // middle and front-right
    const vatSpots = [[456, 8], [100, 446], [280, 432], [452, 142], [440, 318]];
    const vats = ['red', 'green', 'blue', 'gold', 'purple'].map((id, k) => {
      const [x0, y0] = vatSpots[k];
      return {
        id, coat: id, color: NUTCRACKER_COATS[id].coat,
        x0, x1: x0 + 48, y0, y1: y0 + 52,
        floorZ: 8, paintZ: 28, topZ: 36,
        centerX: x0 + 24, centerY: y0 + 26,
      };
    });

    // Tall brass candelabra in the front corner: the hall's open flame
    const candles = [
      { id: 'front', x: 474, y: 474, flameZ: 102, r: 15 },
    ];

    // The big bass drum in the middle of the parade square
    const drum = { x: 250, y: 288, r: 34, topZ: 34 };

    // Square patrol route the soldiers march, corner to corner, around the drum
    const patrolRoute = [
      { x: 160, y: 200 }, { x: 345, y: 200 }, { x: 345, y: 372 }, { x: 160, y: 372 },
    ];

    const obstacles = [
      { id: 'statue', kind: 'rect', x0: statue.x0, x1: statue.x1, y0: 0, y1: statue.jawY1 + 2 },
      { id: 'cannon', kind: 'circle', x: cannon.cx, y: cannon.cy, r: 40 },
      { id: 'lathe', kind: 'rect', x0: lathe.x0, x1: lathe.x1, y0: lathe.y0, y1: lathe.y1 },
      { id: 'walnutBin', kind: 'rect', x0: walnutBin.x0, x1: walnutBin.x1, y0: walnutBin.y0, y1: walnutBin.y1 },
      ...vats.map((v) => ({ id: `vat_${v.id}`, kind: 'rect', x0: v.x0, x1: v.x1, y0: v.y0, y1: v.y1 })),
      ...candles.map((c) => ({ id: `candle_${c.id}`, kind: 'circle', x: c.x, y: c.y, r: 11 })),
      { id: 'drum', kind: 'circle', x: drum.x, y: drum.y, r: drum.r + 2 },
    ];

    const stations = [
      { id: 'statue_polish', x: 246, y: 112, face: -Math.PI * 0.5, kind: 'hammer_bench', tools: ['brush', 'hammer'], workPoint: { x: 246, y: 86, z: 70 }, weight: 2.0, nextChain: 'deliver' },
      { id: 'lathe_turn', x: 118, y: 317, face: Math.PI, kind: 'saw_wood', tools: ['plank'], workPoint: { x: 70, y: 317, z: 66 }, weight: 2.1, nextChain: 'deliver' },
      { id: 'cannon_tune', x: 30, y: 176, face: -Math.PI * 0.5, kind: 'tune_press', tools: ['wrench', 'hammer'], workPoint: { x: 44, y: 132, z: 48 }, weight: 1.4, nextChain: 'deliver' },
      { id: 'paint_mix', x: 304, y: 406, face: Math.PI * 0.5, kind: 'hammer_train', tools: ['brush'], workPoint: { x: 304, y: 432, z: 40 }, weight: 1.5, nextChain: 'deliver' },
      { id: 'walnut_pack', x: 346, y: 122, face: -Math.PI * 0.5, kind: 'pack_crate', tools: ['gift', 'hammer'], workPoint: { x: 346, y: 96, z: 44 }, weight: 1.8, isDelivery: true },
      { id: 'door_list', x: 128, y: 66, face: -Math.PI * 0.5, kind: 'check_list', tools: ['list'], workPoint: { x: 128, y: 18, z: 54 }, weight: 0.9 },
    ];

    const hidingSpots = [
      { id: 'hide_cannon_side', x: 34, y: 214, coverX: 54, coverY: 112, peekFace: 0.9 },
      { id: 'hide_lathe_front', x: 54, y: 392, coverX: 53, coverY: 317, peekFace: 0.4 },
      { id: 'hide_vat_corner', x: 428, y: 44, coverX: 480, coverY: 34, peekFace: 2.6 },
      { id: 'hide_drum', x: 250, y: 336, coverX: 250, coverY: 288, peekFace: 1.57 },
    ];

    return {
      ...base,
      door,
      statue,
      cannon,
      lathe,
      walnutBin,
      vats,
      candles,
      drum,
      patrolRoute,
      windows: this.windows,
      obstacles,
      stations,
      hidingSpots,
    };
  }

  // Cannon frame -> world: `a` along the barrel, `side` across it
  _cw(c, a, side = 0) {
    return {
      x: c.cx + c.dirX * (a - c.aRef) - c.dirY * side,
      y: c.cy + c.dirY * (a - c.aRef) + c.dirX * side,
    };
  }

  // World point -> cannon frame
  _cl(c, pt) {
    const dx = pt.x - c.cx;
    const dy = pt.y - c.cy;
    return { a: c.aRef + dx * c.dirX + dy * c.dirY, side: -dx * c.dirY + dy * c.dirX };
  }

  getGrabHoverZ(mx, my, layout) {
    const { iso, statue, cannon, lathe, walnutBin, vats, candles, drum, windows } = layout;

    for (const c of candles) {
      const cs = isoToScreen(iso, c.x, c.y, c.flameZ);
      if (Math.hypot(mx - cs.sx, my - cs.sy) < 40) return c.flameZ;
    }

    const mouth = isoToScreen(iso, statue.mouthX, statue.mouthY, statue.mouthZ);
    if (Math.hypot(mx - mouth.sx, my - mouth.sy) < 62) return statue.mouthZ + 4;

    const muz = isoToScreen(iso, cannon.muzzle.x, cannon.muzzle.y, cannon.z);
    if (Math.hypot(mx - muz.sx, my - muz.sy) < 58) return cannon.z;

    const lt = isoToScreen(iso, lathe.spinX, lathe.centerY, lathe.spinZ);
    if (Math.hypot(mx - lt.sx, my - lt.sy) < 66) return lathe.spinZ + 2;

    const wb = isoToScreen(iso, walnutBin.centerX, walnutBin.centerY, walnutBin.fillZ);
    if (Math.hypot(mx - wb.sx, my - wb.sy) < 70) return walnutBin.fillZ + 8;

    for (const vat of vats) {
      const vs = isoToScreen(iso, vat.centerX, vat.centerY, vat.paintZ);
      if (Math.hypot(mx - vs.sx, my - vs.sy) < 34) return vat.paintZ + 6;
    }

    const ds = isoToScreen(iso, drum.x, drum.y, drum.topZ);
    if (Math.hypot(mx - ds.sx, my - ds.sy) < 52) return drum.topZ + 16;

    if (windows) {
      for (const win of windows) {
        const midA = (win.a0 + win.a1) * 0.5;
        const midZ = (win.z0 + win.z1) * 0.5;
        const ws = isoToScreen(iso, 0, midA, midZ);
        if (Math.hypot(mx - ws.sx, my - ws.sy) < 72) return midZ;
      }
    }
    return 54;
  }

  // Room for one more? `ptIndex` identifies the piece, so a part already inside is not counted twice.
  _cannonCanTake(actor, ptIndex = 2) {
    if (this.cannonCooldown > 0 || actor.inCannon) return false;
    const load = this.cannonLoad;
    if (!load) return true;
    if (load.items.length >= CANNON_CAPACITY) return false;
    return !load.items.some((it) => it.actor === actor && it.pts.includes(ptIndex));
  }

  // Dropping something at the cannon mouth rams it in. Keep stuffing: the barrel takes several.
  onReleaseGrab(actor, gr, layout, fx, audio) {
    const { iso, cannon } = layout;
    if (!this._cannonCanTake(actor, gr.i)) return false;
    const muz = isoToScreen(iso, cannon.muzzle.x, cannon.muzzle.y, cannon.z);
    if (Math.hypot(gr.lastScrX - muz.sx, gr.lastScrY - muz.sy) < 56) {
      this._loadCannon(actor, gr.i, layout, fx, audio);
      return true;
    }
    return false;
  }

  // The cannon holds its load until fire reaches the fuse. Anything already burning lights it
  // straight away. Each new body resets the wait, so there is time to pack the barrel.
  _loadCannon(actor, ptIndex, layout, fx, audio) {
    const { iso, cannon } = layout;
    const piece = actor._pieceOf(ptIndex);
    const wholeBody = piece.has(2);
    let burning = false;
    for (const pi of piece) if (actor.p[pi].fire) { burning = true; break; }
    if (wholeBody) {
      if (actor.state !== 'rag') actor.toRag(0, 0, 0);
      actor.inCannon = true;
    }
    if (!this.cannonLoad) this.cannonLoad = { items: [], lit: false, t: 0.55, wait: 8, nag: 1.4 };
    const load = this.cannonLoad;
    load.items.push({ actor, pts: [...piece], wholeBody });
    load.wait = 8;
    const n = load.items.length;

    audio.playPressArm();
    const mz = this._cw(cannon, cannon.muzzleA + 4);
    fx.emitSawdust3D(mz.x, mz.y, cannon.z, 4);
    const br = this._cw(cannon, cannon.breechA);
    const scr = isoToScreen(iso, br.x, br.y, cannon.z + 34);
    const full = n >= CANNON_CAPACITY;
    const word = n === 1
      ? (burning ? 'LOADED!' : 'LOADED! LIGHT THE FUSE!')
      : (full ? `STUFFED ×${n}! FULL!` : `STUFFED ×${n}!`);
    fx.addImpactPopup(scr.sx, scr.sy - 12, word, n >= 3 ? '#ff8c1a' : '#ffe066');
    if (wholeBody && actor.alive) {
      actor.fear = Math.max(actor.fear, 6);
      const lines = n === 1
        ? ['NOT THE CANNON!!', 'WAIT WAIT WAIT!!', 'I AM NOT A CANNONBALL!']
        : ['BUDGE UP!!', 'THERE IS NO ROOM!!', 'WHOSE ELBOW IS THAT?!', 'ONE AT A TIME!!'];
      fx.addSpeechPopup(scr.sx, scr.sy - 40, pick(lines), true, null);
    }
    if (burning) this._lightFuse(layout, fx, audio);
  }

  _lightFuse(layout, fx, audio) {
    const load = this.cannonLoad;
    if (!load || load.lit) return;
    load.lit = true;
    load.t = 0.55;
    audio.playFireWhoosh();
    const { iso, cannon } = layout;
    const br = this._cw(cannon, cannon.breechA);
    fx.burstSparks3D(br.x, br.y, cannon.z + 24, 10);
    const scr = isoToScreen(iso, br.x, br.y, cannon.z + 40);
    fx.addImpactPopup(scr.sx, scr.sy - 12, 'FSSSSS…', '#ff8c1a');
  }

  // Nobody lit the fuse: everything slides back out of the muzzle in a heap.
  _dudCannon({ layout, fx }) {
    const { iso, cannon } = layout;
    const { items } = this.cannonLoad;
    this.cannonLoad = null;
    this.cannonCooldown = 0.6;
    items.forEach(({ actor, pts }, k) => {
      actor.inCannon = false;
      actor.ovenCooldown = 1.2;
      for (const pi of pts) {
        const pt = actor.p[pi];
        if (!pt || pt.pin) continue;
        const w = this._cw(cannon, cannon.muzzleA + 8 + rand(0, 8), rand(-6, 6));
        pt.x = pt.px = w.x;
        pt.y = pt.py = w.y;
        pt.z = pt.pz = cannon.z + rand(-3, 5) + k * 5;
        const sp = 80 + k * 26 + rand(0, 40);
        const sd = rand(-50, 50);
        setPointVel3D(pt, cannon.dirX * sp - cannon.dirY * sd, cannon.dirY * sp + cannon.dirX * sd, 70 + rand(0, 40));
      }
    });
    const mz = this._cw(cannon, cannon.muzzleA + 8);
    fx.emitSmoke3D(mz.x, mz.y, cannon.z + 4, 3);
    const scr = isoToScreen(iso, mz.x, mz.y, cannon.z + 24);
    fx.addImpactPopup(scr.sx, scr.sy - 12, 'pfft…', '#d8d2c5');
  }

  // A flat, vicious volley fired diagonally across the whole hall: every body in the barrel
  // leaves it alight and tumbling in a spreading fan, bits get blown off on the way out, and
  // the muzzle blast flattens anyone in front of the gun. More bodies, bigger bang.
  _fireCannon({ layout, actors, fx, audio, scares, raiseThreat, onActorDeath }) {
    const { iso, cannon } = layout;
    const { items } = this.cannonLoad;
    this.cannonLoad = null;
    const n = items.length;
    const power = Math.min(1, (n - 1) / (CANNON_CAPACITY - 1));   // 0 for one body .. 1 for a full barrel
    this.cannonCooldown = 1.0;
    this.cannonRecoil = 0.55 + power * 0.25;
    this.cannonShots++;
    this.cannonBodiesFired += n;

    const mA = cannon.muzzleA;
    const { dirX, dirY } = cannon;
    const W = (a, side = 0) => this._cw(cannon, a, side);
    const shot = new Set(items.map((it) => it.actor));

    items.forEach(({ actor, pts }, k) => {
      actor.inCannon = false;
      actor.ovenCooldown = 1.3;        // keeps the shot from being scooped straight back in
      const isBody = actor._pieceOf(2).has(pts[0]);
      // Fan the volley out sideways and stagger it in range so the bodies do not land in one heap
      const fan = n > 1 ? (k / (n - 1) - 0.5) * 2 : 0;
      const side = fan * (70 + power * 70);
      const speed = 900 + power * 30 - k * 60;
      const lift = 400 + (k % 2) * 60;

      // Low, fast trajectory. Every point gets its own kick so the body cartwheels and stretches.
      for (const pi of pts) {
        const pt = actor.p[pi];
        if (!pt || pt.pin) continue;
        const w = W(mA + 8 + k * 7 + rand(0, 10), fan * 6 + rand(-5, 5));
        pt.x = pt.px = w.x;
        pt.y = pt.py = w.y;
        pt.z = pt.pz = cannon.z + 4 + rand(-4, 7);
        const sp = speed + rand(-130, 130);
        const sd = side + rand(-100, 100);
        setPointVel3D(pt, dirX * sp - dirY * sd, dirY * sp + dirX * sd, lift + rand(-120, 140));
      }
      actor.ignite(iso, fx, audio, { silent: true, ptIndex: pts[0] });

      if (isBody) {
        actor.hurt(38 + power * 14, 'torso', actor.p[2], dirX, dirY, 0.4, iso, fx, audio, onActorDeath, { silentSplat: true, popupText: k === 0 ? 'BLASTED!' : undefined, noPopup: k > 0 });
        // The blast tears a limb or two clean off as it leaves the barrel
        let blown = 0;
        for (const bone of actor.s) {
          if (blown >= 2) break;
          if (bone.cut || bone.soft || actor.isVitalBone(bone) || !pts.includes(bone.b)) continue;
          if (Math.random() < 0.22 + power * 0.12) {
            actor.lastSeverTime = 0;
            if (actor.sever(bone, iso, fx, audio, onActorDeath)) blown++;
          }
        }
        if (actor.alive && k < 2) actor.playScreamSfx(audio, 1.45);
      }
    });

    // Muzzle blast: everyone in the cone in front of the gun is thrown off their feet
    const reach = 190 + power * 100;
    for (const o of actors || []) {
      if (shot.has(o) || o.inCannon || o.alpha < 0.5) continue;
      const l = this._cl(cannon, o.p[2]);
      const ahead = l.a - mA;
      if (ahead < -10 || ahead > reach || Math.abs(l.side) > 50 + ahead * 0.34) continue;
      const k = 1 - Math.max(0, ahead) / reach;
      const push = 260 + (420 + power * 260) * k + rand(-40, 40);
      const out = Math.sign(l.side || rand(-1, 1)) * (90 + 160 * k);
      o.toRag(dirX * push - dirY * out, dirY * push + dirX * out, 240 + (260 + power * 140) * k);
      o.hurt(8 + (22 + power * 20) * k, 'torso', o.p[2], dirX, dirY, 0.5, iso, fx, audio, onActorDeath, { silentSplat: true, noPopup: true });
      if (o.alive) o.fear = Math.max(o.fear, 6);
    }

    audio.playChimneyBlast();
    audio.playPressSlam();
    if (n >= 3) audio.playDrum(1.5);
    const fxAt = (fn, a, z, count, side = 0) => { const w = W(a, side); fx[fn](w.x, w.y, z, count); };
    fxAt('emitFlame3D', mA + 6, cannon.z + 4, 26 + n * 6);
    fxAt('emitFlame3D', mA + 34, cannon.z + 8, 12 + n * 4);
    fxAt('emitSmoke3D', mA + 12, cannon.z + 10, 20 + n * 4);
    fxAt('emitSmoke3D', cannon.breechA, cannon.z + 22, 6 + n * 2);
    fxAt('burstSparks3D', mA + 8, cannon.z + 4, 34 + n * 8);
    fxAt('emitSawdust3D', mA + 16, cannon.z, 14 + n * 4);
    const scorch = (a, side, r) => { const w = W(a, side); fx.scorchFloor(iso, w.x, w.y, r); };
    scorch(mA + 26, 0, 30 + power * 16);
    scorch(mA + 62, rand(-10, 10), 18 + power * 12);
    if (n >= 3) scorch(mA + 104, rand(-16, 16), 16 + power * 10);
    fx.addShake(20 + power * 16);
    const pw = W(mA + 24);
    const scr = isoToScreen(iso, pw.x, pw.y, cannon.z + 36);
    const bang = pick(['KA-BOOOM!!', 'BLAMMO!!', 'KABLAM!!']);
    fx.addImpactPopup(scr.sx, scr.sy - 18, n > 1 ? `${bang} ×${n}` : bang, '#ff5a1a');
    const s1 = W(mA + 60), s2 = W(mA + 220);
    scares.push({ x: s1.x, y: s1.y, t: 2.8 });
    scares.push({ x: s2.x, y: s2.y, t: 2.2 + power });
    if (raiseThreat) raiseThreat(9 + power * 4);
  }

  _soundDrum({ layout, actors, fx, audio }, strength = 1) {
    const { iso, drum } = layout;
    this.drumBoom = 0.5;
    this.drumCooldown = 0.35;
    this.drumHits++;
    audio.playDrum(strength);
    fx.addShake(4 + strength * 3);
    const scr = isoToScreen(iso, drum.x, drum.y, drum.topZ + 30);
    fx.addImpactPopup(scr.sx + rand(-12, 12), scr.sy - 12, pick(['BOOM!', 'RAT-A-TAT!', 'BA-DUM!']), '#ffe066');

    // Every soldier still on his feet falls in around the drum and salutes
    const ready = actors.filter((a) => a.species === 'nutcracker' && a.alive && a.state !== 'rag');
    ready.forEach((n, k) => {
      const ang = (k / Math.max(1, ready.length)) * Math.PI * 2 + 0.6;
      const spot = resolveFloorPoint(drum.x + Math.cos(ang) * 78, drum.y + Math.sin(ang) * 78, layout.walkBounds, layout.obstacles, 16);
      n.callToAttention(spot.x, spot.y, 4.2, iso, fx);
    });
  }

  collideActorHazards(actor, pt, i, dt, env, fx, audio, onDeath) {
    if (actor.inCannon) return false;
    const { iso, statue, cannon, lathe, walnutBin, vats, candles, drum } = env.layout;

    // Candelabra flames: the hall's fire. Whatever touches one catches light.
    if (candles && !pt.fire) {
      for (const c of candles) {
        if (Math.hypot(pt.x - c.x, pt.y - c.y, pt.z - c.flameZ) < c.r + pt.r) {
          actor.ignite(iso, fx, audio, { silent: true, ptIndex: i });
          if (this.candleFlare <= 0.1) {
            this.candleFlare = 0.7;
            audio.playLanternFlare();
            fx.emitFlame3D(c.x, c.y, c.flameZ, 8);
            fx.burstSparks3D(c.x, c.y, c.flameZ, 8);
            const cs = isoToScreen(iso, c.x, c.y, c.flameZ + 18);
            fx.addImpactPopup(cs.sx, cs.sy - 12, 'FWOOSH!', '#ff8c00');
          }
          break;
        }
      }
    }

    // Anything burning that touches the breech lights the cannon's fuse
    if (cannon && this.cannonLoad && !this.cannonLoad.lit && pt.fire && pt.z >= cannon.z - 6 && pt.z <= cannon.z + 50) {
      const l = this._cl(cannon, pt);
      if (Math.abs(l.side) <= 22 && l.a >= cannon.breechA - 18 && l.a <= cannon.breechA + 22) {
        this._lightFuse(env.layout, fx, audio);
      }
    }

    // HAZARD 1: Giant Nutcracker jaw. Anything resting on the jaw tray gets cracked.
    if (statue && this.statueCooldown <= 0 && actor.mixerCooldown <= 0) {
      const trayTop = statue.jawOpenZ + statue.jawH;
      if (
        pt.x >= statue.jawX0 - 2 && pt.x <= statue.jawX1 + 2 &&
        pt.y >= statue.jawY0 - 4 && pt.y <= statue.jawY1 + 4 &&
        pt.z >= trayTop - 4 && pt.z <= statue.headZ + 12
      ) {
        this._statueChomp(actor, pt, i, env, fx, audio, onDeath);
      }
    }

    // HAZARD 2: Toy cannon. A body dropping into the muzzle gets rammed into the barrel.
    if (
      cannon && actor.held === 0 && actor.ovenCooldown <= 0 &&
      pt.z >= cannon.z - 16 && pt.z <= cannon.z + 22 &&
      (i <= 2 || actor.isLoosePoint(i)) && this._cannonCanTake(actor, i)
    ) {
      const l = this._cl(cannon, pt);
      if (Math.abs(l.side) <= 20 && l.a >= cannon.muzzleA - 6 && l.a <= cannon.muzzleA + 26) {
        this._loadCannon(actor, i, env.layout, fx, audio);
        return true;
      }
    }

    // HAZARD 3: Wood lathe. The spinning blank shaves down whatever touches it.
    if (
      lathe && actor.rollerCooldown <= 0 &&
      pt.x >= lathe.spinX - 15 && pt.x <= lathe.spinX + 15 &&
      pt.y >= lathe.spinY0 - 2 && pt.y <= lathe.spinY1 + 2 &&
      pt.z >= lathe.spinZ - 13 && pt.z <= lathe.spinZ + 16
    ) {
      actor.rollerCooldown = 0.26;
      this.latheBoost = 0.7;
      audio.playSawHit();
      fx.emitSawdust3D(pt.x, pt.y, pt.z, 14);
      fx.burstSparks3D(pt.x, pt.y, pt.z, 4);
      fx.addShake(5);
      const scr = isoToScreen(iso, pt.x, pt.y, pt.z + 18);
      fx.addImpactPopup(scr.sx + rand(-14, 14), scr.sy - 12, pick(['BZZZT!', 'SHAVED!', 'WHITTLED!']), '#f3d29b');
      if (!pt.pin) setPointVel3D(pt, 380 + rand(-60, 90), rand(-160, 160), 300 + rand(0, 140));
      const snapChance = actor.species === 'nutcracker' ? 0.34 : 0.2;
      if (i >= 3 && i < actor.basePointCount && Math.random() < snapChance) {
        const bone = actor.findBoneForPoint(i);
        if (bone) actor.sever(bone, iso, fx, audio, onDeath);
      } else {
        actor.hurt(22, i === 0 ? 'head' : 'torso', pt, 1, 0, 0.6, iso, fx, audio, onDeath, { silentSplat: true, noPopup: true });
      }
    }

    // Walnut bin: a rattling, sinking pile of shells
    if (
      walnutBin &&
      pt.x > walnutBin.x0 + 6 && pt.x < walnutBin.x1 - 6 &&
      pt.y > walnutBin.y0 + 6 && pt.y < walnutBin.y1 - 6 &&
      pt.z < walnutBin.fillZ + 8
    ) {
      if (!pt.pin) {
        const drag = 0.86;
        pt.px = pt.x - (pt.x - pt.px) * drag;
        pt.py = pt.y - (pt.y - pt.py) * drag;
        pt.pz = pt.z - (pt.z - pt.pz) * 0.84;
      }
      if (i <= 2 && actor.hayCooldown <= 0) {
        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (speed > 90 || actor.held > 0) {
          actor.hayCooldown = 0.55;
          this.walnutRattle = 0.6;
          audio.playCraftClink();
          fx.burstCrumbs3D(pt.x, pt.y, walnutBin.fillZ + 4, 16, 0, 0, 150);
          const scr = isoToScreen(iso, pt.x, pt.y, walnutBin.topZ + 20);
          fx.addImpactPopup(scr.sx, scr.sy - 12, pick(['RATTLE!', 'CLATTER!', 'NUTS!']), '#d9a066');
        }
      }
    }

    // HAZARD 4: Paint vats. A dunk repaints the uniform (and puts out fires).
    if (vats) {
      for (const vat of vats) {
        if (
          pt.x > vat.x0 + 5 && pt.x < vat.x1 - 5 &&
          pt.y > vat.y0 + 5 && pt.y < vat.y1 - 5 &&
          pt.z < vat.paintZ + 8
        ) {
          if (!pt.pin) {
            const drag = 0.9;
            pt.px = pt.x - (pt.x - pt.px) * drag;
            pt.py = pt.y - (pt.y - pt.py) * drag;
            pt.pz = pt.z - (pt.z - pt.pz) * 0.86;
          }
          if (pt.fire) actor.extinguishPiece(i);
          if (i <= 2 && actor.cocoaCooldown <= 0 && !actor.isLoosePoint(i)) {
            let repainted = false;
            if (actor.species === 'nutcracker') {
              repainted = actor.setCoat(vat.coat);
            } else if (actor.species === 'elf' && actor.palette && (actor.palette.tunic !== vat.color || actor.palette.hat !== vat.color)) {
              // The whole elf goes under, so tunic and hat both come out the vat's colour
              actor.palette = { ...actor.palette, tunic: vat.color, hat: vat.color };
              repainted = true;
            } else if (actor.species === 'penguin' && actor.palette && (actor.palette.scarf !== vat.color || actor.palette.hat !== vat.color)) {
              // Penguins wear a scarf and a Santa hat: both take the dye
              actor.palette = { ...actor.palette, scarf: vat.color, hat: vat.color };
              repainted = true;
            }
            const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
            if (repainted || speed > 110 || actor.held > 0) {
              actor.cocoaCooldown = 0.6;
              this.paintSplash[vat.id] = 0.8;
              audio.playWaterSplash();
              for (let k = 0; k < 3; k++) {
                fx.splatCustomFloor(iso, vat.centerX + rand(-64, 64), vat.centerY + rand(-64, 64), rand(7, 13), vat.color, 0.85);
              }
              const scr = isoToScreen(iso, pt.x, pt.y, vat.topZ + 20);
              fx.addImpactPopup(scr.sx, scr.sy - 12, repainted ? pick(['REPAINTED!', 'NEW UNIFORM!']) : pick(['SPLOSH!', 'SPLAT!']), vat.color);
            }
          }
        }
      }
    }

    // The bass drum: land on the skin and it booms
    if (drum && this.drumCooldown <= 0 && i < actor.basePointCount) {
      const dXY = Math.hypot(pt.x - drum.x, pt.y - drum.y);
      const down = (pt.pz - pt.z) / dt;
      if (dXY < drum.r - 2 && pt.z <= drum.topZ + pt.r + 3 && pt.z >= drum.topZ - 4 && down > 170) {
        this._soundDrum({ layout: env.layout, actors: env.actors, fx, audio }, clamp(down / 700, 0.5, 1.4));
      }
    }

    return false;
  }

  _statueChomp(actor, pt, i, env, fx, audio, onDeath) {
    const { iso, statue } = env.layout;
    this.statueChomp = 0.5;
    this.statueCooldown = 0.75;
    actor.mixerCooldown = 0.9;

    audio.playPressSlam();
    audio.playCrunch();
    fx.addShake(10);
    fx.emitSawdust3D(statue.mouthX, statue.mouthY, statue.mouthZ, 10);
    const scr = isoToScreen(iso, statue.mouthX, statue.mouthY, statue.headZ + 30);
    fx.addImpactPopup(scr.sx, scr.sy - 12, pick(['CRACK!!', 'CHOMP!!', 'CRUNCH!!']), '#ffe066');

    // Only the piece on the tray is bitten and spat out
    const piece = actor._pieceOf(i);
    for (const pi of piece) {
      const q = actor.p[pi];
      if (q.pin) continue;
      setPointVel3D(q, rand(-150, 150), 430 + rand(0, 160), 250 + rand(0, 140));
    }
    if (i < actor.basePointCount && Math.random() < 0.6) {
      const bone = actor.findBoneForPoint(i);
      if (bone) {
        actor.lastSeverTime = 0;
        actor.sever(bone, iso, fx, audio, onDeath);
      }
    }
    if (piece.has(2)) {
      actor.hurt(58, i === 0 ? 'head' : 'torso', pt, 0, 1, 0.5, iso, fx, audio, onDeath, { popupText: 'CRACKED!' });
    }
  }

  collideActorFurniture(actor, pt, i, dt, env, fx, audio, onDeath) {
    if (actor.inCannon) return;
    const { iso, statue, cannon, lathe, walnutBin, vats, candles, drum } = env.layout;
    const box = (b, opts) => this.collidePointWithBox(actor, pt, i, b, dt, iso, fx, audio, onDeath, opts);

    if (statue) {
      // Plinth, legs and chest up to the chin; then the head and hat above the mouth
      box({ x0: statue.x0, x1: statue.x1, y0: 0, y1: statue.y1 - 4, topZ: 126 }, { skipBack: true });
      box({ x0: statue.x0 + 16, x1: statue.x1 - 16, y0: 0, y1: statue.y1, z0: statue.headZ + 2, topZ: 206 }, { skipBack: true });
      // The jaw tray itself, wherever it currently is
      const jz = statue.jawOpenZ + (statue.jawClosedZ - statue.jawOpenZ) * this.statueJawClosed;
      box({ x0: statue.jawX0, x1: statue.jawX1, y0: statue.jawY0 - 6, y1: statue.jawY1, z0: jz, topZ: jz + statue.jawH });
    }
    if (cannon) {
      // The barrel sits at an angle, so it is covered by a row of small blocks along its length
      for (const a of [28, 46, 64]) {
        const w = this._cw(cannon, a);
        box({ x0: w.x - 13, x1: w.x + 13, y0: w.y - 13, y1: w.y + 13, topZ: 60 });
      }
    }
    if (lathe) {
      box(lathe);
      box({ x0: lathe.x0 + 22, x1: lathe.x1 - 22, y0: lathe.y0, y1: lathe.spinY0 - 2, z0: lathe.topZ, topZ: 84 });
      box({ x0: lathe.x0 + 22, x1: lathe.x1 - 22, y0: lathe.spinY1 + 2, y1: lathe.y1, z0: lathe.topZ, topZ: 84 });
    }
    if (drum) {
      box({ x0: drum.x - drum.r * 0.8, x1: drum.x + drum.r * 0.8, y0: drum.y - drum.r * 0.8, y1: drum.y + drum.r * 0.8, topZ: drum.topZ }, { topRestitution: 0.78, topFriction: 0.9 });
    }
    if (candles) for (const c of candles) box({ x0: c.x - 4, x1: c.x + 4, y0: c.y - 4, y1: c.y + 4, topZ: 76 });
    if (walnutBin) this.collideBasin(actor, pt, i, walnutBin, BIN_RIM, dt, iso, fx, audio, onDeath);
    if (vats) for (const vat of vats) this.collideBasin(actor, pt, i, vat, VAT_RIM, dt, iso, fx, audio, onDeath);
  }

  // ---- Population ----
  spawnInitialActors(layout) {
    const actors = [];
    const guardCount = layout.isCompact ? 4 : 5;
    const elfCount = 2;
    const route = layout.patrolRoute;

    // Space the soldiers evenly round the patrol square so they march as a column
    const perimeter = [];
    for (let k = 0; k < route.length; k++) {
      const a = route[k];
      const b = route[(k + 1) % route.length];
      perimeter.push({ a, b, len: Math.hypot(b.x - a.x, b.y - a.y), next: (k + 1) % route.length });
    }
    const total = perimeter.reduce((s, seg) => s + seg.len, 0);
    for (let n = 0; n < guardCount; n++) {
      let d = (n / guardCount) * total;
      let seg = perimeter[0];
      for (const s of perimeter) {
        if (d <= s.len) { seg = s; break; }
        d -= s.len;
      }
      const t = d / seg.len;
      const x = seg.a.x + (seg.b.x - seg.a.x) * t;
      const y = seg.a.y + (seg.b.y - seg.a.y) * t;
      const g = new Nutcracker(x, y, { heading: Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x), routeIdx: seg.next });
      g.goalX = seg.b.x;
      g.goalY = seg.b.y;
      g.phase = n * 0.9;
      actors.push(g);
    }

    const stations = layout.stations || [];
    const starterOrder = ['lathe_turn', 'statue_polish', 'cannon_tune'];
    for (let i = 0; i < elfCount; i++) {
      const st = stations.find((s) => s.id === starterOrder[i % starterOrder.length]) || stations[i % stations.length];
      const elf = new Elf(st.x, st.y, {
        heading: st.face,
        prop: st.tools && st.tools.length > 0 ? st.tools[0] : 'hammer',
        stationId: st.id,
        workKind: st.kind,
      });
      elf.state = 'work';
      elf.aiMode = 'working';
      elf.moving = false;
      elf.workPoint = st.workPoint;
      elf.goalX = st.x;
      elf.goalY = st.y;
      elf.goalFace = st.face;
      elf.stateTimer = 2.6 + Math.random() * 4.2;
      actors.push(elf);
    }
    return actors;
  }

  _evictOldestDeadIfFull(actors) {
    if (actors.length < MAX_HALL_ACTORS) return true;
    const oldestDeadIdx = actors.findIndex((e) => e.dead && e.held === 0 && !e.inCannon);
    if (oldestDeadIdx !== -1) {
      actors.splice(oldestDeadIdx, 1);
      return true;
    }
    return false;
  }

  spawnGuardFromDoor(actors, layout, fx, audio, ringBell = true) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.38);
    if (ringBell) audio.playBell();
    const { door } = layout;
    const g = new Nutcracker(door.spawnX + rand(-14, 14), door.spawnY + rand(0, 10), {
      heading: Math.PI * 0.5 + rand(-0.5, 0.5),
      spawnDrop: true,
      zOffset: 8,
      vx: rand(-200, 20),
      vy: 170 + rand(0, 120),
      vz: 170 + rand(0, 80),
    });
    g.ovenCooldown = 2.4;      // the door opens near the cannon: do not fall straight into the muzzle
    fx.emitSawdust3D(door.spawnX, door.spawnY, 20, 8);
    const scr = isoToScreen(layout.iso, g.head.x, g.head.y, g.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(['Reporting for duty!', 'Fresh from the lathe!', 'Guard change!']), false, g.head);
    actors.push(g);
  }

  spawnElfFromDoor(actors, layout, fx) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.34);
    const { door } = layout;
    const elf = new Elf(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + rand(-0.5, 0.5),
      prop: pick(['hammer', 'brush', 'wrench']),
      spawnDrop: true,
      zOffset: 10,
      vx: rand(-180, 40),
      vy: 210 + rand(0, 130),
      vz: 230 + rand(0, 110),
    });
    elf.ovenCooldown = 2.4;
    fx.emitSawdust3D(door.spawnX, door.spawnY, 22, 6);
    const scr = isoToScreen(layout.iso, elf.head.x, elf.head.y, elf.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Polish duty!', false, elf.head);
    actors.push(elf);
  }

  spawnActorFromButton(actors, layout, fx, audio, ringBell = true) {
    this.spawnGuardFromDoor(actors, layout, fx, audio, ringBell);
  }

  autoMaintainPopulation(dt, actors, layout, fx, audio, state) {
    const targetGuards = layout.isCompact ? 4 : 5;
    const targetElves = 2;
    const aliveGuards = actors.filter((a) => a.species === 'nutcracker' && a.alive).length;
    const aliveElves = actors.filter((a) => a.species === 'elf' && a.alive).length;
    if (aliveGuards < targetGuards || aliveElves < targetElves) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        if (aliveGuards < targetGuards) this.spawnGuardFromDoor(actors, layout, fx, audio, aliveGuards === 0);
        else this.spawnElfFromDoor(actors, layout, fx);
        state.spawnTimer = 1.8 + Math.random() * 1.8;
      }
    } else {
      state.spawnTimer = 1.4;
    }
  }

  update(dt, ctxObj = {}) {
    this.updateBase(dt);
    this.latheSpin += dt * (this.latheBoost > 0 ? 34 : 13);
    for (const key of ['statueChomp', 'statueCooldown', 'cannonCooldown', 'cannonRecoil', 'candleFlare', 'latheBoost', 'walnutRattle', 'drumBoom', 'drumCooldown']) {
      if (this[key] > 0) this[key] = Math.max(0, this[key] - dt);
    }
    for (const id of Object.keys(this.paintSplash)) {
      if (this.paintSplash[id] > 0) this.paintSplash[id] = Math.max(0, this.paintSplash[id] - dt);
    }

    const { layout, fx, audio, actors } = ctxObj;
    if (!layout || !fx || ctxObj.counterOnly) return;
    const { iso, cannon, lathe, walnutBin } = layout;

    // Barrel loaded: hold everything inside until fire reaches the fuse, then count down
    if (this.cannonLoad) {
      const load = this.cannonLoad;
      const inBarrel = this._cw(cannon, cannon.breechA + 30);
      const fuseAt = this._cw(cannon, cannon.breechA);
      for (const item of load.items) {
        if (item.wholeBody) item.actor.settle = 0;
        for (const pi of item.pts) {
          const pt = item.actor.p[pi];
          if (!pt || pt.pin) continue;
          pt.x = pt.px = inBarrel.x;
          pt.y = pt.py = inBarrel.y;
          // A whole body is simply not drawn while loaded. A torn-off part has no such switch,
          // so it is parked far below the hall, out of sight, until the gun fires or duds.
          pt.z = pt.pz = item.wholeBody ? cannon.z : -6000;
        }
      }
      if (load.lit) {
        load.t -= dt;
        if (Math.random() < dt * 45) fx.burstSparks3D(fuseAt.x, fuseAt.y, cannon.z + 26, 1);
        if (load.t <= 0) this._fireCannon(ctxObj);
      } else {
        load.wait -= dt;
        load.nag -= dt;
        const awake = load.items.filter((it) => it.wholeBody && it.actor.alive);
        if (load.nag <= 0 && awake.length > 0) {
          load.nag = 2.6;
          const scr = isoToScreen(iso, cannon.muzzle.x, cannon.muzzle.y, cannon.z + 26);
          const lines = load.items.length > 1
            ? ['It is VERY cramped in here!', 'Stop wriggling!', 'Who brought the gunpowder?']
            : ['Hello?? It is dark in here!', 'Nobody light anything!', 'Is that… gunpowder?'];
          fx.addSpeechPopup(scr.sx, scr.sy - 30, pick(lines), true, null);
        }
        if (load.wait <= 0) this._dudCannon(ctxObj);
      }
    }

    if (lathe && Math.random() < dt * 3.2) {
      fx.emitSawdust3D(lathe.spinX + rand(-6, 6), rand(lathe.spinY0, lathe.spinY1), lathe.spinZ, 1);
    }

    // A nutcracker held by the body is a tool: his jaw cracks walnuts, and bites whoever
    // his head is pressed against.
    if (actors && audio) {
      for (const n of actors) {
        if (n.species !== 'nutcracker' || n.held === 0 || n.chompCooldown > 0 || n.inCannon) continue;
        const headPiece = n._pieceOf(0);
        let headHeld = false;
        for (const pi of headPiece) if (n.p[pi].pin) { headHeld = true; break; }
        if (!headHeld) continue;
        const head = n.p[0];

        if (
          walnutBin &&
          head.x > walnutBin.x0 + 4 && head.x < walnutBin.x1 - 4 &&
          head.y > walnutBin.y0 + 4 && head.y < walnutBin.y1 - 4 &&
          head.z < walnutBin.topZ + 26
        ) {
          if (n.chomp(0.42)) {
            this.walnutsCracked++;
            this.walnutRattle = 0.5;
            audio.playCookieSnap();
            fx.burstCrumbs3D(head.x, head.y, head.z, 9, 0, 0, 160);
            const scr = isoToScreen(iso, head.x, head.y, head.z + 22);
            fx.addImpactPopup(scr.sx + rand(-10, 10), scr.sy - 12, 'CRACK!', '#ffe066');
          }
          continue;
        }

        let bitten = false;
        for (const o of actors) {
          if (bitten) break;
          if (o === n || o.inCannon || o.alpha < 0.5) continue;
          for (let k = 0; k < o.basePointCount; k++) {
            const q = o.p[k];
            if (Math.hypot(q.x - head.x, q.y - head.y, q.z - head.z) > head.r + q.r + 4) continue;
            if (!n.chomp(0.6)) break;
            bitten = true;
            audio.playCrunch();
            fx.addShake(5);
            const scr = isoToScreen(iso, q.x, q.y, q.z + 18);
            fx.addImpactPopup(scr.sx, scr.sy - 12, 'CHOMP!', '#ffe066');
            const dx = q.x - head.x, dy = q.y - head.y;
            const d = Math.hypot(dx, dy) || 1;
            if (k >= 3 && Math.random() < 0.55) {
              const bone = o.findBoneForPoint(k);
              if (bone) o.sever(bone, iso, fx, audio, ctxObj.onActorDeath);
            } else {
              o.hurt(24, k === 0 ? 'head' : 'torso', q, dx / d, dy / d, 0.4, iso, fx, audio, ctxObj.onActorDeath, { noPopup: true });
            }
            break;
          }
        }
      }
    }
  }

  getEnvExtras() {
    return {
      onRepairWindow: (id) => this.repairWindow(id),
    };
  }

  getDiagnosticExtras() {
    return {
      statueChomp: Number(this.statueChomp.toFixed(2)),
      cannonLoaded: Boolean(this.cannonLoad),
      cannonLoadCount: this.cannonLoad ? this.cannonLoad.items.length : 0,
      cannonBodiesFired: this.cannonBodiesFired,
      cannonLit: Boolean(this.cannonLoad && this.cannonLoad.lit),
      cannonShots: this.cannonShots,
      drumHits: this.drumHits,
      walnutsCracked: this.walnutsCracked,
      walnutRattle: Number(this.walnutRattle.toFixed(2)),
      paintSplash: { ...this.paintSplash },
      windows: this.windows.map((w) => ({ id: w.id, broken: w.broken })),
    };
  }

  // X-eyed little nutcracker head for the FALLEN SOLDIERS plaque
  _drawPlaqueIcon(ctx, x, y, sideFits) {
    const r = sideFits ? 9 : 7.6;
    ctx.save();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.9; ctx.lineJoin = 'round';
    ctx.fillStyle = '#24252e';
    ctx.beginPath(); ctx.roundRect(x - r * 0.8, y - r * 1.5, r * 1.6, r * 1.0, 1.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f3c9a2';
    ctx.beginPath(); ctx.roundRect(x - r * 0.8, y - r * 0.5, r * 1.6, r * 1.3, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fbf7ee';
    ctx.beginPath(); ctx.rect(x - r * 0.5, y + r * 0.35, r, r * 0.34); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const ex of [-r * 0.36, r * 0.36]) {
      ctx.moveTo(x + ex - 1.7, y - r * 0.25); ctx.lineTo(x + ex + 1.7, y + r * 0.1);
      ctx.moveTo(x + ex + 1.7, y - r * 0.25); ctx.lineTo(x + ex - 1.7, y + r * 0.1);
    }
    ctx.stroke();
    ctx.restore();
  }

  renderBackdrop(ctx, layout, time) {
    super.renderBackdrop(ctx, layout, time, ['#1f2a4a', '#171c38', '#0f1226']);
  }

  // ---- Layer 1: Isometric Cutaway Guard Hall Shell ----
  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    const { worldW, worldH, iso, door, windows, patrolRoute, drum } = layout;
    const { roomW, roomD, wallH } = iso;

    if (!skipBackdrop) this.renderBackdrop(ctx, layout, time);

    this._poly(ctx, iso, [[0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34]], 'rgba(6, 6, 16, 0.45)', null, 0);

    const slabD = 22;
    this._poly(ctx, iso, [[0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD]], '#6e4426', INK, 3);
    this._poly(ctx, iso, [[roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD]], '#573419', INK, 3);

    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);

    // Back-Left Wall: royal blue with fine gold pinstripes over dark walnut panelling
    ctx.save();
    if (brokenLeftWins.length > 0) {
      ctx.beginPath();
      this._tracePoly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]]);
      for (const w of brokenLeftWins) {
        this._tracePoly(ctx, iso, [[0, w.a0, w.z0], [0, w.a1, w.z0], [0, w.a1, w.z1], [0, w.a0, w.z1]]);
      }
      ctx.clip('evenodd');
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], '#2b4a80', INK, 3);
    for (let y = 26; y < roomD; y += 52) {
      const a = isoToScreen(iso, 0, y, 72);
      const b = isoToScreen(iso, 0, y, wallH);
      ctx.strokeStyle = 'rgba(244, 197, 66, 0.30)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, 66], [0, 0, 66]], '#6b4023', INK, 2.2);
    for (let y = 52; y < roomD; y += 52) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, 0, y, 66);
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.4)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    // Back-Right Wall
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], '#33568f', INK, 3);
    for (let x = 26; x < roomW; x += 52) {
      const a = isoToScreen(iso, x, 0, 72);
      const b = isoToScreen(iso, x, 0, wallH);
      ctx.strokeStyle = 'rgba(244, 197, 66, 0.30)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, 66], [0, 0, 66]], '#7a4a29', INK, 2.2);
    for (let x = 52; x < roomW; x += 52) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, 0, 66);
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.36)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Wall borders & brass chair rail
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 64], [0, roomD, 64], [0, roomD, 72], [0, 0, 72]], '#dfa722', INK, 2);
    this._poly(ctx, iso, [[0, 0, 64], [roomW, 0, 64], [roomW, 0, 72], [0, 0, 72]], '#f0bb3a', INK, 2);

    // Cutaway wall top caps
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH]], '#f2e2bd', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH]], '#f7ecd0', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH]], '#5a3519', INK, 2.8);
    this._poly(ctx, iso, [[roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH]], '#4a2a12', INK, 2.8);

    // Polished two-tone parquet parade floor
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]], '#c98f55', INK, 3);
    ctx.save();
    ctx.beginPath();
    this._tracePoly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]]);
    ctx.clip();
    const tile = 65;
    for (let gx = 0; gx < roomW; gx += tile) {
      for (let gy = 0; gy < roomD; gy += tile) {
        if ((Math.floor(gx / tile) + Math.floor(gy / tile)) % 2 === 1) {
          this._poly(ctx, iso, [[gx, gy, 0], [gx + tile, gy, 0], [gx + tile, gy + tile, 0], [gx, gy + tile, 0]], '#b87c45', null, 0);
        }
      }
    }
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.18)'; ctx.lineWidth = 1.4;
    for (let g = tile; g < roomW; g += tile) {
      const a1 = isoToScreen(iso, g, 0, 0), b1 = isoToScreen(iso, g, roomD, 0);
      ctx.beginPath(); ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
      const a2 = isoToScreen(iso, 0, g, 0), b2 = isoToScreen(iso, roomW, g, 0);
      ctx.beginPath(); ctx.moveTo(a2.sx, a2.sy); ctx.lineTo(b2.sx, b2.sy); ctx.stroke();
    }

    // Red parade carpet with a gold border under the drum, and the painted patrol line round it
    this._poly(ctx, iso, [[184, 222, 0], [322, 222, 0], [322, 352, 0], [184, 352, 0]], '#b3302b', INK, 2.2);
    this._poly(ctx, iso, [[193, 231, 0], [313, 231, 0], [313, 343, 0], [193, 343, 0]], null, '#f4c542', 2.4);
    ctx.save();
    ctx.setLineDash([10, 9]);
    this._poly(ctx, iso, patrolRoute.map((p) => [p.x, p.y, 0]), null, 'rgba(255, 244, 214, 0.5)', 3);
    ctx.restore();

    // Flickering candlelight pooling on the floor round each candelabra
    for (const c of layout.candles) {
      const cg = isoToScreen(iso, c.x + 14, c.y + 14, 0);
      const rad = 96 * (0.93 + Math.sin(time * 10 + c.x) * 0.05) * (this.candleFlare > 0 ? 1.2 : 1);
      const g = ctx.createRadialGradient(cg.sx, cg.sy, 8, cg.sx, cg.sy, rad);
      g.addColorStop(0, 'rgba(255, 190, 80, 0.30)');
      g.addColorStop(1, 'rgba(255, 150, 40, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, worldW, worldH);
    }

    // Warm glow pooling round the drum when it has just been struck
    if (this.drumBoom > 0) {
      const dg = isoToScreen(iso, drum.x, drum.y, 0);
      const rad = 150 * (1 - this.drumBoom * 0.5);
      const g = ctx.createRadialGradient(dg.sx, dg.sy, 10, dg.sx, dg.sy, rad);
      g.addColorStop(0, `rgba(255, 224, 102, ${0.32 * (this.drumBoom / 0.5)})`);
      g.addColorStop(1, 'rgba(255, 224, 102, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, worldW, worldH);
    }
    ctx.restore();

    this._drawHallWallDecor(ctx, iso, time);

    for (const win of windows || this.windows) this._drawHallWindow(ctx, iso, win, time);
    this._drawHallDoorFrame(ctx, iso, door);

    const pat = this._ensurePaperPattern(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, worldW, worldH);
    }
  }

  // Regimental banner hanging flat on a wall, with a swallow-tail hem and a gold star.
  _drawBanner(ctx, iso, wall, a0, a1, z0, z1, color, deep) {
    const P = (a, z) => (wall === 'left' ? [1, a, z] : [a, 1, z]);
    const mid = (a0 + a1) * 0.5;
    this._poly(ctx, iso, [P(a0 - 5, z1 + 2), P(a1 + 5, z1 + 2), P(a1 + 5, z1 + 7), P(a0 - 5, z1 + 7)], '#8a5a2c', INK, 1.8);
    this._poly(ctx, iso, [P(a0, z1), P(a1, z1), P(a1, z0), P(mid, z0 + 16), P(a0, z0)], color, INK, 2.2);
    this._poly(ctx, iso, [P(a0, z1), P(a1, z1), P(a1, z1 - 9), P(a0, z1 - 9)], deep, INK, 1.6);
    this._poly(ctx, iso, [P(a0 + 5, z1 - 14), P(a1 - 5, z1 - 14), P(a1 - 5, z0 + 10), P(mid, z0 + 24), P(a0 + 5, z0 + 10)], null, '#f4c542', 1.8);
    const c = wall === 'left' ? isoToScreen(iso, 1.5, mid, (z0 + z1) * 0.5 + 6) : isoToScreen(iso, mid, 1.5, (z0 + z1) * 0.5 + 6);
    ctx.save();
    ctx.translate(c.sx, c.sy);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const ang = (k / 10) * Math.PI * 2 - Math.PI * 0.5;
      const rr = k % 2 === 0 ? 9 : 4;
      if (k === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawHallWallDecor(ctx, iso, time) {
    // Regimental banners: above the lathe on the Back-Left wall, above the walnuts on the Back-Right
    this._drawBanner(ctx, iso, 'left', 292, 344, 98, 186, '#b3302b', '#86211d');
    this._drawBanner(ctx, iso, 'right', 322, 372, 104, 190, '#2f8a48', '#1d5e30');

    // Christmas trimmings, kept clear of the countdown sign over the back corner
    this._drawWallLights(ctx, iso, 'right', 300, 514, 206, time, { segs: 3, sag: 20, seed: 4 });
    this._drawWallGarland(ctx, iso, 'left', 124, 250, 150, { swags: 2, sag: 9 });
    this._drawFestiveWreath(ctx, iso, 'left', 187, 106, 17);
    this._drawWallStockings(ctx, iso, 'right', [412, 438, 464], 132, time, ['#d9382e', '#3c9a4c', '#f4c542']);
  }

  _drawHallWindow(ctx, iso, win, time) {
    const { a0, a1, z0, z1, broken } = win;
    const pt = (a, z) => isoToScreen(iso, 0, a, z);
    const wPt = (u, v) => pt(a0 + (a1 - a0) * u, z0 + (z1 - z0) * v);
    const p00 = pt(a0, z0), p10 = pt(a1, z0), p11 = pt(a1, z1), p01 = pt(a0, z1);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy);
    ctx.closePath();

    ctx.save();
    ctx.clip();
    if (!broken) {
      const sky = ctx.createLinearGradient(0, Math.min(p01.sy, p11.sy), 0, Math.max(p00.sy, p10.sy));
      sky.addColorStop(0, '#0f1a38');
      sky.addColorStop(1, '#27426f');
      ctx.fillStyle = sky; ctx.fill();
      const mp = wPt(0.34, 0.72);
      ctx.fillStyle = '#ffe98a';
      ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#17274d';
      ctx.beginPath(); ctx.arc(mp.sx + 4, mp.sy - 2, 8.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      for (let i = 0; i < 18; i++) {
        const sf = this.snowflakes[i];
        const sp = wPt((sf.u + Math.sin(time * 1.4 + sf.drift) * 0.04 + 1) % 1, 1 - sf.v);
        ctx.beginPath(); ctx.arc(sp.sx, sp.sy, sf.r * 0.85, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(205, 240, 255, 0.72)'; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      for (const tri of [
        [[0.0, 0.96], [0.18, 0.98], [0.11, 0.76]],
        [[0.70, 0.98], [0.96, 0.98], [0.85, 0.76]],
        [[0.98, 0.34], [0.98, 0.02], [0.78, 0.16]],
        [[0.26, 0.02], [0.02, 0.02], [0.14, 0.22]],
      ]) {
        const s0 = wPt(tri[0][0], tri[0][1]), s1 = wPt(tri[1][0], tri[1][1]), s2 = wPt(tri[2][0], tri[2][1]);
        ctx.beginPath(); ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy); ctx.lineTo(s2.sx, s2.sy); ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();

    // Leaded diamond-pane mullions and a brass frame
    if (!broken) {
      ctx.strokeStyle = '#f0bb3a'; ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (const u of [1 / 3, 2 / 3]) {
        const v0 = wPt(u, 0), v1 = wPt(u, 1);
        ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy);
      }
      const hL = wPt(0, 0.5), hR = wPt(1, 0.5);
      ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#dfa722'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy); ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();

    this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 11, a1 + 6, z0 + 2, { top: '#f7ecd0', left: '#8a5a2c', right: '#6e4421' }, 2.2);
    ctx.restore();
  }

  _archPoints(x0, w, h, map) {
    const archStartZ = h - w * 0.48;
    const pts = [map(0, 0), map(0, archStartZ)];
    for (let i = 1; i < 12; i++) {
      const a = Math.PI * (1 - i / 12);
      pts.push(map(w * (0.5 + 0.5 * Math.cos(a)), archStartZ + (h - archStartZ) * Math.sin(a)));
    }
    pts.push(map(w, archStartZ), map(w, 0));
    return pts;
  }

  _drawHallDoorFrame(ctx, iso, door) {
    const { x0, x1, h } = door;
    const w = x1 - x0;
    this._poly(ctx, iso, this._archPoints(x0, w, h, (u, z) => [x0 + u, 0, z]), '#1c1622', INK, 3.2);
    this._poly(ctx, iso, [[x0 + 8, 0, 0], [x1 - 8, 0, 0], [x1 - 8, 0, 16], [x0 + 8, 0, 16]], '#3b2a3a', null, 0);

    const pl = isoToScreen(iso, (x0 + x1) * 0.5, 4, h + 18);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#f7ecd0'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-41, -9.5, 82, 19, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#86211d'; ctx.font = '700 9.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GUARD HALL', 0, 0.5);
    ctx.save(); ctx.scale(0.5, 0.5);
    this._drawHollySprig(ctx, -84, -16, -0.3);
    this._drawHollySprig(ctx, 84, -16, 0.3);
    ctx.restore();
    ctx.restore();
  }

  renderDoorLeaf(ctx, layout, doorBloodCanvas = null) {
    const { iso, door } = layout;
    const { x0, x1, h } = door;
    const w = x1 - x0;
    const openAngle = this.getDoorOpenAngle();
    const cosA = Math.cos(openAngle);
    const sinA = Math.sin(openAngle);
    const facing = cosA - sinA;
    const leafPt = (u, z) => [x0 + u * cosA, u * sinA, z];
    const leafPts = this._archPoints(x0, w, h, leafPt);

    if (facing > 0.02) {
      this._poly(ctx, iso, leafPts, '#86211d', null, 0);
      // Brass-studded panels
      this._poly(ctx, iso, [leafPt(10, 10), leafPt(10, 42), leafPt(w - 10, 42), leafPt(w - 10, 10)], '#a12a24', INK, 1.8);
      this._poly(ctx, iso, [leafPt(10, 50), leafPt(10, 76), leafPt(w - 10, 76), leafPt(w - 10, 50)], '#a12a24', INK, 1.8);
      for (const [u, z] of [[16, 16], [w - 16, 16], [16, 70], [w - 16, 70]]) {
        const st = isoToScreen(iso, x0 + u * cosA, u * sinA, z);
        ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(st.sx, st.sy, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }

      if (doorBloodCanvas) {
        ctx.save();
        ctx.beginPath();
        this._tracePoly(ctx, iso, leafPts);
        ctx.clip();
        const origin = isoToScreen(iso, x0, 0, h);
        ctx.transform((cosA - sinA) * iso.isoX, (cosA + sinA) * iso.isoY, 0, 1, origin.sx, origin.sy);
        ctx.drawImage(doorBloodCanvas, 0, 0, w, h);
        ctx.restore();
      }

      this._poly(ctx, iso, leafPts, null, INK, 2.8);
      const knob = isoToScreen(iso, x0 + w * 0.84 * cosA, w * 0.84 * sinA, 46);
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(knob.sx, knob.sy, 4.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (facing < -0.02) {
      this._poly(ctx, iso, leafPts, '#5e1714', INK, 2.8);
    }
  }

  // ---- Depth-Sorted 3D Furniture & Hazards ----
  getDepthRenderables(layout, time) {
    const { iso, statue, cannon, lathe, walnutBin, vats, candles, drum } = layout;
    const jz = statue.jawOpenZ + (statue.jawClosedZ - statue.jawOpenZ) * this.statueJawClosed;

    const list = [
      { x0: statue.x0 - 4, x1: statue.x1 + 4, y0: 0, y1: statue.y1, z0: 0, z1: 210, draw: (ctx) => this._drawStatue(ctx, iso, statue, time) },
      { x0: statue.jawX0, x1: statue.jawX1, y0: statue.jawY0, y1: statue.jawY1, z0: jz - 24, z1: jz + statue.jawH, draw: (ctx) => this._drawStatueJaw(ctx, iso, statue, jz) },
      { x0: cannon.x0, x1: cannon.x1, y0: cannon.y0, y1: cannon.y1, z0: 0, z1: 66, draw: (ctx) => this._drawCannon(ctx, iso, cannon, time) },
      { x0: lathe.x0, x1: lathe.x1, y0: lathe.y0, y1: lathe.y1, z0: 0, z1: 86, draw: (ctx) => this._drawLathe(ctx, iso, lathe, time) },
      { x0: drum.x - drum.r, x1: drum.x + drum.r, y0: drum.y - drum.r, y1: drum.y + drum.r, z0: 0, z1: drum.topZ, draw: (ctx) => this._drawDrum(ctx, iso, drum, time) },
    ];

    for (const c of candles) {
      list.push({ x0: c.x - 14, x1: c.x + 14, y0: c.y - 8, y1: c.y + 8, z0: 0, z1: c.flameZ + 14, draw: (ctx) => this._drawCandelabra(ctx, iso, c, time) });
    }

    const pushBasin = (b, rim, back, frontLeft, frontRight) => {
      list.push(
        { x0: b.x0, x1: b.x1 - rim, y0: b.y0, y1: b.y1 - rim, z0: 0, z1: b.fillTop, draw: back },
        { x0: b.x0, x1: b.x1 - rim, y0: b.y1 - rim, y1: b.y1, z0: 0, z1: b.topZ + 14, draw: frontLeft },
        { x0: b.x1 - rim, x1: b.x1, y0: b.y0, y1: b.y1, z0: 0, z1: b.topZ + 14, draw: frontRight },
      );
    };

    pushBasin(
      { ...walnutBin, fillTop: walnutBin.fillZ },
      BIN_RIM,
      (ctx) => this._drawWalnutBinBack(ctx, iso, walnutBin, time),
      (ctx) => {
        this._drawBasinFrontFace(ctx, iso, walnutBin, BIN_WOOD, 'left', 2.4);
        this._drawFaceLabel(ctx, iso, walnutBin.centerX - 4, walnutBin.y1 + 1, 20, 'WALNUTS', 58, '#6b3f1c');
      },
      (ctx) => {
        this._drawBasinFrontFace(ctx, iso, walnutBin, BIN_WOOD, 'right', 2.4);
        this._drawBasinFrontRim(ctx, iso, walnutBin, BIN_RIM, BIN_WOOD, 2.4);
      },
    );

    for (const vat of vats) {
      pushBasin(
        { ...vat, fillTop: vat.paintZ },
        VAT_RIM,
        (ctx) => this._drawPaintVatBack(ctx, iso, vat, time),
        (ctx) => {
          this._drawBasinFrontFace(ctx, iso, vat, VAT_STEEL, 'left', 2.2);
          // Colour swatch drip on the front so you can tell the vats apart at a glance
          this._poly(ctx, iso, [[vat.x0 + 11, vat.y1 + 0.5, vat.topZ], [vat.x1 - 11, vat.y1 + 0.5, vat.topZ], [vat.x1 - 11, vat.y1 + 0.5, 20], [vat.centerX, vat.y1 + 0.5, 12], [vat.x0 + 11, vat.y1 + 0.5, 20]], vat.color, INK, 1.6);
        },
        (ctx) => {
          this._drawBasinFrontFace(ctx, iso, vat, VAT_STEEL, 'right', 2.2);
          this._poly(ctx, iso, [[vat.x1 + 0.5, vat.y0 + 12, vat.topZ], [vat.x1 + 0.5, vat.y1 - 12, vat.topZ], [vat.x1 + 0.5, vat.y1 - 12, 20], [vat.x1 + 0.5, vat.centerY, 12], [vat.x1 + 0.5, vat.y0 + 12, 20]], vat.color, INK, 1.6);
          this._drawBasinFrontRim(ctx, iso, vat, VAT_RIM, VAT_STEEL, 2.2);
        },
      );
    }
    return list;
  }

  // Small rounded name plate lying on a +Y facing side of a prop
  _drawFaceLabel(ctx, iso, x, y, z, text, width, color) {
    const pl = isoToScreen(iso, x, y, z);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.roundRect(-width / 2, -8, width, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.font = '700 9px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0.5);
    ctx.restore();
  }

  _drawStatue(ctx, iso, st, time) {
    const { x0, x1 } = st;
    const cx = st.centerX;
    const red = { top: '#e0564a', left: '#cf3a30', right: '#a82a22' };
    const black = { top: '#3a3c48', left: '#24252e', right: '#191a21' };
    const white = { top: '#fffaf0', left: '#f1e9d6', right: '#d9cfb8' };
    const skin = { top: '#fbd9b8', left: '#f3c9a2', right: '#d9a57a' };
    const stone = { top: '#d9d2c2', left: '#b3ab99', right: '#989080' };
    const shake = this.statueChomp > 0.3 ? Math.sin(time * 70) * 1.6 : 0;

    ctx.save();
    this._poly(ctx, iso, [[x0 + 4, 4, 0], [x1 + 6, 4, 0], [x1 + 6, st.y1 + 8, 0], [x0 + 4, st.y1 + 8, 0]], 'rgba(20, 12, 10, 0.26)', null, 0);
    // Stone plinth with a brass name plate
    this._isoBox(ctx, iso, x0, 0, 0, x1, st.y1, 26, stone, 2.6);
    this._drawFaceLabel(ctx, iso, cx, st.y1 + 1, 13, 'THE COLONEL', 78, '#3a3c48');

    ctx.translate(shake, 0);
    // Boots, white trousers
    for (const [bx0, bx1] of [[212, 240], [252, 280]]) {
      this._isoBox(ctx, iso, bx0, 8, 26, bx1, 50, 56, black, 2.2);
      this._isoBox(ctx, iso, bx0 + 2, 10, 56, bx1 - 2, 48, 84, white, 2.2);
    }
    // Far arm, coat, near arm
    this._isoBox(ctx, iso, x0 - 2, 16, 88, x0 + 12, 44, 128, red, 2.2);
    this._isoBox(ctx, iso, x0 + 10, 6, 84, x1 - 10, 54, 126, red, 2.6);
    // Coat front (the +Y face): belt, cross-belts and brass buttons
    const F = (x, z) => [x, 54.5, z];
    this._poly(ctx, iso, [F(x0 + 10, 84), F(x1 - 10, 84), F(x1 - 10, 92), F(x0 + 10, 92)], '#24252e', INK, 1.6);
    ctx.save();
    ctx.beginPath();
    this._tracePoly(ctx, iso, [F(x0 + 10, 92), F(x1 - 10, 92), F(x1 - 10, 126), F(x0 + 10, 126)]);
    ctx.clip();
    for (const [a, b] of [[x0 + 10, x1 - 10], [x1 - 10, x0 + 10]]) {
      const p0 = isoToScreen(iso, a, 54.5, 126), p1 = isoToScreen(iso, b, 54.5, 92);
      ctx.strokeStyle = '#f1e9d6'; ctx.lineWidth = 7; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy); ctx.stroke();
    }
    ctx.restore();
    const buckle = isoToScreen(iso, cx, 55, 88);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(buckle.sx - 6, buckle.sy - 5, 12, 10, 2); ctx.fill(); ctx.stroke();
    this._isoBox(ctx, iso, x1 - 12, 16, 88, x1 + 2, 44, 128, red, 2.2);
    // Fringed gold epaulettes
    for (const ex of [x0 + 2, x1 - 20]) {
      this._isoBox(ctx, iso, ex, 14, 126, ex + 18, 46, 132, { top: '#ffd866', left: '#f4c542', right: '#c99a22' }, 1.8);
    }

    // Dark mouth cavity under the head
    this._poly(ctx, iso, [[st.jawX0 - 2, 58, 126], [st.jawX1 + 2, 58, 126], [st.jawX1 + 2, 58, st.headZ], [st.jawX0 - 2, 58, st.headZ]], '#3d1410', INK, 2);

    // Head block with hair, eyes, moustache and the upper row of teeth
    this._isoBox(ctx, iso, 207, 20, st.headZ + 2, 220, 46, 166, white, 2);
    this._isoBox(ctx, iso, 214, 8, st.headZ, 278, 58, 178, skin, 2.6);
    this._isoBox(ctx, iso, 272, 20, st.headZ + 2, 285, 46, 166, white, 2);
    const H = (x, z) => [x, 58.5, z];
    this._poly(ctx, iso, [H(st.jawX0 + 2, st.headZ), H(st.jawX1 - 2, st.headZ), H(st.jawX1 - 2, st.headZ + 8), H(st.jawX0 + 2, st.headZ + 8)], '#fffaf0', INK, 1.6);
    for (const tx of [235, 246, 257]) {
      const t0 = isoToScreen(iso, tx, 58.5, st.headZ), t1 = isoToScreen(iso, tx, 58.5, st.headZ + 8);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(t0.sx, t0.sy); ctx.lineTo(t1.sx, t1.sy); ctx.stroke();
    }
    const face = (x, z) => isoToScreen(iso, x, 58.5, z);
    // Moustache
    ctx.fillStyle = INK;
    for (const [mx, rot] of [[236, 0.5], [256, 0.9]]) {
      const m = face(mx, 152);
      ctx.beginPath(); ctx.ellipse(m.sx, m.sy, 8.5, 3, rot - 0.2, 0, Math.PI * 2); ctx.fill();
    }
    const nose = face(cx, 156);
    ctx.fillStyle = '#d9a57a'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(nose.sx, nose.sy, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Eyes follow the chomp: wide when the jaw slams
    const wide = this.statueChomp > 0 ? 1.25 : 1;
    for (const ex of [233, 259]) {
      const e = face(ex, 166);
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(e.sx, e.sy, 5 * wide, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(e.sx - 0.6, e.sy + 1.2, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (const [bx0, bx1, z0b, z1b] of [[226, 240, 175, 171], [252, 266, 171, 175]]) {
      const b0 = face(bx0, z0b), b1 = face(bx1, z1b);
      ctx.beginPath(); ctx.moveTo(b0.sx, b0.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
    }

    // Tall shako: brim, crown, gold band and plume
    this._isoBox(ctx, iso, 210, 6, 178, 282, 62, 182, black, 2);
    this._isoBox(ctx, iso, 218, 12, 182, 274, 54, 206, black, 2.4);
    this._poly(ctx, iso, [[218, 54.5, 186], [274, 54.5, 186], [274, 54.5, 192], [218, 54.5, 192]], '#f4c542', INK, 1.5);
    this._poly(ctx, iso, [[274.5, 12, 186], [274.5, 54, 186], [274.5, 54, 192], [274.5, 12, 192]], '#c99a22', INK, 1.5);
    const plume = isoToScreen(iso, cx, 33, 212);
    ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(plume.sx, plume.sy, 8, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawStatueJaw(ctx, iso, st, jz) {
    const skin = { top: '#fffaf0', left: '#e9b98f', right: '#c9956a' };
    ctx.save();
    // Long white beard hanging off the jaw
    this._poly(ctx, iso, [
      [st.jawX0, st.jawY1 + 0.5, jz + 2], [st.jawX1, st.jawY1 + 0.5, jz + 2],
      [st.jawX1 - 6, st.jawY1 + 0.5, jz - 14], [st.mouthX, st.jawY1 + 0.5, jz - 24], [st.jawX0 + 6, st.jawY1 + 0.5, jz - 14],
    ], '#fffaf0', INK, 2);
    // Jaw tray: lower teeth are the pale top
    this._isoBox(ctx, iso, st.jawX0, st.jawY0, jz, st.jawX1, st.jawY1, jz + st.jawH, skin, 2.4);
    for (const tx of [235, 246, 257]) {
      const t0 = isoToScreen(iso, tx, st.jawY0, jz + st.jawH), t1 = isoToScreen(iso, tx, st.jawY1, jz + st.jawH);
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.5)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(t0.sx, t0.sy); ctx.lineTo(t1.sx, t1.sy); ctx.stroke();
    }
    ctx.restore();
  }

  // Convex outline of a set of screen points (used for round barrels and tapered tubes)
  _hull(pts) {
    const p = pts.slice().sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const cross = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
    const lower = [];
    for (const q of p) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
      lower.push(q);
    }
    const upper = [];
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
      upper.push(q);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  // World point on a tube: `a` runs along the axis, `off` is sideways from the fixed coordinate.
  // `axis` is 'x', 'y', or a frame object { w(a, off) -> {x, y} } for tubes at any angle.
  _axisPt(iso, axis, fixed, a, off, z) {
    if (typeof axis === 'object') {
      const w = axis.w(a, fixed + off);
      return isoToScreen(iso, w.x, w.y, z);
    }
    return axis === 'x' ? isoToScreen(iso, a, fixed + off, z) : isoToScreen(iso, fixed + off, a, z);
  }

  // Upright block with any four-cornered footprint: draws the sides that face the viewer, then the top
  _drawPrism(ctx, iso, corners, z0, z1, colors, lw = 2.4) {
    const mx = corners.reduce((t, c) => t + c.x, 0) / corners.length;
    const my = corners.reduce((t, c) => t + c.y, 0) / corners.length;
    for (let i = 0; i < corners.length; i++) {
      const p = corners[i], q = corners[(i + 1) % corners.length];
      const nx = (p.x + q.x) * 0.5 - mx;
      const ny = (p.y + q.y) * 0.5 - my;
      if (nx + ny <= 0.01) continue;
      this._poly(ctx, iso, [[p.x, p.y, z0], [q.x, q.y, z0], [q.x, q.y, z1], [p.x, p.y, z1]], nx > ny ? colors.right : colors.left, INK, lw);
    }
    this._poly(ctx, iso, corners.map((c) => [c.x, c.y, z1]), colors.top, INK, lw);
  }

  // Round (optionally tapered) tube along the X or Y axis, from (a0, z0, radius r0) to (a1, z1, radius r1)
  _drawTube(ctx, iso, axis, fixed, a0, z0, r0, a1, z1, r1, fill, lw = 2.4) {
    const pts = [];
    for (const [a, z, r] of [[a0, z0, r0], [a1, z1, r1]]) {
      for (let k = 0; k < 20; k++) {
        const ang = (k / 20) * Math.PI * 2;
        const sp = this._axisPt(iso, axis, fixed, a, Math.cos(ang) * r, z + Math.sin(ang) * r);
        pts.push([sp.sx, sp.sy]);
      }
    }
    const hull = this._hull(pts);
    ctx.beginPath();
    hull.forEach((q, i) => (i === 0 ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1])));
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (lw > 0) { ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  }

  // Flat disc across the axis (the end of a tube, or a wheel) at axis position `a`
  _drawDisc(ctx, iso, axis, fixed, a, z, r, fill, lw = 2) {
    ctx.beginPath();
    for (let k = 0; k <= 28; k++) {
      const ang = (k / 28) * Math.PI * 2;
      const sp = this._axisPt(iso, axis, fixed, a, Math.cos(ang) * r, z + Math.sin(ang) * r);
      if (k === 0) ctx.moveTo(sp.sx, sp.sy); else ctx.lineTo(sp.sx, sp.sy);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw > 0) { ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  }

  // Field gun on a wooden carriage, drawn in the cannon's own angled frame: tapered round iron
  // barrel raised a few degrees, slim brass bands, flared muzzle, big spoked wheels and a
  // trail resting on the floor behind.
  _drawCannon(ctx, iso, cn, time) {
    // Kicks back hard, then rolls forward again
    const recoil = this.cannonRecoil > 0 ? Math.pow(this.cannonRecoil / 0.55, 1.6) * 20 : 0;
    const W = (a, side = 0) => this._cw(cn, a, side);
    const S = (a, side, z) => { const w = W(a, side); return isoToScreen(iso, w.x, w.y, z); };
    const P = (a, side, z) => { const w = W(a, side); return [w.x, w.y, z]; };
    const barrel = { w: (a, off) => W(a, off) };                       // tube along the barrel
    const aBreech = cn.a0 + 2 - recoil;
    const aMuzzle = cn.a1 - recoil;
    const zBreech = 43;
    const zMuzzle = 51;
    const at = (u) => [aBreech + (aMuzzle - aBreech) * u, zBreech + (zMuzzle - zBreech) * u];
    const wood = { top: '#b0713c', left: '#8f5629', right: '#784620' };
    const axleA = cn.a0 + 38 - recoil * 0.5;
    const wheelR = 25;

    ctx.save();
    this._poly(ctx, iso, [P(cn.a0 - 14, -28, 0), P(cn.a1 + 8, -28, 0), P(cn.a1 + 8, 34, 0), P(cn.a0 - 14, 34, 0)], 'rgba(20, 12, 10, 0.26)', null, 0);

    // Spoked wheel standing upright beside the carriage, in line with the barrel
    const wheel = (side) => {
      const rim = { w: (a, off) => W(axleA + off, a) };               // disc whose face points sideways
      this._drawDisc(ctx, iso, rim, 0, side, wheelR, wheelR, '#6b4526', 2.6);
      this._drawDisc(ctx, iso, rim, 0, side, wheelR, wheelR - 5, '#d9a66a', 1.8);
      const spin = recoil * 0.06;
      ctx.strokeStyle = '#6b4526'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI + spin;
        const p0 = S(axleA + Math.cos(a) * (wheelR - 5), side, wheelR + Math.sin(a) * (wheelR - 5));
        const p1 = S(axleA - Math.cos(a) * (wheelR - 5), side, wheelR - Math.sin(a) * (wheelR - 5));
        ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy); ctx.stroke();
      }
      this._drawDisc(ctx, iso, rim, 0, side, wheelR, 5, '#f4c542', 1.8);
    };

    // Far wheel, trail sloping down to the floor behind, carriage block
    wheel(-24);
    this._poly(ctx, iso, [P(cn.a0 - 16, -7, 0), P(cn.a0 - 16, 7, 0), P(axleA - 4, 7, 26), P(axleA - 4, -7, 26)], wood.top, INK, 2.2);
    this._poly(ctx, iso, [P(cn.a0 - 16, 7, 0), P(axleA - 4, 7, 26), P(axleA - 4, 7, 16), P(cn.a0 - 12, 7, 0)], wood.left, INK, 2.2);
    this._drawPrism(ctx, iso, [W(axleA - 14, -18), W(axleA + 16, -18), W(axleA + 16, 18), W(axleA - 14, 18)], 18, 36, wood, 2.4);

    // Barrel, built back to front so each piece overlaps the one behind it: cascabel knob,
    // breech, slim brass bands, tapered chase and a flared muzzle with a brass lip.
    // A packed barrel bulges in the middle, and strains as the fuse burns down.
    const packed = this.cannonLoad ? this.cannonLoad.items.length : 0;
    const strain = this.cannonLoad && this.cannonLoad.lit ? Math.sin(time * 60) * 0.8 : 0;
    const bulge = packed > 1 ? Math.min(7.5, (packed - 1) * 1.7) + strain : 0;
    const rad = (u) => 15 - 3 * u + bulge * Math.sin(Math.PI * Math.min(1, u / 0.9));
    const tube = (u0, u1, pad0, pad1, fill, lw) => {
      const [a0t, z0t] = at(u0), [a1t, z1t] = at(u1);
      this._drawTube(ctx, iso, barrel, 0, a0t, z0t, rad(u0) + pad0, a1t, z1t, rad(u1) + pad1, fill, lw);
    };
    const IRON = '#454b57';
    const [aa, za] = at(0);
    this._drawTube(ctx, iso, barrel, 0, aa - 9, za - 1, 5, aa, za, 6.5, '#2e333c', 2);
    tube(0, 0.14, 0, 0, IRON, 2.4);
    tube(0.14, 0.18, 1.1, 1.1, '#f4c542', 1.5);
    tube(0.18, 0.35, 0, 0, IRON, 2.4);
    tube(0.35, 0.52, 0, 0, IRON, 2.4);
    tube(0.52, 0.56, 1.1, 1.1, '#f4c542', 1.5);
    tube(0.56, 0.72, 0, 0, IRON, 2.4);
    tube(0.72, 0.88, 0, 0, IRON, 2.4);
    tube(0.88, 0.97, 0.4, 3, IRON, 2.4);
    tube(0.97, 1, 3.6, 3.6, '#f4c542', 1.5);
    // Soft highlight along the top of the barrel
    const [ah0, zh0] = at(0.22), [ah1, zh1] = at(0.82);
    const h0 = S(ah0, -4, zh0 + rad(0.22) - 2.5), h1 = S(ah1, -3, zh1 + rad(0.82) - 2.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(h0.sx, h0.sy); ctx.lineTo(h1.sx, h1.sy); ctx.stroke();
    // Muzzle face and bore
    const [ad, zd] = at(1);
    this._drawDisc(ctx, iso, barrel, 0, ad + 0.5, zd, rad(1) + 3, '#5d6470', 2.2);
    this._drawDisc(ctx, iso, barrel, 0, ad + 0.8, zd, 8.5, '#14151a', 1.8);

    // Fuse standing out of the touch-hole on top of the breech
    const f0 = S(cn.breechA - recoil, 0, zBreech + 15);
    const f1 = S(cn.breechA - 5 - recoil, 4, zBreech + 31);
    ctx.strokeStyle = INK; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(f0.sx, f0.sy); ctx.quadraticCurveTo(f0.sx + 4, f0.sy - 9, f1.sx, f1.sy); ctx.stroke();
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(f0.sx, f0.sy); ctx.quadraticCurveTo(f0.sx + 4, f0.sy - 9, f1.sx, f1.sy); ctx.stroke();
    const load = this.cannonLoad;
    if (load && load.lit) {
      ctx.fillStyle = Math.floor(time * 30) % 2 === 0 ? '#ffe066' : '#ff8c1a';
      ctx.beginPath(); ctx.arc(f1.sx, f1.sy, 5.2, 0, Math.PI * 2); ctx.fill();
    } else if (load) {
      // Loaded and waiting: a pulsing ring round the unlit fuse asks for a flame
      const pulse = 0.5 + 0.5 * Math.sin(time * 7);
      ctx.strokeStyle = `rgba(255, 224, 102, ${0.35 + pulse * 0.55})`; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(f1.sx, f1.sy, 7 + pulse * 5, 0, Math.PI * 2); ctx.stroke();
    }
    if (load && load.items.length > 1) {
      // Tally of how many are packed in
      const n = load.items.length;
      const tag = S(cn.breechA + 30, 0, zBreech + 46);
      ctx.fillStyle = n >= CANNON_CAPACITY ? '#ff5a1a' : '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(tag.sx - 15, tag.sy - 10, 30, 19, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.font = '700 12px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`×${n}`, tag.sx, tag.sy);
    }

    wheel(24);
    ctx.restore();
  }

  // Tall three-branch brass candelabra with live flames
  _drawCandelabra(ctx, iso, c, time) {
    const base = isoToScreen(iso, c.x, c.y, 0);
    const rx = 11 * Math.SQRT2 * iso.isoX;
    const ry = 11 * Math.SQRT2 * iso.isoY;
    const flare = this.candleFlare > 0 ? 1 + this.candleFlare * 0.6 : 1;

    ctx.save();
    ctx.fillStyle = 'rgba(20, 12, 10, 0.26)';
    ctx.beginPath(); ctx.ellipse(base.sx + 4, base.sy + 2, rx * 1.15, ry * 1.15, 0, 0, Math.PI * 2); ctx.fill();

    // Stepped round foot
    ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.fillStyle = '#c99a22';
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy - 2, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f4c542';
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy - 6, rx * 0.6, ry * 0.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Stem with a turned knop, then the cross arm
    const stemTop = isoToScreen(iso, c.x, c.y, 74);
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(base.sx, base.sy - 6); ctx.lineTo(stemTop.sx, stemTop.sy); ctx.stroke();
    ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(base.sx, base.sy - 6); ctx.lineTo(stemTop.sx, stemTop.sy); ctx.stroke();
    const knop = isoToScreen(iso, c.x, c.y, 40);
    ctx.fillStyle = '#ffd866'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(knop.sx, knop.sy, 6, 4.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    const arms = [[-13, 78, 15], [0, 84, 19], [13, 78, 15]];   // [x offset, cup height, candle length]
    const armL = isoToScreen(iso, c.x - 13, c.y, 74);
    const armR = isoToScreen(iso, c.x + 13, c.y, 74);
    ctx.strokeStyle = INK; ctx.lineWidth = 7.4;
    ctx.beginPath(); ctx.moveTo(armL.sx, armL.sy - 4); ctx.quadraticCurveTo(stemTop.sx, stemTop.sy + 9, armR.sx, armR.sy - 4); ctx.stroke();
    ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(armL.sx, armL.sy - 4); ctx.quadraticCurveTo(stemTop.sx, stemTop.sy + 9, armR.sx, armR.sy - 4); ctx.stroke();

    arms.forEach(([dx, cupZ, len], k) => {
      const cup = isoToScreen(iso, c.x + dx, c.y, cupZ);
      const tip = isoToScreen(iso, c.x + dx, c.y, cupZ + len);
      // Drip cup, wax candle, wick
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(cup.sx, cup.sy, 6.4, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e0';
      ctx.beginPath(); ctx.roundRect(cup.sx - 3.4, tip.sy, 6.8, cup.sy - tip.sy, 1.6); ctx.fill(); ctx.stroke();

      // Glow, then a flickering two-tone teardrop flame
      const fl = (0.9 + Math.sin(time * 13 + k * 2.1 + c.x) * 0.12) * flare;
      const sway = Math.sin(time * 9 + k * 1.7 + c.x) * 1.6;
      const glow = ctx.createRadialGradient(tip.sx, tip.sy - 8, 2, tip.sx, tip.sy - 8, 26 * fl);
      glow.addColorStop(0, 'rgba(255, 214, 110, 0.55)');
      glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(tip.sx, tip.sy - 8, 26 * fl, 0, Math.PI * 2); ctx.fill();
      const flame = (w, h, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(tip.sx - w, tip.sy - 2);
        ctx.quadraticCurveTo(tip.sx - w * 1.1, tip.sy - h * 0.55, tip.sx + sway, tip.sy - h);
        ctx.quadraticCurveTo(tip.sx + w * 1.1, tip.sy - h * 0.55, tip.sx + w, tip.sy - 2);
        ctx.quadraticCurveTo(tip.sx, tip.sy + 2, tip.sx - w, tip.sy - 2);
        ctx.closePath(); ctx.fill();
      };
      flame(4.6 * fl, 15 * fl, '#ff8c1a');
      flame(2.6 * fl, 9.5 * fl, '#ffe98a');
    });
    ctx.restore();
  }

  _drawLathe(ctx, iso, lt, time) {
    const wood = { top: '#c98e49', left: '#a36b32', right: '#8c5928' };
    const iron = { top: '#7d8794', left: '#5a6370', right: '#48505b' };
    ctx.save();
    this._poly(ctx, iso, [[lt.x0 + 4, lt.y0 + 4, 0], [lt.x1 + 5, lt.y0 + 4, 0], [lt.x1 + 5, lt.y1 + 5, 0], [lt.x0 + 4, lt.y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._isoBox(ctx, iso, lt.x0, lt.y0, 0, lt.x1, lt.y1, lt.topZ, wood, 2.6);
    this._drawFaceLabel(ctx, iso, lt.x1 + 1, lt.centerY, 24, 'LATHE', 44, '#6b3f1c');

    // Headstock, spinning blank (a half-turned soldier), tailstock
    this._isoBox(ctx, iso, lt.x0 + 22, lt.y0 + 2, lt.topZ, lt.x1 - 22, lt.spinY0 - 2, 84, iron, 2.2);
    const a = isoToScreen(iso, lt.spinX, lt.spinY0 - 2, lt.spinZ);
    const b = isoToScreen(iso, lt.spinX, lt.spinY1 + 2, lt.spinZ);
    const jit = this.latheBoost > 0 ? Math.sin(time * 80) * 1.2 : 0;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = INK; ctx.lineWidth = 25;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy + jit); ctx.lineTo(b.sx, b.sy + jit); ctx.stroke();
    ctx.strokeStyle = '#f0d5a2'; ctx.lineWidth = 20;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy + jit); ctx.lineTo(b.sx, b.sy + jit); ctx.stroke();
    // Turned grooves sliding round to read as spin
    ctx.strokeStyle = 'rgba(138, 90, 44, 0.75)'; ctx.lineWidth = 2;
    for (let k = 0; k < 5; k++) {
      const u = ((k + (this.latheSpin * 0.12) % 1) / 5);
      const gx = a.sx + (b.sx - a.sx) * u, gy = a.sy + (b.sy - a.sy) * u + jit;
      ctx.beginPath(); ctx.moveTo(gx - 3, gy - 10); ctx.lineTo(gx + 3, gy + 10); ctx.stroke();
    }
    this._isoBox(ctx, iso, lt.x0 + 22, lt.spinY1 + 2, lt.topZ, lt.x1 - 22, lt.y1 - 2, 84, iron, 2.2);
    ctx.restore();
  }

  _drawDrum(ctx, iso, dr, time) {
    const k = this.drumBoom > 0 ? this.drumBoom / 0.5 : 0;
    const squash = 1 - k * 0.1 * Math.abs(Math.sin(time * 40));
    const topZ = dr.topZ * squash;
    const rx = dr.r * Math.SQRT2 * iso.isoX;
    const ry = dr.r * Math.SQRT2 * iso.isoY;
    const base = isoToScreen(iso, dr.x, dr.y, 0);
    const top = isoToScreen(iso, dr.x, dr.y, topZ);

    ctx.save();
    ctx.fillStyle = 'rgba(20, 12, 10, 0.26)';
    ctx.beginPath(); ctx.ellipse(base.sx + 5, base.sy + 3, rx * 1.08, ry * 1.08, 0, 0, Math.PI * 2); ctx.fill();

    // Shell
    ctx.fillStyle = '#c0322c'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(top.sx - rx, top.sy);
    ctx.lineTo(base.sx - rx, base.sy);
    ctx.ellipse(base.sx, base.sy, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(top.sx + rx, top.sy);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Zig-zag tension ropes
    ctx.strokeStyle = '#fff5e0'; ctx.lineWidth = 2;
    ctx.beginPath();
    const n = 7;
    for (let i = 0; i <= n; i++) {
      const ang = Math.PI - (i / n) * Math.PI;
      const ex = Math.cos(ang) * rx, ey = Math.sin(ang) * ry;
      const px = (i % 2 === 0 ? top.sx : base.sx) + ex;
      const py = (i % 2 === 0 ? top.sy + 5 : base.sy - 5) + ey;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Brass hoops and the skin
    ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy - 2.5, rx, ry, 0, 0, Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(top.sx, top.sy + 2.5, rx, ry, 0, 0, Math.PI); ctx.stroke();
    ctx.fillStyle = '#f7ecd0'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(top.sx, top.sy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(top.sx, top.sy, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2); ctx.stroke();
    if (k > 0) {
      ctx.strokeStyle = `rgba(42, 23, 16, ${0.5 * k})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(top.sx, top.sy, rx * (0.2 + (1 - k) * 0.6), ry * (0.2 + (1 - k) * 0.6), 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  _drawWalnutBinBack(ctx, iso, bin, time) {
    ctx.save();
    this._poly(ctx, iso, [[bin.x0 + 4, bin.y0 + 4, 0], [bin.x1 + 5, bin.y0 + 4, 0], [bin.x1 + 5, bin.y1 + 5, 0], [bin.x0 + 4, bin.y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._drawBasinBack(ctx, iso, bin, BIN_RIM, BIN_WOOD, 2.2);

    const jig = this.walnutRattle > 0 ? this.walnutRattle / 0.6 : 0;
    this._poly(ctx, iso, [
      [bin.x0 + BIN_RIM, bin.y0 + BIN_RIM, bin.fillZ], [bin.x1 - BIN_RIM, bin.y0 + BIN_RIM, bin.fillZ],
      [bin.x1 - BIN_RIM, bin.y1 - BIN_RIM, bin.fillZ], [bin.x0 + BIN_RIM, bin.y1 - BIN_RIM, bin.fillZ],
    ], '#7a4d28', INK, 1.6);
    // Heaped walnuts: a fixed scatter that jiggles when the bin is disturbed
    const w = bin.x1 - bin.x0 - BIN_RIM * 2 - 12;
    const d = bin.y1 - bin.y0 - BIN_RIM * 2 - 12;
    for (let i = 0; i < 22; i++) {
      const u = (i * 0.618034) % 1;
      const v = (i * 0.381966 + 0.13) % 1;
      const hop = jig > 0 ? Math.abs(Math.sin(time * 26 + i * 1.7)) * 5 * jig : 0;
      const p = isoToScreen(iso, bin.x0 + BIN_RIM + 6 + u * w, bin.y0 + BIN_RIM + 6 + v * d, bin.fillZ + 3 + (i % 3) * 1.5 + hop);
      ctx.fillStyle = i % 2 === 0 ? '#b98350' : '#a5703f'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 5.6, 4.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.sx, p.sy - 4.4); ctx.lineTo(p.sx, p.sy + 4.4); ctx.stroke();
    }
    ctx.restore();
  }

  _drawPaintVatBack(ctx, iso, vat, time) {
    ctx.save();
    this._poly(ctx, iso, [[vat.x0 + 4, vat.y0 + 4, 0], [vat.x1 + 5, vat.y0 + 4, 0], [vat.x1 + 5, vat.y1 + 5, 0], [vat.x0 + 4, vat.y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._drawBasinBack(ctx, iso, vat, VAT_RIM, VAT_STEEL, 2.2);
    const splash = this.paintSplash[vat.id] || 0;
    const pz = vat.paintZ + (splash > 0 ? Math.sin(time * 28) * 3 * splash : 0);
    this._poly(ctx, iso, [
      [vat.x0 + VAT_RIM, vat.y0 + VAT_RIM, pz], [vat.x1 - VAT_RIM, vat.y0 + VAT_RIM, pz],
      [vat.x1 - VAT_RIM, vat.y1 - VAT_RIM, pz], [vat.x0 + VAT_RIM, vat.y1 - VAT_RIM, pz],
    ], vat.color, INK, 1.6);
    // Glossy streak across the wet paint
    const g0 = isoToScreen(iso, vat.x0 + 14, vat.centerY - 4, pz);
    const g1 = isoToScreen(iso, vat.x0 + 30, vat.centerY - 4, pz);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(g0.sx, g0.sy); ctx.lineTo(g1.sx, g1.sy); ctx.stroke();
    ctx.restore();
  }
}
