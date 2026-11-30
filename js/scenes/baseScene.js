// Shared BaseIsoScene for 2.5D Isometric North Pole dioramas:
// Responsive framing across desktop & mobile, starry backdrop, isometric polygon/box
// primitives, swinging Christmas countdown sign, incident counter plaque, and
// reusable 3D solid-box collision helpers.

import { getChristmasCountdown, pad2 } from '../countdown.js';
import { isoToScreen } from '../physics.js';

export const INK = '#2a1710';

export class BaseIsoScene {
  constructor(meta = {}) {
    this.id = meta.id ?? 'base';
    this.name = meta.name ?? 'North Pole';
    this.shortName = meta.shortName ?? 'North Pole';
    this.plaqueTitle = meta.plaqueTitle ?? 'NORTH POLE INCIDENTS';
    this.hintText = meta.hintText ?? 'psst… you can pick them up';
    this.spawnLabel = meta.spawnLabel ?? 'Spawn';
    this.spawnLabelShort = meta.spawnLabelShort ?? 'Spawn';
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
    const bgGrad = ctx.createRadialGradient(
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
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, worldW, worldH);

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

    ctx.fillStyle = '#b9763c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 20); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = '#7e4820';
    ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.roundRect(-halfW + 11, -halfH + 11, sign.w - 22, sign.h - 22, 13); ctx.fill(); ctx.stroke();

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
