// Shared BaseIsoScene for 2.5D Isometric North Pole dioramas:
// Responsive framing across desktop & mobile, starry backdrop, isometric polygon/box
// primitives, swinging Christmas countdown sign, incident counter plaque, and
// reusable 3D solid-box collision helpers.

import { getChristmasCountdown, pad2 } from '../countdown.js';
import { isoToScreen } from '../physics.js';

export const INK = '#2a1710';

function clampNum(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Track webfont readiness so cached text (countdown sign, door plaques, chalkboards)
// automatically refreshes once Fredoka / Patrick Hand finish loading.
let fontsGen = 0;
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => { fontsGen++; });
}

// Keep at most 2 full-resolution static room-shell caches alive globally (active + previous scene)
// so scene switching stays instant while VRAM stays tightly bounded.
const largeShellCacheLRU = [];
const MAX_LARGE_SHELL_CACHES = 2;

function touchLargeShellCache(scene) {
  const idx = largeShellCacheLRU.indexOf(scene);
  if (idx !== -1) largeShellCacheLRU.splice(idx, 1);
  largeShellCacheLRU.push(scene);
  while (largeShellCacheLRU.length > MAX_LARGE_SHELL_CACHES) {
    const oldest = largeShellCacheLRU.shift();
    if (oldest && oldest !== scene && oldest._shellCache) {
      oldest._shellCache.canvas.width = 1;
      oldest._shellCache.canvas.height = 1;
      oldest._shellCache = null;
    }
  }
}

// Shared offscreen cache for the countdown sign wooden plaque body (regenerated once per second)
const SIGN_CACHE_PAD = 18;
const sharedSignPlaque = {
  canvas: null,
  ctx: null,
  key: '',
};

// Shared full-resolution opaque backdrop gradient cache (1:1 integer blit = ~0.38ms vs 8.8ms!)
const sharedBackdrop = {
  canvas: null,
  ctx: null,
  key: '',
};

export class BaseIsoScene {
  constructor(meta = {}) {
    this.id = meta.id ?? 'base';
    this.name = meta.name ?? 'North Pole';
    this.shortName = meta.shortName ?? 'North Pole';
    this.plaqueTitle = meta.plaqueTitle ?? 'NORTH POLE INCIDENTS';
    this.hintText = meta.hintText ?? 'psst… you can pick them up';
    // What a tap on the door brings (also worded into the second hint)
    this.spawnLabel = meta.spawnLabel ?? 'More';
    this.doorHintText = meta.doorHintText ?? `psst… tap the door for ${this.spawnLabel.toLowerCase()}`;
    this.musicTheme = meta.musicTheme ?? 'workshop';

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

    this.doorOpen = 0;
    this.doorHold = 0;

    // Hidden-until-first-kill swinging incident counter plaque
    this.casualties = 0;
    this.plaqueDrop = 0;
    this.plaqueVel = 0;
    this.plaqueTilt = 0;
    this.plaqueTiltVel = 0;

    this.paperPattern = null;
    this._bgGradCanvas = null;
    this._bgGradKey = '';
    this._shellCache = null;
  }

  getEffectsConfig() {
    return { roomW: 520, roomD: 520, wallH: 212, doorW: 82, doorH: 96, doorShape: 'arch' };
  }

  get doorOpenVisual() {
    const t = this.doorOpen;
    return t * t * (3 - 2 * t);
  }

  getDoorOpenAngle() {
    return this.doorOpenVisual * 1.15;
  }

  triggerDoor(hold = 0.30) {
    this.doorHold = Math.max(this.doorHold, hold);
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

  computeBaseLayout(worldW, worldH, opts = {}) {
    const cx = worldW * 0.5;
    const counterOnly = Boolean(opts.counterOnly);
    const hudBottomWorld = opts.hudBottomWorld ?? 32;
    const isCompact = worldW < 820;

    const roomW = 520;
    const roomD = 520;
    const wallH = 212;
    const roomH = 420;
    const slabD = 22;

    let isoX, isoY, originY, signRestY, signW, signH;
    if (counterOnly) {
      signW = 436;
      signH = 144;
      signRestY = worldH * 0.53;
      isoX = 0.6;
      isoY = 0.36;
      originY = worldH * 0.5;
    } else if (worldH >= 800) {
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
      const sidePad = Math.max(20, Math.min(64, (worldW - 560) * 0.08 + 20));
      isoX = Math.min(0.92, (worldW - sidePad * 2) / (roomW + roomD + 28));

      signW = worldW < 620 ? 432 : 436;
      signH = 144;
      signRestY = worldW < 820 ? 78 : 84;
      const signBottom = signRestY + signH * 0.5;

      const t = Math.max(0, Math.min(1, (worldW - 560) / 540));
      const desiredRatio = 0.56 - t * 0.136;
      const desiredIsoY = Math.min(0.39, isoX * desiredRatio);

      const floorBottomY = worldH - Math.max(36, hudBottomWorld + slabD - 16);
      const maxIsoYForSign = (floorBottomY - signBottom - 158) / (roomW + roomD - 116);
      isoY = Math.max(0.25, Math.min(desiredIsoY, maxIsoYForSign));

      const floorSpanY = (roomW + roomD) * isoY;
      originY = floorBottomY - floorSpanY;
    }

    const iso = { originX: cx, originY, isoX, isoY, roomW, roomD, wallH, roomH };
    const walkBounds = { minX: 20, maxX: roomW - 20, minY: 20, maxY: roomD - 20 };

    return {
      isCompact,
      counterOnly,
      worldW,
      worldH,
      cx,
      ceilingY: 0,
      iso,
      walkBounds,
      signRestX: cx,
      signRestY,
      signW,
      signH,
    };
  }

  updateBase(dt) {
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

  // Reusable 3D solid AABB collision for tables, crates, troughs, stall walls, etc.
  collidePointWithBox(actor, pt, i, box, dt, iso, fx, audio, onDeath, opts = {}) {
    const x0 = box.x0 - pt.r;
    const x1 = box.x1 + pt.r;
    const y0 = box.y0 - pt.r;
    const y1 = box.y1 + pt.r;
    const z0 = (box.z0 ?? 0) - pt.r;
    const z1 = box.topZ + pt.r;

    if (pt.x <= x0 || pt.x >= x1 || pt.y <= y0 || pt.y >= y1 || pt.z <= z0 || pt.z >= z1) {
      return false;
    }

    const penTop = z1 - pt.z;
    const penLeft = pt.x - x0;
    const penRight = x1 - pt.x;
    const penBack = opts.skipBack ? Infinity : (pt.y - y0);
    const penFront = y1 - pt.y;
    const minPen = Math.min(penTop, penLeft, penRight, penBack, penFront);

    if (minPen === penTop && pt.pz >= box.topZ - 14) {
      const vn = pt.pz - pt.z;
      pt.z = z1;
      if (vn > 0) {
        pt.pz = pt.z - vn * (opts.topRestitution ?? 0.28);
        actor._impact(i, vn / dt, 0, 0, 1, 'floor', iso, fx, audio, onDeath);
      }
      const drag = opts.topFriction ?? 0.84;
      pt.px = pt.x - (pt.x - pt.px) * drag;
      pt.py = pt.y - (pt.y - pt.py) * drag;
    } else if (minPen === penFront) {
      const vn = pt.py - pt.y;
      pt.y = y1;
      if (vn > 0) {
        pt.py = pt.y - vn * 0.35;
        actor._impact(i, vn / dt, 0, 1, 0, 'floor', iso, fx, audio, onDeath);
      }
    } else if (minPen === penLeft) {
      const vn = pt.x - pt.px;
      pt.x = x0;
      if (vn > 0) {
        pt.px = pt.x + vn * 0.35;
        actor._impact(i, vn / dt, -1, 0, 0, 'floor', iso, fx, audio, onDeath);
      }
    } else if (minPen === penRight) {
      const vn = pt.px - pt.x;
      pt.x = x1;
      if (vn > 0) {
        pt.px = pt.x - vn * 0.35;
        actor._impact(i, vn / dt, 1, 0, 0, 'floor', iso, fx, audio, onDeath);
      }
    } else {
      const vn = pt.y - pt.py;
      pt.y = y0;
      if (vn > 0) {
        pt.py = pt.y + vn * 0.35;
        actor._impact(i, vn / dt, 0, -1, 0, 'floor', iso, fx, audio, onDeath);
      }
    }
    return true;
  }

  // ---- Open-top container collision (trough, vats, bins) ----
  // The basin is a hollow box with solid walls `rim` thick and an inner floor at b.floorZ.
  // A drawn character is one sprite, so it can only ever look right if it is wholly in the
  // container or wholly out of it. The hip decides which:
  //   - Hip outside: the container is a solid block to the rest of the body. Nothing dips in.
  //   - Hip inside:  the rest of the body is held within the container's footprint, down in
  //                  the cavity or resting on top of the rim. Nothing hangs down the outside.
  // The hip itself (and any torn-off part, which has no hip) uses wall-side memory: once in
  // the cavity it stays in until it rises over the rim, and from outside the walls are solid
  // even to something moving fast enough to skip across a thin wall in one step.
  collideBasin(actor, pt, i, b, rim, dt, iso, fx, audio, onDeath) {
    if (i === 0) this._liftBonesOverRim(actor, b, rim);

    const r = pt.r;
    if (pt.x < b.x0 - r - 40 || pt.x > b.x1 + r + 40 || pt.y < b.y0 - r - 40 || pt.y > b.y1 + r + 40 || pt.z > b.topZ + r + 40) return;

    const ix0 = b.x0 + rim, ix1 = b.x1 - rim, iy0 = b.y0 + rim, iy1 = b.y1 - rim;
    const inner = (x, y) => x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1;
    const nowIn = inner(pt.x, pt.y);
    const outer = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, topZ: b.topZ };

    const keepInside = () => {
      if (pt.z < b.floorZ + r) {
        pt.z = b.floorZ + r;
        pt.pz = pt.z;
      }
      if (pt.z < b.topZ - 1) {
        const pad = Math.min(r * 0.7, (ix1 - ix0) * 0.5 - 1, (iy1 - iy0) * 0.5 - 1);
        const cx = clampNum(pt.x, ix0 + pad, ix1 - pad);
        const cy = clampNum(pt.y, iy0 + pad, iy1 - pad);
        if (cx !== pt.x) { pt.x = cx; pt.px = cx; }
        if (cy !== pt.y) { pt.y = cy; pt.py = cy; }
      }
    };

    // A held point follows the cursor; only the floor applies to it.
    if (pt.pin) {
      if (nowIn && pt.z < b.floorZ + r) { pt.z = b.floorZ + r; pt.pz = pt.z; }
      return;
    }

    const isHip = i === 2;
    if (!isHip && !actor.isLoosePoint(i)) {
      // ---- Part of the main body: follow the hip ----
      const hipIn = actor.basin === b && actor.inBasinT > 0;
      if (!hipIn) {
        this.collidePointWithBox(actor, pt, i, outer, dt, iso, fx, audio, onDeath);
        return;
      }
      if (nowIn) {
        keepInside();
        return;
      }
      // Over or beyond a wall while the body is inside: stay within the footprint, up on the rim
      if (pt.z < b.topZ + 1 + r * 0.6 || (pt.z < b.topZ + 40 && (pt.x < b.x0 || pt.x > b.x1 || pt.y < b.y0 || pt.y > b.y1))) {
        const tx = clampNum(pt.x, b.x0 + 1, b.x1 - 1);
        const ty = clampNum(pt.y, b.y0 + 1, b.y1 - 1);
        const tz = Math.max(pt.z, b.topZ + 1 + r * 0.6);
        const dx = tx - pt.x, dy = ty - pt.y, dz = tz - pt.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 0.01) {
          const k = Math.min(1, 22 / dist);        // haul it in within a step or two
          pt.x += dx * k; pt.y += dy * k; pt.z += dz * k;
          pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
        }
      }
      return;
    }

    // ---- The hip, or a torn-off part: wall-side memory ----
    const wasIn = inner(pt.px, pt.py);
    const belowRim = pt.z < b.topZ - 1;
    const cameFromAbove = pt.pz >= b.topZ - 2;

    if (isHip && nowIn && pt.z < b.topZ + 90) {
      // The hip is in the cavity, or directly above it on the way in or out: the body counts
      // as "in" (rest of the body, draw order, shadow). Counting the space above the opening
      // lets a body being lowered in sink as one piece instead of landing on a lid.
      actor.basin = b;
      actor.basinRim = rim;
      actor.inBasinT = 0.12;
    }

    if (nowIn) {
      if (!wasIn && belowRim && !cameFromAbove) {
        // Skipped sideways through a wall this step: put it back outside, on the side it came from
        if (pt.px < ix0) pt.x = b.x0 - r;
        else if (pt.px > ix1) pt.x = b.x1 + r;
        if (pt.py < iy0) pt.y = b.y0 - r;
        else if (pt.py > iy1) pt.y = b.y1 + r;
        pt.px = pt.x;
        pt.py = pt.y;
        return;
      }
      keepInside();
      return;
    }

    if (wasIn && belowRim && !cameFromAbove) {
      // Was in the cavity and is trying to leave through a wall
      pt.x = clampNum(pt.x, ix0, ix1);
      pt.y = clampNum(pt.y, iy0, iy1);
      keepInside();
      return;
    }
    // From outside (or from above), the whole container is one solid block up to the rim
    this.collidePointWithBox(actor, pt, i, outer, dt, iso, fx, audio, onDeath);
  }

  // Torn-off parts only (the main body is handled by the hip rule above). A loose limb with
  // one end down in the cavity and the other down outside cannot clear the rim while both
  // ends stay low, because bones are straight, so its outer end is hauled up onto the rim.
  _liftBonesOverRim(actor, b, rim) {
    if (actor.bleed === 0 || actor.held > 0) return;
    const ix0 = b.x0 + rim, ix1 = b.x1 - rim, iy0 = b.y0 + rim, iy1 = b.y1 - rim;
    const inner = (q) => q.x >= ix0 && q.x <= ix1 && q.y >= iy0 && q.y <= iy1;
    const clearZ = b.topZ + 2;
    for (const bone of actor.s) {
      if (bone.soft || actor._pieceOf(bone.b).has(2)) continue;
      const A = actor.p[bone.a];
      const B = actor.p[bone.b];
      const aIn = inner(A) && A.z < clearZ + A.r;
      const bIn = inner(B) && B.z < clearZ + B.r;
      if (aIn === bIn) continue;

      let need = 0;
      let wx = 0;
      let wy = 0;
      for (const t of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
        const qx = A.x + (B.x - A.x) * t;
        const qy = A.y + (B.y - A.y) * t;
        const qz = A.z + (B.z - A.z) * t;
        const inOuter = qx >= b.x0 && qx <= b.x1 && qy >= b.y0 && qy <= b.y1;
        const inInner = qx >= ix0 && qx <= ix1 && qy >= iy0 && qy <= iy1;
        if (inOuter && !inInner && clearZ - qz > need) { need = clearZ - qz; wx = qx; wy = qy; }
      }
      if (need <= 0) continue;

      const mover = aIn ? B : A;
      if (mover.pin) continue;
      const dx = wx - mover.x, dy = wy - mover.y, dz = clearZ + mover.r * 0.6 - mover.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 0.01) continue;
      const k = Math.min(1, 7 / dist);
      mover.x += dx * k; mover.y += dy * k; mover.z += dz * k;
      mover.px = mover.x; mover.py = mover.y; mover.pz = mover.z;
    }
  }

  // Solid-box companion to collidePointWithBox: a bone whose ends sit on opposite sides of the
  // box (so no point is inside it) is pushed out through the nearest face. Call once per actor.
  collideBonesWithBox(actor, box) {
    if (actor.held > 0) return;      // never fight the player's hand while they are dragging
    const z0 = box.z0 ?? 0;
    for (const bone of actor.s) {
      if (bone.soft) continue;
      const A = actor.p[bone.a];
      const B = actor.p[bone.b];
      const qx = (A.x + B.x) * 0.5;
      const qy = (A.y + B.y) * 0.5;
      const qz = (A.z + B.z) * 0.5;
      if (qx <= box.x0 || qx >= box.x1 || qy <= box.y0 || qy >= box.y1 || qz <= z0 || qz >= box.topZ) continue;
      const pens = [
        [box.topZ - qz, 0, 0, 1],
        [qx - box.x0, -1, 0, 0],
        [box.x1 - qx, 1, 0, 0],
        [qy - box.y0, 0, -1, 0],
        [box.y1 - qy, 0, 1, 0],
      ];
      let best = pens[0];
      for (const pen of pens) if (pen[0] < best[0]) best = pen;
      const push = Math.min(best[0] + 0.5, 5);
      for (const pt of [A, B]) {
        if (pt.pin) continue;
        pt.x += best[1] * push; pt.px += best[1] * push;
        pt.y += best[2] * push; pt.py += best[2] * push;
        pt.z += best[3] * push; pt.pz += best[3] * push;
      }
    }
  }

  // ---- Shared prop-drawing helpers ----
  // Outline of an arched doorway `w` wide and `h` tall; `map(u, z)` places each point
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

  // Small rounded name plate lying on a +Y facing side of a prop
  _drawFaceLabel(ctx, iso, x, y, z, text, width, color, fontPx = 9) {
    const pl = isoToScreen(iso, x, y, z);
    ctx.save();
    ctx.translate(pl.sx, pl.sy);
    ctx.rotate(Math.atan2(iso.isoY, iso.isoX));
    ctx.fillStyle = '#fff5e0'; ctx.strokeStyle = INK; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.roundRect(-width / 2, -8, width, 16, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.font = `700 ${fontPx}px Fredoka, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0.5);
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

  // Overridable scene hooks
  getGrabHoverZ() { return 52; }
  onReleaseGrab() { return false; }
  collideActorHazards() { return false; }
  collideActorFurniture() {}
  renderDoorLeaf() {}
  getEnvExtras() { return {}; }
  getDiagnosticExtras() { return {}; }
  update(dt) { this.updateBase(dt); }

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

  _isoBox(ctx, iso, x0, y0, z0, x1, y1, z1, colors, lw = 2.6) {
    this._poly(ctx, iso, [
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ], colors.left, INK, lw);
    this._poly(ctx, iso, [
      [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1],
    ], colors.right, INK, lw);
    this._poly(ctx, iso, [
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ], colors.top, INK, lw);
  }

  // ---- Open-top rectangular basin (water trough, cocoa vat) ----
  // Drawn as one hollow box rather than four overlapping wall boxes, so every corner closes
  // cleanly: full-width outer faces, a single mitred rim, and the two inner faces you can see.
  // It is split into a back half (behind anything sitting in the basin) and front pieces.
  // col = { top, left, right, innerLeft, innerRight }
  _drawBasinBack(ctx, iso, b, rim, col, lw = 2.2) {
    const { x0, x1, y0, y1, topZ } = b;
    const zf = b.floorZ ?? 0;
    const ix0 = x0 + rim, ix1 = x1 - rim, iy0 = y0 + rim, iy1 = y1 - rim;
    this._poly(ctx, iso, [[ix0, iy0, zf], [ix1, iy0, zf], [ix1, iy0, topZ], [ix0, iy0, topZ]], col.innerLeft, INK, lw);
    this._poly(ctx, iso, [[ix0, iy0, zf], [ix0, iy1, zf], [ix0, iy1, topZ], [ix0, iy0, topZ]], col.innerRight, INK, lw);
    this._poly(ctx, iso, [
      [x0, y1, topZ], [x0, y0, topZ], [x1, y0, topZ],
      [ix1, iy0, topZ], [ix0, iy0, topZ], [ix0, iy1, topZ],
    ], col.top, INK, lw);
    this._basinMitre(ctx, iso, x0, y0, ix0, iy0, topZ, lw);
  }

  // side: 'left' = the outer face along y1, 'right' = the outer face along x1
  _drawBasinFrontFace(ctx, iso, b, col, side, lw = 2.4) {
    const { x0, x1, y0, y1, topZ } = b;
    if (side === 'left') {
      this._poly(ctx, iso, [[x0, y1, 0], [x1, y1, 0], [x1, y1, topZ], [x0, y1, topZ]], col.left, INK, lw);
    } else {
      this._poly(ctx, iso, [[x1, y0, 0], [x1, y1, 0], [x1, y1, topZ], [x1, y0, topZ]], col.right, INK, lw);
    }
  }

  _drawBasinFrontRim(ctx, iso, b, rim, col, lw = 2.4) {
    const { x0, x1, y0, y1, topZ } = b;
    const ix0 = x0 + rim, ix1 = x1 - rim, iy0 = y0 + rim, iy1 = y1 - rim;
    this._poly(ctx, iso, [
      [x0, y1, topZ], [x1, y1, topZ], [x1, y0, topZ],
      [ix1, iy0, topZ], [ix1, iy1, topZ], [ix0, iy1, topZ],
    ], col.top, INK, lw);
    this._basinMitre(ctx, iso, x1, y1, ix1, iy1, topZ, lw);
  }

  _basinMitre(ctx, iso, ax, ay, bx, by, z, lw) {
    const a = isoToScreen(iso, ax, ay, z);
    const b = isoToScreen(iso, bx, by, z);
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.7;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
  }

  _tracePoly(ctx, iso, pts) {
    for (let i = 0; i < pts.length; i++) {
      const p = isoToScreen(iso, pts[i][0], pts[i][1], pts[i][2] || 0);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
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

  // Cozy snowy midnight North Pole diorama backdrop (customizable gradient stops!)
  renderBackdrop(ctx, layout, time, stops = ['#3a2219', '#251926', '#141528']) {
    const { worldW, worldH, iso, counterOnly } = layout;
    const { roomW, roomD } = iso;

    const glowX = counterOnly ? worldW * 0.5 : iso.originX;
    const glowY = counterOnly
      ? worldH * 0.5
      : iso.originY + (roomW + roomD) * iso.isoY * 0.45;

    const tm = ctx.getTransform();
    const axisAligned = Math.abs(tm.b) < 1e-4 && Math.abs(tm.c) < 1e-4;
    const scale = Math.max(0.1, Math.hypot(tm.a, tm.b));
    const pw = Math.max(1, Math.round(worldW * scale));
    const ph = Math.max(1, Math.round(worldH * scale));

    if (axisAligned && pw >= 600) {
      const key = `${pw}x${ph}|${counterOnly ? 1 : 0}|${Math.round(glowX)}|${Math.round(glowY)}|${stops[0]}|${stops[1]}|${stops[2]}`;
      if (!sharedBackdrop.canvas || sharedBackdrop.key !== key) {
        if (!sharedBackdrop.canvas) {
          sharedBackdrop.canvas = document.createElement('canvas');
          sharedBackdrop.ctx = sharedBackdrop.canvas.getContext('2d', { alpha: false });
        }
        if (sharedBackdrop.canvas.width !== pw || sharedBackdrop.canvas.height !== ph) {
          sharedBackdrop.canvas.width = pw;
          sharedBackdrop.canvas.height = ph;
        }
        const g = sharedBackdrop.ctx;
        g.setTransform(scale, 0, 0, scale, 0, 0);
        const bgGrad = g.createRadialGradient(
          glowX,
          glowY,
          counterOnly ? 40 : 80,
          glowX,
          worldH * 0.5,
          Math.max(worldW, worldH) * 0.78
        );
        bgGrad.addColorStop(0, stops[0]);
        bgGrad.addColorStop(0.55, stops[1]);
        bgGrad.addColorStop(1, stops[2]);
        g.fillStyle = bgGrad;
        g.fillRect(0, 0, worldW + 2, worldH + 2);
        sharedBackdrop.key = key;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, Math.round(tm.e), Math.round(tm.f));
      ctx.drawImage(sharedBackdrop.canvas, 0, 0);
      ctx.restore();
    } else {
      const key = `${Math.round(worldW)}x${Math.round(worldH)}|${counterOnly ? 1 : 0}|${Math.round(glowX)}|${Math.round(glowY)}|${stops[0]}|${stops[1]}|${stops[2]}`;
      if (!this._bgGradCanvas || this._bgGradKey !== key) {
        const bw = 256;
        const bh = 144;
        if (!this._bgGradCanvas) {
          const c = document.createElement('canvas');
          c.width = bw;
          c.height = bh;
          this._bgGradCanvas = c;
        }
        const g = this._bgGradCanvas.getContext('2d', { alpha: false });
        const sx = bw / Math.max(1, worldW);
        const sy = bh / Math.max(1, worldH);
        const rScale = Math.max(sx, sy);
        const bgGrad = g.createRadialGradient(
          glowX * sx,
          glowY * sy,
          (counterOnly ? 40 : 80) * rScale,
          glowX * sx,
          bh * 0.5,
          Math.max(worldW, worldH) * 0.78 * rScale
        );
        bgGrad.addColorStop(0, stops[0]);
        bgGrad.addColorStop(0.55, stops[1]);
        bgGrad.addColorStop(1, stops[2]);
        g.fillStyle = bgGrad;
        g.fillRect(0, 0, bw, bh);
        this._bgGradKey = key;
      }
      ctx.drawImage(this._bgGradCanvas, 0, 0, worldW, worldH);
    }

    ctx.fillStyle = '#fff5c0';
    for (let i = 0; i < this.bgStars.length; i++) {
      const st = this.bgStars[i];
      const tw = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.4 + st.phase));
      ctx.globalAlpha = tw;
      ctx.beginPath();
      ctx.arc(st.u * worldW, st.v * worldH, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Helper: clip to the isometric floor diamond (for dynamic floor glows)
  _clipFloorDiamond(ctx, iso) {
    const { roomW, roomD } = iso;
    ctx.beginPath();
    this._tracePoly(ctx, iso, [[0, 0, 0], [roomW, 0, 0], [roomW, roomD, 0], [0, roomD, 0]]);
    ctx.clip();
  }

  // Cached static room-shell wrapper: renders static walls/floors/decor + paper grain into an
  // offscreen canvas only on layout/window/font change, then blits 1:1 and runs dynamic overlays.
  _renderCachedShell(ctx, layout, time, skipBackdrop, renderStatic, renderDynamic) {
    if (!skipBackdrop) {
      this.renderBackdrop(ctx, layout, time);
    }

    const { worldW, worldH, iso } = layout;
    const wins = layout.windows || this.windows;
    let brokenMask = 0;
    if (wins) {
      for (let i = 0; i < wins.length; i++) {
        if (wins[i].broken) brokenMask |= (1 << i);
      }
    }

    const tm = ctx.getTransform();
    const axisAligned = Math.abs(tm.b) < 1e-4 && Math.abs(tm.c) < 1e-4;
    const scale = Math.max(0.1, Math.hypot(tm.a, tm.b));
    const pw = Math.max(1, Math.round(worldW * scale));
    const ph = Math.max(1, Math.round(worldH * scale));
    const layoutKey = `${worldW.toFixed(1)}x${worldH.toFixed(1)}|${iso.originX.toFixed(1)},${iso.originY.toFixed(1)}|${iso.isoX.toFixed(4)},${iso.isoY.toFixed(4)}|${brokenMask}|${fontsGen}`;

    let cache = this._shellCache;
    const needsRebuild =
      !cache ||
      cache.layoutKey !== layoutKey ||
      cache.scale < scale * 0.99 ||
      (pw >= 1000 && (cache.canvas.width !== pw || cache.canvas.height !== ph));

    if (needsRebuild) {
      if (!cache) {
        const canvas = document.createElement('canvas');
        cache = { canvas, ctx: canvas.getContext('2d'), layoutKey: '', scale: 0 };
        this._shellCache = cache;
      }
      if (cache.canvas.width !== pw || cache.canvas.height !== ph) {
        cache.canvas.width = pw;
        cache.canvas.height = ph;
      }
      const sc = cache.ctx;
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.clearRect(0, 0, pw, ph);
      sc.save();
      sc.setTransform(scale, 0, 0, scale, 0, 0);
      renderStatic.call(this, sc, layout);
      const pat = this._ensurePaperPattern(sc);
      if (pat) {
        sc.fillStyle = pat;
        sc.fillRect(0, 0, worldW, worldH);
      }
      sc.restore();
      cache.layoutKey = layoutKey;
      cache.scale = scale;
      if (pw >= 1000) touchLargeShellCache(this);
    } else if (cache.canvas.width >= 1000) {
      touchLargeShellCache(this);
    }

    if (axisAligned && cache.canvas.width === pw && cache.canvas.height === ph) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, Math.round(tm.e), Math.round(tm.f));
      ctx.drawImage(cache.canvas, 0, 0);
      ctx.restore();
    } else {
      ctx.drawImage(cache.canvas, 0, 0, worldW, worldH);
    }
    if (renderDynamic) {
      renderDynamic.call(this, ctx, layout, time);
    }
  }

  // Centerpiece Swinging / Ragdoll "CHRISTMAS RECKONING" Countdown Sign
  renderCountdownSign(ctx, sign, ceilingY, signBloodCanvas, time) {
    const cd = getChristmasCountdown();
    const halfW = sign.w * 0.5;
    const halfH = sign.h * 0.5;

    const leftRing = sign.localToWorld(-halfW + 44, -halfH + 4);
    const rightRing = sign.localToWorld(halfW - 44, -halfH + 4);
    const leftAnchorX = sign.restX - halfW + 44;
    const rightAnchorX = sign.restX + halfW - 44;
    const anchorY = ceilingY - 4;
    const restLen = sign.getRopeRestLen ? sign.getRopeRestLen() : Math.max(14, (sign.restY - halfH + 4) - anchorY);

    ctx.save();
    ctx.lineCap = 'round';
    const ropeEntries = [
      [0, leftAnchorX, leftRing.x, leftRing.y],
      [1, rightAnchorX, rightRing.x, rightRing.y],
    ];
    for (const [idx, ax, rx, ry] of ropeEntries) {
      const rope = sign.ropes ? sign.ropes[idx] : { intact: true, visualStress: 0 };
      if (rope.intact || sign.reeling) {
        const dx = rx - ax;
        const dy = ry - anchorY;
        const dist = Math.hypot(dx, dy) || 1;
        const targetLen = sign.reeling ? sign.reelLen : restLen;
        const slack = Math.max(0, targetLen - dist);
        const stress = sign.reeling ? 0 : (rope.visualStress || 0);
        const strain = sign.reeling ? 0 : (rope.strain || 0);
        const vib = stress > 0.25 ? Math.sin(time * (68 + strain * 40) + idx * 2.1) * (stress * 2.4 + strain * 2.2) : 0;
        const nx = -dy / dist;
        const ny = dx / dist;
        const mx = (ax + rx) * 0.5 + nx * vib;
        const my = (anchorY + ry) * 0.5 + ny * vib + Math.min(46, Math.sqrt(Math.max(0, targetLen * targetLen - dist * dist)) * 0.42);

        const traceRope = () => {
          ctx.beginPath();
          ctx.moveTo(ax, anchorY);
          if (slack > 2 || Math.abs(vib) > 0.2) {
            ctx.quadraticCurveTo(mx, my, rx, ry);
          } else {
            ctx.lineTo(rx, ry);
          }
        };

        ctx.strokeStyle = INK;
        ctx.lineWidth = Math.max(5.8, 8.5 - stress * 1.4 - strain * 1.1);
        traceRope();
        ctx.stroke();

        ctx.strokeStyle = strain > 0.5 ? '#e85b3a' : (stress > 0.65 ? '#e68c55' : '#d4a36a');
        ctx.lineWidth = Math.max(2.3, 4.2 - stress * 0.9 - strain * 0.7);
        traceRope();
        ctx.stroke();

        // Visible fraying rope fibers popping out as the player works the rope toward breaking!
        if (strain > 0.22) {
          const frayCount = strain > 0.65 ? 3 : 2;
          ctx.strokeStyle = '#f0cfa0';
          ctx.lineWidth = 1.7;
          for (let f = 0; f < frayCount; f++) {
            const u = 0.35 + f * 0.16;
            const fx0 = ax + dx * u + nx * vib * 0.7;
            const fy0 = anchorY + dy * u + ny * vib * 0.7;
            const side = (f % 2 === 0 ? 1 : -1) * (idx === 0 ? 1 : -1);
            const len = 5 + strain * 7;
            ctx.beginPath();
            ctx.moveTo(fx0, fy0);
            ctx.lineTo(fx0 + (nx * side * 0.85 + (dx / dist) * 0.35) * len, fy0 + (ny * side * 0.85 + (dy / dist) * 0.35) * len);
            ctx.stroke();
          }
        }
      } else {
        // Snapped ceiling stub dangling from top anchor + frayed fibers
        const sx = rope.stubX || ax;
        const sy = rope.stubY || (anchorY + 22);
        const sdx = sx - ax;
        const sdy = sy - anchorY;
        const sd = Math.hypot(sdx, sdy) || 1;
        const sux = sdx / sd;
        const suy = sdy / sd;

        ctx.strokeStyle = INK;
        ctx.lineWidth = 8.2;
        ctx.beginPath(); ctx.moveTo(ax, anchorY); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.strokeStyle = '#d4a36a';
        ctx.lineWidth = 4.0;
        ctx.beginPath(); ctx.moveTo(ax, anchorY); ctx.lineTo(sx, sy); ctx.stroke();
        // Frayed tip strands
        ctx.strokeStyle = '#e6c28b';
        ctx.lineWidth = 1.8;
        for (const spread of [-0.55, 0, 0.55]) {
          const ang = Math.atan2(suy, sux) + spread;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.cos(ang) * 7, sy + Math.sin(ang) * 7);
          ctx.stroke();
        }

        // Short frayed rope tail dangling off the sign's brass ring
        const rAng = rope.ringStubAngle ?? Math.PI * 0.5;
        const tx = rx + Math.cos(rAng) * 14;
        const ty = ry + Math.sin(rAng) * 14;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 7.4;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.strokeStyle = '#d4a36a';
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(tx, ty); ctx.stroke();
      }
    }
    ctx.restore();

    // Soft screen-aligned drop shadow so lighting stays natural even when the sign spins upside-down
    ctx.save();
    ctx.translate(sign.cx + 6, sign.cy + 9);
    ctx.rotate(sign.angle);
    ctx.fillStyle = 'rgba(18, 10, 8, 0.34)';
    ctx.beginPath(); ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 20); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(sign.cx, sign.cy);
    ctx.rotate(sign.angle);

    if (cd.isChristmas) {
      this._drawCountdownPlaqueBody(ctx, sign.w, sign.h, cd, time);
    } else {
      const tm = ctx.getTransform();
      const rawScale = clampNum(Math.hypot(tm.a, tm.b), 0.5, 2.5);
      const cacheScale = Math.max(0.5, Math.round(rawScale * 4) / 4);
      const pad = SIGN_CACHE_PAD;
      const cw = sign.w + pad * 2;
      const ch = sign.h + pad * 2;
      const key = `${cd.days}:${cd.hours}:${cd.minutes}:${cd.seconds}|${sign.w}|${sign.h}|${cacheScale}|${fontsGen}`;
      if (!sharedSignPlaque.canvas || sharedSignPlaque.key !== key) {
        const pw = Math.ceil(cw * cacheScale);
        const ph = Math.ceil(ch * cacheScale);
        if (!sharedSignPlaque.canvas) {
          sharedSignPlaque.canvas = document.createElement('canvas');
          sharedSignPlaque.ctx = sharedSignPlaque.canvas.getContext('2d');
        }
        if (sharedSignPlaque.canvas.width !== pw || sharedSignPlaque.canvas.height !== ph) {
          sharedSignPlaque.canvas.width = pw;
          sharedSignPlaque.canvas.height = ph;
        }
        const sc = sharedSignPlaque.ctx;
        sc.setTransform(1, 0, 0, 1, 0, 0);
        sc.clearRect(0, 0, pw, ph);
        sc.save();
        sc.setTransform(cacheScale, 0, 0, cacheScale, cw * 0.5 * cacheScale, ch * 0.5 * cacheScale);
        this._drawCountdownPlaqueBody(sc, sign.w, sign.h, cd, time);
        sc.restore();
        sharedSignPlaque.key = key;
      }
      ctx.drawImage(sharedSignPlaque.canvas, -halfW - pad, -halfH - pad, cw, ch);
    }

    if (signBloodCanvas) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 20); ctx.clip();
      ctx.drawImage(signBloodCanvas, -halfW, -halfH);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawCountdownPlaqueBody(ctx, w, h, cd, time) {
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    ctx.fillStyle = '#b9763c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-halfW, -halfH, w, h, 20); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = '#7e4820';
    ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(-halfW + 11, -halfH + 11, w - 22, h - 22, 13); ctx.fill(); ctx.stroke();

    for (const [rx, ry] of [[-halfW + 44, -halfH + 4], [halfW - 44, -halfH + 4]]) {
      ctx.fillStyle = '#f4c542';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(rx, ry, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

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
  }

  // ---- Shared Christmas wall decorations ----
  // These lie flat on a back wall: wall 'left' is the x = 0 wall (position `a` runs along y),
  // wall 'right' is the y = 0 wall (position `a` runs along x).
  _wallPt(iso, wall, a, z, off = 1) {
    return wall === 'left' ? isoToScreen(iso, off, a, z) : isoToScreen(iso, a, off, z);
  }

  _drawBow(ctx, x, y, size = 1, color = '#d9382e') {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.fillStyle = color; ctx.strokeStyle = INK; ctx.lineWidth = 1.8 / size; ctx.lineJoin = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();                                  // trailing ribbon tail
      ctx.moveTo(dir * 1, 1); ctx.lineTo(dir * 7, 13); ctx.lineTo(dir * 2.5, 11); ctx.lineTo(dir * 1.5, 14);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    for (const dir of [-1, 1]) {
      ctx.beginPath();                                  // bow loop
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dir * 6, -9, dir * 12, -4);
      ctx.quadraticCurveTo(dir * 13, 4, 0, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // Evergreen garland draped in swags between a0 and a1, tied up with red bows.
  _drawWallGarland(ctx, iso, wall, a0, a1, z, opts = {}) {
    const swags = opts.swags ?? 2;
    const sag = opts.sag ?? 16;
    const step = (a1 - a0) / swags;
    ctx.save();
    ctx.lineCap = 'round';
    const joints = [];
    for (let s = 0; s < swags; s++) {
      const p0 = this._wallPt(iso, wall, a0 + s * step, z);
      const p1 = this._wallPt(iso, wall, a0 + (s + 1) * step, z);
      const pm = this._wallPt(iso, wall, a0 + (s + 0.5) * step, z - sag * 2);
      const trace = () => { ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.quadraticCurveTo(pm.sx, pm.sy, p1.sx, p1.sy); };
      ctx.setLineDash([]);
      ctx.strokeStyle = INK; ctx.lineWidth = 11.5; trace(); ctx.stroke();
      ctx.strokeStyle = '#2f7a3d'; ctx.lineWidth = 7.5; trace(); ctx.stroke();
      ctx.strokeStyle = '#58b368'; ctx.lineWidth = 2.6; ctx.setLineDash([3.5, 6]); trace(); ctx.stroke();
      ctx.setLineDash([]);
      for (const t of [0.22, 0.5, 0.78]) {              // red berries nestled in the needles
        const bx = (1 - t) * (1 - t) * p0.sx + 2 * (1 - t) * t * pm.sx + t * t * p1.sx;
        const by = (1 - t) * (1 - t) * p0.sy + 2 * (1 - t) * t * pm.sy + t * t * p1.sy;
        ctx.fillStyle = '#e62c25'; ctx.strokeStyle = INK; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(bx, by + 1.5, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      if (s === 0) joints.push(p0);
      joints.push(p1);
    }
    for (const j of joints) this._drawBow(ctx, j.sx, j.sy, opts.bowSize ?? 0.82);
    ctx.restore();
  }

  // Twinkling string of coloured bulbs sagging between a0 and a1.
  _drawWallLights(ctx, iso, wall, a0, a1, z, time, opts = {}) {
    const bulbColors = ['#ff4d4d', '#ffe066', '#4cd964', '#4da6ff', '#ff9f1c'];
    const segs = opts.segs ?? 3;
    const sag = opts.sag ?? 30;
    const seed = opts.seed ?? 0;
    const step = (a1 - a0) / segs;
    ctx.save();
    for (let s = 0; s < segs; s++) {
      const p0 = this._wallPt(iso, wall, a0 + s * step, z);
      const p1 = this._wallPt(iso, wall, a0 + (s + 1) * step, z);
      const pm = this._wallPt(iso, wall, a0 + (s + 0.5) * step, z - sag);
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.quadraticCurveTo(pm.sx, pm.sy, p1.sx, p1.sy); ctx.stroke();
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        const bx = (1 - t) * (1 - t) * p0.sx + 2 * (1 - t) * t * pm.sx + t * t * p1.sx;
        const by = (1 - t) * (1 - t) * p0.sy + 2 * (1 - t) * t * pm.sy + t * t * p1.sy;
        const idx = s * 3 + i + seed;
        const glow = 0.6 + 0.4 * Math.sin(time * 3.5 + idx * 1.4);
        ctx.fillStyle = bulbColors[idx % bulbColors.length];
        ctx.globalAlpha = 0.25 * glow;
        ctx.beginPath(); ctx.arc(bx, by + 5, 11, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.ellipse(bx, by + 5, 3.8, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Row of stockings hanging from wall pegs, swaying a little.
  _drawWallStockings(ctx, iso, wall, positions, z, time, colors = ['#d9382e', '#3c9a4c', '#d9382e']) {
    positions.forEach((a, i) => {
      const sp = this._wallPt(iso, wall, a, z, 3);
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.rotate(Math.sin(time * 1.8 + i * 1.3) * 0.06);
      ctx.fillStyle = '#6b4526'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, -4, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();   // peg
      ctx.fillStyle = colors[i % colors.length]; ctx.lineWidth = 2; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(6, 16);
      ctx.quadraticCurveTo(12, 19, 9, 25);
      ctx.quadraticCurveTo(3, 28, -5, 22);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff5e1';
      ctx.beginPath(); ctx.roundRect(-7, -2, 14, 6, 3); ctx.fill(); ctx.stroke();
      ctx.restore();
    });
  }

  // Evergreen wreath with berries and a red bow.
  _drawFestiveWreath(ctx, iso, wall, a, z, r = 17) {
    const p = this._wallPt(iso, wall, a, z, 2);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.strokeStyle = INK; ctx.lineWidth = r * 0.62;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.86, r, -0.2, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#2f7a3d'; ctx.lineWidth = r * 0.4;
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.86, r, -0.2, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#58b368'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.setLineDash([3, 6]);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.86, r, -0.2, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#e62c25'; ctx.strokeStyle = INK; ctx.lineWidth = 1.3;
    for (const ang of [0.5, 2.0, 3.4, 4.6, 5.7]) {
      ctx.beginPath(); ctx.arc(Math.cos(ang) * r * 0.86, Math.sin(ang) * r, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    this._drawBow(ctx, 0, -r, 0.8);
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

  _drawPlaqueIcon(ctx, x, y, sideFits) {
    ctx.fillStyle = '#ffd6b5';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, sideFits ? 10 : 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 3); ctx.lineTo(x - 1, y + 1);
    ctx.moveTo(x - 1, y - 3); ctx.lineTo(x - 5, y + 1);
    ctx.moveTo(x + 1, y - 3); ctx.lineTo(x + 5, y + 1);
    ctx.moveTo(x + 5, y - 3); ctx.lineTo(x + 1, y + 1);
    ctx.stroke();
  }

  renderCasualtyPlaque(ctx, layout) {
    if (this.casualties <= 0 && this.plaqueDrop <= 0.01) return;

    const isCompact = typeof layout === 'boolean' ? layout : Boolean(layout?.isCompact);
    const signLeft = layout && typeof layout === 'object'
      ? layout.signRestX - layout.signW * 0.5
      : (isCompact ? 64 : 422);
    const signBottom = layout && typeof layout === 'object'
      ? layout.signRestY + layout.signH * 0.5
      : 160;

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
    ctx.fillText(this.plaqueTitle, 0, sideFits ? 12 : 10.5);

    const rowY = sideFits ? 38 : 34;
    this._drawPlaqueIcon(ctx, -28, rowY, sideFits);

    ctx.fillStyle = '#b91515';
    ctx.font = sideFits ? '700 26px Fredoka, Comic Sans MS, sans-serif' : '700 22px Fredoka, Comic Sans MS, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`× ${this.casualties}`, -10, rowY + 2);

    ctx.restore();
  }
}
