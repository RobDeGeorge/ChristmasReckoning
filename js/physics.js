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

// Exact 3D AABB topological painter's sort for 2.5D isometric projection (camera along +X, +Y, +Z).
// Eliminates single-scalar (x + y) sorting glitches around rectangular furniture (fireplace/chimney,
// workbench/saw, candy-cane spikes, crusher press) and lets elves walk cleanly in front of, behind,
// or rest directly on top of 3D objects!
export function sortIsoRenderables(items, iso) {
  const n = items.length;
  if (n <= 1) return items;

  const { originX, originY, isoX, isoY } = iso;
  const boxes = new Array(n);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    boxes[i] = {
      x0: it.x0, x1: it.x1,
      y0: it.y0, y1: it.y1,
      z0: it.z0, z1: it.z1,
      // Exact 2D screen bounding box of the 3D AABB
      sx0: originX + (it.x0 - it.y1) * isoX,
      sx1: originX + (it.x1 - it.y0) * isoX,
      sy0: originY + (it.x0 + it.y0) * isoY - it.z1,
      sy1: originY + (it.x1 + it.y1) * isoY - it.z0,
      camDepth: (it.x0 + it.x1 + it.y0 + it.y1 + it.z0 + it.z1) * 0.5 + (it.sortTie ?? i) * 1e-4,
    };
  }

  const adj = Array.from({ length: n }, () => []);
  const inDeg = new Int32Array(n);
  const eps = 1.5;

  for (let i = 0; i < n; i++) {
    const A = boxes[i];
    for (let j = i + 1; j < n; j++) {
      const B = boxes[j];
      // Only constrain draw order when 2D screen silhouettes actually overlap!
      if (A.sx1 <= B.sx0 || B.sx1 <= A.sx0 || A.sy1 <= B.sy0 || B.sy1 <= A.sy0) {
        continue;
      }

      const aBehindX = A.x1 <= B.x0 + eps;
      const bBehindX = B.x1 <= A.x0 + eps;
      const aBehindY = A.y1 <= B.y0 + eps;
      const bBehindY = B.y1 <= A.y0 + eps;
      const aBehindZ = A.z1 <= B.z0 + eps;
      const bBehindZ = B.z1 <= A.z0 + eps;

      const aBehind = aBehindX || aBehindY || aBehindZ;
      const bBehind = bBehindX || bBehindY || bBehindZ;

      if (aBehind && !bBehind) {
        adj[i].push(j);
        inDeg[j]++;
      } else if (bBehind && !aBehind) {
        adj[j].push(i);
        inDeg[i]++;
      } else if (A.camDepth <= B.camDepth) {
        adj[i].push(j);
        inDeg[j]++;
      } else {
        adj[j].push(i);
        inDeg[i]++;
      }
    }
  }

  // Kahn's topological sort with deterministic camDepth tie-breaking (and cycle-safe fallback)
  const visited = new Uint8Array(n);
  const sorted = new Array(n);
  for (let step = 0; step < n; step++) {
    let pickIdx = -1;
    let pickDeg = Infinity;
    let pickDepth = Infinity;
    for (let i = 0; i < n; i++) {
      if (visited[i]) continue;
      const deg = inDeg[i];
      const depth = boxes[i].camDepth;
      if (deg < pickDeg || (deg === pickDeg && depth < pickDepth)) {
        pickIdx = i;
        pickDeg = deg;
        pickDepth = depth;
      }
    }
    visited[pickIdx] = 1;
    sorted[step] = items[pickIdx];
    const outs = adj[pickIdx];
    for (let k = 0; k < outs.length; k++) {
      inDeg[outs[k]]--;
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

// Physically swinging centerpiece countdown plaque hung above the isometric workshop.
export class SwingingSign {
  constructor() {
    this.restX = 640;
    this.restY = 122;
    this.w = 436;
    this.h = 148;

    this.dx = 0;
    this.dy = 0;
    this.angle = 0;
    this.vx = 0;
    this.vy = 0;
    this.vAngle = 0;
  }

  setAnchor(cx, cy, w = 436, h = 148) {
    this.restX = cx;
    this.restY = cy;
    this.w = w;
    this.h = h;
  }

  get cx() {
    return this.restX + this.dx;
  }

  get cy() {
    return this.restY + this.dy;
  }

  update(dt) {
    const kPos = 55;
    const dPos = 6.2;
    const kAng = 68;
    const dAng = 5.4;

    const ax = -kPos * this.dx - dPos * this.vx;
    const ay = -kPos * this.dy - dPos * this.vy;
    const aAng = -kAng * this.angle - dAng * this.vAngle;

    this.vx += ax * dt;
    this.vy += ay * dt;
    this.vAngle += aAng * dt;

    this.dx += this.vx * dt;
    this.dy += this.vy * dt;
    this.angle += this.vAngle * dt;

    this.dx = clamp(this.dx, -65, 65);
    this.dy = clamp(this.dy, -30, 42);
    this.angle = clamp(this.angle, -0.34, 0.34);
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

  // Collide a 3D ragdoll point (projected to screen space) against the hanging countdown sign
  // when the point is airborne high enough near the back/upper half of the workshop!
  collideIsoPoint(pt, iso, dt = SUB, restitution = 0.40) {
    // Only collide when the point is actually flying up in the air (never walking on the floor!)
    if (pt.z < 110) return null;

    const cur = isoToScreen(iso, pt.x, pt.y, pt.z);
    const prev = isoToScreen(iso, pt.px, pt.py, pt.pz);
    const svx = cur.sx - prev.sx;
    const svy = cur.sy - prev.sy;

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

    const vn = svx * wnx + svy * wny;
    let impactSpeed = 0;

    if (!pt.pin) {
      // Push out primarily via horizontal screen-X and vertical height Z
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
        this.vx -= wnx * kick * 0.65;
        this.vy -= wny * kick * 0.45;
        const torque = (local.x * (-lny * kick) - local.y * (-lnx * kick)) * 0.000085;
        this.vAngle += torque;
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
