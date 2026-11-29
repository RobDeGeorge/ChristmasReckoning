// Persistent cartoon blood/scorch splatter layers, dynamic particles, drips,
// comic onomatopoeia popups, and elf speech bubbles.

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

    // Persistent splatter canvas for walls/floor/furniture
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

  resize(newW, newH) {
    const w = Math.ceil(newW);
    const h = Math.ceil(newH);
    if (w === this.roomCanvas.width && h === this.roomCanvas.height) return;

    const oldCanvas = this.roomCanvas;
    const oldW = oldCanvas.width;
    const oldH = oldCanvas.height;

    const next = document.createElement('canvas');
    next.width = w;
    next.height = h;
    const ctx = next.getContext('2d');

    // Anchor horizontally at center, vertically at bottom (floor)
    const offsetX = Math.round((w - oldW) * 0.5);
    const offsetY = h - oldH;
    ctx.drawImage(oldCanvas, offsetX, offsetY);

    this.roomCanvas = next;
    this.roomCtx = ctx;
    this.worldW = newW;
    this.worldH = newH;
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

  // Paint an organic cartoon blood splat onto a target 2D context
  _drawSplat(ctx, x, y, radius, vx = 0, vy = 0, alpha = 0.92) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const color = pick(BLOOD_PALETTE);
    ctx.fillStyle = color;

    const spd = Math.hypot(vx, vy);
    const angle = spd > 10 ? Math.atan2(vy, vx) : rand(0, Math.PI * 2);
    const stretch = Math.min(2.2, 1 + spd * 0.0014);

    // Main irregular splat blob
    ctx.translate(x, y);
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

    // Satellite droplets around splat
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

    // Cartoon glossy highlight
    if (radius > 5) {
      ctx.fillStyle = 'rgba(255, 165, 165, 0.32)';
      ctx.beginPath();
      ctx.ellipse(-radius * 0.25, -radius * 0.22, radius * 0.25, radius * 0.12, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  splatRoom(x, y, radius, vx = 0, vy = 0, spawnDrip = true) {
    this._drawSplat(this.roomCtx, x, y, radius, vx, vy, 0.92);
    if (spawnDrip && radius > 6 && this.drips.length < 110) {
      const count = radius > 12 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        this.drips.push({
          target: 'room',
          x: x + rand(-radius * 0.55, radius * 0.55),
          y: y + rand(0, radius * 0.4),
          r: rand(1.8, Math.min(4.2, radius * 0.28)),
          speed: rand(12, 34),
          life: rand(1.2, 4.5),
          color: pick(BLOOD_PALETTE),
        });
      }
    }
  }

  splatSign(localX, localY, radius, vx = 0, vy = 0) {
    const cx = localX + this.signW * 0.5;
    const cy = localY + this.signH * 0.5;
    this._drawSplat(this.signCtx, cx, cy, radius, vx, vy, 0.94);
    if (radius > 5 && this.drips.length < 110) {
      this.drips.push({
        target: 'sign',
        x: cx + rand(-radius * 0.4, radius * 0.4),
        y: cy + rand(0, radius * 0.3),
        r: rand(1.6, 3.4),
        speed: rand(10, 26),
        life: rand(1.0, 3.6),
        color: pick(BLOOD_PALETTE),
      });
    }
  }

  smearRoom(x1, y1, x2, y2, width = 7, alpha = 0.55) {
    const ctx = this.roomCtx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = pick(BLOOD_PALETTE);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  scorchRoom(x, y, radius) {
    const ctx = this.roomCtx;
    ctx.save();
    const grad = ctx.createRadialGradient(x, y, 2, x, y, radius);
    grad.addColorStop(0, 'rgba(28, 18, 14, 0.52)');
    grad.addColorStop(0.6, 'rgba(38, 24, 18, 0.24)');
    grad.addColorStop(1, 'rgba(38, 24, 18, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  poolFloor(x, floorY, radius) {
    const ctx = this.roomCtx;
    ctx.save();
    ctx.fillStyle = '#a80c13';
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.ellipse(x, floorY + rand(-2, 6), radius, radius * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Burst of flying cartoon blood droplets
  burstBlood(x, y, count = 16, baseVx = 0, baseVy = -140, spread = 340, sizeScale = 1) {
    const cap = 520;
    const n = Math.min(count, Math.max(0, cap - this.particles.length));
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(0.25, 1.0) * spread;
      this.particles.push({
        type: 'blood',
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: baseVx + Math.cos(a) * spd,
        vy: baseVy + Math.sin(a) * spd - rand(20, 110),
        r: rand(2.2, 5.8) * sizeScale,
        life: rand(0.55, 1.6),
        maxLife: 1.6,
        color: pick(BLOOD_PALETTE),
        gravity: 1650,
        wallTimer: Math.random() < 0.28 ? rand(0.05, 0.34) : -1,
        fz: rand(-4, 12),
      });
    }
  }

  // Directional arterial spray (e.g. severed stump or sawblade hit)
  sprayBlood(x, y, dirX, dirY, count = 8, speed = 380, spreadRad = 0.6) {
    const baseAngle = Math.atan2(dirY, dirX);
    const cap = 520;
    const n = Math.min(count, Math.max(0, cap - this.particles.length));
    for (let i = 0; i < n; i++) {
      const a = baseAngle + rand(-spreadRad, spreadRad);
      const spd = speed * rand(0.4, 1.2);
      this.particles.push({
        type: 'blood',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: rand(2.0, 5.0),
        life: rand(0.5, 1.35),
        maxLife: 1.35,
        color: pick(BLOOD_PALETTE),
        gravity: 1700,
        wallTimer: Math.random() < 0.3 ? rand(0.05, 0.3) : -1,
        fz: rand(-4, 12),
      });
    }
  }

  burstSparks(x, y, count = 12) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(-Math.PI, 0);
      const spd = rand(180, 560);
      this.particles.push({
        type: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: rand(2, 4),
        life: rand(0.18, 0.48),
        maxLife: 0.48,
        color: pick(SPARK_PALETTE),
        gravity: 780,
      });
    }
  }

  emitFlame(x, y, count = 2) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      this.particles.push({
        type: 'fire',
        x: x + rand(-10, 10),
        y: y + rand(-6, 6),
        vx: rand(-35, 35),
        vy: rand(-140, -60),
        r: rand(5, 12),
        life: rand(0.28, 0.62),
        maxLife: 0.62,
        color: pick(FIRE_PALETTE),
        gravity: -160,
      });
    }
  }

  emitSmoke(x, y, count = 1) {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      this.particles.push({
        type: 'smoke',
        x: x + rand(-8, 8),
        y: y + rand(-6, 4),
        vx: rand(-22, 22),
        vy: rand(-85, -35),
        r: rand(7, 15),
        life: rand(0.55, 1.2),
        maxLife: 1.2,
        color: '#3a302b',
        gravity: -40,
      });
    }
  }

  emitDust(x, y, count = 6, color = '#e8d4b0') {
    for (let i = 0; i < count && this.particles.length < 540; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(40, 150);
      this.particles.push({
        type: 'smoke',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        r: rand(4, 9),
        life: rand(0.3, 0.65),
        maxLife: 0.65,
        color,
        gravity: 90,
      });
    }
  }

  // Comic onomatopoeia caption ("SPLAT!", "CRUNCH!", "BZZZT!", "POP!", "RIP!")
  addImpactPopup(x, y, text, color = '#ff3b30') {
    if (this.popups.length > 26) this.popups.shift();
    this.popups.push({
      kind: 'impact',
      x,
      y,
      text,
      color,
      vy: -62,
      rot: rand(-0.24, 0.24),
      age: 0,
      life: 0.88,
      maxLife: 0.88,
    });
  }

  // Cute speech bubble ("EEK!", "SANTA?!", "♪", "HR!!") — tracks `anchor` (e.g. elf.head) when provided
  addSpeechPopup(x, y, text, isPanic = false, anchor = null, offsetY = -42) {
    if (anchor) {
      // Replace any active speech bubble on the same elf so quotes never overlap on one head
      for (let i = this.popups.length - 1; i >= 0; i--) {
        if (this.popups[i].kind === 'speech' && this.popups[i].anchor === anchor) {
          this.popups.splice(i, 1);
        }
      }
    }
    if (this.popups.length > 26) this.popups.shift();
    this.popups.push({
      kind: 'speech',
      x: anchor ? anchor.x : x,
      y: anchor ? anchor.y + offsetY : y,
      anchor,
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

  update(dt, floorY, worldW, sign) {
    if (this.screenShake > 0.05) {
      this.screenShake *= Math.pow(0.002, dt);
    } else {
      this.screenShake = 0;
    }

    // Update dripping blood streaks
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      d.life -= dt;
      d.y += d.speed * dt;
      d.r = Math.max(0.7, d.r - dt * 0.25);

      const ctx = d.target === 'sign' ? this.signCtx : this.roomCtx;
      const maxY = d.target === 'sign' ? this.signH - 2 : floorY + 2;

      if (d.y < maxY && d.life > 0) {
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

    // Update dynamic particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }

      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.type === 'blood') {
        // Splat onto swinging countdown sign
        if (sign) {
          const local = sign.worldToLocal(p.x, p.y);
          if (Math.abs(local.x) < sign.w * 0.5 && Math.abs(local.y) < sign.h * 0.5 && Math.random() < 0.24) {
            this.splatSign(local.x, local.y, p.r * 1.15, p.vx * 0.35, p.vy * 0.35);
            this.particles.splice(i, 1);
            continue;
          }
        }
        // Back wall splatter mid-flight (gives awesome spray depth!)
        if (p.wallTimer > 0 && (p.wallTimer -= dt) <= 0 && p.y < floorY - 12) {
          this.splatRoom(p.x, p.y, p.r * 1.05, p.vx * 0.22, p.vy * 0.22, Math.random() < 0.45);
          this.particles.splice(i, 1);
          continue;
        }
        // Floor splat
        if (p.y >= floorY + (p.fz || 0)) {
          if (Math.random() < 0.72) {
            this.splatRoom(p.x, floorY + (p.fz || 0), p.r * 1.15, p.vx * 0.4, 0, false);
          }
          this.particles.splice(i, 1);
          continue;
        }
        // Side wall splat
        if (p.x <= 10 || p.x >= worldW - 10) {
          const wx = p.x <= 10 ? 8 : worldW - 8;
          if (Math.random() < 0.72) {
            this.splatRoom(wx, p.y, p.r * 1.1, 0, p.vy * 0.35, true);
          }
          this.particles.splice(i, 1);
          continue;
        }
      } else if (p.type === 'fire') {
        p.r *= Math.pow(0.12, dt);
        p.vx *= Math.pow(0.1, dt);
      } else if (p.type === 'smoke') {
        p.r += dt * 10;
        p.vx *= Math.pow(0.16, dt);
      }
    }

    // Update popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.life -= dt;
      if (pop.anchor) {
        // Track elf's head/mouth smoothly in real time
        pop.x = pop.anchor.x;
        pop.y = Math.max(54, pop.anchor.y + pop.offsetY - Math.min(8, pop.age * 5));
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

  renderParticles(ctx) {
    for (const p of this.particles) {
      const alpha = Math.min(1, p.life / (p.maxLife * 0.35));
      ctx.save();
      ctx.globalAlpha = p.type === 'smoke' ? alpha * 0.48 : alpha;

      if (p.type === 'blood') {
        const ang = Math.atan2(p.vy, p.vx);
        const spd = Math.hypot(p.vx, p.vy);
        const elong = Math.min(2.4, 1 + spd * 0.0022);
        ctx.translate(p.x, p.y);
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
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.r), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  renderPopups(ctx) {
    for (const pop of this.popups) {
      const alpha = Math.min(1, pop.life / 0.25);
      // Punchy comic pop-in with slight elastic overshoot!
      const p = Math.min(1, pop.age / 0.14);
      const scale = p < 0.7 ? (p / 0.7) * 1.16 : 1.16 - ((p - 0.7) / 0.3) * 0.16;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.rotate(pop.rot);
      ctx.scale(scale, scale);

      if (pop.kind === 'impact') {
        ctx.font = '700 25px Fredoka, Comic Sans MS, sans-serif';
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

        // Keep bubble inside horizontal viewport edges while pointing the tail straight at the elf!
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

        // Pointer tail aimed directly at the elf's head/mouth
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
