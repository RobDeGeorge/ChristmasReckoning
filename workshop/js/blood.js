// Isometric 2.5D persistent cartoon blood/scorch splatter layers, 3D projected particles,
// drips, comic onomatopoeia popups, and head-tracking elf speech bubbles.

import { isoToScreen } from './physics.js';

const BLOOD_PALETTE = ['#cc1118', '#b50c14', '#df1c24', '#940910', '#e8292f'];
const SPARK_PALETTE = ['#ffe066', '#ff9f1c', '#ffffff', '#ff595e'];
const FIRE_PALETTE = ['#ffea00', '#ff9e00', '#ff5400', '#e52521'];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class EffectsManager {
  constructor(worldW, worldH, signW, signH) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.signW = signW;
    this.signH = signH;

    // Persistent splatter canvas for isometric floor & back walls
    this.roomCanvas = document.createElement('canvas');
    this.roomCanvas.width = Math.ceil(worldW);
    this.roomCanvas.height = Math.ceil(worldH);
    this.roomCtx = this.roomCanvas.getContext('2d');

    // Persistent splatter canvas clipped to the swinging countdown sign
    this.signCanvas = document.createElement('canvas');
    this.signCanvas.width = Math.ceil(signW);
    this.signCanvas.height = Math.ceil(signH);
    this.signCtx = this.signCanvas.getContext('2d');

    this.particles = [];
    this.drips = [];
    this.popups = [];
    this.screenShake = 0;
  }

  resize(newW, newH, signW = this.signW, signH = this.signH) {
    const w = Math.ceil(newW);
    const h = Math.ceil(newH);
    if (w !== this.roomCanvas.width || h !== this.roomCanvas.height) {
      const oldCanvas = this.roomCanvas;
      const oldW = oldCanvas.width;
      const oldH = oldCanvas.height;

      const next = document.createElement('canvas');
      next.width = w;
      next.height = h;
      const ctx = next.getContext('2d');

      const offsetX = Math.round((w - oldW) * 0.5);
      const offsetY = h - oldH;
      ctx.drawImage(oldCanvas, offsetX, offsetY);

      this.roomCanvas = next;
      this.roomCtx = ctx;
      this.worldW = newW;
      this.worldH = newH;
    }

    const sw = Math.ceil(signW);
    const sh = Math.ceil(signH);
    if (sw !== this.signCanvas.width || sh !== this.signCanvas.height) {
      const oldSign = this.signCanvas;
      const nextSign = document.createElement('canvas');
      nextSign.width = sw;
      nextSign.height = sh;
      nextSign.getContext('2d').drawImage(oldSign, 0, 0, sw, sh);
      this.signCanvas = nextSign;
      this.signCtx = nextSign.getContext('2d');
      this.signW = signW;
      this.signH = signH;
    }
  }

  clearAll() {
    this.roomCtx.clearRect(0, 0, this.roomCanvas.width, this.roomCanvas.height);
    this.signCtx.clearRect(0, 0, this.signCanvas.width, this.signCanvas.height);
    this.particles.length = 0;
    this.drips.length = 0;
    this.popups.length = 0;
    this.screenShake = 0;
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

  // Splat flat onto the isometric floorboards
  splatFloor(iso, rx, ry, radius, svx = 0, svy = 0) {
    const p = isoToScreen(iso, rx, ry, 0);
    this._drawSplat(this.roomCtx, p.sx, p.sy, radius, svx, svy, 0.90, 0.52);
  }

  // Splat onto either back wall (with gravity blood drips running down to the floor base!)
  splatWall(iso, rx, ry, rz, radius, svx = 0, svy = 0, spawnDrip = true) {
    const p = isoToScreen(iso, rx, ry, rz);
    const base = isoToScreen(iso, rx, ry, 0);
    this._drawSplat(this.roomCtx, p.sx, p.sy, radius, svx, svy, 0.92, 1.0);
    if (spawnDrip && radius > 5 && this.drips.length < 110) {
      const count = radius > 11 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        this.drips.push({
          target: 'room',
          x: p.sx + rand(-radius * 0.5, radius * 0.5),
          y: p.sy + rand(0, radius * 0.35),
          maxY: base.sy + 2,
          r: rand(1.6, Math.min(3.8, radius * 0.26)),
          speed: rand(12, 32),
          life: rand(1.2, 4.2),
          color: pick(BLOOD_PALETTE),
        });
      }
    }
  }

  splatSign(localX, localY, radius, vx = 0, vy = 0) {
    const cx = localX + this.signW * 0.5;
    const cy = localY + this.signH * 0.5;
    this._drawSplat(this.signCtx, cx, cy, radius, vx, vy, 0.94, 1.0);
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
    const p1 = isoToScreen(iso, rx1, ry1, 0);
    const p2 = isoToScreen(iso, rx2, ry2, 0);
    const ctx = this.roomCtx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = pick(BLOOD_PALETTE);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
    ctx.restore();
  }

  scorchFloor(iso, rx, ry, radius) {
    const p = isoToScreen(iso, rx, ry, 0);
    const ctx = this.roomCtx;
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.scale(1, 0.54);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, radius);
    grad.addColorStop(0, 'rgba(28, 18, 14, 0.52)');
    grad.addColorStop(0.6, 'rgba(38, 24, 18, 0.24)');
    grad.addColorStop(1, 'rgba(38, 24, 18, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  poolFloor(iso, rx, ry, radius) {
    const p = isoToScreen(iso, rx, ry, 0);
    const ctx = this.roomCtx;
    ctx.save();
    ctx.fillStyle = '#a80c13';
    ctx.globalAlpha = 0.40;
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy, radius, radius * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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

  update(dt, iso, sign) {
    if (this.screenShake > 0.05) {
      this.screenShake *= Math.pow(0.002, dt);
    } else {
      this.screenShake = 0;
    }

    // Dripping blood streaks on walls and swinging sign
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      d.life -= dt;
      d.y += d.speed * dt;
      d.r = Math.max(0.7, d.r - dt * 0.25);

      const ctx = d.target === 'sign' ? this.signCtx : this.roomCtx;
      if (d.y < d.maxY && d.life > 0) {
        ctx.save();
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
        // Splat onto swinging countdown sign if flying high
        if (sign && p.z > 100) {
          const local = sign.worldToLocal(scr.sx, scr.sy);
          if (Math.abs(local.x) < sign.w * 0.5 && Math.abs(local.y) < sign.h * 0.5 && Math.random() < 0.28) {
            this.splatSign(local.x, local.y, p.r * 1.15, p.vx * 0.3, -p.vz * 0.3);
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Back-Left wall (x <= 4)
        if (p.x <= 4 && p.y >= 0 && p.y <= iso.roomD && p.z >= 0 && p.z <= iso.wallH) {
          if (Math.random() < 0.78) {
            this.splatWall(iso, 2, p.y, p.z, p.r * 1.15, p.vy * 0.2, -p.vz * 0.2, true);
          }
          this.particles.splice(i, 1);
          continue;
        }
        // Back-Right wall (y <= 4)
        if (p.y <= 4 && p.x >= 0 && p.x <= iso.roomW && p.z >= 0 && p.z <= iso.wallH) {
          if (Math.random() < 0.78) {
            this.splatWall(iso, p.x, 2, p.z, p.r * 1.15, p.vx * 0.2, -p.vz * 0.2, true);
          }
          this.particles.splice(i, 1);
          continue;
        }
        // Floor splat (z <= 0)
        if (p.z <= 0) {
          if (p.x >= 2 && p.x <= iso.roomW - 2 && p.y >= 2 && p.y <= iso.roomD - 2 && Math.random() < 0.78) {
            const svx = (p.vx - p.vy) * iso.isoX;
            const svy = (p.vx + p.vy) * iso.isoY;
            this.splatFloor(iso, p.x, p.y, p.r * 1.25, svx * 0.35, svy * 0.35);
          }
          this.particles.splice(i, 1);
          continue;
        }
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

  renderRoomSplatters(ctx) {
    ctx.drawImage(this.roomCanvas, 0, 0);
  }

  renderParticles(ctx, iso) {
    for (const p of this.particles) {
      const alpha = Math.min(1, p.life / (p.maxLife * 0.35));
      const scr = isoToScreen(iso, p.x, p.y, p.z);
      const svx = (p.vx - p.vy) * iso.isoX;
      const svy = (p.vx + p.vy) * iso.isoY - p.vz;

      ctx.save();
      ctx.globalAlpha = p.type === 'smoke' ? alpha * 0.48 : alpha;

      if (p.type === 'blood') {
        const ang = Math.atan2(svy, svx);
        const spd = Math.hypot(svx, svy);
        const elong = Math.min(2.4, 1 + spd * 0.0022);
        ctx.translate(scr.sx, scr.sy);
        ctx.rotate(ang);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * elong, p.r * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.r;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(scr.sx, scr.sy);
        ctx.lineTo(scr.sx - svx * 0.03, scr.sy - svy * 0.03);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(scr.sx, scr.sy, Math.max(0.5, p.r), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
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
