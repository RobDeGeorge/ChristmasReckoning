// Cozy storybook 2.5D Isometric Mrs. Claus's Bakery diorama extending BaseIsoScene:
// Fresh Central-Island Bakery layout! Hero butcher-block Pastry Island + Giant Cherry-Red
// Stand Mixer in the middle of a mint-and-cream checkered tile loop, Back-Right Brick Cookie Oven
// facing forward-left, far-right arched Pantry Door, upper Back-Left arched Bakery Window with
// scalloped awning, lower Back-Left Motorized Dough Sheeter, front-bottom Copper Hot Cocoa Vat,
// far-right Tiered Pastry Rack & Flour Sack, and Chef Elves + brittle Gingerbread Men!

import { clamp, isoToScreen, setPointVel3D } from '../physics.js';
import { BaseIsoScene, INK } from './baseScene.js';
import { Elf, resolveFloorPoint } from '../actors/elf.js';
import { Gingerbread } from '../actors/gingerbread.js';
import { pick, rand } from '../actors/ragdoll.js';

const MAX_BAKERY_ACTORS = 16;
const VAT_COPPER = { top: '#f29f60', left: '#cf7438', right: '#ad5824', innerLeft: '#b55f2e', innerRight: '#9a4c22' };

export class BakeryScene extends BaseIsoScene {
  constructor() {
    super({
      id: 'bakery',
      name: "Mrs. Claus's Bakery",
      shortName: 'Bakery',
      plaqueTitle: 'KITCHEN VIOLATIONS',
      hintText: 'psst… you can pick up the chefs & gingerbread men',
      spawnLabel: 'More Cookies',
      musicTheme: 'bakery',
    });

    // Wide bakery display window on the UPPER Back-Left wall (fresh contrast to Workshop's lower window!)
    this.windows = [
      {
        id: 'left', wall: 'left', a0: 68, a1: 204, z0: 88, z1: 184, hasMoon: true, broken: false,
        repairStand: { x: 42, y: 136, face: Math.PI, wp: { x: 6, y: 136, z: 120 } },
      },
    ];

    // Live hazard animation states
    this.mixerAngle = 0;
    this.mixerBoost = 0;
    this.rollerAngle = 0;
    this.rollerFlash = 0;
    this.ovenRumble = 0;
    this.ovenGlow = 0;
    this.ovenDoorClosed = 0;
    this.cocoaSplash = 0;
    this.flourBounce = 0;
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

  triggerOvenBake(dur = 0.92) {
    this.ovenRumble = Math.max(this.ovenRumble, dur);
    this.ovenGlow = Math.max(this.ovenGlow, dur + 0.55);
    this.ovenDoorClosed = Math.max(this.ovenDoorClosed, dur - 0.06);
  }

  getLayout(worldW, worldH, opts = {}) {
    const base = this.computeBaseLayout(worldW, worldH, opts);
    const { iso } = base;
    const { wallH } = iso;

    // Swinging arched Bakery Pantry Door on the FAR RIGHT of Back-Right wall (y = 0)
    const door = { x0: 368, x1: 456, y: 0, h: 98, spawnX: 412, spawnY: 46, shape: 'arch' };

    // HAZARD 1: Brick Cookie Oven on the LEFT HALF of Back-Right wall (y = 0), facing forward-left (+Y)!
    const oven = {
      x0: 74, x1: 214, y0: 0, y1: 82, h: 136,
      mouthX: 144, mouthY: 82, mouthZ: 46,
      centerX: 144, centerY: 44, centerZ: 46,
      ejectDirX: 0, ejectDirY: 1,
      chimX: 144, chimY: 28, chimTopZ: wallH,
    };

    // HERO CENTERPIECE: Central Butcher-Block Pastry Island + HAZARD 2: Giant Cherry-Red Stand Mixer!
    const counter = {
      x0: 206, x1: 334, y0: 194, y1: 308, topZ: 58,
      centerX: 270, centerY: 251,
    };
    const mixer = {
      x: 294, y: 242, z: 62, bowlZ: 58, bowlTopZ: 96, headZ: 126, r: 36,
    };

    // HAZARD 3: Motorized Dough Sheeter / Rolling Pin Bench tucked against lower Back-Left wall!
    const roller = {
      x0: 14, x1: 108, y0: 294, y1: 418, topZ: 54,
      rollerZ: 58, centerX: 61, centerY: 356,
    };

    // HAZARD 4: Bubbling Copper Hot Cocoa Vat at the Front-Bottom open corner!
    const cocoaVat = {
      x0: 168, x1: 274, y0: 398, y1: 496,
      floorZ: 10, liquidZ: 34, topZ: 42,
      centerX: 221, centerY: 447,
    };

    // Far-Right Tiered Pastry Cooling Rack & Plump Flour Sack
    const coolingRack = {
      x0: 426, x1: 500, y0: 168, y1: 260, topZ: 48,
      centerX: 463, centerY: 214,
    };
    const flourSack = {
      x0: 422, x1: 488, y0: 326, y1: 392, topZ: 42,
      centerX: 455, centerY: 359,
    };

    const obstacles = [
      { id: 'oven', kind: 'rect', x0: oven.x0, x1: oven.x1, y0: oven.y0, y1: oven.y1 },
      { id: 'counter', kind: 'rect', x0: counter.x0, x1: counter.x1, y0: counter.y0, y1: counter.y1 },
      { id: 'roller', kind: 'rect', x0: roller.x0, x1: roller.x1, y0: roller.y0, y1: roller.y1 },
      { id: 'cocoaVat', kind: 'rect', x0: cocoaVat.x0, x1: cocoaVat.x1, y0: cocoaVat.y0, y1: cocoaVat.y1 },
      { id: 'coolingRack', kind: 'rect', x0: coolingRack.x0, x1: coolingRack.x1, y0: coolingRack.y0, y1: coolingRack.y1 },
      { id: 'flourSack', kind: 'rect', x0: flourSack.x0, x1: flourSack.x1, y0: flourSack.y0, y1: flourSack.y1 },
    ];

    const stations = [
      { id: 'island_knead', x: 180, y: 256, face: 0, kind: 'knead_dough', tools: ['rollingPin'], workPoint: { x: 226, y: 256, z: 66 }, weight: 2.3, nextChain: 'deliver' },
      { id: 'island_mixer', x: 358, y: 244, face: Math.PI, kind: 'whip_frosting', tools: ['whisk'], workPoint: { x: 306, y: 244, z: 76 }, weight: 2.0, nextChain: 'deliver' },
      { id: 'oven_check', x: 144, y: 112, face: -Math.PI * 0.5, kind: 'check_oven', tools: ['cookieTray'], workPoint: { x: 144, y: 82, z: 48 }, weight: 1.7, nextChain: 'deliver' },
      { id: 'cocoa_stir', x: 298, y: 446, face: Math.PI, kind: 'stir_cocoa', tools: ['whisk'], workPoint: { x: 248, y: 446, z: 44 }, weight: 1.6 },
      { id: 'roller_work', x: 132, y: 356, face: Math.PI, kind: 'bake_roll', tools: ['rollingPin'], workPoint: { x: 96, y: 356, z: 58 }, weight: 1.5, nextChain: 'deliver' },
      { id: 'rack_pack', x: 400, y: 214, face: 0, kind: 'pack_cookies', tools: ['cookieTray', 'whisk'], workPoint: { x: 438, y: 214, z: 52 }, weight: 2.0, isDelivery: true, deliveryProp: 'cookieTray' },
      { id: 'door_check', x: 412, y: 66, face: -Math.PI * 0.5, kind: 'check_list', tools: ['list'], workPoint: { x: 412, y: 18, z: 54 }, weight: 0.9 },
    ];

    const hidingSpots = [
      { id: 'hide_island_top', x: 270, y: 168, coverX: 270, coverY: 251, peekFace: 1.55 },
      { id: 'hide_oven_right', x: 238, y: 44, coverX: 144, coverY: 44, peekFace: 1.2 },
      { id: 'hide_roller_top', x: 60, y: 268, coverX: 60, coverY: 356, peekFace: 0.9 },
      { id: 'hide_cocoa_left', x: 142, y: 446, coverX: 221, coverY: 446, peekFace: 0.2 },
      { id: 'hide_rack_top', x: 462, y: 142, coverX: 462, coverY: 214, peekFace: 2.1 },
    ];

    return {
      ...base,
      door,
      flourSack,
      oven,
      counter,
      mixer,
      roller,
      cocoaVat,
      coolingRack,
      windows: this.windows,
      obstacles,
      stations,
      hidingSpots,
    };
  }

  getGrabHoverZ(mx, my, layout) {
    const { iso, oven, mixer, roller, cocoaVat, flourSack, windows } = layout;

    const mixScr = isoToScreen(iso, mixer.x, mixer.y, mixer.bowlZ + 22);
    if (Math.hypot(mx - mixScr.sx, my - mixScr.sy) < 76) return mixer.bowlZ + 20;

    const ovScr = isoToScreen(iso, oven.mouthX, oven.mouthY, oven.mouthZ);
    if (Math.hypot(mx - ovScr.sx, my - ovScr.sy) < 82) return oven.mouthZ;

    const rolScr = isoToScreen(iso, roller.centerX, roller.centerY, roller.rollerZ);
    if (Math.hypot(mx - rolScr.sx, my - rolScr.sy) < 76) return roller.rollerZ + 6;

    const cocScr = isoToScreen(iso, cocoaVat.centerX, cocoaVat.centerY, cocoaVat.liquidZ);
    if (Math.hypot(mx - cocScr.sx, my - cocScr.sy) < 76) return cocoaVat.liquidZ + 6;

    const flScr = isoToScreen(iso, flourSack.centerX, flourSack.centerY, flourSack.topZ);
    if (Math.hypot(mx - flScr.sx, my - flScr.sy) < 64) return flourSack.topZ + 12;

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

  onReleaseGrab(actor, gr, layout, fx, audio) {
    const { iso, oven } = layout;
    if (oven && actor.enterOven && actor.ovenCooldown <= 0) {
      const ovScr = isoToScreen(iso, oven.mouthX, oven.mouthY, oven.mouthZ);
      // A torn-off part just drops; only the body itself gets baked.
      if (Math.hypot(gr.lastScrX - ovScr.sx, gr.lastScrY - ovScr.sy) < 66 && !actor.isLoosePoint(gr.i)) {
        actor.enterOven(oven, iso, fx, audio, (d) => this.triggerOvenBake(d));
        return true;
      }
    }
    return false;
  }

  collideActorHazards(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, oven, mixer, roller, cocoaVat, flourSack } = env.layout;

    // HAZARD 1: Brick Cookie Oven (mouth faces +Y on Back-Right wall!)
    if (oven && i <= 2 && actor.ovenCooldown <= 0 && actor.held === 0) {
      if (
        pt.x >= oven.x0 + 18 && pt.x <= oven.x1 - 18 &&
        pt.y >= oven.y0 - 4 && pt.y <= oven.y1 + 22 &&
        pt.z >= 12 && pt.z <= 86 &&
        !actor.isLoosePoint(i)
      ) {
        actor.enterOven(oven, iso, fx, audio, (d) => this.triggerOvenBake(d));
        return true;
      }
    }
    if (oven && actor.held > 0 && i <= 2) {
      if (
        pt.x >= oven.x0 + 14 && pt.x <= oven.x1 - 14 &&
        pt.y <= oven.y1 + 24 &&
        pt.z >= 10 && pt.z <= 88
      ) {
        actor.ignite(iso, fx, audio, { ptIndex: i });
        this.ovenGlow = Math.max(this.ovenGlow, 0.55);
      }
    }

    // HAZARD 2: Giant Cherry-Red Planetary Stand Mixer on the Central Island!
    if (mixer) {
      const dx = pt.x - mixer.x;
      const dy = pt.y - mixer.y;
      const dXY = Math.hypot(dx, dy);
      if (dXY < mixer.r + pt.r && pt.z >= mixer.bowlZ - 8 && pt.z <= mixer.bowlTopZ + 22) {
        this.mixerBoost = Math.max(this.mixerBoost, 0.85);
        const nx = dx / (dXY || 1);
        const ny = dy / (dXY || 1);
        if (!pt.pin) {
          const swirlX = -ny * 620 + nx * 260;
          const swirlY = nx * 620 + ny * 260;
          setPointVel3D(pt, swirlX + rand(-90, 90), swirlY + rand(-90, 90), 420 + rand(60, 210));
        }
        if (i <= 2 && actor.mixerCooldown <= 0) {
          actor.mixerCooldown = 0.28;
          audio.playMixerWhirr();
          fx.burstFrosting3D(mixer.x, mixer.y, mixer.bowlTopZ, 16, -ny * 140, nx * 140, 220);
          fx.splatCustomFloor(iso, mixer.x + rand(-90, 90), mixer.y + rand(-90, 90), rand(10, 16), pick(['#fff8f2', '#ff9ebc', '#a8edd0']), 0.85);
          fx.addShake(6.5);
          const scr = isoToScreen(iso, mixer.x, mixer.y, mixer.headZ + 8);
          fx.addImpactPopup(scr.sx + rand(-14, 14), scr.sy - 14, pick(['WHIPPED!', 'MIXED!', 'FROSTED!']), '#ff9ebc');

          const snapChance = actor.species === 'gingerbread' ? 0.42 : 0.16;
          if (Math.random() < snapChance) {
            const bone = actor.findBoneForPoint(i === 0 ? 4 : 6);
            if (bone) actor.sever(bone, iso, fx, audio, onDeath);
          } else {
            actor.hurt(34, i === 0 ? 'head' : 'torso', pt, nx, ny, 0.8, iso, fx, audio, onDeath, {
              silentSplat: true,
              noPopup: true,
            });
          }
        }
      }
    }

    // HAZARD 3: Motorized Dough Sheeter / Rolling Pin Bench!
    if (roller && i <= 2) {
      const onRollers =
        pt.x >= roller.x0 - 4 && pt.x <= roller.x1 + 6 &&
        pt.y >= roller.y0 - 4 && pt.y <= roller.y1 + 4 &&
        pt.z >= roller.topZ - 14 && pt.z <= roller.topZ + 32;
      if (onRollers && actor.rollerCooldown <= 0) {
        actor.rollerCooldown = 0.65;
        this.rollerFlash = 0.55;
        // Only the piece on the rollers gets flattened and spat out, not parts lying elsewhere.
        const rolled = actor._pieceOf(i);
        if (rolled.has(2)) actor.crushedFlat = true;
        audio.playRollSquish();
        fx.burstFlour3D(roller.centerX, roller.centerY, roller.rollerZ + 8, 24);
        fx.splatCustomFloor(iso, roller.x1 + rand(18, 62), roller.centerY + rand(-34, 34), rand(14, 22), '#fffdf8', 0.72);
        fx.addShake(7.5);
        const scr = isoToScreen(iso, roller.centerX, roller.centerY, roller.rollerZ + 28);
        fx.addImpactPopup(scr.sx, scr.sy - 14, pick(['ROLLED!', 'FLAT!', 'SQUISHED!']), '#ffe066');

        // Spit flattened actor cleanly eastward (+X) into the open loop!
        for (const qi of rolled) {
          const q = actor.p[qi];
          if (q.pin) continue;
          setPointVel3D(q, 420 + rand(-50, 90), rand(-120, 120), 210 + rand(30, 110));
        }
        actor.hurt(48, 'torso', pt, 1, 0, 0.5, iso, fx, audio, onDeath, {
          silentSplat: true,
          noPopup: true,
        });
      }
    }

    // HAZARD 4: Bubbling Copper Hot Cocoa Vat (splash + marshmallows + extinguishes fire + scalds!)
    if (
      cocoaVat &&
      pt.x > cocoaVat.x0 + 6 && pt.x < cocoaVat.x1 - 6 &&
      pt.y > cocoaVat.y0 + 6 && pt.y < cocoaVat.y1 - 6 &&
      pt.z < cocoaVat.liquidZ + 8
    ) {
      if (!pt.pin) {
        const drag = 0.92;
        pt.px = pt.x - (pt.x - pt.px) * drag;
        pt.py = pt.y - (pt.y - pt.py) * drag;
        pt.pz = pt.z - (pt.z - pt.pz) * 0.88;
      }
      if (i > 2 && pt.fire && actor.isLoosePoint(i)) actor.extinguishPiece(i);
      if (i <= 2) {
        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (pt.fire) {
          actor.extinguishPiece(i);
          this.cocoaSplash = Math.max(this.cocoaSplash, 0.85);
          audio.playWaterSplash();
          fx.burstCocoa3D(pt.x, pt.y, cocoaVat.liquidZ, 24);
          fx.emitSmoke3D(pt.x, pt.y, cocoaVat.liquidZ + 12, 8);
          const scr = isoToScreen(iso, pt.x, pt.y, cocoaVat.topZ + 18);
          fx.addImpactPopup(scr.sx, scr.sy - 14, 'PSHHH!', '#fff5e0');
          actor.cocoaCooldown = 0.60;
        } else if (actor.cocoaCooldown <= 0 && (speed > 85 || actor.held > 0 || actor.alive)) {
          actor.cocoaCooldown = 0.65;
          this.cocoaSplash = Math.max(this.cocoaSplash, 0.80);
          audio.playWaterSplash();
          fx.burstCocoa3D(pt.x, pt.y, cocoaVat.liquidZ, 26);
          fx.emitSmoke3D(pt.x, pt.y, cocoaVat.liquidZ + 14, 4);
          const scr = isoToScreen(iso, pt.x, pt.y, cocoaVat.topZ + 20);
          const word = actor.species === 'gingerbread' ? pick(['DUNKED!', 'SOGGY!!']) : pick(['HOT COCOA!', 'SCALDED!']);
          fx.addImpactPopup(scr.sx, scr.sy - 14, word, '#d9934c');
          actor.hurt(actor.species === 'gingerbread' ? 26 : 16, 'torso', pt, 0, 0, 1, iso, fx, audio, onDeath, {
            silentSplat: true,
            noPopup: true,
          });
        }
      }
    }

    // Soft Flour Sack: poofy white flour burst on impact!
    if (flourSack && i <= 2 && actor.flourCooldown <= 0) {
      const onSack =
        pt.x >= flourSack.x0 - 4 && pt.x <= flourSack.x1 + 4 &&
        pt.y >= flourSack.y0 - 4 && pt.y <= flourSack.y1 + 4 &&
        pt.z >= 0 && pt.z <= flourSack.topZ + 20;
      if (onSack) {
        const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (speed > 130 || actor.held > 0) {
          actor.flourCooldown = 0.50;
          this.flourBounce = 0.36;
          audio.playHayPoof();
          fx.burstFlour3D(pt.x, pt.y, flourSack.topZ + 6, 22);
          fx.splatCustomFloor(iso, flourSack.centerX + rand(-34, 24), flourSack.centerY + rand(-24, 34), rand(12, 18), '#fffdf8', 0.68);
          const scr = isoToScreen(iso, flourSack.centerX, flourSack.centerY, flourSack.topZ + 22);
          fx.addImpactPopup(scr.sx, scr.sy - 14, pick(['POOF!', 'FLOUR!!']), '#fffdf8');
        }
      }
    }

    return false;
  }

  collideActorFurniture(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, counter, oven, roller, cocoaVat, coolingRack, flourSack } = env.layout;

    if (counter) {
      this.collidePointWithBox(actor, pt, i, counter, dt, iso, fx, audio, onDeath);
    }
    if (oven) {
      this.collidePointWithBox(actor, pt, i, { x0: oven.x0, x1: oven.x1, y0: oven.y0, y1: oven.y1, topZ: oven.h }, dt, iso, fx, audio, onDeath, { skipBack: true });
    }
    if (roller) {
      this.collidePointWithBox(actor, pt, i, roller, dt, iso, fx, audio, onDeath);
    }
    if (coolingRack) {
      this.collidePointWithBox(actor, pt, i, coolingRack, dt, iso, fx, audio, onDeath);
    }
    if (flourSack) {
      this.collidePointWithBox(actor, pt, i, flourSack, dt, iso, fx, audio, onDeath, { topRestitution: 0.14, topFriction: 0.72 });
    }

    // Hollow Copper Hot Cocoa Vat: solid walls that limbs drape over rather than pass through
    if (cocoaVat) this.collideBasin(actor, pt, i, cocoaVat, 9, dt, iso, fx, audio, onDeath);
  }

  spawnInitialActors(layout) {
    const actors = [];
    const gingerCount = layout.isCompact ? 3 : 4;
    const chefCount = layout.isCompact ? 2 : 3;

    // Spread gingerbread men cleanly around ALL FOUR sides of the central island (no initial clumping!)
    const gbSpawns = [
      { x: 112, y: 186, face: 0.45 },
      { x: 356, y: 126, face: 2.2 },
      { x: 356, y: 368, face: -2.4 },
      { x: 138, y: 452, face: -0.6 },
    ];
    for (let i = 0; i < gingerCount; i++) {
      const sp = gbSpawns[i % gbSpawns.length];
      const safe = resolveFloorPoint(sp.x, sp.y, layout.walkBounds, layout.obstacles, 18);
      const gb = new Gingerbread(safe.x, safe.y, { heading: sp.face });
      gb._pickRoamGoal(layout.walkBounds, layout.obstacles, actors);
      actors.push(gb);
    }

    const stations = layout.stations || [];
    const starterOrder = ['island_knead', 'island_mixer', 'oven_check', 'cocoa_stir'];
    for (let i = 0; i < chefCount; i++) {
      const st = stations.find((s) => s.id === starterOrder[i % starterOrder.length]) || stations[i % stations.length];
      const tool = st.tools && st.tools.length > 0 ? st.tools[0] : 'rollingPin';
      const chef = new Elf(st.x, st.y, {
        heading: st.face,
        isChef: true,
        prop: tool,
        stationId: st.id,
        workKind: st.kind,
      });
      chef.state = 'work';
      chef.aiMode = 'working';
      chef.moving = false;
      chef.workPoint = st.workPoint;
      chef.goalX = st.x;
      chef.goalY = st.y;
      chef.goalFace = st.face;
      chef.stateTimer = 2.6 + Math.random() * 4.2;
      actors.push(chef);
    }

    return actors;
  }

  _evictOldestDeadIfFull(actors) {
    if (actors.length < MAX_BAKERY_ACTORS) return true;
    const oldestDeadIdx = actors.findIndex((e) => e.dead && e.held === 0);
    if (oldestDeadIdx !== -1) {
      actors.splice(oldestDeadIdx, 1);
      return true;
    }
    return false;
  }

  spawnGingerbreadFromDoor(actors, layout, fx, audio, ringBell = true) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.38);
    if (ringBell) audio.playBell();

    const { door } = layout;
    // Scatter launch velocities cheerfully without bruising fresh cookies on landing!
    const gb = new Gingerbread(door.spawnX + rand(-18, 18), door.spawnY + rand(0, 12), {
      heading: Math.PI * 0.5 + rand(-0.7, 0.7),
      spawnDrop: true,
      zOffset: 8,
      vx: rand(-220, 60),
      vy: 160 + rand(0, 140),
      vz: 165 + rand(0, 85),
    });
    fx.burstFlour3D(door.spawnX, door.spawnY, 20, 8);
    const scr = isoToScreen(layout.iso, gb.head.x, gb.head.y, gb.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 38, pick(['Fresh batch!', "Can't catch me!", 'Hot cookie!']), false, gb.head);
    actors.push(gb);
  }

  spawnChefFromDoor(actors, layout, fx) {
    if (!this._evictOldestDeadIfFull(actors)) return;
    this.triggerDoor(0.34);

    const { door } = layout;
    const chef = new Elf(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + rand(-0.5, 0.5),
      isChef: true,
      prop: pick(['rollingPin', 'whisk', 'cookieTray']),
      spawnDrop: true,
      zOffset: 10,
      vx: rand(-180, 60),
      vy: 210 + rand(0, 130),
      vz: 230 + rand(0, 110),
    });
    fx.burstFlour3D(door.spawnX, door.spawnY, 22, 6);
    const scr = isoToScreen(layout.iso, chef.head.x, chef.head.y, chef.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Baking time!', false, chef.head);
    actors.push(chef);
  }

  spawnActorFromDoor(actors, layout, fx, audio, ringBell = true) {
    this.spawnGingerbreadFromDoor(actors, layout, fx, audio, ringBell);
  }

  autoMaintainPopulation(dt, actors, layout, fx, audio, state) {
    const targetGinger = layout.isCompact ? 3 : 4;
    const targetChefs = layout.isCompact ? 2 : 3;
    const aliveGinger = actors.filter((a) => a.species === 'gingerbread' && a.alive).length;
    const aliveChefs = actors.filter((a) => a.species === 'elf' && a.alive).length;

    if (aliveGinger < targetGinger || aliveChefs < targetChefs) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        if (aliveGinger < targetGinger) {
          this.spawnGingerbreadFromDoor(actors, layout, fx, audio, aliveGinger === 0);
        } else {
          this.spawnChefFromDoor(actors, layout, fx);
        }
        state.spawnTimer = 1.8 + Math.random() * 1.8;
      }
    } else {
      state.spawnTimer = 1.4;
    }
  }

  update(dt, ctxObj = {}) {
    this.updateBase(dt);
    const mixSpd = this.mixerBoost > 0 ? 34 : 11;
    this.mixerAngle += dt * mixSpd;
    this.rollerAngle += dt * (this.rollerFlash > 0 ? 22 : 8.5);
    if (this.mixerBoost > 0) this.mixerBoost = Math.max(0, this.mixerBoost - dt);
    if (this.rollerFlash > 0) this.rollerFlash = Math.max(0, this.rollerFlash - dt);
    if (this.ovenRumble > 0) this.ovenRumble = Math.max(0, this.ovenRumble - dt);
    if (this.ovenGlow > 0) this.ovenGlow = Math.max(0, this.ovenGlow - dt);
    if (this.ovenDoorClosed > 0) this.ovenDoorClosed = Math.max(0, this.ovenDoorClosed - dt);
    if (this.cocoaSplash > 0) this.cocoaSplash = Math.max(0, this.cocoaSplash - dt);
    if (this.flourBounce > 0) this.flourBounce = Math.max(0, this.flourBounce - dt);

    const { layout, fx } = ctxObj;
    if (layout && fx && !ctxObj.counterOnly) {
      if (layout.cocoaVat && Math.random() < dt * 5.0) {
        fx.emitSmoke3D(
          layout.cocoaVat.centerX + rand(-22, 22),
          layout.cocoaVat.centerY + rand(-22, 22),
          layout.cocoaVat.liquidZ + 6,
          1
        );
      }
      if (layout.oven && Math.random() < dt * 3.8) {
        fx.emitFlame3D(layout.oven.mouthX + rand(-14, 14), layout.oven.mouthY - 6, layout.oven.mouthZ - 8, 1);
      }
    }
  }

  getEnvExtras() {
    return {
      onRepairWindow: (id) => this.repairWindow(id),
      onOvenEject: () => {
        this.ovenDoorClosed = 0;
        this.ovenGlow = 0.85;
      },
    };
  }

  getDiagnosticExtras() {
    return {
      ovenRumble: Number(this.ovenRumble.toFixed(2)),
      mixerBoost: Number(this.mixerBoost.toFixed(2)),
      rollerFlash: Number(this.rollerFlash.toFixed(2)),
      cocoaSplash: Number(this.cocoaSplash.toFixed(2)),
      flourBounce: Number(this.flourBounce.toFixed(2)),
      windows: this.windows.map((w) => ({ id: w.id, broken: w.broken })),
    };
  }

  // Cute X-eyed Gingerbread Man icon for the KITCHEN VIOLATIONS plaque!
  _drawPlaqueIcon(ctx, x, y, sideFits) {
    const r = sideFits ? 9.5 : 8;
    ctx.save();
    ctx.fillStyle = '#c57736';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#fffaf2'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 5.5, y - 5);
    ctx.quadraticCurveTo(x, y - 8, x + 5.5, y - 5);
    ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(x - 4.8, y - 2.5); ctx.lineTo(x - 1.4, y + 0.9);
    ctx.moveTo(x - 1.4, y - 2.5); ctx.lineTo(x - 4.8, y + 0.9);
    ctx.moveTo(x + 1.4, y - 2.5); ctx.lineTo(x + 4.8, y + 0.9);
    ctx.moveTo(x + 4.8, y - 2.5); ctx.lineTo(x + 1.4, y + 0.9);
    ctx.stroke();
    ctx.restore();
  }

  renderBackdrop(ctx, layout, time) {
    super.renderBackdrop(ctx, layout, time, ['#3c222a', '#241a2c', '#131326']);
  }

  // ---- Layer 1: Isometric Cutaway Bakery Shell ----
  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    this._renderCachedShell(ctx, layout, time, skipBackdrop, this._renderStaticShell, this._renderDynamicShell);
  }

  _renderStaticShell(ctx, layout) {
    const { iso, door, windows } = layout;
    const { roomW, roomD, wallH } = iso;

    // Floating drop shadow under bakery slab
    this._poly(ctx, iso, [[0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34]], 'rgba(10, 5, 14, 0.45)', null, 0);

    // Cutaway Bakery Floor Slab thickness (gingerbread trim!)
    const slabD = 22;
    this._poly(ctx, iso, [[0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD]], '#8c4c34', INK, 3);
    this._poly(ctx, iso, [[roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD]], '#6f3a26', INK, 3);

    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);

    // Back-Left Wall (warm buttercream & pastel mint striped bakery wallpaper)
    ctx.save();
    if (brokenLeftWins.length > 0) {
      ctx.beginPath();
      this._tracePoly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]]);
      for (const w of brokenLeftWins) {
        this._tracePoly(ctx, iso, [[0, w.a0, w.z0], [0, w.a1, w.z0], [0, w.a1, w.z1], [0, w.a0, w.z1]]);
      }
      ctx.clip('evenodd');
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], '#f8e9d2', INK, 3);
    for (let y = 0; y < roomD; y += 52) {
      this._poly(ctx, iso, [[0, y, 66], [0, Math.min(roomD, y + 26), 66], [0, Math.min(roomD, y + 26), wallH], [0, y, wallH]], 'rgba(176, 224, 206, 0.46)', null, 0);
    }
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, 66], [0, 0, 66]], '#c8dfd4', INK, 2.2);
    for (let y = 44; y < roomD; y += 44) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, 0, y, 66);
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.22)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    // Back-Right Wall
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], '#fff2dc', INK, 3);
    for (let x = 0; x < roomW; x += 52) {
      this._poly(ctx, iso, [[x, 0, 66], [Math.min(roomW, x + 26), 0, 66], [Math.min(roomW, x + 26), 0, wallH], [x, 0, wallH]], 'rgba(192, 234, 218, 0.44)', null, 0);
    }
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, 66], [0, 0, 66]], '#d6ebe0', INK, 2.2);
    for (let x = 44; x < roomW; x += 44) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, 0, 66);
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.20)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Crisp wall borders & candy-red chair rail trim
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 64], [0, roomD, 64], [0, roomD, 72], [0, 0, 72]], '#d9483b', INK, 2);
    this._poly(ctx, iso, [[0, 0, 64], [roomW, 0, 64], [roomW, 0, 72], [0, 0, 72]], '#e55447', INK, 2);

    // Cutaway wall top caps (frosted icing trim!)
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH]], '#fff6ec', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH]], '#fffaf4', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH]], '#995238', INK, 2.8);
    this._poly(ctx, iso, [[roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH]], '#80412b', INK, 2.8);

    // Checkered Cream & Mint Bakery Tile Floor with warm terracotta border accent!
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]], '#fdf4e3', INK, 3);
    ctx.save();
    ctx.beginPath();
    for (const [fx, fy] of [[0, 0], [roomW, 0], [roomW, roomD], [0, roomD]]) {
      const pt = isoToScreen(iso, fx, fy, 0);
      if (fx === 0 && fy === 0) ctx.moveTo(pt.sx, pt.sy);
      else ctx.lineTo(pt.sx, pt.sy);
    }
    ctx.closePath();
    ctx.clip();

    const tile = 52;
    for (let gx = 0; gx < roomW; gx += tile) {
      for (let gy = 0; gy < roomD; gy += tile) {
        const ix = Math.floor(gx / tile);
        const iy = Math.floor(gy / tile);
        if ((ix + iy) % 2 === 1) {
          this._poly(ctx, iso, [
            [gx, gy, 0], [gx + tile, gy, 0], [gx + tile, gy + tile, 0], [gx, gy + tile, 0],
          ], '#cde6d8', null, 0);
        }
      }
    }
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.16)';
    ctx.lineWidth = 1.4;
    for (let g = tile; g < roomW; g += tile) {
      const a1 = isoToScreen(iso, g, 0, 0), b1 = isoToScreen(iso, g, roomD, 0);
      ctx.beginPath(); ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(b1.sx, b1.sy); ctx.stroke();
      const a2 = isoToScreen(iso, 0, g, 0), b2 = isoToScreen(iso, roomW, g, 0);
      ctx.beginPath(); ctx.moveTo(a2.sx, a2.sy); ctx.lineTo(b2.sx, b2.sy); ctx.stroke();
    }

    // Subtle candy-red tile inlay ring around the central island track!
    this._poly(ctx, iso, [
      [156, 156, 0], [364, 156, 0], [364, 364, 0], [156, 364, 0],
    ], null, 'rgba(217, 72, 59, 0.28)', 3.2);
    ctx.restore();

    // Wall Chalkboard Menu, Bunting, Spice Shelf & static Christmas trimmings
    this._drawWallBakeryDecor(ctx, iso);
    this._drawWallGarland(ctx, iso, 'right', 240, 346, 173, { swags: 2, sag: 5, bowSize: 0.7 });
    this._drawFestiveWreath(ctx, iso, 'left', 490, 136, 19);

    // Breakable Frosted Bakery Window on UPPER Back-Left wall (static sky/frame/awning)
    for (const win of windows || this.windows) {
      this._drawBakeryWindowStatic(ctx, iso, win);
    }

    // Arched Pantry Door Frame & "BAKERY" sign on FAR-RIGHT of Back-Right wall
    this._drawPantryDoorFrame(ctx, iso, door);
  }

  _renderDynamicShell(ctx, layout, time) {
    const { iso, oven, windows } = layout;

    // Warm orange bakery glow pooling on tiles in front of the Back-Right Brick Oven!
    ctx.save();
    this._clipFloorDiamond(ctx, iso);
    const ovGlow = isoToScreen(iso, oven.mouthX, oven.mouthY + 28, 0);
    const boost = this.ovenGlow > 0 ? 1.25 : 1.0;
    const rad = 148 * boost * (0.95 + Math.sin(time * 9.5) * 0.05);
    const og = ctx.createRadialGradient(ovGlow.sx, ovGlow.sy, 12, ovGlow.sx, ovGlow.sy, rad);
    og.addColorStop(0, this.ovenGlow > 0 ? 'rgba(255, 150, 42, 0.44)' : 'rgba(255, 168, 72, 0.28)');
    og.addColorStop(0.6, 'rgba(255, 130, 40, 0.10)');
    og.addColorStop(1, 'rgba(255, 130, 40, 0)');
    ctx.fillStyle = og;
    ctx.fillRect(ovGlow.sx - rad, ovGlow.sy - rad, rad * 2, rad * 2);
    ctx.restore();

    for (const win of windows || this.windows) {
      this._drawBakeryWindowDynamic(ctx, iso, win, time);
    }
    this._drawWallLights(ctx, iso, 'right', 228, 514, 205, time, { segs: 3, sag: 26, seed: 7 });
    this._drawWallStockings(ctx, iso, 'left', [324, 358, 392], 127, time, ['#d9382e', '#3c9a4c', '#ff7096']);
  }

  _drawWallBakeryDecor(ctx, iso) {
    // Festive chalkboard menu between Brick Oven & Pantry Door on Back-Right wall (x: 244..342)
    this._poly(ctx, iso, [[242, 1, 96], [344, 1, 96], [344, 1, 168], [242, 1, 168]], '#9e6234', INK, 2.4);
    this._poly(ctx, iso, [[248, 1.5, 102], [338, 1.5, 102], [338, 1.5, 162], [248, 1.5, 162]], '#2c4237', INK, 1.8);
    const mb = isoToScreen(iso, 293, 2, 134);
    const boardScale = clamp(iso.isoX / 0.82, 0.58, 1.0);
    ctx.save();
    ctx.translate(mb.sx, mb.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.scale(boardScale, boardScale);
    ctx.fillStyle = '#fff5e0';
    ctx.font = '700 9.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRESH DAILY', 0, -10);
    ctx.fillStyle = '#ffd978';
    ctx.font = '600 8.5px "Patrick Hand", sans-serif';
    ctx.fillText('• Gingerbread', 0, 2);
    ctx.fillText('• Hot Cocoa', 0, 12);
    ctx.restore();

    // Festive bunting draped across the Back-Left lower wall above the Dough Sheeter!
    const colors = ['#d9382e', '#3c9a4c', '#f4c542', '#ff7096'];
    const bPts = [];
    for (let y = 248; y <= 468; y += 36) {
      const sag = Math.sin(((y - 248) / 220) * Math.PI) * 14;
      bPts.push([1, y, 190 - sag]);
    }
    ctx.save();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
    ctx.beginPath();
    bPts.forEach((pt, idx) => {
      const s = isoToScreen(iso, pt[0], pt[1], pt[2]);
      if (idx === 0) ctx.moveTo(s.sx, s.sy);
      else ctx.lineTo(s.sx, s.sy);
    });
    ctx.stroke();
    for (let i = 0; i < bPts.length - 1; i++) {
      const a = bPts[i], b = bPts[i + 1];
      const midY = (a[1] + b[1]) * 0.5;
      const midZ = (a[2] + b[2]) * 0.5 - 16;
      this._poly(ctx, iso, [a, b, [1, midY, midZ]], colors[i % colors.length], INK, 1.8);
    }

    // Little spice shelf & jars above the Dough Sheeter
    this._isoBox(ctx, iso, 0, 304, 130, 14, 410, 138, { top: '#e2a96c', left: '#b67a40', right: '#9b6330' }, 2.0);
    for (const [jy, col] of [[322, '#e03c31'], [346, '#3c9a4c'], [370, '#f4c542'], [394, '#ff9ebc']]) {
      const p = isoToScreen(iso, 8, jy, 148);
      ctx.fillStyle = col; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
      ctx.beginPath(); ctx.roundRect(p.sx - 5.5, p.sy - 8, 11, 14, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e1';
      ctx.beginPath(); ctx.roundRect(p.sx - 4.5, p.sy - 11, 9, 3.6, 1.5); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // Christmas trimmings, kept clear of the hanging countdown sign that covers the back corner:
  // lights along the Back-Right wall, garland over the chalkboard, a wreath at the open end of
  // the Back-Left wall and stockings hung from the spice shelf.
  _drawBakeryChristmasDecor(ctx, iso, time) {
    this._drawWallLights(ctx, iso, 'right', 228, 514, 205, time, { segs: 3, sag: 26, seed: 7 });
    this._drawWallGarland(ctx, iso, 'right', 240, 346, 173, { swags: 2, sag: 5, bowSize: 0.7 });
    this._drawFestiveWreath(ctx, iso, 'left', 490, 136, 19);
    this._drawWallStockings(ctx, iso, 'left', [324, 358, 392], 127, time, ['#d9382e', '#3c9a4c', '#ff7096']);
  }

  _drawBakeryWindowStatic(ctx, iso, win) {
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
      sky.addColorStop(0, '#141f3f');
      sky.addColorStop(1, '#2c4c7e');
      ctx.fillStyle = sky; ctx.fill();

      const mp = wPt(0.32, 0.72);
      ctx.fillStyle = '#ffe98a';
      ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b2c54';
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

    ctx.strokeStyle = '#fff5e6'; ctx.lineWidth = 4.6;
    if (!broken) {
      const midA = (a0 + a1) * 0.5, midZ = (z0 + z1) * 0.5;
      const v0 = pt(midA, z0), v1 = pt(midA, z1), hL = pt(a0, midZ), hR = pt(a1, midZ);
      ctx.beginPath(); ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy); ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy); ctx.stroke();
    }

    ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy); ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy); ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.stroke();

    // Striped red-and-cream bakery awning above the window!
    const stripes = 6;
    for (let i = 0; i < stripes; i++) {
      const ya = a0 - 6 + ((a1 - a0 + 12) * i) / stripes;
      const yb = a0 - 6 + ((a1 - a0 + 12) * (i + 1)) / stripes;
      this._poly(ctx, iso, [
        [0, ya, z1 + 14], [0, yb, z1 + 14], [14, yb, z1 - 2], [14, ya, z1 - 2],
      ], i % 2 === 0 ? '#d9382e' : '#fffaf2', INK, 1.8);
    }

    // Windowsill
    this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 12, a1 + 6, z0 + 2, { top: '#fffaf2', left: '#e55447', right: '#c43a2f' }, 2.2);
    ctx.restore();
  }

  _drawBakeryWindowDynamic(ctx, iso, win, time) {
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
    ctx.strokeStyle = '#fff5e6'; ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy); ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy); ctx.stroke();
    ctx.restore();
  }

  _drawPantryDoorFrame(ctx, iso, door) {
    const { x0, x1, h } = door;
    const w = x1 - x0;
    const archStartZ = h - w * 0.48;
    const archPts = [[x0, 0, 0], [x0, 0, archStartZ]];
    for (let i = 1; i < 12; i++) {
      const a = Math.PI * (1 - i / 12);
      archPts.push([x0 + w * (0.5 + 0.5 * Math.cos(a)), 0, archStartZ + (h - archStartZ) * Math.sin(a)]);
    }
    archPts.push([x1, 0, archStartZ], [x1, 0, 0]);

    this._poly(ctx, iso, archPts, '#351c16', INK, 3.2);
    this._poly(ctx, iso, [[x0 + 8, 0, 0], [x1 - 8, 0, 0], [x1 - 8, 0, 16], [x0 + 8, 0, 16]], '#592e1e', null, 0);

    const pl = isoToScreen(iso, (x0 + x1) * 0.5, 4, h + 18);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-34, -9.5, 68, 19, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e'; ctx.font = '700 10px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('BAKERY', 0, 0.5);
    ctx.restore();
  }

  renderDoorLeaf(ctx, layout, doorBloodCanvas = null) {
    const { iso, door } = layout;
    const { x0, x1, h } = door;
    const w = x1 - x0;
    const archStartZ = h - w * 0.48;

    const openAngle = this.getDoorOpenAngle();
    const cosA = Math.cos(openAngle);
    const sinA = Math.sin(openAngle);
    const facing = cosA - sinA;

    const leafPt = (u, z) => [x0 + u * cosA, u * sinA, z];
    const leafPts = [leafPt(0, 0), leafPt(0, archStartZ)];
    for (let i = 1; i < 12; i++) {
      const a = Math.PI * (1 - i / 12);
      leafPts.push(leafPt(w * (0.5 + 0.5 * Math.cos(a)), archStartZ + (h - archStartZ) * Math.sin(a)));
    }
    leafPts.push(leafPt(w, archStartZ), leafPt(w, 0));

    if (facing > 0.02) {
      this._poly(ctx, iso, leafPts, '#e55447', null, 0);
      const inset = [leafPt(10, 12), leafPt(10, 44), leafPt(w - 10, 44), leafPt(w - 10, 12)];
      this._poly(ctx, iso, inset, '#fff2dc', INK, 2.0);
      const winInset = [leafPt(16, 54), leafPt(16, 78), leafPt(w - 16, 78), leafPt(w - 16, 54)];
      this._poly(ctx, iso, winInset, '#d8f3ff', INK, 2.0);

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

      const knob = isoToScreen(iso, x0 + w * 0.84 * cosA, w * 0.84 * sinA, 46);
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(knob.sx, knob.sy, 4.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (facing < -0.02) {
      this._poly(ctx, iso, leafPts, '#b5392e', INK, 2.8);
    }
  }

  // ---- Depth-Sorted 3D Isometric Bakery Furniture & Hazards (Zero AABB Overlaps!) ----
  getDepthRenderables(layout, time) {
    const { iso, flourSack, oven, counter, mixer, roller, cocoaVat, coolingRack } = layout;
    const rim = 9;

    return [
      {
        x0: oven.x0, x1: oven.x1,
        y0: oven.y0, y1: oven.y1,
        z0: 0, z1: iso.wallH,
        draw: (ctx) => this._drawBakerFurnace(ctx, iso, oven, time),
      },
      {
        // Central Butcher-Block Pastry Island (exact topZ = 58, zero Z-overlap with Stand Mixer!)
        x0: counter.x0, x1: counter.x1,
        y0: counter.y0, y1: counter.y1,
        z0: 0, z1: counter.topZ,
        draw: (ctx) => this._drawPastryIsland(ctx, iso, counter),
      },
      {
        // Giant Cherry-Red Stand Mixer sitting cleanly ON TOP of the island (z0 = 58!)
        x0: mixer.x - mixer.r, x1: mixer.x + mixer.r,
        y0: mixer.y - mixer.r, y1: mixer.y + mixer.r,
        z0: counter.topZ, z1: mixer.headZ + 14,
        draw: (ctx) => this._drawStandMixer(ctx, iso, mixer, time),
      },
      {
        x0: roller.x0, x1: roller.x1,
        y0: roller.y0, y1: roller.y1,
        z0: 0, z1: roller.topZ + 28,
        draw: (ctx) => this._drawDoughSheeter(ctx, iso, roller, time),
      },
      {
        // Hot Cocoa Vat back/interior basin + bubbling cocoa (renders BEHIND submerged actors!)
        x0: cocoaVat.x0, x1: cocoaVat.x1 - rim,
        y0: cocoaVat.y0, y1: cocoaVat.y1 - rim,
        z0: 0, z1: cocoaVat.liquidZ,
        draw: (ctx) => this._drawCocoaVatBack(ctx, iso, cocoaVat, time),
      },
      {
        // Hot Cocoa Vat front-left copper wall (non-overlapping with front-right!)
        x0: cocoaVat.x0, x1: cocoaVat.x1 - rim,
        y0: cocoaVat.y1 - rim, y1: cocoaVat.y1,
        z0: 0, z1: cocoaVat.topZ + 16,
        draw: (ctx) => this._drawCocoaVatFrontLeft(ctx, iso, cocoaVat),
      },
      {
        // Hot Cocoa Vat front-right copper wall (covers front corner cleanly!)
        x0: cocoaVat.x1 - rim, x1: cocoaVat.x1,
        y0: cocoaVat.y0, y1: cocoaVat.y1,
        z0: 0, z1: cocoaVat.topZ + 16,
        draw: (ctx) => this._drawCocoaVatFrontRight(ctx, iso, cocoaVat),
      },
      {
        x0: coolingRack.x0, x1: coolingRack.x1,
        y0: coolingRack.y0, y1: coolingRack.y1,
        z0: 0, z1: coolingRack.topZ + 20,
        draw: (ctx) => this._drawCoolingRack(ctx, iso, coolingRack),
      },
      {
        x0: flourSack.x0, x1: flourSack.x1,
        y0: flourSack.y0, y1: flourSack.y1,
        z0: 0, z1: flourSack.topZ + 14,
        draw: (ctx) => this._drawFlourSack(ctx, iso, flourSack),
      },
    ];
  }

  // Heavy vintage Cast-Iron & Brass Bakery Furnace (riveted iron boiler, iron stovepipe,
  // glowing lower firebox grate, hinged furnace hatch, and red-line brass temperature gauge!)
  _drawBakerFurnace(ctx, iso, oven, time) {
    const jitter = this.ovenRumble > 0 ? Math.sin(time * 58) * 2.8 : 0;
    const isBaking = this.ovenDoorClosed > 0;
    const hotPulse = 0.5 + 0.5 * Math.sin(time * (isBaking ? 26 : 11));
    ctx.save();
    if (jitter) ctx.translate(jitter, Math.abs(jitter) * 0.4);

    // Cast-iron stovepipe flue rising cleanly to wallH with brass collar rings!
    const pMidX = (oven.x0 + oven.x1) * 0.5;
    const pMidY = 30;
    const pipeBot = isoToScreen(iso, pMidX, pMidY, oven.h + 4);
    const pipeTop = isoToScreen(iso, pMidX, pMidY, iso.wallH - 4);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = INK; ctx.lineWidth = 30;
    ctx.beginPath(); ctx.moveTo(pipeBot.sx, pipeBot.sy); ctx.lineTo(pipeTop.sx, pipeTop.sy); ctx.stroke();
    ctx.strokeStyle = '#474650'; ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(pipeBot.sx, pipeBot.sy); ctx.lineTo(pipeTop.sx, pipeTop.sy); ctx.stroke();
    // Specular metallic stripe along pipe
    ctx.strokeStyle = '#6d6c7a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(pipeBot.sx - 6, pipeBot.sy); ctx.lineTo(pipeTop.sx - 6, pipeTop.sy); ctx.stroke();
    // Brass pipe collar rings & damper handle
    for (const cz of [oven.h + 16, oven.h + 44]) {
      const cp = isoToScreen(iso, pMidX, pMidY, cz);
      ctx.fillStyle = '#e6b445'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.roundRect(cp.sx - 15, cp.sy - 4, 30, 8, 3); ctx.fill(); ctx.stroke();
    }

    // Heavy cast-iron furnace base plinth (0..20)
    this._isoBox(ctx, iso, oven.x0 - 4, oven.y0, 0, oven.x1 + 4, oven.y1 + 4, 20, {
      top: '#44434d', left: '#2c2b33', right: '#222128',
    }, 2.6);

    // Main Cast-Iron Furnace Chamber (20..oven.h - 10)
    this._isoBox(ctx, iso, oven.x0, oven.y0, 20, oven.x1, oven.y1, oven.h - 10, {
      top: '#52515c', left: '#3c3b44', right: '#2f2e36',
    }, 2.8);

    // Beveled iron crown hood & brass trim rail on top
    this._isoBox(ctx, iso, oven.x0 - 3, oven.y0, oven.h - 10, oven.x1 + 3, oven.y1 + 3, oven.h + 4, {
      top: '#605f6c', left: '#4a4954', right: '#383740',
    }, 2.5);
    this._poly(ctx, iso, [
      [oven.x0 - 3, oven.y1 + 3, oven.h - 10], [oven.x1 + 3, oven.y1 + 3, oven.h - 10],
      [oven.x1 + 3, oven.y1 + 3, oven.h - 4], [oven.x0 - 3, oven.y1 + 3, oven.h - 4],
    ], '#e0a93e', INK, 1.8);

    // Riveted iron corner bolts along front-left face (y = oven.y1)
    ctx.fillStyle = '#7b7a88'; ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
    for (const rx of [oven.x0 + 10, oven.x1 - 10]) {
      for (const rz of [32, 62, 92, 114]) {
        const rp = isoToScreen(iso, rx, oven.y1 + 0.5, rz);
        ctx.beginPath(); ctx.arc(rp.sx, rp.sy, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // Side ventilation louvers on front-right iron wall (x = oven.x1)
    ctx.strokeStyle = '#1b1a20'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (const lz of [44, 58, 72, 86]) {
      const a = isoToScreen(iso, oven.x1 + 0.5, oven.y0 + 18, lz);
      const b = isoToScreen(iso, oven.x1 + 0.5, oven.y1 - 18, lz);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }

    // Glowing lower coal firebox grate along the base (z: 8..20)!
    this._poly(ctx, iso, [
      [oven.x0 + 22, oven.y1 + 4, 5], [oven.x1 - 22, oven.y1 + 4, 5],
      [oven.x1 - 22, oven.y1 + 4, 17], [oven.x0 + 22, oven.y1 + 4, 17],
    ], isBaking ? '#ff9220' : '#d94814', INK, 2.0);
    // Vertical iron grate bars over the coals
    ctx.strokeStyle = '#242229'; ctx.lineWidth = 2.4;
    for (let gx = oven.x0 + 34; gx <= oven.x1 - 34; gx += 16) {
      const ga = isoToScreen(iso, gx, oven.y1 + 4.5, 5);
      const gb = isoToScreen(iso, gx, oven.y1 + 4.5, 17);
      ctx.beginPath(); ctx.moveTo(ga.sx, ga.sy); ctx.lineTo(gb.sx, gb.sy); ctx.stroke();
    }

    // Heavy rectangular cast-iron Furnace Hatch on front-left face (y = oven.y1)!
    const mX0 = oven.x0 + 22;
    const mX1 = oven.x1 - 22;
    const mZ0 = 28;
    const mZ1 = 92;

    if (isBaking) {
      // Slammed cast-iron furnace door rattling hot with blinding glowing grate slits!
      this._poly(ctx, iso, [
        [mX0, oven.y1 + 1, mZ0], [mX1, oven.y1 + 1, mZ0],
        [mX1, oven.y1 + 1, mZ1], [mX0, oven.y1 + 1, mZ1],
      ], '#2f2e36', INK, 3.0);
      // Three glowing furnace grate slits on the closed door
      for (const sz of [76, 62, 48]) {
        this._poly(ctx, iso, [
          [mX0 + 16, oven.y1 + 2, sz - 3], [mX1 - 16, oven.y1 + 2, sz - 3],
          [mX1 - 16, oven.y1 + 2, sz + 3], [mX0 + 16, oven.y1 + 2, sz + 3],
        ], hotPulse > 0.5 ? '#ffdf6b' : '#ff8c1a', INK, 1.4);
      }
      // Heavy brass latch lever
      const hA = isoToScreen(iso, mX1 - 12, oven.y1 + 3, 56);
      const hB = isoToScreen(iso, mX1 - 12, oven.y1 + 3, 40);
      ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hA.sx, hA.sy); ctx.lineTo(hB.sx, hB.sy); ctx.stroke();
    } else {
      // Open furnace mouth: roaring bright orange-gold heat interior + steel grate rack!
      this._poly(ctx, iso, [
        [mX0, oven.y1, mZ0], [mX1, oven.y1, mZ0],
        [mX1, oven.y1, mZ1], [mX0, oven.y1, mZ1],
      ], '#24100b', INK, 3.0);

      // Blazing furnace interior glow
      this._poly(ctx, iso, [
        [mX0 + 5, oven.y1, mZ0 + 4], [mX1 - 5, oven.y1, mZ0 + 4],
        [mX1 - 5, oven.y1, mZ1 - 6], [mX0 + 5, oven.y1, mZ1 - 6],
      ], `rgba(255, ${Math.round(92 + hotPulse * 35)}, 18, 0.92)`, null, 0);

      // Bright yellow furnace flame core
      const fBase = isoToScreen(iso, oven.mouthX, oven.y1, mZ0 + 18);
      ctx.fillStyle = '#ffe052';
      ctx.beginPath();
      ctx.ellipse(fBase.sx, fBase.sy - 4, 22, 11 + hotPulse * 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iron baking rack shelf bars across the glowing furnace chamber
      const rackL = isoToScreen(iso, mX0 + 4, oven.y1, mZ0 + 14);
      const rackR = isoToScreen(iso, mX1 - 4, oven.y1, mZ0 + 14);
      ctx.strokeStyle = '#242229'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(rackL.sx, rackL.sy); ctx.lineTo(rackR.sx, rackR.sy); ctx.stroke();

      // Swung-open cast-iron furnace door sticking out on the left hinge (x = mX0)!
      this._poly(ctx, iso, [
        [mX0, oven.y1, mZ0], [mX0, oven.y1 + 24, mZ0],
        [mX0, oven.y1 + 24, mZ1], [mX0, oven.y1, mZ1],
      ], '#34333c', INK, 2.4);
    }

    // Brass round furnace temperature gauge & "FURNACE" nameplate above hatch!
    const dial = isoToScreen(iso, oven.mouthX, oven.y1 + 2, 110);
    ctx.fillStyle = '#e6b445'; ctx.strokeStyle = INK; ctx.lineWidth = 2.1;
    ctx.beginPath(); ctx.arc(dial.sx, dial.sy, 10.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath(); ctx.arc(dial.sx, dial.sy, 7.6, 0, Math.PI * 2); ctx.fill();
    // Red danger arc on gauge
    ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(dial.sx, dial.sy, 5.4, -0.5, 0.7); ctx.stroke();
    const needleAng = isBaking ? 0.55 + Math.sin(time * 32) * 0.25 : -0.45 + hotPulse * 0.22;
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(dial.sx, dial.sy); ctx.lineTo(dial.sx + Math.cos(needleAng) * 5.8, dial.sy + Math.sin(needleAng) * 5.8); ctx.stroke();

    ctx.restore();
  }

  _drawPastryIsland(ctx, iso, island) {
    // Ground drop shadow under central island
    this._poly(ctx, iso, [
      [island.x0 + 6, island.y0 + 6, 0], [island.x1 + 8, island.y0 + 6, 0],
      [island.x1 + 8, island.y1 + 8, 0], [island.x0 + 6, island.y1 + 8, 0],
    ], 'rgba(42, 23, 16, 0.20)', null, 0);

    // Pastel mint island cabinet base
    this._isoBox(ctx, iso, island.x0, island.y0, 0, island.x1, island.y1, island.topZ - 9, {
      top: '#a9d8c4', left: '#94c9b3', right: '#7fb59f',
    }, 2.6);

    // Cabinet panels & brass knobs on front-left (y = island.y1) and front-right (x = island.x1)
    for (const cx of [island.x0 + 34, island.x1 - 34]) {
      this._poly(ctx, iso, [
        [cx - 24, island.y1, 10], [cx + 24, island.y1, 10],
        [cx + 24, island.y1, 42], [cx - 24, island.y1, 42],
      ], '#b7e2cf', INK, 1.8);
      const pull = isoToScreen(iso, cx, island.y1 + 1, 28);
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(pull.sx, pull.sy, 3.0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Red-and-white striped kitchen towel hanging on the front-right side of the island!
    this._poly(ctx, iso, [
      [island.x1, island.y0 + 28, 16], [island.x1, island.y1 - 28, 16],
      [island.x1, island.y1 - 28, 44], [island.x1, island.y0 + 28, 44],
    ], '#fffaf2', INK, 1.8);
    this._poly(ctx, iso, [
      [island.x1 + 0.5, island.y0 + 44, 16], [island.x1 + 0.5, island.y1 - 44, 16],
      [island.x1 + 0.5, island.y1 - 44, 44], [island.x1 + 0.5, island.y0 + 44, 44],
    ], '#e03c31', null, 0);

    // Warm butcher-block timber countertop slab!
    this._isoBox(ctx, iso, island.x0 - 4, island.y0 - 4, island.topZ - 9, island.x1 + 4, island.y1 + 4, island.topZ, {
      top: '#f0c48a', left: '#d49e60', right: '#bd884c',
    }, 2.5);

    // Flour dusting, rolled cookie dough & wooden rolling pin on left half of the island!
    const dough = isoToScreen(iso, island.x0 + 38, island.y0 + 68, island.topZ + 1);
    ctx.save();
    ctx.translate(dough.sx, dough.sy);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath(); ctx.ellipse(0, 0, 28, 14, 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d49048'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.ellipse(-2, 0, 20, 10, 0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e8ba78';
    ctx.beginPath(); ctx.roundRect(-18, -12, 26, 7, 3); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawStandMixer(ctx, iso, mixer, time) {
    const base = isoToScreen(iso, mixer.x, mixer.y, mixer.bowlZ);
    const bowlTop = isoToScreen(iso, mixer.x, mixer.y, mixer.bowlTopZ);
    const head = isoToScreen(iso, mixer.x, mixer.y, mixer.headZ);
    const jitter = this.mixerBoost > 0 ? Math.sin(time * 65) * 2.2 : 0;

    ctx.save();
    ctx.translate(jitter, 0);

    // Cherry-red cast-iron base plate & rear pillar
    ctx.fillStyle = '#c42622'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy + 2, 31, 15.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.beginPath(); ctx.roundRect(base.sx + 9, head.sy - 6, 19, base.sy - head.sy + 10, 8); ctx.fill(); ctx.stroke();

    // Stainless mixing bowl rim
    ctx.fillStyle = '#8d9ba6'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(bowlTop.sx, bowlTop.sy, 27, 14, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Whipped pink/cream frosting swirl inside bowl!
    ctx.fillStyle = '#fff5f8';
    ctx.beginPath(); ctx.ellipse(bowlTop.sx, bowlTop.sy + 2, 22, 10.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ff9ebc'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = this.mixerAngle + k * 0.45;
      const rr = (k / 14) * 18;
      const sx = bowlTop.sx + Math.cos(a) * rr;
      const sy = bowlTop.sy + 2 + Math.sin(a) * rr * 0.48;
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Spinning steel whisk beater
    const bx = bowlTop.sx + Math.cos(this.mixerAngle * 0.85) * 8;
    const by = bowlTop.sy + Math.sin(this.mixerAngle * 0.85) * 3.5;
    ctx.strokeStyle = '#e8f1f5'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(bx, head.sy + 8); ctx.lineTo(bx, by + 6); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(bx, by - 4, 7.5, 11, Math.sin(this.mixerAngle) * 0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#d4e2eb'; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.ellipse(bx, by - 4, 4.5, 10, -Math.sin(this.mixerAngle) * 0.35, 0, Math.PI * 2); ctx.stroke();

    // Lower front stainless bowl curve
    ctx.fillStyle = '#b9c8d4'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(bowlTop.sx - 27, bowlTop.sy);
    ctx.quadraticCurveTo(bowlTop.sx - 22, base.sy + 5, bowlTop.sx, base.sy + 6);
    ctx.quadraticCurveTo(bowlTop.sx + 22, base.sy + 5, bowlTop.sx + 27, bowlTop.sy);
    ctx.quadraticCurveTo(bowlTop.sx, bowlTop.sy + 13, bowlTop.sx - 27, bowlTop.sy);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)'; ctx.lineWidth = 3.0; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bowlTop.sx - 15, bowlTop.sy + 10); ctx.lineTo(bowlTop.sx - 11, base.sy - 2); ctx.stroke();

    // Retro cherry-red overhead mixer head
    ctx.fillStyle = '#e03c31'; ctx.strokeStyle = INK; ctx.lineWidth = 2.7;
    ctx.beginPath(); ctx.roundRect(head.sx - 26, head.sy - 13, 54, 22, 11); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e8f1f5';
    ctx.fillRect(head.sx - 22, head.sy - 3, 42, 4.5);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.arc(head.sx + 13, head.sy - 1, 4.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  _drawDoughSheeter(ctx, iso, roller, time) {
    const pulse = this.rollerFlash > 0 ? Math.sin(time * 40) * 2.5 : 0;
    ctx.save();
    if (pulse) ctx.translate(pulse, 0);

    // Cherry & cream sheeter base along lower Back-Left wall
    this._isoBox(ctx, iso, roller.x0, roller.y0, 0, roller.x1, roller.y1, roller.topZ - 14, {
      top: '#f2e4cc', left: '#d9483b', right: '#b8352a',
    }, 2.6);

    // Flour-dusted stainless conveyor deck
    this._isoBox(ctx, iso, roller.x0 - 2, roller.y0 - 4, roller.topZ - 14, roller.x1 + 4, roller.y1 + 4, roller.topZ, {
      top: '#fffaf2', left: '#ddd2c2', right: '#cfc2b0',
    }, 2.4);

    // Back steel roller bracket (y0 side)
    this._isoBox(ctx, iso, roller.centerX - 16, roller.y0 - 2, roller.topZ, roller.centerX + 16, roller.y0 + 10, roller.topZ + 26, {
      top: '#c5d2dc', left: '#9aaab6', right: '#80919e',
    }, 2.2);

    // Spinning flour-dusted wooden roller spanning along Y!
    const rA = isoToScreen(iso, roller.centerX, roller.y0 + 8, roller.rollerZ + 8);
    const rB = isoToScreen(iso, roller.centerX, roller.y1 - 8, roller.rollerZ + 8);
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK; ctx.lineWidth = 22;
    ctx.beginPath(); ctx.moveTo(rA.sx, rA.sy); ctx.lineTo(rB.sx, rB.sy); ctx.stroke();
    ctx.strokeStyle = '#e0ae68'; ctx.lineWidth = 16.5;
    ctx.beginPath(); ctx.moveTo(rA.sx, rA.sy); ctx.lineTo(rB.sx, rB.sy); ctx.stroke();

    const stripeOff = ((this.rollerAngle * 0.32) % 1) - 0.5;
    ctx.strokeStyle = 'rgba(255, 250, 242, 0.85)'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(rA.sx + (rB.sx - rA.sx) * 0.14, rA.sy + (rB.sy - rA.sy) * 0.14 + stripeOff * 8);
    ctx.lineTo(rA.sx + (rB.sx - rA.sx) * 0.86, rA.sy + (rB.sy - rA.sy) * 0.86 + stripeOff * 8);
    ctx.stroke();
    const grainOff = (((this.rollerAngle * 0.32) + 0.5) % 1) - 0.5;
    ctx.strokeStyle = 'rgba(138, 78, 30, 0.42)'; ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(rA.sx + (rB.sx - rA.sx) * 0.16, rA.sy + (rB.sy - rA.sy) * 0.16 + grainOff * 8);
    ctx.lineTo(rA.sx + (rB.sx - rA.sx) * 0.84, rA.sy + (rB.sy - rA.sy) * 0.84 + grainOff * 8);
    ctx.stroke();

    // Front bracket & yellow crank wheel!
    this._isoBox(ctx, iso, roller.centerX - 16, roller.y1 - 10, roller.topZ, roller.centerX + 16, roller.y1 + 2, roller.topZ + 26, {
      top: '#c5d2dc', left: '#9aaab6', right: '#80919e',
    }, 2.2);
    const wheel = isoToScreen(iso, roller.centerX, roller.y1 + 6, roller.rollerZ + 8);
    ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(wheel.sx, wheel.sy, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
    for (let k = 0; k < 3; k++) {
      const a = this.rollerAngle + (k * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.moveTo(wheel.sx, wheel.sy); ctx.lineTo(wheel.sx + Math.cos(a) * 8.5, wheel.sy + Math.sin(a) * 8.5); ctx.stroke();
    }

    // "ROLL!" warning tag facing into the room (x = roller.x1 face!)
    const pl = isoToScreen(iso, roller.x1 + 1, roller.centerY, 22);
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(-Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.roundRect(-24, -8.5, 48, 17, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#b91515'; ctx.font = '700 10px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ROLL!', 0, 0.5);
    ctx.restore();
  }

  _drawCocoaVatBack(ctx, iso, vat, time) {
    const rim = 9;
    // Subtle warm ember glow beneath copper cocoa cauldron
    const glow = isoToScreen(iso, vat.centerX, vat.centerY, 0);
    ctx.fillStyle = 'rgba(255, 118, 32, 0.24)';
    ctx.beginPath(); ctx.ellipse(glow.sx, glow.sy + 6, 56, 26, 0, 0, Math.PI * 2); ctx.fill();

    // Inside faces of the far copper walls + far half of the rim
    this._drawBasinBack(ctx, iso, vat, rim, VAT_COPPER, 2.4);

    // Rich steaming Hot Chocolate liquid surface!
    const slosh = this.cocoaSplash > 0 ? Math.sin(time * 28) * 3.5 * this.cocoaSplash : 0;
    const lz = vat.liquidZ + slosh;
    this._poly(ctx, iso, [
      [vat.x0 + rim, vat.y0 + rim, lz],
      [vat.x1 - rim, vat.y0 + rim, lz],
      [vat.x1 - rim, vat.y1 - rim, lz],
      [vat.x0 + rim, vat.y1 - rim, lz],
    ], '#5c2c16', '#3d1a0b', 2.0);

    // Floating white mini marshmallows!
    const marshs = [
      [0.26, 0.34, 0.0], [0.66, 0.30, 1.4], [0.48, 0.60, 2.7], [0.74, 0.72, 4.1], [0.28, 0.72, 5.2],
    ];
    for (const [u, v, ph] of marshs) {
      const mx = vat.x0 + rim + (vat.x1 - vat.x0 - rim * 2) * u;
      const my = vat.y0 + rim + (vat.y1 - vat.y0 - rim * 2) * v;
      const bob = Math.sin(time * 3.4 + ph) * 2.2;
      const p = isoToScreen(iso, mx, my, lz + 2 + bob);
      ctx.fillStyle = '#fffaf2'; ctx.strokeStyle = INK; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.roundRect(p.sx - 5.2, p.sy - 4.2, 10.4, 8.2, 3); ctx.fill(); ctx.stroke();
    }

    for (let k = 0; k < 2; k++) {
      const cycle = (time * 0.9 + k * 0.5) % 1;
      const bx = vat.centerX + (k === 0 ? -14 : 18);
      const by = vat.centerY + (k === 0 ? 10 : -14);
      const bp = isoToScreen(iso, bx, by, lz + 1);
      ctx.strokeStyle = `rgba(217, 147, 76, ${(1 - cycle) * 0.7})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(bp.sx, bp.sy, 3 + cycle * 9, 1.8 + cycle * 4.5, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }

  _drawCocoaVatFrontLeft(ctx, iso, vat) {
    this._drawBasinFrontFace(ctx, iso, vat, VAT_COPPER, 'left', 2.4);
    const pl = isoToScreen(iso, vat.centerX - 4, vat.y1 + 1, 20);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.roundRect(-24, -8, 48, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#632e0f'; ctx.font = '700 9.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('COCOA', 0, 0.5);
    ctx.restore();
  }

  _drawCocoaVatFrontRight(ctx, iso, vat) {
    this._drawBasinFrontFace(ctx, iso, vat, VAT_COPPER, 'right', 2.4);
    this._drawBasinFrontRim(ctx, iso, vat, 9, VAT_COPPER, 2.4);
  }

  _drawCoolingRack(ctx, iso, rack) {
    // Two-tier bakery pastry cart loaded with cookies & frosted cupcakes!
    this._isoBox(ctx, iso, rack.x0, rack.y0, 0, rack.x1, rack.y1, 18, {
      top: '#e2aa68', left: '#c28546', right: '#a36b32',
    }, 2.4);
    // Corner wooden posts supporting top cooling shelf
    for (const [px, py] of [[rack.x0 + 4, rack.y0 + 4], [rack.x1 - 10, rack.y0 + 4], [rack.x0 + 4, rack.y1 - 10], [rack.x1 - 10, rack.y1 - 10]]) {
      this._isoBox(ctx, iso, px, py, 18, px + 6, py + 6, rack.topZ - 4, {
        top: '#c28546', left: '#a36b32', right: '#8c5928',
      }, 1.8);
    }
    // Top pastry tray
    this._isoBox(ctx, iso, rack.x0 - 2, rack.y0 - 2, rack.topZ - 4, rack.x1 + 2, rack.y1 + 2, rack.topZ, {
      top: '#c7d4de', left: '#95a5b2', right: '#7e8f9c',
    }, 2.2);
    // Freshly iced mini cookies & cupcakes on top tray!
    const treats = [
      [-14, -18, '#c57736', '#ff6b8b'], [14, -18, '#c57736', '#52c48c'],
      [-14, 14, '#d48a44', '#ffe066'], [14, 14, '#c57736', '#ff9ebc'],
    ];
    for (const [dx, dy, baseC, topC] of treats) {
      const p = isoToScreen(iso, rack.centerX + dx, rack.centerY + dy, rack.topZ + 3);
      ctx.fillStyle = baseC; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 7, 4.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = topC;
      ctx.beginPath(); ctx.arc(p.sx, p.sy - 1.2, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawFlourSack(ctx, iso, sack) {
    const bounce = this.flourBounce > 0 ? Math.sin(this.flourBounce * 26) * 4 : 0;
    const base = isoToScreen(iso, sack.centerX, sack.centerY, 0);
    const top = isoToScreen(iso, sack.centerX, sack.centerY, sack.topZ - bounce);

    ctx.save();
    ctx.fillStyle = 'rgba(42, 23, 16, 0.22)';
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy + 4, 32, 16, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#efe2c6'; ctx.strokeStyle = INK; ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(base.sx, base.sy - 17 + bounce * 0.5, 28 + bounce * 0.6, 21 - bounce * 0.4, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#e5d3b0';
    ctx.beginPath();
    ctx.moveTo(top.sx - 11, top.sy + 6);
    ctx.lineTo(top.sx - 16, top.sy - 8);
    ctx.lineTo(top.sx + 16, top.sy - 8);
    ctx.lineTo(top.sx + 11, top.sy + 6);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.strokeStyle = '#d9382e'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(top.sx - 11, top.sy + 4); ctx.lineTo(top.sx + 11, top.sy + 4); ctx.stroke();

    ctx.fillStyle = '#a8342a';
    ctx.font = '700 9.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FLOUR', base.sx, base.sy - 13 + bounce * 0.4);
    ctx.restore();
  }
}
