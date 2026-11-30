// Cozy storybook 2D Top-Down Isometric Santa's Workshop diorama extending BaseIsoScene:
// Cutaway timber room, snowy breakable windows, roaring stone fireplace & chimney,
// spinning circular sawbench, sharpened candy-cane spikes, electrified Christmas tree,
// toy crusher press, arched elf chute door, and scene-owned hazard & spawn hooks.

import { clamp, isoToScreen, setPointVel3D } from '../physics.js';
import { BaseIsoScene, INK } from './baseScene.js';
import { Elf, resolveFloorPoint } from '../actors/elf.js';
import { rand } from '../actors/ragdoll.js';

const MAX_ELVES = 18;

export class WorkshopScene extends BaseIsoScene {
  constructor() {
    super({
      id: 'workshop',
      name: "Santa's Workshop",
      shortName: 'Workshop',
      plaqueTitle: 'WORKSHOP INCIDENTS',
      hintText: 'psst… you can pick up the elves',
      spawnLabel: 'More Elves',
      musicTheme: 'workshop',
    });

    this.sawAngle = 0;
    this.treeShock = 0;
    this.chimneyRumble = 0;

    // Breakable isometric back windows
    this.windows = [
      {
        id: 'left', wall: 'left', a0: 360, a1: 468, z0: 92, z1: 186, hasMoon: true, broken: false,
        repairStand: { x: 30, y: 414, face: Math.PI, wp: { x: 6, y: 414, z: 120 } },
      },
      {
        id: 'right', wall: 'right', a0: 204, a1: 306, z0: 96, z1: 186, hasMoon: false, broken: false,
        repairStand: { x: 186, y: 52, face: -0.48, wp: { x: 248, y: 6, z: 124 } },
      },
    ];

    // Giant Spring-Loaded Toy Crusher Press state machine
    this.pressState = 'idle';
    this.pressTimer = 0;
    this.pressRamZ = 78;
    this.pressCooldown = 0;
  }

  getEffectsConfig() {
    return { roomW: 520, roomD: 520, wallH: 212, doorW: 82, doorH: 96, doorShape: 'arch' };
  }

  triggerTreeShock() {
    this.treeShock = Math.max(this.treeShock, 0.58);
  }

  triggerChimneyRumble(dur = 0.52) {
    this.chimneyRumble = Math.max(this.chimneyRumble, dur);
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

  triggerPress(audio) {
    if (this.pressState !== 'idle' || this.pressCooldown > 0) return false;
    this.pressState = 'arming';
    this.pressTimer = 0.13;
    if (audio) audio.playPressArm();
    return true;
  }

  getLayout(worldW, worldH, opts = {}) {
    const base = this.computeBaseLayout(worldW, worldH, opts);
    const { iso } = base;
    const { wallH } = iso;

    const tree = { x: 58, y: 58, r: 36, h: 124, centerZ: 56 };
    const fireplace = {
      x0: 0, x1: 72, y0: 180, y1: 336, h: 138,
      fireX0: 0, fireX1: 86, fireY0: 198, fireY1: 316, fireZ0: 0, fireZ1: 94,
      centerX: 42, centerY: 258, centerZ: 42,
      chimX0: 0, chimX1: 50, chimY0: 206, chimY1: 310,
      chimTopZ: wallH, chimCenterX: 25, chimCenterY: 258,
    };
    const spikeBox = { x0: 56, x1: 152, y0: 382, y1: 462, topZ: 28 };
    const spikes = [
      { x: 74, y: 440, baseZ: 26, tipZ: 88, kind: 'candycane', hanging: false },
      { x: 104, y: 422, baseZ: 26, tipZ: 102, kind: 'candycane', hanging: false },
      { x: 134, y: 404, baseZ: 26, tipZ: 88, kind: 'candycane', hanging: false },
    ];
    const door = { x0: 106, x1: 188, y: 0, h: 96, spawnX: 147, spawnY: 36, shape: 'arch' };
    const workbench = { x0: 210, x1: 396, y0: 18, y1: 124, topZ: 68 };
    const sawblade = { x: 276, y: 72, z: 68, r: 34 };
    const press = {
      x0: 416, x1: 502, y0: 22, y1: 108, bedZ: 20, topZ: 118,
      ramOpenZ: 78, ramClosedZ: 21, ramH: 25, centerX: 459, centerY: 65, centerZ: 44,
    };
    const toyCrate = {
      x0: 426, x1: 498, y0: 256, y1: 332, topZ: 40, centerX: 462, centerY: 294,
    };

    const obstacles = [
      { id: 'fireplace', kind: 'rect', x0: 0, x1: 72, y0: 180, y1: 336 },
      { id: 'tree', kind: 'circle', x: tree.x, y: tree.y, r: 44 },
      { id: 'spikeBox', kind: 'rect', x0: 56, x1: 152, y0: 382, y1: 462 },
      { id: 'bench_press', kind: 'rect', x0: 208, x1: 504, y0: 16, y1: 126 },
      { id: 'toyCrate', kind: 'rect', x0: toyCrate.x0, x1: toyCrate.x1, y0: toyCrate.y0, y1: toyCrate.y1 },
    ];

    const stations = [
      { id: 'wb_train', x: 356, y: 148, face: -Math.PI * 0.5, kind: 'hammer_train', tools: ['hammer', 'brush'], workPoint: { x: 352, y: 80, z: 86 }, weight: 2.3, nextChain: 'deliver' },
      { id: 'wb_saw', x: 274, y: 148, face: -Math.PI * 0.5, kind: 'saw_wood', tools: ['plank'], workPoint: { x: 276, y: 78, z: 74 }, weight: 1.9, nextChain: 'wb_train' },
      { id: 'wb_side', x: 186, y: 92, face: 0, kind: 'hammer_bench', tools: ['hammer', 'wrench'], workPoint: { x: 214, y: 88, z: 72 }, weight: 1.2, nextChain: 'deliver' },
      { id: 'press_tune', x: 456, y: 146, face: -Math.PI * 0.5, kind: 'tune_press', tools: ['wrench', 'hammer'], workPoint: { x: 456, y: 106, z: 54 }, weight: 1.35, nextChain: 'deliver' },
      { id: 'crate_pack', x: 402, y: 294, face: 0, kind: 'pack_crate', tools: ['hammer', 'gift'], workPoint: { x: 432, y: 294, z: 46 }, weight: 1.9, isDelivery: true },
      { id: 'crate_wrap', x: 458, y: 356, face: -Math.PI * 0.5, kind: 'pack_crate', tools: ['gift', 'brush'], workPoint: { x: 460, y: 324, z: 46 }, weight: 1.4, isDelivery: true },
      { id: 'tree_decor', x: 112, y: 112, face: -Math.PI * 0.75, kind: 'decorate_tree', tools: ['ornament', 'gift'], workPoint: { x: 82, y: 82, z: 62 }, weight: 1.3, isDelivery: true },
      { id: 'door_list', x: 148, y: 54, face: -Math.PI * 0.5, kind: 'check_list', tools: ['list'], workPoint: { x: 148, y: 16, z: 54 }, weight: 0.9 },
      { id: 'rug_craft_1', x: 242, y: 298, face: 0.45, kind: 'floor_craft', tools: ['gift', 'list'], workPoint: { x: 258, y: 306, z: 24 }, weight: 0.95 },
      { id: 'rug_craft_2', x: 306, y: 258, face: 2.55, kind: 'floor_craft', tools: ['gift', 'list'], workPoint: { x: 290, y: 268, z: 24 }, weight: 0.95 },
    ];

    const hidingSpots = [
      { id: 'hide_fireplace', x: 32, y: 150, coverX: 38, coverY: 248, peekFace: 0.55 },
      { id: 'hide_spikes_back', x: 102, y: 358, coverX: 104, coverY: 422, peekFace: 1.25 },
      { id: 'hide_spikes_left', x: 31, y: 422, coverX: 104, coverY: 422, peekFace: 0.15 },
      { id: 'hide_workbench', x: 184, y: 80, coverX: 280, coverY: 78, peekFace: 1.25 },
      { id: 'hide_crate_back', x: 462, y: 232, coverX: 462, coverY: 294, peekFace: 1.9 },
      { id: 'hide_crate_left', x: 404, y: 294, coverX: 462, coverY: 294, peekFace: 2.85 },
      { id: 'hide_door_nook', x: 132, y: 36, coverX: 64, coverY: 64, peekFace: 1.4 },
      { id: 'hide_press_corner', x: 478, y: 146, coverX: 459, coverY: 65, peekFace: 2.25 },
    ];

    return {
      ...base,
      tree,
      fireplace,
      spikeBox,
      spikes,
      press,
      toyCrate,
      windows: this.windows,
      door,
      workbench,
      sawblade,
      obstacles,
      stations,
      hidingSpots,
    };
  }

  getGrabHoverZ(mx, my, layout) {
    const { iso, sawblade, fireplace, spikes, tree, press, windows } = layout;
    const sawScr = isoToScreen(iso, sawblade.x, sawblade.y, sawblade.z);
    if (Math.hypot(mx - sawScr.sx, my - sawScr.sy) < 76) return sawblade.z + 4;

    const chimScr = isoToScreen(iso, fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ);
    if (Math.hypot(mx - chimScr.sx, my - chimScr.sy) < 54) return fireplace.chimTopZ + 12;

    const fpScr = isoToScreen(iso, fireplace.centerX, fireplace.centerY, fireplace.centerZ);
    if (Math.hypot(mx - fpScr.sx, my - fpScr.sy) < 82) return fireplace.centerZ;

    if (tree) {
      const ts = isoToScreen(iso, tree.x, tree.y, tree.centerZ);
      if (Math.hypot(mx - ts.sx, my - ts.sy) < 74) return tree.centerZ;
    }
    if (press) {
      const ps = isoToScreen(iso, press.centerX, press.centerY, press.centerZ);
      if (Math.hypot(mx - ps.sx, my - ps.sy) < 78) return press.bedZ + 22;
    }
    for (const sp of spikes) {
      const spScr = isoToScreen(iso, sp.x, sp.y, sp.tipZ);
      if (Math.hypot(mx - spScr.sx, my - spScr.sy) < 58) return sp.tipZ;
    }
    if (windows) {
      for (const win of windows) {
        const midA = (win.a0 + win.a1) * 0.5;
        const midZ = (win.z0 + win.z1) * 0.5;
        const ws = win.wall === 'left'
          ? isoToScreen(iso, 0, midA, midZ)
          : isoToScreen(iso, midA, 0, midZ);
        if (Math.hypot(mx - ws.sx, my - ws.sy) < 72) return midZ;
      }
    }
    return 52;
  }

  onReleaseGrab(actor, gr, layout, fx, audio) {
    const { iso, fireplace } = layout;
    if (actor.enterChimney && actor.chimneyCooldown <= 0) {
      const chimScr = isoToScreen(iso, fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ);
      // A torn-off part just drops in; only the body itself gets the chimney ride.
      if (Math.hypot(gr.lastScrX - chimScr.sx, gr.lastScrY - chimScr.sy) < 58 && !actor.isLoosePoint(gr.i)) {
        actor.enterChimney(fireplace, iso, fx, audio, (d) => this.triggerChimneyRumble(d));
        return true;
      }
    }
    return false;
  }

  collideActorHazards(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, fireplace, tree, press, sawblade, workbench } = env.layout;

    // HAZARD 1: Fireplace & Chimney
    if (fireplace) {
      if (
        actor.enterChimney &&
        actor.held === 0 &&
        actor.chimneyCooldown <= 0 &&
        i <= 2 &&
        pt.x >= fireplace.chimX0 - 8 && pt.x <= fireplace.chimX1 + 14 &&
        pt.y >= fireplace.chimY0 - 8 && pt.y <= fireplace.chimY1 + 8 &&
        pt.z >= fireplace.chimTopZ - 26 && pt.z <= fireplace.chimTopZ + 32 &&
        (pt.z - pt.pz) <= 0.8 &&
        !actor.isLoosePoint(i)
      ) {
        actor.enterChimney(fireplace, iso, fx, audio, (d) => this.triggerChimneyRumble(d));
        return true;
      }
      if (
        pt.x >= fireplace.fireX0 && pt.x <= fireplace.fireX1 &&
        pt.y >= fireplace.fireY0 && pt.y <= fireplace.fireY1 &&
        pt.z >= fireplace.fireZ0 && pt.z <= fireplace.fireZ1
      ) {
        actor.ignite(iso, fx, audio, { ptIndex: i });
      }
    }

    // HAZARD 4: High-Voltage Electrified Christmas Tree
    if (tree && actor.canShockPoint(i)) {
      if (Math.hypot(pt.x - tree.x, pt.y - tree.y) < tree.r + pt.r + 6 && pt.z >= 0 && pt.z <= tree.h) {
        actor.shock(tree.x, tree.y, tree.centerZ, iso, fx, audio, onDeath, actor.held > 0, () => this.triggerTreeShock(), i);
      }
    }

    // HAZARD 5: Giant Spring-Loaded Toy Crusher Press detection
    if (press && i <= 2) {
      if (
        pt.x > press.x0 - 4 && pt.x < press.x1 + 4 &&
        pt.y > press.y0 - 4 && pt.y < press.y1 + 4 &&
        pt.z >= press.bedZ - 10 && pt.z < 112
      ) {
        const ptSpd = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
        if (actor.alive || actor.held > 0 || ptSpd > 55) {
          this.triggerPress(audio);
        }
      }
    }

    // HAZARD 2: Spinning Circular Toy Saw
    if (sawblade) {
      const dx = pt.x - sawblade.x;
      const dy = pt.y - sawblade.y;
      const dz = pt.z - sawblade.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < sawblade.r + pt.r + 4) {
        const nx = dx / (dist || 1);
        const ny = dy / (dist || 1);
        const nz = dz / (dist || 1);
        if (!pt.pin) {
          pt.x = sawblade.x + nx * (sawblade.r + pt.r + 6);
          pt.y = sawblade.y + ny * (sawblade.r + pt.r + 6);
          pt.z = Math.max(workbench.topZ + pt.r, sawblade.z + nz * (sawblade.r + pt.r + 6));
          setPointVel3D(pt, nx * 620 - ny * 720, ny * 620 + nx * 720, 480 + Math.random() * 240);
        }
        if (pt.hit <= 0) {
          pt.hit = 0.24;
          audio.playSawHit();
          fx.burstSparks3D(sawblade.x + nx * sawblade.r, sawblade.y + ny * sawblade.r, sawblade.z + 10, 12);
          fx.sprayBlood3D(pt.x, pt.y, pt.z, nx - ny * 0.4, ny + nx * 0.4, 0.7, 14, 450);
          fx.splatFloor(iso, pt.x + rand(-24, 24), pt.y + rand(-24, 24), rand(8, 14), 0, 0);
          fx.addShake(7);
          const nowSec = performance.now() * 0.001;
          if (nowSec - actor.lastSawPopupTime > 0.28) {
            actor.lastSawPopupTime = nowSec;
            const scr = isoToScreen(iso, sawblade.x, sawblade.y, sawblade.z + 44);
            fx.addImpactPopup(scr.sx + rand(-16, 16), scr.sy + rand(-8, 6), 'BZZZT!', '#ffea00');
          }
          const bone = actor.findBoneForPoint(i);
          if (bone) {
            actor.sever(bone, iso, fx, audio, onDeath);
          } else {
            actor.hurt(55, i === 0 ? 'head' : 'torso', pt, nx, ny, nz, iso, fx, audio, onDeath, {
              silentSplat: true,
              noPopup: true,
            });
          }
        }
      }
    }

    return false;
  }

  collideActorFurniture(actor, pt, i, dt, env, fx, audio, onDeath) {
    const { iso, workbench, press, toyCrate, spikes } = env.layout;

    if (workbench) {
      this.collidePointWithBox(actor, pt, i, workbench, dt, iso, fx, audio, onDeath, { skipBack: true });
    }

    if (press) {
      const px0 = press.x0 - pt.r * 0.5;
      const px1 = press.x1 + pt.r * 0.5;
      const py0 = press.y0 - pt.r * 0.5;
      const py1 = press.y1 + pt.r * 0.5;
      const pz1 = press.bedZ + pt.r;
      if (pt.x > px0 && pt.x < px1 && pt.y > py0 && pt.y < py1 && pt.z < pz1 && pt.pz >= press.bedZ - 12) {
        const vn = pt.pz - pt.z;
        pt.z = pz1;
        if (vn > 0) {
          pt.pz = pt.z - vn * 0.22;
          actor._impact(i, vn / dt, 0, 0, 1, 'floor', iso, fx, audio, onDeath);
        }
        pt.px = pt.x - (pt.x - pt.px) * 0.82;
        pt.py = pt.y - (pt.y - pt.py) * 0.82;
      }
      if (this.pressState === 'holding') {
        if (pt.x > press.x0 + 4 && pt.x < press.x1 - 4 && pt.y > press.y0 + 4 && pt.y < press.y1 - 4) {
          const maxZ = this.pressRamZ + 2;
          if (pt.z > maxZ && pt.z < this.pressRamZ + press.ramH) {
            pt.z = Math.max(press.bedZ + 2, maxZ);
            pt.pz = pt.z;
          }
        }
      }
    }

    if (toyCrate) {
      if (i === 0) this.collideBonesWithBox(actor, toyCrate);
      this.collidePointWithBox(actor, pt, i, toyCrate, dt, iso, fx, audio, onDeath);
    }

    // HAZARD 3: Festive Candy-Cane Spikes
    if (spikes && !pt.impaledOn && actor.isImpaleEligiblePoint(i)) {
      const speed = Math.hypot(pt.x - pt.px, pt.y - pt.py, pt.z - pt.pz) / dt;
      if (speed > 190) {
        for (const sp of spikes) {
          if (Math.hypot(pt.x - sp.x, pt.y - sp.y, pt.z - sp.tipZ) < 22) {
            actor.impaleOn(i, sp, iso, fx, audio, onDeath);
            break;
          }
        }
      }
    }
  }

  spawnInitialActors(layout) {
    const actors = [];
    const count = layout.isCompact ? 5 : 7;
    const stations = layout.stations || [];
    const starterOrder = [
      'wb_train', 'crate_pack', 'wb_saw', 'tree_decor', 'press_tune',
      'rug_craft_1', 'door_list', 'wb_side', 'rug_craft_2',
    ];

    for (let i = 0; i < count; i++) {
      const stId = starterOrder[i % starterOrder.length];
      const st = stations.find((s) => s.id === stId);
      let elf;
      if (st && i < 4) {
        const tool = st.tools && st.tools.length > 0 ? st.tools[0] : null;
        elf = new Elf(st.x, st.y, { heading: st.face, prop: tool, stationId: st.id, workKind: st.kind });
        elf.state = 'work';
        elf.aiMode = 'working';
        elf.moving = false;
        elf.workPoint = st.workPoint;
        elf.goalX = st.x;
        elf.goalY = st.y;
        elf.goalFace = st.face;
        elf.stateTimer = 2.6 + Math.random() * 4.2;
        elf.workActionCooldown = 0.25 + Math.random() * 0.5;
      } else if (st) {
        const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.5;
        const sx = 270 + Math.cos(angle) * (65 + Math.random() * 55);
        const sy = 275 + Math.sin(angle) * (65 + Math.random() * 55);
        const safe = resolveFloorPoint(sx, sy, layout.walkBounds, layout.obstacles, 18);
        const carrying = st.isDelivery && Math.random() < 0.7;
        const tool = carrying ? 'gift' : (st.tools && st.tools.length > 0 ? st.tools[0] : null);
        elf = new Elf(safe.x, safe.y, { heading: Math.atan2(st.y - safe.y, st.x - safe.x), prop: tool, stationId: st.id, workKind: st.kind });
        elf.carryingGift = carrying;
        elf.workPoint = st.workPoint;
        elf.goalX = st.x;
        elf.goalY = st.y;
        elf.goalFace = st.face;
        elf.aiMode = carrying ? 'deliver' : 'to_station';
      } else {
        const safe = resolveFloorPoint(260 + (i - 3) * 32, 270, layout.walkBounds, layout.obstacles, 18);
        elf = new Elf(safe.x, safe.y);
      }
      actors.push(elf);
    }
    return actors;
  }

  spawnActorFromDoor(actors, layout, fx, audio, ringBell = true) {
    if (actors.length >= MAX_ELVES) {
      const oldestDeadIdx = actors.findIndex((e) => e.dead && e.held === 0);
      if (oldestDeadIdx !== -1) actors.splice(oldestDeadIdx, 1);
      else return;
    }

    this.triggerDoor();
    if (ringBell) audio.playBell();

    const { door } = layout;
    const elf = new Elf(door.spawnX, door.spawnY, {
      heading: Math.PI * 0.5 + (Math.random() - 0.5) * 0.6,
      spawnDrop: true,
      zOffset: 10,
      vx: (Math.random() - 0.5) * 140,
      vy: 240 + Math.random() * 130,
      vz: 260 + Math.random() * 120,
    });
    fx.emitDust3D(door.spawnX, door.spawnY, 24, 8, '#fff5e1');
    const scr = isoToScreen(layout.iso, elf.head.x, elf.head.y, elf.head.z);
    fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Hiya!', false, elf.head);
    actors.push(elf);
  }

  autoMaintainPopulation(dt, actors, layout, fx, audio, state) {
    const target = layout.isCompact ? 5 : 7;
    const aliveCount = actors.filter((e) => e.alive).length;
    if (aliveCount < target) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        this.spawnActorFromDoor(actors, layout, fx, audio, aliveCount === 0);
        state.spawnTimer = 1.6 + Math.random() * 1.8;
      }
    } else {
      state.spawnTimer = 1.4;
    }
  }

  update(dt, ctxObj = {}) {
    this.updateBase(dt);
    this.sawAngle += dt * 21;
    if (this.treeShock > 0) this.treeShock = Math.max(0, this.treeShock - dt);
    if (this.chimneyRumble > 0) this.chimneyRumble = Math.max(0, this.chimneyRumble - dt);
    if (this.pressCooldown > 0) this.pressCooldown = Math.max(0, this.pressCooldown - dt);

    if (this.pressState === 'arming') {
      this.pressTimer -= dt;
      this.pressRamZ = 78 + Math.sin(this.pressTimer * 95) * 2.4 + 2.5;
      if (this.pressTimer <= 0) {
        this.pressState = 'slamming';
        this.pressTimer = 0.062;
      }
    } else if (this.pressState === 'slamming') {
      this.pressTimer -= dt;
      const frac = 1 - Math.max(0, this.pressTimer / 0.062);
      const ease = frac * frac;
      this.pressRamZ = 80.5 + (21 - 80.5) * ease;
      if (this.pressTimer <= 0) {
        this.pressRamZ = 21;
        this.pressState = 'holding';
        this.pressTimer = 0.46;
        if (!ctxObj.counterOnly && ctxObj.layout) {
          this._handlePressSlam(ctxObj);
        }
      }
    } else if (this.pressState === 'holding') {
      this.pressRamZ = 21;
      this.pressTimer -= dt;
      if (this.pressTimer <= 0) {
        this.pressState = 'rising';
        this.pressTimer = 0.85;
      }
    } else if (this.pressState === 'rising') {
      this.pressTimer -= dt;
      const frac = 1 - Math.max(0, this.pressTimer / 0.85);
      const smooth = frac * frac * (3 - 2 * frac);
      this.pressRamZ = 21 + (78 - 21) * smooth;
      if (this.pressTimer <= 0) {
        this.pressRamZ = 78;
        this.pressState = 'idle';
        this.pressCooldown = 0.25;
      }
    } else {
      this.pressRamZ = 78;
    }
  }

  _handlePressSlam({ layout, actors, fx, audio, scares, raiseThreat, onActorDeath }) {
    const { iso, press } = layout;
    audio.playPressSlam();
    fx.addShake(11);
    fx.burstSparks3D(press.centerX, press.centerY, press.bedZ + 6, 14);
    fx.emitDust3D(press.centerX, press.centerY, press.bedZ + 4, 10, '#d8d2c5');

    let crushedAny = false;
    for (const e of actors) {
      const inside = e.p.some(
        (pt) =>
          pt.x >= press.x0 - 6 && pt.x <= press.x1 + 6 &&
          pt.y >= press.y0 - 6 && pt.y <= press.y1 + 6 &&
          pt.z >= press.bedZ - 14 && pt.z <= 106
      );
      if (inside) {
        e.crushByPress(press, iso, fx, audio, onActorDeath);
        crushedAny = true;
      }
    }
    if (crushedAny) {
      scares.push({ x: press.centerX, y: press.centerY, t: 2.8 });
      raiseThreat(10.5);
    }
  }

  getEnvExtras() {
    return {
      pressRamZ: this.pressRamZ,
      pressState: this.pressState,
      onRepairWindow: (id) => this.repairWindow(id),
    };
  }

  getDiagnosticExtras() {
    return {
      pressState: this.pressState,
      pressRamZ: this.pressRamZ,
      treeShock: this.treeShock,
      chimneyRumble: this.chimneyRumble,
      windows: this.windows.map((w) => ({ id: w.id, broken: w.broken })),
    };
  }

  // ---- Layer 1: Isometric cutaway room shell ----
  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    this._renderCachedShell(ctx, layout, time, skipBackdrop, this._renderStaticShell, this._renderDynamicShell);
  }

  _renderStaticShell(ctx, layout) {
    const { iso, door, workbench, windows } = layout;
    const { roomW, roomD, wallH } = iso;

    ctx.save();
    this._poly(ctx, iso, [
      [0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34],
    ], 'rgba(8, 5, 12, 0.45)', null, 0);
    ctx.restore();

    const slabD = 22;
    this._poly(ctx, iso, [
      [0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD],
    ], '#6e3d1e', INK, 3);
    this._poly(ctx, iso, [
      [roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD],
    ], '#542d15', INK, 3);

    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);
    const brokenRightWins = (windows || []).filter((w) => w.wall === 'right' && w.broken);

    const blTop = isoToScreen(iso, 0, 0, wallH);
    const blBot = isoToScreen(iso, 0, roomD, 0);
    const blGrad = ctx.createLinearGradient(blTop.sx, blTop.sy, blBot.sx, blBot.sy);
    blGrad.addColorStop(0, '#c2844d');
    blGrad.addColorStop(0.55, '#d8a46c');
    blGrad.addColorStop(1, '#ba7c47');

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
    ctx.strokeStyle = 'rgba(72, 38, 18, 0.28)';
    ctx.lineWidth = 2;
    for (let y = 52; y < roomD; y += 52) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, 0, y, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    const brGrad = ctx.createLinearGradient(blTop.sx, blTop.sy, isoToScreen(iso, roomW, 0, 0).sx, isoToScreen(iso, roomW, 0, 0).sy);
    brGrad.addColorStop(0, '#d2955c');
    brGrad.addColorStop(0.55, '#e5b57e');
    brGrad.addColorStop(1, '#c98c53');

    ctx.save();
    if (brokenRightWins.length > 0) {
      ctx.beginPath();
      this._tracePoly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]]);
      for (const w of brokenRightWins) {
        this._tracePoly(ctx, iso, [[w.a0, 0, w.z0], [w.a1, 0, w.z0], [w.a1, 0, w.z1], [w.a0, 0, w.z1]]);
      }
      ctx.clip('evenodd');
    }
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], brGrad, INK, 3);
    ctx.strokeStyle = 'rgba(72, 38, 18, 0.28)';
    ctx.lineWidth = 2;
    for (let x = 52; x < roomW; x += 52) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, 0, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);

    const wainH = 74;
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wainH], [0, 0, wainH]], '#9d5f32', INK, 2);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wainH], [0, 0, wainH]], '#ac6b3a', INK, 2);
    this._poly(ctx, iso, [[0, 0, wainH], [0, roomD, wainH], [0, roomD, wainH + 8], [0, 0, wainH + 8]], '#7f4621', INK, 2);
    this._poly(ctx, iso, [[0, 0, wainH], [roomW, 0, wainH], [roomW, 0, wainH + 8], [0, 0, wainH + 8]], '#8d4f26', INK, 2);

    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH]], '#7c431f', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH]], '#8b4e27', INK, 2.8);
    this._poly(ctx, iso, [[-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH]], '#633519', INK, 2.8);
    this._poly(ctx, iso, [[roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH]], '#5b3016', INK, 2.8);

    const fTop = isoToScreen(iso, 0, 0, 0);
    const fBot = isoToScreen(iso, roomW, roomD, 0);
    const floorGrad = ctx.createLinearGradient(fTop.sx, fTop.sy, fBot.sx, fBot.sy);
    floorGrad.addColorStop(0, '#a66838');
    floorGrad.addColorStop(0.5, '#995c2f');
    floorGrad.addColorStop(1, '#844b23');
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]], floorGrad, INK, 3);

    ctx.save();
    this._clipFloorDiamond(ctx, iso);

    ctx.strokeStyle = 'rgba(42, 23, 16, 0.34)';
    ctx.lineWidth = 2;
    for (let y = 44; y < roomD; y += 44) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, roomW, y, 0);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      const offset = ((y / 44) % 2) * 65;
      for (let x = 80 + offset; x < roomW; x += 140) {
        const j1 = isoToScreen(iso, x, y - 44, 0);
        const j2 = isoToScreen(iso, x, y, 0);
        ctx.beginPath(); ctx.moveTo(j1.sx, j1.sy); ctx.lineTo(j2.sx, j2.sy); ctx.stroke();
      }
    }

    const rugC = isoToScreen(iso, roomW * 0.52, roomD * 0.54, 0);
    const rugRx = 148 * iso.isoX;
    const rugRy = 148 * iso.isoY;
    ctx.save();
    ctx.translate(rugC.sx, rugC.sy);
    ctx.fillStyle = '#b92d27';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, 0, rugRx, rugRy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#f4c542';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.ellipse(0, 0, rugRx * 0.80, rugRy * 0.80, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#3c8c4a';
    ctx.beginPath(); ctx.ellipse(0, 0, rugRx * 0.60, rugRy * 0.60, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.restore();

    for (const win of windows || this.windows) {
      this._drawIsoWindowStatic(ctx, iso, win);
    }
    this._drawIsoWallShelf(ctx, iso, workbench.x0 + 104, workbench.x1 + 2, 134);
    this._drawIsoElfDoorFrame(ctx, iso, door);
  }

  _renderDynamicShell(ctx, layout, time) {
    const { iso, fireplace, windows } = layout;

    ctx.save();
    this._clipFloorDiamond(ctx, iso);
    const fpGlow = isoToScreen(iso, fireplace.centerX + 40, fireplace.centerY, 0);
    const flicker = 0.92 + Math.sin(time * 13) * 0.05 + Math.cos(time * 21) * 0.03;
    const fRad = 210 * flicker;
    const fg = ctx.createRadialGradient(fpGlow.sx, fpGlow.sy, 14, fpGlow.sx, fpGlow.sy, fRad);
    fg.addColorStop(0, 'rgba(255, 174, 52, 0.34)');
    fg.addColorStop(0.55, 'rgba(255, 118, 28, 0.14)');
    fg.addColorStop(1, 'rgba(255, 118, 28, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(fpGlow.sx - fRad, fpGlow.sy - fRad, fRad * 2, fRad * 2);
    ctx.restore();

    for (const win of windows || this.windows) {
      this._drawIsoWindowDynamic(ctx, iso, win, time);
    }
    this._drawIsoFairyLights(ctx, iso, time);
  }

  _drawIsoWindowStatic(ctx, iso, win) {
    const { wall, a0, a1, z0, z1, hasMoon, broken } = win;
    const pt = (a, z) => (wall === 'left' ? isoToScreen(iso, 0, a, z) : isoToScreen(iso, a, 0, z));
    const wPt = (u, v) => pt(a0 + (a1 - a0) * u, z0 + (z1 - z0) * v);
    const p00 = pt(a0, z0);
    const p10 = pt(a1, z0);
    const p11 = pt(a1, z1);
    const p01 = pt(a0, z1);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p00.sx, p00.sy);
    ctx.lineTo(p10.sx, p10.sy);
    ctx.lineTo(p11.sx, p11.sy);
    ctx.lineTo(p01.sx, p01.sy);
    ctx.closePath();

    ctx.save();
    ctx.clip();

    if (!broken) {
      const minY = Math.min(p01.sy, p11.sy);
      const maxY = Math.max(p00.sy, p10.sy);
      const sky = ctx.createLinearGradient(0, minY, 0, maxY);
      sky.addColorStop(0, '#142042');
      sky.addColorStop(1, '#29487a');
      ctx.fillStyle = sky;
      ctx.fill();

      if (hasMoon) {
        const mp = wPt(0.32, 0.72);
        ctx.fillStyle = '#ffe98a';
        ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1b2c54';
        ctx.beginPath(); ctx.arc(mp.sx + 4, mp.sy - 2, 9.5, 0, Math.PI * 2); ctx.fill();
      }

      const h0 = wPt(0, 0), h1 = wPt(1, 0), h2 = wPt(1, 0.24), hm = wPt(0.5, 0.30), h3 = wPt(0, 0.22);
      ctx.fillStyle = '#d8ebfa';
      ctx.beginPath();
      ctx.moveTo(h0.sx, h0.sy); ctx.lineTo(h3.sx, h3.sy);
      ctx.quadraticCurveTo(hm.sx, hm.sy, h2.sx, h2.sy);
      ctx.lineTo(h1.sx, h1.sy);
      ctx.closePath();
      ctx.fill();

      const g1 = wPt(0.14, 0.88), g2 = wPt(0.34, 0.88), g3 = wPt(0.16, 0.56), g4 = wPt(0.06, 0.56);
      ctx.fillStyle = 'rgba(220, 245, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(g1.sx, g1.sy); ctx.lineTo(g2.sx, g2.sy);
      ctx.lineTo(g3.sx, g3.sy); ctx.lineTo(g4.sx, g4.sy);
      ctx.closePath();
      ctx.fill();
    } else {
      const shardSets = [
        [[0.0, 0.96], [0.16, 0.98], [0.10, 0.78]],
        [[0.16, 0.98], [0.34, 0.98], [0.27, 0.86]],
        [[0.68, 0.98], [0.96, 0.98], [0.85, 0.76]],
        [[0.98, 0.95], [0.98, 0.68], [0.82, 0.76]],
        [[0.98, 0.34], [0.98, 0.02], [0.78, 0.16]],
        [[0.78, 0.02], [0.54, 0.02], [0.66, 0.17]],
        [[0.26, 0.02], [0.02, 0.02], [0.14, 0.22]],
        [[0.02, 0.22], [0.02, 0.56], [0.17, 0.42]],
      ];
      ctx.fillStyle = 'rgba(205, 240, 255, 0.72)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      for (const tri of shardSets) {
        const s0 = wPt(tri[0][0], tri[0][1]);
        const s1 = wPt(tri[1][0], tri[1][1]);
        const s2 = wPt(tri[2][0], tri[2][1]);
        ctx.beginPath();
        ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy); ctx.lineTo(s2.sx, s2.sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    const midA = (a0 + a1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    ctx.strokeStyle = '#7c431f';
    ctx.lineWidth = 5;
    ctx.lineCap = 'butt';
    if (!broken) {
      const v0 = pt(midA, z0), v1 = pt(midA, z1);
      const hL = pt(a0, midZ), hR = pt(a1, midZ);
      ctx.beginPath();
      ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy);
      ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy);
      ctx.stroke();
    } else {
      const stubs = [
        [wPt(0.5, 0), wPt(0.5, 0.14)],
        [wPt(0.5, 1), wPt(0.5, 0.86)],
        [wPt(0, 0.5), wPt(0.14, 0.5)],
        [wPt(1, 0.5), wPt(0.87, 0.5)],
      ];
      ctx.beginPath();
      for (const [s0, s1] of stubs) {
        ctx.moveTo(s0.sx, s0.sy); ctx.lineTo(s1.sx, s1.sy);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = '#7c431f';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy);
    ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    if (wall === 'left') {
      this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 10, a1 + 6, z0 + 2, { top: '#f4f9ff', left: '#9e5d32', right: '#854c27' }, 2.2);
    } else {
      this._isoBox(ctx, iso, a0 - 6, 0, z0 - 6, a1 + 6, 10, z0 + 2, { top: '#f4f9ff', left: '#9e5d32', right: '#854c27' }, 2.2);
    }
    ctx.restore();
  }

  _drawIsoWindowDynamic(ctx, iso, win, time) {
    const { wall, a0, a1, z0, z1, broken } = win;
    const pt = (a, z) => (wall === 'left' ? isoToScreen(iso, 0, a, z) : isoToScreen(iso, a, 0, z));
    const wPt = (u, v) => pt(a0 + (a1 - a0) * u, z0 + (z1 - z0) * v);
    const p00 = pt(a0, z0), p10 = pt(a1, z0), p11 = pt(a1, z1), p01 = pt(a0, z1);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p00.sx, p00.sy); ctx.lineTo(p10.sx, p10.sy);
    ctx.lineTo(p11.sx, p11.sy); ctx.lineTo(p01.sx, p01.sy);
    ctx.closePath();
    ctx.clip();

    if (!broken) {
      ctx.fillStyle = '#fff5b8';
      for (const [su, sv] of [[0.22, 0.78], [0.74, 0.80], [0.50, 0.64], [0.80, 0.50], [0.26, 0.44]]) {
        const sp = wPt(su, sv);
        const r = Math.max(0.8, 1.3 + Math.sin(time * 3.2 + su * 9) * 0.7);
        ctx.beginPath(); ctx.arc(sp.sx, sp.sy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.beginPath();
      for (let i = 0; i < 20; i++) {
        const sf = this.snowflakes[i];
        const sp = wPt((sf.u + Math.sin(time * 1.4 + sf.drift) * 0.04 + 1) % 1, 1 - sf.v);
        const r = sf.r * 0.85;
        ctx.moveTo(sp.sx + r, sp.sy);
        ctx.arc(sp.sx, sp.sy, r, 0, Math.PI * 2);
      }
      ctx.fill();

      const midA = (a0 + a1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const v0 = pt(midA, z0), v1 = pt(midA, z1);
      const hL = pt(a0, midZ), hR = pt(a1, midZ);
      ctx.strokeStyle = '#7c431f';
      ctx.lineWidth = 5;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(v0.sx, v0.sy); ctx.lineTo(v1.sx, v1.sy);
      ctx.moveTo(hL.sx, hL.sy); ctx.lineTo(hR.sx, hR.sy);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const sf = this.snowflakes[i];
        const sp = wPt((sf.u + time * 0.12 + Math.sin(time * 2.6 + sf.drift) * 0.07) % 1, 1 - sf.v);
        const r = sf.r * 0.9;
        ctx.moveTo(sp.sx + r, sp.sy);
        ctx.arc(sp.sx, sp.sy, r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  _drawIsoWallShelf(ctx, iso, x0, x1, z) {
    this._isoBox(ctx, iso, x0, 0, z - 8, x1, 24, z, { top: '#b5743e', left: '#8b4e27', right: '#733f1e' }, 2.2);
    this._isoBox(ctx, iso, x0 + 10, 4, z, x0 + 36, 20, z + 24, { top: '#4da6e0', left: '#3b8ec4', right: '#2f729e' }, 2);
    this._isoBox(ctx, iso, x0 + 44, 5, z, x0 + 68, 20, z + 19, { top: '#e8493f', left: '#d9382e', right: '#b32820' }, 2);
    const tb = isoToScreen(iso, x1 - 18, 12, z + 12);
    ctx.save();
    ctx.fillStyle = '#b97a45'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tb.sx - 6, tb.sy - 11, 3.8, 0, Math.PI * 2); ctx.arc(tb.sx + 6, tb.sy - 11, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(tb.sx, tb.sy + 4, 9, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(tb.sx, tb.sy - 6, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(tb.sx - 3, tb.sy - 7, 1.4, 0, Math.PI * 2); ctx.arc(tb.sx + 3, tb.sy - 7, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _doorArchPts(door, yDepth = 0) {
    const { x0, x1, h } = door;
    const w = x1 - x0;
    const archStartZ = h - w * 0.48;
    const pts = [[x0, yDepth, 0], [x0, yDepth, archStartZ]];
    const steps = 8;
    for (let i = 1; i < steps; i++) {
      const a = Math.PI * (1 - i / steps);
      const rx = x0 + w * (0.5 + 0.5 * Math.cos(a));
      const rz = archStartZ + (h - archStartZ) * Math.sin(a);
      pts.push([rx, yDepth, rz]);
    }
    pts.push([x1, yDepth, archStartZ], [x1, yDepth, 0]);
    return pts;
  }

  _drawIsoElfDoorFrame(ctx, iso, door) {
    const { x0, x1, h } = door;
    const midX = (x0 + x1) * 0.5;
    this._poly(ctx, iso, this._doorArchPts(door, 0), '#24140e', INK, 2.8);

    const pl = isoToScreen(iso, midX, 0, h + 16);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#f4d39e'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-37, -9, 74, 17, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 9.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WORKSHOP', 0, 0);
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

    const leafX1 = x0 + w * cosA;
    const leafY1 = w * sinA;
    const leafPts = [[x0, 0, 0], [x0, 0, archStartZ]];
    for (let i = 1; i < 8; i++) {
      const a = Math.PI * (1 - i / 8);
      const frac = 0.5 + 0.5 * Math.cos(a);
      leafPts.push([x0 + (leafX1 - x0) * frac, leafY1 * frac, archStartZ + (h - archStartZ) * Math.sin(a)]);
    }
    leafPts.push([leafX1, leafY1, archStartZ], [leafX1, leafY1, 0]);

    if (openAngle > 0.04) {
      const thick = 5;
      const bx1 = leafX1 + sinA * thick;
      const by1 = leafY1 - cosA * thick;
      this._poly(ctx, iso, [
        [leafX1, leafY1, 0], [bx1, by1, 0], [bx1, by1, archStartZ], [leafX1, leafY1, archStartZ],
      ], '#24592d', INK, 2.2);
    }

    if (facing > 0.02) {
      this._poly(ctx, iso, leafPts, '#3c8c4a', null, 0);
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
      const knob = isoToScreen(iso, x0 + (leafX1 - x0) * 0.78, leafY1 * 0.78 + 2, 42);
      ctx.save();
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(knob.sx, knob.sy, Math.max(2, 4 * Math.min(1, facing + 0.2)), 4, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (facing < -0.02) {
      this._poly(ctx, iso, leafPts, '#2e7039', INK, 2.8);
      const knob = isoToScreen(iso, x0 + (leafX1 - x0) * 0.78, leafY1 * 0.78 - 2, 42);
      ctx.save();
      ctx.fillStyle = '#cfa336'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(knob.sx, knob.sy, Math.max(2, 3.6 * Math.min(1, -facing + 0.2)), 3.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  _drawIsoFairyLights(ctx, iso, time) {
    const bulbColors = ['#ff4d4d', '#ffe066', '#4cd964', '#4da6ff', '#ff9f1c'];
    const { roomW, roomD, wallH } = iso;

    const drawStrand = (wall, len) => {
      const segs = 3;
      const segLen = len / segs;
      for (let s = 0; s < segs; s++) {
        const a0 = s * segLen;
        const a1 = (s + 1) * segLen;
        const p0 = wall === 'left' ? isoToScreen(iso, 0, a0, wallH - 4) : isoToScreen(iso, a0, 0, wallH - 4);
        const p1 = wall === 'left' ? isoToScreen(iso, 0, a1, wallH - 4) : isoToScreen(iso, a1, 0, wallH - 4);
        const pm = wall === 'left'
          ? isoToScreen(iso, 0, (a0 + a1) * 0.5, wallH - 36)
          : isoToScreen(iso, (a0 + a1) * 0.5, 0, wallH - 36);

        ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.quadraticCurveTo(pm.sx, pm.sy, p1.sx, p1.sy); ctx.stroke();

        for (let i = 1; i <= 3; i++) {
          const t = i / 4;
          const bx = (1 - t) * (1 - t) * p0.sx + 2 * (1 - t) * t * pm.sx + t * t * p1.sx;
          const by = (1 - t) * (1 - t) * p0.sy + 2 * (1 - t) * t * pm.sy + t * t * p1.sy;
          const idx = s * 3 + i + (wall === 'right' ? 10 : 0);
          const col = bulbColors[idx % bulbColors.length];
          const glow = 0.6 + 0.4 * Math.sin(time * 3.5 + idx * 1.4);

          ctx.fillStyle = col;
          ctx.globalAlpha = 0.25 * glow;
          ctx.beginPath(); ctx.arc(bx, by + 5, 11, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.ellipse(bx, by + 5, 3.8, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    };

    ctx.save();
    drawStrand('left', roomD);
    drawStrand('right', roomW);
    ctx.restore();
  }

  getDepthRenderables(layout, time) {
    const { iso, tree, fireplace, spikeBox, spikes, press, toyCrate, workbench, sawblade } = layout;
    const colW = 12;
    const headerZ0 = press.topZ - 12;
    const tx0 = workbench.x1 - 66;
    const ty0 = workbench.y0 + 40;

    const list = [
      { x0: tree.x - 32, x1: tree.x + 32, y0: tree.y - 32, y1: tree.y + 32, z0: 0, z1: tree.h, draw: (ctx) => this._drawIsoTree(ctx, iso, tree, time) },
      { x0: fireplace.x0, x1: fireplace.x1 - 24, y0: fireplace.y0, y1: fireplace.y1, z0: 0, z1: iso.wallH, draw: (ctx) => this._drawIsoFireplace(ctx, iso, fireplace, time) },
      { x0: spikeBox.x0, x1: spikeBox.x1, y0: spikeBox.y0, y1: spikeBox.y1, z0: 0, z1: spikeBox.topZ, draw: (ctx) => this._drawIsoSpikeBox(ctx, iso, spikeBox, spikes) },
      { x0: workbench.x0, x1: workbench.x1, y0: workbench.y0, y1: workbench.y1, z0: 0, z1: workbench.topZ, draw: (ctx) => this._drawIsoWorkbenchTable(ctx, iso, workbench, sawblade) },
      { x0: sawblade.x - sawblade.r, x1: sawblade.x + sawblade.r, y0: sawblade.y - 5, y1: sawblade.y + 5, z0: workbench.topZ, z1: workbench.topZ + sawblade.r + 3, draw: (ctx) => this._drawIsoSawblade(ctx, iso, workbench, sawblade) },
      { x0: tx0, x1: tx0 + 42, y0: ty0, y1: ty0 + 24, z0: workbench.topZ, z1: workbench.topZ + 32, draw: (ctx) => this._drawIsoWorkbenchTrain(ctx, iso, workbench) },
      { x0: press.x0, x1: press.x1, y0: press.y0, y1: press.y1, z0: 0, z1: press.bedZ, draw: (ctx) => this._drawIsoPressBed(ctx, iso, press) },
      { x0: press.x1 - 3 - colW, x1: press.x1 - 3, y0: press.y0 + 3, y1: press.y0 + 3 + colW, z0: press.bedZ, z1: headerZ0, draw: (ctx) => this._drawIsoPressColumn(ctx, iso, press.x1 - 3 - colW, press.y0 + 3, colW, press.bedZ, headerZ0) },
      { x0: press.x0 + 3, x1: press.x0 + 3 + colW, y0: press.y1 - 3 - colW, y1: press.y1 - 3, z0: press.bedZ, z1: headerZ0, draw: (ctx) => this._drawIsoPressColumn(ctx, iso, press.x0 + 3, press.y1 - 3 - colW, colW, press.bedZ, headerZ0) },
      { x0: press.x0, x1: press.x1, y0: press.y0, y1: press.y1, z0: Math.max(press.bedZ + 1, this.pressRamZ), z1: press.topZ + 10, draw: (ctx) => this._drawIsoPressFront(ctx, iso, press, time) },
    ];

    if (toyCrate) {
      list.push({ x0: toyCrate.x0, x1: toyCrate.x1, y0: toyCrate.y0, y1: toyCrate.y1, z0: 0, z1: toyCrate.topZ + 28, draw: (ctx) => this._drawIsoToyCrate(ctx, iso, toyCrate) });
    }

    for (let i = 0; i < spikes.length; i++) {
      const sp = spikes[i];
      list.push({ x0: sp.x - 7, x1: sp.x + 7, y0: sp.y - 7, y1: sp.y + 7, z0: spikeBox.topZ, z1: sp.tipZ, draw: (ctx) => this._drawIsoSingleSpike(ctx, iso, spikeBox, sp, i, time) });
    }

    return list;
  }

  _drawIsoTree(ctx, iso, tree, time) {
    const base = isoToScreen(iso, tree.x, tree.y, 0);
    const shocking = this.treeShock > 0;
    const ambientZap = !shocking && Math.sin(time * 3.7) > 0.94;
    const jx = shocking ? (Math.random() - 0.5) * 4.5 : 0;
    const jy = shocking ? (Math.random() - 0.5) * 3.0 : 0;

    ctx.save();
    // Duplex wall outlet, drawn flat on the wall plane (x = 0) so it follows the wall's
    // perspective: empty three-slot socket on top, the tree's plug seated in the bottom one.
    const oy = tree.y + 18;
    const oz = 25;
    const wallRect = (ya, yb, za, zb, fill, lw) => this._poly(ctx, iso, [[0.5, ya, za], [0.5, yb, za], [0.5, yb, zb], [0.5, ya, zb]], fill, lw > 0 ? INK : null, lw);
    wallRect(oy - 11, oy + 11, oz - 15, oz + 15, '#efe6d2', 2);
    wallRect(oy - 7.5, oy + 7.5, oz + 2.5, oz + 12.5, '#fbf6ea', 1.1);
    wallRect(oy - 7.5, oy + 7.5, oz - 12.5, oz - 2.5, '#fbf6ea', 1.1);
    wallRect(oy + 2.3, oy + 4.3, oz + 6.6, oz + 11.2, INK, 0);      // neutral slot (the taller one)
    wallRect(oy - 4.3, oy - 2.3, oz + 7.2, oz + 10.6, INK, 0);      // hot slot
    this._poly(ctx, iso, [[0.5, oy - 1.5, oz + 3.4], [0.5, oy + 1.5, oz + 3.4], [0.5, oy + 1.5, oz + 5], [0.5, oy, oz + 6], [0.5, oy - 1.5, oz + 5]], INK, null, 0); // ground pin
    const screw = isoToScreen(iso, 0.5, oy, oz);
    ctx.fillStyle = '#a39b8a'; ctx.strokeStyle = INK; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(screw.sx, screw.sy, 1.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Moulded plug body sticking out of the lower socket, with a strain-relief collar
    this._isoBox(ctx, iso, 0.5, oy - 6, oz - 12, 9, oy + 6, oz - 3, { top: '#4d8f58', left: '#27552f', right: '#34703f' }, 1.8);
    this._isoBox(ctx, iso, 9, oy - 2.6, oz - 9.6, 13, oy + 2.6, oz - 5.4, { top: '#3c7a47', left: '#1f4426', right: '#2a5c33' }, 1.4);

    // Green light-string cord drooping from the plug to the tree stand
    const cord0 = isoToScreen(iso, 13, oy, oz - 7.5);
    const cord1 = isoToScreen(iso, 30, oy, oz - 10);
    const traceCord = () => {
      ctx.beginPath(); ctx.moveTo(cord0.sx, cord0.sy);
      ctx.bezierCurveTo(cord1.sx, cord1.sy, (cord0.sx + base.sx) * 0.5 - 6, base.sy + 16, base.sx - 4, base.sy - 4);
    };
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK; ctx.lineWidth = 4.4; traceCord(); ctx.stroke();
    ctx.strokeStyle = '#2f6b3a'; ctx.lineWidth = 2; traceCord(); ctx.stroke();

    const tagP = isoToScreen(iso, tree.x + 28, tree.y + 24, 10);
    ctx.save();
    ctx.translate(tagP.sx, tagP.sy);
    ctx.fillStyle = shocking ? '#5ef2ff' : '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(11, 7); ctx.lineTo(-11, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(1, -6); ctx.lineTo(-3, 1); ctx.lineTo(0.5, 1); ctx.lineTo(-1, 5.5); ctx.lineTo(3.5, -1); ctx.lineTo(0, -1); ctx.closePath(); ctx.fill();
    ctx.restore();

    if (shocking || ambientZap) {
      const aura = ctx.createRadialGradient(base.sx, base.sy - 56, 12, base.sx, base.sy - 56, shocking ? 76 : 48);
      aura.addColorStop(0, shocking ? 'rgba(94, 242, 255, 0.55)' : 'rgba(94, 242, 255, 0.22)');
      aura.addColorStop(1, 'rgba(94, 242, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(base.sx, base.sy - 56, shocking ? 76 : 48, 0, Math.PI * 2); ctx.fill();
    }

    ctx.translate(jx, jy);
    ctx.fillStyle = 'rgba(42, 23, 16, 0.25)';
    ctx.beginPath(); ctx.ellipse(base.sx, base.sy + 2, 34, 16, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#73411e'; ctx.strokeStyle = INK; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.roundRect(base.sx - 8, base.sy - 20, 16, 22, 3); ctx.fill(); ctx.stroke();

    const tiers = [
      { y: -16, w: 42, h: 48 },
      { y: -46, w: 34, h: 44 },
      { y: -74, w: 25, h: 40 },
    ];
    const ornCols = ['#e6392f', '#ffe066', '#4da6ff', '#ffffff'];
    tiers.forEach((tr, ti) => {
      ctx.fillStyle = shocking && Math.floor(time * 24) % 2 === 0
        ? '#58c7a0'
        : (ti === 0 ? '#2b7a3d' : ti === 1 ? '#348c46' : '#3ea052');
      ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(base.sx, base.sy + tr.y - tr.h);
      ctx.lineTo(base.sx + tr.w, base.sy + tr.y);
      ctx.quadraticCurveTo(base.sx, base.sy + tr.y + 10, base.sx - tr.w, base.sy + tr.y);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.strokeStyle = 'rgba(42, 23, 16, 0.65)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(base.sx - tr.w * 0.68, base.sy + tr.y - 12);
      ctx.quadraticCurveTo(base.sx, base.sy + tr.y + 2, base.sx + tr.w * 0.68, base.sy + tr.y - 12);
      ctx.stroke();

      for (let i = -1; i <= 1; i++) {
        const ox = base.sx + i * tr.w * 0.45;
        const oy = base.sy + tr.y - 6 - (i === 0 ? 6 : 0);
        ctx.fillStyle = shocking ? '#5ef2ff' : ornCols[(ti + i + 4) % ornCols.length];
        ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(ox, oy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    });

    const sy = base.sy - 118;
    const pulse = 1 + Math.sin(time * (shocking ? 26 : 4)) * (shocking ? 0.18 : 0.08);
    ctx.save();
    ctx.translate(base.sx, sy);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = shocking ? '#a8ffff' : '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 11 : 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    if (shocking) {
      for (let b = 0; b < 4; b++) {
        const a1 = Math.random() * Math.PI * 2;
        this._drawLightningBolt(ctx, base.sx + Math.cos(a1) * (10 + Math.random() * 24), base.sy - 20 - Math.random() * 90, base.sx - Math.cos(a1) * (10 + Math.random() * 24), base.sy - 20 - Math.random() * 90, 5, 9, b % 2 === 0 ? '#5ef2ff' : '#ffe866', 2.2);
      }
    } else if (ambientZap) {
      this._drawLightningBolt(ctx, base.sx - 18, base.sy - 36, base.sx + 20, base.sy - 68, 4, 6, '#5ef2ff', 1.5);
    }
    ctx.restore();
  }

  _drawIsoPressBed(ctx, iso, press) {
    const { x0, x1, y0, y1, bedZ } = press;
    ctx.save();
    this._poly(ctx, iso, [[x0 + 5, y0 + 5, 0], [x1 + 5, y0 + 5, 0], [x1 + 5, y1 + 5, 0], [x0 + 5, y1 + 5, 0]], 'rgba(42, 23, 16, 0.26)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, bedZ, { top: '#5c6670', left: '#3c434a', right: '#4a525b' }, 2.8);
    const pad = 9;
    this._poly(ctx, iso, [[x0 + pad, y0 + pad, bedZ + 0.5], [x1 - pad, y0 + pad, bedZ + 0.5], [x1 - pad, y1 - pad, bedZ + 0.5], [x0 + pad, y1 - pad, bedZ + 0.5]], '#f4c542', INK, 2.0);
    const pad2 = 18;
    this._poly(ctx, iso, [[x0 + pad2, y0 + pad2, bedZ + 1], [x1 - pad2, y0 + pad2, bedZ + 1], [x1 - pad2, y1 - pad2, bedZ + 1], [x0 + pad2, y1 - pad2, bedZ + 1]], '#3a4047', INK, 1.8);

    const badge = isoToScreen(iso, (x0 + x1) * 0.5, y1 + 1, bedZ * 0.5);
    ctx.save();
    ctx.translate(badge.sx, badge.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-26, -8, 52, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff5e1'; ctx.font = '700 9.2px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CRUSH!', 0, 0.5);
    ctx.restore();
    ctx.restore();
  }

  _drawIsoPressColumn(ctx, iso, cx0, cy0, colW, z0, z1) {
    ctx.save();
    this._isoBox(ctx, iso, cx0, cy0, z0, cx0 + colW, cy0 + colW, z1, { top: '#8d99a6', left: '#5f6973', right: '#74808c' }, 2.2);
    ctx.restore();
  }

  _drawIsoPressFront(ctx, iso, press, time) {
    const { x0, x1, y0, y1, topZ, ramH } = press;
    const ramZ = this.pressRamZ;
    const headerZ0 = topZ - 12;
    const active = this.pressState === 'arming' || this.pressState === 'slamming';

    ctx.save();
    const pTop = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, headerZ0);
    const pBot = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, ramZ + ramH);
    ctx.strokeStyle = INK; ctx.lineWidth = 10.5; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(pTop.sx, pTop.sy); ctx.lineTo(pBot.sx, pBot.sy); ctx.stroke();
    ctx.strokeStyle = '#9aa8b3'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(pTop.sx, pTop.sy); ctx.lineTo(pBot.sx, pBot.sy); ctx.stroke();

    const coils = 5;
    ctx.strokeStyle = INK; ctx.lineWidth = 3.0; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= coils; i++) {
      const f = i / coils;
      const sy = pTop.sy + (pBot.sy - pTop.sy) * f;
      const ox = i === 0 || i === coils ? 0 : (i % 2 === 0 ? -8.5 : 8.5);
      if (i === 0) ctx.moveTo(pTop.sx + ox, sy);
      else ctx.lineTo(pTop.sx + ox, sy);
    }
    ctx.stroke();

    const inset = 11;
    this._isoBox(ctx, iso, x0 + inset, y0 + inset, ramZ, x1 - inset, y1 - inset, ramZ + ramH, { top: '#e04238', left: '#b82820', right: '#cc3129' }, 2.8);
    this._poly(ctx, iso, [[x0 + inset, y1 - inset, ramZ], [x1 - inset, y1 - inset, ramZ], [x1 - inset, y1 - inset, ramZ + 6], [x0 + inset, y1 - inset, ramZ + 6]], '#f4c542', INK, 1.8);
    this._poly(ctx, iso, [[x1 - inset, y0 + inset, ramZ], [x1 - inset, y1 - inset, ramZ], [x1 - inset, y1 - inset, ramZ + 6], [x1 - inset, y0 + inset, ramZ + 6]], '#e5b535', INK, 1.8);

    const starC = isoToScreen(iso, (x0 + x1) * 0.5, y1 - inset + 1, ramZ + ramH * 0.62);
    ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 7 : 3.2;
      if (i === 0) ctx.moveTo(starC.sx + Math.cos(a) * r, starC.sy + Math.sin(a) * r);
      else ctx.lineTo(starC.sx + Math.cos(a) * r, starC.sy + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();

    this._isoBox(ctx, iso, x0 + 2, y0 + 2, headerZ0, x1 - 2, y1 - 2, topZ, { top: '#6d7882', left: '#464f57', right: '#58626b' }, 2.8);

    const lamp = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, topZ + 3);
    const blink = active ? (Math.floor(time * 24) % 2 === 0 ? 1 : 0.45) : (0.35 + 0.25 * Math.sin(time * 3.2));
    if (active) {
      const lg = ctx.createRadialGradient(lamp.sx, lamp.sy - 4, 2, lamp.sx, lamp.sy - 4, 24);
      lg.addColorStop(0, 'rgba(255, 65, 54, 0.72)');
      lg.addColorStop(1, 'rgba(255, 65, 54, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(lamp.sx, lamp.sy - 4, 24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#3a4047'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(lamp.sx, lamp.sy + 2, 9.5, 4.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `rgba(255, ${active ? 60 : 82}, 58, ${0.55 + blink * 0.45})`;
    ctx.beginPath(); ctx.arc(lamp.sx, lamp.sy, 7, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawIsoFireplace(ctx, iso, fp, time) {
    const { x0, x1, y0, y1, h } = fp;
    ctx.save();
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, h, { top: '#a99d94', left: '#8b7f77', right: '#a0948b' }, 2.8);

    const stones = [
      [y0 + 12, y0 + 54, h - 32, h - 10],
      [y0 + 62, y0 + 106, h - 30, h - 8],
      [y0 + 114, y1 - 10, h - 32, h - 10],
      [y0 + 10, y0 + 30, 56, 86],
      [y1 - 30, y1 - 10, 56, 86],
      [y0 + 10, y0 + 28, 16, 46],
      [y1 - 28, y1 - 10, 16, 46],
    ];
    for (const [sy0, sy1, sz0, sz1] of stones) {
      this._poly(ctx, iso, [[x1, sy0, sz0], [x1, sy1, sz0], [x1, sy1, sz1], [x1, sy0, sz1]], '#b5aaa0', INK, 1.8);
    }

    const hy0 = y0 + 30, hy1 = y1 - 30, archZ = 54, archTopZ = 92;
    const hearthPts = [[x1, hy0, 0], [x1, hy0, archZ]];
    for (let i = 1; i < 8; i++) {
      const a = Math.PI * (1 - i / 8);
      hearthPts.push([x1, hy0 + (hy1 - hy0) * (0.5 + 0.5 * Math.cos(a)), archZ + (archTopZ - archZ) * Math.sin(a)]);
    }
    hearthPts.push([x1, hy1, archZ], [x1, hy1, 0]);
    this._poly(ctx, iso, hearthPts, '#23130f', INK, 2.8);

    ctx.save();
    ctx.beginPath();
    hearthPts.forEach((pt, idx) => {
      const p = isoToScreen(iso, pt[0], pt[1], pt[2]);
      if (idx === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.closePath();
    ctx.clip();

    const fc = isoToScreen(iso, x1 - 4, (hy0 + hy1) * 0.5, 10);
    ctx.fillStyle = '#5c3118'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(fc.sx, fc.sy, 22, 8, -0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    const drawFlame = (ox, oy, fw, fh, col, phase) => {
      const sway = Math.sin(time * 12 + phase) * 5;
      const stretch = 1 + Math.cos(time * 16 + phase) * 0.12;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(fc.sx + ox - fw * 0.5, fc.sy + oy);
      ctx.quadraticCurveTo(fc.sx + ox - fw * 0.6, fc.sy + oy - fh * 0.5, fc.sx + ox + sway, fc.sy + oy - fh * stretch);
      ctx.quadraticCurveTo(fc.sx + ox + fw * 0.6, fc.sy + oy - fh * 0.5, fc.sx + ox + fw * 0.5, fc.sy + oy);
      ctx.closePath();
      ctx.fill();
    };
    drawFlame(-12, 2, 24, 48, '#e63917', 0.4);
    drawFlame(12, -2, 22, 44, '#e63917', 2.1);
    drawFlame(0, 0, 34, 66, '#ff6b00', 1.1);
    drawFlame(0, 2, 20, 42, '#ffd000', 3.4);
    drawFlame(-8, 2, 12, 25, '#fff3a1', 5.0);
    ctx.restore();

    this._poly(ctx, iso, hearthPts, null, INK, 2.8);

    const mantleTop = h + 14;
    this._isoBox(ctx, iso, x0, y0 - 8, h, x1 + 10, y1 + 8, mantleTop, { top: '#9c5b2e', left: '#733e1c', right: '#854922' }, 2.8);

    const chimX1 = x1 - 22, chimY0 = y0 + 26, chimY1 = y1 - 26, chimTop = iso.wallH;
    const rumbling = this.chimneyRumble > 0;
    ctx.save();
    if (rumbling) ctx.translate((Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 2.5);
    this._isoBox(ctx, iso, x0, chimY0, mantleTop, chimX1, chimY1, chimTop, { top: '#7d7169', left: '#8d8078', right: '#9f938a' }, 2.6);
    this._poly(ctx, iso, [[x0 + 7, chimY0 + 11, chimTop], [chimX1 - 7, chimY0 + 11, chimTop], [chimX1 - 7, chimY1 - 11, chimTop], [x0 + 7, chimY1 - 11, chimTop]], rumbling ? '#4a1c12' : '#241612', INK, 2.0);
    for (const [cy0, cy1, cz0, cz1] of [
      [chimY0 + 10, chimY0 + 46, mantleTop + 10, mantleTop + 26],
      [chimY0 + 54, chimY1 - 10, mantleTop + 22, mantleTop + 38],
      [chimY0 + 14, chimY0 + 52, mantleTop + 40, mantleTop + 54],
    ]) {
      if (cz1 < chimTop - 4) {
        this._poly(ctx, iso, [[chimX1, cy0, cz0], [chimX1, cy1, cz0], [chimX1, cy1, cz1], [chimX1, cy0, cz1]], '#b5aaa0', INK, 1.6);
      }
    }
    ctx.restore();

    const stockCols = ['#d9382e', '#3c9a4c', '#d9382e'];
    stockCols.forEach((col, i) => {
      const sy = y0 + 26 + i * 52;
      const sp = isoToScreen(iso, x1 + 9, sy, h);
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.rotate(Math.sin(time * 1.8 + i) * 0.06);
      ctx.fillStyle = col; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(6, 16);
      ctx.quadraticCurveTo(12, 19, 9, 25);
      ctx.quadraticCurveTo(3, 28, -5, 22);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e1';
      ctx.beginPath(); ctx.roundRect(-7, -2, 14, 6, 3); ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // Snow globe standing on the free end of the mantel shelf. Its round base is drawn as an
    // isometric cylinder so it sits flat on the shelf in the same perspective as the mantel.
    const sgBase = isoToScreen(iso, x1 - 6, y0 + 9, mantleTop);
    const sgRx = 10 * Math.SQRT2 * iso.isoX;
    const sgRy = 10 * Math.SQRT2 * iso.isoY;
    const sgBaseH = 6;
    const sgR = Math.max(8, sgRx * 1.22);
    const sgCy = sgBase.sy - sgBaseH - sgR + 3.5;
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(42, 23, 16, 0.28)';
    ctx.beginPath(); ctx.ellipse(sgBase.sx - 2, sgBase.sy + 1, sgRx * 1.25, sgRy * 1.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b82a23'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sgBase.sx - sgRx, sgBase.sy - sgBaseH);
    ctx.lineTo(sgBase.sx - sgRx, sgBase.sy);
    ctx.ellipse(sgBase.sx, sgBase.sy, sgRx, sgRy, 0, Math.PI, 0, true);
    ctx.lineTo(sgBase.sx + sgRx, sgBase.sy - sgBaseH);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.beginPath(); ctx.ellipse(sgBase.sx, sgBase.sy - sgBaseH, sgRx, sgRy, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Glass dome with a little snowy scene inside
    ctx.fillStyle = '#a8e0ff';
    ctx.beginPath(); ctx.arc(sgBase.sx, sgCy, sgR, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(sgBase.sx, sgCy, sgR, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(sgBase.sx, sgCy + sgR, sgR * 1.1, sgR * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2f8a42';
    ctx.beginPath();
    ctx.moveTo(sgBase.sx, sgCy - sgR * 0.5);
    ctx.lineTo(sgBase.sx + sgR * 0.36, sgCy + sgR * 0.46);
    ctx.lineTo(sgBase.sx - sgR * 0.36, sgCy + sgR * 0.46);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sgBase.sx, sgCy, sgR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(sgBase.sx, sgCy, sgR * 0.68, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
    ctx.restore();
  }

  _drawIsoSpikeBox(ctx, iso, box, spikes) {
    ctx.save();
    this._isoBox(ctx, iso, box.x0, box.y0, 0, box.x1, box.y1, box.topZ, { top: '#479e57', left: '#2f723b', right: '#3c8c4a' }, 2.8);
    this._poly(ctx, iso, [[box.x0 + 1, box.y1, 9], [box.x1 - 1, box.y1, 9], [box.x1 - 1, box.y1, 19], [box.x0 + 1, box.y1, 19]], '#b82a23', INK, 1.6);
    this._poly(ctx, iso, [[box.x1, box.y0 + 1, 9], [box.x1, box.y1 - 1, 9], [box.x1, box.y1 - 1, 19], [box.x1, box.y0 + 1, 19]], '#d9382e', INK, 1.6);

    const tp = isoToScreen(iso, box.x1 + 2, (box.y0 + box.y1) * 0.5, 14);
    ctx.save();
    ctx.translate(tp.sx, tp.sy);
    ctx.rotate(-Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e1'; ctx.font = '700 9px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('POINTY!', 0, 0);
    ctx.restore();

    const w = 14;
    ctx.fillStyle = '#23592d';
    for (const sp of spikes) {
      const base = isoToScreen(iso, sp.x, sp.y, box.topZ);
      ctx.beginPath(); ctx.ellipse(base.sx, base.sy, w * 0.62, w * 0.30, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawIsoSingleSpike(ctx, iso, box, sp, i, time) {
    const base = isoToScreen(iso, sp.x, sp.y, box.topZ);
    const tip = isoToScreen(iso, sp.x, sp.y, sp.tipZ);
    const w = 14;
    const traceSpike = () => {
      ctx.beginPath();
      ctx.moveTo(base.sx - w * 0.5, base.sy);
      ctx.lineTo(base.sx - w * 0.4, tip.sy + 18);
      ctx.lineTo(tip.sx, tip.sy);
      ctx.lineTo(base.sx + w * 0.4, tip.sy + 18);
      ctx.lineTo(base.sx + w * 0.5, base.sy);
      ctx.quadraticCurveTo(base.sx, base.sy + 4, base.sx - w * 0.5, base.sy);
      ctx.closePath();
    };

    ctx.save();
    traceSpike();
    ctx.fillStyle = '#fff9f2'; ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = '#df2929'; ctx.lineWidth = 5.5;
    for (let sy = tip.sy - 8; sy < base.sy + 14; sy += 14) {
      ctx.beginPath(); ctx.moveTo(base.sx - 16, sy); ctx.lineTo(base.sx + 16, sy + 10); ctx.stroke();
    }
    ctx.restore();

    traceSpike();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();

    const glint = 0.5 + 0.5 * Math.sin(time * 4.5 + i * 2.1);
    if (glint > 0.72) {
      const gs = (glint - 0.72) * 24;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tip.sx - gs, tip.sy); ctx.lineTo(tip.sx + gs, tip.sy);
      ctx.moveTo(tip.sx, tip.sy - gs); ctx.lineTo(tip.sx, tip.sy + gs);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawIsoWorkbenchTable(ctx, iso, wb, saw) {
    ctx.save();
    const { x0, x1, y0, y1, topZ } = wb;
    this._poly(ctx, iso, [[x0 + 4, y0 + 4, 0], [x1 + 4, y0 + 4, 0], [x1 + 4, y1 + 4, 0], [x0 + 4, y1 + 4, 0]], 'rgba(42, 23, 16, 0.24)', null, 0);

    const legW = 18;
    const legCols = { top: '#8b4e27', left: '#78421f', right: '#663618' };
    this._isoBox(ctx, iso, x0 + 8, y0 + 8, 0, x0 + 8 + legW, y0 + 8 + legW, topZ - 12, legCols, 2.2);
    this._isoBox(ctx, iso, x1 - 8 - legW, y0 + 8, 0, x1 - 8, y0 + 8 + legW, topZ - 12, legCols, 2.2);
    this._isoBox(ctx, iso, x0 + 16, y0 + 14, topZ - 42, x1 - 16, y1 - 12, topZ - 10, { top: '#a86939', left: '#b47440', right: '#93582c' }, 2.4);
    this._isoBox(ctx, iso, x0 + 8, y1 - 8 - legW, 0, x0 + 8 + legW, y1 - 8, topZ - 12, legCols, 2.2);
    this._isoBox(ctx, iso, x1 - 8 - legW, y1 - 8 - legW, 0, x1 - 8, y1 - 8, topZ - 12, legCols, 2.2);

    const tagC = isoToScreen(iso, (x0 + x1) * 0.5, y1 - 11, topZ - 30);
    ctx.save();
    ctx.translate(tagC.sx, tagC.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#ffe066'; ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-34, -10, 68, 20, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.font = '700 10.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('TOY SAW', 0, 1);
    ctx.restore();

    this._isoBox(ctx, iso, x0, y0, topZ - 14, x1, y1, topZ, { top: '#dba367', left: '#c4864b', right: '#a36834' }, 2.8);

    const sc = isoToScreen(iso, saw.x, saw.y, topZ);
    const isoLen = Math.hypot(iso.isoX, iso.isoY);
    ctx.save();
    ctx.translate(sc.sx, sc.sy);
    ctx.transform(iso.isoX / isoLen, iso.isoY / isoLen, 0, 1, 0, 0);
    ctx.strokeStyle = '#24140e'; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-saw.r - 6, 0); ctx.lineTo(saw.r + 6, 0); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  _drawIsoSawblade(ctx, iso, wb, saw) {
    const sc = isoToScreen(iso, saw.x, saw.y, wb.topZ);
    const isoLen = Math.hypot(iso.isoX, iso.isoY);
    ctx.save();
    ctx.translate(sc.sx, sc.sy);
    ctx.transform(iso.isoX / isoLen, iso.isoY / isoLen, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(-saw.r - 12, -saw.r - 12, (saw.r + 12) * 2, saw.r + 12); ctx.clip();
    ctx.rotate(this.sawAngle);

    const teeth = 16;
    ctx.fillStyle = '#d5dde3'; ctx.strokeStyle = INK; ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 0.45) / teeth) * Math.PI * 2;
      const a2 = ((i + 0.85) / teeth) * Math.PI * 2;
      const rOut = saw.r + 3, rIn = saw.r - 6;
      if (i === 0) ctx.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      else ctx.lineTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      ctx.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
      ctx.lineTo(Math.cos(a2) * rIn, Math.sin(a2) * rIn);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.strokeStyle = '#9aa8b3'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, saw.r * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#d9382e'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawIsoWorkbenchTrain(ctx, iso, wb) {
    const { x1, y0, topZ } = wb;
    const tx0 = x1 - 66, ty0 = y0 + 40;
    ctx.save();
    this._isoBox(ctx, iso, tx0, ty0, topZ + 4, tx0 + 42, ty0 + 24, topZ + 18, { top: '#e8493f', left: '#d9382e', right: '#b0271e' }, 2);
    this._isoBox(ctx, iso, tx0 + 20, ty0 + 2, topZ + 18, tx0 + 40, ty0 + 22, topZ + 31, { top: '#4db35e', left: '#3c9a4c', right: '#2c7839' }, 2);
    for (const wx of [tx0 + 10, tx0 + 32]) {
      const wp = isoToScreen(iso, wx, ty0 + 24, topZ + 5);
      ctx.fillStyle = '#f4c542'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(wp.sx, wp.sy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  _drawIsoToyCrate(ctx, iso, crate) {
    const { x0, x1, y0, y1, topZ } = crate;
    ctx.save();
    this._poly(ctx, iso, [[x0 + 5, y0 + 5, 0], [x1 + 5, y0 + 5, 0], [x1 + 5, y1 + 5, 0], [x0 + 5, y1 + 5, 0]], 'rgba(42, 23, 16, 0.25)', null, 0);
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, { top: '#c4864b', left: '#a66838', right: '#8c5228' }, 2.8);

    ctx.strokeStyle = 'rgba(42, 23, 16, 0.42)'; ctx.lineWidth = 1.8;
    for (const z of [14, 27]) {
      const l0 = isoToScreen(iso, x0, y1, z), l1 = isoToScreen(iso, x1, y1, z), r1 = isoToScreen(iso, x1, y0, z);
      ctx.beginPath(); ctx.moveTo(l0.sx, l0.sy); ctx.lineTo(l1.sx, l1.sy); ctx.lineTo(r1.sx, r1.sy); ctx.stroke();
    }

    const tag = isoToScreen(iso, (x0 + x1) * 0.5, y1 + 1, topZ * 0.52);
    ctx.save();
    ctx.translate(tag.sx, tag.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-22, -8, 44, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e'; ctx.font = '700 9.5px Fredoka, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('TOYS', 0, 0.5);
    ctx.restore();

    const rim = 6;
    this._poly(ctx, iso, [[x0 + rim, y0 + rim, topZ], [x1 - rim, y0 + rim, topZ], [x1 - rim, y1 - rim, topZ], [x0 + rim, y1 - rim, topZ]], '#5e3418', INK, 2);
    this._isoBox(ctx, iso, x0 + 9, y0 + 9, topZ, x0 + 38, y0 + 38, topZ + 24, { top: '#4da6e0', left: '#3b8ec4', right: '#2f729e' }, 2.1);
    this._poly(ctx, iso, [[x0 + 21, y0 + 9, topZ + 24], [x0 + 26, y0 + 9, topZ + 24], [x0 + 26, y0 + 38, topZ + 24], [x0 + 21, y0 + 38, topZ + 24]], '#ffe066', null, 0);
    this._poly(ctx, iso, [[x0 + 9, y0 + 21, topZ + 24], [x0 + 38, y0 + 21, topZ + 24], [x0 + 38, y0 + 26, topZ + 24], [x0 + 9, y0 + 26, topZ + 24]], '#ffe066', null, 0);

    this._isoBox(ctx, iso, x0 + 32, y0 + 32, topZ, x1 - 9, y1 - 10, topZ + 18, { top: '#e8493f', left: '#d9382e', right: '#b32820' }, 2.1);
    const bow = isoToScreen(iso, (x0 + 32 + x1 - 9) * 0.5, (y0 + 32 + y1 - 10) * 0.5, topZ + 19);
    ctx.fillStyle = '#4cd964'; ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(bow.sx - 4.5, bow.sy - 1, 4.8, 2.8, -0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(bow.sx + 4.5, bow.sy - 1, 4.8, 2.8, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    this._isoBox(ctx, iso, x0 + 10, y1 - 30, topZ, x0 + 28, y1 - 12, topZ + 14, { top: '#ffe066', left: '#f4c542', right: '#d9a82b' }, 2.0);
    ctx.restore();
  }
}
