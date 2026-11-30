// 120 Hz 2.5D Isometric Verlet ragdoll primitives, 2-bone analytical IK,
// isometric projection helpers, and swinging countdown sign physics.

export const SUB = 1 / 120;          // physics substep in seconds (120 Hz)
export const GRAVITY = 2400;         // vertical Z gravity in world units/s^2
export const MAX_SPEED_PX = 3200;    // world units/s clamp on release/integration
export const MAX_STEP_VEL = MAX_SPEED_PX * SUB;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

// Analytical 2-bone inverse kinematics in a 2D limb plane (forward, up).
export function solveIK2D(ax, ay, cx, cy, l1, l2, bend) {
  const dx = cx - ax;
  const dy = cy - ay;
  const d = Math.hypot(dx, dy) || 1e-6;
  const m = Math.min(d, l1 + l2 - 1e-3);
  const a = (l1 * l1 - l2 * l2 + m * m) / (2 * m);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  return [
    ax + ux * a - uy * h * bend,
    ay + uy * a + ux * h * bend,
  ];
}

// 3D room coordinates (x, y, z) -> 2D logical screen coordinates (sx, sy)
// x in [0, roomW] goes down-right along back-right wall
// y in [0, roomD] goes down-left along back-left wall
// z >= 0 goes straight up from the floor
export function isoToScreen(iso, x, y, z = 0) {
  return {
    sx: iso.originX + (x - y) * iso.isoX,
    sy: iso.originY + (x + y) * iso.isoY - z,
  };
}

// Invert screen (sx, sy) onto the isometric floor at height z
export function screenToIsoFloor(iso, sx, sy, z = 0) {
  const A = (sx - iso.originX) / iso.isoX;       // x - y
  const B = (sy + z - iso.originY) / iso.isoY;   // x + y
  return {
    x: 0.5 * (A + B),
    y: 0.5 * (B - A),
  };
}

// Convert screen pointer (mx, my) into a 3D target (tx, ty, tz) in the room OR the surrounding 2.5D void.
// Keeps the grabbed point pixel-aligned with (mx, my) everywhere: over the floorboards, up the back walls
// & hanging sign, and lifted freely out past the cutaway edges into the starry isometric void!
export function screenToIsoGrabTarget(iso, mx, my, hoverZ, r) {
  const m = r + 6;
  const A = (mx - iso.originX) / iso.isoX; // x - y (fixed for pixel alignment with mx)
  const maxLeft = iso.roomD + 12 - m;
  const maxRight = iso.roomW + 12 - m;
  const clampedAbsA = A < 0 ? Math.min(-A, maxLeft) : Math.min(A, maxRight);
  const minB = 2 * m + clampedAbsA;
  const zForWall = iso.originY + minB * iso.isoY - my;
  const tz = clamp(Math.max(hoverZ, zForWall), r, iso.roomH + 260);
  const B = (my + tz - iso.originY) / iso.isoY; // x + y
  const tx = 0.5 * (A + B);
  const ty = 0.5 * (B - A);
  return { x: tx, y: ty, z: tz };
}

// Reusable scratch buffers for sortIsoRenderables to eliminate per-frame allocations
let _sortCap = 0;
let _sx0 = new Float64Array(0);
let _sx1 = new Float64Array(0);
let _sy0 = new Float64Array(0);
let _sy1 = new Float64Array(0);
let _camDepth = new Float64Array(0);
let _inDeg = new Int32Array(0);
let _visited = new Uint8Array(0);
let _edgeHead = new Int32Array(0);
let _edgeCap = 0;
let _edgeTo = new Int32Array(0);
let _edgeNext = new Int32Array(0);

function ensureSortCapacity(n) {
  if (n > _sortCap) {
    _sortCap = Math.max(64, n * 2);
    _sx0 = new Float64Array(_sortCap);
    _sx1 = new Float64Array(_sortCap);
    _sy0 = new Float64Array(_sortCap);
    _sy1 = new Float64Array(_sortCap);
    _camDepth = new Float64Array(_sortCap);
    _inDeg = new Int32Array(_sortCap);
    _visited = new Uint8Array(_sortCap);
    _edgeHead = new Int32Array(_sortCap);
  }
  const maxEdges = n * n;
  if (maxEdges > _edgeCap) {
    _edgeCap = Math.max(256, maxEdges * 2);
    _edgeTo = new Int32Array(_edgeCap);
    _edgeNext = new Int32Array(_edgeCap);
  }
}

// Exact 3D AABB topological painter's sort for 2.5D isometric projection (camera along +X, +Y, +Z).
// Eliminates single-scalar (x + y) sorting glitches around rectangular furniture (fireplace/chimney,
// workbench/saw, candy-cane spikes, crusher press) and lets elves walk cleanly in front of, behind,
// or rest directly on top of 3D objects!
export function sortIsoRenderables(items, iso) {
  const n = items.length;
  if (n <= 1) return items;

  ensureSortCapacity(n);
  const { originX, originY, isoX, isoY } = iso;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    _sx0[i] = originX + (it.x0 - it.y1) * isoX;
    _sx1[i] = originX + (it.x1 - it.y0) * isoX;
    _sy0[i] = originY + (it.x0 + it.y0) * isoY - it.z1;
    _sy1[i] = originY + (it.x1 + it.y1) * isoY - it.z0;
    _camDepth[i] = (it.x0 + it.x1 + it.y0 + it.y1 + it.z0 + it.z1) * 0.5 + (it.sortTie ?? i) * 1e-4;
    _inDeg[i] = 0;
    _visited[i] = 0;
    _edgeHead[i] = -1;
  }

  let edgeCount = 0;
  const eps = 1.5;

  for (let i = 0; i < n; i++) {
    const A = items[i];
    const asx0 = _sx0[i], asx1 = _sx1[i], asy0 = _sy0[i], asy1 = _sy1[i];
    const ax0 = A.x0, ax1 = A.x1, ay0 = A.y0, ay1 = A.y1, az0 = A.z0, az1 = A.z1;
    const adepth = _camDepth[i];
    for (let j = i + 1; j < n; j++) {
      // Only constrain draw order when 2D screen silhouettes actually overlap!
      if (asx1 <= _sx0[j] || _sx1[j] <= asx0 || asy1 <= _sy0[j] || _sy1[j] <= asy0) {
        continue;
      }

      const B = items[j];
      const aBehind = ax1 <= B.x0 + eps || ay1 <= B.y0 + eps || az1 <= B.z0 + eps;
      const bBehind = B.x1 <= ax0 + eps || B.y1 <= ay0 + eps || B.z1 <= az0 + eps;

      if ((aBehind && !bBehind) || (aBehind === bBehind && adepth <= _camDepth[j])) {
        _edgeTo[edgeCount] = j;
        _edgeNext[edgeCount] = _edgeHead[i];
        _edgeHead[i] = edgeCount++;
        _inDeg[j]++;
      } else {
        _edgeTo[edgeCount] = i;
        _edgeNext[edgeCount] = _edgeHead[j];
        _edgeHead[j] = edgeCount++;
        _inDeg[i]++;
      }
    }
  }

  // Kahn's topological sort with deterministic camDepth tie-breaking (and cycle-safe fallback)
  const sorted = new Array(n);
  for (let step = 0; step < n; step++) {
    let pickIdx = -1;
    let pickDeg = Infinity;
    let pickDepth = Infinity;
    for (let i = 0; i < n; i++) {
      if (_visited[i]) continue;
      const deg = _inDeg[i];
      const depth = _camDepth[i];
      if (deg < pickDeg || (deg === pickDeg && depth < pickDepth)) {
        pickIdx = i;
        pickDeg = deg;
        pickDepth = depth;
      }
    }
    _visited[pickIdx] = 1;
    sorted[step] = items[pickIdx];
    for (let e = _edgeHead[pickIdx]; e !== -1; e = _edgeNext[e]) {
      _inDeg[_edgeTo[e]]--;
    }
  }

  return sorted;
}

// Velocity helpers in 3D world units/s (substep-rate independent).
export function setPointVel3D(p, vx, vy, vz) {
  const spd = Math.hypot(vx, vy, vz);
  if (spd > MAX_SPEED_PX) {
    const s = MAX_SPEED_PX / spd;
    vx *= s;
    vy *= s;
    vz *= s;
  }
  p.px = p.x - vx * SUB;
  p.py = p.y - vy * SUB;
  p.pz = p.z - vz * SUB;
}

export function clampPointVel3D(p) {
  if (p.pin) return;
  const vx = p.x - p.px;
  const vy = p.y - p.py;
  const vz = p.z - p.pz;
  const spd = Math.hypot(vx, vy, vz);
  if (spd > MAX_STEP_VEL) {
    const s = MAX_STEP_VEL / spd;
    p.px = p.x - vx * s;
    p.py = p.y - vy * s;
    p.pz = p.z - vz * s;
  }
}

const SIGN_GRAVITY = 1550;
const SIGN_K_ROPE = 95;
const SIGN_C_ROPE = 10.5;
const SIGN_SNAP_STRETCH = 185;
const SIGN_INSTANT_SNAP_STRETCH = 360;
const SIGN_MAX_LIN_SPEED = 2400;
const SIGN_MAX_ANG_SPEED = 16;

function wrapAngle(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

// Physically ragdoll-able centerpiece countdown plaque hung on two flexible, snappable ropes.
export class SwingingSign {
  constructor() {
    this.restX = 640;
    this.restY = 122;
    this.w = 436;
    this.h = 148;
    this.ceilingY = 0;
    this.worldW = 1280;
    this.worldH = 720;
    this.hudBottom = 32;
    this.counterOnly = false;

    this.mass = 1.0;
    this.invMass = 1.0;
    this.invI = 12 / (this.w * this.w + this.h * this.h);

    this.dx = 0;
    this.dy = 0;
    this.angle = 0;
    this.vx = 0;
    this.vy = 0;
    this.vAngle = 0;

    this.ropes = [
      this._makeRope(-1),
      this._makeRope(1),
    ];
    this.reeling = false;
    this.reelLen = 20;
    this.settleTimer = 0;
    this.detachTimer = 0;
    this.bounceCooldown = 0;
  }

  _makeRope(side) {
    return {
      side,
      intact: true,
      strain: 0,
      visualStress: 0,
      stubX: 0,
      stubY: 0,
      stubVx: 0,
      stubVy: 0,
      ringStubAngle: Math.PI * 0.5,
      ringStubVel: 0,
    };
  }

  setAnchor(
    cx,
    cy,
    w = 436,
    h = 148,
    ceilingY = 0,
    worldW = this.worldW,
    worldH = this.worldH,
    counterOnly = false,
    hudBottom = 32
  ) {
    this.restX = cx;
    this.restY = cy;
    this.w = w;
    this.h = h;
    this.ceilingY = ceilingY;
    this.worldW = worldW;
    this.worldH = worldH;
    this.counterOnly = counterOnly;
    this.hudBottom = hudBottom;
    this.invI = 12 / (w * w + h * h);

    if (counterOnly) {
      for (const r of this.ropes) {
        r.intact = true;
        r.strain = 0;
        r.visualStress = 0;
      }
      this.reeling = false;
      this.settleTimer = 0;
      this.detachTimer = 0;
      this.angle = wrapAngle(this.angle);
    }

    // Keep sign inside visible viewport after resize
    const maxDx = Math.max(60, worldW * 0.5 - 24);
    const minDy = -cy + 16;
    const maxDy = Math.max(40, worldH - cy - 24);
    this.dx = clamp(this.dx, -maxDx, maxDx);
    this.dy = clamp(this.dy, minDy, maxDy);
  }

  get cx() {
    return this.restX + this.dx;
  }

  get cy() {
    return this.restY + this.dy;
  }

  getRingLocal(idx) {
    const halfW = this.w * 0.5;
    const halfH = this.h * 0.5;
    return {
      lx: idx === 0 ? -halfW + 44 : halfW - 44,
      ly: -halfH + 4,
    };
  }

  getAnchorWorld(idx) {
    const halfW = this.w * 0.5;
    return {
      x: this.restX + (idx === 0 ? -halfW + 44 : halfW - 44),
      y: this.ceilingY - 4,
    };
  }

  getRopeRestLen() {
    return Math.max(14, (this.restY - this.h * 0.5 + 4) - (this.ceilingY - 4));
  }

  get intactRopeCount() {
    return (this.ropes[0].intact ? 1 : 0) + (this.ropes[1].intact ? 1 : 0);
  }

  isLowOrDetached() {
    return (
      this.intactRopeCount < 2 ||
      this.reeling ||
      this.dy > 42 ||
      Math.hypot(this.dx, this.dy) > 54
    );
  }

  isActiveWeapon(isGrabbed = false) {
    return (
      isGrabbed ||
      this.intactRopeCount < 2 ||
      Math.hypot(this.dx, this.dy) > 28 ||
      Math.abs(this.angle) > 0.25 ||
      Math.hypot(this.vx, this.vy) > 170 ||
      Math.abs(this.vAngle) > 1.6
    );
  }

  containsWorldPoint(wx, wy, margin = 0) {
    const local = this.worldToLocal(wx, wy);
    return (
      Math.abs(local.x) <= this.w * 0.5 + margin &&
      Math.abs(local.y) <= this.h * 0.5 + margin
    );
  }

  applyImpulseAt(wx, wy, jx, jy) {
    const rx = wx - this.cx;
    const ry = wy - this.cy;
    this.vx += jx * this.invMass;
    this.vy += jy * this.invMass;
    this.vAngle += (rx * jy - ry * jx) * this.invI;
  }

  _initSnappedStub(rope, anchor, ringWorld) {
    const stubLen = Math.min(34, Math.max(18, this.getRopeRestLen() * 0.85));
    const dx = ringWorld.x - anchor.x;
    const dy = ringWorld.y - anchor.y;
    const d = Math.hypot(dx, dy) || 1;
    rope.stubX = anchor.x + (dx / d) * stubLen;
    rope.stubY = anchor.y + (dy / d) * stubLen;
    rope.stubVx = -(dx / d) * 140 + (Math.random() - 0.5) * 90;
    rope.stubVy = -(dy / d) * 140;
    rope.ringStubAngle = Math.atan2(anchor.y - ringWorld.y, anchor.x - ringWorld.x);
    rope.ringStubVel = (Math.random() - 0.5) * 12;
  }

  _updateBrokenStubs(dt) {
    const stubLen = Math.min(34, Math.max(18, this.getRopeRestLen() * 0.85));
    for (let k = 0; k < 2; k++) {
      const rope = this.ropes[k];
      if (rope.intact || this.reeling) continue;
      const anchor = this.getAnchorWorld(k);
      // Simple pendulum stub hanging from ceiling anchor
      rope.stubVy += 1100 * dt;
      rope.stubVx *= Math.pow(0.18, dt);
      rope.stubVy *= Math.pow(0.18, dt);
      rope.stubX += rope.stubVx * dt;
      rope.stubY += rope.stubVy * dt;
      const dx = rope.stubX - anchor.x;
      const dy = rope.stubY - anchor.y;
      const d = Math.hypot(dx, dy) || 1e-4;
      if (d > stubLen) {
        const nx = dx / d;
        const ny = dy / d;
        rope.stubX = anchor.x + nx * stubLen;
        rope.stubY = anchor.y + ny * stubLen;
        const vn = rope.stubVx * nx + rope.stubVy * ny;
        if (vn > 0) {
          rope.stubVx -= nx * vn;
          rope.stubVy -= ny * vn;
        }
      }
      // Short dangling tail attached to the sign's brass ring
      const diff = wrapAngle(Math.PI * 0.5 - rope.ringStubAngle);
      rope.ringStubVel += (diff * 26 - this.vx * 0.015 - rope.ringStubVel * 5.5) * dt;
      rope.ringStubAngle += rope.ringStubVel * dt;
    }
  }

  update(dt, grabs = null, onEvent = null) {
    if (this.bounceCooldown > 0) this.bounceCooldown = Math.max(0, this.bounceCooldown - dt);

    const isGrabbed = Boolean(grabs && grabs.size > 0);
    if (isGrabbed && this.reeling) {
      this.reeling = false;
    }

    const baseRopeLen = this.getRopeRestLen();
    const staticSag = SIGN_GRAVITY / (2 * SIGN_K_ROPE);
    const effectiveRestLen = Math.max(2, baseRopeLen - staticSag);

    // 1. Gravity
    this.vy += SIGN_GRAVITY * dt;

    // 2. Hanging Ropes (either reeling back up or normal 0/1/2 intact ropes)
    if (this.reeling) {
      this.reelLen = Math.max(effectiveRestLen, this.reelLen - 480 * dt);
      const wAng = wrapAngle(this.angle);
      this.angle = wAng;
      // Gentle righting torque so an upside-down sign flips cleanly upright as it reels in
      this.vAngle += (-wAng * 26 - this.vAngle * 4.5) * dt;

      for (let k = 0; k < 2; k++) {
        const ringL = this.getRingLocal(k);
        const wp = this.localToWorld(ringL.lx, ringL.ly);
        const anchor = this.getAnchorWorld(k);
        const dx = wp.x - anchor.x;
        const dy = wp.y - anchor.y;
        const dist = Math.hypot(dx, dy);
        if (dist > this.reelLen) {
          const nx = dx / dist;
          const ny = dy / dist;
          const stretch = dist - this.reelLen;
          const rx = wp.x - this.cx;
          const ry = wp.y - this.cy;
          const vn = (this.vx - this.vAngle * ry) * nx + (this.vy + this.vAngle * rx) * ny;
          const F = Math.max(0, SIGN_K_ROPE * 0.85 * stretch + SIGN_C_ROPE * 1.55 * vn);
          this.vx -= nx * F * dt * this.invMass;
          this.vy -= ny * F * dt * this.invMass;
          this.vAngle -= (rx * ny - ry * nx) * F * dt * this.invI;
        }
      }

      if (this.reelLen <= effectiveRestLen + 1.5 && Math.hypot(this.dx, this.dy) < 28 && Math.abs(wAng) < 0.35) {
        this.reeling = false;
        for (const r of this.ropes) {
          r.intact = true;
          r.strain = 0;
          r.visualStress = 0;
        }
        onEvent?.({ type: 'reattach', x: this.cx, y: this.cy - this.h * 0.5 });
      }
    } else {
      for (let k = 0; k < 2; k++) {
        const rope = this.ropes[k];
        if (!rope.intact) continue;

        const ringL = this.getRingLocal(k);
        const wp = this.localToWorld(ringL.lx, ringL.ly);
        const anchor = this.getAnchorWorld(k);
        const dx = wp.x - anchor.x;
        const dy = wp.y - anchor.y;
        const dist = Math.hypot(dx, dy);

        if (dist > effectiveRestLen) {
          const nx = dx / dist;
          const ny = dy / dist;
          const stretch = dist - effectiveRestLen;
          const rx = wp.x - this.cx;
          const ry = wp.y - this.cy;
          const vn = (this.vx - this.vAngle * ry) * nx + (this.vy + this.vAngle * rx) * ny;
          const F = Math.max(0, SIGN_K_ROPE * stretch + SIGN_C_ROPE * vn);

          this.vx -= nx * F * dt * this.invMass;
          this.vy -= ny * F * dt * this.invMass;
          this.vAngle -= (rx * ny - ry * nx) * F * dt * this.invI;

          const stretchStress = this.counterOnly
            ? clamp((stretch - 28) / 170, 0, 0.72)
            : clamp((stretch - 28) / (SIGN_SNAP_STRETCH - 28), 0, 0.85);
          rope.visualStress = Math.max(stretchStress, rope.strain);

          const excess = stretch - SIGN_SNAP_STRETCH;
          if (!this.counterOnly && excess > 0) {
            // Takes real effort: steady hard pulling + violent jerks gradually fray the rope until it snaps!
            const jerkRate = Math.max(0, vn) * 0.0014;
            rope.strain += dt * (0.55 + excess * 0.011 + jerkRate);
            if (rope.strain >= 1 || stretch > SIGN_INSTANT_SNAP_STRETCH) {
              rope.intact = false;
              rope.strain = 0;
              rope.visualStress = 0;
              this._initSnappedStub(rope, anchor, wp);
              this.settleTimer = 0;
              this.detachTimer = 0;
              onEvent?.({ type: 'snap', side: rope.side, x: wp.x, y: wp.y, anchorX: anchor.x, anchorY: anchor.y });
            }
          } else {
            // Fray decays slowly between tugs so repeated yanks wear the rope down!
            rope.strain = Math.max(0, rope.strain - dt * 0.42);
          }
        } else {
          rope.strain = Math.max(0, rope.strain - dt * 0.48);
          rope.visualStress = Math.max(rope.strain, Math.max(0, rope.visualStress - dt * 5));
        }
      }
      this._updateBrokenStubs(dt);
    }

    // 3. Exact 2x2 Box2D-style MouseJoint for every active pointer holding the sign
    if (isGrabbed) {
      const gamma = 0.032;
      const maxJ = 300;
      for (const gr of grabs.values()) {
        const wp = this.localToWorld(gr.lx, gr.ly);
        const rx = wp.x - this.cx;
        const ry = wp.y - this.cy;
        const ex = gr.tx - wp.x;
        const ey = gr.ty - wp.y;
        const vpx = this.vx - this.vAngle * ry;
        const vpy = this.vy + this.vAngle * rx;

        const bx = ex * 26 - vpx * 0.65;
        const by = ey * 26 - vpy * 0.65;

        const k11 = this.invMass + this.invI * ry * ry + gamma;
        const k12 = -this.invI * rx * ry;
        const k22 = this.invMass + this.invI * rx * rx + gamma;
        const det = k11 * k22 - k12 * k12;
        if (det > 1e-9) {
          let jx = (k22 * bx - k12 * by) / det;
          let jy = (-k12 * bx + k11 * by) / det;
          const jMag = Math.hypot(jx, jy);
          if (jMag > maxJ) {
            const s = maxJ / jMag;
            jx *= s;
            jy *= s;
          }
          this.vx += jx * this.invMass;
          this.vy += jy * this.invMass;
          this.vAngle += (rx * jy - ry * jx) * this.invI;
        }
      }
    }

    // 4. Air drag, speed clamps & integration
    const intactCount = this.intactRopeCount;
    const linDamp = Math.pow(intactCount === 2 && !isGrabbed ? 0.14 : 0.48, dt);
    const angDamp = Math.pow(intactCount === 2 && !isGrabbed ? 0.12 : 0.34, dt);
    this.vx *= linDamp;
    this.vy *= linDamp;
    this.vAngle *= angDamp;

    const linSpd = Math.hypot(this.vx, this.vy);
    if (linSpd > SIGN_MAX_LIN_SPEED) {
      const s = SIGN_MAX_LIN_SPEED / linSpd;
      this.vx *= s;
      this.vy *= s;
    }
    this.vAngle = clamp(this.vAngle, -SIGN_MAX_ANG_SPEED, SIGN_MAX_ANG_SPEED);

    this.dx += this.vx * dt;
    this.dy += this.vy * dt;
    this.angle += this.vAngle * dt;

    // 5. Rigid-body 4-corner collisions against the viewport box (so it tumbles & bounces cleanly on screen!)
    const halfW = this.w * 0.5;
    const halfH = this.h * 0.5;
    const minX = this.counterOnly ? 4 : 8;
    const maxX = this.worldW - (this.counterOnly ? 4 : 8);
    const minY = this.counterOnly ? 4 : (intactCount > 0 ? -55 : 8);
    const maxY = this.counterOnly
      ? this.worldH - 4
      : this.worldH - Math.max(14, this.hudBottom * 0.45);

    const corners = [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH],
    ];
    let maxBounceSpd = 0;
    let bounceX = this.cx;
    let bounceY = this.cy;

    for (let c = 0; c < 4; c++) {
      const wp = this.localToWorld(corners[c][0], corners[c][1]);
      let nx = 0;
      let ny = 0;
      let pen = 0;
      if (wp.x < minX) {
        nx = 1; pen = minX - wp.x;
      } else if (wp.x > maxX) {
        nx = -1; pen = wp.x - maxX;
      }
      if (pen > 0) {
        const hitSpd = this._resolveBoundaryContact(wp.x, wp.y, nx, ny, pen, 0.38, 0.32);
        if (hitSpd > maxBounceSpd) { maxBounceSpd = hitSpd; bounceX = wp.x; bounceY = wp.y; }
      }

      const wp2 = this.localToWorld(corners[c][0], corners[c][1]);
      nx = 0; ny = 0; pen = 0;
      if (wp2.y < minY) {
        ny = 1; pen = minY - wp2.y;
      } else if (wp2.y > maxY) {
        ny = -1; pen = wp2.y - maxY;
      }
      if (pen > 0) {
        const hitSpd = this._resolveBoundaryContact(wp2.x, wp2.y, nx, ny, pen, 0.38, 0.42);
        if (hitSpd > maxBounceSpd) { maxBounceSpd = hitSpd; bounceX = wp2.x; bounceY = wp2.y; }
      }
    }

    if (maxBounceSpd > 210 && this.bounceCooldown <= 0) {
      this.bounceCooldown = 0.09;
      onEvent?.({ type: 'bounce', x: bounceX, y: bounceY, speed: maxBounceSpd });
    }

    // 6. Auto-rehook (when dropped back near hooks) & gentle auto-reel after resting detached
    if (intactCount < 2 && !this.reeling && !isGrabbed) {
      const wAng = wrapAngle(this.angle);
      const curSpd = Math.hypot(this.vx, this.vy);

      if (intactCount === 0 && Math.hypot(this.dx, this.dy) < 48 && Math.abs(wAng) < 0.55 && curSpd < 340) {
        this.ropes[0].intact = true;
        this.ropes[1].intact = true;
        this.angle = wAng;
        this.settleTimer = 0;
        this.detachTimer = 0;
        onEvent?.({ type: 'reattach', x: this.cx, y: this.cy - halfH });
      } else if (intactCount === 1 && curSpd < 280) {
        const brokenIdx = this.ropes[0].intact ? 1 : 0;
        const ringL = this.getRingLocal(brokenIdx);
        const wp = this.localToWorld(ringL.lx, ringL.ly);
        const anchor = this.getAnchorWorld(brokenIdx);
        if (Math.hypot(wp.x - anchor.x, wp.y - anchor.y) < baseRopeLen + 16) {
          this.ropes[brokenIdx].intact = true;
          this.angle = wAng;
          this.settleTimer = 0;
          this.detachTimer = 0;
          onEvent?.({ type: 'reattach', x: wp.x, y: wp.y });
        }
      }

      if (this.intactRopeCount < 2) {
        this.detachTimer += dt;
        if (curSpd < 85 && Math.abs(this.vAngle) < 0.85) {
          this.settleTimer += dt;
        } else {
          this.settleTimer = Math.max(0, this.settleTimer - dt * 0.5);
        }

        const settleLimit = intactCount === 0 ? 4.5 : 5.5;
        if (this.settleTimer >= settleLimit || this.detachTimer >= 11.5) {
          const r0 = this.localToWorld(this.getRingLocal(0).lx, this.getRingLocal(0).ly);
          const r1 = this.localToWorld(this.getRingLocal(1).lx, this.getRingLocal(1).ly);
          const a0 = this.getAnchorWorld(0);
          const a1 = this.getAnchorWorld(1);
          this.reelLen = Math.max(
            effectiveRestLen,
            Math.hypot(r0.x - a0.x, r0.y - a0.y),
            Math.hypot(r1.x - a1.x, r1.y - a1.y)
          );
          this.angle = wrapAngle(this.angle);
          this.reeling = true;
          this.settleTimer = 0;
          this.detachTimer = 0;
          onEvent?.({ type: 'reelStart', x: this.cx, y: this.cy });
        }
      }
    } else if (isGrabbed) {
      this.settleTimer = 0;
      this.detachTimer = 0;
    }

    // 7. Keep angle wrapped cleanly when idle on both ropes
    if (intactCount === 2 && !isGrabbed && !this.reeling) {
      const wAng = wrapAngle(this.angle);
      if (Math.hypot(this.dx, this.dy) < 0.2 && Math.abs(wAng) < 0.002 && Math.hypot(this.vx, this.vy) < 1.2 && Math.abs(this.vAngle) < 0.015) {
        this.dx *= 0.85;
        this.dy *= 0.85;
        this.angle = wAng * 0.85;
        this.vx *= 0.8;
        this.vy *= 0.8;
        this.vAngle *= 0.8;
      }
    }
  }

  _resolveBoundaryContact(wx, wy, nx, ny, pen, restitution, friction) {
    const rx = wx - this.cx;
    const ry = wy - this.cy;
    const rn = rx * ny - ry * nx;
    const kN = this.invMass + rn * rn * this.invI;

    // Positional push-out with natural rotational yield
    const corr = (pen * 0.82) / kN;
    this.dx += nx * corr * this.invMass;
    this.dy += ny * corr * this.invMass;
    this.angle += rn * corr * this.invI;

    const vpx = this.vx - this.vAngle * ry;
    const vpy = this.vy + this.vAngle * rx;
    const vn = vpx * nx + vpy * ny;
    if (vn >= 0) return 0;

    const jn = -(1 + restitution) * vn / kN;
    this.vx += nx * jn * this.invMass;
    this.vy += ny * jn * this.invMass;
    this.vAngle += rn * jn * this.invI;

    // Tangential friction along boundary
    const tx = -ny;
    const ty = nx;
    const vt = (this.vx - this.vAngle * ry) * tx + (this.vy + this.vAngle * rx) * ty;
    const rt = rx * ty - ry * tx;
    const kT = this.invMass + rt * rt * this.invI;
    const jt = clamp(-vt / kT, -jn * friction, jn * friction);
    this.vx += tx * jt * this.invMass;
    this.vy += ty * jt * this.invMass;
    this.vAngle += rt * jt * this.invI;

    return -vn;
  }

  worldToLocal(wx, wy) {
    const rx = wx - this.cx;
    const ry = wy - this.cy;
    const c = Math.cos(-this.angle);
    const s = Math.sin(-this.angle);
    return {
      x: rx * c - ry * s,
      y: rx * s + ry * c,
    };
  }

  localToWorld(lx, ly) {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    return {
      x: this.cx + lx * c - ly * s,
      y: this.cy + lx * s + ly * c,
    };
  }

  // Collide a 3D ragdoll point (projected to screen space) against the hanging/ragdoll countdown sign
  collideIsoPoint(pt, iso, dt = SUB, restitution = 0.40) {
    const lowAllowed = this.isLowOrDetached();
    // Only collide at floor height when the sign itself has been pulled down / detached
    if (!lowAllowed && pt.z < 110) return null;

    const cur = isoToScreen(iso, pt.x, pt.y, pt.z);
    const prev = isoToScreen(iso, pt.px, pt.py, pt.pz);
    const svx = cur.sx - prev.sx;
    const svy = cur.sy - prev.sy;

    const signPtVx = (this.vx - this.vAngle * (cur.sy - this.cy)) * dt;
    const signPtVy = (this.vy + this.vAngle * (cur.sx - this.cx)) * dt;

    // Avoid jittering against corpses resting on the floor when a fallen sign is also sitting still
    if (pt.z < 110 && Math.hypot(svx, svy) / dt < 90 && Math.hypot(signPtVx, signPtVy) / dt < 90) {
      return null;
    }

    const halfW = this.w * 0.5;
    const halfH = this.h * 0.5;
    const local = this.worldToLocal(cur.sx, cur.sy);

    const penX = halfW + pt.r - Math.abs(local.x);
    const penY = halfH + pt.r - Math.abs(local.y);
    if (penX <= 0 || penY <= 0) return null;

    let lnx = 0;
    let lny = 0;
    let pushX = 0;
    let pushY = 0;
    if (penX < penY) {
      lnx = local.x >= 0 ? 1 : -1;
      pushX = lnx * penX;
    } else {
      lny = local.y >= 0 ? 1 : -1;
      pushY = lny * penY;
    }

    const cosA = Math.cos(this.angle);
    const sinA = Math.sin(this.angle);
    const wnx = lnx * cosA - lny * sinA;
    const wny = lnx * sinA + lny * cosA;
    const wPushX = pushX * cosA - pushY * sinA;
    const wPushY = pushX * sinA + pushY * cosA;

    const rvx = svx - signPtVx;
    const rvy = svy - signPtVy;
    const vn = rvx * wnx + rvy * wny;
    let impactSpeed = 0;

    if (!pt.pin) {
      const pushIsoX = wPushX / (2 * iso.isoX);
      pt.x += pushIsoX;
      pt.y -= pushIsoX;
      pt.z = Math.max(pt.r, pt.z - wPushY);
    }

    if (vn < 0) {
      impactSpeed = -vn / dt;
      if (!pt.pin) {
        const bounceSvx = -wnx * vn * (1 + restitution);
        const bounceSvy = -wny * vn * (1 + restitution);
        const dvIso = bounceSvx / (2 * iso.isoX);
        pt.px -= dvIso;
        pt.py += dvIso;
        pt.pz += bounceSvy;
      }
      if (impactSpeed > 180) {
        const kick = Math.min(260, impactSpeed * 0.14);
        this.applyImpulseAt(cur.sx, cur.sy, -wnx * kick * 0.65, -wny * kick * 0.45);
      }
    }

    return {
      impactSpeed,
      localX: clamp(local.x, -halfW, halfW),
      localY: clamp(local.y, -halfH, halfH),
      nx: wnx,
      ny: wny,
      sx: cur.sx,
      sy: cur.sy,
    };
  }
}
