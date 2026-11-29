// Unlockable Festive Chaos Toys: Elf Bowling Ball, Coal Anvil/Bauble/Fruitcake,
// Peppermint Saw Cannon, and Curiosity-Luring Present Bomb!
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const INK = '#2a1710';
  const GRAVITY = 1320;

  const balls = [];
  const drops = []; // Anvils, Giant Baubles, Fruitcakes
  const saws = [];  // Bouncing Peppermint Buzzsaws
  const bombs = []; // Curiosity-luring Present Bombs

  // Active slingshot aim preview for bowling ball / saw cannon
  let aimPreview = null;

  function clearAll() {
    balls.length = 0;
    drops.length = 0;
    saws.length = 0;
    bombs.length = 0;
    aimPreview = null;
  }

  // ---------------- Spawners ----------------

  function launchBowlingBall(x, y, vx, vy) {
    const s = CR.Workshop ? CR.Workshop.layout.elfScale : 1;
    // If user just clicked/tapped without dragging, launch smartly toward nearest living elf!
    if (Math.hypot(vx, vy) < 120) {
      const L = CR.Workshop.layout;
      const targetElf = CR.Ragdoll.elves.find(e => !e.dead);
      const dir = targetElf ? (targetElf.nodes[2].x >= x ? 1 : -1) : (x < L.w * 0.5 ? 1 : -1);
      vx = dir * 920;
      vy = -120;
    }
    const maxV = 1550;
    const spd = Math.hypot(vx, vy);
    if (spd > maxV) {
      vx = (vx / spd) * maxV;
      vy = (vy / spd) * maxV;
    }
    balls.push({
      x, y, vx, vy,
      r: 25 * s,
      rot: 0,
      life: 7.5,
      hitIds: new Set(),
      strikeCount: 0
    });
    if (CR.Audio) CR.Audio.grabSqueak(0.55);
    if (balls.length > 5) balls.shift();
  }

  function dropHeavyObject(x) {
    const L = CR.Workshop.layout;
    const s = L.elfScale;
    const clampedX = Math.max(L.leftWallX + 44, Math.min(L.rightWallX - 44, x));
    const variants = ['anvil', 'bauble', 'fruitcake'];
    const kind = variants[Math.floor(Math.random() * variants.length)];
    drops.push({
      kind,
      x: clampedX,
      y: L.ceilingY - 40,
      vy: 140,
      w: (kind === 'bauble' ? 68 : 76) * s,
      h: (kind === 'bauble' ? 68 : 52) * s,
      landed: false,
      landTimer: 0,
      hitIds: new Set(),
      color: Math.random() < 0.5 ? '#e03131' : '#f5b82e'
    });
    if (CR.Audio) CR.Audio.anvilWhistle();
    if (drops.length > 6) drops.shift();
  }

  function launchSawDisc(x, y, vx, vy) {
    const s = CR.Workshop ? CR.Workshop.layout.elfScale : 1;
    if (Math.hypot(vx, vy) < 120) {
      const targetElf = CR.Ragdoll.elves.find(e => !e.dead);
      if (targetElf) {
        const dx = targetElf.nodes[2].x - x;
        const dy = targetElf.nodes[2].y - y;
        const d = Math.hypot(dx, dy) || 1;
        vx = (dx / d) * 960;
        vy = (dy / d) * 960;
      } else {
        vx = 850;
        vy = -220;
      }
    }
    const spd = Math.hypot(vx, vy) || 1;
    const desired = Math.max(680, Math.min(1380, spd));
    vx = (vx / spd) * desired;
    vy = (vy / spd) * desired;

    saws.push({
      x, y, vx, vy,
      r: 22 * s,
      rot: 0,
      bounces: 6,
      life: 4.5,
      hitCooldowns: {}
    });
    if (CR.Audio) CR.Audio.sawShred();
    if (saws.length > 6) saws.shift();
  }

  function tossPresentBomb(x, y, vx, vy) {
    const s = CR.Workshop ? CR.Workshop.layout.elfScale : 1;
    bombs.push({
      x, y,
      vx: vx || (Math.random() - 0.5) * 140,
      vy: vy || -180,
      size: 32 * s,
      rot: 0,
      vrot: (Math.random() - 0.5) * 7,
      fuse: 2.15,
      tickAccum: 0,
      color: Math.random() < 0.5 ? '#e03131' : '#2b8a3e',
      ribbon: '#ffd43b'
    });
    if (CR.Audio) CR.Audio.presentTick(false);
    if (bombs.length > 5) bombs.shift();
  }

  // ---------------- Physics Update ----------------

  function update(dt) {
    const L = CR.Workshop.layout;
    const elves = CR.Ragdoll.elves;
    const now = performance.now();

    // 1. Elf Bowling Balls!
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      b.life -= dt;
      if (b.life <= 0) {
        balls.splice(i, 1);
        continue;
      }

      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += (b.vx / Math.max(12, b.r)) * dt;

      // Floor bounce & heavy roll
      if (b.y + b.r > L.floorY) {
        b.y = L.floorY - b.r;
        if (Math.abs(b.vy) > 190) {
          b.vy = -b.vy * 0.45;
          if (CR.Main) CR.Main.addShake(4, 0, 1);
        } else {
          b.vy = 0;
        }
        b.vx *= Math.pow(0.84, dt);
      }
      if (b.y - b.r < L.ceilingY) {
        b.y = L.ceilingY + b.r;
        b.vy = Math.abs(b.vy) * 0.6;
      }
      if (b.x - b.r < L.leftWallX) {
        b.x = L.leftWallX + b.r;
        b.vx = Math.abs(b.vx) * 0.72;
        if (CR.Main) CR.Main.addShake(5, -1, 0);
      }
      if (b.x + b.r > L.rightWallX) {
        b.x = L.rightWallX - b.r;
        b.vx = -Math.abs(b.vx) * 0.72;
        if (CR.Main) CR.Main.addShake(5, 1, 0);
      }

      // Smash elves like bowling pins!
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > 150) {
        for (let eIdx = 0; eIdx < elves.length; eIdx++) {
          const elf = elves[eIdx];
          const c = elf.nodes[2];
          const d = Math.hypot(c.x - b.x, c.y - b.y);
          if (d < b.r + c.r * 1.45 && !b.hitIds.has(elf.id)) {
            b.hitIds.add(elf.id);
            b.strikeCount++;

            const nx = (c.x - b.x) / Math.max(1, d);
            const launchX = b.vx * 0.9 + nx * 380;
            const launchY = -440 - Math.random() * 220;
            for (let k = 0; k < elf.nodes.length; k++) {
              elf.nodes[k].ox = elf.nodes[k].x - launchX * 0.016;
              elf.nodes[k].oy = elf.nodes[k].y - launchY * 0.016;
            }
            elf.state = 'ragdoll';
            elf.thrownByPlayer = true;
            elf.lastThrownTime = now;

            if (CR.Audio) CR.Audio.bowlingStrike(b.strikeCount + 1);
            if (CR.Gore) {
              CR.Gore.stampSplat(c.x, c.y, 18 * elf.scale, b.vx * 0.5, -180, true);
              CR.Gore.sprayBlood(c.x, c.y, 14, b.vx * 0.6, -240, 1.0);
              CR.Gore.addImpactFlash(c.x, c.y, 38, '#ffe066');
            }
            if (CR.Main) {
              CR.Main.triggerHitStop(0.032);
              CR.Main.addShake(8, b.vx, 0);
            }

            const callout = b.strikeCount >= 4
              ? 'TURKEY!!'
              : (b.strikeCount === 3 ? 'STRIKE!!' : (b.strikeCount === 2 ? 'SPARE!' : 'ELF BOWLING!'));
            const pts = 180 + b.strikeCount * 95;
            if (CR.Gore) {
              CR.Gore.addPopup(c.x, c.y - 32, callout, { color: '#ffe066', size: 24 + b.strikeCount * 2 });
            }
            CR.Ragdoll.damageElf(elf, 68 + b.strikeCount * 16, callout, c.x, c.y, pts);
          }
        }
      }
    }

    // 2. Falling Coal Anvils / Giant Glass Baubles / Aunt Edna's Fruitcake!
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      if (!d.landed) {
        d.vy += GRAVITY * 1.9 * dt;
        d.y += d.vy * dt;

        // Flatten elves mid-drop!
        for (let eIdx = 0; eIdx < elves.length; eIdx++) {
          const elf = elves[eIdx];
          if (d.hitIds.has(elf.id)) continue;
          const c = elf.nodes[2];
          if (Math.abs(c.x - d.x) < d.w * 0.62 && Math.abs(c.y - d.y) < d.h * 0.65) {
            d.hitIds.add(elf.id);
            const label = d.kind === 'bauble' ? 'SILENT NIGHT!' : (d.kind === 'fruitcake' ? 'FRUITCAKED!' : 'PANCAKED!');
            if (CR.Gore) {
              CR.Gore.stampSplat(c.x, c.y, 26 * elf.scale, 0, 300, true);
              CR.Gore.sprayBlood(c.x, c.y, 20, (Math.random() - 0.5) * 400, -120, 1.15);
            }
            CR.Ragdoll.damageElf(elf, 120, label, c.x, c.y, 260);
          }
        }

        // Hit the floor!
        if (d.y + d.h * 0.5 >= L.floorY) {
          d.y = L.floorY - d.h * 0.5;
          d.landed = true;
          d.landTimer = d.kind === 'bauble' ? 0.05 : 2.6;

          const isGlass = d.kind === 'bauble';
          if (CR.Audio) CR.Audio.anvilClang(isGlass);
          if (CR.Main) {
            CR.Main.triggerHitStop(0.05);
            CR.Main.addShake(15, 0, 1);
          }
          if (CR.Workshop) CR.Workshop.impulseLights(1.6);
          if (CR.Gore) {
            CR.Gore.addImpactFlash(d.x, L.floorY - 8, 62, isGlass ? '#ffe066' : '#fff3bf');
            CR.Gore.spraySparks(d.x, L.floorY - 8, isGlass ? 22 : 14, isGlass ? '#ffe066' : '#ffd43b');
            if (isGlass) CR.Gore.burstFestiveBits(d.x, d.y, 22, false);
          }

          // Floor slam shockwave launches nearby elves & crushes anyone under it!
          CR.Ragdoll.applyExplosion(d.x, L.floorY - 12, d.w * 1.9, 680, isGlass ? 'ORNAMENT CRUSH!' : 'NAUGHTY ANVIL!');
        }
      } else {
        d.landTimer -= dt;
        if (d.landTimer <= 0) {
          drops.splice(i, 1);
        }
      }
    }

    // 3. Ricocheting Peppermint Buzzsaw Discs!
    for (let i = saws.length - 1; i >= 0; i--) {
      const sw = saws[i];
      sw.life -= dt;
      if (sw.life <= 0 || sw.bounces <= 0) {
        saws.splice(i, 1);
        continue;
      }

      sw.x += sw.vx * dt;
      sw.y += sw.vy * dt;
      sw.rot += 24 * dt;

      let bounced = false;
      if (sw.x - sw.r < L.leftWallX) { sw.x = L.leftWallX + sw.r; sw.vx = Math.abs(sw.vx); bounced = true; }
      if (sw.x + sw.r > L.rightWallX) { sw.x = L.rightWallX - sw.r; sw.vx = -Math.abs(sw.vx); bounced = true; }
      if (sw.y - sw.r < L.ceilingY) { sw.y = L.ceilingY + sw.r; sw.vy = Math.abs(sw.vy); bounced = true; }
      if (sw.y + sw.r > L.floorY) { sw.y = L.floorY - sw.r; sw.vy = -Math.abs(sw.vy); bounced = true; }

      if (bounced) {
        sw.bounces--;
        if (CR.Gore) CR.Gore.spraySparks(sw.x, sw.y, 8);
        if (CR.Audio) CR.Audio.sawShred();
      }

      // Slice any elf it passes through!
      for (let eIdx = 0; eIdx < elves.length; eIdx++) {
        const elf = elves[eIdx];
        if (sw.hitCooldowns[elf.id] && now - sw.hitCooldowns[elf.id] < 240) continue;
        const c = elf.nodes[2];
        if (Math.hypot(c.x - sw.x, c.y - sw.y) < sw.r + c.r * 1.35) {
          sw.hitCooldowns[elf.id] = now;
          if (CR.Audio) CR.Audio.sawShred();
          if (CR.Gore) {
            CR.Gore.stampSplat(c.x, c.y, 22 * elf.scale, sw.vx * 0.5, sw.vy * 0.5, true);
            CR.Gore.sprayBlood(c.x, c.y, 18, sw.vx * 0.5, sw.vy * 0.5, 1.2);
            CR.Gore.addPopup(c.x, c.y - 26, 'MINTY SLICE!', { color: '#ff6b6b', size: 24 });
          }
          const keys = ['neck', 'spine', 'lArm', 'rArm', 'lLeg', 'rLeg'].filter(k => elf.joints[k].intact);
          if (keys.length) {
            CR.Ragdoll.severJoint(elf, keys[Math.floor(Math.random() * keys.length)], 'MINTY SLICE!', sw.vx * 0.5, sw.vy * 0.5 - 120);
          } else {
            CR.Ragdoll.damageElf(elf, 80, 'MINTY SLICE!', c.x, c.y, 220);
          }
        }
      }
    }

    // 4. Curiosity-Luring Present Bombs!
    for (let i = bombs.length - 1; i >= 0; i--) {
      const bm = bombs[i];
      bm.fuse -= dt;
      bm.vy += GRAVITY * dt;
      bm.x += bm.vx * dt;
      bm.y += bm.vy * dt;
      bm.rot += bm.vrot * dt;

      const half = bm.size * 0.5;
      if (bm.y + half > L.floorY) {
        bm.y = L.floorY - half;
        bm.vy = -bm.vy * 0.36;
        bm.vx *= 0.72;
        bm.vrot *= 0.6;
        bm.rot *= 0.7;
      }
      if (bm.x - half < L.leftWallX) { bm.x = L.leftWallX + half; bm.vx = Math.abs(bm.vx) * 0.6; }
      if (bm.x + half > L.rightWallX) { bm.x = L.rightWallX - half; bm.vx = -Math.abs(bm.vx) * 0.6; }

      // Lure curious living elves over to peek at the cute gift!
      for (let eIdx = 0; eIdx < elves.length; eIdx++) {
        const elf = elves[eIdx];
        if (elf.dead || elf.state === 'burning' || elf.state === 'ragdoll') continue;
        const dist = Math.abs(elf.nodes[3].x - bm.x);
        if (dist < 240 && dist > 36) {
          elf.targetX = bm.x;
          if (elf.quipTimer <= 0 && Math.random() < 0.04) {
            elf.quip = Math.random() < 0.5 ? 'Ooh, for me?!' : 'A present!!';
            elf.quipTimer = 1.4;
          }
        }
      }

      // Tick faster as detonation approaches!
      const tickRate = bm.fuse < 0.7 ? 0.14 : 0.34;
      bm.tickAccum += dt;
      if (bm.tickAccum >= tickRate) {
        bm.tickAccum = 0;
        if (CR.Audio) CR.Audio.presentTick(bm.fuse < 0.7);
      }
      if (Math.random() < 0.45 && CR.Gore) {
        CR.Gore.spraySparks(bm.x, bm.y - half - 6, 1, '#ffd43b');
      }

      if (bm.fuse <= 0) {
        // DETONATE!!
        if (CR.Audio) CR.Audio.explosion();
        if (CR.Main) {
          CR.Main.triggerHitStop(0.06);
          CR.Main.addShake(18, 0, -1);
        }
        if (CR.Workshop) CR.Workshop.impulseLights(2.2);
        if (CR.Gore) {
          CR.Gore.addImpactFlash(bm.x, bm.y, 92, '#ffe066');
          CR.Gore.burstFestiveBits(bm.x, bm.y, 32, true);
          CR.Gore.emitFire(bm.x, bm.y, 18);
          CR.Gore.addPopup(bm.x, bm.y - 44, 'SURPRISE!!', { color: '#ff6b6b', size: 32 });
        }
        CR.Ragdoll.applyExplosion(bm.x, bm.y, 210 * L.elfScale, 1180, 'PRESENT BOMB!');
        bombs.splice(i, 1);
      }
    }
  }

  // ---------------- Hand-Drawn Toy Rendering ----------------

  function drawAll(ctx) {
    const L = CR.Workshop.layout;

    // 1. Slingshot Aim Guide (when dragging Bowling Ball or Saw Cannon)
    if (aimPreview) {
      const { x0, y0, x1, y1, color } = aimPreview;
      const dx = x0 - x1;
      const dy = y0 - y1;
      const len = Math.min(200, Math.hypot(dx, dy));
      if (len > 14) {
        const nx = dx / Math.hypot(dx, dy);
        const ny = dy / Math.hypot(dx, dy);
        ctx.save();
        ctx.setLineDash([7, 7]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = INK;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + nx * len * 1.15, y0 + ny * len * 1.15);
        ctx.stroke();

        ctx.lineWidth = 2.5;
        ctx.strokeStyle = color || '#ffe066';
        ctx.stroke();

        // Aim arrowhead
        const ax = x0 + nx * len * 1.15;
        const ay = y0 + ny * len * 1.15;
        const ang = Math.atan2(ny, nx);
        ctx.setLineDash([]);
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-7, -7);
        ctx.lineTo(-7, 7);
        ctx.closePath();
        ctx.fillStyle = color || '#ffe066';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Bowling Balls
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);

      // Glossy festive crimson bowling ball
      const grad = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.3, 3, 0, 0, b.r);
      grad.addColorStop(0, '#ff6b6b');
      grad.addColorStop(0.55, '#c92a2a');
      grad.addColorStop(1, '#6e0d15');
      ctx.beginPath();
      ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Golden festive equatorial band
      ctx.beginPath();
      ctx.moveTo(-b.r * 0.94, 0);
      ctx.lineTo(b.r * 0.94, 0);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffd43b';
      ctx.stroke();

      // 3 classic bowling finger holes!
      [[-5, -9], [5, -9], [0, -16]].forEach(([hx, hy]) => {
        ctx.beginPath();
        ctx.arc(hx * (b.r / 25), hy * (b.r / 25), 3 * (b.r / 25), 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
      });

      // Comic gloss highlight
      ctx.beginPath();
      ctx.arc(-b.r * 0.35, -b.r * 0.35, b.r * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fill();
      ctx.restore();
    }

    // 3. Falling Heavy Objects (Anvil / Giant Bauble / Fruitcake)
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const alpha = d.landed ? Math.min(1, d.landTimer / 0.5) : 1;

      // Growing comic danger shadow on the floor below!
      if (!d.landed) {
        const prog = Math.max(0.2, Math.min(1, (d.y - L.ceilingY) / Math.max(100, L.floorY - L.ceilingY)));
        ctx.beginPath();
        ctx.ellipse(d.x, L.floorY + 2, d.w * 0.55 * prog, 8 * prog, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(28, 12, 6, ${0.45 * prog})`;
        ctx.fill();
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(d.x, d.y);

      if (d.kind === 'bauble') {
        const r = d.w * 0.5;
        // Metal ornament cap
        ctx.fillStyle = '#ffd43b';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.fillRect(-10, -r - 10, 20, 13);
        ctx.strokeRect(-10, -r - 10, 20, 13);
        // Giant glossy Christmas ornament!
        const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 4, 0, 0, r);
        g.addColorStop(0, '#fff3bf');
        g.addColorStop(0.35, d.color);
        g.addColorStop(1, '#5c1414');
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        // Zig-zag gold trim stripe
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-r * 0.85, 0);
        ctx.lineTo(-r * 0.4, -9);
        ctx.lineTo(0, 9);
        ctx.lineTo(r * 0.4, -9);
        ctx.lineTo(r * 0.85, 0);
        ctx.stroke();
      } else if (d.kind === 'fruitcake') {
        // Dense brick of Aunt Edna's Holiday Fruitcake!
        ctx.fillStyle = '#6f3e1d';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.roundRect(-d.w * 0.5, -d.h * 0.5, d.w, d.h, 8);
        ctx.fill();
        ctx.stroke();
        // Suspicious neon candied fruit chunks
        const bits = [[-20, -6, '#e03131'], [-6, 8, '#37b24d'], [12, -8, '#ffd43b'], [22, 6, '#e03131'], [2, -2, '#37b24d']];
        bits.forEach(([bx, by, col]) => {
          ctx.fillStyle = col;
          ctx.fillRect(bx, by, 7, 7);
          ctx.strokeRect(bx, by, 7, 7);
        });
        ctx.fillStyle = '#fff6e5';
        ctx.font = '900 10px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('FRUITCAKE', 0, -d.h * 0.5 - 6);
      } else {
        // Classic Cartoon 10-TON NAUGHTY ANVIL!
        const hw = d.w * 0.5;
        const hh = d.h * 0.5;
        ctx.fillStyle = '#343a40';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-hw * 0.7, -hh);
        ctx.lineTo(hw * 0.65, -hh);
        ctx.lineTo(hw * 1.05, -hh * 0.35);
        ctx.lineTo(hw * 0.5, hh * 0.15);
        ctx.lineTo(hw * 0.72, hh);
        ctx.lineTo(-hw * 0.72, hh);
        ctx.lineTo(-hw * 0.48, hh * 0.15);
        ctx.lineTo(-hw * 0.95, -hh * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffe066';
        ctx.font = '900 12px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('10 TON', 0, -2);
        ctx.font = '900 9px system-ui, sans-serif';
        ctx.fillText('COAL', 0, 12);
      }
      ctx.restore();
    }

    // 4. Bouncing Peppermint Buzzsaw Discs!
    for (let i = 0; i < saws.length; i++) {
      const sw = saws[i];
      ctx.save();
      ctx.translate(sw.x, sw.y);
      ctx.rotate(sw.rot);

      const teeth = 12;
      ctx.beginPath();
      for (let t = 0; t < teeth; t++) {
        const a1 = (t / teeth) * Math.PI * 2;
        const a2 = ((t + 0.5) / teeth) * Math.PI * 2;
        const a3 = ((t + 0.9) / teeth) * Math.PI * 2;
        if (t === 0) ctx.moveTo(Math.cos(a1) * sw.r * 0.78, Math.sin(a1) * sw.r * 0.78);
        ctx.lineTo(Math.cos(a2) * sw.r, Math.sin(a2) * sw.r);
        ctx.lineTo(Math.cos(a3) * sw.r * 0.78, Math.sin(a3) * sw.r * 0.78);
      }
      ctx.closePath();
      ctx.fillStyle = '#fff5f5';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Candy swirl wedges!
      for (let w = 0; w < 6; w++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, sw.r * 0.74, (w * 2) * (Math.PI / 6), (w * 2 + 1) * (Math.PI / 6));
        ctx.closePath();
        ctx.fillStyle = '#e03131';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(0, 0, sw.r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Ticking Present Bombs!
    for (let i = 0; i < bombs.length; i++) {
      const bm = bombs[i];
      const pulse = bm.fuse < 0.7 ? (1 + 0.14 * Math.sin(performance.now() * 0.045)) : 1;
      const half = bm.size * 0.5;
      ctx.save();
      ctx.translate(bm.x, bm.y);
      ctx.rotate(bm.rot);
      ctx.scale(pulse, pulse);

      ctx.fillStyle = bm.fuse < 0.45 && Math.floor(performance.now() / 60) % 2 === 0 ? '#fff3bf' : bm.color;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(-half, -half, bm.size, bm.size, 5);
      ctx.fill();
      ctx.stroke();

      // Ribbon cross
      ctx.fillStyle = bm.ribbon;
      ctx.fillRect(-4, -half + 1, 8, bm.size - 2);
      ctx.fillRect(-half + 1, -4, bm.size - 2, 8);

      // Cute bow + sizzling sparkler fuse on top!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(-7, -half - 3, 7, 4, -0.3, 0, Math.PI * 2);
      ctx.ellipse(7, -half - 3, 7, 4, 0.3, 0, Math.PI * 2);
      ctx.fillStyle = bm.ribbon;
      ctx.fill();
      ctx.stroke();

      // Fuse spark
      ctx.beginPath();
      ctx.arc(0, -half - 11, 4.5 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fillStyle = Math.random() < 0.5 ? '#fff3bf' : '#ff922b';
      ctx.fill();

      ctx.restore();
    }
  }

  CR.Toys = {
    launchBowlingBall,
    dropHeavyObject,
    launchSawDisc,
    tossPresentBomb,
    setAimPreview(preview) { aimPreview = preview; },
    clearAll,
    update,
    drawAll
  };
})();
