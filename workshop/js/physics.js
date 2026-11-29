// 120 Hz Verlet ragdoll primitives, 2-bone analytical IK, and swinging countdown sign physics.

export const SUB = 1 / 120;          // physics substep in seconds (120 Hz)
export const GRAVITY = 2600;         // logical px/s^2 (snappy, weighty ragdoll feel)
export const MAX_SPEED_PX = 3400;    // logical px/s clamp on release/integration
export const MAX_STEP_VEL = MAX_SPEED_PX * SUB;

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

// Analytical 2-bone inverse kinematics for crisp knees and elbows.
export function solveIK(ax, ay, cx, cy, l1, l2, bend) {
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

// Velocity helpers in logical px/s (substep-rate independent).
export function setPointVelPx(p, vxPx, vyPx) {
  const spd = Math.hypot(vxPx, vyPx);
  if (spd > MAX_SPEED_PX) {
    const s = MAX_SPEED_PX / spd;
    vxPx *= s;
    vyPx *= s;
  }
  p.px = p.x - vxPx * SUB;
  p.py = p.y - vyPx * SUB;
}

export function addPointImpulsePx(p, ixPx, iyPx) {
  if (p.pin) return;
  p.px -= ixPx * SUB;
  p.py -= iyPx * SUB;
  const vx = p.x - p.px;
  const vy = p.y - p.py;
  const spd = Math.hypot(vx, vy);
  if (spd > MAX_STEP_VEL) {
    const s = MAX_STEP_VEL / spd;
    p.px = p.x - vx * s;
    p.py = p.y - vy * s;
  }
}

export function getPointVelPx(p) {
  return {
    vx: (p.x - p.px) / SUB,
    vy: (p.y - p.py) / SUB,
  };
}

// Physically swinging centerpiece countdown plaque hung from two ropes.
export class SwingingSign {
  constructor() {
    this.restX = 640;
    this.restY = 232;
    this.w = 456;
    this.h = 166;

    // Displacement & angle spring state
    this.dx = 0;
    this.dy = 0;
    this.angle = 0;
    this.vx = 0;
    this.vy = 0;
    this.vAngle = 0;
  }

  setAnchor(cx, cy) {
    this.restX = cx;
    this.restY = cy;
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

    // Keep excursions natural so hanging ropes never invert
    this.dx = clamp(this.dx, -70, 70);
    this.dy = clamp(this.dy, -35, 45);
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

  // Collide a ragdoll point { x, y, px, py, r, pin } against the rotated rectangular sign.
  // Returns null if no collision, or { impactSpeed, localX, localY, nx, ny } if hit.
  collidePoint(pt, dt = SUB, restitution = 0.38) {
    const halfW = this.w * 0.5;
    const halfH = this.h * 0.5;
    const local = this.worldToLocal(pt.x, pt.y);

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

    const vx = pt.x - pt.px;
    const vy = pt.y - pt.py;
    const vn = vx * wnx + vy * wny;

    if (!pt.pin) {
      pt.x += wPushX;
      pt.y += wPushY;
    }

    let impactSpeed = 0;
    if (vn < 0) {
      impactSpeed = -vn / dt; // logical px/s

      if (!pt.pin) {
        const tx = -wny;
        const ty = wnx;
        const vt = vx * tx + vy * ty;
        const newVn = -vn * restitution;
        const newVt = vt * 0.85;
        pt.px = pt.x - (wnx * newVn + tx * newVt);
        pt.py = pt.y - (wny * newVn + ty * newVt);
      }

      // Kick the hanging sign proportionally to impact speed (scaled cleanly for 120 Hz)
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
    };
  }
}
