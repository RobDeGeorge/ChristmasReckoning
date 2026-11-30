// Storybook 2.5D Isometric Sleigh Hangar diorama extending BaseIsoScene:
// Santa's sleigh sits on a launch rail that runs the length of the hangar and off a ramp at the
// open end, with a rocket booster strapped to its back. Buckle bodies into the seats, hit the
// big red LAUNCH button and the whole lot is fired off into the night. Along the Back-Left wall
// a conveyor feeds the Wrap-O-Matic, which gift-wraps whatever rides in and flings it at the
// sleigh. A de-icing gantry, a tank of magic dust and a snowman ground crew fill the floor.

import { GRAVITY, clamp, isoToScreen, setPointVel3D } from '../physics.js';
import { BaseIsoScene, INK } from './baseScene.js';
import { Elf } from '../actors/elf.js';
import { Snowman } from '../actors/snowman.js';
import { pick, rand } from '../actors/ragdoll.js';

const MAX_HANGAR_ACTORS = 16;
const SLEIGH_CAPACITY = 4;      // seats in the sleigh
const COUNTDOWN_SECONDS = 1.8;
const FLOAT_SECONDS = 5.5;      // how long a dunk in the magic dust keeps a body rising
const TANK_RIM = 7;
const TANK_COL = { top: '#9a88cf', left: '#6a55a8', right: '#584594', innerLeft: '#4b3a80', innerRight: '#3f306e' };
const STEEL = { top: '#c9d2dc', left: '#8d99a8', right: '#75818f' };
const HAZARD = { top: '#ffd84a', left: '#e6b422', right: '#c7971a' };
const SLEIGH_RED = { top: '#e0564a', left: '#cf3a30', right: '#a82a22' };
const GIFT_COLOURS = [['#d9382e', '#f4c542'], ['#2f8a48', '#fff5e0'], ['#2f62bd', '#f4c542']];

export class HangarScene extends BaseIsoScene {
  constructor() {
    super({
      id: 'hangar',
      name: 'Sleigh Hangar',
      shortName: 'Hangar',
      plaqueTitle: 'HANGAR INCIDENTS',
      hintText: 'psst… you can pick up the ground crew',
      spawnLabel: 'More Crew',
      musicTheme: 'hangar',
    });

    this.windows = [
      {
        id: 'left', wall: 'left', a0: 388, a1: 500, z0: 96, z1: 182, hasMoon: true, broken: false,
        repairStand: { x: 92, y: 444, face: Math.PI, wp: { x: 6, y: 444, z: 122 } },
      },
    ];

    // Sleigh: 'parked' | 'countdown' | 'boost' | 'flight' | 'gone' | 'lowering'
    this.sleighState = 'parked';
    this.sleighX = 84;           // rear of the sleigh along the rail
    this.sleighZ = 0;
    this.sleighV = 0;
    this.sleighVz = 0;
    this.sleighT = 0;
    this.countTick = 0;
    this.sleighLoad = null;      // { items: [{ actor, pts, wholeBody, species, hat }], wait, nag } while anyone is aboard
    this.sleighLaunches = 0;
    this.sleighBodiesLaunched = 0;
    this.buttonPress = 0;
    this.buttonCooldown = 0;
    this.buttonDwell = 0;
    this.pilotFlare = 0;

    // Other live hazard animation states
    this.beltPhase = 0;
    this.wrapFlash = 0;
    this.wrapCount = 0;
    this.deiceSpray = 0;
    this.deiceSprays = 0;
    this.dustPuff = 0;
    this.dustDunks = 0;
    this._actors = [];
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

  getLayout(worldW, worldH, opts = {}) {
    const base = this.computeBaseLayout(worldW, worldH, opts);

    // Arched door toward the far end of the Back-Right wall (y = 0), clear of the parked sleigh
    const door = { x0: 300, x1: 388, y: 0, h: 98, spawnX: 344, spawnY: 46, shape: 'arch' };

    // HAZARD 1: the sleigh on its launch rail. `parkX` is where its rear sits when parked;
    // everything else about the sleigh is measured forward from the rear (see _sleighParts()).
    const sleigh = {
      parkX: 84, len: 120, y0: 122, y1: 178, cy: 150,
      seatA0: 36, seatA1: 92, seatZ: 40, rocketZ: 50, nozzleA: -34,
      // Parked positions, for the pointer and the smoke test
      seatX: 148, seatY: 150, seatTopZ: 54,
      pilot: { x: 48, y: 150, z: 50, r: 13 },
      capacity: SLEIGH_CAPACITY,
    };
    const rail = { x0: 40, x1: 436, y0: 130, y1: 170 };
    const ramp = { x0: 436, x1: 520, y0: 122, y1: 178, topZ: 42 };

    // The big red button that starts the countdown
    const launchConsole = { x: 236, y: 268, half: 18, topZ: 34, buttonZ: 40 };

    // HAZARD 2: present conveyor along the Back-Left wall, feeding the Wrap-O-Matic
    const conveyor = { x0: 16, x1: 62, y0: 300, y1: 492, topZ: 30, speed: 62, centerX: 39 };
    const wrapper = {
      x0: 8, x1: 72, y0: 236, y1: 300, topZ: 84,
      mouthX0: 20, mouthX1: 58, mouthZ0: 30, mouthZ1: 66,
      chuteX: 80, chuteY: 268, chuteZ: 52,
    };

    // HAZARD 3: de-icing gantry. Its nozzle hangs over a drain and sprays whatever is under it.
    const deicer = { mastX: 236, mastY: 446, x: 168, y: 446, r: 30, nozzleZ: 108, topZ: 120 };

    // HAZARD 4: open tank of magic dust, with its hand pump behind
    const dustTank = {
      x0: 410, x1: 480, y0: 412, y1: 482,
      floorZ: 10, dustZ: 30, topZ: 40,
      centerX: 445, centerY: 447,
    };
    const pump = { x0: 426, x1: 464, y0: 388, y1: 410, topZ: 66 };
    const toolChest = { x0: 196, x1: 250, y0: 8, y1: 40, topZ: 46 };

    // Where the ground crew stand about, and where they line up to wave the sleigh off
    const crewPosts = [
      { x: 150, y: 226 }, { x: 320, y: 214 }, { x: 300, y: 92 }, { x: 160, y: 92 },
      { x: 290, y: 400 }, { x: 130, y: 390 }, { x: 440, y: 236 },
    ];
    const marshalSpots = [0, 1, 2, 3, 4, 5].map((k) => ({ x: 250 + k * 36, y: 206 }));

    const obstacles = [
      { id: 'sleigh', kind: 'rect', x0: sleigh.parkX - 40, x1: sleigh.parkX + sleigh.len + 4, y0: sleigh.y0 - 2, y1: sleigh.y1 + 2 },
      { id: 'ramp', kind: 'rect', x0: ramp.x0 - 4, x1: ramp.x1, y0: ramp.y0 - 2, y1: ramp.y1 + 2 },
      { id: 'console', kind: 'circle', x: launchConsole.x, y: launchConsole.y, r: launchConsole.half + 4 },
      { id: 'conveyor', kind: 'rect', x0: wrapper.x0, x1: wrapper.x1, y0: wrapper.y0, y1: conveyor.y1 },
      { id: 'deicer', kind: 'circle', x: deicer.mastX, y: deicer.mastY, r: 16 },
      { id: 'dustTank', kind: 'rect', x0: dustTank.x0, x1: dustTank.x1, y0: pump.y0, y1: dustTank.y1 },
      { id: 'toolChest', kind: 'rect', x0: toolChest.x0, x1: toolChest.x1, y0: 0, y1: toolChest.y1 },
    ];

    const stations = [
      { id: 'sleigh_tune', x: 150, y: 204, face: -Math.PI * 0.5, kind: 'tune_press', tools: ['wrench', 'hammer'], workPoint: { x: 150, y: 178, z: 36 }, weight: 2.1, nextChain: 'deliver' },
      { id: 'belt_pack', x: 88, y: 400, face: Math.PI, kind: 'pack_crate', tools: ['gift', 'hammer'], workPoint: { x: 62, y: 400, z: 40 }, weight: 1.9, isDelivery: true },
      { id: 'console_check', x: 236, y: 304, face: -Math.PI * 0.5, kind: 'check_list', tools: ['list'], workPoint: { x: 236, y: 286, z: 30 }, weight: 1.0 },
      { id: 'dust_mix', x: 388, y: 448, face: 0, kind: 'hammer_train', tools: ['brush'], workPoint: { x: 412, y: 448, z: 42 }, weight: 1.4, nextChain: 'deliver' },
      { id: 'chest_tools', x: 223, y: 62, face: -Math.PI * 0.5, kind: 'hammer_bench', tools: ['wrench', 'hammer'], workPoint: { x: 223, y: 40, z: 48 }, weight: 1.5, nextChain: 'deliver' },
      { id: 'door_list', x: 344, y: 66, face: -Math.PI * 0.5, kind: 'check_list', tools: ['list'], workPoint: { x: 344, y: 18, z: 54 }, weight: 0.8 },
    ];

    const hidingSpots = [
      { id: 'hide_chest', x: 272, y: 34, coverX: 223, coverY: 24, peekFace: 1.2 },
      { id: 'hide_wrapper', x: 96, y: 262, coverX: 40, coverY: 268, peekFace: 0.5 },
      { id: 'hide_tank', x: 388, y: 482, coverX: 445, coverY: 447, peekFace: -2.4 },
      { id: 'hide_console', x: 236, y: 310, coverX: 236, coverY: 268, peekFace: 1.57 },
    ];

    return {
      ...base,
      door,
      sleigh,
      rail,
      ramp,
      launchConsole,
      conveyor,
      wrapper,
      deicer,
      dustTank,
      pump,
      toolChest,
      crewPosts,
      marshalSpots,
      windows: this.windows,
      obstacles,
      stations,
      hidingSpots,
    };
  }

  // Height of the launch ramp under rail position x
  _rampZ(ramp, x) {
    return clamp((x - ramp.x0) / (ramp.x1 - ramp.x0), 0, 1) * ramp.topZ;
  }

  // True while the sleigh is on the rail and solid
  get sleighOnRail() {
    return this.sleighState === 'parked' || this.sleighState === 'countdown' || this.sleighState === 'boost';
  }

  getGrabHoverZ(mx, my, layout) {
    const { iso, sleigh, launchConsole, conveyor, deicer, dustTank, windows } = layout;
    const near = (x, y, z, r) => {
      const s = isoToScreen(iso, x, y, z);
      return Math.hypot(mx - s.sx, my - s.sy) < r;
    };

    if (this.sleighOnRail) {
      const X = this.sleighX;
      if (near(X + sleigh.nozzleA - 2, sleigh.cy, this.sleighZ + sleigh.rocketZ, 30)) return this.sleighZ + sleigh.rocketZ;
      if (near(X + 64, sleigh.cy, this.sleighZ + sleigh.seatTopZ, 56)) return this.sleighZ + sleigh.seatTopZ;
    }
    if (near(launchConsole.x, launchConsole.y, launchConsole.buttonZ, 44)) return launchConsole.buttonZ + 8;
    for (const by of [340, 400, 460]) {
      if (near(conveyor.centerX, by, conveyor.topZ, 44)) return conveyor.topZ + 14;
    }
    if (near(deicer.x, deicer.y, 40, 50)) return 46;
    if (near(dustTank.centerX, dustTank.centerY, dustTank.dustZ, 58)) return dustTank.dustZ + 8;

    if (windows) {
      for (const win of windows) {
        const midA = (win.a0 + win.a1) * 0.5;
        const midZ = (win.z0 + win.z1) * 0.5;
        if (near(0, midA, midZ, 72)) return midZ;
      }
    }
    return 54;
  }

  // ---- The sleigh ----
  // Room for one more? `ptIndex` identifies the piece, so a part already aboard is not counted twice.
  _sleighCanTake(actor, ptIndex = 2) {
    if (this.sleighState !== 'parked' && this.sleighState !== 'countdown') return false;
    if (actor.inCannon) return false;
    const load = this.sleighLoad;
    if (!load) return true;
    if (load.items.length >= SLEIGH_CAPACITY) return false;
    return !load.items.some((it) => it.actor === actor && it.pts.includes(ptIndex));
  }

  // Dropping something over the seats buckles it in
  onReleaseGrab(actor, gr, layout, fx, audio) {
    const { iso, sleigh } = layout;
    if (!this._sleighCanTake(actor, gr.i)) return false;
    const seat = isoToScreen(iso, this.sleighX + 64, sleigh.cy, this.sleighZ + sleigh.seatTopZ);
    if (Math.hypot(gr.lastScrX - seat.sx, gr.lastScrY - seat.sy) < 46) {
      this._boardSleigh(actor, gr.i, layout, fx, audio);
      return true;
    }
    return false;
  }

  // Passengers sit tight until the button is pressed. Each new arrival resets the wait.
  _boardSleigh(actor, ptIndex, layout, fx, audio) {
    const { iso, sleigh } = layout;
    const piece = actor._pieceOf(ptIndex);
    const wholeBody = piece.has(2);
    if (wholeBody) {
      if (actor.state !== 'rag') actor.toRag(0, 0, 0);
      actor.inCannon = true;       // same "tucked away inside a prop" switch the toy cannon uses
      actor.floatT = 0;
    }
    if (!this.sleighLoad) this.sleighLoad = { items: [], wait: 12, nag: 1.6 };
    const load = this.sleighLoad;
    load.items.push({
      actor, pts: [...piece], wholeBody,
      species: actor.species,
      hat: actor.palette && (actor.palette.hat || actor.palette.scarf),
    });
    load.wait = 12;
    const n = load.items.length;

    audio.playPressArm();
    audio.playCraftClink();
    const scr = isoToScreen(iso, this.sleighX + 64, sleigh.cy, this.sleighZ + 86);
    const word = n >= SLEIGH_CAPACITY ? `FULL SLEIGH ×${n}!` : (n === 1 ? 'BUCKLED IN! HIT LAUNCH!' : `ALL ABOARD ×${n}!`);
    fx.addImpactPopup(scr.sx, scr.sy - 12, word, n >= 3 ? '#ff8c1a' : '#ffe066');
    if (wholeBody && actor.alive) {
      actor.fear = Math.max(actor.fear, 6);
      const lines = n === 1
        ? ['I AM NOT CLEARED TO FLY!!', 'WHERE IS SANTA?!', 'IS THERE A SEATBELT?!']
        : ['BUDGE UP!!', 'THIS SEATS ONE!!', 'I CALLED SHOTGUN!!', 'WHO IS DRIVING?!'];
      fx.addSpeechPopup(scr.sx, scr.sy - 34, pick(lines), true, null);
    }
  }

  // Nobody pressed the button: everyone climbs back out over the side.
  _unboardSleigh({ layout, fx }) {
    const { iso, sleigh } = layout;
    const { items } = this.sleighLoad;
    this.sleighLoad = null;
    items.forEach(({ actor, pts }, k) => {
      actor.inCannon = false;
      actor.ovenCooldown = 2.5;        // keeps them from tumbling straight back into the seats
      for (const pi of pts) {
        const pt = actor.p[pi];
        if (!pt || pt.pin) continue;
        pt.x = pt.px = this.sleighX + 44 + k * 16 + rand(-4, 4);
        pt.y = pt.py = sleigh.y1 + 8 + rand(0, 6);
        pt.z = pt.pz = 46 + rand(-4, 6);
        setPointVel3D(pt, rand(-50, 50), 150 + rand(0, 60), 190 + rand(0, 60));
      }
    });
    const scr = isoToScreen(iso, this.sleighX + 64, sleigh.cy, 86);
    fx.addImpactPopup(scr.sx, scr.sy - 12, 'FLIGHT CANCELLED', '#d8d2c5');
  }

  // The big red button: start the countdown and call the ground crew to the rail.
  _pressLaunch({ layout, actors, fx, audio }) {
    if (this.sleighState !== 'parked' || this.buttonCooldown > 0) return;
    const { iso, launchConsole, marshalSpots } = layout;
    this.sleighState = 'countdown';
    this.sleighT = COUNTDOWN_SECONDS;
    this.countTick = 3;
    this.buttonPress = 0.4;
    this.buttonCooldown = 1.0;
    this.buttonDwell = 0;
    audio.playPressArm();
    audio.playBeep(660);
    const scr = isoToScreen(iso, launchConsole.x, launchConsole.y, launchConsole.buttonZ + 34);
    fx.addImpactPopup(scr.sx, scr.sy - 12, '3…', '#ffe066');

    const crew = (actors || []).filter((a) => a.species === 'snowman' && a.alive && a.state !== 'rag');
    crew.forEach((s, k) => {
      const spot = marshalSpots[k % marshalSpots.length];
      s.marshal(spot.x, spot.y, COUNTDOWN_SECONDS + 2.6, iso, fx);
    });
  }

  // Booster lights: the sleigh leaves, flattening whatever is on the rail ahead of it.
  _igniteBooster({ layout, fx, audio, scares, raiseThreat }) {
    const { iso, sleigh } = layout;
    this.sleighState = 'boost';
    this.sleighV = 40;
    audio.playBeep(990);
    audio.playRocketRoar();
    audio.playChimneyBlast();
    fx.addShake(16);
    const nozX = this.sleighX + sleigh.nozzleA;
    fx.emitFlame3D(nozX - 8, sleigh.cy, sleigh.rocketZ, 24);
    fx.emitSmoke3D(nozX - 20, sleigh.cy, sleigh.rocketZ, 14);
    fx.burstSparks3D(nozX, sleigh.cy, sleigh.rocketZ, 22);
    const scr = isoToScreen(iso, this.sleighX + 64, sleigh.cy, 110);
    fx.addImpactPopup(scr.sx, scr.sy - 18, pick(['LIFT-OFF!!', 'WHOOOSH!!', 'IGNITION!!']), '#ff5a1a');
    scares.push({ x: this.sleighX, y: sleigh.cy, t: 2.6 });
    scares.push({ x: 330, y: sleigh.cy, t: 2.2 });
    if (raiseThreat) raiseThreat(8);
  }

  // The sleigh clears the ramp. Nobody was holding on properly: every passenger is thrown
  // clear of it, out past the edge of the hangar floor.
  _liftOff({ layout, fx, audio, onActorDeath, raiseThreat }) {
    const { iso, sleigh, ramp } = layout;
    this.sleighState = 'flight';
    this.sleighVz = 320;
    this.sleighT = 0;
    this.sleighLaunches++;

    const items = this.sleighLoad ? this.sleighLoad.items : [];
    this.sleighLoad = null;
    const n = items.length;
    this.sleighBodiesLaunched += n;
    items.forEach(({ actor, pts }, k) => {
      actor.inCannon = false;
      actor.ovenCooldown = 2;
      const isBody = actor._pieceOf(2).has(pts[0]);
      const fan = n > 1 ? (k / (n - 1) - 0.5) * 2 : 0;
      const speed = this.sleighV * rand(0.55, 0.85);
      for (const pi of pts) {
        const pt = actor.p[pi];
        if (!pt || pt.pin) continue;
        pt.x = pt.px = this.sleighX + 60 + rand(-8, 14);
        pt.y = pt.py = sleigh.cy + fan * 10 + rand(-5, 5);
        pt.z = pt.pz = this.sleighZ + sleigh.seatTopZ + 6 + rand(-4, 8);
        setPointVel3D(pt, speed + rand(-110, 150), fan * 170 + rand(-90, 90), 560 + rand(-90, 220));
      }
      if (isBody) {
        actor.hurt(10, 'torso', actor.p[2], 1, 0, 0.5, iso, fx, audio, onActorDeath, { silentSplat: true, noPopup: true });
        if (actor.alive && k < 2) actor.playScreamSfx(audio, 1.45);
      }
    });

    audio.playChimneyBlast();
    fx.addShake(12 + n * 2);
    fx.burstSparks3D(ramp.x1, sleigh.cy, ramp.topZ + 10, 26);
    const scr = isoToScreen(iso, ramp.x1 - 20, sleigh.cy, ramp.topZ + 90);
    const word = n === 0 ? 'AWAY!!' : pick(['AND AWAY!!', 'HO HO HOLD ON!!', 'DASH AWAY ALL!!']);
    fx.addImpactPopup(scr.sx, scr.sy - 18, n > 1 ? `${word} ×${n}` : word, '#ff5a1a');
    if (raiseThreat) raiseThreat(6 + n * 2);
  }

  // Gift-wrap whatever piece rode into the machine, then fling it at the sleigh's seats.
  _wrap(actor, i, env, fx, audio, onDeath) {
    const { iso, wrapper, sleigh } = env.layout;
    const piece = actor._pieceOf(i);
    const whole = piece.has(2);
    actor.rollerCooldown = 1.4;
    this.wrapFlash = 0.7;
    this.wrapCount++;

    // Aim for the seats: a lob that lands after `t` seconds
    const t = 0.36;
    const tx = sleigh.parkX + 64;
    const vx = (tx - wrapper.chuteX) / t;
    const vy = (sleigh.cy - wrapper.chuteY) / t;
    const vz = 0.5 * GRAVITY * t;
    for (const pi of piece) {
      const pt = actor.p[pi];
      if (pt.pin) continue;
      pt.x = pt.px = wrapper.chuteX + rand(0, 8);
      pt.y = pt.py = wrapper.chuteY + rand(-5, 5);
      pt.z = pt.pz = wrapper.chuteZ + rand(-3, 6);
      setPointVel3D(pt, vx + rand(-22, 22), vy + rand(-22, 22), vz + rand(-20, 30));
    }
    if (whole) {
      actor.giftT = 14;
      actor.hurt(18, 'torso', actor.p[2], 1, -1, 0.3, iso, fx, audio, onDeath, { silentSplat: true, noPopup: true });
      if (actor.alive) actor.fear = Math.max(actor.fear, 5);
    }

    audio.playPressSlam();
    audio.playCookieSnap();
    fx.addShake(6);
    fx.emitCraftSparkle3D(wrapper.chuteX, wrapper.chuteY, wrapper.chuteZ, '#d9382e', 8);
    fx.emitCraftSparkle3D(wrapper.chuteX, wrapper.chuteY, wrapper.chuteZ, '#3c9a4c', 8);
    const scr = isoToScreen(iso, wrapper.chuteX, wrapper.chuteY, wrapper.topZ + 20);
    fx.addImpactPopup(scr.sx, scr.sy - 12, pick(['WRAPPED!', 'GIFT WRAPPED!', 'TIED WITH A BOW!']), '#ff5fa2');
  }

  collideActorHazards(actor, pt, i, dt, env, fx, audio, onDeath) {
    if (actor.inCannon) return true;
    const { iso, sleigh, launchConsole, conveyor, wrapper, deicer, dustTank } = env.layout;

    // Magic dust: a dusted body rises and keeps rising, right up out of the hangar, until the
    // dust wears off and it comes all the way back down
    if (actor.floatT > 0 && !pt.pin) {
      const g = GRAVITY * dt * dt;
      pt.z += g * 1.22;
      pt.pz = pt.z - (pt.z - pt.pz) * 0.985;
      pt.px = pt.x - (pt.x - pt.px) * 0.996;
      pt.py = pt.y - (pt.y - pt.py) * 0.996;
    }

    if (this.sleighOnRail) {
      const X = this.sleighX;
      const Z = this.sleighZ;

      // The booster's pilot flame, at the nozzle behind the sleigh: the hangar's open fire
      if (!pt.fire && this.sleighState !== 'boost') {
        const nx = X + sleigh.nozzleA - 4;
        if (Math.hypot(pt.x - nx, pt.y - sleigh.cy, pt.z - (Z + sleigh.rocketZ)) < sleigh.pilot.r + pt.r) {
          actor.ignite(iso, fx, audio, { silent: true, ptIndex: i });
          if (this.pilotFlare <= 0.1) {
            this.pilotFlare = 0.7;
            audio.playLanternFlare();
            fx.emitFlame3D(nx, sleigh.cy, Z + sleigh.rocketZ, 8);
            fx.burstSparks3D(nx, sleigh.cy, Z + sleigh.rocketZ, 8);
            const fs = isoToScreen(iso, nx, sleigh.cy, Z + sleigh.rocketZ + 18);
            fx.addImpactPopup(fs.sx, fs.sy - 12, 'FWOOSH!', '#ff8c00');
          }
        }
      }

      // HAZARD 1: the seats. A body dropping into them is buckled in.
      if (
        actor.held === 0 && actor.ovenCooldown <= 0 &&
        pt.x >= X + sleigh.seatA0 - 4 && pt.x <= X + sleigh.seatA1 + 4 &&
        pt.y >= sleigh.y0 + 8 && pt.y <= sleigh.y1 - 8 &&
        pt.z >= Z + sleigh.seatZ - 4 && pt.z <= Z + sleigh.seatZ + 30 &&
        (i <= 2 || actor.isLoosePoint(i)) && this._sleighCanTake(actor, i)
      ) {
        this._boardSleigh(actor, i, env.layout, fx, audio);
        return true;
      }
    }

    // The launch button: land something on it, or hold the part you are gripping down on it
    // for a moment (a body merely swept across the console does not count)
    if (
      this.sleighState === 'parked' && this.buttonCooldown <= 0 && actor.ovenCooldown <= 0 &&
      i < actor.basePointCount &&
      Math.hypot(pt.x - launchConsole.x, pt.y - launchConsole.y) < 16 &&
      pt.z >= launchConsole.buttonZ - 3 && pt.z <= launchConsole.buttonZ + pt.r + 12
    ) {
      const down = (pt.pz - pt.z) / dt;
      if (pt.pin) this.buttonDwell += dt * 1.5;
      if ((!pt.pin && down > 140) || this.buttonDwell > 0.14) {
        this._pressLaunch({ layout: env.layout, actors: env.actors, fx, audio });
      }
    }

    // HAZARD 2: conveyor belt. Anything lying on it rides toward the Wrap-O-Matic.
    if (
      pt.x >= conveyor.x0 - pt.r && pt.x <= conveyor.x1 + pt.r &&
      pt.y >= conveyor.y0 - 2 && pt.y <= conveyor.y1 &&
      pt.z >= conveyor.topZ - 2 && pt.z <= conveyor.topZ + pt.r + 5
    ) {
      if (!pt.pin) {
        const step = conveyor.speed * dt;
        pt.y -= step;
        pt.py -= step;
        // Guide rails funnel whatever is on the belt toward the middle as it nears the machine
        const funnel = clamp(1 - (pt.y - wrapper.y1) / 110, 0, 1);
        const nudge = (conveyor.centerX - pt.x) * Math.min(1, dt * 7 * funnel);
        pt.x += nudge;
        pt.px += nudge;
      }
      if (i <= 2) actor.settle = 0;          // nobody gets to stand up on a moving belt
      if (
        actor.held === 0 && actor.rollerCooldown <= 0 &&
        pt.y <= wrapper.y1 + pt.r + 12 &&
        (i <= 2 || actor.isLoosePoint(i))
      ) {
        this._wrap(actor, i, env, fx, audio, onDeath);
        return true;
      }
    }

    // HAZARD 3: de-icing gantry. Hot fluid puts out fires and is very bad news for snow.
    if (pt.z < deicer.nozzleZ && Math.hypot(pt.x - deicer.x, pt.y - deicer.y) < deicer.r) {
      if (this.deiceSpray <= 0) this.deiceSprays++;
      this.deiceSpray = 0.35;
      if (!pt.pin) {
        pt.px = pt.x - (pt.x - pt.px) * 0.985;
        pt.py = pt.y - (pt.y - pt.py) * 0.985;
        pt.z -= GRAVITY * dt * dt * 0.25;       // the jet presses things down
      }
      if (pt.fire) actor.extinguishPiece(i);
      if (i <= 2 && !actor.isLoosePoint(i)) {
        if (actor.species === 'snowman') actor.applyHeat(0.7, iso, fx, audio);
        if (actor.waterCooldown <= 0) {
          actor.waterCooldown = 0.7;
          audio.playWaterSplash();
          fx.splatCustomFloor(iso, deicer.x + rand(-34, 34), deicer.y + rand(-34, 34), rand(8, 14), '#ff9a5c', 0.6);
          const scr = isoToScreen(iso, pt.x, pt.y, pt.z + 24);
          fx.addImpactPopup(scr.sx + rand(-12, 12), scr.sy - 12, pick(['DE-ICED!', 'HOSED!', 'SPLOOSH!']), '#ff9a5c');
        }
      }
    }

    // HAZARD 4: magic dust tank. A dunk and up you go.
    if (
      pt.x > dustTank.x0 + 5 && pt.x < dustTank.x1 - 5 &&
      pt.y > dustTank.y0 + 5 && pt.y < dustTank.y1 - 5 &&
      pt.z < dustTank.dustZ + 8
    ) {
      if (!pt.pin) {
        pt.px = pt.x - (pt.x - pt.px) * 0.9;
        pt.py = pt.y - (pt.y - pt.py) * 0.9;
      }
      if (pt.fire) actor.extinguishPiece(i);
      if (i <= 2 && actor.cocoaCooldown <= 0 && !actor.isLoosePoint(i)) {
        const fresh = !(actor.floatT > 0);
        actor.cocoaCooldown = 0.8;
        actor.floatT = FLOAT_SECONDS;
        this.dustPuff = 0.8;
        if (fresh) {
          this.dustDunks++;
          audio.playBell();
          const scr = isoToScreen(iso, pt.x, pt.y, dustTank.topZ + 24);
          fx.addImpactPopup(scr.sx, scr.sy - 12, pick(['FLOATING!', 'MAGIC DUST!', 'UP UP UP!']), '#ffe066');
        } else {
          audio.playCraftClink();
        }
        fx.emitCraftSparkle3D(pt.x, pt.y, dustTank.dustZ + 6, '#ffe066', 10);
        fx.emitCraftSparkle3D(pt.x, pt.y, dustTank.dustZ + 6, '#ffffff', 6);
      }
    }

    return false;
  }

  collideActorFurniture(actor, pt, i, dt, env, fx, audio, onDeath) {
    if (actor.inCannon) return;
    const { iso, sleigh, ramp, launchConsole, conveyor, wrapper, deicer, dustTank, pump, toolChest } = env.layout;
    const box = (b, opts) => this.collidePointWithBox(actor, pt, i, b, dt, iso, fx, audio, onDeath, opts);

    if (this.sleighOnRail || this.sleighState === 'lowering') {
      const X = this.sleighX;
      const Z = this.sleighZ;
      // The tub, the engine deck bolted on behind it, then the rocket lying in its cradle
      box({ x0: X - 22, x1: X + 8, y0: sleigh.cy - 15, y1: sleigh.cy + 15, z0: Z + 22, topZ: Z + sleigh.seatZ });
      box({ x0: X + 8, x1: X + 108, y0: sleigh.y0 + 4, y1: sleigh.y1 - 4, z0: Z, topZ: Z + sleigh.seatZ });
      box({ x0: X + sleigh.nozzleA, x1: X + 30, y0: sleigh.cy - 12, y1: sleigh.cy + 12, z0: Z + sleigh.seatZ, topZ: Z + sleigh.rocketZ + 12 });
    }
    // Launch ramp, as three steps
    const stepW = (ramp.x1 - ramp.x0) / 3;
    for (let k = 0; k < 3; k++) {
      box({ x0: ramp.x0 + k * stepW, x1: ramp.x0 + (k + 1) * stepW, y0: ramp.y0, y1: ramp.y1, topZ: ramp.topZ * (k + 1) / 3 });
    }
    const c = launchConsole;
    box({ x0: c.x - c.half, x1: c.x + c.half, y0: c.y - c.half, y1: c.y + c.half, topZ: c.topZ });
    box({ x0: c.x - 10, x1: c.x + 10, y0: c.y - 10, y1: c.y + 10, z0: c.topZ, topZ: c.buttonZ });
    box({ x0: conveyor.x0, x1: conveyor.x1, y0: conveyor.y0, y1: conveyor.y1, topZ: conveyor.topZ }, { topFriction: 0.9 });
    box(wrapper);
    box({ x0: deicer.mastX - 12, x1: deicer.mastX + 12, y0: deicer.mastY - 12, y1: deicer.mastY + 12, topZ: 26 });
    box({ x0: deicer.mastX - 5, x1: deicer.mastX + 5, y0: deicer.mastY - 5, y1: deicer.mastY + 5, z0: 26, topZ: deicer.topZ });
    box(pump);
    box(toolChest, { skipBack: true });
    this.collideBasin(actor, pt, i, dustTank, TANK_RIM, dt, iso, fx, audio, onDeath);
  }

  // ---- Population ----
  spawnInitialActors(layout) {
    const actors = [];
    const crewCount = layout.isCompact ? 4 : 5;
    const posts = layout.crewPosts;
    for (let n = 0; n < crewCount; n++) {
      const post = posts[n % posts.length];
      const s = new Snowman(post.x, post.y, { heading: rand(0, Math.PI * 2), postIdx: n % posts.length });
      s.pause = rand(0.4, 3.2);
      s.waving = n % 2 === 0;
      s.state = 'work';
      s.moving = false;
      actors.push(s);
    }

    const stations = layout.stations || [];
    const starterOrder = ['sleigh_tune', 'belt_pack', 'chest_tools'];
    for (let i = 0; i < 2; i++) {
      const st = stations.find((s) => s.id === starterOrder[i % starterOrder.length]) || stations[i % stations.length];
      const elf = new Elf(st.x, st.y, {
        heading: st.face,
        prop: st.tools && st.tools.length > 0 ? st.tools[0] : 'wrench',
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
    if (actors.length < MAX_HANGAR_ACTORS) return true;
    const oldestDeadIdx = actors.findIndex((e) => e.dead && e.held === 0 && !e.inCannon);
    if (oldestDeadIdx !== -1) {
      actors.splice(oldestDeadIdx, 1);
      return true;
    }
    return false;
  }

  spawnCrewFromDoor(actors, layout, fx, audio, ringBell = true) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.38);
    if (ringBell) audio.playBell();
    const { door } = layout;
    const s = new Snowman(door.spawnX + rand(-14, 14), door.spawnY + rand(0, 10), {
      heading: Math.PI * 0.5 + rand(-0.5, 0.5),
      spawnDrop: true,
      zOffset: 8,
      vx: rand(-120, 120),
      vy: 150 + rand(0, 90),
      vz: 170 + rand(0, 80),
    });
    s.ovenCooldown = 2.4;      // the door opens onto the rail: do not roll straight into the seats
    fx.burstFlour3D(door.spawnX, door.spawnY, 20, 8);
    const scr = isoToScreen(layout.iso, s.head.x, s.head.y, s.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 46, pick(['Ground crew reporting!', 'Fresh off the drift!', 'Shift change!']), false, s.head);
    actors.push(s);
  }

  spawnElfFromDoor(actors, layout, fx) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.34);
    const { door } = layout;
    const elf = new Elf(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + rand(-0.5, 0.5),
      prop: pick(['wrench', 'hammer', 'gift']),
      spawnDrop: true,
      zOffset: 10,
      vx: rand(-120, 120),
      vy: 190 + rand(0, 110),
      vz: 230 + rand(0, 110),
    });
    elf.ovenCooldown = 2.4;
    fx.emitSawdust3D(door.spawnX, door.spawnY, 22, 6);
    const scr = isoToScreen(layout.iso, elf.head.x, elf.head.y, elf.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Pre-flight checks!', false, elf.head);
    actors.push(elf);
  }

  spawnActorFromDoor(actors, layout, fx, audio, ringBell = true) {
    this.spawnCrewFromDoor(actors, layout, fx, audio, ringBell);
  }

  autoMaintainPopulation(dt, actors, layout, fx, audio, state) {
    const targetCrew = layout.isCompact ? 4 : 5;
    const targetElves = 2;
    const aliveCrew = actors.filter((a) => a.species === 'snowman' && a.alive).length;
    const aliveElves = actors.filter((a) => a.species === 'elf' && a.alive).length;
    if (aliveCrew < targetCrew || aliveElves < targetElves) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        if (aliveCrew < targetCrew) this.spawnCrewFromDoor(actors, layout, fx, audio, aliveCrew === 0);
        else this.spawnElfFromDoor(actors, layout, fx);
        state.spawnTimer = 1.8 + Math.random() * 1.8;
      }
    } else {
      state.spawnTimer = 1.4;
    }
  }

  update(dt, ctxObj = {}) {
    this.updateBase(dt);
    for (const key of ['buttonPress', 'buttonCooldown', 'pilotFlare', 'wrapFlash', 'deiceSpray', 'dustPuff']) {
      if (this[key] > 0) this[key] = Math.max(0, this[key] - dt);
    }

    if (this.buttonDwell > 0) this.buttonDwell = Math.max(0, this.buttonDwell - dt * 0.5);

    const { layout, fx, audio, actors } = ctxObj;
    if (!layout || !fx || ctxObj.counterOnly) return;
    const { iso, sleigh, ramp, conveyor, deicer, dustTank } = layout;
    this._actors = actors || [];
    this.beltPhase += conveyor.speed * dt;

    // ---- Sleigh state machine ----
    if (this.sleighState === 'countdown') {
      this.sleighT -= dt;
      const tick = Math.ceil(this.sleighT / (COUNTDOWN_SECONDS / 3));
      if (tick < this.countTick && tick >= 1) {
        this.countTick = tick;
        audio.playBeep(660);
        const scr = isoToScreen(iso, this.sleighX + 64, sleigh.cy, 104);
        fx.addImpactPopup(scr.sx, scr.sy - 12, `${tick}…`, '#ffe066');
      }
      if (Math.random() < dt * 30) fx.emitSmoke3D(this.sleighX + sleigh.nozzleA - 8, sleigh.cy + rand(-6, 6), sleigh.rocketZ, 1);
      if (this.sleighT <= 0) this._igniteBooster(ctxObj);
    } else if (this.sleighState === 'boost') {
      this.sleighV += 1500 * dt;
      this.sleighX += this.sleighV * dt;
      this.sleighZ = this._rampZ(ramp, this.sleighX + 100);
      const nozX = this.sleighX + sleigh.nozzleA;
      fx.emitFlame3D(nozX - rand(4, 40), sleigh.cy + rand(-8, 8), this.sleighZ + sleigh.rocketZ - rand(0, 14), 5);
      if (Math.random() < dt * 40) fx.emitSmoke3D(nozX - rand(30, 90), sleigh.cy + rand(-14, 14), this.sleighZ + sleigh.rocketZ - 10, 2);
      if (Math.random() < dt * 14) fx.scorchFloor(iso, clamp(nozX - rand(30, 80), 6, ramp.x0 - 24), sleigh.cy + rand(-12, 12), rand(12, 22));
      fx.addShake(3);
      this._sleighSweep(ctxObj);
      if (this.sleighX + sleigh.len >= ramp.x1 + 10) this._liftOff(ctxObj);
    } else if (this.sleighState === 'flight') {
      this.sleighT += dt;
      this.sleighV += 500 * dt;
      this.sleighVz += 760 * dt;
      this.sleighX += this.sleighV * dt;
      this.sleighZ += this.sleighVz * dt;
      if (this.sleighT < 0.7) {
        fx.emitFlame3D(this.sleighX + sleigh.nozzleA - rand(4, 30), sleigh.cy, this.sleighZ + sleigh.rocketZ, 4);
      }
      if (this.sleighT > 1.5) {
        this.sleighState = 'gone';
        this.sleighT = 1.1;
      }
    } else if (this.sleighState === 'gone') {
      this.sleighT -= dt;
      if (this.sleighT <= 0) {
        // The hangar crane lowers the spare
        this.sleighState = 'lowering';
        this.sleighX = sleigh.parkX;
        this.sleighZ = 260;
        this.sleighV = 0;
        this.sleighVz = 0;
      }
    } else if (this.sleighState === 'lowering') {
      this.sleighZ -= (70 + this.sleighZ * 1.5) * dt;
      if (this.sleighZ <= 0.6) {
        this.sleighZ = 0;
        this.sleighState = 'parked';
        audio.playPressArm();
        fx.addShake(5);
        fx.emitDust3D(sleigh.parkX + 60, sleigh.cy, 4, 10, '#d5dae0');
      }
    }

    // Everyone aboard is held in the seats until the sleigh leaves
    if (this.sleighLoad) {
      const load = this.sleighLoad;
      const seatX = this.sleighX + 64;
      for (const item of load.items) {
        if (item.wholeBody) item.actor.settle = 0;
        for (const pi of item.pts) {
          const pt = item.actor.p[pi];
          if (!pt || pt.pin) continue;
          pt.x = pt.px = seatX;
          pt.y = pt.py = sleigh.cy;
          // A whole body is simply not drawn while aboard (a stand-in head is drawn in the seat).
          // A torn-off part has no such switch, so it is parked far below the hangar until launch.
          pt.z = pt.pz = item.wholeBody ? this.sleighZ + sleigh.seatTopZ : -6000;
        }
      }
      if (this.sleighState === 'parked') {
        load.wait -= dt;
        load.nag -= dt;
        const awake = load.items.filter((it) => it.wholeBody && it.actor.alive);
        if (load.nag <= 0 && awake.length > 0) {
          load.nag = 2.8;
          const scr = isoToScreen(iso, seatX, sleigh.cy, sleigh.seatTopZ + 30);
          const lines = load.items.length > 1
            ? ['Are we there yet?', 'Stop kicking my seat!', 'Does anyone have a licence?']
            : ['Is this thing safe?', 'Hello? Where is the pilot?', 'Do NOT touch that button!'];
          fx.addSpeechPopup(scr.sx, scr.sy - 30, pick(lines), true, null);
        }
        if (load.wait <= 0) this._unboardSleigh(ctxObj);
      }
    }

    // Idle sparkle and steam
    if (Math.random() < dt * 2.2) {
      fx.emitCraftSparkle3D(rand(dustTank.x0 + 12, dustTank.x1 - 12), rand(dustTank.y0 + 12, dustTank.y1 - 12), dustTank.dustZ + 4, '#ffe066', 1);
    }
    if (this.deiceSpray > 0 && Math.random() < dt * 30) {
      fx.emitDust3D(deicer.x + rand(-18, 18), deicer.y + rand(-18, 18), rand(4, 20), 1, '#ffd2b0');
    }

    // Dusted bodies: count the magic down, trail sparkles, and warn when it runs out
    for (const a of this._actors) {
      if (a.giftT > 0) a.giftT -= dt;
      // On the way back down a dusted body drops clean past the countdown sign too
      if (a.dustFall && (a.p[2].z < 120 || a.state !== 'rag')) a.dustFall = false;
      if (!(a.floatT > 0)) continue;
      a.floatT -= dt;
      if (a.inCannon) { a.floatT = 0; continue; }
      if (a.state !== 'rag' && a.alive) a.toRag(0, 0, 90);
      const hip = a.p[2];
      if (Math.random() < dt * 16) fx.emitCraftSparkle3D(hip.x, hip.y, hip.z, Math.random() < 0.5 ? '#ffe066' : '#ffffff', 1);
      if (a.floatT <= 0) {
        a.floatT = 0;
        a.dustFall = true;
        if (a.alive && hip.z > 80) {
          const scr = isoToScreen(iso, a.p[0].x, a.p[0].y, a.p[0].z);
          fx.addSpeechPopup(scr.sx, scr.sy - 42, pick(['…uh oh.', 'The dust wore off!', 'Oh no.']), true, a.p[0]);
        }
      }
    }
  }

  // While the booster burns: the sleigh mows down whatever is on the rail in front of it, and
  // the exhaust torches (or melts) and blows away whatever is behind.
  _sleighSweep({ layout, actors, fx, audio, onActorDeath }) {
    const { iso, sleigh } = layout;
    const X = this.sleighX;
    for (const a of actors || []) {
      if (a.inCannon || a.alpha < 0.5) continue;
      const hip = a.p[2];
      const side = Math.sign(hip.y - sleigh.cy || rand(-1, 1));

      if (
        a.mixerCooldown <= 0 &&
        hip.x > X + 70 && hip.x < X + sleigh.len + 16 &&
        Math.abs(hip.y - sleigh.cy) < 34 && hip.z < this.sleighZ + 64
      ) {
        a.mixerCooldown = 1.2;
        a.toRag(this.sleighV * 0.8, side * rand(140, 320), 300 + rand(0, 180));
        a.hurt(30 + this.sleighV * 0.02, 'torso', hip, 1, 0, 0.4, iso, fx, audio, onActorDeath, { popupText: 'SLEIGHED!' });
        fx.addShake(7);
        continue;
      }

      const behind = (X + sleigh.nozzleA) - hip.x;
      if (
        a.flourCooldown <= 0 && behind > -6 && behind < 170 &&
        Math.abs(hip.y - sleigh.cy) < 26 + behind * 0.22 && hip.z < 130
      ) {
        a.flourCooldown = 0.45;
        const k = 1 - behind / 170;
        a.toRag(-(260 + 420 * k), side * (60 + 120 * k), 180 + 200 * k);
        a.ignite(iso, fx, audio, { silent: true, seconds: 2.4 });
        a.hurt(8 + 16 * k, 'torso', hip, -1, 0, 0.4, iso, fx, audio, onActorDeath, { silentSplat: true, popupText: 'TOASTED!' });
        if (a.alive) a.fear = Math.max(a.fear, 6);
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
      sleighState: this.sleighState,
      sleighLoadCount: this.sleighLoad ? this.sleighLoad.items.length : 0,
      sleighLaunches: this.sleighLaunches,
      sleighBodiesLaunched: this.sleighBodiesLaunched,
      wrapCount: this.wrapCount,
      deiceSprays: this.deiceSprays,
      dustDunks: this.dustDunks,
      windows: this.windows.map((w) => ({ id: w.id, broken: w.broken })),
    };
  }

  // X-eyed little snowman head for the HANGAR INCIDENTS plaque
  _drawPlaqueIcon(ctx, x, y, sideFits) {
    const r = sideFits ? 9.5 : 8;
    ctx.save();
    ctx.fillStyle = '#fbfdff'; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const ex of [-r * 0.4, r * 0.4]) {
      ctx.moveTo(x + ex - 1.8, y - r * 0.45); ctx.lineTo(x + ex + 1.8, y - r * 0.05);
      ctx.moveTo(x + ex + 1.8, y - r * 0.45); ctx.lineTo(x + ex - 1.8, y - r * 0.05);
    }
    ctx.stroke();
    ctx.fillStyle = '#f28c28'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(x - 1, y + 0.5); ctx.lineTo(x + r * 1.1, y + 2.6); ctx.lineTo(x - 1, y + 4.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  renderBackdrop(ctx, layout, time) {
    super.renderBackdrop(ctx, layout, time, ['#24364f', '#172238', '#0c1424']);
  }

  // ---- Layer 1: Isometric Cutaway Hangar Shell ----
  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    this._renderCachedShell(ctx, layout, time, skipBackdrop, this._renderStaticShell, this._renderDynamicShell);
  }

  _renderStaticShell(ctx, layout) {
    const { iso, door, windows, sleigh, rail, launchConsole, deicer } = layout;
    const { roomW, roomD, wallH } = iso;

    this._poly(ctx, iso, [[0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34]], 'rgba(6, 6, 16, 0.45)', null, 0);

    const slabD = 22;
    this._poly(ctx, iso, [[0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD]], '#59616b', INK, 3);
    this._poly(ctx, iso, [[roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD]], '#474e57', INK, 3);

    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);

    // Back-Left Wall: corrugated steel over a dark kick band
    ctx.save();
    if (brokenLeftWins.length > 0) {
      ctx.beginPath();
      this._tracePoly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]]);
      for (const w of brokenLeftWins) {
        this._tracePoly(ctx, iso, [[0, w.a0, w.z0], [0, w.a1, w.z0], [0, w.a1, w.z1], [0, w.a0, w.z1]]);
      }
      ctx.clip('evenodd');
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], '#5c7186', INK, 3);
    for (let y = 13; y < roomD; y += 26) {
      const a = isoToScreen(iso, 0, y, 70);
      const b = isoToScreen(iso, 0, y, wallH);
      ctx.strokeStyle = 'rgba(20, 28, 40, 0.20)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.beginPath(); ctx.moveTo(a.sx + 3, a.sy + 1); ctx.lineTo(b.sx + 3, b.sy + 1); ctx.stroke();
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, 60], [0, 0, 60]], '#3b4757', INK, 2.2);
    // Stencilled hangar number running along the wall
    {
      const o = isoToScreen(iso, 1, 356, 152);
      ctx.save();
      ctx.transform(iso.isoX, -iso.isoY, 0, 1, o.sx, o.sy);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.font = '700 34px Fredoka, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('HANGAR 25', 0, 0);
      ctx.restore();
    }
    ctx.restore();

    // Back-Right Wall
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], '#6b8196', INK, 3);
    for (let x = 13; x < roomW; x += 26) {
      const a = isoToScreen(iso, x, 0, 70);
      const b = isoToScreen(iso, x, 0, wallH);
      ctx.strokeStyle = 'rgba(20, 28, 40, 0.18)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.beginPath(); ctx.moveTo(a.sx - 3, a.sy + 1); ctx.lineTo(b.sx - 3, b.sy + 1); ctx.stroke();
    }
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, 60], [0, 0, 60]], '#465365', INK, 2.2);

    // Wall borders & a yellow-and-black hazard rail
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 60], [0, roomD, 60], [0, roomD, 70], [0, 0, 70]], '#e6b422', INK, 2);
    this._poly(ctx, iso, [[0, 0, 60], [roomW, 0, 60], [roomW, 0, 70], [0, 0, 70]], '#ffd84a', INK, 2);
    for (let a = 10; a < roomW; a += 40) {
      this._poly(ctx, iso, [[0, a, 60], [0, a + 14, 60], [0, a + 24, 70], [0, a + 10, 70]], '#2a2f38', null, 0);
      this._poly(ctx, iso, [[a, 0, 60], [a + 14, 0, 60], [a + 24, 0, 70], [a + 10, 0, 70]], '#2a2f38', null, 0);
    }

    // Cutaway wall top caps
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH]], '#dfe6ee', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH]], '#eef2f6', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH]], '#3f4b5a', INK, 2.8);
    this._poly(ctx, iso, [[roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH]], '#333d4a', INK, 2.8);

    // Poured concrete floor with expansion joints
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]], '#a3abb5', INK, 3);
    ctx.save();
    ctx.beginPath();
    this._tracePoly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]]);
    ctx.clip();
    ctx.strokeStyle = 'rgba(42, 30, 26, 0.16)'; ctx.lineWidth = 1.6;
    for (let g = 104; g < roomW; g += 104) {
      const a1 = isoToScreen(iso, g, 0, 0), b1 = isoToScreen(iso, g, roomD, 0);
      ctx.beginPath(); ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
      const a2 = isoToScreen(iso, 0, g, 0), b2 = isoToScreen(iso, roomW, g, 0);
      ctx.beginPath(); ctx.moveTo(a2.sx, a2.sy); ctx.lineTo(b2.sx, b2.sy); ctx.stroke();
    }

    // Launch track: darker bed, hazard edging, sleepers, steel rails and painted chevrons
    const bedY0 = sleigh.y0 - 6, bedY1 = sleigh.y1 + 6;
    this._poly(ctx, iso, [[4, bedY0, 0], [rail.x1, bedY0, 0], [rail.x1, bedY1, 0], [4, bedY1, 0]], '#868f9a', null, 0);
    ctx.save();
    ctx.setLineDash([14, 10]);
    for (const yy of [bedY0, bedY1]) {
      const a = isoToScreen(iso, 4, yy, 0), b = isoToScreen(iso, rail.x1, yy, 0);
      ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();
    for (let x = rail.x0 + 8; x < rail.x1; x += 26) {
      this._poly(ctx, iso, [[x, rail.y0 - 6, 0], [x + 9, rail.y0 - 6, 0], [x + 9, rail.y1 + 6, 0], [x, rail.y1 + 6, 0]], '#6b4526', INK, 1.4);
    }
    for (let x = 236; x < rail.x1 - 20; x += 62) {
      this._poly(ctx, iso, [[x, sleigh.cy - 12, 0], [x + 12, sleigh.cy, 0], [x, sleigh.cy + 12, 0], [x + 8, sleigh.cy + 12, 0], [x + 20, sleigh.cy, 0], [x + 8, sleigh.cy - 12, 0]], 'rgba(255, 216, 74, 0.85)', null, 0);
    }
    for (const yy of [rail.y0, rail.y1]) {
      const a = isoToScreen(iso, rail.x0, yy, 0), b = isoToScreen(iso, rail.x1, yy, 0);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = INK; ctx.lineWidth = 6.4;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = '#d5dae0'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy - 0.6); ctx.lineTo(b.sx, b.sy - 0.6); ctx.stroke();
    }

    // Yellow keep-clear box round the launch console, and the de-icer's drain
    const c = launchConsole;
    ctx.save();
    ctx.setLineDash([8, 6]);
    this._poly(ctx, iso, [[c.x - 34, c.y - 34, 0], [c.x + 34, c.y - 34, 0], [c.x + 34, c.y + 34, 0], [c.x - 34, c.y + 34, 0]], null, '#ffd84a', 3);
    ctx.restore();
    const dg = isoToScreen(iso, deicer.x, deicer.y, 0);
    const drx = deicer.r * Math.SQRT2 * iso.isoX, dry = deicer.r * Math.SQRT2 * iso.isoY;
    ctx.fillStyle = 'rgba(255, 154, 92, 0.22)'; ctx.strokeStyle = '#ff9a5c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(dg.sx, dg.sy, drx, dry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a515c'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(dg.sx, dg.sy, drx * 0.34, dry * 0.34, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(213, 218, 224, 0.7)'; ctx.lineWidth = 1.2;
    for (const k of [-0.5, 0, 0.5]) {
      ctx.beginPath(); ctx.moveTo(dg.sx - drx * 0.26, dg.sy + dry * 0.34 * k); ctx.lineTo(dg.sx + drx * 0.26, dg.sy + dry * 0.34 * k); ctx.stroke();
    }
    ctx.restore();

    // Static Departures board shell, wreath, garland, window frames & door frame
    this._poly(ctx, iso, [[172, 1, 96], [276, 1, 96], [276, 1, 146], [172, 1, 146]], '#1d2430', INK, 2.4);
    this._poly(ctx, iso, [[172, 1, 134], [276, 1, 134], [276, 1, 146], [172, 1, 146]], '#b3302b', INK, 1.6);
    {
      const o = isoToScreen(iso, 224, 1.5, 121);
      ctx.save();
      ctx.transform(iso.isoX, iso.isoY, 0, 1, o.sx, o.sy);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff5e0'; ctx.font = '700 12px Fredoka, sans-serif';
      ctx.fillText('DEPARTURES', 0, -19);
      ctx.fillStyle = '#ffd84a'; ctx.font = '700 13px Fredoka, sans-serif';
      ctx.fillText('SLEIGH 1 · DEC 24', 0, -2);
      ctx.restore();
    }
    this._drawFestiveWreath(ctx, iso, 'right', 120, 118, 17);
    this._drawWallGarland(ctx, iso, 'right', 404, 508, 168, { swags: 2, sag: 9 });

    for (const win of windows || this.windows) this._drawHangarWindowStatic(ctx, iso, win);
    this._drawHangarDoorFrame(ctx, iso, door);
  }

  _renderDynamicShell(ctx, layout, time) {
    const { iso, windows, sleigh } = layout;
    const { roomW } = iso;

    ctx.save();
    this._clipFloorDiamond(ctx, iso);

    // Runway lights down both sides of the track: they chase toward the ramp before a launch
    const bedY0 = sleigh.y0 - 6, bedY1 = sleigh.y1 + 6;
    const live = this.sleighState === 'countdown' || this.sleighState === 'boost';
    let n = 0;
    for (let x = 60; x <= 500; x += 40, n++) {
      for (const yy of [bedY0 - 8, bedY1 + 8]) {
        const p = isoToScreen(iso, x, yy, 0);
        const on = live ? (Math.floor(time * 14) - n) % 4 === 0 : Math.sin(time * 2 + n * 0.8) > -0.2;
        if (on) {
          ctx.fillStyle = live ? 'rgba(255, 120, 40, 0.35)' : 'rgba(255, 224, 102, 0.25)';
          ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 11, 6, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = on ? (live ? '#ff8c1a' : '#ffe066') : '#6b7480'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 4.2, 2.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // Warm glow pooling behind the booster (bounded to its radius!)
    if (this.sleighOnRail || this.sleighState === 'flight') {
      const hot = this.sleighState === 'boost' || this.sleighState === 'flight' ? 1 : (this.sleighState === 'countdown' ? 0.6 : 0.3);
      const gx = clamp(this.sleighX + sleigh.nozzleA - 20, 0, roomW);
      const pg = isoToScreen(iso, gx, sleigh.cy, 0);
      const rad = (70 + hot * 110) * (0.93 + Math.sin(time * 11) * 0.05) * (this.pilotFlare > 0 ? 1.2 : 1);
      const g = ctx.createRadialGradient(pg.sx, pg.sy, 6, pg.sx, pg.sy, rad);
      g.addColorStop(0, `rgba(255, 170, 70, ${0.2 + hot * 0.3})`);
      g.addColorStop(1, 'rgba(255, 140, 40, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(pg.sx - rad, pg.sy - rad, rad * 2, rad * 2);
    }
    ctx.restore();

    // Blinking "ON TIME" status on Departures board
    {
      const o = isoToScreen(iso, 224, 1.5, 121);
      ctx.save();
      ctx.transform(iso.isoX, iso.isoY, 0, 1, o.sx, o.sy);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = Math.floor(time * 1.6) % 2 === 0 ? '#7dff9a' : '#3fae5a';
      ctx.font = '700 12px Fredoka, sans-serif';
      ctx.fillText('ON TIME', 0, 14);
      ctx.restore();
    }

    for (const win of windows || this.windows) this._drawHangarWindowDynamic(ctx, iso, win, time);
    this._drawWallStockings(ctx, iso, 'right', [424, 452, 480], 124, time, ['#d9382e', '#3c9a4c', '#f4c542']);
    this._drawWallLights(ctx, iso, 'left', 150, 372, 204, time, { segs: 3, sag: 18, seed: 2 });
  }

  _drawHangarWindowStatic(ctx, iso, win) {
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
      sky.addColorStop(1, '#2b4a78');
      ctx.fillStyle = sky; ctx.fill();
      const mp = wPt(0.34, 0.72);
      ctx.fillStyle = '#ffe98a';
      ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#17274d';
      ctx.beginPath(); ctx.arc(mp.sx + 4, mp.sy - 2, 8.8, 0, Math.PI * 2); ctx.fill();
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

    // Steel glazing bars and a riveted frame
    if (!broken) {
      ctx.strokeStyle = '#c9d2dc'; ctx.lineWidth = 3;
      ctx.beginPath();
      for (const u of [1 / 3, 2 / 3]) {
        const v0 = wPt(u, 0), v1 = wPt(u, 1);
        ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy);
      }
      const hL = wPt(0, 0.5), hR = wPt(1, 0.5);
      ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#c9d2dc'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy); ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();

    this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 9, a1 + 6, z0 + 2, { top: '#eef2f6', left: '#8d99a8', right: '#75818f' }, 2.2);
    ctx.restore();
  }

  _drawHangarWindowDynamic(ctx, iso, win, time) {
    if (win.broken) return;
    const { a0, a1, z0, z1 } = win;
    const pt = (a, z) => isoToScreen(iso, 0, a, z);
    const wPt = (u, v) => pt(a0 + (a1 - a0) * u, z0 + (z1 - z0) * v);
    const p00 = pt(a0, z0), p10 = pt(a1, z0), p11 = pt(a1, z1), p01 = pt(a0, z1);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const sf = this.snowflakes[i];
      const sp = wPt((sf.u + Math.sin(time * 1.4 + sf.drift) * 0.04 + 1) % 1, 1 - sf.v);
      const r = sf.r * 0.85;
      ctx.moveTo(sp.sx + r, sp.sy);
      ctx.arc(sp.sx, sp.sy, r, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.strokeStyle = '#c9d2dc'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (const u of [1 / 3, 2 / 3]) {
      const v0 = wPt(u, 0), v1 = wPt(u, 1);
      ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy);
    }
    const hL = wPt(0, 0.5), hR = wPt(1, 0.5);
    ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy);
    ctx.stroke();
    ctx.restore();
  }

  _drawHangarDoorFrame(ctx, iso, door) {
    const { x0, x1, h } = door;
    const w = x1 - x0;
    this._poly(ctx, iso, this._archPoints(x0, w, h, (u, z) => [x0 + u, 0, z]), '#141a24', INK, 3.2);
    this._poly(ctx, iso, [[x0 + 8, 0, 0], [x1 - 8, 0, 0], [x1 - 8, 0, 16], [x0 + 8, 0, 16]], '#2c3644', null, 0);

    const pl = isoToScreen(iso, (x0 + x1) * 0.5, 4, h + 18);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#ffd84a'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-41, -9.5, 82, 19, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.font = '700 9.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GROUND CREW', 0, 0.5);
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
      this._poly(ctx, iso, leafPts, '#7d8794', null, 0);
      // Riveted steel panels with a hazard stripe across the middle
      this._poly(ctx, iso, [leafPt(10, 10), leafPt(10, 40), leafPt(w - 10, 40), leafPt(w - 10, 10)], '#8d99a8', INK, 1.8);
      this._poly(ctx, iso, [leafPt(10, 56), leafPt(10, 78), leafPt(w - 10, 78), leafPt(w - 10, 56)], '#8d99a8', INK, 1.8);
      this._poly(ctx, iso, [leafPt(4, 44), leafPt(4, 52), leafPt(w - 4, 52), leafPt(w - 4, 44)], '#ffd84a', INK, 1.4);
      for (const [u, z] of [[16, 16], [w - 16, 16], [16, 72], [w - 16, 72]]) {
        const st = isoToScreen(iso, x0 + u * cosA, u * sinA, z);
        ctx.fillStyle = '#d5dae0'; ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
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
      this._poly(ctx, iso, leafPts, '#4a515c', INK, 2.8);
    }
  }

  // ---- Depth-Sorted 3D Furniture & Hazards ----
  getDepthRenderables(layout, time) {
    const { iso, sleigh, ramp, launchConsole, conveyor, wrapper, deicer, dustTank, pump, toolChest } = layout;
    const c = launchConsole;

    const list = [
      { x0: ramp.x0, x1: ramp.x1, y0: ramp.y0, y1: ramp.y1, z0: 0, z1: ramp.topZ, draw: (ctx) => this._drawRamp(ctx, iso, ramp, layout.rail) },
      { x0: c.x - c.half, x1: c.x + c.half, y0: c.y - c.half, y1: c.y + c.half, z0: 0, z1: c.buttonZ + 4, draw: (ctx) => this._drawConsole(ctx, iso, c, time) },
      { x0: conveyor.x0, x1: conveyor.x1, y0: conveyor.y0, y1: conveyor.y1, z0: 0, z1: conveyor.topZ, draw: (ctx) => this._drawConveyor(ctx, iso, conveyor) },
      { x0: wrapper.x0, x1: wrapper.x1 + 14, y0: wrapper.y0, y1: wrapper.y1, z0: 0, z1: wrapper.topZ + 22, draw: (ctx) => this._drawWrapper(ctx, iso, wrapper, time) },
      { x0: deicer.mastX - 14, x1: deicer.mastX + 14, y0: deicer.mastY - 14, y1: deicer.mastY + 14, z0: 0, z1: deicer.topZ + 4, draw: (ctx) => this._drawDeicerMast(ctx, iso, deicer) },
      { x0: deicer.x - 8, x1: deicer.mastX - 14, y0: deicer.mastY - 5, y1: deicer.mastY + 5, z0: deicer.nozzleZ - 4, z1: deicer.topZ + 4, draw: (ctx) => this._drawDeicerArm(ctx, iso, deicer) },
      { x0: pump.x0, x1: pump.x1, y0: pump.y0, y1: pump.y1, z0: 0, z1: pump.topZ + 16, draw: (ctx) => this._drawPump(ctx, iso, pump, dustTank) },
      { x0: toolChest.x0, x1: toolChest.x1, y0: toolChest.y0, y1: toolChest.y1, z0: 0, z1: toolChest.topZ, draw: (ctx) => this._drawToolChest(ctx, iso, toolChest) },
    ];

    if (this.sleighState !== 'gone') {
      const X = this.sleighX, Z = this.sleighZ;
      list.push({
        x0: X + sleigh.nozzleA - 6, x1: X + sleigh.len + 4, y0: sleigh.y0, y1: sleigh.y1, z0: Z, z1: Z + 72,
        draw: (ctx) => this._drawSleigh(ctx, iso, sleigh, time),
      });
    }

    // Presents riding the belt toward the machine
    // Each one rolls on at the far end and slides in through the curtain: only the part of
    // it that is still out on the belt is drawn, so it disappears into the mouth bit by bit.
    const giftSize = 22;
    const travel = conveyor.y1 - conveyor.y0 + giftSize;
    for (let k = 0; k < 3; k++) {
      const gy = conveyor.y1 - ((this.beltPhase + k * travel / 3) % travel);
      const ya = Math.max(gy, conveyor.y0);
      const yb = Math.min(gy + giftSize, conveyor.y1 - 2);
      if (yb - ya < 1.5) continue;
      const [paper, ribbon] = GIFT_COLOURS[k];
      list.push({
        x0: conveyor.centerX - 11, x1: conveyor.centerX + 11, y0: ya, y1: yb, z0: conveyor.topZ, z1: conveyor.topZ + 16,
        draw: (ctx) => this._drawGift(ctx, iso, conveyor.centerX - 11, gy, conveyor.topZ, giftSize, 16, paper, ribbon, ya, yb),
      });
    }

    if (this.deiceSpray > 0) {
      list.push({
        x0: deicer.x - 22, x1: deicer.x + 22, y0: deicer.y - 22, y1: deicer.y + 22, z0: 0, z1: deicer.nozzleZ - 4,
        draw: (ctx) => this._drawDeicerSpray(ctx, iso, deicer, time),
      });
    }

    // Magic dust tank, as an open basin
    const rim = TANK_RIM;
    list.push(
      { x0: dustTank.x0, x1: dustTank.x1 - rim, y0: dustTank.y0, y1: dustTank.y1 - rim, z0: 0, z1: dustTank.dustZ, draw: (ctx) => this._drawDustTankBack(ctx, iso, dustTank, time) },
      {
        x0: dustTank.x0, x1: dustTank.x1 - rim, y0: dustTank.y1 - rim, y1: dustTank.y1, z0: 0, z1: dustTank.topZ + 14,
        draw: (ctx) => {
          this._drawBasinFrontFace(ctx, iso, dustTank, TANK_COL, 'left', 2.4);
          this._drawFaceLabel(ctx, iso, dustTank.centerX - 3, dustTank.y1 + 1, 20, 'MAGIC DUST', 62, '#584594');
        },
      },
      {
        x0: dustTank.x1 - rim, x1: dustTank.x1, y0: dustTank.y0, y1: dustTank.y1, z0: 0, z1: dustTank.topZ + 14,
        draw: (ctx) => {
          this._drawBasinFrontFace(ctx, iso, dustTank, TANK_COL, 'right', 2.4);
          this._drawBasinFrontRim(ctx, iso, dustTank, rim, TANK_COL, 2.4);
        },
      },
    );

    // A bow and gift tag on anyone who has been through the Wrap-O-Matic
    for (const a of this._actors) {
      if (!(a.giftT > 0) || a.inCannon || a.alpha < 0.5) continue;
      const ch = a.p[1];
      list.push({
        x0: ch.x + 4, x1: ch.x + 12, y0: ch.y + 4, y1: ch.y + 12, z0: ch.z - 4, z1: ch.z + 10,
        sortTie: a.id + 0.5,
        draw: (ctx) => {
          const sp = isoToScreen(iso, ch.x, ch.y, ch.z);
          ctx.save();
          ctx.globalAlpha = Math.min(1, a.giftT / 1.2) * a.alpha;
          ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(sp.sx - 11, sp.sy + 1); ctx.lineTo(sp.sx + 11, sp.sy + 1); ctx.stroke();
          this._drawBow(ctx, sp.sx, sp.sy, 0.9, '#f4c542');
          ctx.restore();
        },
      });
    }
    return list;
  }

  // Wrapped present: a little box with a ribbon cross and a bow. `ya`..`yb` is the slice of it
  // (along the belt) that is visible; the rest is still off the end or already in the machine.
  _drawGift(ctx, iso, x, y, z, size, h, paper, ribbon, ya = y, yb = y + size) {
    const shade = (hex, k) => {
      const n = (i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0');
      return `#${n(1)}${n(3)}${n(5)}`;
    };
    this._isoBox(ctx, iso, x, ya, z, x + size, yb, z + h, { top: paper, left: shade(paper, 0.86), right: shade(paper, 0.72) }, 2);
    const m = size * 0.5;
    const line = (pts) => {
      ctx.beginPath();
      pts.forEach(([px, py, pz], k) => {
        const p = isoToScreen(iso, px, py, pz);
        if (k === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      });
      ctx.stroke();
    };
    ctx.strokeStyle = ribbon; ctx.lineWidth = 3; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    line([[x + m, ya, z + h], [x + m, yb, z + h], [x + m, yb, z]]);
    if (y + m > ya + 1.5 && y + m < yb - 1.5) {
      line([[x, y + m, z + h], [x + size, y + m, z + h], [x + size, y + m, z]]);
      const top = isoToScreen(iso, x + m, y + m, z + h);
      this._drawBow(ctx, top.sx, top.sy - 1, 0.5, ribbon);
    }
  }

  // Stand-in head showing who is strapped into which seat
  _drawPassenger(ctx, sp, item, time, shake) {
    const x = sp.sx + (shake ? Math.sin(time * 70 + sp.sx) * 1.4 : 0);
    const y = sp.sy + (shake ? Math.cos(time * 62 + sp.sx) * 1.2 : 0);
    ctx.save();
    ctx.lineJoin = 'round';
    if (!item.wholeBody) {
      // A loose part travels as luggage
      ctx.fillStyle = '#b98350'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.roundRect(x - 7, y - 5, 14, 12, 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 7); ctx.stroke();
      ctx.restore();
      return;
    }
    const alive = item.actor.alive;
    if (item.species === 'penguin') {
      this._drawPenguinPassenger(ctx, x, y, item, alive);
      ctx.restore();
      return;
    }
    const snow = item.species === 'snowman';
    ctx.fillStyle = snow ? '#fbfdff' : (item.species === 'penguin' ? '#283444' : '#ffd6b5');
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (snow) {
      ctx.fillStyle = '#d9382e'; ctx.lineWidth = 1.5;
      for (const sd of [-1, 1]) {
        ctx.beginPath(); ctx.roundRect(x + sd * 8.6 - 2.4, y - 3.6, 4.8, 7.6, 2); ctx.fill(); ctx.stroke();
      }
    } else {
      // Pointed hat with a bobble
      ctx.fillStyle = item.hat || '#3c9a4c'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(x - 8.4, y - 3.4); ctx.quadraticCurveTo(x - 2, y - 20, x + 7, y - 16); ctx.quadraticCurveTo(x + 5, y - 9, x + 8.4, y - 3.4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e0';
      ctx.beginPath(); ctx.arc(x + 7.4, y - 16, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = 1.5;
    for (const ex of [-3, 3]) {
      if (alive) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x + ex, y - 0.6, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(x + ex, y - 0.6, 1, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x + ex - 1.8, y - 2.4); ctx.lineTo(x + ex + 1.8, y + 1.2);
        ctx.moveTo(x + ex + 1.8, y - 2.4); ctx.lineTo(x + ex - 1.8, y + 1.2);
        ctx.stroke();
      }
    }
    if (snow) {
      ctx.fillStyle = '#f28c28'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x + 9, y + 2.6); ctx.lineTo(x, y + 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (alive) {
      ctx.fillStyle = '#4a1612';
      ctx.beginPath(); ctx.ellipse(x, y + 4.4, 2, 2.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // Penguin in the seat: dark feathered head, white face, orange beak and its Santa hat
  _drawPenguinPassenger(ctx, x, y, item, alive) {
    const pal = item.actor.palette || {};
    const hat = pal.hat || '#d6262b';
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.fillStyle = pal.feather || '#232e3c';
    ctx.beginPath(); ctx.arc(x, y, 8.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // White face: two cheeks that meet under the eyes
    ctx.fillStyle = pal.belly || '#fffdf6';
    ctx.beginPath();
    ctx.ellipse(x - 2.6, y + 1.8, 3.1, 4.1, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 2.6, y + 1.8, 3.1, 4.1, 0, 0, Math.PI * 2);
    ctx.fill();
    // Eyes
    ctx.lineWidth = 1.5;
    for (const ex of [-2.7, 2.7]) {
      if (alive) {
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(x + ex, y - 0.8, 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x + ex + 0.5, y - 1.3, 0.55, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x + ex - 1.7, y - 2.4); ctx.lineTo(x + ex + 1.7, y + 0.8);
        ctx.moveTo(x + ex + 1.7, y - 2.4); ctx.lineTo(x + ex - 1.7, y + 0.8);
        ctx.stroke();
      }
    }
    // Beak (hanging open when it is alive and not at all happy about this)
    ctx.fillStyle = '#f59b23'; ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x - 3.2, y + 2); ctx.lineTo(x + 3.2, y + 2); ctx.lineTo(x, y + 5.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (alive) {
      ctx.fillStyle = '#d6761a';
      ctx.beginPath(); ctx.moveTo(x - 2.2, y + 5.4); ctx.lineTo(x + 2.2, y + 5.4); ctx.lineTo(x, y + 7.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Santa hat: red cone flopped to one side, white fur brim and bobble
    ctx.fillStyle = hat; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x - 8, y - 4.4); ctx.quadraticCurveTo(x - 3, y - 19, x + 9, y - 13);
    ctx.quadraticCurveTo(x + 5.5, y - 9, x + 8, y - 4.4); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8eb';
    ctx.beginPath(); ctx.roundRect(x - 9.2, y - 7, 18.4, 4.6, 2.3); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 9.4, y - 12.6, 2.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Santa's sleigh: gold runners, red tub with a green bench, and a rocket booster lying on the
  // rear deck. Everything is placed from the sleigh's rear (X) and its height above the rail (Z).
  _drawSleigh(ctx, iso, sl, time) {
    const X = this.sleighX;
    const Z = this.sleighZ;
    const { y0, y1, cy } = sl;
    const state = this.sleighState;
    const S = (a, y, z) => isoToScreen(iso, X + a, y, Z + z);
    const rumble = state === 'countdown' || state === 'boost';

    ctx.save();
    if (rumble) ctx.translate(Math.sin(time * 90) * 1.1, Math.cos(time * 76) * 0.8);

    // Shadow on the floor (fades as the sleigh climbs)
    if (X < 470 && Z < 240) {
      const fade = clamp(1 - Z / 240, 0, 1);
      const x1s = Math.min(X + sl.len + 6, 520);
      this._poly(ctx, iso, [[X - 20, y0 + 6, 0], [x1s, y0 + 6, 0], [x1s, y1 + 8, 0], [X - 20, y1 + 8, 0]], `rgba(20, 12, 10, ${0.26 * fade})`, null, 0);
    }

    // Crane chains while the spare is lowered into place
    if (state === 'lowering') {
      ctx.strokeStyle = INK; ctx.lineWidth = 3.4; ctx.setLineDash([5, 4]);
      for (const a of [22, 96]) {
        const p = S(a, cy, 44);
        ctx.beginPath(); ctx.moveTo(p.sx, p.sy); ctx.lineTo(p.sx, p.sy - 900); ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Booster flame: a pilot light when parked, a roaring plume at launch
    const flameLen = state === 'boost' || state === 'flight' ? 96 + Math.sin(time * 60) * 16
      : state === 'countdown' ? 16 + (1 - this.sleighT / COUNTDOWN_SECONDS) * 34 + Math.sin(time * 50) * 4
        : state === 'lowering' ? 0
          : 10 + Math.sin(time * 17) * 2.5 + this.pilotFlare * 14;
    if (flameLen > 0) {
      const b = S(sl.nozzleA - 2, cy, sl.rocketZ);
      const tip = S(sl.nozzleA - 2 - flameLen, cy, sl.rocketZ - flameLen * 0.1);
      const dx = tip.sx - b.sx, dy = tip.sy - b.sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const plume = (w, k, col) => {
        const tx = b.sx + dx * k, ty = b.sy + dy * k;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(b.sx + nx * w, b.sy + ny * w);
        ctx.quadraticCurveTo(b.sx + dx * k * 0.45 + nx * w * 1.5, b.sy + dy * k * 0.45 + ny * w * 1.5, tx, ty);
        ctx.quadraticCurveTo(b.sx + dx * k * 0.45 - nx * w * 1.5, b.sy + dy * k * 0.45 - ny * w * 1.5, b.sx - nx * w, b.sy - ny * w);
        ctx.closePath(); ctx.fill();
      };
      const wide = 5 + Math.min(8, flameLen * 0.08);
      ctx.fillStyle = 'rgba(255, 170, 70, 0.28)';
      ctx.beginPath(); ctx.arc(b.sx + dx * 0.3, b.sy + dy * 0.3, 10 + flameLen * 0.3, 0, Math.PI * 2); ctx.fill();
      plume(wide, 1, '#ff8c1a');
      plume(wide * 0.6, 0.66, '#ffe98a');
      if (flameLen > 40) plume(wide * 0.3, 0.4, '#ffffff');
    }

    const runner = (yy) => {
      const p0 = S(2, yy, 4), p1 = S(100, yy, 4), ct = S(124, yy, 4), p2 = S(120, yy, 28), p3 = S(110, yy, 36);
      const trace = () => {
        ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy);
        ctx.quadraticCurveTo(ct.sx, ct.sy, p2.sx, p2.sy); ctx.lineTo(p3.sx, p3.sy);
      };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 7; trace(); ctx.stroke();
      ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 3.4; trace(); ctx.stroke();
      for (const a of [24, 84]) {
        const s0 = S(a, yy, 4), s1 = S(a, yy, 16);
        ctx.strokeStyle = INK; ctx.lineWidth = 5.4;
        ctx.beginPath(); ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy); ctx.stroke();
        ctx.strokeStyle = '#c99a22'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy); ctx.stroke();
      }
    };

    runner(y0 + 6);

    // Engine deck bolted to the back of the tub, braced down to the runners
    const dark = { top: '#b93229', left: '#96241d', right: '#7a1d17' };
    for (const yy of [y0 + 6, y1 - 6]) {
      const b0 = S(-16, yy, 4), b1 = S(-8, cy + (yy < cy ? -12 : 12), 24);
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 5.6;
      ctx.beginPath(); ctx.moveTo(b0.sx, b0.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
      ctx.strokeStyle = '#c99a22'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(b0.sx, b0.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
    }
    this._isoBox(ctx, iso, X - 22, cy - 15, Z + 24, X + 8, cy + 15, Z + sl.seatZ, dark, 2.4);

    // Tub, with a raised curled dash at the front
    const by0 = y0 + 4, by1 = y1 - 4;
    this._isoBox(ctx, iso, X + 8, by0, Z + 14, X + 108, by1, Z + sl.seatZ, SLEIGH_RED, 2.6);
    this._poly(ctx, iso, [[X + 8, by1 + 0.5, Z + 22], [X + 108, by1 + 0.5, Z + 22], [X + 108, by1 + 0.5, Z + 28], [X + 8, by1 + 0.5, Z + 28]], '#f4c542', INK, 1.5);
    this._poly(ctx, iso, [[X + 108.5, by0, Z + 22], [X + 108.5, by1, Z + 22], [X + 108.5, by1, Z + 28], [X + 108.5, by0, Z + 28]], '#c99a22', INK, 1.5);
    // Seat well and green bench back
    this._poly(ctx, iso, [[X + sl.seatA0, by0 + 6, Z + sl.seatZ + 0.5], [X + sl.seatA1, by0 + 6, Z + sl.seatZ + 0.5], [X + sl.seatA1, by1 - 6, Z + sl.seatZ + 0.5], [X + sl.seatA0, by1 - 6, Z + sl.seatZ + 0.5]], '#5a1512', INK, 1.8);
    this._isoBox(ctx, iso, X + 30, by0 + 4, Z + sl.seatZ, X + 38, by1 - 4, Z + sl.seatZ + 16, { top: '#58b368', left: '#2f8a48', right: '#1d5e30' }, 2);

    // Passengers, back row first
    const load = this.sleighLoad;
    if (load) {
      load.items.forEach((item, k) => {
        const a = 52 + Math.floor(k / 2) * 24;
        const yy = cy + (k % 2 === 0 ? -11 : 11);
        this._drawPassenger(ctx, S(a, yy, sl.seatZ + 11), item, time, rumble);
      });
    }

    this._isoBox(ctx, iso, X + 96, by0, Z + sl.seatZ, X + 110, by1, Z + sl.seatZ + 16, { top: '#e0564a', left: '#b93229', right: '#96241d' }, 2.4);
    const curl = S(113, cy, sl.seatZ + 20);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(curl.sx, curl.sy, 5.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Rocket booster cradled on the engine deck: two saddles under it, gold straps bolted down
    // over it, the nozzle hanging off the back and the nose tucked in behind the bench
    const rz = Z + sl.rocketZ;
    const zDeck = Z + sl.seatZ;
    const rr = 9.5;
    const steel = { top: '#7d8794', left: '#5a6370', right: '#48505b' };
    for (const a of [-17, 9]) this._isoBox(ctx, iso, X + a, cy - 12, zDeck, X + a + 6, cy + 12, zDeck + 5, steel, 1.8);
    this._poly(ctx, iso, [[X - 22, cy, rz + 7], [X - 8, cy, rz + 7], [X - 27, cy, rz + 22]], '#d9382e', INK, 2);
    // Built back to front so each piece overlaps the one behind it
    const STEEL_BODY = '#c9d2dc';
    this._drawTube(ctx, iso, 'x', cy, X + sl.nozzleA, rz, 11.5, X - 22, rz, 7, '#454b57', 2.2);
    let from = -22;
    for (const a of [-13, 5]) {
      this._drawTube(ctx, iso, 'x', cy, X + from, rz, rr, X + a, rz, rr, STEEL_BODY, 2.4);
      this._drawTube(ctx, iso, 'x', cy, X + a, rz, rr + 0.9, X + a + 4, rz, rr + 0.9, '#f4c542', 1.5);
      // Strap end coming down the near side to its bolt on the deck
      this._poly(ctx, iso, [[X + a, cy + rr + 0.5, rz], [X + a + 4, cy + rr + 0.5, rz], [X + a + 4, cy + 14, zDeck], [X + a, cy + 14, zDeck]], '#f4c542', INK, 1.5);
      const bolt = S(a + 2, cy + 14, sl.seatZ + 1);
      ctx.fillStyle = '#4a515c'; ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(bolt.sx, bolt.sy, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      from = a + 4;
    }
    this._drawTube(ctx, iso, 'x', cy, X + from, rz, rr, X + 18, rz, rr, STEEL_BODY, 2.4);
    this._drawTube(ctx, iso, 'x', cy, X + 18, rz, rr, X + 28, rz, 1.5, '#d9382e', 2.2);
    this._poly(ctx, iso, [[X - 22, cy + 8, rz], [X - 8, cy + 8, rz], [X - 27, cy + 20, rz - 4]], '#b93229', INK, 2);
    const hl0 = S(-18, cy + 3, sl.rocketZ + 7.5), hl1 = S(14, cy + 3, sl.rocketZ + 7.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hl0.sx, hl0.sy); ctx.lineTo(hl1.sx, hl1.sy); ctx.stroke();

    runner(y1 - 6);

    // Seat tally
    if (load && load.items.length > 1 && state !== 'flight') {
      const n = load.items.length;
      const tag = S(64, cy, 84);
      ctx.fillStyle = n >= SLEIGH_CAPACITY ? '#ff5a1a' : '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(tag.sx - 15, tag.sy - 10, 30, 19, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.font = '700 12px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`×${n}`, tag.sx, tag.sy);
    }
    ctx.restore();
  }

  // Launch ramp at the open end of the hangar: the rails run up it and off into the night
  _drawRamp(ctx, iso, rp, rail) {
    const { x0, x1, y0, y1, topZ } = rp;
    ctx.save();
    this._poly(ctx, iso, [[x0, y1, 0], [x1, y1, 0], [x1, y1, topZ]], '#8d99a8', INK, 2.6);
    this._poly(ctx, iso, [[x1, y0, 0], [x1, y1, 0], [x1, y1, topZ], [x1, y0, topZ]], '#75818f', INK, 2.6);
    this._poly(ctx, iso, [[x0, y0, 0], [x1, y0, topZ], [x1, y1, topZ], [x0, y1, 0]], '#c9d2dc', INK, 2.6);
    // Hazard stripes down the open end
    ctx.save();
    ctx.beginPath();
    this._tracePoly(ctx, iso, [[x1, y0, 0], [x1, y1, 0], [x1, y1, topZ], [x1, y0, topZ]]);
    ctx.clip();
    for (let y = y0 - 40; y < y1; y += 18) {
      this._poly(ctx, iso, [[x1 + 0.5, y, 0], [x1 + 0.5, y + 8, 0], [x1 + 0.5, y + 8 + topZ, topZ], [x1 + 0.5, y + topZ, topZ]], '#ffd84a', null, 0);
    }
    ctx.restore();
    this._poly(ctx, iso, [[x1, y0, 0], [x1, y1, 0], [x1, y1, topZ], [x1, y0, topZ]], null, INK, 2.6);
    // Rails carried up the slope
    for (const yy of [rail.y0, rail.y1]) {
      const a = isoToScreen(iso, x0, yy, 0), b = isoToScreen(iso, x1, yy, topZ);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = INK; ctx.lineWidth = 6.4;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      ctx.strokeStyle = '#eef2f6'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy - 0.6); ctx.lineTo(b.sx, b.sy - 0.6); ctx.stroke();
    }
    ctx.restore();
  }

  _drawConsole(ctx, iso, c, time) {
    const x0 = c.x - c.half, x1 = c.x + c.half, y0 = c.y - c.half, y1 = c.y + c.half;
    const armed = this.sleighState === 'parked';
    ctx.save();
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 5, y0 + 4, 0], [x1 + 5, y1 + 5, 0], [x0 + 4, y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, c.topZ, HAZARD, 2.6);
    // Black chevrons on the two faces you can see
    ctx.save();
    ctx.beginPath();
    this._tracePoly(ctx, iso, [[x0, y1, 0], [x1, y1, 0], [x1, y1, c.topZ - 14], [x0, y1, c.topZ - 14]]);
    this._tracePoly(ctx, iso, [[x1, y0, 0], [x1, y1, 0], [x1, y1, c.topZ - 14], [x1, y0, c.topZ - 14]]);
    ctx.clip();
    for (let k = -40; k < 40; k += 14) {
      this._poly(ctx, iso, [[x0 + k, y1 + 0.5, 0], [x0 + k + 6, y1 + 0.5, 0], [x0 + k + 26, y1 + 0.5, 20], [x0 + k + 20, y1 + 0.5, 20]], '#2a2f38', null, 0);
      this._poly(ctx, iso, [[x1 + 0.5, y0 + k, 0], [x1 + 0.5, y0 + k + 6, 0], [x1 + 0.5, y0 + k + 26, 20], [x1 + 0.5, y0 + k + 20, 20]], '#2a2f38', null, 0);
    }
    ctx.restore();
    this._drawFaceLabel(ctx, iso, c.x, y1 + 1, c.topZ - 8, 'LAUNCH', 34, '#b3302b');

    // Big red mushroom button: sinks when pressed, glows when it is ready to be hit
    const press = Math.max(this.buttonPress > 0 ? Math.min(1, this.buttonPress / 0.3) : 0, Math.min(1, this.buttonDwell / 0.14));
    const bz = c.buttonZ - press * 4;
    const rx = 11 * Math.SQRT2 * iso.isoX, ry = 11 * Math.SQRT2 * iso.isoY;
    const base = isoToScreen(iso, c.x, c.y, c.topZ);
    const top = isoToScreen(iso, c.x, c.y, bz);
    if (armed) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 5);
      ctx.fillStyle = `rgba(255, 80, 60, ${0.14 + pulse * 0.2})`;
      ctx.beginPath(); ctx.ellipse(top.sx, top.sy, rx * 1.9, ry * 1.9, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#4a515c'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy, rx * 1.2, ry * 1.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#96241d';
    ctx.beginPath();
    ctx.moveTo(top.sx - rx, top.sy); ctx.lineTo(base.sx - rx, base.sy);
    ctx.ellipse(base.sx, base.sy, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(top.sx + rx, top.sy); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = armed ? '#e8402f' : '#a8463d';
    ctx.beginPath(); ctx.ellipse(top.sx, top.sy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath(); ctx.ellipse(top.sx - rx * 0.3, top.sy - ry * 0.3, rx * 0.34, ry * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawConveyor(ctx, iso, cv) {
    const { x0, x1, y0, y1, topZ } = cv;
    ctx.save();
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 5, y0 + 4, 0], [x1 + 5, y1 + 5, 0], [x0 + 4, y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, STEEL, 2.6);
    // Side rollers along the frame
    for (let y = y0 + 14; y < y1; y += 30) {
      const p = isoToScreen(iso, x1 + 0.5, y, topZ - 9);
      ctx.fillStyle = '#4a515c'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 3.4, 4.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Rubber belt with slats sliding toward the machine
    this._poly(ctx, iso, [[x0 + 5, y0, topZ + 0.5], [x1 - 5, y0, topZ + 0.5], [x1 - 5, y1 - 2, topZ + 0.5], [x0 + 5, y1 - 2, topZ + 0.5]], '#3a3f49', INK, 1.8);
    ctx.strokeStyle = 'rgba(213, 218, 224, 0.42)'; ctx.lineWidth = 2;
    const gap = 24;
    const off = this.beltPhase % gap;
    for (let y = y1 - 4 - off; y > y0 + 2; y -= gap) {
      const a = isoToScreen(iso, x0 + 6, y, topZ + 0.5), b = isoToScreen(iso, x1 - 6, y, topZ + 0.5);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();
  }

  // The Wrap-O-Matic: bodies ride in through the curtain and leave by the side chute
  _drawWrapper(ctx, iso, wr, time) {
    const { x0, x1, y0, y1, topZ } = wr;
    const busy = this.wrapFlash > 0;
    const green = { top: '#58b368', left: '#3c9a4c', right: '#2f7a3d' };
    ctx.save();
    if (busy) ctx.translate(Math.sin(time * 80) * 1.6, 0);
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 6, y0 + 4, 0], [x1 + 6, y1 + 5, 0], [x0 + 4, y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, green, 2.6);
    // Candy stripe round the top
    this._poly(ctx, iso, [[x0, y1 + 0.5, topZ - 10], [x1, y1 + 0.5, topZ - 10], [x1, y1 + 0.5, topZ - 3], [x0, y1 + 0.5, topZ - 3]], '#d9382e', INK, 1.5);
    this._poly(ctx, iso, [[x1 + 0.5, y0, topZ - 10], [x1 + 0.5, y1, topZ - 10], [x1 + 0.5, y1, topZ - 3], [x1 + 0.5, y0, topZ - 3]], '#b3302b', INK, 1.5);
    // Mouth with a rubber strip curtain
    this._poly(ctx, iso, [[wr.mouthX0, y1 + 0.5, 0], [wr.mouthX1, y1 + 0.5, 0], [wr.mouthX1, y1 + 0.5, wr.mouthZ1], [wr.mouthX0, y1 + 0.5, wr.mouthZ1]], '#141a24', INK, 2.2);
    for (let k = 0; k < 5; k++) {
      const sx = wr.mouthX0 + 2 + k * 7.4;
      const sway = busy ? Math.sin(time * 40 + k) * 4 : Math.sin(time * 2 + k) * 0.8;
      this._poly(ctx, iso, [[sx, y1 + 1, wr.mouthZ1], [sx + 5.4, y1 + 1, wr.mouthZ1], [sx + 5.4 + sway, y1 + 1, wr.mouthZ0 + 6], [sx + sway, y1 + 1, wr.mouthZ0 + 6]], k % 2 === 0 ? '#d9382e' : '#fff5e0', INK, 1.2);
    }
    this._drawFaceLabel(ctx, iso, (x0 + x1) * 0.5, y1 + 1.5, topZ - 22, 'WRAP-O-MATIC', 62, '#2f7a3d', 7.2);
    // Side chute aimed at the sleigh
    this._isoBox(ctx, iso, x1, wr.chuteY - 12, wr.chuteZ - 10, x1 + 12, wr.chuteY + 12, wr.chuteZ + 8, { top: '#ffd866', left: '#f4c542', right: '#2a2f38' }, 2);
    // Status lamp and a ribbon spool on the roof
    const lamp = isoToScreen(iso, x1 - 12, y1 - 12, topZ + 8);
    ctx.fillStyle = busy ? (Math.floor(time * 20) % 2 === 0 ? '#7dff9a' : '#ffe066') : '#b3302b'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(lamp.sx, lamp.sy, 5.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    this._drawTube(ctx, iso, 'x', y0 + 24, x0 + 14, topZ + 11, 10, x0 + 34, topZ + 11, 10, '#d9382e', 2);
    this._drawDisc(ctx, iso, 'x', y0 + 24, x0 + 34.5, topZ + 11, 10, '#f1e9d6', 1.8);
    this._drawDisc(ctx, iso, 'x', y0 + 24, x0 + 35, topZ + 11, 3, '#4a515c', 1.4);
    ctx.restore();
  }

  _drawDeicerMast(ctx, iso, d) {
    const x = d.mastX, y = d.mastY;
    ctx.save();
    this._poly(ctx, iso, [[x - 8, y - 8, 0], [x + 17, y - 8, 0], [x + 17, y + 17, 0], [x - 8, y + 17, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    // Heated fluid tank at the foot, then the striped mast
    this._isoBox(ctx, iso, x - 12, y - 12, 0, x + 12, y + 12, 26, { top: '#ffb27a', left: '#ff9a5c', right: '#e07a3c' }, 2.4);
    this._drawFaceLabel(ctx, iso, x, y + 13, 13, 'DE-ICER', 38, '#b3562a');
    this._isoBox(ctx, iso, x - 5, y - 5, 26, x + 5, y + 5, d.topZ + 4, HAZARD, 2.2);
    for (let z = 40; z < d.topZ - 6; z += 28) {
      this._poly(ctx, iso, [[x - 5, y + 5.5, z], [x + 5, y + 5.5, z + 8], [x + 5, y + 5.5, z + 18], [x - 5, y + 5.5, z + 10]], '#2a2f38', null, 0);
      this._poly(ctx, iso, [[x + 5.5, y - 5, z + 8], [x + 5.5, y + 5, z], [x + 5.5, y + 5, z + 10], [x + 5.5, y - 5, z + 18]], '#2a2f38', null, 0);
    }
    ctx.restore();
  }

  _drawDeicerArm(ctx, iso, d) {
    const y = d.mastY;
    ctx.save();
    this._isoBox(ctx, iso, d.x - 6, y - 4, d.topZ - 4, d.mastX - 5, y + 4, d.topZ + 4, HAZARD, 2.2);
    // Shower-head nozzle hanging off the end of the arm
    const neck = isoToScreen(iso, d.x, y, d.topZ - 4);
    const head = isoToScreen(iso, d.x, y, d.nozzleZ);
    ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(neck.sx, neck.sy); ctx.lineTo(head.sx, head.sy); ctx.stroke();
    ctx.strokeStyle = '#8d99a8'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(neck.sx, neck.sy); ctx.lineTo(head.sx, head.sy); ctx.stroke();
    ctx.fillStyle = '#c9d2dc'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(head.sx, head.sy, 11, 5.4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (this.deiceSpray <= 0) {
      ctx.fillStyle = '#ff9a5c';
      ctx.beginPath(); ctx.ellipse(head.sx, head.sy + 7, 2, 3.2, 0, 0, Math.PI * 2); ctx.fill();   // one hot drip
    }
    ctx.restore();
  }

  // Cone of hot orange de-icing fluid from the nozzle down to the drain
  _drawDeicerSpray(ctx, iso, d, time) {
    const top = isoToScreen(iso, d.x, d.y, d.nozzleZ - 4);
    const bot = isoToScreen(iso, d.x, d.y, 0);
    const rx = d.r * Math.SQRT2 * iso.isoX * 0.82, ry = d.r * Math.SQRT2 * iso.isoY * 0.82;
    const k = Math.min(1, this.deiceSpray / 0.2);
    ctx.save();
    ctx.globalAlpha = k;
    const g = ctx.createLinearGradient(0, top.sy, 0, bot.sy);
    g.addColorStop(0, 'rgba(255, 170, 110, 0.75)');
    g.addColorStop(1, 'rgba(255, 150, 90, 0.16)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(top.sx - 8, top.sy); ctx.lineTo(bot.sx - rx, bot.sy);
    ctx.ellipse(bot.sx, bot.sy, rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(top.sx + 8, top.sy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.8)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const u = (i / 9 - 0.5) * 2;
      const f = (time * 3.2 + i * 0.37) % 1;
      const x0s = top.sx + u * 8 + (bot.sx + u * rx - top.sx - u * 8) * f;
      const y0s = top.sy + (bot.sy - top.sy) * f;
      const x1s = top.sx + u * 8 + (bot.sx + u * rx - top.sx - u * 8) * Math.min(1, f + 0.14);
      const y1s = top.sy + (bot.sy - top.sy) * Math.min(1, f + 0.14);
      ctx.beginPath(); ctx.moveTo(x0s, y0s); ctx.lineTo(x1s, y1s); ctx.stroke();
    }
    ctx.restore();
  }

  _drawDustTankBack(ctx, iso, tank, time) {
    const rim = TANK_RIM;
    ctx.save();
    this._poly(ctx, iso, [[tank.x0 + 4, tank.y0 + 4, 0], [tank.x1 + 5, tank.y0 + 4, 0], [tank.x1 + 5, tank.y1 + 5, 0], [tank.x0 + 4, tank.y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._drawBasinBack(ctx, iso, tank, rim, TANK_COL, 2.2);
    const puff = this.dustPuff > 0 ? this.dustPuff / 0.8 : 0;
    const dz = tank.dustZ + (puff > 0 ? Math.sin(time * 26) * 2.4 * puff : 0);
    this._poly(ctx, iso, [
      [tank.x0 + rim, tank.y0 + rim, dz], [tank.x1 - rim, tank.y0 + rim, dz],
      [tank.x1 - rim, tank.y1 - rim, dz], [tank.x0 + rim, tank.y1 - rim, dz],
    ], '#ffe066', INK, 1.6);
    // Twinkling glitter on the surface
    const w = tank.x1 - tank.x0 - rim * 2 - 10;
    const d = tank.y1 - tank.y0 - rim * 2 - 10;
    for (let i = 0; i < 14; i++) {
      const u = (i * 0.618034) % 1;
      const v = (i * 0.381966 + 0.21) % 1;
      const tw = 0.5 + 0.5 * Math.sin(time * (3 + (i % 4)) + i * 1.9);
      const p = isoToScreen(iso, tank.x0 + rim + 5 + u * w, tank.y0 + rim + 5 + v * d, dz);
      const r = 1.2 + tw * 2.6 + puff * 1.5;
      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? '#fff3a8' : '#ffc94a');
      ctx.globalAlpha = 0.45 + tw * 0.55;
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - r); ctx.lineTo(p.sx + r * 0.32, p.sy - r * 0.32); ctx.lineTo(p.sx + r, p.sy);
      ctx.lineTo(p.sx + r * 0.32, p.sy + r * 0.32); ctx.lineTo(p.sx, p.sy + r); ctx.lineTo(p.sx - r * 0.32, p.sy + r * 0.32);
      ctx.lineTo(p.sx - r, p.sy); ctx.lineTo(p.sx - r * 0.32, p.sy - r * 0.32);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Hand pump behind the dust tank: pressure gauge, crank handle and a hose into the tank
  _drawPump(ctx, iso, pm, tank) {
    const { x0, x1, y0, y1, topZ } = pm;
    const cx = (x0 + x1) * 0.5;
    ctx.save();
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, SLEIGH_RED, 2.4);
    this._poly(ctx, iso, [[x0, y1 + 0.5, topZ - 8], [x1, y1 + 0.5, topZ - 8], [x1, y1 + 0.5, topZ - 3], [x0, y1 + 0.5, topZ - 3]], '#f4c542', INK, 1.4);
    const gauge = isoToScreen(iso, cx, y1 + 0.5, topZ - 18);
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(gauge.sx, gauge.sy, 6.4, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(gauge.sx, gauge.sy); ctx.lineTo(gauge.sx + 3.6, gauge.sy - 3.8); ctx.stroke();
    // Crank on top
    const h0 = isoToScreen(iso, cx, (y0 + y1) * 0.5, topZ);
    const h1 = isoToScreen(iso, cx, (y0 + y1) * 0.5, topZ + 12);
    const h2 = isoToScreen(iso, cx + 14, (y0 + y1) * 0.5, topZ + 12);
    ctx.strokeStyle = INK; ctx.lineWidth = 5.4; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(h0.sx, h0.sy); ctx.lineTo(h1.sx, h1.sy); ctx.lineTo(h2.sx, h2.sy); ctx.stroke();
    ctx.strokeStyle = '#c9d2dc'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(h0.sx, h0.sy); ctx.lineTo(h1.sx, h1.sy); ctx.lineTo(h2.sx, h2.sy); ctx.stroke();
    // Hose looping over into the tank
    const a = isoToScreen(iso, x1 - 6, y1, topZ - 26);
    const b = isoToScreen(iso, x1 + 2, tank.y0 + 16, tank.topZ + 4);
    const m = isoToScreen(iso, x1 + 14, y1 + 6, topZ + 2);
    ctx.strokeStyle = INK; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.quadraticCurveTo(m.sx, m.sy, b.sx, b.sy); ctx.stroke();
    ctx.strokeStyle = '#4a515c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.quadraticCurveTo(m.sx, m.sy, b.sx, b.sy); ctx.stroke();
    ctx.restore();
  }

  _drawToolChest(ctx, iso, tc) {
    const { x0, x1, y0, y1, topZ } = tc;
    ctx.save();
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 5, y0 + 4, 0], [x1 + 5, y1 + 5, 0], [x0 + 4, y1 + 5, 0]], 'rgba(20, 12, 10, 0.24)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, SLEIGH_RED, 2.6);
    // Drawers with steel pulls
    for (const z of [8, 20, 32]) {
      this._poly(ctx, iso, [[x0 + 4, y1 + 0.5, z], [x1 - 4, y1 + 0.5, z], [x1 - 4, y1 + 0.5, z + 9], [x0 + 4, y1 + 0.5, z + 9]], '#b93229', INK, 1.5);
      const a = isoToScreen(iso, x0 + 18, y1 + 1, z + 4.5), b = isoToScreen(iso, x1 - 18, y1 + 1, z + 4.5);
      ctx.strokeStyle = '#d5dae0'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    // An open-ended spanner left lying on top: ring at one end, jaws at the other
    const w0 = isoToScreen(iso, x0 + 12, y0 + 10, topZ + 1), w1 = isoToScreen(iso, x1 - 13, y0 + 23, topZ + 1);
    const wa = Math.atan2(w1.sy - w0.sy, w1.sx - w0.sx);
    const jawR = 5.2;
    const hx0 = w0.sx + Math.cos(wa) * 4, hy0 = w0.sy + Math.sin(wa) * 4;
    const hx1 = w1.sx - Math.cos(wa) * (jawR - 1), hy1 = w1.sy - Math.sin(wa) * (jawR - 1);
    const spanner = (ink) => {
      ctx.lineCap = 'butt';
      ctx.strokeStyle = ink ? INK : '#c9d2dc';
      ctx.lineWidth = ink ? 7 : 3.6;
      ctx.beginPath(); ctx.moveTo(hx0, hy0); ctx.lineTo(hx1, hy1); ctx.stroke();
      ctx.lineWidth = ink ? 6.4 : 3.2;
      ctx.beginPath(); ctx.arc(w1.sx, w1.sy, jawR, wa + 0.62, wa + Math.PI * 2 - 0.62); ctx.stroke();   // open jaws
      ctx.lineWidth = ink ? 5.6 : 2.6;
      ctx.beginPath(); ctx.arc(w0.sx, w0.sy, 3.6, 0, Math.PI * 2); ctx.stroke();                         // ring end
    };
    spanner(true);
    spanner(false);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(hx0, hy0 - 0.9); ctx.lineTo(hx1, hy1 - 0.9); ctx.stroke();
    ctx.restore();
  }
}
