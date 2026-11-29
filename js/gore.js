// Persistent cartoon blood splatters, drips, particles, comic popups & squeegee tidy-up
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const INK = '#2a1710';

  // Offscreen persistent blood canvas for workshop walls & floor
  const wallCanvas = document.createElement('canvas');
  const wallCtx = wallCanvas.getContext('2d');
  let canvasW = 1;
  let canvasH = 1;

  // Dynamic pools
  const particles = [];   // blood droplets, embers, smoke, sparks, confetti, shards, stars
  const wallDrips = [];   // slow oozing blood drips running down walls
  const impactRings = []; // jagged comic starburst impact flashes
  const popups = [];      // floating comic words ("SPLAT!", "TOASTY!", "+250")

  // Cartoon squeegee clean-sweep animation state
  let squeegee = null;

  const MAX_PARTICLES = 420;
  const MAX_DRIPS = 70;

  function resize(w, h) {
    const nw = Math.max(1, Math.round(w));
    const nh = Math.max(1, Math.round(h));
    if (nw === canvasW && nh === canvasH) return;

    let prev = null;
    if (canvasW > 1 && canvasH > 1) {
      prev = document.createElement('canvas');
      prev.width = canvasW;
      prev.height = canvasH;
      prev.getContext('2d').drawImage(wallCanvas, 0, 0);
    }

    canvasW = nw;
    canvasH = nh;
    wallCanvas.width = nw;
    wallCanvas.height = nh;

    if (prev) {
      wallCtx.drawImage(prev, 0, 0, nw, nh);
    }
  }

  function stampSplat(x, y, radius, vx, vy, alsoClock) {
    // Also stamp onto Countdown Clock if overlapping!
    let hitClock = false;
    if (alsoClock !== false && CR.Countdown) {
      hitClock = CR.Countdown.addBloodSplat(x, y, radius, vx, vy);
    }

    // Stamp onto persistent workshop wall/floor canvas
    const speed = Math.hypot(vx || 0, vy || 0);
    const stretch = Math.min(2.3, 1 + speed / 650);
    const ang = speed > 35 ? Math.atan2(vy, vx) : Math.random() * Math.PI * 2;

    wallCtx.save();
    wallCtx.translate(x, y);
    wallCtx.rotate(ang);
    wallCtx.scale(stretch, 1 / Math.sqrt(stretch));

    const lobes = 6 + Math.floor(Math.random() * 5);
    wallCtx.beginPath();
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const nextA = ((i + 1) / lobes) * Math.PI * 2;
      const midA = (a + nextA) * 0.5;
      const r1 = radius * (0.62 + Math.random() * 0.58);
      const r2 = radius * (0.32 + Math.random() * 0.36);
      const px = Math.cos(a) * r1;
      const py = Math.sin(a) * r1;
      const cx = Math.cos(midA) * r2;
      const cy = Math.sin(midA) * r2;
      if (i === 0) wallCtx.moveTo(px, py);
      wallCtx.quadraticCurveTo(cx, cy, Math.cos(nextA) * r1, Math.sin(nextA) * r1);
    }
    wallCtx.closePath();

    wallCtx.fillStyle = Math.random() < 0.3 ? 'rgba(176, 12, 26, 0.92)' : 'rgba(217, 22, 43, 0.88)';
    wallCtx.fill();
    wallCtx.lineWidth = 1.5;
    wallCtx.strokeStyle = 'rgba(65, 6, 12, 0.55)';
    wallCtx.stroke();

    // Gloss highlight
    if (radius > 7) {
      wallCtx.beginPath();
      wallCtx.arc(-radius * 0.22, -radius * 0.22, Math.max(1.4, radius * 0.15), 0, Math.PI * 2);
      wallCtx.fillStyle = 'rgba(255, 220, 225, 0.35)';
      wallCtx.fill();
    }
    wallCtx.restore();

    // Satellite droplets
    const drops = 4 + Math.floor(Math.random() * 6);
    for (let i = 0; i < drops; i++) {
      const da = ang + (Math.random() - 0.5) * 2.1;
      const dist = radius * (0.85 + Math.random() * 2.1);
      const dr = Math.max(1.5, radius * (0.1 + Math.random() * 0.22));
      wallCtx.beginPath();
      wallCtx.arc(x + Math.cos(da) * dist, y + Math.sin(da) * dist, dr, 0, Math.PI * 2);
      wallCtx.fillStyle = 'rgba(202, 16, 34, 0.86)';
      wallCtx.fill();
    }

    // Spawn oozing wall drip if above the floor
    const floorY = CR.Workshop ? CR.Workshop.layout.floorY : canvasH - 80;
    if (y < floorY - 12 && radius >= 10 && wallDrips.length < MAX_DRIPS) {
      wallDrips.push({
        x: x + (Math.random() - 0.5) * radius * 0.8,
        y: y + radius * 0.25,
        w: 2.5 + Math.random() * 3.8,
        speed: 10 + Math.random() * 22,
        life: 2.0 + Math.random() * 4.2,
        floorY
      });
    }

    return hitClock;
  }

  function addSmear(x1, y1, x2, y2, width) {
    let hitClock = false;
    if (CR.Countdown) {
      hitClock = CR.Countdown.addSmear(x1, y1, x2, y2, width);
    }
    wallCtx.save();
    wallCtx.beginPath();
    wallCtx.moveTo(x1, y1);
    wallCtx.lineTo(x2, y2);
    wallCtx.lineCap = 'round';
    wallCtx.lineWidth = Math.max(4, width || 11);
    wallCtx.strokeStyle = 'rgba(196, 16, 32, 0.36)';
    wallCtx.stroke();
    wallCtx.restore();
    return hitClock;
  }

  function pushParticle(p) {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    particles.push(p);
  }

  // Spray bright flying cartoon blood droplets that stamp when landing!
  function sprayBlood(x, y, count, dirX, dirY, speedMul) {
    const n = Math.min(26, count || 10);
    const sm = speedMul || 1;
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * 2.2;
      const baseAng = dirX || dirY ? Math.atan2(dirY, dirX) : Math.random() * Math.PI * 2;
      const ang = baseAng + spread;
      const spd = (120 + Math.random() * 400) * sm;
      pushParticle({
        kind: 'blood',
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90 * Math.random(),
        r: 2.0 + Math.random() * 3.6,
        life: 0.42 + Math.random() * 0.65,
        maxLife: 1.07,
        color: Math.random() < 0.25 ? '#a30c1d' : '#e0162c',
        willStick: Math.random() < 0.62
      });
    }
  }

  // Festive gore burst: stars, jingle bells, tiny cartoon bones, candy bits!
  function burstFestiveBits(x, y, count, includeBones) {
    const colors = ['#ffe066', '#ff6b6b', '#51cf66', '#fff6e5', '#ffd43b', '#ff8787'];
    for (let i = 0; i < (count || 14); i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * 340;
      const isBone = includeBones && i < 3;
      pushParticle({
        kind: isBone ? 'bone' : (Math.random() < 0.45 ? 'star' : 'confetti'),
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 140,
        r: isBone ? 7 : 4 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        life: 0.9 + Math.random() * 0.9,
        maxLife: 1.8,
        color: isBone ? '#fffaf0' : colors[i % colors.length]
      });
    }
  }

  // Sparks & woodchips (sawblade, metal clang)
  function spraySparks(x, y, count, color) {
    for (let i = 0; i < (count || 10); i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 140 + Math.random() * 360;
      pushParticle({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 120,
        r: 2 + Math.random() * 2.5,
        life: 0.22 + Math.random() * 0.28,
        maxLife: 0.5,
        color: color || (Math.random() < 0.5 ? '#fff3bf' : '#ffa94d')
      });
    }
  }

  // Fire & cartoon soot smoke puff
  function emitFire(x, y, count) {
    for (let i = 0; i < (count || 4); i++) {
      const isSmoke = Math.random() < 0.35;
      pushParticle({
        kind: isSmoke ? 'smoke' : 'flame',
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 65,
        vy: -(55 + Math.random() * 110),
        r: isSmoke ? 6 + Math.random() * 7 : 5 + Math.random() * 6,
        life: isSmoke ? 0.55 + Math.random() * 0.45 : 0.25 + Math.random() * 0.25,
        maxLife: 0.9,
        color: isSmoke ? '#2f2926' : (Math.random() < 0.5 ? '#ff922b' : '#ffd43b')
      });
    }
  }

  // Comic jagged starburst impact flash
  function addImpactFlash(x, y, radius, color) {
    impactRings.push({
      x,
      y,
      r: radius || 34,
      color: color || '#fff3bf',
      stroke: '#e03131',
      rot: Math.random() * Math.PI * 2,
      life: 0.18,
      maxLife: 0.18
    });
  }

  // Floating comic callout word ("SPLAT!", "CRUNCH!", "HEADSHOT!", "+350")
  function addPopup(x, y, text, opts) {
    const o = opts || {};
    let cx = Math.max(76, Math.min(canvasW - 76, x));
    let cy = Math.max(66, Math.min(canvasH - 102, y));

    // Gently nudge away from any nearby existing popup so comic text NEVER overlaps into soup!
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < popups.length; i++) {
        const other = popups[i];
        if (Math.abs(other.x - cx) < 92 && Math.abs(other.y - cy) < 30) {
          cy = Math.max(58, cy - 30);
        }
      }
    }

    if (popups.length >= 6) {
      popups.shift();
    }

    popups.push({
      x: cx,
      y: cy,
      vy: -(o.speed || 58),
      text,
      color: o.color || '#ffe066',
      stroke: o.stroke || INK,
      size: o.size || 24,
      rot: (Math.random() - 0.5) * 0.18,
      life: o.life || 0.88,
      maxLife: o.life || 0.88
    });
  }

  // Start the sparkly squeegee Tidy-Up wipe!
  function startSqueegeeClean(onComplete) {
    squeegee = {
      y: -30,
      speed: Math.max(850, canvasH * 1.9),
      done: false,
      onComplete
    };
  }

  function clearImmediate() {
    wallCtx.clearRect(0, 0, canvasW, canvasH);
    wallDrips.length = 0;
    particles.length = 0;
    impactRings.length = 0;
    if (CR.Countdown) CR.Countdown.clearAllBlood();
  }

  function update(dt) {
    const floorY = CR.Workshop ? CR.Workshop.layout.floorY : canvasH - 80;

    // Squeegee clean wipe
    if (squeegee) {
      const prevY = squeegee.y;
      squeegee.y += squeegee.speed * dt;
      // Erase wall & clock blood above squeegee line
      const clearH = Math.min(canvasH, Math.ceil(squeegee.y));
      if (clearH > 0) {
        wallCtx.clearRect(0, 0, canvasW, clearH);
        if (CR.Countdown) CR.Countdown.clearAboveWorldY(squeegee.y);
      }
      // Remove drips above squeegee
      for (let i = wallDrips.length - 1; i >= 0; i--) {
        if (wallDrips[i].y <= squeegee.y) wallDrips.splice(i, 1);
      }
      // Emit cheerful sparkly soap bubbles along the squeegee bar!
      if (Math.floor(squeegee.y / 36) !== Math.floor(prevY / 36)) {
        for (let k = 0; k < 4; k++) {
          pushParticle({
            kind: 'bubble',
            x: Math.random() * canvasW,
            y: squeegee.y - 6,
            vx: (Math.random() - 0.5) * 40,
            vy: -(30 + Math.random() * 55),
            r: 5 + Math.random() * 8,
            life: 0.7 + Math.random() * 0.5,
            maxLife: 1.2,
            color: '#c5f6fa'
          });
        }
      }
      if (squeegee.y >= canvasH + 50) {
        const cb = squeegee.onComplete;
        squeegee = null;
        if (cb) cb();
      }
    }

    // Slow wall blood drips
    for (let i = wallDrips.length - 1; i >= 0; i--) {
      const d = wallDrips[i];
      const py = d.y;
      d.y += d.speed * dt;
      d.speed *= Math.pow(0.84, dt);
      d.life -= dt;
      const r = Math.max(1.1, d.w * (0.45 + 0.55 * Math.min(1, d.life / 2)));

      wallCtx.beginPath();
      wallCtx.moveTo(d.x, py);
      wallCtx.lineTo(d.x, d.y);
      wallCtx.lineCap = 'round';
      wallCtx.lineWidth = r * 1.4;
      wallCtx.strokeStyle = 'rgba(186, 14, 30, 0.85)';
      wallCtx.stroke();

      wallCtx.beginPath();
      wallCtx.arc(d.x, d.y, r * 0.85, 0, Math.PI * 2);
      wallCtx.fillStyle = 'rgba(212, 18, 36, 0.9)';
      wallCtx.fill();

      if (d.life <= 0 || d.y >= d.floorY || d.speed < 1.3) {
        wallDrips.splice(i, 1);
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }

      if (p.kind === 'flame' || p.kind === 'smoke' || p.kind === 'bubble') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.pow(0.3, dt);
        if (p.kind === 'smoke') p.r += 10 * dt;
      } else {
        p.vy += (p.kind === 'confetti' ? 380 : 1080) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.vrot) p.rot += p.vrot * dt;

        // Blood droplets stick to walls, floor, or countdown clock!
        if (p.kind === 'blood') {
          if (p.y >= floorY) {
            if (p.willStick) stampSplat(p.x, floorY + (Math.random() - 0.3) * 8, p.r * 1.6, p.vx * 0.4, 0, false);
            particles.splice(i, 1);
            continue;
          }
          if (p.x <= 8 || p.x >= canvasW - 8) {
            if (p.willStick) stampSplat(Math.max(8, Math.min(canvasW - 8, p.x)), p.y, p.r * 1.45, 0, p.vy * 0.4, false);
            particles.splice(i, 1);
            continue;
          }
          // Random mid-flight wall/clock stick for juicy arterial arcs!
          if (p.willStick && p.life < 0.28 && Math.random() < 0.14) {
            stampSplat(p.x, p.y, p.r * 1.3, p.vx * 0.3, p.vy * 0.3, true);
            particles.splice(i, 1);
            continue;
          }
        } else if (p.y >= floorY) {
          p.y = floorY;
          p.vy = -Math.abs(p.vy) * 0.42;
          p.vx *= 0.72;
        }
      }
    }

    // Impact rings
    for (let i = impactRings.length - 1; i >= 0; i--) {
      impactRings[i].life -= dt;
      if (impactRings[i].life <= 0) impactRings.splice(i, 1);
    }

    // Floating comic popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.life -= dt;
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.18, dt);
      if (pop.life <= 0) popups.splice(i, 1);
    }
  }

  function drawWallBlood(ctx) {
    if (canvasW > 1 && canvasH > 1) {
      ctx.drawImage(wallCanvas, 0, 0, canvasW, canvasH);
    }
  }

  function drawParticlesAndFX(ctx) {
    // Impact starbursts
    for (let i = 0; i < impactRings.length; i++) {
      const r = impactRings[i];
      const t = 1 - r.life / r.maxLife;
      const rad = r.r * (0.55 + t * 0.85);
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.rot);
      ctx.globalAlpha = Math.max(0, 1 - t);
      const spikes = 9;
      ctx.beginPath();
      for (let s = 0; s < spikes * 2; s++) {
        const a = (s / (spikes * 2)) * Math.PI * 2;
        const d = s % 2 === 0 ? rad : rad * 0.48;
        if (s === 0) ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        else ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
      ctx.closePath();
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = r.stroke;
      ctx.stroke();
      ctx.restore();
    }

    // Dynamic particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = Math.min(1, p.life / Math.min(0.25, p.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;

      if (p.kind === 'blood') {
        const ang = Math.atan2(p.vy, p.vx);
        const spd = Math.hypot(p.vx, p.vy);
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.scale(Math.min(2.4, 1 + spd / 420), 0.78);
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(55, 6, 12, 0.7)';
        ctx.stroke();
      } else if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.r;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
        ctx.stroke();
      } else if (p.kind === 'flame' || p.kind === 'smoke') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      } else if (p.kind === 'bubble') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(197, 246, 250, 0.55)';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#66d9e8';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.25, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
      } else if (p.kind === 'bone') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = '#fffaf0';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(-7, -2.5, 14, 5, 2);
        ctx.fill();
        ctx.stroke();
        [[-7, -2.5], [-7, 2.5], [7, -2.5], [7, 2.5]].forEach(([bx, by]) => {
          ctx.beginPath();
          ctx.arc(bx, by, 2.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      } else if (p.kind === 'star') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        for (let s = 0; s < 10; s++) {
          const a = (s / 10) * Math.PI * 2;
          const d = s % 2 === 0 ? p.r * 1.3 : p.r * 0.55;
          if (s === 0) ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
          else ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
      } else {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
        ctx.strokeRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
      }

      ctx.restore();
    }

    // Floating comic popups
    for (let i = 0; i < popups.length; i++) {
      const pop = popups[i];
      const progress = 1 - pop.life / pop.maxLife;
      // Spring pop-in during first 15%, fade out in last 30%
      const scale = progress < 0.15
        ? 0.5 + (progress / 0.15) * 0.65
        : progress < 0.25
          ? 1.15 - ((progress - 0.15) / 0.1) * 0.15
          : 1.0;
      const alpha = progress > 0.7 ? Math.max(0, 1 - (progress - 0.7) / 0.3) : 1;

      ctx.save();
      ctx.translate(pop.x, pop.y);
      ctx.rotate(pop.rot);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${pop.size}px "Trebuchet MS", "Arial Rounded MT Bold", Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(4, pop.size * 0.22);
      ctx.strokeStyle = pop.stroke;
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }

    // Squeegee Tidy-Up Bar Overlay
    if (squeegee) {
      const y = squeegee.y;
      ctx.save();
      // Glossy soapy shine band behind squeegee
      const grad = ctx.createLinearGradient(0, y - 55, 0, y);
      grad.addColorStop(0, 'rgba(197, 246, 250, 0)');
      grad.addColorStop(1, 'rgba(153, 233, 242, 0.55)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y - 55, canvasW, 55);

      // Rubber squeegee bar
      ctx.fillStyle = '#20c997';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(12, y - 10, canvasW - 24, 18, 9);
      ctx.fill();
      ctx.stroke();

      // White gleam stripe
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(24, y - 6, canvasW - 48, 4);
      ctx.restore();
    }
  }

  CR.Gore = {
    resize,
    stampSplat,
    addSmear,
    sprayBlood,
    burstFestiveBits,
    spraySparks,
    emitFire,
    addImpactFlash,
    addPopup,
    startSqueegeeClean,
    clearImmediate,
    update,
    drawWallBlood,
    drawParticlesAndFX
  };
})();
