// Lightweight 2D Verlet physics primitives + swinging countdown sign physics.

export const GRAVITY = 1520; // logical px/s^2
export const FIXED_DT = 1 / 60;
export const MAX_NODE_SPEED = 42; // logical px per fixed step (~2520 px/s)

export class VerletPoint {
  constructor(x, y, radius = 6, mass = 1, label = '') {
    this.x = x;
    this.y = y;
    this.oldX = x;
    this.oldY = y;
    this.radius = radius;
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;
    this.pinned = false;
    this.label = label;
    this.bleedTimer = 0; // leaks blood droplets when > 0 (severed stump or wound)
    this.isStump = false;
    this.impaledOn = null; // reference to candy-cane spike if impaled
    this.lastImpactTime = 0;
  }

  get vx() {
    return this.x - this.oldX;
  }

  get vy() {
    return this.y - this.oldY;
  }

  setVelocity(vx, vy) {
    const clampedVx = Math.max(-MAX_NODE_SPEED, Math.min(MAX_NODE_SPEED, vx));
    const clampedVy = Math.max(-MAX_NODE_SPEED, Math.min(MAX_NODE_SPEED, vy));
    this.oldX = this.x - clampedVx;
    this.oldY = this.y - clampedVy;
  }

  addImpulse(ix, iy) {
    if (this.pinned) return;
    this.oldX -= ix;
    this.oldY -= iy;
  }

  integrate(dt, gravityScale = 1, damping = 0.994) {
    if (this.pinned) {
      this.oldX = this.x;
      this.oldY = this.y;
      return;
    }
    let vx = (this.x - this.oldX) * damping;
    let vy = (this.y - this.oldY) * damping;

    // Speed cap prevents tunneling
    const spd = Math.hypot(vx, vy);
    if (spd > MAX_NODE_SPEED) {
      const s = MAX_NODE_SPEED / spd;
      vx *= s;
      vy *= s;
    }

    this.oldX = this.x;
    this.oldY = this.y;
    this.x += vx;
    this.y += vy + GRAVITY * gravityScale * dt * dt;
  }
}

export class StickConstraint {
  constructor(a, b, length = null, options = {}) {
    this.a = a;
    this.b = b;
    this.length = length !== null ? length : Math.hypot(b.x - a.x, b.y - a.y);
    this.stiffness = options.stiffness ?? 1.0;
    this.minOnly = options.minOnly ?? false; // for soft angular brace
    this.maxOnly = options.maxOnly ?? false;
    this.structural = options.structural ?? true; // false for posture braces
    this.tearable = options.tearable ?? false;
    this.tearGroup = options.tearGroup ?? null; // e.g. 'neck', 'lArm', 'rArm', 'lLeg', 'rLeg', 'waist'
    this.broken = false;
  }

  solve() {
    if (this.broken) return;
    const dx = this.b.x - this.a.x;
    const dy = this.b.y - this.a.y;
    const dist = Math.hypot(dx, dy) || 0.0001;

    if (this.minOnly && dist >= this.length) return;
    if (this.maxOnly && dist <= this.length) return;

    const diff = (this.length - dist) / dist;
    const wA = this.a.pinned ? 0 : this.a.invMass;
    const wB = this.b.pinned ? 0 : this.b.invMass;
    const wSum = wA + wB;
    if (wSum === 0) return;

    const factor = diff * this.stiffness;
    const ox = dx * factor;
    const oy = dy * factor;

    this.a.x -= ox * (wA / wSum);
    this.a.y -= oy * (wA / wSum);
    this.b.x += ox * (wB / wSum);
    this.b.y += oy * (wB / wSum);
  }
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
    // Spring back to hanging rest pose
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

    // Clamp extreme excursions so ropes don't look broken
    this.dx = Math.max(-70, Math.min(70, this.dx));
    this.dy = Math.max(-35, Math.min(45, this.dy));
    this.angle = Math.max(-0.34, Math.min(0.34, this.angle));
  }

  // Transform world point -> sign local coords (origin at sign center)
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

  // Collide a VerletPoint against the rotated rectangular sign box.
  // Returns null if no collision, or { impactSpeed, localX, localY, nx, ny } if hit.
  collidePoint(pt, restitution = 0.42) {
    const halfW = this.w * 0.5;
    const halfH = this.h * 0.5;
    const local = this.worldToLocal(pt.x, pt.y);

    const penX = halfW + pt.radius - Math.abs(local.x);
    const penY = halfH + pt.radius - Math.abs(local.y);
    if (penX <= 0 || penY <= 0) return null;

    // Push out along shallowest local axis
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

    const vx = pt.vx;
    const vy = pt.vy;
    const vn = vx * wnx + vy * wny; // negative if moving into surface

    pt.x += wPushX;
    pt.y += wPushY;

    let impactSpeed = 0;
    if (vn < 0) {
      impactSpeed = -vn / FIXED_DT; // logical px/s
      // Bounce & surface friction
      const tx = -wny;
      const ty = wnx;
      const vt = vx * tx + vy * ty;
      const newVn = -vn * restitution;
      const newVt = vt * 0.84;
      pt.oldX = pt.x - (wnx * newVn + tx * newVt);
      pt.oldY = pt.y - (wny * newVn + ty * newVt);

      // Transfer kick to the hanging sign!
      const kick = Math.min(260, impactSpeed * 0.16);
      this.vx -= wnx * kick * 0.7;
      this.vy -= wny * kick * 0.5;
      // Torque: r x F
      const torque = (local.x * (-lny * kick) - local.y * (-lnx * kick)) * 0.000085;
      this.vAngle += torque;
    }

    return {
      impactSpeed,
      localX: Math.max(-halfW, Math.min(halfW, local.x)),
      localY: Math.max(-halfH, Math.min(halfH, local.y)),
      nx: wnx,
      ny: wny,
    };
  }
}

// Helper: distance from point to line segment
export function distPointToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}
