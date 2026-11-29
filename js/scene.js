// Cozy storybook 2D Top-Down Isometric Santa's Workshop diorama:
// Cutaway timber room, snowy isometric windows, roaring stone fireplace,
// spinning circular sawbench, sharpened candy-cane spikes, Christmas tree,
// arched elf chute door, hanging swinging countdown sign, and incident counter plaque.

import { getChristmasCountdown, pad2 } from './countdown.js';
import { isoToScreen } from './physics.js';

const INK = '#2a1710';

export class WorkshopScene {
  constructor() {
    this.snowflakes = [];
    for (let i = 0; i < 42; i++) {
      this.snowflakes.push({
        u: Math.random(),
        v: Math.random(),
        r: 1.4 + Math.random() * 2.2,
        speed: 18 + Math.random() * 24,
        drift: Math.random() * Math.PI * 2,
      });
    }

    this.bgStars = [];
    for (let i = 0; i < 38; i++) {
      this.bgStars.push({
        u: Math.random(),
        v: Math.random(),
        r: 1.0 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
      });
    }

    this.sawAngle = 0;
    this.doorOpen = 0;
    this.doorHold = 0;

    // Electrified Christmas tree flash timer & chimney rumble timer
    this.treeShock = 0;
    this.chimneyRumble = 0;

    // Breakable isometric back windows
    this.windows = [
      { id: 'left', wall: 'left', a0: 360, a1: 468, z0: 92, z1: 186, hasMoon: true, broken: false },
      { id: 'right', wall: 'right', a0: 204, a1: 306, z0: 96, z1: 186, hasMoon: false, broken: false },
    ];

    // Giant Spring-Loaded Toy Crusher Press state machine
    this.pressState = 'idle'; // 'idle' | 'arming' | 'slamming' | 'holding' | 'rising'
    this.pressTimer = 0;
    this.pressRamZ = 78;
    this.pressCooldown = 0;

    // Hidden-until-first-kill swinging incident counter plaque
    this.casualties = 0;
    this.plaqueDrop = 0;
    this.plaqueVel = 0;
    this.plaqueTilt = 0;
    this.plaqueTiltVel = 0;

    this.paperPattern = null;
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

  resetWindows() {
    for (const w of this.windows) w.broken = false;
  }

  triggerPress(audio) {
    if (this.pressState !== 'idle' || this.pressCooldown > 0) return false;
    this.pressState = 'arming';
    this.pressTimer = 0.13;
    if (audio) audio.playPressArm();
    return true;
  }

  resetPress() {
    this.pressState = 'idle';
    this.pressTimer = 0;
    this.pressRamZ = 78;
    this.pressCooldown = 0;
  }

  get doorOpenVisual() {
    const t = this.doorOpen;
    return t * t * (3 - 2 * t);
  }

  getDoorOpenAngle() {
    return this.doorOpenVisual * 1.15;
  }

  triggerDoor() {
    this.doorHold = 0.30;
  }

  addCasualty(audio) {
    const first = this.casualties === 0;
    this.casualties++;
    this.plaqueTiltVel += first ? 5.5 : 3.2;
    if (first && audio) {
      audio.playBell();
    }
  }

  resetCasualties() {
    this.casualties = 0;
    this.plaqueDrop = 0;
    this.plaqueVel = 0;
    this.plaqueTilt = 0;
    this.plaqueTiltVel = 0;
  }

  getLayout(worldW, worldH, opts = {}) {
    const cx = worldW * 0.5;
    const counterOnly = Boolean(opts.counterOnly);
    const hudBottomWorld = opts.hudBottomWorld ?? 32;
    const isCompact = worldW < 820;

    // Isometric room dimensions (in true 3D room units!)
    const roomW = 520;
    const roomD = 520;
    const wallH = 212;
    const roomH = 420;
    const slabD = 22;

    let isoX, isoY, originY, signRestY, signW, signH;
    if (counterOnly) {
      // Counter-priority mini layout: maximize the swinging countdown sign cleanly in the center!
      signW = 436;
      signH = 144;
      signRestY = worldH * 0.53;
      isoX = 0.6;
      isoY = 0.36;
      originY = worldH * 0.5;
    } else if (worldH >= 800) {
      // Tall portrait layout (phones / narrow vertical windows): stack sign cleanly above diorama!
      const sidePad = Math.max(20, Math.min(64, (worldW - 560) * 0.08 + 20));
      isoX = Math.min(0.92, (worldW - sidePad * 2) / (roomW + roomD + 28));
      const baseIsoY = Math.min(0.41, isoX * 0.62);

      signW = worldW < 620 ? 432 : 436;
      signH = 144;

      const availTop = 184;
      const availBot = worldH - Math.max(92, hudBottomWorld + 14) - slabD;
      const maxRoomH = Math.max(360, availBot - availTop);
      isoY = Math.min(baseIsoY, Math.max(0.26, (maxRoomH - wallH) / (roomW + roomD)));
      const floorSpanY = (roomW + roomD) * isoY;
      const dioramaH = wallH + floorSpanY;
      const extraSpace = Math.max(0, (availBot - availTop) - dioramaH);
      originY = availTop + wallH + extraSpace * 0.44;
      signRestY = Math.max(88, Math.min(182, (originY - wallH) * 0.52));
    } else {
      // Desktop, tablet, landscape mobile & compressed square windows:
      // Smooth continuous scaling with zero clipping and balanced framing!
      const sidePad = Math.max(20, Math.min(64, (worldW - 560) * 0.08 + 20));
      isoX = Math.min(0.92, (worldW - sidePad * 2) / (roomW + roomD + 28));

      signW = worldW < 620 ? 432 : 436;
      signH = 144;
      signRestY = worldW < 820 ? 78 : 84;
      const signBottom = signRestY + signH * 0.5;

      const t = Math.max(0, Math.min(1, (worldW - 560) / 540));
      const desiredRatio = 0.56 - t * 0.136; // ~0.56 narrow -> 0.424 desktop
      const desiredIsoY = Math.min(0.39, isoX * desiredRatio);

      const floorBottomY = worldH - Math.max(36, hudBottomWorld + slabD - 16);
      const maxIsoYForSign = (floorBottomY - signBottom - 158) / (roomW + roomD - 116);
      isoY = Math.max(0.25, Math.min(desiredIsoY, maxIsoYForSign));

      const floorSpanY = (roomW + roomD) * isoY;
      originY = floorBottomY - floorSpanY;
    }

    const iso = {
      originX: cx,
      originY,
      isoX,
      isoY,
      roomW,
      roomD,
      wallH,
      roomH,
    };

    // HAZARD 4: High-Voltage Electrified Christmas Tree in the back corner!
    const tree = { x: 58, y: 58, r: 36, h: 124, centerZ: 56 };

    // HAZARD 1: Roaring Isometric Stone Fireplace + open top Chimney Flue along Back-Left wall (x = 0)
    const fireplace = {
      x0: 0,
      x1: 72,
      y0: 180,
      y1: 336,
      h: 138,
      fireX0: 0,
      fireX1: 86,
      fireY0: 198,
      fireY1: 316,
      fireZ0: 0,
      fireZ1: 94,
      centerX: 42,
      centerY: 258,
      centerZ: 42,
      chimX0: 0,
      chimX1: 50,
      chimY0: 206,
      chimY1: 310,
      chimTopZ: wallH,
      chimCenterX: 25,
      chimCenterY: 258,
    };

    // HAZARD 3: Festive Candy-Cane Spike Planter ("POINTY!") near front-left
    // Spikes fanned across screen-X (varying x - y) so all 3 gleam side-by-side!
    const spikeBox = {
      x0: 56,
      x1: 152,
      y0: 382,
      y1: 462,
      topZ: 28,
    };
    const spikes = [
      { x: 74, y: 440, baseZ: 26, tipZ: 88 },
      { x: 104, y: 422, baseZ: 26, tipZ: 102 },
      { x: 134, y: 404, baseZ: 26, tipZ: 88 },
    ];

    // North Pole Arched "ELVES" Chute Door on Back-Right wall (y = 0), tucked left near the tree
    const door = {
      x0: 106,
      x1: 188,
      y: 0,
      h: 96,
      spawnX: 147,
      spawnY: 36,
    };

    // HAZARD 2: Carpenter's Workbench + Spinning Circular "TOY SAW" scooted left along Back-Right wall
    const workbench = {
      x0: 210,
      x1: 396,
      y0: 18,
      y1: 124,
      topZ: 68,
    };

    const sawblade = {
      x: 276,
      y: 72,
      z: 68,
      r: 34,
    };

    // HAZARD 5: Giant Spring-Loaded Toy Crusher Press ("CRUSH!") in the top-right corner beside the workbench
    const press = {
      x0: 416,
      x1: 502,
      y0: 22,
      y1: 108,
      bedZ: 20,
      topZ: 118,
      ramOpenZ: 78,
      ramClosedZ: 21,
      ramH: 25,
      centerX: 459,
      centerY: 65,
      centerZ: 44,
    };

    // Cozy Santa's Toy Crate & Stacked Gifts along the front-right floor edge
    // (Balances the spike planter visually, anchors gift-packing work, and provides cover for hiding elves!)
    const toyCrate = {
      x0: 426,
      x1: 498,
      y0: 256,
      y1: 332,
      topZ: 40,
      centerX: 462,
      centerY: 294,
    };

    // Full interior floor walk bounds (leaves generous 22-26px corridors around the spike planter & walls!)
    const walkBounds = {
      minX: 20,
      maxX: roomW - 20,
      minY: 20,
      maxY: roomD - 20,
    };

    // Solid 2D floor obstacle footprints matching exact furniture bases (with pad=12 in elf steering,
    // every walkway — including behind/beside the candy-cane planter — is >= 22 units wide with zero pinch!)
    const obstacles = [
      { id: 'fireplace', kind: 'rect', x0: 0, x1: 72, y0: 180, y1: 336 },
      { id: 'tree', kind: 'circle', x: tree.x, y: tree.y, r: 44 },
      { id: 'spikeBox', kind: 'rect', x0: 56, x1: 152, y0: 382, y1: 462 },
      { id: 'bench_press', kind: 'rect', x0: 208, x1: 504, y0: 16, y1: 126 },
      { id: 'toyCrate', kind: 'rect', x0: toyCrate.x0, x1: toyCrate.x1, y0: toyCrate.y0, y1: toyCrate.y1 },
    ];

    // Interactive workshop stations where elves craft, saw, paint, tune, pack & deliver toys!
    const stations = [
      {
        id: 'wb_train',
        x: 356,
        y: 148,
        face: -Math.PI * 0.5,
        kind: 'hammer_train',
        tools: ['hammer', 'brush'],
        workPoint: { x: 352, y: 80, z: 86 },
        weight: 2.3,
        nextChain: 'deliver',
      },
      {
        id: 'wb_saw',
        x: 274,
        y: 148,
        face: -Math.PI * 0.5,
        kind: 'saw_wood',
        tools: ['plank'],
        workPoint: { x: 276, y: 78, z: 74 },
        weight: 1.9,
        nextChain: 'wb_train',
      },
      {
        id: 'wb_side',
        x: 186,
        y: 92,
        face: 0,
        kind: 'hammer_bench',
        tools: ['hammer', 'wrench'],
        workPoint: { x: 214, y: 88, z: 72 },
        weight: 1.2,
        nextChain: 'deliver',
      },
      {
        id: 'press_tune',
        x: 456,
        y: 146,
        face: -Math.PI * 0.5,
        kind: 'tune_press',
        tools: ['wrench', 'hammer'],
        workPoint: { x: 456, y: 106, z: 54 },
        weight: 1.35,
        nextChain: 'deliver',
      },
      {
        id: 'crate_pack',
        x: 402,
        y: 294,
        face: 0,
        kind: 'pack_crate',
        tools: ['hammer', 'gift'],
        workPoint: { x: 432, y: 294, z: 46 },
        weight: 1.9,
        isDelivery: true,
      },
      {
        id: 'crate_wrap',
        x: 458,
        y: 356,
        face: -Math.PI * 0.5,
        kind: 'pack_crate',
        tools: ['gift', 'brush'],
        workPoint: { x: 460, y: 324, z: 46 },
        weight: 1.4,
        isDelivery: true,
      },
      {
        id: 'tree_decor',
        x: 112,
        y: 112,
        face: -Math.PI * 0.75,
        kind: 'decorate_tree',
        tools: ['ornament', 'gift'],
        workPoint: { x: 82, y: 82, z: 62 },
        weight: 1.3,
        isDelivery: true,
      },
      {
        id: 'door_list',
        x: 148,
        y: 54,
        face: -Math.PI * 0.5,
        kind: 'check_list',
        tools: ['list'],
        workPoint: { x: 148, y: 16, z: 54 },
        weight: 0.9,
      },
      {
        id: 'rug_craft_1',
        x: 242,
        y: 298,
        face: 0.45,
        kind: 'floor_craft',
        tools: ['gift', 'list'],
        workPoint: { x: 258, y: 306, z: 24 },
        weight: 0.95,
      },
      {
        id: 'rug_craft_2',
        x: 306,
        y: 258,
        face: 2.55,
        kind: 'floor_craft',
        tools: ['gift', 'list'],
        workPoint: { x: 290, y: 268, z: 24 },
        weight: 0.95,
      },
    ];

    // Real 3D cover spots behind workshop furniture where scared elves crouch & peek!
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
      isCompact,
      counterOnly,
      worldW,
      worldH,
      cx,
      ceilingY: 0,
      iso,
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
      walkBounds,
      obstacles,
      stations,
      hidingSpots,
      signRestX: cx,
      signRestY,
      signW,
      signH,
    };
  }

  update(dt, onPressSlam = null) {
    this.sawAngle += dt * 21;
    if (this.treeShock > 0) {
      this.treeShock = Math.max(0, this.treeShock - dt);
    }
    if (this.chimneyRumble > 0) {
      this.chimneyRumble = Math.max(0, this.chimneyRumble - dt);
    }
    if (this.pressCooldown > 0) {
      this.pressCooldown = Math.max(0, this.pressCooldown - dt);
    }

    // Spring-Loaded Toy Crusher Press state machine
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
        if (onPressSlam) onPressSlam();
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
    if (this.doorHold > 0) {
      this.doorHold = Math.max(0, this.doorHold - dt);
      this.doorOpen = Math.min(1, this.doorOpen + dt * 4.8);
    } else if (this.doorOpen > 0) {
      this.doorOpen = Math.max(0, this.doorOpen - dt * 1.25);
    }

    for (const s of this.snowflakes) {
      s.v += (s.speed * dt) / 140;
      if (s.v > 1.05) {
        s.v = -0.05;
        s.u = Math.random();
      }
    }

    if (this.casualties > 0) {
      const target = 1;
      const acc = (target - this.plaqueDrop) * 140 - this.plaqueVel * 11;
      this.plaqueVel += acc * dt;
      this.plaqueDrop += this.plaqueVel * dt;

      const tAcc = -this.plaqueTilt * 85 - this.plaqueTiltVel * 6.5;
      this.plaqueTiltVel += tAcc * dt;
      this.plaqueTilt += this.plaqueTiltVel * dt;
    }
  }

  _ensurePaperPattern(ctx) {
    if (this.paperPattern) return this.paperPattern;
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 96, 96);
    for (let i = 0; i < 200; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(60, 32, 16, 0.028)' : 'rgba(255, 245, 220, 0.032)';
      g.fillRect(Math.random() * 96, Math.random() * 96, 2, 2);
    }
    this.paperPattern = ctx.createPattern(c, 'repeat');
    return this.paperPattern;
  }

  // Helper: project (x,y,z) and draw a filled + stroked polygon
  _poly(ctx, iso, pts, fill, stroke = INK, lw = 2.6) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = isoToScreen(iso, pts[i][0], pts[i][1], pts[i][2] || 0);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke && lw > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  // Helper: draw a 3-visible-face isometric box
  _isoBox(ctx, iso, x0, y0, z0, x1, y1, z1, colors, lw = 2.6) {
    // Front-left face (y = y1)
    this._poly(ctx, iso, [
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ], colors.left, INK, lw);
    // Front-right face (x = x1)
    this._poly(ctx, iso, [
      [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1],
    ], colors.right, INK, lw);
    // Top face (z = z1)
    this._poly(ctx, iso, [
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ], colors.top, INK, lw);
  }

  // Cozy snowy midnight North Pole diorama backdrop (shared by full workshop & counter-priority mode)
  renderBackdrop(ctx, layout, time) {
    const { worldW, worldH, iso, counterOnly } = layout;
    const { roomW, roomD } = iso;

    const glowX = counterOnly ? worldW * 0.5 : iso.originX;
    const glowY = counterOnly
      ? worldH * 0.5
      : iso.originY + (roomW + roomD) * iso.isoY * 0.45;
    const bgGrad = ctx.createRadialGradient(
      glowX,
      glowY,
      counterOnly ? 40 : 80,
      glowX,
      worldH * 0.5,
      Math.max(worldW, worldH) * 0.78
    );
    bgGrad.addColorStop(0, '#3a2219');
    bgGrad.addColorStop(0.55, '#251926');
    bgGrad.addColorStop(1, '#141528');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, worldW, worldH);

    // Twinkling background stars around the floating diorama
    ctx.fillStyle = '#fff5c0';
    for (const st of this.bgStars) {
      const tw = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.4 + st.phase));
      ctx.globalAlpha = tw;
      ctx.beginPath();
      ctx.arc(st.u * worldW, st.v * worldH, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Helper: trace a projected isometric polygon path (without beginPath, for evenodd cutouts)
  _tracePoly(ctx, iso, pts) {
    for (let i = 0; i < pts.length; i++) {
      const p = isoToScreen(iso, pts[i][0], pts[i][1], pts[i][2] || 0);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
  }

  // Layer 1: Isometric cutaway room shell, floor, rug, back walls (with broken-window cutouts!),
  // windows, doorframe, fairy lights. (Backdrop can be pre-rendered for behind-room void elves!)
  renderRoomShell(ctx, layout, time, skipBackdrop = false) {
    const { worldW, worldH, iso, fireplace, door, workbench, windows } = layout;
    const { roomW, roomD, wallH } = iso;

    // 1. Cozy snowy midnight North Pole diorama backdrop
    if (!skipBackdrop) {
      this.renderBackdrop(ctx, layout, time);
    }

    // Soft floating drop shadow under the isometric diorama slab
    ctx.save();
    ctx.fillStyle = 'rgba(8, 5, 12, 0.45)';
    this._poly(ctx, iso, [
      [0, 0, -34], [roomW, 0, -34], [roomW, roomD, -34], [0, roomD, -34],
    ], 'rgba(8, 5, 12, 0.45)', null, 0);
    ctx.restore();

    // 2. Cutaway Wooden Floor Slab thickness (z = -22..0)
    const slabD = 22;
    this._poly(ctx, iso, [
      [0, roomD, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [0, roomD, -slabD],
    ], '#6e3d1e', INK, 3);
    this._poly(ctx, iso, [
      [roomW, 0, 0], [roomW, roomD, 0], [roomW, roomD, -slabD], [roomW, 0, -slabD],
    ], '#542d15', INK, 3);

    // 3. Isometric Back Walls (Back-Left: x = 0, Back-Right: y = 0) with wall thickness!
    // Broken windows punch true transparent holes through the walls so the starry void & falling elves show through!
    const wallT = 16;
    const brokenLeftWins = (windows || []).filter((w) => w.wall === 'left' && w.broken);
    const brokenRightWins = (windows || []).filter((w) => w.wall === 'right' && w.broken);

    // Back-Left Wall face (x = 0)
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
    this._poly(ctx, iso, [
      [0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH],
    ], blGrad, INK, 3);
    ctx.strokeStyle = 'rgba(72, 38, 18, 0.28)';
    ctx.lineWidth = 2;
    for (let y = 52; y < roomD; y += 52) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, 0, y, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    // Back-Right Wall face (y = 0) — slightly warmer/brighter lit!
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
    this._poly(ctx, iso, [
      [0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH],
    ], brGrad, INK, 3);
    ctx.strokeStyle = 'rgba(72, 38, 18, 0.28)';
    ctx.lineWidth = 2;
    for (let x = 52; x < roomW; x += 52) {
      const a = isoToScreen(iso, x, 0, 0);
      const b = isoToScreen(iso, x, 0, wallH);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    ctx.restore();

    // Crisp outer borders for back walls
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wallH], [0, 0, wallH]], null, INK, 3);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wallH], [0, 0, wallH]], null, INK, 3);

    // Cozy wainscoting lower panels along both back walls
    const wainH = 74;
    this._poly(ctx, iso, [[0, 0, 0], [0, roomD, 0], [0, roomD, wainH], [0, 0, wainH]], '#9d5f32', INK, 2);
    this._poly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, 0, wainH], [0, 0, wainH]], '#ac6b3a', INK, 2);
    // Wainscot trim rails
    this._poly(ctx, iso, [[0, 0, wainH], [0, roomD, wainH], [0, roomD, wainH + 8], [0, 0, wainH + 8]], '#7f4621', INK, 2);
    this._poly(ctx, iso, [[0, 0, wainH], [roomW, 0, wainH], [roomW, 0, wainH + 8], [0, 0, wainH + 8]], '#8d4f26', INK, 2);

    // Wall outer cutaway edges & top timber caps!
    // Back-Left top cap
    this._poly(ctx, iso, [
      [-wallT, -wallT, wallH], [0, 0, wallH], [0, roomD, wallH], [-wallT, roomD, wallH],
    ], '#7c431f', INK, 2.8);
    // Back-Right top cap
    this._poly(ctx, iso, [
      [-wallT, -wallT, wallH], [roomW, -wallT, wallH], [roomW, 0, wallH], [0, 0, wallH],
    ], '#8b4e27', INK, 2.8);
    // Left wall end thickness
    this._poly(ctx, iso, [
      [-wallT, roomD, 0], [0, roomD, 0], [0, roomD, wallH], [-wallT, roomD, wallH],
    ], '#633519', INK, 2.8);
    // Right wall end thickness
    this._poly(ctx, iso, [
      [roomW, -wallT, 0], [roomW, 0, 0], [roomW, 0, wallH], [roomW, -wallT, wallH],
    ], '#5b3016', INK, 2.8);

    // 4. Isometric Timber Floorboards (z = 0)
    const fTop = isoToScreen(iso, 0, 0, 0);
    const fBot = isoToScreen(iso, roomW, roomD, 0);
    const floorGrad = ctx.createLinearGradient(fTop.sx, fTop.sy, fBot.sx, fBot.sy);
    floorGrad.addColorStop(0, '#a66838');
    floorGrad.addColorStop(0.5, '#995c2f');
    floorGrad.addColorStop(1, '#844b23');
    this._poly(ctx, iso, [
      [0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0],
    ], floorGrad, INK, 3);

    // Isometric floorboard planks (clipped to floor diamond)
    ctx.save();
    ctx.beginPath();
    for (const [fx, fy] of [[0, 0], [roomW, 0], [roomW, roomD], [0, roomD]]) {
      const pt = isoToScreen(iso, fx, fy, 0);
      if (fx === 0 && fy === 0) ctx.moveTo(pt.sx, pt.sy);
      else ctx.lineTo(pt.sx, pt.sy);
    }
    ctx.closePath();
    ctx.clip();

    ctx.strokeStyle = 'rgba(42, 23, 16, 0.34)';
    ctx.lineWidth = 2;
    for (let y = 44; y < roomD; y += 44) {
      const a = isoToScreen(iso, 0, y, 0);
      const b = isoToScreen(iso, roomW, y, 0);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      // Alternating board butt joints
      const offset = ((y / 44) % 2) * 65;
      for (let x = 80 + offset; x < roomW; x += 140) {
        const j1 = isoToScreen(iso, x, y - 44, 0);
        const j2 = isoToScreen(iso, x, y, 0);
        ctx.beginPath(); ctx.moveTo(j1.sx, j1.sy); ctx.lineTo(j2.sx, j2.sy); ctx.stroke();
      }
    }

    // Cozy Braided Holiday Oval Rug right in the middle of the isometric floor!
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

    // Warm golden ambient firelight spilling across the floorboards from the fireplace!
    const fpGlow = isoToScreen(iso, fireplace.centerX + 40, fireplace.centerY, 0);
    const flicker = 0.92 + Math.sin(time * 13) * 0.05 + Math.cos(time * 21) * 0.03;
    const fRad = 210 * flicker;
    const fg = ctx.createRadialGradient(fpGlow.sx, fpGlow.sy, 14, fpGlow.sx, fpGlow.sy, fRad);
    fg.addColorStop(0, 'rgba(255, 174, 52, 0.34)');
    fg.addColorStop(0.55, 'rgba(255, 118, 28, 0.14)');
    fg.addColorStop(1, 'rgba(255, 118, 28, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, worldW, worldH);

    ctx.restore();

    // 5. Wall Fixtures: Frosty Breakable Isometric Windows, Toy Shelf, Elf Chute Door & Fairy Lights!
    for (const win of windows || this.windows) {
      this._drawIsoWindow(ctx, iso, win, time);
    }
    // Wall Toy Shelf above workbench right side (between Back-Right Window and Toy Crusher Press)
    this._drawIsoWallShelf(ctx, iso, workbench.x0 + 104, workbench.x1 + 2, 134);
    // North Pole Arched "ELVES" Chute Door frame & dark opening on Back-Right wall
    this._drawIsoElfDoorFrame(ctx, iso, door);
    // Twinkling Fairy Lights along top of both back walls
    this._drawIsoFairyLights(ctx, iso, time);

    // Subtle paper grain overlay
    const pat = this._ensurePaperPattern(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, worldW, worldH);
    }
  }

  _drawIsoWindow(ctx, iso, win, time) {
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

    // Clipped interior (intact snowy pane OR open shattered hole to starry backdrop!)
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

      // Stars
      ctx.fillStyle = '#fff5b8';
      for (const [su, sv] of [[0.22, 0.78], [0.74, 0.80], [0.50, 0.64], [0.80, 0.50], [0.26, 0.44]]) {
        const sp = wPt(su, sv);
        const r = Math.max(0.8, 1.3 + Math.sin(time * 3.2 + su * 9) * 0.7);
        ctx.beginPath(); ctx.arc(sp.sx, sp.sy, r, 0, Math.PI * 2); ctx.fill();
      }

      // Crescent moon
      if (hasMoon) {
        const mp = wPt(0.32, 0.72);
        ctx.fillStyle = '#ffe98a';
        ctx.beginPath(); ctx.arc(mp.sx, mp.sy, 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1b2c54';
        ctx.beginPath(); ctx.arc(mp.sx + 4, mp.sy - 2, 9.5, 0, Math.PI * 2); ctx.fill();
      }

      // Snowy hill at bottom of pane
      const h0 = wPt(0, 0);
      const h1 = wPt(1, 0);
      const h2 = wPt(1, 0.24);
      const hm = wPt(0.5, 0.30);
      const h3 = wPt(0, 0.22);
      ctx.fillStyle = '#d8ebfa';
      ctx.beginPath();
      ctx.moveTo(h0.sx, h0.sy);
      ctx.lineTo(h3.sx, h3.sy);
      ctx.quadraticCurveTo(hm.sx, hm.sy, h2.sx, h2.sy);
      ctx.lineTo(h1.sx, h1.sy);
      ctx.closePath();
      ctx.fill();

      // Animated falling snow inside intact window
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      for (let i = 0; i < 20; i++) {
        const sf = this.snowflakes[i];
        const sp = wPt((sf.u + Math.sin(time * 1.4 + sf.drift) * 0.04 + 1) % 1, 1 - sf.v);
        ctx.beginPath(); ctx.arc(sp.sx, sp.sy, sf.r * 0.85, 0, Math.PI * 2); ctx.fill();
      }

      // Subtle glass sheen diagonal streak
      const g1 = wPt(0.14, 0.88), g2 = wPt(0.34, 0.88), g3 = wPt(0.16, 0.56), g4 = wPt(0.06, 0.56);
      ctx.fillStyle = 'rgba(220, 245, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(g1.sx, g1.sy); ctx.lineTo(g2.sx, g2.sy);
      ctx.lineTo(g3.sx, g3.sy); ctx.lineTo(g4.sx, g4.sy);
      ctx.closePath();
      ctx.fill();
    } else {
      // BROKEN WINDOW: True transparent opening to the starry void + blowing snow + jagged glass shards!
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      for (let i = 0; i < 14; i++) {
        const sf = this.snowflakes[i];
        const sp = wPt((sf.u + time * 0.12 + Math.sin(time * 2.6 + sf.drift) * 0.07) % 1, 1 - sf.v);
        ctx.beginPath(); ctx.arc(sp.sx, sp.sy, sf.r * 0.9, 0, Math.PI * 2); ctx.fill();
      }

      // Jagged glass shards clinging to all 4 inner edges of the broken frame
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

    // Window wooden mullions (intact cross vs snapped stubs!)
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

    // Chunky wooden outer frame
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

    // Wooden sill ledge sticking out slightly
    if (wall === 'left') {
      this._isoBox(ctx, iso, 0, a0 - 6, z0 - 6, 10, a1 + 6, z0 + 2, {
        top: '#f4f9ff', left: '#9e5d32', right: '#854c27',
      }, 2.2);
    } else {
      this._isoBox(ctx, iso, a0 - 6, 0, z0 - 6, a1 + 6, 10, z0 + 2, {
        top: '#f4f9ff', left: '#9e5d32', right: '#854c27',
      }, 2.2);
    }

    ctx.restore();
  }

  _drawIsoWallShelf(ctx, iso, x0, x1, z) {
    // Wooden isometric shelf bracketed on Back-Right wall (y = 0..24)
    this._isoBox(ctx, iso, x0, 0, z - 8, x1, 24, z, {
      top: '#b5743e', left: '#8b4e27', right: '#733f1e',
    }, 2.2);

    // Cute wrapped gifts sitting on the shelf
    this._isoBox(ctx, iso, x0 + 10, 4, z, x0 + 36, 20, z + 24, {
      top: '#4da6e0', left: '#3b8ec4', right: '#2f729e',
    }, 2);
    this._isoBox(ctx, iso, x0 + 44, 5, z, x0 + 68, 20, z + 19, {
      top: '#e8493f', left: '#d9382e', right: '#b32820',
    }, 2);
    // Cute tiny teddy bear on shelf
    const tb = isoToScreen(iso, x1 - 18, 12, z + 12);
    ctx.save();
    ctx.fillStyle = '#b97a45';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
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

    // Dark interior behind door
    this._poly(ctx, iso, this._doorArchPts(door, 0), '#24140e', INK, 2.8);

    // Little "ELVES" plaque above door
    const pl = isoToScreen(iso, midX, 0, h + 16);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#f4d39e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-26, -9, 52, 17, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 9.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ELVES', 0, 0);
    ctx.restore();
  }

  // Drawn AFTER room wall/floor splatters so wall blood stays behind the swinging door
  // and blood stuck to the door leaf swings cleanly in 3D isometric perspective!
  renderElfDoorLeaf(ctx, layout, doorBloodCanvas = null) {
    const { iso, door } = layout;
    const { x0, x1, h } = door;
    const w = x1 - x0;
    const archStartZ = h - w * 0.48;

    const openAngle = this.getDoorOpenAngle();
    const cosA = Math.cos(openAngle);
    const sinA = Math.sin(openAngle);
    const facing = cosA - sinA; // > 0: workshop front face visible; < 0: hallway back face visible

    const leafX1 = x0 + w * cosA;
    const leafY1 = w * sinA;
    const leafPts = [[x0, 0, 0], [x0, 0, archStartZ]];
    for (let i = 1; i < 8; i++) {
      const a = Math.PI * (1 - i / 8);
      const frac = 0.5 + 0.5 * Math.cos(a);
      leafPts.push([
        x0 + (leafX1 - x0) * frac,
        leafY1 * frac,
        archStartZ + (h - archStartZ) * Math.sin(a),
      ]);
    }
    leafPts.push([leafX1, leafY1, archStartZ], [leafX1, leafY1, 0]);

    // Subtle 3D wooden edge thickness on the latch side when swung open (keeps door solid through 45°!)
    if (openAngle > 0.04) {
      const thick = 5;
      const bx1 = leafX1 + sinA * thick;
      const by1 = leafY1 - cosA * thick;
      this._poly(ctx, iso, [
        [leafX1, leafY1, 0],
        [bx1, by1, 0],
        [bx1, by1, archStartZ],
        [leafX1, leafY1, archStartZ],
      ], '#24592d', INK, 2.2);
    }

    if (facing > 0.02) {
      // Front face (workshop-facing side with sticky blood splatters!)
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
        const a = (cosA - sinA) * iso.isoX;
        const b = (cosA + sinA) * iso.isoY;
        ctx.transform(a, b, 0, 1, origin.sx, origin.sy);
        ctx.drawImage(doorBloodCanvas, 0, 0, w, h);
        ctx.restore();
      }

      // Crisp storybook ink border on top of clipped blood
      this._poly(ctx, iso, leafPts, null, INK, 2.8);

      // Front brass doorknob
      const knob = isoToScreen(iso, x0 + (leafX1 - x0) * 0.78, leafY1 * 0.78 + 2, 42);
      ctx.save();
      ctx.fillStyle = '#f4c542';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(knob.sx, knob.sy, Math.max(2, 4 * Math.min(1, facing + 0.2)), 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (facing < -0.02) {
      // Back face (hallway-facing side revealed once door swings open past 45°)
      this._poly(ctx, iso, leafPts, '#2e7039', INK, 2.8);

      // Subtle shaded back brass doorknob
      const knob = isoToScreen(iso, x0 + (leafX1 - x0) * 0.78, leafY1 * 0.78 - 2, 42);
      ctx.save();
      ctx.fillStyle = '#cfa336';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(knob.sx, knob.sy, Math.max(2, 3.6 * Math.min(1, -facing + 0.2)), 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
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

        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.quadraticCurveTo(pm.sx, pm.sy, p1.sx, p1.sy);
        ctx.stroke();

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
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.ellipse(bx, by + 5, 3.8, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    };

    ctx.save();
    drawStrand('left', roomD);
    drawStrand('right', roomW);
    ctx.restore();
  }

  // ---- Depth-Sorted 3D Isometric Furniture & Hazards ----
  // Returns exact 3D AABB renderable entries `{ x0, x1, y0, y1, z0, z1, draw(ctx) }`
  // sorted topologically with elves so elves cleanly walk in front of, behind, or on top of every fixture!
  getDepthRenderables(layout, time) {
    const { iso, tree, fireplace, spikeBox, spikes, press, toyCrate, workbench, sawblade } = layout;
    const colW = 12;
    const headerZ0 = press.topZ - 12;
    const tx0 = workbench.x1 - 66;
    const ty0 = workbench.y0 + 40;

    const list = [
      {
        x0: tree.x - 32, x1: tree.x + 32,
        y0: tree.y - 32, y1: tree.y + 32,
        z0: 0, z1: tree.h,
        draw: (ctx) => this._drawIsoTree(ctx, iso, tree, time),
      },
      {
        // x1 trimmed inside hearth face so elves burning in the open arch stay visible,
        // while elves behind in Y (toward the tree) stay properly occluded behind fireplace & chimney!
        x0: fireplace.x0, x1: fireplace.x1 - 24,
        y0: fireplace.y0, y1: fireplace.y1,
        z0: 0, z1: iso.wallH,
        draw: (ctx) => this._drawIsoFireplace(ctx, iso, fireplace, time),
      },
      {
        x0: spikeBox.x0, x1: spikeBox.x1,
        y0: spikeBox.y0, y1: spikeBox.y1,
        z0: 0, z1: spikeBox.topZ,
        draw: (ctx) => this._drawIsoSpikeBox(ctx, iso, spikeBox, spikes),
      },
      {
        x0: workbench.x0, x1: workbench.x1,
        y0: workbench.y0, y1: workbench.y1,
        z0: 0, z1: workbench.topZ,
        draw: (ctx) => this._drawIsoWorkbenchTable(ctx, iso, workbench, sawblade),
      },
      {
        x0: sawblade.x - sawblade.r, x1: sawblade.x + sawblade.r,
        y0: sawblade.y - 5, y1: sawblade.y + 5,
        z0: workbench.topZ, z1: workbench.topZ + sawblade.r + 3,
        draw: (ctx) => this._drawIsoSawblade(ctx, iso, workbench, sawblade),
      },
      {
        x0: tx0, x1: tx0 + 42,
        y0: ty0, y1: ty0 + 24,
        z0: workbench.topZ, z1: workbench.topZ + 32,
        draw: (ctx) => this._drawIsoWorkbenchTrain(ctx, iso, workbench),
      },
      {
        // Press anvil bed
        x0: press.x0, x1: press.x1,
        y0: press.y0, y1: press.y1,
        z0: 0, z1: press.bedZ,
        draw: (ctx) => this._drawIsoPressBed(ctx, iso, press),
      },
      {
        // Press back-right steel column
        x0: press.x1 - 3 - colW, x1: press.x1 - 3,
        y0: press.y0 + 3, y1: press.y0 + 3 + colW,
        z0: press.bedZ, z1: headerZ0,
        draw: (ctx) => this._drawIsoPressColumn(ctx, iso, press.x1 - 3 - colW, press.y0 + 3, colW, press.bedZ, headerZ0),
      },
      {
        // Press front-left steel column
        x0: press.x0 + 3, x1: press.x0 + 3 + colW,
        y0: press.y1 - 3 - colW, y1: press.y1 - 3,
        z0: press.bedZ, z1: headerZ0,
        draw: (ctx) => this._drawIsoPressColumn(ctx, iso, press.x0 + 3, press.y1 - 3 - colW, colW, press.bedZ, headerZ0),
      },
      {
        // Press piston, moving ram block, top gantry & flashing warning beacon
        x0: press.x0, x1: press.x1,
        y0: press.y0, y1: press.y1,
        z0: Math.max(press.bedZ + 1, this.pressRamZ), z1: press.topZ + 10,
        draw: (ctx) => this._drawIsoPressFront(ctx, iso, press, time),
      },
    ];

    if (toyCrate) {
      list.push({
        x0: toyCrate.x0, x1: toyCrate.x1,
        y0: toyCrate.y0, y1: toyCrate.y1,
        z0: 0, z1: toyCrate.topZ + 28,
        draw: (ctx) => this._drawIsoToyCrate(ctx, iso, toyCrate),
      });
    }

    // Add each sharpened candy-cane spike as its own 3D renderable!
    for (let i = 0; i < spikes.length; i++) {
      const sp = spikes[i];
      list.push({
        x0: sp.x - 7, x1: sp.x + 7,
        y0: sp.y - 7, y1: sp.y + 7,
        z0: spikeBox.topZ, z1: sp.tipZ,
        draw: (ctx) => this._drawIsoSingleSpike(ctx, iso, spikeBox, sp, i, time),
      });
    }

    return list;
  }

  _drawLightningBolt(ctx, x1, y1, x2, y2, segs = 5, jitter = 8, color = '#5ef2ff', lw = 2.4) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const mx = x1 + (x2 - x1) * f + (Math.random() - 0.5) * jitter * 2;
      const my = y1 + (y2 - y1) * f + (Math.random() - 0.5) * jitter * 2;
      ctx.lineTo(mx, my);
    }
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw + 2.5;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = lw;
    ctx.globalAlpha = 0.95;
    ctx.stroke();
    ctx.restore();
  }

  _drawIsoTree(ctx, iso, tree, time) {
    const base = isoToScreen(iso, tree.x, tree.y, 0);
    const shocking = this.treeShock > 0;
    const ambientZap = !shocking && Math.sin(time * 3.7) > 0.94;
    const jx = shocking ? (Math.random() - 0.5) * 4.5 : 0;
    const jy = shocking ? (Math.random() - 0.5) * 3.0 : 0;

    ctx.save();

    // Wall outlet & sketchy frayed power cord on Back-Left wall feeding the Christmas tree!
    const outlet = isoToScreen(iso, 2, tree.y + 18, 22);
    ctx.fillStyle = '#f4d39e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(outlet.sx - 6, outlet.sy - 8, 12, 15, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillRect(outlet.sx - 3, outlet.sy - 4, 2, 4);
    ctx.fillRect(outlet.sx + 1, outlet.sy - 4, 2, 4);
    // Looping power cord from outlet to tree trunk
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(outlet.sx, outlet.sy + 2);
    ctx.quadraticCurveTo((outlet.sx + base.sx) * 0.5 - 6, base.sy + 14, base.sx - 4, base.sy - 4);
    ctx.stroke();

    // Tiny yellow lightning-bolt hazard tag perched near tree base
    const tagP = isoToScreen(iso, tree.x + 28, tree.y + 24, 10);
    ctx.save();
    ctx.translate(tagP.sx, tagP.sy);
    ctx.fillStyle = shocking ? '#5ef2ff' : '#ffe066';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(11, 7);
    ctx.lineTo(-11, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(1, -6); ctx.lineTo(-3, 1); ctx.lineTo(0.5, 1); ctx.lineTo(-1, 5.5); ctx.lineTo(3.5, -1); ctx.lineTo(0, -1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Electric glow aura when shocking an elf!
    if (shocking || ambientZap) {
      const aura = ctx.createRadialGradient(base.sx, base.sy - 56, 12, base.sx, base.sy - 56, shocking ? 76 : 48);
      aura.addColorStop(0, shocking ? 'rgba(94, 242, 255, 0.55)' : 'rgba(94, 242, 255, 0.22)');
      aura.addColorStop(1, 'rgba(94, 242, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(base.sx, base.sy - 56, shocking ? 76 : 48, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(jx, jy);

    // Floor shadow
    ctx.fillStyle = 'rgba(42, 23, 16, 0.25)';
    ctx.beginPath();
    ctx.ellipse(base.sx, base.sy + 2, 34, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.fillStyle = '#73411e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(base.sx - 8, base.sy - 20, 16, 22, 3);
    ctx.fill();
    ctx.stroke();

    // 3 fluffy storybook pine tiers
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
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(base.sx, base.sy + tr.y - tr.h);
      ctx.lineTo(base.sx + tr.w, base.sy + tr.y);
      ctx.quadraticCurveTo(base.sx, base.sy + tr.y + 10, base.sx - tr.w, base.sy + tr.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Draped live wire strand across each tier
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(base.sx - tr.w * 0.68, base.sy + tr.y - 12);
      ctx.quadraticCurveTo(base.sx, base.sy + tr.y + 2, base.sx + tr.w * 0.68, base.sy + tr.y - 12);
      ctx.stroke();

      // Glowing ornaments / hot bulbs
      for (let i = -1; i <= 1; i++) {
        const ox = base.sx + i * tr.w * 0.45;
        const oy = base.sy + tr.y - 6 - (i === 0 ? 6 : 0);
        const col = shocking ? '#5ef2ff' : ornCols[(ti + i + 4) % ornCols.length];
        ctx.fillStyle = col;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(ox, oy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    });

    // Golden twinkling star on top (overcharged electric glow when shocking!)
    const sy = base.sy - 118;
    const pulse = 1 + Math.sin(time * (shocking ? 26 : 4)) * (shocking ? 0.18 : 0.08);
    ctx.save();
    ctx.translate(base.sx, sy);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = shocking ? '#a8ffff' : '#ffe066';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 11 : 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Crackling lightning arcs across the branches!
    if (shocking) {
      for (let b = 0; b < 4; b++) {
        const a1 = Math.random() * Math.PI * 2;
        const y1 = base.sy - 20 - Math.random() * 90;
        const y2 = base.sy - 20 - Math.random() * 90;
        this._drawLightningBolt(
          ctx,
          base.sx + Math.cos(a1) * (10 + Math.random() * 24),
          y1,
          base.sx - Math.cos(a1) * (10 + Math.random() * 24),
          y2,
          5,
          9,
          b % 2 === 0 ? '#5ef2ff' : '#ffe866',
          2.2
        );
      }
    } else if (ambientZap) {
      this._drawLightningBolt(
        ctx,
        base.sx - 18,
        base.sy - 36,
        base.sx + 20,
        base.sy - 68,
        4,
        6,
        '#5ef2ff',
        1.5
      );
    }

    ctx.restore();
  }

  _drawIsoPressBed(ctx, iso, press) {
    const { x0, x1, y0, y1, bedZ } = press;
    ctx.save();

    // Ground drop shadow
    this._poly(ctx, iso, [
      [x0 + 5, y0 + 5, 0], [x1 + 5, y0 + 5, 0], [x1 + 5, y1 + 5, 0], [x0 + 5, y1 + 5, 0],
    ], 'rgba(42, 23, 16, 0.26)', null, 0);

    // Heavy riveted cast-iron anvil bed (z = 0..bedZ)
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, bedZ, {
      top: '#5c6670', left: '#3c434a', right: '#4a525b',
    }, 2.8);

    // Hazard yellow-and-dark steel impact plate inset on top of anvil bed
    const pad = 9;
    this._poly(ctx, iso, [
      [x0 + pad, y0 + pad, bedZ + 0.5],
      [x1 - pad, y0 + pad, bedZ + 0.5],
      [x1 - pad, y1 - pad, bedZ + 0.5],
      [x0 + pad, y1 - pad, bedZ + 0.5],
    ], '#f4c542', INK, 2.0);
    // Dark inner anvil target square
    const pad2 = 18;
    this._poly(ctx, iso, [
      [x0 + pad2, y0 + pad2, bedZ + 1],
      [x1 - pad2, y0 + pad2, bedZ + 1],
      [x1 - pad2, y1 - pad2, bedZ + 1],
      [x0 + pad2, y1 - pad2, bedZ + 1],
    ], '#3a4047', INK, 1.8);

    // Red festive "CRUSH!" caution badge on front-left anvil face (y = y1)
    const badge = isoToScreen(iso, (x0 + x1) * 0.5, y1 + 1, bedZ * 0.5);
    ctx.save();
    ctx.translate(badge.sx, badge.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#d9382e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-26, -8, 52, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff5e1';
    ctx.font = '700 9.2px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CRUSH!', 0, 0.5);
    ctx.restore();

    ctx.restore();
  }

  _drawIsoPressColumn(ctx, iso, cx0, cy0, colW, z0, z1) {
    ctx.save();
    this._isoBox(ctx, iso, cx0, cy0, z0, cx0 + colW, cy0 + colW, z1, {
      top: '#8d99a6', left: '#5f6973', right: '#74808c',
    }, 2.2);
    ctx.restore();
  }

  _drawIsoPressFront(ctx, iso, press, time) {
    const { x0, x1, y0, y1, topZ, ramH } = press;
    const ramZ = this.pressRamZ;
    const headerZ0 = topZ - 12;
    const active = this.pressState === 'arming' || this.pressState === 'slamming';

    ctx.save();

    // Coiled industrial piston shaft & spring connecting top gantry down to the ram block
    const pTop = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, headerZ0);
    const pBot = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, ramZ + ramH);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10.5;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(pTop.sx, pTop.sy); ctx.lineTo(pBot.sx, pBot.sy); ctx.stroke();
    ctx.strokeStyle = '#9aa8b3';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(pTop.sx, pTop.sy); ctx.lineTo(pBot.sx, pBot.sy); ctx.stroke();

    // Zig-zag spring coils wrapping the piston
    const coils = 5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.0;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= coils; i++) {
      const f = i / coils;
      const sy = pTop.sy + (pBot.sy - pTop.sy) * f;
      const ox = i === 0 || i === coils ? 0 : (i % 2 === 0 ? -8.5 : 8.5);
      if (i === 0) ctx.moveTo(pTop.sx + ox, sy);
      else ctx.lineTo(pTop.sx + ox, sy);
    }
    ctx.stroke();

    // Heavy cast-iron festive red & gold Stamping Ram Block (slams down on top of elves!)
    const inset = 11;
    this._isoBox(ctx, iso, x0 + inset, y0 + inset, ramZ, x1 - inset, y1 - inset, ramZ + ramH, {
      top: '#e04238', left: '#b82820', right: '#cc3129',
    }, 2.8);

    // Yellow/black caution trim along the bottom crushing lip of the ram
    this._poly(ctx, iso, [
      [x0 + inset, y1 - inset, ramZ],
      [x1 - inset, y1 - inset, ramZ],
      [x1 - inset, y1 - inset, ramZ + 6],
      [x0 + inset, y1 - inset, ramZ + 6],
    ], '#f4c542', INK, 1.8);
    this._poly(ctx, iso, [
      [x1 - inset, y0 + inset, ramZ],
      [x1 - inset, y1 - inset, ramZ],
      [x1 - inset, y1 - inset, ramZ + 6],
      [x1 - inset, y0 + inset, ramZ + 6],
    ], '#e5b535', INK, 1.8);

    // Cute brass star stamp emblem on front-left face of ram
    const starC = isoToScreen(iso, (x0 + x1) * 0.5, y1 - inset + 1, ramZ + ramH * 0.62);
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 7 : 3.2;
      if (i === 0) ctx.moveTo(starC.sx + Math.cos(a) * r, starC.sy + Math.sin(a) * r);
      else ctx.lineTo(starC.sx + Math.cos(a) * r, starC.sy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sleek steel H-frame top crossbeam connecting left & right columns
    this._isoBox(ctx, iso, x0 + 2, y0 + 2, headerZ0, x1 - 2, y1 - 2, topZ, {
      top: '#6d7882', left: '#464f57', right: '#58626b',
    }, 2.8);

    // Flashing red dome warning beacon on top center!
    const lamp = isoToScreen(iso, (x0 + x1) * 0.5, (y0 + y1) * 0.5, topZ + 3);
    const blink = active ? (Math.floor(time * 24) % 2 === 0 ? 1 : 0.45) : (0.35 + 0.25 * Math.sin(time * 3.2));
    if (active) {
      const lg = ctx.createRadialGradient(lamp.sx, lamp.sy - 4, 2, lamp.sx, lamp.sy - 4, 24);
      lg.addColorStop(0, 'rgba(255, 65, 54, 0.72)');
      lg.addColorStop(1, 'rgba(255, 65, 54, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(lamp.sx, lamp.sy - 4, 24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#3a4047';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(lamp.sx, lamp.sy + 2, 9.5, 4.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `rgba(255, ${active ? 60 : 82}, 58, ${0.55 + blink * 0.45})`;
    ctx.beginPath(); ctx.arc(lamp.sx, lamp.sy, 7, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  _drawIsoFireplace(ctx, iso, fp, time) {
    const { x0, x1, y0, y1, h } = fp;
    ctx.save();

    // 1. Main stone fireplace body (0..h)
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, h, {
      top: '#a99d94', left: '#8b7f77', right: '#a0948b',
    }, 2.8);

    // Cute cobblestone details on the front-right facing stone face (x = x1)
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
      this._poly(ctx, iso, [
        [x1, sy0, sz0], [x1, sy1, sz0], [x1, sy1, sz1], [x1, sy0, sz1],
      ], '#b5aaa0', INK, 1.8);
    }

    // 2. Dark recessed hearth arch on face x = x1 (clipped flames stay neatly inside!)
    const hy0 = y0 + 30;
    const hy1 = y1 - 30;
    const archZ = 54;
    const archTopZ = 92;
    const hearthPts = [[x1, hy0, 0], [x1, hy0, archZ]];
    for (let i = 1; i < 8; i++) {
      const a = Math.PI * (1 - i / 8);
      const hy = hy0 + (hy1 - hy0) * (0.5 + 0.5 * Math.cos(a));
      const hz = archZ + (archTopZ - archZ) * Math.sin(a);
      hearthPts.push([x1, hy, hz]);
    }
    hearthPts.push([x1, hy1, archZ], [x1, hy1, 0]);
    this._poly(ctx, iso, hearthPts, '#23130f', INK, 2.8);

    // Clipped glowing log + animated flames inside hearth arch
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
    ctx.fillStyle = '#5c3118';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(fc.sx, fc.sy, 22, 8, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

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

    // Re-stroke hearth arch outline crisp on top of clipped flames
    this._poly(ctx, iso, hearthPts, null, INK, 2.8);

    // 3. Sturdy wooden mantelpiece (h..h+14)
    const mantleTop = h + 14;
    this._isoBox(ctx, iso, x0, y0 - 8, h, x1 + 10, y1 + 8, mantleTop, {
      top: '#9c5b2e', left: '#733e1c', right: '#854922',
    }, 2.8);

    // 4. Chimney shaft resting solidly ON TOP of the mantelpiece up to wall top (flush with Back-Left wall!)
    const chimX1 = x1 - 22;
    const chimY0 = y0 + 26;
    const chimY1 = y1 - 26;
    const chimTop = iso.wallH;
    const rumbling = this.chimneyRumble > 0;
    ctx.save();
    if (rumbling) {
      ctx.translate((Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 2.5);
    }
    this._isoBox(ctx, iso, x0, chimY0, mantleTop, chimX1, chimY1, chimTop, {
      top: '#7d7169', left: '#8d8078', right: '#9f938a',
    }, 2.6);
    // Open dark chimney flue recessed into top face (subtle warm ember glow when rumbling!)
    this._poly(ctx, iso, [
      [x0 + 7, chimY0 + 11, chimTop],
      [chimX1 - 7, chimY0 + 11, chimTop],
      [chimX1 - 7, chimY1 - 11, chimTop],
      [x0 + 7, chimY1 - 11, chimTop],
    ], rumbling ? '#4a1c12' : '#241612', INK, 2.0);
    // Cute stones on chimney face
    for (const [cy0, cy1, cz0, cz1] of [
      [chimY0 + 10, chimY0 + 46, mantleTop + 10, mantleTop + 26],
      [chimY0 + 54, chimY1 - 10, mantleTop + 22, mantleTop + 38],
      [chimY0 + 14, chimY0 + 52, mantleTop + 40, mantleTop + 54],
    ]) {
      if (cz1 < chimTop - 4) {
        this._poly(ctx, iso, [
          [chimX1, cy0, cz0], [chimX1, cy1, cz0], [chimX1, cy1, cz1], [chimX1, cy0, cz1],
        ], '#b5aaa0', INK, 1.6);
      }
    }
    ctx.restore();

    // 5. Christmas stockings hanging cleanly off the front edge of the mantelpiece!
    const stockCols = ['#d9382e', '#3c9a4c', '#d9382e'];
    stockCols.forEach((col, i) => {
      const sy = y0 + 26 + i * 52;
      const sp = isoToScreen(iso, x1 + 9, sy, h);
      const swing = Math.sin(time * 1.8 + i) * 0.06;
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.rotate(swing);
      ctx.fillStyle = col;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(6, 16);
      ctx.quadraticCurveTo(12, 19, 9, 25);
      ctx.quadraticCurveTo(3, 28, -5, 22);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e1';
      ctx.beginPath(); ctx.roundRect(-7, -2, 14, 6, 3); ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // 6. Cute tiny snowglobe sitting cleanly in front of the chimney on the mantelpiece!
    const sg = isoToScreen(iso, x1 - 4, y0 + 18, mantleTop + 12);
    ctx.fillStyle = '#a8e0ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sg.sx, sg.sy, 10.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.fillRect(sg.sx - 8.5, sg.sy + 6.5, 17, 5);
    ctx.strokeRect(sg.sx - 8.5, sg.sy + 6.5, 17, 5);

    ctx.restore();
  }

  _drawIsoSpikeBox(ctx, iso, box, spikes) {
    ctx.save();
    // Green festive wooden planter box
    this._isoBox(ctx, iso, box.x0, box.y0, 0, box.x1, box.y1, box.topZ, {
      top: '#479e57', left: '#2f723b', right: '#3c8c4a',
    }, 2.8);

    // Red festive ribbon wrapped cleanly around BOTH visible front faces!
    this._poly(ctx, iso, [
      [box.x0 + 1, box.y1, 9], [box.x1 - 1, box.y1, 9], [box.x1 - 1, box.y1, 19], [box.x0 + 1, box.y1, 19],
    ], '#b82a23', INK, 1.6);
    this._poly(ctx, iso, [
      [box.x1, box.y0 + 1, 9], [box.x1, box.y1 - 1, 9], [box.x1, box.y1 - 1, 19], [box.x1, box.y0 + 1, 19],
    ], '#d9382e', INK, 1.6);

    // "POINTY!" tag centered on front-right ribbon
    const tp = isoToScreen(iso, box.x1 + 2, (box.y0 + box.y1) * 0.5, 14);
    ctx.save();
    ctx.translate(tp.sx, tp.sy);
    ctx.rotate(-Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e1';
    ctx.font = '700 9px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POINTY!', 0, 0);
    ctx.restore();

    // Neat dark socket ellipses on planter top where each candy cane emerges
    const w = 14;
    ctx.fillStyle = '#23592d';
    for (const sp of spikes) {
      const base = isoToScreen(iso, sp.x, sp.y, box.topZ);
      ctx.beginPath();
      ctx.ellipse(base.sx, base.sy, w * 0.62, w * 0.30, 0, 0, Math.PI * 2);
      ctx.fill();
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
    ctx.fillStyle = '#fff9f2';
    ctx.fill();

    // Clipped diagonal red peppermint stripes
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = '#df2929';
    ctx.lineWidth = 5.5;
    for (let sy = tip.sy - 8; sy < base.sy + 14; sy += 14) {
      ctx.beginPath();
      ctx.moveTo(base.sx - 16, sy);
      ctx.lineTo(base.sx + 16, sy + 10);
      ctx.stroke();
    }
    ctx.restore();

    // Rebuild spike path before stroking outer ink outline
    traceSpike();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Sparkle glint on razor sharp tip
    const glint = 0.5 + 0.5 * Math.sin(time * 4.5 + i * 2.1);
    if (glint > 0.72) {
      const gs = (glint - 0.72) * 24;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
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

    // Floor shadow beneath workbench
    this._poly(ctx, iso, [
      [x0 + 4, y0 + 4, 0], [x1 + 4, y0 + 4, 0], [x1 + 4, y1 + 4, 0], [x0 + 4, y1 + 4, 0],
    ], 'rgba(42, 23, 16, 0.24)', null, 0);

    // Back legs drawn BEHIND apron
    const legW = 18;
    const legCols = { top: '#8b4e27', left: '#78421f', right: '#663618' };
    this._isoBox(ctx, iso, x0 + 8, y0 + 8, 0, x0 + 8 + legW, y0 + 8 + legW, topZ - 12, legCols, 2.2);
    this._isoBox(ctx, iso, x1 - 8 - legW, y0 + 8, 0, x1 - 8, y0 + 8 + legW, topZ - 12, legCols, 2.2);

    // Apron panel box beneath tabletop
    this._isoBox(ctx, iso, x0 + 16, y0 + 14, topZ - 42, x1 - 16, y1 - 12, topZ - 10, {
      top: '#a86939', left: '#b47440', right: '#93582c',
    }, 2.4);

    // Front legs drawn cleanly IN FRONT OF apron
    this._isoBox(ctx, iso, x0 + 8, y1 - 8 - legW, 0, x0 + 8 + legW, y1 - 8, topZ - 12, legCols, 2.2);
    this._isoBox(ctx, iso, x1 - 8 - legW, y1 - 8 - legW, 0, x1 - 8, y1 - 8, topZ - 12, legCols, 2.2);

    // Yellow "TOY SAW" caution tag on the front-left facing apron (clearly below tabletop overhang!)
    const tagC = isoToScreen(iso, (x0 + x1) * 0.5, y1 - 11, topZ - 30);
    ctx.save();
    ctx.translate(tagC.sx, tagC.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(-34, -10, 68, 20, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 10.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOY SAW', 0, 1);
    ctx.restore();

    // Thick butcher-block tabletop
    this._isoBox(ctx, iso, x0, y0, topZ - 14, x1, y1, topZ, {
      top: '#dba367', left: '#c4864b', right: '#a36834',
    }, 2.8);

    // Dark recessed tabletop saw slot cleanly matching the exact blade width
    const sc = isoToScreen(iso, saw.x, saw.y, topZ);
    const isoLen = Math.hypot(iso.isoX, iso.isoY);
    ctx.save();
    ctx.translate(sc.sx, sc.sy);
    ctx.transform(iso.isoX / isoLen, iso.isoY / isoLen, 0, 1, 0, 0);
    ctx.strokeStyle = '#24140e';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-saw.r - 6, 0);
    ctx.lineTo(saw.r + 6, 0);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  _drawIsoSawblade(ctx, iso, wb, saw) {
    // Spinning Circular Toy Sawblade properly projected into the isometric vertical X-Z plane!
    const sc = isoToScreen(iso, saw.x, saw.y, wb.topZ);
    const isoLen = Math.hypot(iso.isoX, iso.isoY);
    const ux = iso.isoX / isoLen;
    const uy = iso.isoY / isoLen;

    ctx.save();
    ctx.translate(sc.sx, sc.sy);
    ctx.transform(ux, uy, 0, 1, 0, 0);

    // Clip bottom half of spinning blade cleanly right at the slot line (v <= 0)!
    ctx.beginPath();
    ctx.rect(-saw.r - 12, -saw.r - 12, (saw.r + 12) * 2, saw.r + 12);
    ctx.clip();

    ctx.rotate(this.sawAngle);

    const teeth = 16;
    ctx.fillStyle = '#d5dde3';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 0.45) / teeth) * Math.PI * 2;
      const a2 = ((i + 0.85) / teeth) * Math.PI * 2;
      const rOut = saw.r + 3;
      const rIn = saw.r - 6;
      if (i === 0) ctx.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      else ctx.lineTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      ctx.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
      ctx.lineTo(Math.cos(a2) * rIn, Math.sin(a2) * rIn);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#9aa8b3';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, saw.r * 0.55, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawIsoWorkbenchTrain(ctx, iso, wb) {
    const { x1, y0, topZ } = wb;
    const tx0 = x1 - 66;
    const ty0 = y0 + 40;
    ctx.save();
    this._isoBox(ctx, iso, tx0, ty0, topZ + 4, tx0 + 42, ty0 + 24, topZ + 18, {
      top: '#e8493f', left: '#d9382e', right: '#b0271e',
    }, 2);
    this._isoBox(ctx, iso, tx0 + 20, ty0 + 2, topZ + 18, tx0 + 40, ty0 + 22, topZ + 31, {
      top: '#4db35e', left: '#3c9a4c', right: '#2c7839',
    }, 2);
    for (const wx of [tx0 + 10, tx0 + 32]) {
      const wp = isoToScreen(iso, wx, ty0 + 24, topZ + 5);
      ctx.fillStyle = '#f4c542';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(wp.sx, wp.sy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  _drawIsoToyCrate(ctx, iso, crate) {
    const { x0, x1, y0, y1, topZ } = crate;
    ctx.save();

    // Soft floor drop shadow
    this._poly(ctx, iso, [
      [x0 + 5, y0 + 5, 0], [x1 + 5, y0 + 5, 0], [x1 + 5, y1 + 5, 0], [x0 + 5, y1 + 5, 0],
    ], 'rgba(42, 23, 16, 0.25)', null, 0);

    // Warm timber slatted shipping crate body (0..topZ)
    this._isoBox(ctx, iso, x0, y0, 0, x1, y1, topZ, {
      top: '#c4864b', left: '#a66838', right: '#8c5228',
    }, 2.8);

    // Horizontal wooden plank lines on both visible crate faces
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.42)';
    ctx.lineWidth = 1.8;
    for (const z of [14, 27]) {
      const l0 = isoToScreen(iso, x0, y1, z);
      const l1 = isoToScreen(iso, x1, y1, z);
      const r1 = isoToScreen(iso, x1, y0, z);
      ctx.beginPath();
      ctx.moveTo(l0.sx, l0.sy); ctx.lineTo(l1.sx, l1.sy); ctx.lineTo(r1.sx, r1.sy);
      ctx.stroke();
    }

    // "TOYS" painted stencil plaque on front-left face (y = y1)
    const tag = isoToScreen(iso, (x0 + x1) * 0.5, y1 + 1, topZ * 0.52);
    ctx.save();
    ctx.translate(tag.sx, tag.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-22, -8, 44, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.font = '700 9.5px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOYS', 0, 0.5);
    ctx.restore();

    // Recessed darker crate interior
    const rim = 6;
    this._poly(ctx, iso, [
      [x0 + rim, y0 + rim, topZ],
      [x1 - rim, y0 + rim, topZ],
      [x1 - rim, y1 - rim, topZ],
      [x0 + rim, y1 - rim, topZ],
    ], '#5e3418', INK, 2);

    // Stacked festive wrapped gifts & wooden toy peeking out of the crate!
    // Back-left taller blue gift with yellow ribbon
    this._isoBox(ctx, iso, x0 + 9, y0 + 9, topZ, x0 + 38, y0 + 38, topZ + 24, {
      top: '#4da6e0', left: '#3b8ec4', right: '#2f729e',
    }, 2.1);
    this._poly(ctx, iso, [
      [x0 + 21, y0 + 9, topZ + 24], [x0 + 26, y0 + 9, topZ + 24],
      [x0 + 26, y0 + 38, topZ + 24], [x0 + 21, y0 + 38, topZ + 24],
    ], '#ffe066', null, 0);
    this._poly(ctx, iso, [
      [x0 + 9, y0 + 21, topZ + 24], [x0 + 38, y0 + 21, topZ + 24],
      [x0 + 38, y0 + 26, topZ + 24], [x0 + 9, y0 + 26, topZ + 24],
    ], '#ffe066', null, 0);

    // Front-right cheerful red gift with green bow
    this._isoBox(ctx, iso, x0 + 32, y0 + 32, topZ, x1 - 9, y1 - 10, topZ + 18, {
      top: '#e8493f', left: '#d9382e', right: '#b32820',
    }, 2.1);
    const bow = isoToScreen(iso, (x0 + 32 + x1 - 9) * 0.5, (y0 + 32 + y1 - 10) * 0.5, topZ + 19);
    ctx.fillStyle = '#4cd964';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(bow.sx - 4.5, bow.sy - 1, 4.8, 2.8, -0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(bow.sx + 4.5, bow.sy - 1, 4.8, 2.8, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Little golden toy star block tucked in front-left corner
    this._isoBox(ctx, iso, x0 + 10, y1 - 30, topZ, x0 + 28, y1 - 12, topZ + 14, {
      top: '#ffe066', left: '#f4c542', right: '#d9a82b',
    }, 2.0);

    ctx.restore();
  }

  // Layer 2: Centerpiece Swinging "CHRISTMAS RECKONING" Countdown Sign
  renderCountdownSign(ctx, sign, ceilingY, signBloodCanvas, time) {
    const cd = getChristmasCountdown();
    const halfW = sign.w * 0.5;
    const halfH = sign.h * 0.5;

    const leftRing = sign.localToWorld(-halfW + 44, -halfH + 4);
    const rightRing = sign.localToWorld(halfW - 44, -halfH + 4);
    const leftAnchorX = sign.restX - halfW + 44;
    const rightAnchorX = sign.restX + halfW - 44;

    ctx.save();
    for (const [ax, rx, ry] of [
      [leftAnchorX, leftRing.x, leftRing.y],
      [rightAnchorX, rightRing.x, rightRing.y],
    ]) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 8.5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ax, ceilingY - 4); ctx.lineTo(rx, ry); ctx.stroke();
      ctx.strokeStyle = '#d4a36a';
      ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(ax, ceilingY - 4); ctx.lineTo(rx, ry); ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(sign.cx, sign.cy);
    ctx.rotate(sign.angle);

    // Drop shadow
    ctx.fillStyle = 'rgba(18, 10, 8, 0.34)';
    ctx.beginPath(); ctx.roundRect(-halfW + 6, -halfH + 9, sign.w, sign.h, 20); ctx.fill();

    // Outer wooden board
    ctx.fillStyle = '#b9763c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 20); ctx.fill(); ctx.stroke();

    // Cream inner face
    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = '#7e4820';
    ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(-halfW + 11, -halfH + 11, sign.w - 22, sign.h - 22, 13); ctx.fill(); ctx.stroke();

    // Brass rivets
    for (const [rx, ry] of [[-halfW + 44, -halfH + 4], [halfW - 44, -halfH + 4]]) {
      ctx.fillStyle = '#f4c542';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(rx, ry, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 24px Fredoka, Comic Sans MS, sans-serif';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.strokeText('CHRISTMAS RECKONING', 0, -halfH + 34);
    ctx.fillStyle = '#d9342b';
    ctx.fillText('CHRISTMAS RECKONING', 0, -halfH + 34);

    if (cd.isChristmas) {
      const pulse = 1 + Math.sin(time * 6) * 0.04;
      ctx.save();
      ctx.scale(pulse, pulse);
      ctx.font = '700 32px Fredoka, Comic Sans MS, sans-serif';
      ctx.fillStyle = '#2d7a3e';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.strokeText('IT IS CHRISTMAS!', 0, 18);
      ctx.fillText('IT IS CHRISTMAS!', 0, 18);
      ctx.restore();
    } else {
      const boxes = [
        { val: String(cd.days), label: 'DAYS' },
        { val: pad2(cd.hours), label: 'HOURS' },
        { val: pad2(cd.minutes), label: 'MINS' },
        { val: pad2(cd.seconds), label: 'SECS' },
      ];
      const boxW = 84;
      const boxH = 66;
      const gap = 12;
      const startX = -((boxW * 4 + gap * 3) * 0.5) + boxW * 0.5;
      const boxY = 17;

      boxes.forEach((b, i) => {
        const bx = startX + i * (boxW + gap);
        ctx.fillStyle = '#fffdf8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.roundRect(bx - boxW * 0.5, boxY - boxH * 0.5, boxW, boxH, 11); ctx.fill(); ctx.stroke();

        ctx.fillStyle = i % 2 === 0 ? '#d9382e' : '#3c9a4c';
        ctx.beginPath(); ctx.roundRect(bx - boxW * 0.5 + 1.5, boxY - boxH * 0.5 + 1.5, boxW - 3, 17, [9, 9, 0, 0]); ctx.fill();

        ctx.fillStyle = '#fffdf8';
        ctx.font = '700 10.5px Fredoka, sans-serif';
        ctx.fillText(b.label, bx, boxY - boxH * 0.5 + 10.5);

        ctx.fillStyle = INK;
        ctx.font = '700 32px Fredoka, Comic Sans MS, sans-serif';
        ctx.fillText(b.val, bx, boxY + 10);
      });
    }

    this._drawHollySprig(ctx, -halfW + 10, -halfH + 10, -0.3);
    this._drawHollySprig(ctx, halfW - 10, -halfH + 10, 0.3);

    if (signBloodCanvas) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 20); ctx.clip();
      ctx.drawImage(signBloodCanvas, -halfW, -halfH);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawHollySprig(ctx, x, y, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = '#3c9a4c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    for (const dir of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(dir * 11, 0, 12, 6, dir * 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#e62c25';
    for (const [bx, by] of [[-4, 2], [4, 2], [0, -3]]) {
      ctx.beginPath(); ctx.arc(bx, by, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // Layer 3: Hidden-until-first-kill swinging wooden casualty plaque
  renderCasualtyPlaque(ctx, layout) {
    if (this.casualties <= 0 && this.plaqueDrop <= 0.01) return;

    const isCompact = typeof layout === 'boolean' ? layout : Boolean(layout?.isCompact);
    const signLeft = layout && typeof layout === 'object'
      ? layout.signRestX - layout.signW * 0.5
      : (isCompact ? 64 : 422);
    const signBottom = layout && typeof layout === 'object'
      ? layout.signRestY + layout.signH * 0.5
      : 160;

    // If there's room to the left of the countdown sign, hang at top-left;
    // otherwise tuck cleanly beneath the sign's bottom-left so it NEVER covers the countdown!
    const sideFits = signLeft >= 196;
    const w = sideFits ? 186 : 154;
    const h = sideFits ? 54 : 48;
    const px = sideFits ? Math.min(118, signLeft * 0.5) : Math.max(w * 0.5 + 14, signLeft + w * 0.5);
    const anchorTopY = sideFits ? -4 : signBottom - 2;
    const targetPy = sideFits ? 40 : signBottom + 12;
    const py = targetPy - (1 - this.plaqueDrop) * 90;

    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(px, anchorTopY); ctx.lineTo(px, py); ctx.stroke();

    ctx.translate(px, py);
    ctx.rotate(this.plaqueTilt);

    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.roundRect(-w * 0.5, 0, w, h, 14); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#d9382e';
    ctx.beginPath(); ctx.roundRect(-w * 0.5 + 1.5, 1.5, w - 3, sideFits ? 20 : 18, [12, 12, 0, 0]); ctx.fill();

    ctx.fillStyle = '#fffdf8';
    ctx.font = sideFits ? '700 11px Fredoka, sans-serif' : '700 9.8px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WORKSHOP INCIDENTS', 0, sideFits ? 12 : 10.5);

    const rowY = sideFits ? 38 : 34;
    ctx.fillStyle = '#ffd6b5';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-28, rowY, sideFits ? 10 : 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-33, rowY - 3); ctx.lineTo(-29, rowY + 1);
    ctx.moveTo(-29, rowY - 3); ctx.lineTo(-33, rowY + 1);
    ctx.moveTo(-27, rowY - 3); ctx.lineTo(-23, rowY + 1);
    ctx.moveTo(-23, rowY - 3); ctx.lineTo(-27, rowY + 1);
    ctx.stroke();

    ctx.fillStyle = '#b91515';
    ctx.font = sideFits ? '700 26px Fredoka, Comic Sans MS, sans-serif' : '700 22px Fredoka, Comic Sans MS, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`× ${this.casualties}`, -10, rowY + 2);

    ctx.restore();
  }
}
