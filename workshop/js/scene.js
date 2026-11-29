// Cozy storybook cartoon Santa's Workshop background, hazards, countdown sign,
// animated snowy windows, elf chute door, and hidden-until-first-kill incident counter.

import { getChristmasCountdown, pad2 } from './countdown.js';

const INK = '#2a1710';

export class WorkshopScene {
  constructor() {
    this.snowflakes = [];
    for (let i = 0; i < 48; i++) {
      this.snowflakes.push({
        u: Math.random(),
        v: Math.random(),
        r: 1.5 + Math.random() * 2.6,
        speed: 18 + Math.random() * 26,
        drift: Math.random() * Math.PI * 2,
      });
    }

    this.sawAngle = 0;
    this.doorOpen = 0; // 0..1 chute door animation

    // Hidden-until-first-kill swinging incident counter plaque
    this.casualties = 0;
    this.plaqueDrop = 0; // 0 = hidden above screen, 1 = visible
    this.plaqueVel = 0;
    this.plaqueTilt = 0;
    this.plaqueTiltVel = 0;

    // Subtle paper grain pattern created lazily
    this.paperPattern = null;
  }

  triggerDoor() {
    this.doorOpen = 1.0;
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

  // Compute layout geometry dynamically for current logical viewport (worldW x worldH)
  getLayout(worldW, worldH) {
    const cx = worldW * 0.5;
    const isCompact = worldW < 820;
    const ceilingY = 38;

    if (isCompact) {
      // Portrait mobile workshop: roomy bottom floor skirt for HUD buttons,
      // fireplace left, candy-cane spikes mounted on fireplace mantle, sawbench right,
      // wide open middle floor for elves, and centerpiece countdown sign!
      const floorY = worldH - 106;

      const fireplace = {
        x: 12,
        w: 136,
        h: 174,
        topY: floorY - 174,
        fireX: 34,
        fireW: 92,
        fireY: floorY - 92,
        fireH: 92,
      };

      // Mounted right on top of the fireplace mantle so narrow mobile floor stays spacious!
      const spikeBox = {
        x: fireplace.x + 18,
        w: 100,
        h: 28,
        topY: fireplace.topY - 40,
      };
      const spikes = [
        { baseX: spikeBox.x + 21, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 21, tipY: spikeBox.topY - 62 },
        { baseX: spikeBox.x + 50, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 50, tipY: spikeBox.topY - 74 },
        { baseX: spikeBox.x + 79, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 79, tipY: spikeBox.topY - 62 },
      ];

      const workbench = {
        x: worldW - 158,
        w: 146,
        h: 88,
        topY: floorY - 88,
      };

      const sawblade = {
        cx: workbench.x + 56,
        cy: workbench.topY - 2,
        r: 29,
      };

      const door = {
        x: Math.round(cx - 32),
        w: 64,
        h: 92,
        bottomY: floorY,
        topY: floorY - 92,
      };

      const walkMinX = fireplace.x + fireplace.w + 26;
      const walkMaxX = workbench.x - 26;

      const signRestX = cx;
      const signRestY = Math.max(
        ceilingY + 185,
        Math.min(floorY - 350, ceilingY + (floorY - ceilingY) * 0.37)
      );

      return {
        isCompact: true,
        worldW,
        worldH,
        cx,
        floorY,
        ceilingY,
        fireplace,
        spikeBox,
        spikes,
        door,
        workbench,
        sawblade,
        walkMinX,
        walkMaxX,
        signRestX,
        signRestY,
      };
    }

    const floorY = worldH - 56;

    const fireplace = {
      x: 28,
      w: 184,
      h: 215,
      topY: floorY - 215,
      fireX: 60,
      fireW: 120,
      fireY: floorY - 108,
      fireH: 108,
    };

    // 3 gleaming sharpened giant candy-cane spikes in a cute festive planter
    const spikeBox = {
      x: 232,
      w: 102,
      h: 34,
      topY: floorY - 34,
    };
    const spikes = [
      { baseX: spikeBox.x + 22, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 22, tipY: spikeBox.topY - 66 },
      { baseX: spikeBox.x + 51, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 51, tipY: spikeBox.topY - 78 },
      { baseX: spikeBox.x + 80, baseY: spikeBox.topY + 4, tipX: spikeBox.x + 80, tipY: spikeBox.topY - 66 },
    ];

    // Cute North Pole elf chute door on back wall
    const door = {
      x: 372,
      w: 66,
      h: 96,
      bottomY: floorY,
      topY: floorY - 96,
    };

    // Toy-making carpenter workbench & spinning circular sawblade on right
    const workbench = {
      x: worldW - 266,
      w: 240,
      h: 98,
      topY: floorY - 98,
    };

    const sawblade = {
      cx: workbench.x + 76,
      cy: workbench.topY - 2,
      r: 34,
    };

    // Safe walking corridor for innocent elves
    const walkMinX = Math.min(cx - 120, door.x - 10);
    const walkMaxX = Math.max(cx + 120, workbench.x - 28);

    const signRestX = cx;
    const signRestY = Math.max(168, floorY - 392);

    return {
      isCompact: false,
      worldW,
      worldH,
      cx,
      floorY,
      ceilingY,
      fireplace,
      spikeBox,
      spikes,
      door,
      workbench,
      sawblade,
      walkMinX,
      walkMaxX,
      signRestX,
      signRestY,
    };
  }

  update(dt) {
    this.sawAngle += dt * 21; // brisk cartoon circular saw spin!
    if (this.doorOpen > 0) {
      this.doorOpen = Math.max(0, this.doorOpen - dt * 1.4);
    }

    // Animate falling snow in windows
    for (const s of this.snowflakes) {
      s.v += (s.speed * dt) / 140;
      if (s.v > 1.05) {
        s.v = -0.05;
        s.u = Math.random();
      }
    }

    // Spring animation for the hidden-until-first-kill casualty plaque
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
    for (let i = 0; i < 240; i++) {
      const x = Math.random() * 96;
      const y = Math.random() * 96;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(60, 32, 16, 0.03)' : 'rgba(255, 245, 220, 0.035)';
      g.fillRect(x, y, 2, 2);
    }
    this.paperPattern = ctx.createPattern(c, 'repeat');
    return this.paperPattern;
  }

  // Layer 1: Background walls, windows, furniture, hazards (rendered BEHIND splatters & elves)
  renderBackground(ctx, layout, time) {
    const { worldW, worldH, cx, floorY, ceilingY, fireplace, spikeBox, spikes, door, workbench, sawblade } = layout;

    // 1. Warm storybook timber wall backdrop
    const wallGrad = ctx.createLinearGradient(0, 0, 0, floorY);
    wallGrad.addColorStop(0, '#c88b55');
    wallGrad.addColorStop(0.45, '#dfad76');
    wallGrad.addColorStop(1, '#c98e55');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, worldW, floorY);

    // Hand-drawn vertical wood plank lines & subtle warm shading
    const plankW = 68;
    ctx.strokeStyle = 'rgba(72, 38, 18, 0.28)';
    ctx.lineWidth = 2.2;
    for (let x = 0; x <= worldW; x += plankW) {
      ctx.beginPath();
      ctx.moveTo(x, ceilingY);
      ctx.lineTo(x, floorY);
      ctx.stroke();
      // Subtle wood knot or grain arc
      if (((x / plankW) % 3) === 1) {
        ctx.beginPath();
        ctx.ellipse(x + 32, floorY - 220, 6, 14, 0.08, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Cozy lower wainscoting trim strip along back wall
    const wainscotY = floorY - 118;
    ctx.fillStyle = '#a86939';
    ctx.fillRect(0, wainscotY, worldW, 118);
    ctx.fillStyle = '#8b4e27';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.fillRect(0, wainscotY - 8, worldW, 12);
    ctx.beginPath();
    ctx.moveTo(0, wainscotY - 8);
    ctx.lineTo(worldW, wainscotY - 8);
    ctx.moveTo(0, wainscotY + 4);
    ctx.lineTo(worldW, wainscotY + 4);
    ctx.stroke();

    // Warm golden ambient glow radiating from the fireplace!
    const flicker = 0.92 + Math.sin(time * 13) * 0.05 + Math.cos(time * 21) * 0.03;
    const fireGlow = ctx.createRadialGradient(
      fireplace.x + fireplace.w * 0.55,
      floorY - 60,
      20,
      fireplace.x + fireplace.w * 0.55,
      floorY - 70,
      360 * flicker
    );
    fireGlow.addColorStop(0, 'rgba(255, 174, 52, 0.34)');
    fireGlow.addColorStop(0.55, 'rgba(255, 120, 30, 0.12)');
    fireGlow.addColorStop(1, 'rgba(255, 120, 30, 0)');
    ctx.fillStyle = fireGlow;
    ctx.fillRect(0, 0, worldW, floorY);

    // 2. Frosty starry North Pole window(s)!
    if (layout.isCompact) {
      // Portrait mobile: one cozy wide window centered above the countdown sign
      const availH = layout.signRestY - 108 - (ceilingY + 52);
      if (availH >= 84) {
        const winW = Math.min(184, worldW - 360);
        const winH = Math.min(132, Math.max(84, availH - 18));
        const winY = ceilingY + 52 + (availH - winH) * 0.5;
        this._drawWindow(ctx, cx - winW * 0.5, winY, winW, winH, time, true);
      }
    } else {
      // Desktop / landscape: two symmetrical windows flanking the countdown
      const winW = 128;
      const winH = 148;
      const winY = Math.max(76, layout.signRestY - 78);
      const leftWinX = cx - 420;
      const rightWinX = cx + 420 - winW;
      if (leftWinX > 36) this._drawWindow(ctx, leftWinX, winY, winW, winH, time, true);
      if (rightWinX + winW < worldW - 36) this._drawWindow(ctx, rightWinX, winY, winW, winH, time, false);
    }

    // 3. Cute wall shelf with painted toys above the workbench!
    this._drawToyShelf(ctx, workbench.x + 8, workbench.topY - 118, workbench.w - 16);

    // 4. North Pole Elf Chute Door on the back wall
    this._drawElfDoor(ctx, door);

    // 5. Floorboards + cozy braided holiday rug
    ctx.fillStyle = '#8b5128';
    ctx.fillRect(0, floorY, worldW, worldH - floorY);
    // Floor top highlight plank
    ctx.fillStyle = '#a46434';
    ctx.fillRect(0, floorY, worldW, 18);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(worldW, floorY);
    ctx.stroke();
    // Floorboard horizontal & perspective seams
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY + 18);
    ctx.lineTo(worldW, floorY + 18);
    ctx.moveTo(0, floorY + 38);
    ctx.lineTo(worldW, floorY + 38);
    for (let x = 30; x < worldW; x += 135) {
      ctx.moveTo(x, floorY);
      ctx.lineTo(x - 16, worldH);
    }
    ctx.stroke();

    // Cozy holiday oval rug right under the countdown sign
    const rugRx = layout.isCompact ? Math.min(125, (layout.walkMaxX - layout.walkMinX) * 0.56) : 210;
    ctx.save();
    ctx.translate(cx, floorY + 14);
    ctx.fillStyle = '#b92d27';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, rugRx, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f4c542';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, rugRx * 0.82, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#3c8c4a';
    ctx.beginPath();
    ctx.ellipse(0, 0, rugRx * 0.6, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 6. HAZARD 1: Cozy Stone Fireplace on left
    this._drawFireplace(ctx, fireplace, time, layout.isCompact);

    // 7. HAZARD 3: Festive Candy-Cane Spike Planter (base behind, sharp canes drawn nicely)
    this._drawCandyCaneSpikes(ctx, spikeBox, spikes, time);

    // 8. HAZARD 2: Toy-Making Carpenter Workbench + Spinning Circular Sawblade on right
    this._drawWorkbenchAndSaw(ctx, workbench, sawblade);

    // 9. Overhead timber rafters, festive bunting, and twinkling fairy lights
    this._drawCeilingAndLights(ctx, worldW, ceilingY, time);

    // Subtle storybook paper grain overlay
    const pat = this._ensurePaperPattern(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, worldW, worldH);
    }
  }

  _drawWindow(ctx, x, y, w, h, time, hasMoon) {
    ctx.save();
    // Night sky clipped inside window
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, [18, 18, 6, 6]);
    ctx.save();
    ctx.clip();

    const skyGrad = ctx.createLinearGradient(x, y, x, y + h);
    skyGrad.addColorStop(0, '#142042');
    skyGrad.addColorStop(1, '#264473');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(x, y, w, h);

    // Twinkling cartoon stars
    ctx.fillStyle = '#fff5b8';
    const stars = [[0.2, 0.22], [0.76, 0.18], [0.52, 0.34], [0.84, 0.48], [0.24, 0.55]];
    stars.forEach(([su, sv], idx) => {
      const tw = 1.4 + Math.sin(time * 3.2 + idx * 1.9) * 0.8;
      ctx.beginPath();
      ctx.arc(x + su * w, y + sv * h, Math.max(0.8, tw), 0, Math.PI * 2);
      ctx.fill();
    });

    // Cute crescent moon
    if (hasMoon) {
      ctx.fillStyle = '#ffe98a';
      ctx.beginPath();
      ctx.arc(x + w * 0.32, y + h * 0.3, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b2c54';
      ctx.beginPath();
      ctx.arc(x + w * 0.38, y + h * 0.27, 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant snowy pine hills
    ctx.fillStyle = '#d8ebfa';
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.quadraticCurveTo(x + w * 0.3, y + h - 30, x + w * 0.65, y + h - 18);
    ctx.quadraticCurveTo(x + w * 0.85, y + h - 12, x + w, y + h - 26);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    // Animated falling snowflakes
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    for (const sf of this.snowflakes) {
      const sx = x + sf.u * w + Math.sin(time * 1.6 + sf.drift) * 6;
      const sy = y + sf.v * h;
      ctx.beginPath();
      ctx.arc(sx, sy, sf.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Chunky wooden window mullions & frame
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);

    // Cross bars
    ctx.fillStyle = '#8b4e27';
    ctx.fillRect(x + w * 0.5 - 4, y, 8, h);
    ctx.fillRect(x, y + h * 0.52 - 4, w, 8);
    ctx.strokeRect(x + w * 0.5 - 4, y, 8, h);
    ctx.strokeRect(x, y + h * 0.52 - 4, w, 8);

    // Outer wooden frame border
    ctx.strokeStyle = '#7c431f';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, [14, 14, 4, 4]);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x - 4.5, y - 4.5, w + 9, h + 9, [16, 16, 6, 6]);
    ctx.stroke();

    // Snowy sill
    ctx.fillStyle = '#9e5d32';
    ctx.beginPath();
    ctx.roundRect(x - 12, y + h - 2, w + 24, 14, 5);
    ctx.fill();
    ctx.stroke();

    // Fluffy snow drift on sill
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x + w * 0.3, y + h - 2, 26, 6, 0, Math.PI, Math.PI * 2);
    ctx.ellipse(x + w * 0.72, y + h - 2, 22, 5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawFireplace(ctx, fp, time, isCompact = false) {
    ctx.save();
    const { x, w, h, topY, fireX, fireW, fireY, fireH } = fp;
    const bottomY = topY + h;
    const sxScale = w / 184;
    const syScale = h / 215;

    // Chimney shaft going up to ceiling with cute cartoon stones
    const chimInset = Math.round(28 * sxScale);
    const chimW = w - chimInset * 2;
    ctx.fillStyle = '#8d8078';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillRect(x + chimInset, 36, chimW, topY - 34);
    ctx.strokeRect(x + chimInset, 36, chimW, topY - 34);
    ctx.fillStyle = '#a2968d';
    ctx.lineWidth = 2;
    for (let cy = 62; cy < topY - 24; cy += 52) {
      const offset = ((cy / 52) % 2) * (14 * sxScale);
      ctx.beginPath();
      ctx.roundRect(x + chimInset + 8 + offset, cy, 34 * sxScale, 18, 5);
      ctx.fill();
      ctx.stroke();
      if (chimW > 85) {
        ctx.beginPath();
        ctx.roundRect(x + chimInset + chimW - 44 * sxScale - offset * 0.5, cy + 24, 36 * sxScale, 18, 5);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Main stone fireplace body
    ctx.fillStyle = '#9a8e85';
    ctx.beginPath();
    ctx.roundRect(x, topY, w, h, [8, 8, 2, 2]);
    ctx.fill();
    ctx.stroke();

    // Cute cartoon cobblestones (scaled cleanly to fireplace size)
    const stones = [
      [10, 26, 44, 24], [60, 24, 54, 26], [120, 26, 52, 24],
      [8, 56, 36, 26], [140, 56, 34, 26],
      [10, 90, 24, 30], [150, 90, 24, 30],
      [8, 128, 24, 32], [150, 128, 24, 32],
      [10, 168, 24, 36], [150, 168, 24, 36],
    ];
    ctx.fillStyle = '#afa49a';
    ctx.lineWidth = 2.2;
    for (const [sx, sy, sw, sh] of stones) {
      ctx.beginPath();
      ctx.roundRect(x + sx * sxScale, topY + sy * syScale, sw * sxScale, sh * syScale, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Dark recessed hearth arch
    ctx.fillStyle = '#241410';
    ctx.beginPath();
    ctx.moveTo(fireX - 4, bottomY);
    ctx.lineTo(fireX - 4, fireY + 30);
    ctx.arc(fireX + fireW * 0.5, fireY + 30, fireW * 0.5 + 4, Math.PI, 0, false);
    ctx.lineTo(fireX + fireW + 4, bottomY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing logs inside hearth
    ctx.fillStyle = '#5c3118';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(fireX + 12, bottomY - 20, fireW - 24, 15, 6);
    ctx.fill();
    ctx.stroke();

    // Roaring animated cartoon flames!
    const drawFlame = (fx, fy, fw, fh, col, phase) => {
      const sway = Math.sin(time * 12 + phase) * 6;
      const stretch = 1 + Math.cos(time * 16 + phase) * 0.12;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(fx - fw * 0.5, fy);
      ctx.quadraticCurveTo(fx - fw * 0.6, fy - fh * 0.5, fx + sway, fy - fh * stretch);
      ctx.quadraticCurveTo(fx + fw * 0.6, fy - fh * 0.5, fx + fw * 0.5, fy);
      ctx.closePath();
      ctx.fill();
    };

    const fcx = fireX + fireW * 0.5;
    const fScale = fireW / 120;
    drawFlame(fcx - 22 * fScale, bottomY - 12, 32 * fScale, 58 * fScale, '#e63917', 0.4);
    drawFlame(fcx + 20 * fScale, bottomY - 12, 30 * fScale, 54 * fScale, '#e63917', 2.1);
    drawFlame(fcx, bottomY - 12, 46 * fScale, 82 * fScale, '#ff6b00', 1.1);
    drawFlame(fcx, bottomY - 10, 28 * fScale, 52 * fScale, '#ffd000', 3.4);
    drawFlame(fcx - 14 * fScale, bottomY - 10, 16 * fScale, 32 * fScale, '#fff3a1', 5.0);

    // Sturdy wooden mantelpiece
    ctx.fillStyle = '#7d4420';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x - 10, topY - 12, w + 20, 20, 6);
    ctx.fill();
    ctx.stroke();

    // Cute Christmas stockings hanging from mantle!
    const stockingColors = isCompact ? ['#d9382e', '#3c9a4c'] : ['#d9382e', '#3c9a4c', '#d9382e'];
    stockingColors.forEach((col, i) => {
      const sx = x + (w / (stockingColors.length + 1)) * (i + 1);
      const sy = topY + 8;
      const swing = Math.sin(time * 1.8 + i) * 0.05;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(swing);
      ctx.fillStyle = col;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(7, 0);
      ctx.lineTo(8, 20);
      ctx.quadraticCurveTo(15, 24, 11, 31);
      ctx.quadraticCurveTo(4, 35, -6, 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // White fluffy cuff
      ctx.fillStyle = '#fff5e1';
      ctx.beginPath();
      ctx.roundRect(-9, -3, 18, 7, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    // Cute tiny snowglobe on the mantle (only when candy canes aren't sitting on mantle!)
    if (!isCompact) {
      ctx.fillStyle = '#a8e0ff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(x + 42, topY - 26, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d9382e';
      ctx.fillRect(x + 30, topY - 16, 24, 6);
      ctx.strokeRect(x + 30, topY - 16, 24, 6);
    }

    ctx.restore();
  }

  _drawCandyCaneSpikes(ctx, box, spikes, time) {
    ctx.save();
    // Draw the 3 gleaming, wickedly sharpened giant candy-cane spikes!
    for (let i = 0; i < spikes.length; i++) {
      const sp = spikes[i];
      const w = 16;
      const h = sp.baseY - sp.tipY;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sp.baseX - w * 0.5, sp.baseY);
      ctx.lineTo(sp.baseX - w * 0.42, sp.tipY + 22);
      ctx.lineTo(sp.tipX, sp.tipY); // razor sharp peppermint point!
      ctx.lineTo(sp.baseX + w * 0.42, sp.tipY + 22);
      ctx.lineTo(sp.baseX + w * 0.5, sp.baseY);
      ctx.closePath();

      // White peppermint fill
      ctx.fillStyle = '#fff9f2';
      ctx.fill();

      // Diagonal red candy stripes clipped inside spike
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = '#df2929';
      ctx.lineWidth = 6.5;
      for (let sy = sp.tipY - 10; sy < sp.baseY + 20; sy += 16) {
        ctx.beginPath();
        ctx.moveTo(sp.baseX - 18, sy);
        ctx.lineTo(sp.baseX + 18, sy + 12);
        ctx.stroke();
      }
      ctx.restore();

      // Crisp cartoon ink outline
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Little comic sparkle glint on sharp tip!
      const glint = 0.5 + 0.5 * Math.sin(time * 4.5 + i * 2.1);
      if (glint > 0.72) {
        const gs = (glint - 0.72) * 26;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sp.tipX - gs, sp.tipY);
        ctx.lineTo(sp.tipX + gs, sp.tipY);
        ctx.moveTo(sp.tipX, sp.tipY - gs);
        ctx.lineTo(sp.tipX, sp.tipY + gs);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Cute festive wooden planter stand holding the candy canes
    ctx.fillStyle = '#3c8c4a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(box.x, box.topY, box.w, box.h, [6, 6, 3, 3]);
    ctx.fill();
    ctx.stroke();

    // Red festive ribbon & tiny "POINTY!" doodle tag
    ctx.fillStyle = '#d9382e';
    ctx.fillRect(box.x + 2, box.topY + 11, box.w - 4, 10);
    ctx.fillStyle = '#fff5e1';
    ctx.font = '700 10px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POINTY!', box.x + box.w * 0.5, box.topY + 16.5);
    ctx.restore();
  }

  _drawElfDoor(ctx, door) {
    ctx.save();
    const { x, w, h, topY, bottomY } = door;
    const archR = w * 0.5;

    // Dark interior behind door when open
    ctx.fillStyle = '#25150f';
    ctx.beginPath();
    ctx.moveTo(x, bottomY);
    ctx.lineTo(x, topY + archR);
    ctx.arc(x + archR, topY + archR, archR, Math.PI, 0, false);
    ctx.lineTo(x + w, bottomY);
    ctx.closePath();
    ctx.fill();

    // Door leaf (compresses horizontally as it swings open!)
    const scaleX = Math.max(0.18, 1 - this.doorOpen * 0.78);
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(scaleX, 1);
    ctx.fillStyle = '#3c8c4a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, bottomY);
    ctx.lineTo(0, topY + archR);
    ctx.arc(archR, topY + archR, archR, Math.PI, 0, false);
    ctx.lineTo(w, bottomY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cute brass doorknob
    ctx.fillStyle = '#f4c542';
    ctx.beginPath();
    ctx.arc(w - 13, bottomY - 40, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Outer wooden door trim
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x, bottomY);
    ctx.lineTo(x, topY + archR);
    ctx.arc(x + archR, topY + archR, archR, Math.PI, 0, false);
    ctx.lineTo(x + w, bottomY);
    ctx.stroke();

    // Little "ELVES" wooden plaque above door
    ctx.fillStyle = '#f4d39e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(x + 4, topY - 22, w - 8, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 10px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ELVES', x + w * 0.5, topY - 12.5);
    ctx.restore();
  }

  _drawToyShelf(ctx, x, y, w) {
    ctx.save();
    // Wooden shelf plank
    ctx.fillStyle = '#8b4e27';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 13, 4);
    ctx.fill();
    ctx.stroke();

    // Cute storybook teddy bear sitting on shelf!
    const bx = x + 42;
    const by = y - 16;
    ctx.fillStyle = '#b97a45';
    ctx.lineWidth = 2.3;
    // Ears
    ctx.beginPath();
    ctx.arc(bx - 10, by - 14, 5, 0, Math.PI * 2);
    ctx.arc(bx + 10, by - 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Body & head
    ctx.beginPath();
    ctx.ellipse(bx, by + 6, 13, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx, by - 7, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Eyes & bow
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(bx - 4, by - 8, 1.8, 0, Math.PI * 2);
    ctx.arc(bx + 4, by - 8, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9382e';
    ctx.beginPath();
    ctx.arc(bx, by + 2, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Cute stacked wrapped presents on right side of shelf (adapt cleanly to narrow mobile shelf)
    if (w >= 170) {
      ctx.fillStyle = '#3b8ec4';
      ctx.beginPath();
      ctx.roundRect(x + w - 95, y - 30, 34, 30, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(x + w - 81, y - 30, 6, 30);
    }

    ctx.fillStyle = '#d9382e';
    ctx.beginPath();
    ctx.roundRect(x + w - 48, y - 22, 30, 22, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3c9a4c';
    ctx.fillRect(x + w - 36, y - 22, 6, 22);

    ctx.restore();
  }

  _drawWorkbenchAndSaw(ctx, wb, saw) {
    ctx.save();

    // 1. Spinning Circular Toy-Making Sawblade (poking right out of the workbench slot!)
    ctx.save();
    ctx.translate(saw.cx, saw.cy);
    ctx.rotate(this.sawAngle);

    // Steel toothed blade
    const teeth = 16;
    ctx.fillStyle = '#d5dde3';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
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

    // Inner steel ring & red hub
    ctx.strokeStyle = '#9aa8b3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, saw.r * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d9382e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2. Sturdy Cartoon Carpenter's Workbench (covers bottom half of sawblade!)
    const bottomY = wb.topY + wb.h;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;

    // Legs
    ctx.fillStyle = '#8b4e27';
    ctx.fillRect(wb.x + 12, wb.topY + 18, 22, wb.h - 18);
    ctx.strokeRect(wb.x + 12, wb.topY + 18, 22, wb.h - 18);
    ctx.fillRect(wb.x + wb.w - 34, wb.topY + 18, 22, wb.h - 18);
    ctx.strokeRect(wb.x + wb.w - 34, wb.topY + 18, 22, wb.h - 18);

    // Front apron panel with cheerful "TOY SAW" caution stripe!
    ctx.fillStyle = '#b47440';
    ctx.fillRect(wb.x + 24, wb.topY + 18, wb.w - 48, 42);
    ctx.strokeRect(wb.x + 24, wb.topY + 18, wb.w - 48, 42);

    // Cute hazard sign on front of bench
    const tagW = Math.min(74, wb.w - 64);
    const tagX = wb.x + (wb.w - tagW) * 0.5;
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.roundRect(tagX, wb.topY + 26, tagW, 25, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '700 12px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOY SAW', tagX + tagW * 0.5, wb.topY + 39);

    // Thick butcher-block tabletop
    ctx.fillStyle = '#d49a5d';
    ctx.beginPath();
    ctx.roundRect(wb.x - 6, wb.topY, wb.w + 12, 20, 6);
    ctx.fill();
    ctx.stroke();

    // Cute wooden toy train sitting innocently on the far right of the workbench (when room allows)
    if (wb.w >= 190) {
      const tx = wb.x + wb.w - 72;
      const ty = wb.topY - 22;
      ctx.fillStyle = '#d9382e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(tx, ty + 4, 44, 15, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3c9a4c';
      ctx.fillRect(tx + 24, ty - 8, 18, 14);
      ctx.strokeRect(tx + 24, ty - 8, 18, 14);
      ctx.fillStyle = '#f4c542';
      ctx.beginPath();
      ctx.arc(tx + 10, ty + 19, 5, 0, Math.PI * 2);
      ctx.arc(tx + 34, ty + 19, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawCeilingAndLights(ctx, worldW, ceilingY, time) {
    ctx.save();
    // Heavy overhead timber beam
    ctx.fillStyle = '#733e1c';
    ctx.fillRect(0, 0, worldW, ceilingY);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(0, ceilingY);
    ctx.lineTo(worldW, ceilingY);
    ctx.stroke();

    // Festive scalloped fairy light cord & glowing cartoon bulbs!
    const bulbColors = ['#ff4d4d', '#ffe066', '#4cd964', '#4da6ff', '#ff9f1c'];
    const segW = 240;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    for (let sx = 0; sx < worldW; sx += segW) {
      ctx.beginPath();
      ctx.moveTo(sx, ceilingY);
      ctx.quadraticCurveTo(sx + segW * 0.5, ceilingY + 38, sx + segW, ceilingY);
      ctx.stroke();

      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        const bx = sx + segW * t;
        // Quadratic bezier y
        const by = ceilingY + 2 * (1 - t) * t * 38;
        const idx = Math.floor(sx / segW) * 4 + i;
        const col = bulbColors[idx % bulbColors.length];
        const glow = 0.65 + 0.35 * Math.sin(time * 3.5 + idx * 1.3);

        // Soft warm halo
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.24 * glow;
        ctx.beginPath();
        ctx.arc(bx, by + 7, 13, 0, Math.PI * 2);
        ctx.fill();

        // Bulb
        ctx.globalAlpha = 1;
        ctx.fillStyle = col;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(bx, by + 7, 4.5, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Layer 2: Centerpiece Swinging "CHRISTMAS RECKONING" Countdown Sign (with its own sticky blood layer!)
  renderCountdownSign(ctx, sign, ceilingY, signBloodCanvas, time) {
    const cd = getChristmasCountdown();
    const halfW = sign.w * 0.5;
    const halfH = sign.h * 0.5;

    // 1. Thick braided hanging ropes connecting ceiling beam to sign top rings
    const leftRing = sign.localToWorld(-halfW + 46, -halfH + 4);
    const rightRing = sign.localToWorld(halfW - 46, -halfH + 4);
    const leftAnchorX = sign.restX - halfW + 46;
    const rightAnchorX = sign.restX + halfW - 46;

    ctx.save();
    for (const [ax, rx, ry] of [
      [leftAnchorX, leftRing.x, leftRing.y],
      [rightAnchorX, rightRing.x, rightRing.y],
    ]) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax, ceilingY - 2);
      ctx.lineTo(rx, ry);
      ctx.stroke();

      ctx.strokeStyle = '#d4a36a';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(ax, ceilingY - 2);
      ctx.lineTo(rx, ry);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Rotated Wooden Storybook Plaque
    ctx.save();
    ctx.translate(sign.cx, sign.cy);
    ctx.rotate(sign.angle);

    // Subtle drop shadow against back wall
    ctx.fillStyle = 'rgba(32, 16, 8, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-halfW + 6, -halfH + 9, sign.w, sign.h, 22);
    ctx.fill();

    // Outer wooden board
    ctx.fillStyle = '#b9763c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 22);
    ctx.fill();
    ctx.stroke();

    // Warm storybook cream inner face
    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = '#7e4820';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-halfW + 12, -halfH + 12, sign.w - 24, sign.h - 24, 14);
    ctx.fill();
    ctx.stroke();

    // Cute red & white candy-stripe accent corners / brass rivets
    for (const [rx, ry] of [[-halfW + 46, -halfH + 4], [halfW - 46, -halfH + 4]]) {
      ctx.fillStyle = '#f4c542';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(rx, ry, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Title: CHRISTMAS RECKONING
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 26px Fredoka, Comic Sans MS, sans-serif';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.strokeText('CHRISTMAS RECKONING', 0, -halfH + 38);
    ctx.fillStyle = '#d9342b';
    ctx.fillText('CHRISTMAS RECKONING', 0, -halfH + 38);

    // Countdown tiles or Christmas Day banner!
    if (cd.isChristmas) {
      const pulse = 1 + Math.sin(time * 6) * 0.04;
      ctx.save();
      ctx.scale(pulse, pulse);
      ctx.font = '700 34px Fredoka, Comic Sans MS, sans-serif';
      ctx.fillStyle = '#2d7a3e';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.strokeText('IT IS CHRISTMAS!', 0, 20);
      ctx.fillText('IT IS CHRISTMAS!', 0, 20);
      ctx.restore();
    } else {
      const boxes = [
        { val: String(cd.days), label: 'DAYS' },
        { val: pad2(cd.hours), label: 'HOURS' },
        { val: pad2(cd.minutes), label: 'MINS' },
        { val: pad2(cd.seconds), label: 'SECS' },
      ];
      const boxW = 88;
      const boxH = 74;
      const gap = 14;
      const startX = -((boxW * 4 + gap * 3) * 0.5) + boxW * 0.5;
      const boxY = 18;

      boxes.forEach((b, i) => {
        const bx = startX + i * (boxW + gap);
        // Chunky cartoon flip-tile
        ctx.fillStyle = '#fffdf8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(bx - boxW * 0.5, boxY - boxH * 0.5, boxW, boxH, 12);
        ctx.fill();
        ctx.stroke();

        // Top festive strip on tile
        ctx.fillStyle = i % 2 === 0 ? '#d9382e' : '#3c9a4c';
        ctx.beginPath();
        ctx.roundRect(bx - boxW * 0.5 + 1.5, boxY - boxH * 0.5 + 1.5, boxW - 3, 18, [10, 10, 0, 0]);
        ctx.fill();

        // Label
        ctx.fillStyle = '#fffdf8';
        ctx.font = '700 11px Fredoka, sans-serif';
        ctx.fillText(b.label, bx, boxY - boxH * 0.5 + 11);

        // Big chunky digits
        ctx.fillStyle = INK;
        ctx.font = '700 36px Fredoka, Comic Sans MS, sans-serif';
        ctx.fillText(b.val, bx, boxY + 11);
      });
    }

    // Festive cartoon holly sprigs pinned to top-left & top-right corners!
    this._drawHollySprig(ctx, -halfW + 10, -halfH + 12, -0.3);
    this._drawHollySprig(ctx, halfW - 10, -halfH + 12, 0.3);

    // Composite sticky cartoon blood splatters clipped cleanly to the wooden sign!
    if (signBloodCanvas) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH, sign.w, sign.h, 22);
      ctx.clip();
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
    ctx.lineWidth = 2.4;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(dir * 12, 0, 13, 6.5, dir * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#e62c25';
    for (const [bx, by] of [[-4, 2], [4, 2], [0, -3]]) {
      ctx.beginPath();
      ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Layer 3 (Foreground overlay): Hidden-until-first-kill swinging wooden casualty plaque!
  renderCasualtyPlaque(ctx, ceilingY, isCompact = false) {
    if (this.casualties <= 0 && this.plaqueDrop <= 0.01) return;

    const px = isCompact ? 96 : 122;
    const py = ceilingY + 18 + (this.plaqueDrop * 40) - (1 - this.plaqueDrop) * 110;
    const w = isCompact ? 164 : 188;
    const h = 54;

    ctx.save();
    // Little string from ceiling beam
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(px, ceilingY - 2);
    ctx.lineTo(px, py);
    ctx.stroke();

    ctx.translate(px, py);
    ctx.rotate(this.plaqueTilt);

    // Wooden sign card
    ctx.fillStyle = '#fff5e0';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(-w * 0.5, 0, w, h, 14);
    ctx.fill();
    ctx.stroke();

    // Red header stripe
    ctx.fillStyle = '#d9382e';
    ctx.beginPath();
    ctx.roundRect(-w * 0.5 + 1.5, 1.5, w - 3, 20, [12, 12, 0, 0]);
    ctx.fill();

    ctx.fillStyle = '#fffdf8';
    ctx.font = '700 11px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WORKSHOP INCIDENTS', 0, 12);

    // Cute tiny X_X elf face icon + counter number
    ctx.fillStyle = '#ffd6b5';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-28, 38, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Little X eyes
    ctx.beginPath();
    ctx.moveTo(-33, 35);
    ctx.lineTo(-29, 39);
    ctx.moveTo(-29, 35);
    ctx.lineTo(-33, 39);
    ctx.moveTo(-27, 35);
    ctx.lineTo(-23, 39);
    ctx.moveTo(-23, 35);
    ctx.lineTo(-27, 39);
    ctx.stroke();

    ctx.fillStyle = '#b91515';
    ctx.font = '700 26px Fredoka, Comic Sans MS, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`× ${this.casualties}`, -10, 40);

    ctx.restore();
  }
}
