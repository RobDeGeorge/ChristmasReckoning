// Isometric 2.5D persistent cartoon blood/scorch splatter layers, 3D projected particles,
// drips, comic onomatopoeia popups, and head-tracking elf speech bubbles.

import { isoToScreen } from './physics.js';

const BLOOD_PALETTE = ['#cc1118', '#b50c14', '#df1c24', '#940910', '#e8292f'];
const SPARK_PALETTE = ['#ffe066', '#ff9f1c', '#ffffff', '#ff595e'];
const ELECTRIC_PALETTE = ['#5ef2ff', '#ffffff', '#ffe866', '#38d9ff'];
const GLASS_PALETTE = ['#dff6ff', '#b5e8ff', '#ffffff', '#8ad2f2'];
const ICE_PALETTE = ['#d6f4ff', '#9be2ff', '#ffffff', '#6ac8f5'];
const WATER_PALETTE = ['#56b4e9', '#8cd4ff', '#c9ecff', '#3898d4', '#ffffff'];
const STRAW_PALETTE = ['#f4c95d', '#e5b243', '#ffd978', '#c9932c'];
const FIRE_PALETTE = ['#ffea00', '#ff9e00', '#ff5400', '#e52521'];
const CRUMB_PALETTE = ['#c47a38', '#a85f24', '#d9934c', '#8f4c1c', '#fff6e8'];
const FROSTING_PALETTE = ['#fff8f2', '#ff9ebc', '#a8edd0', '#ffe47a', '#ff7096'];
const COCOA_PALETTE = ['#5e3018', '#753d20', '#4a2410', '#874826'];
const FLOUR_PALETTE = ['#fffdf8', '#f7f1e3', '#ffffff', '#efe6d5'];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class EffectsManager {
  constructor(worldW, worldH, signW, signH, opts = {}) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.signW = signW;
    this.signH = signH;

    // Persistent room-local splatter canvases (locked to 3D floorboards & walls across ALL resizes!)
    this.roomW = opts.roomW ?? 520;
    this.roomD = opts.roomD ?? 520;
    this.wallH = opts.wallH ?? 212;
    this.surfScale = 1.15;

    this.floorCanvas = document.createElement('canvas');
    this.floorCanvas.width = Math.ceil(this.roomW * this.surfScale);
    this.floorCanvas.height = Math.ceil(this.roomD * this.surfScale);
    this.floorCtx = this.floorCanvas.getContext('2d');
    this.floorCtx.scale(this.surfScale, this.surfScale);

    this.wallLeftCanvas = document.createElement('canvas');
    this.wallLeftCanvas.width = Math.ceil(this.roomD * this.surfScale);
    this.wallLeftCanvas.height = Math.ceil(this.wallH * this.surfScale);
    this.wallLeftCtx = this.wallLeftCanvas.getContext('2d');
    this.wallLeftCtx.scale(this.surfScale, this.surfScale);

    this.wallRightCanvas = document.createElement('canvas');
    this.wallRightCanvas.width = Math.ceil(this.roomW * this.surfScale);
    this.wallRightCanvas.height = Math.ceil(this.wallH * this.surfScale);
    this.wallRightCtx = this.wallRightCanvas.getContext('2d');
    this.wallRightCtx.scale(this.surfScale, this.surfScale);

    // Persistent splatter canvas clipped to the swinging countdown sign (optionally shared across all scenes!)
    if (opts.sharedSignSurface) {
      this.signSurface = opts.sharedSignSurface;
      if (!this.signSurface.messes) this.signSurface.messes = [];
      if (!this.signSurface.nextMessId) this.signSurface.nextMessId = 1;
      if (this.signSurface.hasSplats === undefined) this.signSurface.hasSplats = false;
      this.sharedSign = true;
    } else {
      const sc = document.createElement('canvas');
      sc.width = Math.ceil(signW);
      sc.height = Math.ceil(signH);
      this.signSurface = { canvas: sc, ctx: sc.getContext('2d'), w: signW, h: signH, messes: [], nextMessId: 1, hasSplats: false };
      this.sharedSign = false;
    }

    // Persistent splatter canvas in door/gate-local world coordinates (sticky blood on swinging entry!)
    this.doorW = opts.doorW ?? 82;
    this.doorH = opts.doorH ?? 96;
    this.doorShape = opts.doorShape ?? 'arch';
    this.doorScale = 2;
    this.doorCanvas = document.createElement('canvas');
    this.doorCanvas.width = Math.ceil(this.doorW * this.doorScale);
    this.doorCanvas.height = Math.ceil(this.doorH * this.doorScale);
    this.doorCtx = this.doorCanvas.getContext('2d');
    this.doorCtx.scale(this.doorScale, this.doorScale);

    // Dirty flags so completely clean offscreen surfaces skip expensive affine drawImage/clip passes!
    this.hasFloorSplats = false;
    this.hasWallLeftSplats = false;
    this.hasWallRightSplats = false;
    this.hasDoorSplats = false;

    this.particles = [];
    this.drips = [];
    this.popups = [];
    this.messes = [];
    this.nextMessId = 1;
    this.screenShake = 0;
  }

  get signCanvas() {
    return this.signSurface.canvas;
  }

  get signCtx() {
    return this.signSurface.ctx;
  }

  get signMesses() {
    return this.signSurface.messes;
  }

  resize(newW, newH, signW = this.signW, signH = this.signH) {
    this.worldW = newW;
    this.worldH = newH;
    this.signW = signW;
    this.signH = signH;

    const sw = Math.ceil(signW);
    const sh = Math.ceil(signH);
    if (sw !== this.signSurface.canvas.width || sh !== this.signSurface.canvas.height) {
      const oldSign = this.signSurface.canvas;
      const nextSign = document.createElement('canvas');
      nextSign.width = sw;
      nextSign.height = sh;
      nextSign.getContext('2d').drawImage(oldSign, 0, 0, sw, sh);
      this.signSurface.canvas = nextSign;
      this.signSurface.ctx = nextSign.getContext('2d');
      this.signSurface.w = signW;
      this.signSurface.h = signH;
    }
  }

  clearAll() {
    this.floorCtx.clearRect(0, 0, this.roomW, this.roomD);
    this.wallLeftCtx.clearRect(0, 0, this.roomD, this.wallH);
    this.wallRightCtx.clearRect(0, 0, this.roomW, this.wallH);
    this.signCtx.clearRect(0, 0, this.signCanvas.width, this.signCanvas.height);
    this.doorCtx.clearRect(0, 0, this.doorW, this.doorH);
    this.hasFloorSplats = false;
    this.hasWallLeftSplats = false;
    this.hasWallRightSplats = false;
    this.hasDoorSplats = false;
    this.signSurface.hasSplats = false;
    this.particles.length = 0;
    this.drips.length = 0;
    this.popups.length = 0;
    this.messes.length = 0;
    this.signSurface.messes.length = 0;
    this.screenShake = 0;
  }

  // Record/cluster blood splatters on the shared countdown sign so Sign-Cleaning Penguins can scrub them!
  _recordSignMess(x, y, radius = 14) {
    const messes = this.signSurface.messes;
    const mergeDist = 56;
    for (const m of messes) {
      if (Math.hypot(m.x - x, m.y - y) < mergeDist) {
        m.x = m.x * 0.7 + x * 0.3;
        m.y = m.y * 0.7 + y * 0.3;
        m.radius = Math.min(48, Math.max(m.radius, radius) + 3.0);
        m.cleaned = Math.max(0, m.cleaned - 0.25);
        return;
      }
    }
    if (messes.length >= 10) {
      let nearest = messes[0];
      let bestD = Infinity;
      for (const m of messes) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < bestD) { bestD = d; nearest = m; }
      }
      nearest.radius = Math.min(54, nearest.radius + 5);
      nearest.cleaned = 0;
      return;
    }
    messes.push({
      id: this.signSurface.nextMessId++,
      target: 'sign',
      x,
      y,
      radius: Math.max(16, Math.min(44, radius * 1.4)),
      cleaned: 0,
    });
  }

  // Gradually scrub a tracked blood stain off the shared countdown sign (used by Sign-Cleaning Penguins!)
  scrubSignMess(messId, stepAmount = 0.28) {
    const messes = this.signSurface.messes;
    const idx = messes.findIndex((m) => m.id === messId);
    if (idx === -1) return true;
    const m = messes[idx];
    m.cleaned = Math.min(1, m.cleaned + stepAmount);

    const ctx = this.signCtx;
    const wipeR = Math.max(46, m.radius * (2.2 + m.cleaned * 0.9));
    const ox = m.x + rand(-8, 8);
    const oy = m.y + rand(-8, 8);

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(ox, oy, wipeR * 0.22, ox, oy, wipeR);
    grad.addColorStop(0, m.cleaned >= 0.95 ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0.74)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ox, oy, wipeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      if (d.target === 'sign' && Math.hypot(d.x - m.x, d.y - m.y) < wipeR) {
        this.drips.splice(i, 1);
      }
    }

    if (m.cleaned >= 1) {
      messes.splice(idx, 1);
      if (messes.length === 0) {
        this.signCtx.clearRect(0, 0, this.signCanvas.width, this.signCanvas.height);
        this.signSurface.hasSplats = false;
        for (let i = this.drips.length - 1; i >= 0; i--) {
          if (this.drips[i].target === 'sign') this.drips.splice(i, 1);
        }
      }
      return true;
    }
    return false;
  }

  // Record/cluster a persistent blood or scorch mess so calm elves can walk over and mop it up!
  _recordMess(target, x, y, radius = 14) {
    const mergeDist = target === 'floor' ? 115 : 95;
    for (const m of this.messes) {
      if (m.target === target && Math.hypot(m.x - x, m.y - y) < mergeDist) {
        m.x = m.x * 0.72 + x * 0.28;
        m.y = m.y * 0.72 + y * 0.28;
        m.radius = Math.min(58, Math.max(m.radius, radius) + 3.5);
        m.cleaned = Math.max(0, m.cleaned - 0.2);
        return;
      }
    }
    if (this.messes.length >= 12) {
      // Merge into nearest existing mess on same target if already crowded
      let nearest = null;
      let bestD = Infinity;
      for (const m of this.messes) {
        if (m.target !== target) continue;
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < bestD) { bestD = d; nearest = m; }
      }
      if (nearest) {
        nearest.radius = Math.min(64, nearest.radius + 5);
        nearest.cleaned = 0;
        return;
      }
    }
    this.messes.push({
      id: this.nextMessId++,
      target,
      x,
      y,
      radius: Math.max(18, Math.min(54, radius * 1.5)),
      cleaned: 0,
    });
  }

  // Gradually scrub a tracked mess away using soft destination-out strokes!
  scrubMess(messId, stepAmount = 0.36) {
    const idx = this.messes.findIndex((m) => m.id === messId);
    if (idx === -1) return true;
    const m = this.messes[idx];
    m.cleaned = Math.min(1, m.cleaned + stepAmount);

    const ctx = m.target === 'floor'
      ? this.floorCtx
      : m.target === 'wallLeft'
        ? this.wallLeftCtx
        : m.target === 'wallRight'
          ? this.wallRightCtx
          : m.target === 'door'
            ? this.doorCtx
            : this.signCtx;

    const wipeR = Math.max(66, m.radius * (2.6 + m.cleaned * 1.0));
    const ox = m.x + rand(-10, 10);
    const oy = m.y + rand(-10, 10);

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(ox, oy, wipeR * 0.22, ox, oy, wipeR);
    grad.addColorStop(0, m.cleaned >= 0.95 ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ox, oy, wipeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Also clear any active drips near this scrubbed spot
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      if (d.target === m.target && Math.hypot(d.x - m.x, d.y - m.y) < wipeR) {
        this.drips.splice(i, 1);
      }
    }

    if (m.cleaned >= 1) {
      const target = m.target;
      this.messes.splice(idx, 1);
      // If that was the last tracked mess on this surface, do a sparkling finish pass so zero stray specks remain!
      if (!this.messes.some((other) => other.target === target)) {
        if (target === 'floor') {
          this.floorCtx.clearRect(0, 0, this.roomW, this.roomD);
          this.hasFloorSplats = false;
        } else if (target === 'wallLeft') {
          this.wallLeftCtx.clearRect(0, 0, this.roomD, this.wallH);
          this.hasWallLeftSplats = false;
        } else if (target === 'wallRight') {
          this.wallRightCtx.clearRect(0, 0, this.roomW, this.wallH);
          this.hasWallRightSplats = false;
        } else if (target === 'door') {
          this.doorCtx.clearRect(0, 0, this.doorW, this.doorH);
          this.hasDoorSplats = false;
        } else if (target === 'sign') {
          this.signCtx.clearRect(0, 0, this.signCanvas.width, this.signCanvas.height);
          this.signSurface.hasSplats = false;
        }
        for (let i = this.drips.length - 1; i >= 0; i--) {
          if (this.drips[i].target === target) this.drips.splice(i, 1);
        }
      }
      return true;
    }
    return false;
  }

  shake(amount) {
    this.screenShake = Math.min(18, Math.max(this.screenShake, amount));
  }

  addShake(amount) {
    this.screenShake = Math.min(18, this.screenShake + amount);
  }

  // Organic cartoon splat blob on a 2D context (supports isometric squashY for floor splats!)
  _drawSplat(ctx, x, y, radius, vx = 0, vy = 0, alpha = 0.92, squashY = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pick(BLOOD_PALETTE);

    const spd = Math.hypot(vx, vy);
    const angle = spd > 10 ? Math.atan2(vy, vx) : rand(0, Math.PI * 2);
    const stretch = Math.min(2.1, 1 + spd * 0.0012);

    ctx.translate(x, y);
    if (squashY !== 1) ctx.scale(1, squashY);
    ctx.rotate(angle);

    ctx.beginPath();
    const lobes = 7 + Math.floor(Math.random() * 5);
    for (let i = 0; i <= lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const r = radius * rand(0.68, 1.28);
      const px = Math.cos(a) * r * stretch;
      const py = (Math.sin(a) * r) / Math.sqrt(stretch);
      if (i === 0) ctx.moveTo(px, py);
      else {
        const midA = a - Math.PI / lobes;
        const midR = radius * rand(0.55, 1.35);
        ctx.quadraticCurveTo(
          Math.cos(midA) * midR * stretch,
          (Math.sin(midA) * midR) / Math.sqrt(stretch),
          px,
          py
        );
      }
    }
    ctx.closePath();
    ctx.fill();

    // Satellite droplets
    const sats = 2 + Math.floor(radius * 0.22);
    for (let i = 0; i < sats; i++) {
      const a = rand(-Math.PI, Math.PI);
      const dist = radius * rand(1.15, 2.35);
      const sr = rand(1.1, Math.max(1.8, radius * 0.28));
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(a) * dist * (stretch * 0.85),
        Math.sin(a) * dist,
        sr * 1.15,
        sr * 0.85,
        a,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    if (radius > 5) {
      ctx.fillStyle = 'rgba(255, 165, 165, 0.30)';
      ctx.beginPath();
      ctx.ellipse(-radius * 0.25, -radius * 0.22, radius * 0.25, radius * 0.12, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _doorTopZ(door, u) {
    const w = door.x1 - door.x0;
    if (u < 0 || u > w) return -1;
    if (this.doorShape === 'rect' || door.shape === 'rect') return door.h;
    const archStartZ = door.h - w * 0.48;
    const c = (2 * u) / w - 1;
    return archStartZ + (door.h - archStartZ) * Math.sqrt(Math.max(0, 1 - c * c));
  }

  _isInsideDoorArch(door, rx, rz) {
    const u = rx - door.x0;
    const topZ = this._doorTopZ(door, u);
    return topZ >= 0 && rz >= 0 && rz <= topZ;
  }

  _traceDoorArchOnWallRight(ctx, door) {
    const { x0, x1, h } = door;
    const wh = this.wallH;
    if (this.doorShape === 'rect' || door.shape === 'rect') {
      ctx.moveTo(x0, wh);
      ctx.lineTo(x0, wh - h);
      ctx.lineTo(x1, wh - h);
      ctx.lineTo(x1, wh);
      ctx.closePath();
      return;
    }
    const w = x1 - x0;
    const archStartZ = h - w * 0.48;
    ctx.moveTo(x0, wh);
    ctx.lineTo(x0, wh - archStartZ);
    const steps = 12;
    for (let i = 1; i < steps; i++) {
      const a = Math.PI * (1 - i / steps);
      const rx = x0 + w * (0.5 + 0.5 * Math.cos(a));
      const rz = archStartZ + (h - archStartZ) * Math.sin(a);
      ctx.lineTo(rx, wh - rz);
    }
    ctx.lineTo(x1, wh - archStartZ);
    ctx.lineTo(x1, wh);
    ctx.closePath();
  }

  _traceDoorArchLocal(ctx) {
    const w = this.doorW;
    const h = this.doorH;
    if (this.doorShape === 'rect') {
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      return;
    }
    const archStartZ = h - w * 0.48;
    const archStartDv = h - archStartZ;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, archStartDv);
    const steps = 12;
    for (let i = 1; i < steps; i++) {
      const a = Math.PI * (1 - i / steps);
      const u = w * (0.5 + 0.5 * Math.cos(a));
      const z = archStartZ + (h - archStartZ) * Math.sin(a);
      ctx.lineTo(u, h - z);
    }
    ctx.lineTo(w, archStartDv);
    ctx.lineTo(w, h);
    ctx.closePath();
  }

  // Splat sticky blood directly onto the arched elf door in door-local coordinates (u, dv)
  splatDoor(u, dv, radius, vx = 0, vy = 0, spawnDrip = true) {
    this.hasDoorSplats = true;
    const ctx = this.doorCtx;
    ctx.save();
    this._traceDoorArchLocal(ctx);
    ctx.clip();
    this._drawSplat(ctx, u, dv, radius, vx, vy, 0.93, 1.0);
    ctx.restore();
    this._recordMess('door', u, dv, radius);

    if (spawnDrip && radius > 5 && this.drips.length < 110) {
      const count = radius > 11 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        this.drips.push({
          target: 'door',
          x: u + rand(-radius * 0.45, radius * 0.45),
          y: dv + rand(0, radius * 0.3),
          maxY: this.doorH - 1,
          r: rand(1.4, Math.min(3.2, radius * 0.24)),
          speed: rand(10, 26),
          life: rand(1.1, 3.8),
          color: pick(BLOOD_PALETTE),
        });
      }
    }
  }

  // Splat flat onto the room-local floorboards (automatically isometric-projected at any viewport size!)
  splatFloor(iso, rx, ry, radius, svx = 0, svy = 0) {
    this.hasFloorSplats = true;
    const ix = Math.max(0.1, iso.isoX);
    const iy = Math.max(0.1, iso.isoY);
    const fvx = 0.5 * (svx / ix + svy / iy);
    const fvy = 0.5 * (svy / iy - svx / ix);
    this._drawSplat(this.floorCtx, rx, ry, radius * 1.15, fvx, fvy, 0.90, 1.0);
    this._recordMess('floor', rx, ry, radius);
  }

  // Splat onto either back wall in room-local wall coordinates (locked to timber planks across resizes!).
  // Automatically routes blood on the elf chute door onto doorCanvas and masks the doorway opening
  // out of wallRightCanvas so blood sticks to the swinging door instead of floating over the open hole!
  splatWall(iso, rx, ry, rz, radius, svx = 0, svy = 0, spawnDrip = true, door = null, doorOpen = 0) {
    const isBackRight = ry <= 4;
    const wh = this.wallH;
    const dv = wh - rz;

    if (!isBackRight) {
      // Back-Left wall (x = 0, coords (ry, wallH - rz))
      this.hasWallLeftSplats = true;
      this._drawSplat(this.wallLeftCtx, ry, dv, radius * 1.05, svx, svy, 0.92, 1.0);
      this._recordMess('wallLeft', ry, dv, radius);
      if (spawnDrip && radius > 5 && this.drips.length < 110) {
        const count = radius > 11 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          this.drips.push({
            target: 'wallLeft',
            x: ry + rand(-radius * 0.5, radius * 0.5),
            y: dv + rand(0, radius * 0.35),
            maxY: wh - 1,
            r: rand(1.6, Math.min(3.8, radius * 0.26)),
            speed: rand(12, 32),
            life: rand(1.2, 4.2),
            color: pick(BLOOD_PALETTE),
          });
        }
      }
      return;
    }

    // Back-Right wall (y = 0, coords (rx, wallH - rz))
    let insideArch = false;
    let nearDoor = false;

    if (door) {
      const w = door.x1 - door.x0;
      const u = rx - door.x0;
      const doorDv = door.h - rz;
      const pad = radius * 2.5 + 4;
      nearDoor = u >= -pad && u <= w + pad && rz >= -pad && rz <= door.h + pad;
      insideArch = this._isInsideDoorArch(door, rx, rz);

      // Stamp onto the door leaf itself whenever the door is closed (or nearly closed)
      if (nearDoor && doorOpen < 0.18) {
        this.splatDoor(u, doorDv, radius * 1.05, svx, svy, spawnDrip && insideArch);
      }
    }

    if (nearDoor && door) {
      // Paint onto the surrounding wall while clipping OUT the doorway arch opening!
      this.hasWallRightSplats = true;
      const ctx = this.wallRightCtx;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.roomW, wh);
      this._traceDoorArchOnWallRight(ctx, door);
      ctx.clip('evenodd');
      this._drawSplat(ctx, rx, dv, radius * 1.05, svx, svy, 0.92, 1.0);
      ctx.restore();
      if (!insideArch) this._recordMess('wallRight', rx, dv, radius);
    } else {
      this.hasWallRightSplats = true;
      this._drawSplat(this.wallRightCtx, rx, dv, radius * 1.05, svx, svy, 0.92, 1.0);
      this._recordMess('wallRight', rx, dv, radius);
    }

    if (spawnDrip && !insideArch && radius > 5 && this.drips.length < 110) {
      const count = radius > 11 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const dripRx = rx + rand(-radius * 0.5, radius * 0.5);
        let maxY = wh - 1;
        if (door) {
          const topZ = this._doorTopZ(door, dripRx - door.x0);
          if (topZ >= 0) {
            if (rz <= topZ) continue; // drip would start inside the doorway opening
            maxY = Math.min(maxY, wh - topZ - 1);
          }
        }
        this.drips.push({
          target: 'wallRight',
          x: dripRx,
          y: dv + rand(0, radius * 0.35),
          maxY,
          r: rand(1.6, Math.min(3.8, radius * 0.26)),
          speed: rand(12, 32),
          life: rand(1.2, 4.2),
          color: pick(BLOOD_PALETTE),
        });
      }
    }
  }

  splatSign(localX, localY, radius, vx = 0, vy = 0) {
    this.signSurface.hasSplats = true;
    const cx = localX + this.signW * 0.5;
    const cy = localY + this.signH * 0.5;
    this._drawSplat(this.signCtx, cx, cy, radius, vx, vy, 0.94, 1.0);
    this._recordSignMess(cx, cy, radius);
    if (radius > 5 && this.drips.length < 110) {
      this.drips.push({
        target: 'sign',
        x: cx + rand(-radius * 0.4, radius * 0.4),
        y: cy + rand(0, radius * 0.3),
        maxY: this.signH - 2,
        r: rand(1.6, 3.4),
        speed: rand(10, 26),
        life: rand(1.0, 3.6),
        color: pick(BLOOD_PALETTE),
      });
    }
  }

  smearFloor(iso, rx1, ry1, rx2, ry2, width = 7, alpha = 0.42) {
    this.hasFloorSplats = true;
    const ctx = this.floorCtx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = pick(BLOOD_PALETTE);
    ctx.lineWidth = width * 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rx1, ry1);
    ctx.lineTo(rx2, ry2);
    ctx.stroke();
    ctx.restore();
    this._recordMess('floor', (rx1 + rx2) * 0.5, (ry1 + ry2) * 0.5, width + 4);
  }

  scorchFloor(iso, rx, ry, radius) {
    this.hasFloorSplats = true;
    const ctx = this.floorCtx;
    const r = radius * 1.15;
    ctx.save();
    ctx.translate(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    grad.addColorStop(0, 'rgba(28, 18, 14, 0.52)');
    grad.addColorStop(0.6, 'rgba(38, 24, 18, 0.24)');
    grad.addColorStop(1, 'rgba(38, 24, 18, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this._recordMess('floor', rx, ry, radius);
  }

  poolFloor(iso, rx, ry, radius) {
    this.hasFloorSplats = true;
    const ctx = this.floorCtx;
    const r = radius * 1.15;
    ctx.save();
    ctx.fillStyle = '#a80c13';
    ctx.globalAlpha = 0.40;
    ctx.beginPath();
    ctx.arc(rx, ry, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this._recordMess('floor', rx, ry, radius);
  }

  // Colored bakery splatter (frosting, cocoa, flour smudges) on the tiled floor (elves mop it up too!)
  splatCustomFloor(iso, rx, ry, radius, color, alpha = 0.85) {
    this.hasFloorSplats = true;
    const ctx = this.floorCtx;
    const r = radius * 1.15;
    ctx.save();
    ctx.translate(rx, ry);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      const a = rand(0, Math.PI * 2);
      const d = rand(r * 0.7, r * 1.55);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, rand(r * 0.22, r * 0.48), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    this._recordMess('floor', rx, ry, radius);
  }

  // 3D isometric burst of flying cartoon blood droplets
  burstBlood3D(rx, ry, rz, count = 16, baseVx = 0, baseVy = 0, baseVz = 160, spread = 320, sizeScale = 1) {
    const cap = 520;
    const n = Math.min(count, Math.max(0, cap - this.particles.length));
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const elev = rand(-0.3, 0.9);
      const spd = rand(0.25, 1.0) * spread;
      this.particles.push({
        type: 'blood',
        x: rx + rand(-4, 4),
        y: ry + rand(-4, 4),
        z: Math.max(2, rz + rand(-4, 4)),
        vx: baseVx + Math.cos(a) * Math.cos(elev) * spd,
        vy: baseVy + Math.sin(a) * Math.cos(elev) * spd,
        vz: baseVz + Math.sin(elev) * spd + rand(30, 140),
        r: rand(2.2, 5.4) * sizeScale,
        life: rand(0.55, 1.5),
        maxLife: 1.5,
        color: pick(BLOOD_PALETTE),
        gravity: 1650,
      });
    }
  }

  // 3D directional arterial spray
  sprayBlood3D(rx, ry, rz, dx, dy, dz, count = 8, speed = 360) {
    const cap = 520;
    const n = Math.min(count, Math.max(0, cap - this.particles.length));
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    for (let i = 0; i < n; i++) {
      const spd = speed * rand(0.42, 1.2);
      this.particles.push({
        type: 'blood',
        x: rx,
        y: ry,
        z: Math.max(2, rz),
        vx: (ux + rand(-0.45, 0.45)) * spd,
        vy: (uy + rand(-0.45, 0.45)) * spd,
        vz: (uz + rand(0.1, 0.65)) * spd,
        r: rand(2.0, 4.8),
        life: rand(0.5, 1.3),
        maxLife: 1.3,
        color: pick(BLOOD_PALETTE),
        gravity: 1700,
      });
    }
  }

  burstSparks3D(rx, ry, rz, count = 12) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(140, 440);
      this.particles.push({
        type: 'spark',
        x: rx,
        y: ry,
        z: rz,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(160, 460),
        r: rand(2, 3.8),
        life: rand(0.18, 0.46),
        maxLife: 0.46,
        color: pick(SPARK_PALETTE),
        gravity: 900,
      });
    }
  }

  burstElectric3D(rx, ry, rz, count = 14) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(110, 380);
      this.particles.push({
        type: 'spark',
        x: rx + rand(-10, 10),
        y: ry + rand(-10, 10),
        z: Math.max(4, rz + rand(-10, 14)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(80, 360),
        r: rand(2.2, 4.0),
        life: rand(0.14, 0.36),
        maxLife: 0.36,
        color: pick(ELECTRIC_PALETTE),
        gravity: 520,
      });
    }
  }

  burstGlass3D(rx, ry, rz, dirX = 0, dirY = 0, count = 26) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const outward = Math.random() < 0.72 ? 1 : -0.35;
      const spd = rand(140, 460);
      const isWood = i < 4;
      this.particles.push({
        type: 'glass',
        x: rx + rand(-14, 14),
        y: ry + rand(-14, 14),
        z: rz + rand(-24, 24),
        vx: dirX * spd * outward + rand(-140, 140),
        vy: dirY * spd * outward + rand(-140, 140),
        vz: rand(40, 290),
        r: isWood ? rand(4.5, 7.5) : rand(4.0, 9.5),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-14, 14),
        life: rand(0.65, 1.45),
        maxLife: 1.45,
        color: isWood ? '#7c431f' : pick(GLASS_PALETTE),
        isWood,
        gravity: 1350,
      });
    }
  }

  // Sparkling frosty icicle shards when skewered or struck!
  burstIce3D(rx, ry, rz, count = 16) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(80, 290);
      this.particles.push({
        type: 'glass',
        x: rx + rand(-10, 10),
        y: ry + rand(-10, 10),
        z: Math.max(4, rz + rand(-12, 12)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(40, 240),
        r: rand(3.5, 8.2),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-15, 15),
        life: rand(0.55, 1.25),
        maxLife: 1.25,
        color: pick(ICE_PALETTE),
        isWood: false,
        gravity: 1450,
      });
    }
  }

  // Splashy cartoon water droplets when an elf or reindeer plops into the watering trough!
  burstWater3D(rx, ry, rz, count = 24) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(55, 220);
      this.particles.push({
        type: 'water',
        x: rx + rand(-18, 18),
        y: ry + rand(-12, 12),
        z: Math.max(8, rz + rand(-2, 10)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(130, 340),
        r: rand(2.6, 5.8),
        life: rand(0.45, 0.95),
        maxLife: 0.95,
        color: pick(WATER_PALETTE),
        gravity: 1350,
      });
    }
  }

  // Golden hay & straw stalks flying out of stable hay bays!
  burstStraw3D(rx, ry, rz, count = 18) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(65, 250);
      this.particles.push({
        type: 'straw',
        x: rx + rand(-16, 16),
        y: ry + rand(-16, 16),
        z: Math.max(4, rz + rand(-4, 14)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(90, 270),
        r: rand(5.5, 10.5),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-11, 11),
        life: rand(0.65, 1.35),
        maxLife: 1.35,
        color: pick(STRAW_PALETTE),
        gravity: 680,
      });
    }
  }

  // Crunchy gingerbread cookie crumbs & icing chunks!
  burstCrumbs3D(rx, ry, rz, count = 18, baseVx = 0, baseVy = 0, baseVz = 140) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(70, 290);
      this.particles.push({
        type: 'crumb',
        x: rx + rand(-8, 8),
        y: ry + rand(-8, 8),
        z: Math.max(4, rz + rand(-6, 10)),
        vx: baseVx + Math.cos(a) * spd,
        vy: baseVy + Math.sin(a) * spd,
        vz: baseVz + rand(60, 240),
        r: rand(2.4, 5.2),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-14, 14),
        life: rand(0.35, 0.72),
        maxLife: 0.72,
        color: pick(CRUMB_PALETTE),
        gravity: 1450,
      });
    }
  }

  // Whipped frosting dollops flying from the stand mixer or piping bags!
  burstFrosting3D(rx, ry, rz, count = 16, baseVx = 0, baseVy = 0, baseVz = 160) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(80, 320);
      this.particles.push({
        type: 'frosting',
        x: rx + rand(-10, 10),
        y: ry + rand(-10, 10),
        z: Math.max(6, rz + rand(-4, 10)),
        vx: baseVx + Math.cos(a) * spd,
        vy: baseVy + Math.sin(a) * spd,
        vz: baseVz + rand(70, 240),
        r: rand(3.0, 6.0),
        life: rand(0.5, 1.15),
        maxLife: 1.15,
        color: pick(FROSTING_PALETTE),
        gravity: 1380,
      });
    }
  }

  // Hot cocoa splash droplets + tumbling mini marshmallows!
  burstCocoa3D(rx, ry, rz, count = 24) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(55, 230);
      const isMarshmallow = i < 4;
      this.particles.push({
        type: isMarshmallow ? 'marshmallow' : 'water',
        x: rx + rand(-18, 18),
        y: ry + rand(-18, 18),
        z: Math.max(10, rz + rand(-2, 10)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(140, 340),
        r: isMarshmallow ? rand(4.5, 6.2) : rand(2.6, 5.6),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-10, 10),
        life: rand(0.48, 1.05),
        maxLife: 1.05,
        color: isMarshmallow ? '#fffaf2' : pick(COCOA_PALETTE),
        gravity: 1350,
      });
    }
  }

  // Poofy white flour cloud puff (dough sheeter & flour sack!)
  burstFlour3D(rx, ry, rz, count = 20) {
    for (let i = 0; i < count && this.particles.length < 560; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(45, 210);
      this.particles.push({
        type: 'flour',
        x: rx + rand(-14, 14),
        y: ry + rand(-14, 14),
        z: Math.max(4, rz + rand(-2, 12)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(55, 195),
        r: rand(5.5, 12.5),
        life: rand(0.5, 1.1),
        maxLife: 1.1,
        color: pick(FLOUR_PALETTE),
        gravity: 240,
      });
    }
  }

  emitFlame3D(rx, ry, rz, count = 2) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      this.particles.push({
        type: 'fire',
        x: rx + rand(-8, 8),
        y: ry + rand(-8, 8),
        z: Math.max(2, rz + rand(-4, 6)),
        vx: rand(-30, 30),
        vy: rand(-30, 30),
        vz: rand(70, 155),
        r: rand(5, 11),
        life: rand(0.28, 0.6),
        maxLife: 0.6,
        color: pick(FIRE_PALETTE),
        gravity: -160,
      });
    }
  }

  emitSmoke3D(rx, ry, rz, count = 1) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      this.particles.push({
        type: 'smoke',
        x: rx + rand(-6, 6),
        y: ry + rand(-6, 6),
        z: rz + rand(2, 10),
        vx: rand(-20, 20),
        vy: rand(-20, 20),
        vz: rand(45, 95),
        r: rand(6, 13),
        life: rand(0.55, 1.15),
        maxLife: 1.15,
        color: '#3a302b',
        gravity: -40,
      });
    }
  }

  emitDust3D(rx, ry, rz, count = 6, color = '#e8d4b0') {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(40, 130);
      this.particles.push({
        type: 'smoke',
        x: rx,
        y: ry,
        z: rz,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(20, 80),
        r: rand(4, 8),
        life: rand(0.3, 0.6),
        maxLife: 0.6,
        color,
        gravity: 90,
      });
    }
  }

  // Cheerful wood chips / sawdust puffs when elves saw planks or hammer toys!
  emitSawdust3D(rx, ry, rz, count = 5) {
    const woodCols = ['#f3d29b', '#e2b26e', '#c98e49', '#fff0cf'];
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(45, 165);
      this.particles.push({
        type: 'craft',
        x: rx + rand(-6, 6),
        y: ry + rand(-6, 6),
        z: Math.max(4, rz + rand(-3, 5)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(70, 210),
        r: rand(2.0, 3.6),
        life: rand(0.28, 0.58),
        maxLife: 0.58,
        color: pick(woodCols),
        gravity: 880,
      });
    }
  }

  // Tiny festive paint flecks or magical craft glints while painting / wrapping / hammering toys!
  emitCraftSparkle3D(rx, ry, rz, color = '#ffe066', count = 4) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(28, 105);
      this.particles.push({
        type: 'craft',
        x: rx + rand(-8, 8),
        y: ry + rand(-8, 8),
        z: Math.max(4, rz + rand(-4, 8)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(55, 145),
        r: rand(2.0, 3.4),
        life: rand(0.26, 0.52),
        maxLife: 0.52,
        color,
        gravity: 420,
      });
    }
  }

  // Cheerful iridescent soap bubbles floating up while elves mop up the workshop!
  // Tumbling black & white penguin feathers on impacts/tears
  burstFeathers3D(rx, ry, rz, count = 8, baseVx = 0, baseVy = 0, baseVz = 140) {
    const cols = ['#242f3d', '#334254', '#fffdf6', '#eef4fa'];
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(40, 185);
      this.particles.push({
        type: 'feather',
        x: rx + rand(-8, 8),
        y: ry + rand(-8, 8),
        z: Math.max(4, rz + rand(-4, 8)),
        vx: baseVx * 0.45 + Math.cos(a) * spd,
        vy: baseVy * 0.45 + Math.sin(a) * spd,
        vz: baseVz + rand(20, 140),
        r: rand(3.5, 5.6),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-10, 10),
        life: rand(0.55, 1.15),
        maxLife: 1.15,
        color: pick(cols),
        gravity: 340,
      });
    }
  }

  emitSoapBubbles3D(rx, ry, rz, count = 4) {
    const cols = ['#dff7ff', '#b8eeff', '#ffffff', '#c8f4ff'];
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(18, 65);
      this.particles.push({
        type: 'bubble',
        x: rx + rand(-14, 14),
        y: ry + rand(-14, 14),
        z: Math.max(4, rz + rand(0, 12)),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: rand(35, 85),
        r: rand(3.2, 6.2),
        life: rand(0.55, 1.15),
        maxLife: 1.15,
        color: pick(cols),
        gravity: -25,
      });
    }
  }

  // Comic onomatopoeia caption ("SPLAT!", "CRUNCH!", "BZZZT!", "POP!", "RIP!")
  addImpactPopup(sx, sy, text, color = '#ff3b30') {
    if (this.popups.length > 26) this.popups.shift();
    this.popups.push({
      kind: 'impact',
      x: sx,
      y: sy,
      text,
      color,
      vy: -62,
      rot: rand(-0.24, 0.24),
      age: 0,
      life: 0.88,
      maxLife: 0.88,
    });
  }

  // Cute speech bubble ("EEK!", "SANTA?!", "♪", "HR!!") — tracks 3D anchor point (elf.head)!
  addSpeechPopup(sx, sy, text, isPanic = false, anchor3D = null, offsetY = -42) {
    if (anchor3D) {
      for (let i = this.popups.length - 1; i >= 0; i--) {
        if (this.popups[i].kind === 'speech' && this.popups[i].anchor3D === anchor3D) {
          this.popups.splice(i, 1);
        }
      }
    }
    if (this.popups.length > 26) this.popups.shift();
    this.popups.push({
      kind: 'speech',
      x: sx,
      y: sy,
      anchor3D,
      offsetY,
      text,
      isPanic,
      vy: isPanic ? -38 : -22,
      rot: rand(-0.06, 0.06),
      age: 0,
      life: isPanic ? 1.25 : 1.55,
      maxLife: isPanic ? 1.25 : 1.55,
    });
  }

  update(dt, iso, sign, door = null, doorOpen = 0, openAngle = 0, windows = null) {
    if (this.screenShake > 0.05) {
      this.screenShake *= Math.pow(0.002, dt);
    } else {
      this.screenShake = 0;
    }

    // Dripping blood streaks on walls, swinging sign, and swinging elf door
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      d.life -= dt;
      d.y += d.speed * dt;
      d.r = Math.max(0.7, d.r - dt * 0.25);

      const ctx = d.target === 'sign'
        ? this.signCtx
        : d.target === 'door'
          ? this.doorCtx
          : d.target === 'wallLeft'
            ? this.wallLeftCtx
            : this.wallRightCtx;
      if (d.y < d.maxY && d.life > 0) {
        ctx.save();
        if (d.target === 'door') {
          this._traceDoorArchLocal(ctx);
          ctx.clip();
        }
        ctx.fillStyle = d.color;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        this.drips.splice(i, 1);
      }
    }

    const doorCos = Math.cos(openAngle);
    const doorSin = Math.sin(openAngle);
    const doorNx = -doorSin;
    const doorNy = doorCos;

    // Update 3D particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }

      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.type === 'blood') {
        const scr = isoToScreen(iso, p.x, p.y, p.z);
        // Splat onto swinging/ragdoll countdown sign if flying high (or anytime sign is pulled down low!)
        if (sign && (p.z > 100 || (sign.isLowOrDetached && sign.isLowOrDetached()))) {
          const local = sign.worldToLocal(scr.sx, scr.sy);
          if (Math.abs(local.x) < sign.w * 0.5 && Math.abs(local.y) < sign.h * 0.5 && Math.random() < 0.28) {
            this.splatSign(local.x, local.y, p.r * 1.15, p.vx * 0.3, -p.vz * 0.3);
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Splat onto the swung-out open elf door leaf in 3D!
        if (door && doorOpen > 0.12) {
          const dx = p.x - door.x0;
          const dy = p.y;
          const dist = dx * doorNx + dy * doorNy;
          const u = dx * doorCos + dy * doorSin;
          const w = door.x1 - door.x0;
          if (Math.abs(dist) < 5.5 && u >= 0 && u <= w && p.z >= 0 && p.z <= this._doorTopZ(door, u)) {
            if (p.vx * doorNx + p.vy * doorNy <= 40 && Math.random() < 0.82) {
              this.splatDoor(
                u,
                door.h - p.z,
                p.r * 1.15,
                (p.vx * doorCos + p.vy * doorSin) * 0.2,
                -p.vz * 0.2,
                true
              );
            }
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Back-Left wall (x <= 4)
        if (p.x <= 4 && p.x >= -6 && p.y >= 0 && p.y <= iso.roomD && p.z >= 0 && p.z <= iso.wallH) {
          const brokenLeft = windows && windows.some(
            (w) => w.broken && w.wall === 'left' && p.y >= w.a0 && p.y <= w.a1 && p.z >= w.z0 && p.z <= w.z1
          );
          if (!brokenLeft) {
            if (Math.random() < 0.78) {
              this.splatWall(iso, 2, p.y, p.z, p.r * 1.15, p.vy * 0.2, -p.vz * 0.2, true);
            }
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Back-Right wall (y <= 4)
        if (p.y <= 4 && p.y >= -6 && p.x >= 0 && p.x <= iso.roomW && p.z >= 0 && p.z <= iso.wallH) {
          const brokenRight = windows && windows.some(
            (w) => w.broken && w.wall === 'right' && p.x >= w.a0 && p.x <= w.a1 && p.z >= w.z0 && p.z <= w.z1
          );
          if (!brokenRight) {
            // If the elf door is swung open, blood hitting the open doorway flies into the dark chute!
            if (door && doorOpen > 0.12 && this._isInsideDoorArch(door, p.x, p.z)) {
              this.particles.splice(i, 1);
              continue;
            }
            if (Math.random() < 0.78) {
              this.splatWall(iso, p.x, 2, p.z, p.r * 1.15, p.vx * 0.2, -p.vz * 0.2, true, door, doorOpen);
            }
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Floor splat (z <= 0, only over the floorboards — over the void, droplets keep falling!)
        if (p.z <= 0 && p.x >= 0 && p.x <= iso.roomW && p.y >= 0 && p.y <= iso.roomD) {
          if (p.x >= 2 && p.x <= iso.roomW - 2 && p.y >= 2 && p.y <= iso.roomD - 2 && Math.random() < 0.78) {
            const svx = (p.vx - p.vy) * iso.isoX;
            const svy = (p.vx + p.vy) * iso.isoY;
            this.splatFloor(iso, p.x, p.y, p.r * 1.25, svx * 0.35, svy * 0.35);
          }
          this.particles.splice(i, 1);
          continue;
        }
      } else if (p.type === 'frosting') {
        if (p.z <= 0 && p.x >= 2 && p.x <= iso.roomW - 2 && p.y >= 2 && p.y <= iso.roomD - 2) {
          if (Math.random() < 0.65) {
            this.splatCustomFloor(iso, p.x, p.y, p.r * 1.15, p.color, 0.86);
          }
          this.particles.splice(i, 1);
          continue;
        }
      } else if (p.type === 'glass' || p.type === 'straw' || p.type === 'crumb' || p.type === 'marshmallow' || p.type === 'feather') {
        p.rot += p.vrot * dt;
        // Bounce shards / crumbs / flutter straw & feathers lightly off interior floorboards
        if (p.z <= 1 && p.x >= 0 && p.x <= iso.roomW && p.y >= 0 && p.y <= iso.roomD && p.vz < 0) {
          p.z = 1;
          p.vz = -p.vz * (p.type === 'straw' || p.type === 'feather' ? 0.16 : 0.32);
          p.vx *= 0.68;
          p.vy *= 0.68;
          p.vrot *= 0.6;
        }
      } else if (p.type === 'flour') {
        p.r += dt * 11;
        p.vx *= Math.pow(0.14, dt);
        p.vy *= Math.pow(0.14, dt);
      } else if (p.type === 'fire') {
        p.r *= Math.pow(0.12, dt);
        p.vx *= Math.pow(0.1, dt);
        p.vy *= Math.pow(0.1, dt);
      } else if (p.type === 'smoke') {
        p.r += dt * 10;
        p.vx *= Math.pow(0.16, dt);
        p.vy *= Math.pow(0.16, dt);
      }
    }

    // Update popups (anchored speech bubbles track 3D elf head!)
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.life -= dt;
      if (pop.anchor3D) {
        const scr = isoToScreen(iso, pop.anchor3D.x, pop.anchor3D.y, pop.anchor3D.z);
        pop.x = scr.sx;
        pop.y = Math.max(36, scr.sy + pop.offsetY - Math.min(8, pop.age * 5));
      } else {
        pop.y += pop.vy * dt;
        pop.vy *= Math.pow(0.03, dt);
      }
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
      }
    }
  }

  // Re-sync anchored speech bubbles after post-sim pose updates (e.g., sign-cleaning penguins)
  syncAnchoredPopups(iso) {
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.anchor3D) continue;
      const scr = isoToScreen(iso, pop.anchor3D.x, pop.anchor3D.y, pop.anchor3D.z);
      pop.x = scr.sx;
      pop.y = Math.max(36, scr.sy + pop.offsetY - Math.min(8, pop.age * 5));
    }
  }

  renderRoomSplatters(ctx, iso, windows = null) {
    // 1. Back-Left wall splatters (x = 0, broken windows masked out!)
    if (this.hasWallLeftSplats) {
      ctx.save();
      ctx.transform(-iso.isoX, iso.isoY, 0, 1, iso.originX, iso.originY - iso.wallH);
      let hasBrokenLeft = false;
      if (windows) {
        for (let i = 0; i < windows.length; i++) {
          if (windows[i].broken && windows[i].wall === 'left') { hasBrokenLeft = true; break; }
        }
      }
      if (hasBrokenLeft) {
        ctx.beginPath();
        ctx.rect(0, 0, this.roomD, this.wallH);
        for (const w of windows) {
          if (w.broken && w.wall === 'left') {
            ctx.rect(w.a0, this.wallH - w.z1, w.a1 - w.a0, w.z1 - w.z0);
          }
        }
        ctx.clip('evenodd');
      }
      ctx.drawImage(this.wallLeftCanvas, 0, 0, this.roomD, this.wallH);
      ctx.restore();
    }

    // 2. Back-Right wall splatters (y = 0, doorway arch & broken windows masked out!)
    if (this.hasWallRightSplats) {
      ctx.save();
      ctx.transform(iso.isoX, iso.isoY, 0, 1, iso.originX, iso.originY - iso.wallH);
      let hasBrokenRight = false;
      if (windows) {
        for (let i = 0; i < windows.length; i++) {
          if (windows[i].broken && windows[i].wall === 'right') { hasBrokenRight = true; break; }
        }
      }
      if (hasBrokenRight) {
        ctx.beginPath();
        ctx.rect(0, 0, this.roomW, this.wallH);
        for (const w of windows) {
          if (w.broken && w.wall === 'right') {
            ctx.rect(w.a0, this.wallH - w.z1, w.a1 - w.a0, w.z1 - w.z0);
          }
        }
        ctx.clip('evenodd');
      }
      ctx.drawImage(this.wallRightCanvas, 0, 0, this.roomW, this.wallH);
      ctx.restore();
    }

    // 3. Floorboard splatters, smears, puddles & scorch marks (z = 0)
    if (this.hasFloorSplats) {
      ctx.save();
      ctx.transform(iso.isoX, iso.isoY, -iso.isoX, iso.isoY, iso.originX, iso.originY);
      ctx.drawImage(this.floorCanvas, 0, 0, this.roomW, this.roomD);
      ctx.restore();
    }
  }

  renderParticles(ctx, iso, layer = 'all') {
    const len = this.particles.length;
    if (len === 0) return;

    const { originX, originY, isoX, isoY, roomW, roomD } = iso;
    ctx.save();
    for (let idx = 0; idx < len; idx++) {
      const p = this.particles[idx];
      if (layer !== 'all') {
        const behind = (p.x < -1 && p.y <= roomD + 4) || (p.y < -1 && p.x <= roomW + 4);
        if (layer === 'behind' && !behind) continue;
        if (layer === 'front' && behind) continue;
      }

      const alpha = Math.min(1, p.life / (p.maxLife * 0.35));
      const sx = originX + (p.x - p.y) * isoX;
      const sy = originY + (p.x + p.y) * isoY - p.z;
      const svx = (p.vx - p.vy) * isoX;
      const svy = (p.vx + p.vy) * isoY - p.vz;

      const type = p.type;
      ctx.globalAlpha = type === 'smoke' ? alpha * 0.48 : type === 'flour' ? alpha * 0.72 : alpha;

      if (type === 'blood' || type === 'water' || type === 'frosting') {
        const ang = Math.atan2(svy, svx);
        const spd = Math.hypot(svx, svy);
        const elong = Math.min(2.4, 1 + spd * 0.0022);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(sx, sy, p.r * elong, p.r * 0.78, ang, 0, Math.PI * 2);
        ctx.fill();
        if (type === 'frosting') {
          ctx.strokeStyle = 'rgba(42, 23, 16, 0.55)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      } else if (type === 'crumb') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-p.r * 0.8, -p.r * 0.6);
        ctx.lineTo(p.r * 0.85, -p.r * 0.4);
        ctx.lineTo(p.r * 0.65, p.r * 0.75);
        ctx.lineTo(-p.r * 0.7, p.r * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (type === 'marshmallow') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(-p.r * 0.8, -p.r * 0.65, p.r * 1.6, p.r * 1.3, 2.5);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (type === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.r;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - svx * 0.03, sy - svy * 0.03);
        ctx.stroke();
      } else if (type === 'glass') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        if (p.isWood) {
          ctx.rect(-p.r, -p.r * 0.25, p.r * 2, p.r * 0.5);
        } else {
          ctx.moveTo(0, -p.r);
          ctx.lineTo(p.r * 0.78, p.r * 0.65);
          ctx.lineTo(-p.r * 0.62, p.r * 0.45);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (type === 'straw') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(-p.r, -1.7, p.r * 2, 3.4, 1.5);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (type === 'feather') {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(sx, sy, p.r * 1.15, p.r * 0.48, p.rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (type === 'craft') {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.2, p.r), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (type === 'bubble') {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha * 0.65;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(1.8, p.r), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = Math.min(1, alpha * 0.9);
        ctx.strokeStyle = '#6ec8e8';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sx - p.r * 0.32, sy - p.r * 0.32, Math.max(0.8, p.r * 0.28), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.5, p.r), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  renderPopups(ctx) {
    for (const pop of this.popups) {
      const alpha = Math.min(1, pop.life / 0.25);
      const p = Math.min(1, pop.age / 0.14);
      const scale = p < 0.7 ? (p / 0.7) * 1.16 : 1.16 - ((p - 0.7) / 0.3) * 0.16;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.rotate(pop.rot);
      ctx.scale(scale, scale);

      if (pop.kind === 'impact') {
        ctx.font = '700 24px Fredoka, Comic Sans MS, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6.5;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#2a1710';
        ctx.strokeText(pop.text, 0, 0);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, 0, 0);
      } else {
        ctx.font = pop.isPanic
          ? '700 15px Fredoka, Comic Sans MS, sans-serif'
          : '600 15px "Patrick Hand", Comic Sans MS, cursive';
        const metrics = ctx.measureText(pop.text);
        const padX = 10;
        const bw = Math.max(32, metrics.width + padX * 2);
        const bh = 26;

        const minX = bw * 0.5 + 8;
        const maxX = Math.max(minX, this.worldW - bw * 0.5 - 8);
        const clampedX = Math.max(minX, Math.min(maxX, pop.x));
        const shiftX = clampedX - pop.x;
        const tailX = Math.max(-bw * 0.5 + 11, Math.min(bw * 0.5 - 11, -shiftX));

        ctx.translate(shiftX, 0);

        ctx.fillStyle = pop.isPanic ? '#fff7d6' : '#fffdf6';
        ctx.strokeStyle = '#2a1710';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 11);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tailX - 4.5, bh * 0.5 - 1);
        ctx.lineTo(tailX, bh * 0.5 + 8);
        ctx.lineTo(tailX + 4.5, bh * 0.5 - 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(tailX - 4, bh * 0.5 - 3, 8, 3);

        ctx.fillStyle = pop.isPanic ? '#c91b1b' : '#2a1710';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pop.text, 0, 1);
      }
      ctx.restore();
    }
  }
}
