// Cozy storybook 2.5D Isometric North Pole Reindeer Stables diorama extending BaseIsoScene:
// Cutaway timber barn, swinging barn gate spawner, two golden hay bays (flammable!),
// razor-sharp hanging icicles along the eaves, hanging wrought-iron oil lantern (fire),
// two electrified North Pole light poles (high-voltage X-ray shocks), watering trough,
// breakable frosted barn window, and mixed quadruped Reindeer + stablehand Elves!

import { clamp, isoToScreen, setPointVel3D } from '../physics.js';
import { BaseIsoScene, INK } from './baseScene.js';
import { Elf, resolveFloorPoint, drawCarrot } from '../actors/elf.js';
import { Reindeer } from '../actors/reindeer.js';
import { pick, rand } from '../actors/ragdoll.js';

const MAX_STABLE_ACTORS = 16;
const TROUGH_WOOD = { top: '#8c562c', left: '#704320', right: '#5c3619', innerLeft: '#784823', innerRight: '#63391b' };

// Carrot heap layout: [dx, dy, dz, screenAngle (tip direction), length, colour index, flipped],
// sorted so the back / bottom carrots are drawn first. Flipped carrots lie leaves-outward.
const CARROT_PILE = [
  [-20, -20, 3, -2.6, 22, 1, 0], [-2, -24, 3, -0.5, 22, 0, 1], [-24, -2, 3, 2.7, 22, 2, 0], [16, -20, 3, -0.2, 23, 1, 0],
  [-20, 16, 3, 3.0, 23, 0, 1], [-8, -8, 9, -1.0, 22, 2, 0], [6, -6, 9, 0.5, 23, 0, 1], [-8, 8, 9, 2.4, 22, 1, 0],
  [22, -2, 3, 0.35, 23, 2, 0], [-2, 22, 3, 2.8, 23, 1, 0], [20, 16, 3, 0.7, 22, 0, 1], [8, 24, 3, 1.9, 22, 2, 0],
  [24, 24, 2, 1.2, 21, 1, 0], [0, 0, 15, -0.35, 24, 0, 0], [4, 6, 13, 2.9, 22, 2, 1], [8, 8, 8, 0.9, 22, 1, 0],
  [26, -22, 2, -0.6, 21, 0, 1], [-22, 26, 2, 2.2, 21, 2, 0], [26, 6, 2, 0.15, 21, 1, 1], [12, 14, 9, 0.4, 22, 2, 0],
  [-14, 0, 12, -2.9, 22, 0, 1], [14, 26, 2, 1.5, 20, 0, 1],
].sort((a, b) => (a[0] + a[1] + a[2] * 2.5) - (b[0] + b[1] + b[2] * 2.5));

export class StablesScene extends BaseIsoScene {
  constructor() {
    super({
      id: 'stables',
      name: 'Reindeer Stables',
      shortName: 'Stables',
      plaqueTitle: 'STABLE INCIDENTS',
      hintText: 'psst… you can pick up the reindeer & elves',
      spawnLabel: 'More Reindeer',
      doorHintText: 'psst… tap the barn gate for more reindeer',
      musicTheme: 'stables',
    });

    this.windows = [
      {
        id: 'left', wall: 'left', a0: 274, a1: 376, z0: 98, z1: 184, hasMoon: true, broken: false,
        repairStand: { x: 46, y: 325, face: Math.PI, wp: { x: 6, y: 325, z: 120 } },
      },
    ];

    // Live hazard animation & fire states
    this.poleShock = { pole_front: 0 };
    this.lanternSwing = 0;
    this.lanternVel = 0;
    this.lanternFlare = 0;
    this.hayFire = { bay_right: 0 };
    this.hayBounce = { bay_right: 0 };
    this.troughSplash = 0;
  }

  getEffectsConfig() {
    return { roomW: 520, roomD: 520, wallH: 212, doorW: 124, doorH: 112, doorShape: 'rect' };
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

  triggerPoleShock(poleId) {
    this.poleShock[poleId] = Math.max(this.poleShock[poleId] || 0, 0.58);
  }

  triggerLanternHit(velKick = 4.2) {
    this.lanternVel += (Math.random() < 0.5 ? -1 : 1) * velKick;
    this.lanternFlare = Math.max(this.lanternFlare, 0.65);
  }

  igniteHayBay(bayId, bay, iso, fx, audio) {
    const wasBurning = (this.hayFire[bayId] || 0) > 0;
    this.hayFire[bayId] = Math.max(this.hayFire[bayId] || 0, 12.0);
    if (!wasBurning) {
      audio.playFireWhoosh();
      fx.emitFlame3D(bay.centerX, bay.centerY, bay.topZ + 8, 12);
      fx.emitSmoke3D(bay.centerX, bay.centerY, bay.topZ + 18, 5);
      fx.addShake(6);
      const scr = isoToScreen(iso, bay.centerX, bay.centerY, bay.topZ + 28);
      fx.addImpactPopup(scr.sx, scr.sy - 14, 'HAY FIRE!!', '#ff6b00');
    }
  }

  getLayout(worldW, worldH, opts = {}) {
    const base = this.computeBaseLayout(worldW, worldH, opts);
    const { iso } = base;

    // Swinging Barn Gate on Back-Right wall (y = 0)
    const door = { x0: 144, x1: 268, y: 0, h: 112, spawnX: 206, spawnY: 54, shape: 'rect' };

    // HAZARD 1: Hanging Oil Lantern on wrought-iron wall bracket (Back-Left corner)
    const lantern = {
      x: 62, y: 56, z: 88, r: 30, mountZ: 132,
    };

    // WALK-IN REINDEER STALLS (2 open-front timber stables along Back-Left wall that reindeer walk into!)
    // Obstacles/colliders are slightly wider in Y than the visual railing so actors never overlap the railing AABB!
    const stallWalls = [
      { id: 'sw_top', x0: 0, x1: 138, y0: 104, y1: 120, visY0: 108, visY1: 116, topZ: 54 },
      { id: 'sw_mid', x0: 0, x1: 138, y0: 244, y1: 260, visY0: 248, visY1: 256, topZ: 54 },
      { id: 'sw_bot', x0: 0, x1: 138, y0: 384, y1: 400, visY0: 388, visY1: 396, topZ: 54 },
    ];
    const stalls = [
      {
        id: 'stall_1',
        x0: 0, x1: 138, y0: 120, y1: 244,
        insideX: 78, insideY: 182,
        entryX: 168, entryY: 182,
        face: 0,
      },
      {
        id: 'stall_2',
        x0: 0, x1: 138, y0: 260, y1: 384,
        insideX: 78, insideY: 322,
        entryX: 168, entryY: 322,
        face: 0,
      },
    ];

    // HAZARD 2: Single Golden Hay Bay (soft landing + straw burst + catches fire from burning actors!)
    const hayBays = [
      {
        id: 'bay_right',
        x0: 382, x1: 504, y0: 218, y1: 352, topZ: 34,
        centerX: 443, centerY: 285,
        grazeX: 350, grazeY: 285, grazeFace: 0,
        burning: (this.hayFire.bay_right || 0) > 0,
      },
    ];

    // HAZARD 3: Razor-Sharp Hanging Icicles flush along the underside of both snowy roof eaves!
    const icicles = [
      { id: 'ic_l1', x: 15, y: 142, baseZ: 204, tipZ: 146, hanging: true, kind: 'icicle' },
      { id: 'ic_l2', x: 15, y: 182, baseZ: 204, tipZ: 134, hanging: true, kind: 'icicle' },
      { id: 'ic_l3', x: 15, y: 222, baseZ: 204, tipZ: 146, hanging: true, kind: 'icicle' },
      { id: 'ic_r1', x: 334, y: 15, baseZ: 204, tipZ: 146, hanging: true, kind: 'icicle' },
      { id: 'ic_r2', x: 376, y: 15, baseZ: 204, tipZ: 134, hanging: true, kind: 'icicle' },
      { id: 'ic_r3', x: 418, y: 15, baseZ: 204, tipZ: 146, hanging: true, kind: 'icicle' },
    ];

    // HAZARD 4: Single High-Voltage Electrified North Pole Yard Light Pole!
    const lightPoles = [
      { id: 'pole_front', x: 56, y: 470, r: 24, h: 152, centerZ: 76 },
    ];

    // Interactive Watering Trough (ploppable water basin!) & Carrot Crate
    const trough = {
      x0: 312, x1: 446, y0: 20, y1: 96,
      floorZ: 10, waterZ: 31, topZ: 38,
      centerX: 379, centerY: 58,
    };
    const carrotCrate = { x0: 292, x1: 360, y0: 418, y1: 484, topZ: 38, centerX: 326, centerY: 451 };

    const obstacles = [
      ...stallWalls.map((w) => ({ id: w.id, kind: 'rect', x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 })),
      { id: 'bay_right', kind: 'rect', x0: 382, x1: 504, y0: 218, y1: 352 },
      { id: 'trough', kind: 'rect', x0: trough.x0, x1: trough.x1, y0: trough.y0, y1: trough.y1 },
      { id: 'carrotCrate', kind: 'rect', x0: carrotCrate.x0, x1: carrotCrate.x1, y0: carrotCrate.y0, y1: carrotCrate.y1 },
      { id: 'pole_front', kind: 'circle', x: 56, y: 470, r: 28 },
    ];

    // Stablehand Elf Stations
    const stations = [
      { id: 'pitch_right', x: 364, y: 285, face: 0, kind: 'pitch_hay', tools: ['pitchfork'], workPoint: { x: 402, y: 285, z: 36 }, weight: 2.2, nextChain: 'deliver' },
      { id: 'tend_stall_1', x: 156, y: 182, face: Math.PI, kind: 'groom_stall', tools: ['curryBrush', 'carrot'], workPoint: { x: 112, y: 182, z: 36 }, weight: 1.9 },
      { id: 'tend_stall_2', x: 156, y: 322, face: Math.PI, kind: 'groom_stall', tools: ['pitchfork', 'carrot'], workPoint: { x: 112, y: 322, z: 36 }, weight: 1.9 },
      { id: 'trough_fill', x: 379, y: 114, face: -Math.PI * 0.5, kind: 'fill_trough', tools: ['bucket'], workPoint: { x: 379, y: 66, z: 36 }, weight: 1.6 },
      { id: 'carrot_fetch', x: 268, y: 451, face: 0, kind: 'feed_carrot', tools: ['carrot'], workPoint: { x: 308, y: 451, z: 42 }, weight: 1.8, isDelivery: true, deliveryProp: 'carrot' },
      { id: 'gate_check', x: 206, y: 64, face: -Math.PI * 0.5, kind: 'check_gate', tools: ['list', 'hammer'], workPoint: { x: 206, y: 14, z: 54 }, weight: 1.2 },
    ];

    const hidingSpots = [
      { id: 'hide_trough', x: 296, y: 54, coverX: 379, coverY: 54, peekFace: 1.4 },
      { id: 'hide_stall_1', x: 36, y: 144, coverX: 100, coverY: 246, peekFace: 0.4 },
      { id: 'hide_stall_2', x: 36, y: 286, coverX: 100, coverY: 386, peekFace: 0.4 },
      { id: 'hide_bay_r_top', x: 443, y: 192, coverX: 443, coverY: 285, peekFace: 2.2 },
      { id: 'hide_carrot', x: 326, y: 394, coverX: 326, coverY: 451, peekFace: 2.2 },
    ];

    return {
      ...base,
      door,
      lantern,
      stallWalls,
      stalls,
      hayBays,
      icicles,
      lightPoles,
      trough,
      carrotCrate,
      windows: this.windows,
      obstacles,
      stations,
      hidingSpots,
    };
  }

  getGrabHoverZ(mx, my, layout) {
    const { iso, lantern, icicles, lightPoles, hayBays, windows } = layout;

    // Snap smoothly onto hanging icicle tips when lifting actors up to the eaves!
    for (const ic of icicles) {
      const s = isoToScreen(iso, ic.x, ic.y, ic.tipZ);
      if (Math.hypot(mx - s.sx, my - s.sy) < 58) return ic.tipZ + 4;
    }

    // Snap onto the hanging oil lantern
    const lScr = isoToScreen(iso, lantern.x, lantern.y, lantern.z);
    if (Math.hypot(mx - lScr.sx, my - lScr.sy) < 68) return lantern.z;

    // Snap onto either electrified light pole
    for (const pole of lightPoles) {
      const pScr = isoToScreen(iso, pole.x, pole.y, pole.centerZ);
      if (Math.hypot(mx - pScr.sx, my - pScr.sy) < 72) return pole.centerZ;
    }

    // Snap smoothly onto hay bays
    for (const bay of hayBays) {
      const bScr = isoToScreen(iso, bay.centerX, bay.centerY, bay.topZ + 10);
      if (Math.hypot(mx - bScr.sx, my - bScr.sy) < 76) return bay.topZ + 22;
    }

    // Snap smoothly over the Watering Trough so you can plop reindeer & elves right into the water!
    if (layout.trough) {
      const tr = layout.trough;
      const tScr = isoToScreen(iso, tr.centerX, tr.centerY, tr.waterZ);
      if (Math.hypot(mx - tScr.sx, my - tScr.sy) < 72) return tr.waterZ + 6;
    }

    if (windows) {
      for (const win of windows) {
        const midA = (win.a0 + win.a1) * 0.5;
        const midZ = (win.z0 + win.z1) * 0.5;
        const ws = isoToScreen(iso, 0, midA, midZ);
        if (Math.hypot(mx - ws.sx, my - ws.sy) < 72) return midZ;
      }
    }

    return 56;
  }

  collideActorHazards(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, lantern, lightPoles, icicles, hayBays } = env.layout;

    // HAZARD 1: Hanging Oil Lantern (Fire!)
    if (lantern && Math.hypot(pt.x - lantern.x, pt.y - lantern.y, pt.z - lantern.z) < lantern.r + pt.r + 6) {
      const wasBurning = pt.fire;
      actor.ignite(iso, fx, audio, { silent: true, ptIndex: i });
      if (!wasBurning || this.lanternFlare <= 0.1) {
        audio.playLanternFlare();
        this.triggerLanternHit(5.2);
        fx.emitFlame3D(lantern.x, lantern.y, lantern.z, 10);
        fx.burstSparks3D(lantern.x, lantern.y, lantern.z, 10);
        const lScr = isoToScreen(iso, lantern.x, lantern.y, lantern.z + 18);
        fx.addImpactPopup(lScr.sx, lScr.sy - 14, 'FWOOSH!', '#ff8c00');
      }
    }

    // HAZARD 4: Electrified North Pole Light Poles (×2)
    if (lightPoles && actor.canShockPoint(i)) {
      for (const pole of lightPoles) {
        if (Math.hypot(pt.x - pole.x, pt.y - pole.y) < pole.r + pt.r + 6 && pt.z >= 0 && pt.z <= pole.h) {
          actor.shock(pole.x, pole.y, pole.centerZ, iso, fx, audio, onDeath, actor.held > 0, () => this.triggerPoleShock(pole.id), i);
          break;
        }
      }
    }

    // HAZARD 3: Razor-Sharp Hanging Icicles (Impale & dangle overhead — works while flung OR lifted onto them!)
    if (icicles && !pt.impaledOn && actor.isImpaleEligiblePoint(i)) {
      const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
      if (speed > 130 || actor.held > 0) {
        for (const ic of icicles) {
          if (Math.hypot(pt.x - ic.x, pt.y - ic.y, pt.z - ic.tipZ) < 28) {
            actor.impaleOn(i, ic, iso, fx, audio, onDeath);
            break;
          }
        }
      }
    }

    // WATERING TROUGH: Plop into the chilly water basin (splash + buoyancy + extinguishes fire!)
    const { trough } = env.layout;
    if (trough && pt.x > trough.x0 + 6 && pt.x < trough.x1 - 6 && pt.y > trough.y0 + 6 && pt.y < trough.y1 - 6 && pt.z < trough.waterZ + 6) {
      // Gentle water drag & buoyancy inside the basin
      if (!pt.pin) {
        const drag = 0.94;
        pt.px = pt.x - (pt.x - pt.px) * drag;
        pt.py = pt.y - (pt.y - pt.py) * drag;
        pt.pz = pt.z - (pt.z - pt.pz) * 0.90;
      }
      if (i > 2 && pt.fire && actor.isLoosePoint(i)) actor.extinguishPiece(i);
      if (i <= 2) {
        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (pt.fire) {
          actor.extinguishPiece(i);
          this.troughSplash = Math.max(this.troughSplash, 0.85);
          audio.playWaterSplash();
          fx.burstWater3D(pt.x, pt.y, trough.waterZ, 24);
          fx.emitSmoke3D(pt.x, pt.y, trough.waterZ + 12, 8);
          const scr = isoToScreen(iso, pt.x, pt.y, trough.topZ + 18);
          fx.addImpactPopup(scr.sx, scr.sy - 14, 'PSHHH!', '#bfefff');
          actor.waterCooldown = 0.55;
        } else if (actor.waterCooldown <= 0 && (speed > 95 || actor.held > 0)) {
          actor.waterCooldown = 0.50;
          this.troughSplash = Math.max(this.troughSplash, 0.75);
          audio.playWaterSplash();
          fx.burstWater3D(pt.x, pt.y, trough.waterZ, 26);
          const scr = isoToScreen(iso, pt.x, pt.y, trough.topZ + 18);
          fx.addImpactPopup(scr.sx, scr.sy - 14, pick(['SPLASH!', 'PLOP!']), '#62ccff');
        }
      }
    }

    // HAZARD 2: Golden Hay Bays (soft toss + straw burst + fire chain reaction!)
    if (hayBays && i <= 2) {
      for (const bay of hayBays) {
        const inBay =
          pt.x >= bay.x0 + 4 && pt.x <= bay.x1 - 4 &&
          pt.y >= bay.y0 + 4 && pt.y <= bay.y1 - 4 &&
          pt.z >= 0 && pt.z <= bay.topZ + 22;
        if (!inBay) continue;

        if (pt.fire) {
          this.igniteHayBay(bay.id, bay, iso, fx, audio);
        } else if ((this.hayFire[bay.id] || 0) > 0) {
          actor.ignite(iso, fx, audio, { ptIndex: i });
        }

        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (actor.hayCooldown <= 0 && speed > 140) {
          actor.hayCooldown = 0.45;
          this.hayBounce[bay.id] = 0.35;
          audio.playHayPoof();
          fx.burstStraw3D(pt.x, pt.y, bay.topZ + 4, 22);
          const scr = isoToScreen(iso, pt.x, pt.y, bay.topZ + 20);
          fx.addImpactPopup(scr.sx, scr.sy - 14, pick(['POOF!', 'HAY!!']), '#f4c542');
        }
      }
    }

    return false;
  }

  collideActorFurniture(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, stallWalls, hayBays, trough, carrotCrate } = env.layout;

    // Solid 3D Wooden Stall Partition Walls (reindeer can be slammed against or vaulted over them!)
    if (stallWalls) {
      for (const sw of stallWalls) {
        this.collidePointWithBox(actor, pt, i, sw, dt, iso, fx, audio, onDeath);
      }
    }

    // Plush hay beds inside the bay: soft cushioned landing & damping!
    if (hayBays) {
      for (const bay of hayBays) {
        const inXY = pt.x > bay.x0 - pt.r * 0.4 && pt.x < bay.x1 + pt.r * 0.4 && pt.y > bay.y0 - pt.r * 0.4 && pt.y < bay.y1 + pt.r * 0.4;
        if (inXY && pt.z < bay.topZ + pt.r && pt.pz >= bay.topZ - 16) {
          const vn = pt.pz - pt.z;
          pt.z = bay.topZ + pt.r;
          if (vn > 0) {
            pt.pz = pt.z - vn * 0.16; // soft cushion!
          }
          pt.px = pt.x - (pt.x - pt.px) * 0.76;
          pt.py = pt.y - (pt.y - pt.py) * 0.76;
        }
      }
    }

    // Watering Trough: hollow open-top water basin! Actors plop right INSIDE down to floorZ,
    // held in by solid walls that limbs drape over rather than pass through.
    if (trough) this.collideBasin(actor, pt, i, trough, 8, dt, iso, fx, audio, onDeath);
    if (carrotCrate) {
      if (i === 0) this.collideBonesWithBox(actor, carrotCrate);
      this.collidePointWithBox(actor, pt, i, carrotCrate, dt, iso, fx, audio, onDeath);
    }
  }

  spawnInitialActors(layout) {
    const actors = [];
    const reindeerCount = layout.isCompact ? 3 : 4;
    const elfCount = layout.isCompact ? 2 : 3;

    // Start 2 reindeer right INSIDE the walk-in stalls, 1 grazing at the Hay Bay, and 1 strolling the aisle!
    const rdSpawns = [
      { x: 78, y: 182, face: 0, stallId: 'stall_1', bayId: null, grazing: true, isRudolph: true },
      { x: 78, y: 322, face: 0, stallId: 'stall_2', bayId: null, grazing: true, isRudolph: false },
      { x: 344, y: 285, face: 0, stallId: null, bayId: 'bay_right', grazing: true, isRudolph: false },
      { x: 248, y: 158, face: 1.2, stallId: null, bayId: null, grazing: false, isRudolph: false },
    ];
    for (let i = 0; i < reindeerCount; i++) {
      const sp = rdSpawns[i % rdSpawns.length];
      const safe = resolveFloorPoint(sp.x, sp.y, layout.walkBounds, layout.obstacles, 20);
      const deer = new Reindeer(safe.x, safe.y, {
        heading: sp.face,
        isRudolph: sp.isRudolph,
        bayId: sp.bayId,
        stallId: sp.stallId,
      });
      if (sp.grazing) {
        deer.state = 'work';
        deer.aiMode = sp.stallId ? 'in_stall' : 'graze';
        deer.moving = false;
        deer.goalX = safe.x;
        deer.goalY = safe.y;
        deer.goalFace = sp.face;
        deer.stateTimer = 3.5 + Math.random() * 4.5;
      }
      actors.push(deer);
    }

    // Spawn stablehand elves tending hay, carrots & gate
    const stations = layout.stations || [];
    for (let i = 0; i < elfCount; i++) {
      const st = stations[i % stations.length];
      const tool = st.tools && st.tools.length > 0 ? st.tools[0] : 'pitchfork';
      const elf = new Elf(st.x, st.y, {
        heading: st.face,
        prop: tool,
        isStablehand: true,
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
      elf.stateTimer = 2.5 + Math.random() * 4.0;
      actors.push(elf);
    }

    return actors;
  }

  _evictOldestDeadIfFull(actors) {
    if (actors.length < MAX_STABLE_ACTORS) return true;
    const oldestDeadIdx = actors.findIndex((e) => e.dead && e.held === 0);
    if (oldestDeadIdx !== -1) {
      actors.splice(oldestDeadIdx, 1);
      return true;
    }
    return false;
  }

  spawnReindeerFromGate(actors, layout, fx, audio, playGateSfx = true) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.45);
    if (playGateSfx) audio.playBarnGate();

    const { door } = layout;
    const hasRudolph = actors.some((a) => a.species === 'reindeer' && a.alive && a.isRudolph);
    const deer = new Reindeer(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + (Math.random() - 0.5) * 0.45,
      isRudolph: !hasRudolph && Math.random() < 0.45,
      spawnDrop: true,
      zOffset: 8,
      vx: (Math.random() - 0.5) * 120,
      vy: 230 + Math.random() * 110,
      vz: 190 + Math.random() * 90,
    });
    fx.emitDust3D(door.spawnX, door.spawnY, 22, 9, '#f4d9a6');
    fx.burstStraw3D(door.spawnX, door.spawnY, 18, 7);
    const scr = isoToScreen(layout.iso, deer.head.x, deer.head.y, deer.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 46, deer.isRudolph ? 'Rudolph here!' : '*snort!*', false, deer.head);
    actors.push(deer);
  }

  spawnElfFromGate(actors, layout, fx, audio) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.32);

    const { door } = layout;
    const elf = new Elf(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + (Math.random() - 0.5) * 0.5,
      prop: 'pitchfork',
      isStablehand: true,
      spawnDrop: true,
      zOffset: 10,
      vx: (Math.random() - 0.5) * 120,
      vy: 220 + Math.random() * 110,
      vz: 240 + Math.random() * 100,
    });
    fx.emitDust3D(door.spawnX, door.spawnY, 22, 6, '#fff5e1');
    const scr = isoToScreen(layout.iso, elf.head.x, elf.head.y, elf.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Fresh hay!', false, elf.head);
    actors.push(elf);
  }

  spawnActorFromDoor(actors, layout, fx, audio, ringBell = true) {
    this.spawnReindeerFromGate(actors, layout, fx, audio, ringBell);
  }

  autoMaintainPopulation(dt, actors, layout, fx, audio, state) {
    const targetReindeer = layout.isCompact ? 3 : 4;
    const targetElves = layout.isCompact ? 2 : 3;
    const aliveReindeer = actors.filter((a) => a.species === 'reindeer' && a.alive).length;
    const aliveElves = actors.filter((a) => a.species === 'elf' && a.alive).length;

    if (aliveReindeer < targetReindeer || aliveElves < targetElves) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        if (aliveReindeer < targetReindeer) {
          this.spawnReindeerFromGate(actors, layout, fx, audio, aliveReindeer === 0);
        } else {
          this.spawnElfFromGate(actors, layout, fx, audio);
        }
        state.spawnTimer = 1.9 + Math.random() * 1.8;
      }
    } else {
      state.spawnTimer = 1.5;
    }
  }

  update(dt, ctxObj = {}) {
    this.updateBase(dt);
    for (const key of Object.keys(this.poleShock)) {
      if (this.poleShock[key] > 0) this.poleShock[key] = Math.max(0, this.poleShock[key] - dt);
    }
    if (this.lanternFlare > 0) this.lanternFlare = Math.max(0, this.lanternFlare - dt);
    if (this.troughSplash > 0) this.troughSplash = Math.max(0, this.troughSplash - dt);

    // Damped pendulum physics for the hanging oil lantern
    const lAcc = -42 * this.lanternSwing - 3.6 * this.lanternVel;
    this.lanternVel += lAcc * dt;
    this.lanternSwing = clamp(this.lanternSwing + this.lanternVel * dt, -0.75, 0.75);

    // Hay bay fires & bounce squash timers
    const { layout, fx } = ctxObj;
    for (const key of Object.keys(this.hayBounce)) {
      if (this.hayBounce[key] > 0) this.hayBounce[key] = Math.max(0, this.hayBounce[key] - dt);
    }
    for (const key of Object.keys(this.hayFire)) {
      if (this.hayFire[key] > 0) {
        this.hayFire[key] = Math.max(0, this.hayFire[key] - dt);
        if (layout && fx && !ctxObj.counterOnly) {
          const bay = layout.hayBays.find((b) => b.id === key);
          if (bay) {
            if (Math.random() < dt * 28) {
              fx.emitFlame3D(bay.centerX + rand(-34, 34), bay.centerY + rand(-34, 34), bay.topZ + 4, 1);
            }
            if (Math.random() < dt * 14) {
              fx.emitSmoke3D(bay.centerX + rand(-28, 28), bay.centerY + rand(-28, 28), bay.topZ + 14, 1);
            }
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
      poleShock: { ...this.poleShock },
      hayFire: { ...this.hayFire },
      lanternFlare: Number(this.lanternFlare.toFixed(2)),
      troughSplash: Number(this.troughSplash.toFixed(2)),
      windows: this.windows.map((w) => ({ id: w.id, broken: w.broken })),
    };
  }

  // Cute X-eyed antlered reindeer icon for the Stable Incidents casualty plaque!
  _drawPlaqueIcon(ctx, x, y, sideFits) {
    const r = sideFits ? 9.5 : 8;
    ctx.save();
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    // Tiny antlers
    ctx.beginPath();
    ctx.moveTo(x - 4, y - r + 1); ctx.lineTo(x - 8, y - r - 6);
    ctx.moveTo(x + 4, y - r + 1); ctx.lineTo(x + 8, y - r - 6);
    ctx.stroke();
    ctx.fillStyle = '#9c6036';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Red nose dot
    ctx.fillStyle = '#e0312b';
    ctx.beginPath(); ctx.arc(x, y + 3, 2.5, 0, Math.PI * 2); ctx.fill();
    // X eyes
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 3); ctx.lineTo(x - 1.5, y + 0.5);
    ctx.moveTo(x - 1.5, y - 3); ctx.lineTo(x - 5, y + 0.5);
    ctx.moveTo(x + 1.5, y - 3); ctx.lineTo(x + 5, y + 0.5);
    ctx.moveTo(x + 5, y - 3); ctx.lineTo(x + 1.5, y + 0.5);
    ctx.stroke();
    ctx.restore();
  }

  // ---- Layer 1: Isometric Cutaway Timber Barn Shell ----
  renderBackdrop(ctx, layout, time) {
    super.renderBackdrop(ctx, layout, time, ['#223047', '#192238', '#0e1326']);
  }

  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    this._renderCachedShell(ctx, layout, time, skipBackdrop, this._renderStaticShell, this._renderDynamicShell);
  }

  _renderStaticShell(ctx, layout) {
    const { iso, door, windows } = layout;
    const { roomW, roomD, wallH } = iso;

    // Floating drop shadow under barn slab
    this._poly(ctx, iso, [[0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34]], 'rgba(8, 5, 12, 0.45)', null, 0);

    // Cutaway Barn Floor Slab thickness (weathered dark oak + snow trim!)
    const slabD = 22;
    this._poly(ctx, iso, [[0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD]], '#5c341d', INK, 3);
    this._poly(ctx, iso, [[roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD]], '#472615', INK, 3);

    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);

    // Back-Left Barn Wall (rich warm red-brown barn timber!)
    const blTop = isoToScreen(iso, 0, 0, wallH);
    const blBot = isoToScreen(iso, 0, roomD, 0);
    const blGrad = ctx.createLinearGradient(blTop.sx, blTop.sy, blBot.sx, blBot.sy);
    blGrad.addColorStop(0, '#964b2e');
    blGrad.addColorStop(0.55, '#ad5b39');
    blGrad.addColorStop(1, '#874126');

    ctx.save();
    if (brokenLeftWins.length > 0) {
      ctx.beginPath();
      this._tracePoly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]]);
      for (const w of brokenLeftWins) {
        this._tracePoly(ctx, iso, [[0, w.a0, w.z0], [0, w.a1, w.z0], [0, w.a1, w.z1], [0, w.a0, w.z1]]);
      }
      ctx.clip('evenodd');
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], blGrad, INK, 3);
    ctx.strokeStyle = 'rgba(42, 20, 12, 0.34)';
    ctx.lineWidth = 2.2;
    for (let y = 44; y < roomD; y += 44) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, 0, y, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    // Back-Right Barn Wall
    const brGrad = ctx.createLinearGradient(blTop.sx, blTop.sy, isoToScreen(iso, roomW, 0, 0).sx, isoToScreen(iso, roomW, 0, 0).sy);
    brGrad.addColorStop(0, '#a65635');
    brGrad.addColorStop(0.55, '#bd6842');
    brGrad.addColorStop(1, '#984c2e');
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], brGrad, INK, 3);
    ctx.strokeStyle = 'rgba(42, 20, 12, 0.32)';
    ctx.lineWidth = 2.2;
    for (let x = 44; x < roomW; x += 44) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, 0, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Crisp wall borders & lower timber kickboard
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);

    const kickH = 62;
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, kickH], [0, 0, kickH]], '#7a4626', INK, 2);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, kickH], [0, 0, kickH]], '#8a502c', INK, 2);

    // Snow-dusted roof eave caps along top of both back walls!
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH]], '#e8f4ff', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH]], '#f2f9ff', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH]], '#542c17', INK, 2.8);
    this._poly(ctx, iso, [[roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH]], '#4a2614', INK, 2.8);

    // Heavy timber eave beams overhanging slightly inside where the icicles hang!
    this._isoBox(ctx, iso, 0, 0, wallH - 12, 18, roomD, wallH, { top: '#e8f4ff', left: '#6e3d1e', right: '#5e3218' }, 2.2);
    this._isoBox(ctx, iso, 0, 0, wallH - 12, roomW, 18, wallH, { top: '#f2f9ff', left: '#7a4522', right: '#633519' }, 2.2);

    // Stable Floor (warm packed barn planks + scattered golden straw wisps!)
    const fTop = isoToScreen(iso, 0, 0, 0);
    const fBot = isoToScreen(iso, roomW, roomD, 0);
    const floorGrad = ctx.createLinearGradient(fTop.sx, fTop.sy, fBot.sx, fBot.sy);
    floorGrad.addColorStop(0, '#96653e');
    floorGrad.addColorStop(0.5, '#865734');
    floorGrad.addColorStop(1, '#734829');
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]], floorGrad, INK, 3);

    ctx.save();
    ctx.beginPath();
    for (const [fx, fy] of [[0, 0], [roomW, 0], [roomW, roomD], [0, roomD]]) {
      const pt = isoToScreen(iso, fx, fy, 0);
      if (fx === 0 && fy === 0) ctx.moveTo(pt.sx, pt.sy);
      else ctx.lineTo(pt.sx, pt.sy);
    }
    ctx.closePath();
    ctx.clip();

    // Barn planks
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.30)';
    ctx.lineWidth = 2;
    for (let x = 52; x < roomW; x += 52) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, roomD, 0);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Cozy golden straw bedding inside each walk-in reindeer stall!
    for (const st of layout.stalls || []) {
      const pad = 10;
      this._poly(ctx, iso, [
        [st.x0 + 6, st.y0 + pad, 0.5],
        [st.x1 - pad, st.y0 + pad, 0.5],
        [st.x1 - pad, st.y1 - pad, 0.5],
        [st.x0 + 6, st.y1 - pad, 0.5],
      ], 'rgba(232, 186, 74, 0.52)', 'rgba(138, 92, 34, 0.35)', 1.6);
    }

    // Scattered cozy straw wisps across the stable aisle
    ctx.strokeStyle = 'rgba(244, 201, 93, 0.55)';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    const wisps = [
      [175, 152, 12, 0.4], [190, 224, 15, -0.3], [260, 295, 13, 0.8], [322, 240, 14, -0.5],
      [215, 360, 12, 0.2], [355, 320, 15, 0.6], [150, 310, 11, -0.7], [295, 148, 13, 0.3],
      [230, 112, 12, -0.4], [340, 185, 14, 0.5], [195, 425, 13, -0.2], [320, 405, 12, 0.7],
    ];
    for (const [wx, wy, len, ang] of wisps) {
      const p = isoToScreen(iso, wx, wy, 0);
      ctx.beginPath();
      ctx.moveTo(p.sx - Math.cos(ang) * len * 0.5, p.sy - Math.sin(ang) * len * 0.3);
      ctx.lineTo(p.sx + Math.cos(ang) * len * 0.5, p.sy + Math.sin(ang) * len * 0.3);
      ctx.stroke();
    }
    ctx.restore();

    // Breakable Barn Window on Back-Left wall (static sky/moon/shards/frame)
    for (const win of windows || this.windows) {
      this._drawBarnWindowStatic(ctx, iso, win);
    }

    // Swinging Barn Gate frame & "STABLES" sign on Back-Right wall
    this._drawBarnGateFrame(ctx, iso, door);

    // Festive Christmas Wreath & Garland
    this._drawWallWreath(ctx, iso, 72, 2, 144);
    this._drawWallGarland(ctx, iso, 'left', 398, 508, 176, { swags: 2, sag: 9 });
  }

  _renderDynamicShell(ctx, layout, time) {
    const { iso, lantern, hayBays, windows } = layout;

    // Warm golden glow pooling on floor beneath oil lantern (and any burning hay bay!)
    ctx.save();
    this._clipFloorDiamond(ctx, iso);
    const lGlow = isoToScreen(iso, lantern.x + 14, lantern.y + 14, 0);
    const lRad = 155 * (0.94 + Math.sin(time * 11) * 0.05);
    const lg = ctx.createRadialGradient(lGlow.sx, lGlow.sy, 10, lGlow.sx, lGlow.sy, lRad);
    lg.addColorStop(0, 'rgba(255, 182, 64, 0.34)');
    lg.addColorStop(0.6, 'rgba(255, 130, 32, 0.12)');
    lg.addColorStop(1, 'rgba(255, 130, 32, 0)');
    ctx.fillStyle = lg;
    ctx.fillRect(lGlow.sx - lRad, lGlow.sy - lRad, lRad * 2, lRad * 2);

    for (const bay of hayBays) {
      if ((this.hayFire[bay.id] || 0) > 0) {
        const bg = isoToScreen(iso, bay.centerX, bay.centerY, 0);
        const fg = ctx.createRadialGradient(bg.sx, bg.sy, 16, bg.sx, bg.sy, 175);
        fg.addColorStop(0, 'rgba(255, 140, 24, 0.44)');
        fg.addColorStop(1, 'rgba(255, 100, 20, 0)');
        ctx.fillStyle = fg;
        ctx.fillRect(bg.sx - 175, bg.sy - 175, 350, 350);
      }
    }
    ctx.restore();

    for (const win of windows || this.windows) {
      this._drawBarnWindowDynamic(ctx, iso, win, time);
    }
    this._drawWallStockings(ctx, iso, 'left', [446, 474, 502], 132, time, ['#d9382e', '#3c9a4c', '#f4c542']);
    this._drawWallLights(ctx, iso, 'right', 286, 512, 124, time, { segs: 3, sag: 24, seed: 3 });
  }

  _drawWallWreath(ctx, iso, x, y, z) {
    const p = isoToScreen(iso, x, y, z);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.strokeStyle = INK; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 18, -0.22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#3c8c4a'; ctx.lineWidth = 6.5;
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 18, -0.22, 0, Math.PI * 2); ctx.stroke();
    // Red bow at top
    ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(-5, -17, 5, 3, -0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(5, -17, 5, 3, 0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawBarnWindowStatic(ctx, iso, win) {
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
      sky.addColorStop(0, '#101d3b');
      sky.addColorStop(1, '#264575');
      ctx.fillStyle = sky; ctx.fill();

      const mp = wPt(0.35, 0.72);
      ctx.fillStyle = '#ffe98a';
      ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#192b52';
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

    ctx.strokeStyle = '#633519'; ctx.lineWidth = 5;
    if (!broken) {
      const midA = (a0 + a1) * 0.5, midZ = (z0 + z1) * 0.5;
      const v0 = pt(midA, z0), v1 = pt(midA, z1), hL = pt(a0, midZ), hR = pt(a1, midZ);
      ctx.beginPath(); ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy); ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy); ctx.stroke();
    }

    ctx.strokeStyle = '#633519'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy); ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();

    this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 10, a1 + 6, z0 + 2, { top: '#f4f9ff', left: '#824623', right: '#6e3a1c' }, 2.2);
    ctx.restore();
  }

  _drawBarnWindowDynamic(ctx, iso, win, time) {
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

    const midA = (a0 + a1) * 0.5, midZ = (z0 + z1) * 0.5;
    const v0 = pt(midA, z0), v1 = pt(midA, z1), hL = pt(a0, midZ), hR = pt(a1, midZ);
    ctx.strokeStyle = '#633519'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy); ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy); ctx.stroke();
    ctx.restore();
  }

  _drawBarnGateFrame(ctx, iso, door) {
    const { x0, x1, h } = door;
    const midX = (x0 + x1) * 0.5;
    // Snowy twilight paddock opening behind the barn gate!
    this._poly(ctx, iso, [[x0, 0, 0], [x1, 0, 0], [x1, 0, h], [x0, 0, h]], '#18243d', INK, 3.0);
    // Snowy drift peeking at bottom of open paddock
    this._poly(ctx, iso, [[x0 + 2, 0, 0], [x1 - 2, 0, 0], [x1 - 2, 0, 18], [x0 + 2, 0, 14]], '#dceeff', null, 0);
    // Sturdy timber header beam
    this._isoBox(ctx, iso, x0 - 8, 0, h, x1 + 8, 12, h + 14, { top: '#e8f4ff', left: '#754120', right: '#5e3218' }, 2.4);

    // "STABLES" wooden plaque above barn gate
    const pl = isoToScreen(iso, midX, 4, h + 24);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#f4d39e'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-34, -9, 68, 18, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#8b261e'; ctx.font = '700 9.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('STABLES', 0, 0.5);
    ctx.save(); ctx.scale(0.5, 0.5);
    this._drawHollySprig(ctx, -70, -16, -0.3);
    this._drawHollySprig(ctx, 70, -16, 0.3);
    ctx.restore();
    ctx.restore();
  }

  // Swinging slatted wooden Barn Gate leaf with sticky 3D-projected blood splatters!
  renderDoorLeaf(ctx, layout, doorBloodCanvas = null) {
    const { iso, door } = layout;
    const { x0, x1, h } = door;
    const w = x1 - x0;

    const openAngle = this.getDoorOpenAngle();
    const cosA = Math.cos(openAngle);
    const sinA = Math.sin(openAngle);
    const facing = cosA - sinA;

    const leafX1 = x0 + w * cosA;
    const leafY1 = w * sinA;
    const leafPts = [[x0, 0, 0], [x0, 0, h], [leafX1, leafY1, h], [leafX1, leafY1, 0]];

    if (openAngle > 0.04) {
      const thick = 6;
      const bx1 = leafX1 + sinA * thick;
      const by1 = leafY1 - cosA * thick;
      this._poly(ctx, iso, [[leafX1, leafY1, 0], [bx1, by1, 0], [bx1, by1, h], [leafX1, leafY1, h]], '#4f2915', INK, 2.2);
    }

    if (facing > 0.02) {
      this._poly(ctx, iso, leafPts, '#8c4b27', null, 0);

      // Diagonal barn-gate X-brace & horizontal rails
      const lerpP = (u, z) => isoToScreen(iso, x0 + (leafX1 - x0) * u, leafY1 * u, z);
      ctx.save();
      ctx.strokeStyle = '#6b361a';
      ctx.lineWidth = 5;
      ctx.beginPath();
      const b0 = lerpP(0.06, 8), b1 = lerpP(0.94, h - 8), b2 = lerpP(0.06, h - 8), b3 = lerpP(0.94, 8);
      ctx.moveTo(b0.sx, b0.sy); ctx.lineTo(b1.sx, b1.sy);
      ctx.moveTo(b2.sx, b2.sy); ctx.lineTo(b3.sx, b3.sy);
      ctx.stroke();
      for (const rz of [14, h * 0.5, h - 14]) {
        const r0 = lerpP(0, rz), r1 = lerpP(1, rz);
        ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(r0.sx, r0.sy); ctx.lineTo(r1.sx, r1.sy); ctx.stroke();
      }
      ctx.restore();

      if (doorBloodCanvas) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < leafPts.length; i++) {
          const p = isoToScreen(iso, leafPts[i][0], leafPts[i][1], leafPts[i][2]);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.closePath();
        ctx.clip();
        const origin = isoToScreen(iso, x0, 0, h);
        ctx.transform((cosA - sinA) * iso.isoX, (cosA + sinA) * iso.isoY, 0, 1, origin.sx, origin.sy);
        ctx.drawImage(doorBloodCanvas, 0, 0, w, h);
        ctx.restore();
      }

      this._poly(ctx, iso, leafPts, null, INK, 2.8);

      // Iron latch ring
      const latch = lerpP(0.84, 52);
      ctx.fillStyle = '#3a4047'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(latch.sx, latch.sy, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (facing < -0.02) {
      this._poly(ctx, iso, leafPts, '#6e3a1d', INK, 2.8);
    }
  }

  // ---- Depth-Sorted 3D Isometric Stable Furniture & Hazards ----
  getDepthRenderables(layout, time) {
    const { iso, lantern, stallWalls, hayBays, icicles, lightPoles, trough, carrotCrate } = layout;
    const list = [
      {
        x0: lantern.x - 16, x1: lantern.x + 16,
        y0: lantern.y - 16, y1: lantern.y + 16,
        z0: lantern.z - 22, z1: lantern.mountZ + 12,
        draw: (ctx) => this._drawOilLantern(ctx, iso, lantern, time),
      },
      {
        // Watering trough back/interior basin + water surface (renders BEHIND submerged actors!)
        x0: trough.x0, x1: trough.x1 - 8,
        y0: trough.y0, y1: trough.y1 - 8,
        z0: 0, z1: trough.waterZ,
        draw: (ctx) => this._drawWaterTroughBack(ctx, iso, trough, time),
      },
      {
        // Watering trough front-left rim wall (renders IN FRONT OF submerged actors!)
        x0: trough.x0, x1: trough.x1,
        y0: trough.y1 - 8, y1: trough.y1,
        z0: 0, z1: trough.topZ,
        draw: (ctx) => this._drawWaterTroughFrontLeft(ctx, iso, trough),
      },
      {
        // Watering trough front-right rim wall (renders IN FRONT OF submerged actors!)
        x0: trough.x1 - 8, x1: trough.x1,
        y0: trough.y0, y1: trough.y1,
        z0: 0, z1: trough.topZ,
        draw: (ctx) => this._drawWaterTroughFrontRight(ctx, iso, trough),
      },
      {
        x0: carrotCrate.x0, x1: carrotCrate.x1,
        y0: carrotCrate.y0, y1: carrotCrate.y1,
        z0: 0, z1: carrotCrate.topZ + 20,
        draw: (ctx) => this._drawCarrotBarrel(ctx, iso, carrotCrate),
      },
    ];

    // Split each stall divider into 3 short 3D segments along X so isometric depth-sorting
    // stays pixel-exact for actors standing in front of, behind, or jumping over any part of the railing!
    for (const sw of stallWalls || []) {
      const vy0 = sw.visY0 ?? sw.y0;
      const vy1 = sw.visY1 ?? sw.y1;
      const segs = [
        { x0: sw.x0, x1: 44, isPost: false },
        { x0: 44, x1: 88, isPost: false },
        { x0: 88, x1: sw.x1 - 14, isPost: false },
        { x0: sw.x1 - 14, x1: sw.x1, isPost: true },
      ];
      for (const seg of segs) {
        list.push({
          x0: seg.x0, x1: seg.x1,
          y0: vy0, y1: vy1,
          z0: 0, z1: seg.isPost ? sw.topZ + 8 : sw.topZ,
          draw: (ctx) => seg.isPost
            ? this._drawStallPost(ctx, iso, seg.x0, seg.x1, vy0, vy1, sw.topZ)
            : this._drawStallDividerSeg(ctx, iso, seg.x0, seg.x1, vy0, vy1, sw.topZ),
        });
      }
    }

    for (const bay of hayBays) {
      list.push({
        x0: bay.x0, x1: bay.x1,
        y0: bay.y0, y1: bay.y1,
        z0: 0, z1: bay.topZ + 14,
        draw: (ctx) => this._drawHayBay(ctx, iso, bay, time),
      });
    }

    for (const pole of lightPoles) {
      list.push({
        x0: pole.x - 16, x1: pole.x + 16,
        y0: pole.y - 16, y1: pole.y + 16,
        z0: 0, z1: pole.h + 16,
        draw: (ctx) => this._drawElectricLightPole(ctx, iso, pole, time),
      });
    }

    for (let i = 0; i < icicles.length; i++) {
      const ic = icicles[i];
      list.push({
        x0: ic.x - 10, x1: ic.x + 10,
        y0: ic.y - 10, y1: ic.y + 10,
        z0: ic.tipZ, z1: ic.baseZ,
        draw: (ctx) => this._drawHangingIcicle(ctx, iso, ic, i, time),
      });
    }

    return list;
  }

  _drawStallDividerSeg(ctx, iso, x0, x1, y0, y1, topZ) {
    ctx.save();
    // Floor shadow along base of railing segment
    this._poly(ctx, iso, [
      [x0, y1, 0], [x1, y1, 0], [x1, y1 + 7, 0], [x0, y1 + 7, 0],
    ], 'rgba(42, 23, 16, 0.22)', null, 0);

    // Lower solid oak kick-wall (0..32)
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, 32, {
      top: '#9c5f32', left: '#854c24', right: '#6e3d1c',
    }, 2.2);

    // Horizontal board seam on front-left face
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.42)';
    ctx.lineWidth = 1.8;
    const s0 = isoToScreen(iso, x0, y1, 16);
    const s1 = isoToScreen(iso, x1, y1, 16);
    ctx.beginPath(); ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy); ctx.stroke();

    // Vertical wrought-iron stall bars between lower wall & top rail (32..topZ-6)
    const barZ0 = 32;
    const barZ1 = topZ - 6;
    const midY = (y0 + y1) * 0.5;
    ctx.strokeStyle = INK; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    for (const frac of [0.28, 0.72]) {
      const bx = x0 + (x1 - x0) * frac;
      const a = isoToScreen(iso, bx, midY, barZ0);
      const b = isoToScreen(iso, bx, midY, barZ1);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Top timber cap rail (topZ-6..topZ)
    this._isoBox(ctx, iso, x0, y0, topZ - 6, x1, y1, topZ, {
      top: '#b87640', left: '#94582b', right: '#784520',
    }, 2.1);

    ctx.restore();
  }

  _drawStallPost(ctx, iso, x0, x1, y0, y1, topZ) {
    ctx.save();
    // Ground drop shadow under post
    this._poly(ctx, iso, [
      [x0, y1, 0], [x1 + 5, y1, 0], [x1 + 5, y1 + 7, 0], [x0, y1 + 7, 0],
    ], 'rgba(42, 23, 16, 0.24)', null, 0);

    // Square front timber gatepost with brass finial cap
    this._isoBox(ctx, iso, x0, y0 - 1, 0, x1, y1 + 1, topZ + 8, {
      top: '#c4864b', left: '#8b5128', right: '#70401e',
    }, 2.4);
    const finial = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, topZ + 12);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(finial.sx, finial.sy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Red Christmas bow tied round the top of the gatepost
    const bow = isoToScreen(iso, x1 + 0.5, (y0 + y1) * 0.5, topZ - 4);
    this._drawBow(ctx, bow.sx, bow.sy, 0.62);
    ctx.restore();
  }

  _drawHayBay(ctx, iso, bay, time) {
    const { x0, x1, y0, y1, topZ } = bay;
    const burning = (this.hayFire[bay.id] || 0) > 0;
    const squash = (this.hayBounce[bay.id] || 0) * 14;
    const hayZ = Math.max(20, topZ - squash);

    ctx.save();
    // Ground drop shadow
    this._poly(ctx, iso, [[x0 + 5, y0 + 5, 0], [x1 + 5, y0 + 5, 0], [x1 + 5, y1 + 5, 0], [x0 + 5, y1 + 5, 0]], 'rgba(42, 23, 16, 0.25)', null, 0);

    // Timber stall divider box walls (low open bay curb)
    const wallZ = 24;
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, wallZ, { top: '#8b5128', left: '#73411e', right: '#5e3418' }, 2.6);

    // Corner wooden stall posts
    const pW = 12;
    const postCols = { top: '#a86939', left: '#7d4722', right: '#66381a' };
    this._isoBox(ctx, iso, x0, y0, wallZ, x0 + pW, y0 + pW, 56, postCols, 2.2);
    this._isoBox(ctx, iso, x1 - pW, y0, wallZ, x1, y0 + pW, 56, postCols, 2.2);
    this._isoBox(ctx, iso, x0, y1 - pW, wallZ, x0 + pW, y1, 56, postCols, 2.2);
    this._isoBox(ctx, iso, x1 - pW, y1 - pW, wallZ, x1, y1, 56, postCols, 2.2);

    // Lush stacked golden hay bales inside the bay!
    const inset = 9;
    const hayCols = burning
      ? { top: '#d97828', left: '#a84b1c', right: '#8c3b15' }
      : { top: '#f5cc62', left: '#dfb045', right: '#c99832' };
    this._isoBox(ctx, iso, x0 + inset, y0 + inset, wallZ - 6, x1 - inset, y1 - inset, hayZ, hayCols, 2.4);

    // Twine bindings across the hay bale
    const midX = (x0 + x1) * 0.5;
    const midY = (y0 + y1) * 0.5;
    ctx.strokeStyle = '#73411e'; ctx.lineWidth = 2.2;
    for (const f of [-22, 22]) {
      const a = isoToScreen(iso, x0 + inset, midY + f, hayZ);
      const b = isoToScreen(iso, x1 - inset, midY + f, hayZ);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Tufted straw spikes poking around the top edge
    const cTop = isoToScreen(iso, midX, midY, hayZ);
    ctx.strokeStyle = burning ? '#ffae34' : '#ffe082';
    ctx.lineWidth = 2.0; ctx.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      const sx = cTop.sx + Math.cos(a) * 26;
      const sy = cTop.sy + Math.sin(a) * 12;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * 8, sy - 5); ctx.stroke();
    }

    // "HAY" tag on front stall board
    const tag = isoToScreen(iso, midX, y1 + 1, 12);
    ctx.save();
    ctx.translate(tag.sx, tag.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = burning ? '#d9382e' : '#fff5e0';
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-20, -7.5, 40, 15, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = burning ? '#fff5e0' : '#8b5128';
    ctx.font = '700 9px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(burning ? 'FIRE!' : 'HAY', 0, 0.5);
    ctx.restore();

    // Roaring animated flames if the hay bay caught fire!
    if (burning) {
      const drawFlame = (ox, oy, fw, fh, col, phase) => {
        const sway = Math.sin(time * 13 + phase) * 5;
        const stretch = 1 + Math.cos(time * 17 + phase) * 0.14;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cTop.sx + ox - fw * 0.5, cTop.sy + oy);
        ctx.quadraticCurveTo(cTop.sx + ox - fw * 0.6, cTop.sy + oy - fh * 0.5, cTop.sx + ox + sway, cTop.sy + oy - fh * stretch);
        ctx.quadraticCurveTo(cTop.sx + ox + fw * 0.6, cTop.sy + oy - fh * 0.5, cTop.sx + ox + fw * 0.5, cTop.sy + oy);
        ctx.closePath();
        ctx.fill();
      };
      drawFlame(-22, 2, 26, 48, '#e63917', 0.4);
      drawFlame(22, -2, 26, 46, '#e63917', 2.0);
      drawFlame(0, 0, 38, 66, '#ff6b00', 1.1);
      drawFlame(0, 3, 22, 42, '#ffd000', 3.1);
    }

    ctx.restore();
  }

  _drawOilLantern(ctx, iso, lantern, time) {
    const wallAnchor = isoToScreen(iso, 2, lantern.y, lantern.mountZ);
    const hook = isoToScreen(iso, lantern.x, lantern.y, lantern.mountZ);
    const flare = this.lanternFlare > 0;
    const sway = this.lanternSwing + Math.sin(time * 2.2) * 0.05;

    ctx.save();
    // Wrought-iron wall bracket arm
    ctx.strokeStyle = INK; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(wallAnchor.sx, wallAnchor.sy); ctx.lineTo(hook.sx, hook.sy); ctx.stroke();
    ctx.strokeStyle = '#3c434a'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(wallAnchor.sx, wallAnchor.sy); ctx.lineTo(hook.sx, hook.sy); ctx.stroke();

    // Diagonal iron scroll brace
    const wallBrace = isoToScreen(iso, 2, lantern.y, lantern.mountZ - 26);
    ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(wallBrace.sx, wallBrace.sy); ctx.quadraticCurveTo((wallAnchor.sx + hook.sx) * 0.5, wallAnchor.sy + 14, hook.sx - 8, hook.sy + 2); ctx.stroke();

    // Swinging Oil Lantern body hanging down from hook!
    const hangLen = lantern.mountZ - lantern.z;
    ctx.translate(hook.sx, hook.sy);
    ctx.rotate(sway);

    // Chain
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, hangLen - 16); ctx.stroke();

    ctx.translate(0, hangLen);

    // Warm fire aura
    const glowR = flare ? 72 : 46 + Math.sin(time * 12) * 4;
    const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, glowR);
    aura.addColorStop(0, flare ? 'rgba(255, 195, 50, 0.85)' : 'rgba(255, 185, 64, 0.52)');
    aura.addColorStop(0.55, 'rgba(255, 115, 25, 0.22)');
    aura.addColorStop(1, 'rgba(255, 115, 25, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(0, 0, glowR, 0, Math.PI * 2); ctx.fill();

    // Brass cap & bottom oil reservoir
    ctx.fillStyle = '#c9932c'; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(0, -14, 11, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-12, 10, 24, 9, 4); ctx.fill(); ctx.stroke();

    // Glowing glass globe
    ctx.fillStyle = '#fff3b0'; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.roundRect(-10, -13, 20, 24, 7); ctx.fill(); ctx.stroke();

    // Flickering inner flame
    const fH = (flare ? 18 : 13) + Math.sin(time * 18) * 2.2;
    ctx.fillStyle = '#ff6b00';
    ctx.beginPath();
    ctx.moveTo(-5, 8); ctx.quadraticCurveTo(0, 8 - fH, 5, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff9c4';
    ctx.beginPath();
    ctx.moveTo(-2.5, 8); ctx.quadraticCurveTo(0, 8 - fH * 0.65, 2.5, 8); ctx.closePath(); ctx.fill();

    // Protective wire cage bars
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-5, -13); ctx.lineTo(-5, 10);
    ctx.moveTo(5, -13); ctx.lineTo(5, 10);
    ctx.stroke();

    ctx.restore();
  }

  _drawHangingIcicle(ctx, iso, ic, i, time) {
    const top = isoToScreen(iso, ic.x, ic.y, ic.baseZ);
    const tip = isoToScreen(iso, ic.x, ic.y, ic.tipZ);
    const w = 15;

    ctx.save();
    // Frosty snow-ice collar seamlessly anchoring the icicle right into the ceiling eave beam!
    ctx.fillStyle = '#e8f7ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(top.sx, top.sy + 1, w * 0.65, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Icy spear silhouette hanging DOWN straight from the roof eave!
    const traceIcicle = () => {
      ctx.beginPath();
      ctx.moveTo(top.sx - w * 0.55, top.sy);
      ctx.lineTo(top.sx - w * 0.35, top.sy + (tip.sy - top.sy) * 0.45);
      ctx.lineTo(tip.sx, tip.sy);
      ctx.lineTo(top.sx + w * 0.35, top.sy + (tip.sy - top.sy) * 0.45);
      ctx.lineTo(top.sx + w * 0.55, top.sy);
      ctx.closePath();
    };

    traceIcicle();
    const grad = ctx.createLinearGradient(top.sx, top.sy, tip.sx, tip.sy);
    grad.addColorStop(0, '#eefaff');
    grad.addColorStop(0.5, '#9ce2ff');
    grad.addColorStop(1, '#58c4f5');
    ctx.fillStyle = grad;
    ctx.fill();

    // Faceted bright ice highlight streak
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.beginPath();
    ctx.moveTo(top.sx - w * 0.25, top.sy + 3);
    ctx.lineTo(top.sx - w * 0.05, top.sy + 3);
    ctx.lineTo(tip.sx - 1, tip.sy - 8);
    ctx.closePath();
    ctx.fill();

    traceIcicle();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.stroke();

    // Razor glint on lower tip!
    const glint = 0.5 + 0.5 * Math.sin(time * 4.2 + i * 1.9);
    if (glint > 0.70) {
      const gs = (glint - 0.70) * 26;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tip.sx - gs, tip.sy); ctx.lineTo(tip.sx + gs, tip.sy);
      ctx.moveTo(tip.sx, tip.sy - gs); ctx.lineTo(tip.sx, tip.sy + gs);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawElectricLightPole(ctx, iso, pole, time) {
    const base = isoToScreen(iso, pole.x, pole.y, 0);
    const top = isoToScreen(iso, pole.x, pole.y, pole.h);
    const shocking = (this.poleShock[pole.id] || 0) > 0;
    const ambientZap = !shocking && Math.sin(time * 3.9 + pole.x) > 0.94;
    const jx = shocking ? (Math.random() - 0.5) * 4.2 : 0;
    const jy = shocking ? (Math.random() - 0.5) * 2.8 : 0;

    ctx.save();
    ctx.translate(jx, jy);

    // Ground shadow
    ctx.fillStyle = 'rgba(42, 23, 16, 0.26)';
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy + 2, 22, 10, 0, 0, Math.PI * 2); ctx.fill();

    // Electric aura when shocking!
    if (shocking || ambientZap) {
      const aura = ctx.createRadialGradient(base.sx, base.sy - 72, 10, base.sx, base.sy - 72, shocking ? 76 : 44);
      aura.addColorStop(0, shocking ? 'rgba(94, 242, 255, 0.55)' : 'rgba(94, 242, 255, 0.22)');
      aura.addColorStop(1, 'rgba(94, 242, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(base.sx, base.sy - 72, shocking ? 76 : 44, 0, Math.PI * 2); ctx.fill();
    }

    // Cast-iron fluted pedestal base
    ctx.fillStyle = '#333b42'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(base.sx - 15, base.sy);
    ctx.lineTo(base.sx - 9, base.sy - 24);
    ctx.lineTo(base.sx + 9, base.sy - 24);
    ctx.lineTo(base.sx + 15, base.sy);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Main dark-iron pole shaft with candy-stripe holiday garland wire coiled around it!
    ctx.strokeStyle = INK; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(base.sx, base.sy - 22); ctx.lineTo(top.sx, top.sy + 14); ctx.stroke();
    ctx.strokeStyle = '#47525c'; ctx.lineWidth = 6.2;
    ctx.beginPath(); ctx.moveTo(base.sx, base.sy - 22); ctx.lineTo(top.sx, top.sy + 14); ctx.stroke();

    // Exposed sparking junction box + yellow lightning hazard triangle!
    const boxY = base.sy - 56;
    ctx.fillStyle = '#5c6670'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(base.sx + 3, boxY - 10, 14, 18, 3); ctx.fill(); ctx.stroke();

    // Yellow high-voltage tag
    ctx.save();
    ctx.translate(base.sx - 14, base.sy - 34);
    ctx.fillStyle = shocking ? '#5ef2ff' : '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(10, 7); ctx.lineTo(-10, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(1, -5.5); ctx.lineTo(-2.5, 1); ctx.lineTo(0.5, 1); ctx.lineTo(-1, 5); ctx.lineTo(3, -1); ctx.lineTo(0, -1); ctx.closePath(); ctx.fill();
    ctx.restore();

    // Vintage North Pole Crossbar + Glowing Glass Streetlamp Head!
    ctx.strokeStyle = INK; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(top.sx - 16, top.sy + 20); ctx.lineTo(top.sx + 16, top.sy + 20); ctx.stroke();

    // Lamp glow halo
    const lg = ctx.createRadialGradient(top.sx, top.sy, 4, top.sx, top.sy, shocking ? 48 : 34);
    lg.addColorStop(0, shocking ? 'rgba(94, 242, 255, 0.85)' : 'rgba(255, 232, 130, 0.65)');
    lg.addColorStop(1, 'rgba(255, 232, 130, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(top.sx, top.sy, shocking ? 48 : 34, 0, Math.PI * 2); ctx.fill();

    // Glass lamp housing
    ctx.fillStyle = shocking ? '#a8ffff' : '#fff5c2'; ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(top.sx - 9, top.sy + 12);
    ctx.lineTo(top.sx - 13, top.sy - 8);
    ctx.lineTo(top.sx + 13, top.sy - 8);
    ctx.lineTo(top.sx + 9, top.sy + 12);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Snow-topped iron lamp cap
    ctx.fillStyle = '#333b42';
    ctx.beginPath();
    ctx.moveTo(top.sx - 16, top.sy - 8);
    ctx.lineTo(top.sx, top.sy - 20);
    ctx.lineTo(top.sx + 16, top.sy - 8);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f2f9ff';
    ctx.beginPath(); ctx.ellipse(top.sx, top.sy - 14, 9, 4, 0, 0, Math.PI * 2); ctx.fill();

    // Crackling lightning arcs up and down the pole!
    if (shocking) {
      for (let b = 0; b < 4; b++) {
        this._drawLightningBolt(
          ctx,
          base.sx + (Math.random() - 0.5) * 28,
          base.sy - 24 - Math.random() * 100,
          base.sx + (Math.random() - 0.5) * 28,
          base.sy - 24 - Math.random() * 100,
          5,
          9,
          b % 2 === 0 ? '#5ef2ff' : '#ffe866',
          2.2
        );
      }
    } else if (ambientZap) {
      this._drawLightningBolt(ctx, base.sx + 10, boxY, base.sx - 12, boxY - 34, 4, 6, '#5ef2ff', 1.6);
    }

    ctx.restore();
  }

  _drawWaterTroughBack(ctx, iso, tr, time) {
    const { x0, x1, y0, y1, topZ, waterZ } = tr;
    const rim = 8;
    ctx.save();
    // Ground drop shadow
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 4, y0 + 4, 0], [x1 + 4, y1 + 4, 0], [x0 + 4, y1 + 4, 0]], 'rgba(42, 23, 16, 0.24)', null, 0);

    // Inside faces of the far walls + far half of the rim (behind submerged actors!)
    this._drawBasinBack(ctx, iso, tr, rim, TROUGH_WOOD, 2.2);

    // Shimmering chilly blue water surface inside basin!
    const splashing = this.troughSplash > 0;
    this._poly(ctx, iso, [
      [x0 + rim, y0 + rim, waterZ], [x1 - rim, y0 + rim, waterZ],
      [x1 - rim, y1 - rim, waterZ], [x0 + rim, y1 - rim, waterZ],
    ], splashing ? '#6cc7f5' : '#56b4e9', INK, 1.6);

    // Animated water ripples (and splash rings when someone plops in!)
    const rShift = Math.sin(time * 2.5) * 7;
    const w0 = isoToScreen(iso, x0 + 26 + rShift, (y0 + y1) * 0.5, waterZ);
    const w1 = isoToScreen(iso, x0 + 66 + rShift, (y0 + y1) * 0.5, waterZ);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(w0.sx, w0.sy); ctx.lineTo(w1.sx, w1.sy); ctx.stroke();

    if (splashing) {
      const c = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, waterZ + 1);
      const frac = 1 - Math.min(1, this.troughSplash / 0.75);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.85 * (1 - frac)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(c.sx, c.sy, 14 + frac * 34, 7 + frac * 16, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawWaterTroughFrontLeft(ctx, iso, tr) {
    ctx.save();
    this._drawBasinFrontFace(ctx, iso, tr, TROUGH_WOOD, 'left', 2.4);
    ctx.restore();
  }

  _drawWaterTroughFrontRight(ctx, iso, tr) {
    ctx.save();
    this._drawBasinFrontFace(ctx, iso, tr, TROUGH_WOOD, 'right', 2.4);
    this._drawBasinFrontRim(ctx, iso, tr, 8, TROUGH_WOOD, 2.4);
    ctx.restore();
  }

  _drawCarrotBarrel(ctx, iso, cr) {
    const { x0, x1, y0, y1, topZ } = cr;
    ctx.save();
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 4, y0 + 4, 0], [x1 + 4, y1 + 4, 0], [x0 + 4, y1 + 4, 0]], 'rgba(42, 23, 16, 0.24)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, { top: '#b0713c', left: '#8f5629', right: '#784620' }, 2.6);

    // "CARROTS" stencil badge
    const tag = isoToScreen(iso, (x0 + x1) * 0.5, y1 + 1, topZ * 0.5);
    ctx.save();
    ctx.translate(tag.sx, tag.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-27, -8, 54, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e06918'; ctx.font = '700 8.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CARROTS', 0, 0.5);
    ctx.restore();

    // Open crate mouth: plank rim around a shadowed interior
    const rim = 5;
    this._poly(ctx, iso, [[x0 + rim, y0 + rim, topZ], [x1 - rim, y0 + rim, topZ], [x1 - rim, y1 - rim, topZ], [x0 + rim, y1 - rim, topZ]], '#4a2913', INK, 2);

    // Heaped pile of carrots spilling over the rim, drawn back-to-front
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    for (const [dx, dy, dz, ang, len, hue, flipped] of CARROT_PILE) {
      const sp = isoToScreen(iso, cx + dx, cy + dy, topZ + dz);
      if (flipped) drawCarrot(ctx, sp.sx + Math.cos(ang) * len * 0.5, sp.sy + Math.sin(ang) * len * 0.5, ang + Math.PI, len, hue);
      else drawCarrot(ctx, sp.sx - Math.cos(ang) * len * 0.5, sp.sy - Math.sin(ang) * len * 0.5, ang, len, hue);
    }
    ctx.restore();
  }
}
