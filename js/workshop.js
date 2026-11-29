// Santa's Workshop hand-drawn storybook environment, responsive layout & room hazards
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const INK = '#2a1710';

  // Ambient falling snowflakes seen through the arched North Pole window
  const snowflakes = [];
  for (let i = 0; i < 42; i++) {
    snowflakes.push({
      u: Math.random(),
      v: Math.random(),
      r: 1.2 + Math.random() * 2.4,
      spd: 0.06 + Math.random() * 0.09,
      drift: Math.random() * Math.PI * 2
    });
  }

  // Physics-swaying fairy light string impulse
  let lightSway = 0;
  let lightSwayVel = 0;

  // Workshop door swing open timer (opens when fresh elves walk in!)
  let doorOpen = 0;

  // Buzzsaw state (always spinning gently as a toy-making saw; gets bloodier as elves meet it!)
  let sawAngle = 0;
  let sawBloodiness = 0;
  let sawSpinBoost = 0;

  // Spring-loaded Candy-Cane Spikes state (unlocked & toggled via dock!)
  let spikesActive = false;
  let spikeExtend = 0; // 0..1 animation

  // Responsive layout struct recalculated on resize
  const layout = {
    w: 1024,
    h: 768,
    isPortrait: false,
    elfScale: 1,
    floorY: 680,
    ceilingY: 36,
    leftWallX: 16,
    rightWallX: 1008,
    clock: { x: 300, y: 120, w: 420, h: 170, cx: 510, cy: 205, r: 22 },
    window: { x: 60, y: 90, w: 150, h: 190 },
    door: { x: 800, y: 420, w: 106, h: 180, spawnX: 853, spawnY: 580 },
    fireplace: {
      x: 24, y: 460, w: 168, h: 220,
      fireBox: { x: 52, y: 560, w: 112, h: 115 }
    },
    workbench: {
      x: 780, y: 570, w: 210, h: 110,
      saw: { x: 845, y: 570, r: 34 }
    },
    spikes: [] // Array of { x, y, nx, ny, len } computed dynamically
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function computeLayout(w, h) {
    layout.w = w;
    layout.h = h;
    layout.isPortrait = w < h * 1.02;

    const minDim = Math.min(w, h);
    layout.elfScale = clamp(minDim / 640, 0.64, 1.18);

    // Reserve clean wooden baseboard apron at bottom so the Chaos Dock never overlaps the floor!
    const dockReserve = h < 480 ? 64 : (layout.isPortrait ? 86 : 82);
    layout.floorY = h - dockReserve;
    layout.ceilingY = layout.isPortrait ? 44 : 38;
    layout.leftWallX = 12;
    layout.rightWallX = w - 12;

    const floorY = layout.floorY;

    if (layout.isPortrait) {
      // Portrait Mobile Layout: Big crisp countdown clock upper-center, cozy window mid-right,
      // workshop door centered between compact Fireplace (bottom-left) & Workbench + Buzzsaw (bottom-right).
      const cw = clamp(w * 0.88, 280, 460);
      const ch = clamp(cw * 0.41, 118, 175);
      const cx = w * 0.5;
      const cy = clamp(h * 0.265, layout.ceilingY + ch * 0.5 + 64, floorY * 0.44);
      layout.clock = { x: cx - cw * 0.5, y: cy - ch * 0.5, w: cw, h: ch, cx, cy, r: 18 };

      // Compact Fireplace bottom-left
      const fpW = clamp(w * 0.26, 88, 136);
      const fpH = clamp(fpW * 1.32, 122, 182);
      const fpX = 14;
      const fpY = floorY - fpH;
      layout.fireplace = {
        x: fpX,
        y: fpY,
        w: fpW,
        h: fpH,
        fireBox: {
          x: fpX + fpW * 0.16,
          y: fpY + fpH * 0.46,
          w: fpW * 0.68,
          h: fpH * 0.54
        }
      };

      // Compact Workbench + Buzzsaw bottom-right
      const wbW = clamp(w * 0.30, 104, 156);
      const wbH = clamp(66 * layout.elfScale, 52, 82);
      const wbX = w - wbW - 14;
      const wbY = floorY - wbH;
      const sawR = clamp(22 * layout.elfScale, 17, 28);
      layout.workbench = {
        x: wbX,
        y: wbY,
        w: wbW,
        h: wbH,
        saw: { x: wbX + wbW * 0.34, y: wbY, r: sawR }
      };

      // Workshop Door centered cleanly between fireplace & workbench!
      const openLeft = fpX + fpW + 10;
      const openRight = wbX - 10;
      const doorW = clamp((openRight - openLeft) * 0.48, 66, 102);
      const doorH = clamp(doorW * 1.6, 112, 168);
      const doorX = openLeft + (openRight - openLeft - doorW) * 0.5;
      layout.door = {
        x: doorX,
        y: floorY - doorH,
        w: doorW,
        h: doorH,
        spawnX: doorX + doorW * 0.5,
        spawnY: floorY - 34 * layout.elfScale
      };

      // Arched Snowy Window tucked gracefully on mid-right wall below clock
      const winW = clamp(w * 0.28, 86, 130);
      const winH = winW * 1.15;
      layout.window = {
        x: w - winW - 22,
        y: layout.clock.y + layout.clock.h + 22,
        w: winW,
        h: winH
      };
    } else {
      // Landscape / Desktop Layout: Grand centerpiece clock, cozy stone fireplace bottom-left,
      // snowy North Pole window upper-right (balancing chimney on left!), workshop door & workbench bottom-right!
      const isShort = h < 460;
      const cw = clamp(w * (isShort ? 0.38 : 0.42), 290, 560);
      const ch = clamp(cw * 0.37, isShort ? 106 : 134, 210);
      const cx = w * 0.5;
      const cy = clamp(h * (isShort ? 0.34 : 0.33), layout.ceilingY + ch * 0.5 + 24, floorY * 0.48);
      layout.clock = { x: cx - cw * 0.5, y: cy - ch * 0.5, w: cw, h: ch, cx, cy, r: 22 };

      // Cozy Stone Fireplace bottom-left
      const fpW = clamp(w * 0.16, 126, 200);
      const fpH = clamp(h * 0.32, 138, 248);
      const fpX = 20;
      const fpY = floorY - fpH;
      layout.fireplace = {
        x: fpX,
        y: fpY,
        w: fpW,
        h: fpH,
        fireBox: {
          x: fpX + fpW * 0.17,
          y: fpY + fpH * 0.47,
          w: fpW * 0.66,
          h: fpH * 0.53
        }
      };

      // Toymaker's Workbench + Spinning Buzzsaw bottom-right
      const wbW = clamp(w * 0.20, 150, 256);
      const wbH = clamp(h * 0.15, 68, 114);
      const wbX = w - wbW - 18;
      const wbY = floorY - wbH;
      const sawR = clamp(28 * layout.elfScale, 21, 36);
      layout.workbench = {
        x: wbX,
        y: wbY,
        w: wbW,
        h: wbH,
        saw: { x: wbX + wbW * 0.3, y: wbY, r: sawR }
      };

      // Arched Snowy Window on upper-right wall (zero overlap with chimney or clock!)
      const rightStart = layout.clock.x + layout.clock.w + 26;
      const rightSpace = w - rightStart - 24;
      const winW = clamp(rightSpace * 0.58, 84, 170);
      const winH = clamp(winW * 1.12, 94, 190);
      layout.window = {
        x: rightStart + Math.max(0, (rightSpace - winW) * 0.55),
        y: clamp(layout.clock.y - 4, layout.ceilingY + 26, Math.max(layout.ceilingY + 28, wbY - winH - 36)),
        w: rightSpace > 95 ? winW : 0,
        h: winH
      };

      // Workshop Door tucked nicely between center clock and workbench!
      const doorW = clamp(w * 0.092, 82, 126);
      const doorH = clamp(doorW * 1.62, 128, 206);
      const doorX = clamp(wbX - doorW - 24, layout.clock.x + layout.clock.w * 0.46, wbX - doorW - 12);
      layout.door = {
        x: doorX,
        y: floorY - doorH,
        w: doorW,
        h: doorH,
        spawnX: doorX + doorW * 0.5,
        spawnY: floorY - 34 * layout.elfScale
      };
    }

    // Build Candy-Cane Spike positions along ceiling rafters & upper side walls!
    const spikes = [];
    const spikeLen = clamp(32 * layout.elfScale, 24, 42);
    const step = clamp(34 * layout.elfScale, 26, 44);

    // Ceiling spikes across the top rafter
    for (let sx = 72; sx <= w - 72; sx += step) {
      spikes.push({ x: sx, y: layout.ceilingY, nx: 0, ny: 1, len: spikeLen });
    }
    // Left wall spikes (above fireplace)
    for (let sy = layout.ceilingY + 70; sy < layout.fireplace.y - 34; sy += step) {
      spikes.push({ x: layout.leftWallX, y: sy, nx: 1, ny: 0, len: spikeLen * 0.92 });
    }
    // Right wall spikes (above workbench)
    for (let sy = layout.ceilingY + 70; sy < layout.workbench.y - 46; sy += step) {
      spikes.push({ x: layout.rightWallX, y: sy, nx: -1, ny: 0, len: spikeLen * 0.92 });
    }
    layout.spikes = spikes;

    if (CR.Countdown) {
      CR.Countdown.setLayout(layout.clock);
    }
  }

  function impulseLights(amount) {
    lightSwayVel += amount;
  }

  function openDoor() {
    doorOpen = 1.0;
  }

  function boostSaw() {
    sawSpinBoost = 1.0;
    sawBloodiness = Math.min(1, sawBloodiness + 0.28);
  }

  function resetBloodyProps() {
    sawBloodiness = 0;
    spikesActive = false;
  }

  function toggleSpikes() {
    spikesActive = !spikesActive;
    if (CR.Audio) CR.Audio.spikeDeploy(spikesActive);
    return spikesActive;
  }

  function update(dt) {
    // Fairy lights spring sway
    const acc = -16 * lightSway - 3.2 * lightSwayVel;
    lightSwayVel += acc * dt;
    lightSway += lightSwayVel * dt;

    // Snowflakes drift
    for (let i = 0; i < snowflakes.length; i++) {
      const f = snowflakes[i];
      f.v += f.spd * dt;
      f.u += Math.sin(f.drift + f.v * 7) * 0.025 * dt;
      if (f.v > 1.04) {
        f.v = -0.04;
        f.u = Math.random();
      }
      if (f.u < 0) f.u += 1;
      if (f.u > 1) f.u -= 1;
    }

    // Workshop door swings back shut gently
    if (doorOpen > 0) {
      doorOpen = Math.max(0, doorOpen - dt * 1.15);
    }

    // Buzzsaw continuous gentle hum + bloody rev spin
    sawSpinBoost = Math.max(0, sawSpinBoost - dt * 1.8);
    sawAngle += (9.5 + sawSpinBoost * 24) * dt;

    // Candy-cane spikes smooth spring extension
    const target = spikesActive ? 1 : 0;
    spikeExtend += (target - spikeExtend) * Math.min(1, dt * 14);
    if (Math.abs(target - spikeExtend) < 0.005) spikeExtend = target;
  }

  // ---------------- Hand-Drawn Storybook Rendering ----------------

  function drawWallsAndFloor(ctx, time) {
    const { w, h, floorY, ceilingY } = layout;

    // 1. Warm cozy honey-timber back wall
    const wallGrad = ctx.createRadialGradient(w * 0.5, h * 0.35, 40, w * 0.5, h * 0.45, Math.max(w, h) * 0.85);
    wallGrad.addColorStop(0, '#c88c55');
    wallGrad.addColorStop(0.55, '#9d6234');
    wallGrad.addColorStop(1, '#683b1c');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, w, floorY);

    // Hand-drawn vertical timber planks
    const plankW = clamp(w / 14, 52, 92);
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.24)';
    ctx.lineWidth = 2;
    for (let px = plankW; px < w; px += plankW) {
      ctx.beginPath();
      ctx.moveTo(px, ceilingY);
      ctx.lineTo(px, floorY);
      ctx.stroke();

      // Subtle wood knots/grain lines
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.09)';
      ctx.beginPath();
      ctx.moveTo(px - plankW * 0.45, ceilingY + 30);
      ctx.quadraticCurveTo(px - plankW * 0.38, floorY * 0.45, px - plankW * 0.48, floorY - 30);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(42, 23, 16, 0.24)';
    }

    // Cozy lower wainscoting panel strip along back wall
    const wainY = floorY - Math.min(115, h * 0.16);
    ctx.fillStyle = 'rgba(72, 37, 18, 0.34)';
    ctx.fillRect(0, wainY, w, floorY - wainY);
    ctx.fillStyle = '#7e4420';
    ctx.fillRect(0, wainY - 6, w, 10);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, wainY - 6);
    ctx.lineTo(w, wainY - 6);
    ctx.moveTo(0, wainY + 4);
    ctx.lineTo(w, wainY + 4);
    ctx.stroke();

    // 2. Warm wooden floor + dock apron below
    const floorGrad = ctx.createLinearGradient(0, floorY, 0, h);
    floorGrad.addColorStop(0, '#854b25');
    floorGrad.addColorStop(0.25, '#683819');
    floorGrad.addColorStop(1, '#40210e');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorY, w, h - floorY);

    // Floorboard horizontal perspective grooves
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(42, 23, 16, 0.32)';
    ctx.lineWidth = 2;
    const rows = [floorY + 18, floorY + 40, floorY + 66];
    rows.forEach((ry) => {
      if (ry < h) {
        ctx.beginPath();
        ctx.moveTo(0, ry);
        ctx.lineTo(w, ry);
        ctx.stroke();
      }
    });
    for (let fx = 40; fx < w; fx += 96) {
      ctx.beginPath();
      ctx.moveTo(fx, floorY);
      ctx.lineTo(fx - 26, h);
      ctx.stroke();
    }

    // Cozy braided Christmas rug right in the center of the floor!
    const rugW = clamp(w * 0.36, 140, 340);
    const rugH = 18;
    const rugX = w * 0.5;
    const rugY = floorY + 12;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, rugW * 0.5, rugH * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#a8292b';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, rugW * 0.38, rugH * 0.34, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffd43b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(rugX, rugY, rugW * 0.24, rugH * 0.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2b7a4b';
    ctx.fill();
    ctx.restore();

    // 3. Top wooden ceiling beam & rafters
    const beamGrad = ctx.createLinearGradient(0, 0, 0, ceilingY);
    beamGrad.addColorStop(0, '#4a2511');
    beamGrad.addColorStop(1, '#733b1c');
    ctx.fillStyle = beamGrad;
    ctx.fillRect(0, 0, w, ceilingY);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, ceilingY);
    ctx.lineTo(w, ceilingY);
    ctx.stroke();

    // Left & right corner timber posts
    ctx.fillStyle = '#5c2f16';
    ctx.fillRect(0, 0, layout.leftWallX, floorY);
    ctx.fillRect(layout.rightWallX, 0, w - layout.rightWallX, floorY);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(layout.leftWallX, ceilingY);
    ctx.lineTo(layout.leftWallX, floorY);
    ctx.moveTo(layout.rightWallX, ceilingY);
    ctx.lineTo(layout.rightWallX, floorY);
    ctx.stroke();

    // Soft golden hearth glow radiating onto walls from fireplace
    const fp = layout.fireplace;
    const flick = 0.85 + 0.15 * Math.sin(time * 13) + 0.08 * Math.cos(time * 21);
    const glowR = Math.max(fp.w * 2.1, 240);
    const glow = ctx.createRadialGradient(
      fp.fireBox.x + fp.fireBox.w * 0.5,
      fp.fireBox.y + fp.fireBox.h * 0.55,
      10,
      fp.fireBox.x + fp.fireBox.w * 0.5,
      fp.fireBox.y + fp.fireBox.h * 0.55,
      glowR
    );
    glow.addColorStop(0, `rgba(255, 165, 55, ${0.28 * flick})`);
    glow.addColorStop(0.5, `rgba(255, 110, 25, ${0.1 * flick})`);
    glow.addColorStop(1, 'rgba(255, 110, 25, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  function drawWindow(ctx, time) {
    const win = layout.window;
    if (win.w < 50) return;

    ctx.save();
    const archR = win.w * 0.5;
    const archCenterY = win.y + archR;

    // Arched window clipping path
    function archPath(inset) {
      const i = inset || 0;
      const r = Math.max(4, archR - i);
      ctx.beginPath();
      ctx.arc(win.x + archR, archCenterY, r, Math.PI, 0, false);
      ctx.lineTo(win.x + win.w - i, win.y + win.h - i);
      ctx.lineTo(win.x + i, win.y + win.h - i);
      ctx.closePath();
    }

    // Outer wooden sill shadow
    archPath(-5);
    ctx.fillStyle = 'rgba(28, 12, 6, 0.25)';
    ctx.fill();

    // Outer frame
    archPath(0);
    ctx.fillStyle = '#733b1c';
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Night sky inside arched glass
    ctx.save();
    archPath(8);
    ctx.clip();

    const sky = ctx.createLinearGradient(0, win.y, 0, win.y + win.h);
    sky.addColorStop(0, '#102542');
    sky.addColorStop(0.65, '#1d4570');
    sky.addColorStop(1, '#3d6ea3');
    ctx.fillStyle = sky;
    ctx.fillRect(win.x, win.y, win.w, win.h);

    // Crescent moon
    const mx = win.x + win.w * 0.72;
    const my = win.y + win.h * 0.26;
    ctx.beginPath();
    ctx.arc(mx, my, win.w * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3bf';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx + win.w * 0.045, my - win.w * 0.025, win.w * 0.095, 0, Math.PI * 2);
    ctx.fillStyle = '#143055';
    ctx.fill();

    // Twinkling tiny stars
    const stars = [[0.25, 0.24], [0.44, 0.18], [0.34, 0.37], [0.62, 0.42]];
    stars.forEach(([su, sv], idx) => {
      const a = 0.5 + 0.5 * Math.sin(time * 3 + idx * 1.7);
      ctx.fillStyle = `rgba(255, 248, 210, ${a})`;
      ctx.beginPath();
      ctx.arc(win.x + win.w * su, win.y + win.h * sv, 1.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Distant snowy pine hills
    ctx.fillStyle = '#dceefb';
    ctx.beginPath();
    ctx.moveTo(win.x, win.y + win.h);
    ctx.quadraticCurveTo(win.x + win.w * 0.35, win.y + win.h * 0.72, win.x + win.w, win.y + win.h * 0.85);
    ctx.lineTo(win.x + win.w, win.y + win.h);
    ctx.closePath();
    ctx.fill();

    // Pine tree silhouettes
    const trees = [[0.24, 0.83, 18], [0.58, 0.86, 22], [0.8, 0.88, 16]];
    trees.forEach(([tu, tv, th]) => {
      const tx = win.x + win.w * tu;
      const ty = win.y + win.h * tv;
      ctx.fillStyle = '#1b4332';
      ctx.beginPath();
      ctx.moveTo(tx, ty - th);
      ctx.lineTo(tx - th * 0.45, ty);
      ctx.lineTo(tx + th * 0.45, ty);
      ctx.closePath();
      ctx.fill();
    });

    // Gently falling snowflakes
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    for (let i = 0; i < snowflakes.length; i++) {
      const f = snowflakes[i];
      ctx.beginPath();
      ctx.arc(win.x + f.u * win.w, win.y + f.v * win.h, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Frosty white snow piled on inner window sill
    ctx.fillStyle = '#f8f9fa';
    ctx.beginPath();
    ctx.ellipse(win.x + win.w * 0.28, win.y + win.h - 6, win.w * 0.28, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(win.x + win.w * 0.74, win.y + win.h - 5, win.w * 0.25, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Window muntin crossbars
    ctx.strokeStyle = '#733b1c';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(win.x + win.w * 0.5, win.y + 8);
    ctx.lineTo(win.x + win.w * 0.5, win.y + win.h - 8);
    ctx.moveTo(win.x + 8, win.y + win.h * 0.55);
    ctx.lineTo(win.x + win.w - 8, win.y + win.h * 0.55);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    archPath(8);
    ctx.stroke();

    // Chunky wooden window sill ledge
    ctx.fillStyle = '#8b4a25';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(win.x - 10, win.y + win.h - 4, win.w + 20, 14, 5);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function drawDoor(ctx) {
    const d = layout.door;
    ctx.save();

    // Door frame
    ctx.fillStyle = '#6c381b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(d.x - 7, d.y - 7, d.w + 14, d.h + 7, [d.w * 0.48, d.w * 0.48, 0, 0]);
    ctx.fill();
    ctx.stroke();

    // Dark snowy hallway behind door when swinging open
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(d.x, d.y, d.w, d.h, [d.w * 0.45, d.w * 0.45, 0, 0]);
    ctx.clip();

    const hallGrad = ctx.createLinearGradient(d.x, d.y, d.x, d.y + d.h);
    hallGrad.addColorStop(0, '#1d3557');
    hallGrad.addColorStop(1, '#457b9d');
    ctx.fillStyle = hallGrad;
    ctx.fillRect(d.x, d.y, d.w, d.h);

    // Door leaf (scales horizontally as it swings inward!)
    const swingScale = 1 - doorOpen * 0.72;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.scale(swingScale, 1);

    ctx.fillStyle = '#2d6a4f';
    ctx.fillRect(0, 0, d.w, d.h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(1, 1, d.w - 2, d.h - 2);

    // Plank seams
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(d.w * 0.33, 0); ctx.lineTo(d.w * 0.33, d.h);
    ctx.moveTo(d.w * 0.66, 0); ctx.lineTo(d.w * 0.66, d.h);
    ctx.stroke();

    // Cute Christmas wreath on the door!
    const wx = d.w * 0.5;
    const wy = d.h * 0.38;
    const wr = Math.min(20, d.w * 0.24);
    ctx.beginPath();
    ctx.arc(wx, wy, wr, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(5, wr * 0.42);
    ctx.strokeStyle = '#1b4332';
    ctx.stroke();
    ctx.lineWidth = Math.max(3, wr * 0.26);
    ctx.strokeStyle = '#40916c';
    ctx.stroke();
    // Little red bow
    ctx.fillStyle = '#e03131';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(wx, wy + wr * 0.82, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Brass doorknob
    ctx.beginPath();
    ctx.arc(d.w * 0.82, d.h * 0.58, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd43b';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();

    ctx.restore();
    ctx.restore();

    // Crisp outer arch outline
    ctx.beginPath();
    ctx.roundRect(d.x, d.y, d.w, d.h, [d.w * 0.45, d.w * 0.45, 0, 0]);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Cute brass shopkeeper bell above the door!
    const bellSway = Math.sin(doorOpen * 16) * 0.35;
    ctx.save();
    ctx.translate(d.x + d.w * 0.5, d.y - 12);
    ctx.rotate(bellSway);
    ctx.fillStyle = '#f5b82e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 7, Math.PI, 0);
    ctx.lineTo(9, 8);
    ctx.lineTo(-9, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function drawFireplace(ctx, time) {
    const fp = layout.fireplace;
    const fb = fp.fireBox;
    ctx.save();

    // Chimney shaft extending up
    const chimW = fp.w * 0.64;
    const chimX = fp.x + (fp.w - chimW) * 0.5;
    ctx.fillStyle = '#7c6f68';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillRect(chimX, layout.ceilingY, chimW, fp.y - layout.ceilingY + 12);
    ctx.strokeRect(chimX, layout.ceilingY, chimW, fp.y - layout.ceilingY + 12);

    // Stone hearth body
    ctx.fillStyle = '#8b7e74';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(fp.x, fp.y + 14, fp.w, fp.h - 14, [10, 10, 0, 0]);
    ctx.fill();
    ctx.stroke();

    // Storybook cobblestones texture
    ctx.strokeStyle = 'rgba(42, 23, 16, 0.35)';
    ctx.lineWidth = 2;
    const rows = 4;
    for (let r = 1; r < rows; r++) {
      const ry = fp.y + 20 + ((fp.h - 24) / rows) * r;
      ctx.beginPath();
      ctx.moveTo(fp.x + 4, ry);
      ctx.lineTo(fp.x + fp.w - 4, ry);
      ctx.stroke();
    }

    // Dark soot firebox arch
    ctx.beginPath();
    ctx.roundRect(fb.x, fb.y, fb.w, fb.h, [fb.w * 0.45, fb.w * 0.45, 0, 0]);
    ctx.fillStyle = '#1f120d';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Burning logs
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fb.x + 2, fb.y + 2, fb.w - 4, fb.h - 2, [fb.w * 0.44, fb.w * 0.44, 0, 0]);
    ctx.clip();

    const cx = fb.x + fb.w * 0.5;
    const baseY = fb.y + fb.h - 8;

    // Animated layered cartoon flames!
    const flicker1 = Math.sin(time * 13) * 5;
    const flicker2 = Math.cos(time * 17 + 1) * 4;
    const flameH = fb.h * 0.62;

    // Outer red-orange flame
    ctx.beginPath();
    ctx.moveTo(fb.x + fb.w * 0.12, baseY + 6);
    ctx.quadraticCurveTo(fb.x + fb.w * 0.08, baseY - flameH * 0.55, cx - fb.w * 0.14 + flicker2, baseY - flameH * 0.85);
    ctx.quadraticCurveTo(cx - fb.w * 0.04, baseY - flameH * 0.5, cx + flicker1, baseY - flameH * 1.12);
    ctx.quadraticCurveTo(cx + fb.w * 0.12, baseY - flameH * 0.6, cx + fb.w * 0.22 - flicker2, baseY - flameH * 0.82);
    ctx.quadraticCurveTo(fb.x + fb.w * 0.92, baseY - flameH * 0.4, fb.x + fb.w * 0.88, baseY + 6);
    ctx.closePath();
    ctx.fillStyle = '#ff5400';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#7a1608';
    ctx.stroke();

    // Inner bright yellow flame
    ctx.beginPath();
    ctx.moveTo(fb.x + fb.w * 0.25, baseY + 4);
    ctx.quadraticCurveTo(cx - fb.w * 0.12, baseY - flameH * 0.4, cx - flicker1 * 0.6, baseY - flameH * 0.72);
    ctx.quadraticCurveTo(cx + fb.w * 0.12, baseY - flameH * 0.35, fb.x + fb.w * 0.75, baseY + 4);
    ctx.closePath();
    ctx.fillStyle = '#ffd43b';
    ctx.fill();

    // Crossed wooden logs
    ctx.fillStyle = '#5c3317';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.save();
    ctx.translate(cx, baseY + 1);
    ctx.rotate(-0.14);
    ctx.beginPath();
    ctx.roundRect(-fb.w * 0.38, -7, fb.w * 0.76, 13, 5);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(0.28);
    ctx.beginPath();
    ctx.roundRect(-fb.w * 0.36, -6, fb.w * 0.72, 12, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Chunky carved wooden mantelpiece
    ctx.fillStyle = '#8b4a25';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(fp.x - 10, fp.y + 4, fp.w + 20, 18, 6);
    ctx.fill();
    ctx.stroke();

    // Two adorable hanging Christmas stockings on the mantel!
    const stockXs = [fp.x + fp.w * 0.24, fp.x + fp.w * 0.74];
    stockXs.forEach((sx, idx) => {
      const sway = Math.sin(time * 2.2 + idx * 1.4 + lightSway * 2) * 0.06;
      ctx.save();
      ctx.translate(sx, fp.y + 21);
      ctx.rotate(sway);
      ctx.fillStyle = idx === 0 ? '#d92626' : '#2b8a3e';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(7, 0);
      ctx.lineTo(7, 22);
      ctx.quadraticCurveTo(17, 26, 13, 35);
      ctx.quadraticCurveTo(5, 39, -5, 32);
      ctx.lineTo(-7, 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // White fluffy cuff
      ctx.fillStyle = '#fff6e5';
      ctx.beginPath();
      ctx.roundRect(-9, -2, 18, 8, 4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    ctx.restore();
  }

  function drawWorkbenchAndSaw(ctx, time) {
    const wb = layout.workbench;
    const saw = wb.saw;
    ctx.save();

    // Spinning steel buzzsaw blade protruding from the workbench table slot!
    ctx.save();
    ctx.beginPath();
    ctx.rect(wb.x - 20, wb.y - saw.r - 12, wb.w + 40, saw.r + 14);
    ctx.clip();

    ctx.save();
    ctx.translate(saw.x, saw.y + 2);
    ctx.rotate(sawAngle);

    const teeth = 16;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a1 = (i / teeth) * Math.PI * 2;
      const a2 = ((i + 0.45) / teeth) * Math.PI * 2;
      const a3 = ((i + 0.85) / teeth) * Math.PI * 2;
      const rOuter = saw.r;
      const rInner = saw.r * 0.78;
      if (i === 0) ctx.moveTo(Math.cos(a1) * rInner, Math.sin(a1) * rInner);
      ctx.lineTo(Math.cos(a2) * rOuter, Math.sin(a2) * rOuter);
      ctx.lineTo(Math.cos(a3) * rInner, Math.sin(a3) * rInner);
    }
    ctx.closePath();
    ctx.fillStyle = '#ced4da';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Bloody rim stains after slicing elves!
    if (sawBloodiness > 0.02) {
      ctx.beginPath();
      ctx.arc(0, 0, saw.r * 0.85, 0, Math.PI * 2);
      ctx.lineWidth = saw.r * 0.28;
      ctx.strokeStyle = `rgba(210, 18, 36, ${Math.min(0.85, sawBloodiness * 0.85)})`;
      ctx.stroke();
    }

    // Center hub nut
    ctx.beginPath();
    ctx.arc(0, 0, saw.r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#e03131';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    // Cute stacked wrapped Christmas presents sitting on right end of workbench
    const px = wb.x + wb.w * 0.65;
    const py = wb.y;
    const g1 = Math.min(34, wb.w * 0.2);
    // Gift 1 (red w/ gold ribbon)
    ctx.fillStyle = '#e03131';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(px, py - g1, g1, g1, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd43b';
    ctx.fillRect(px + g1 * 0.4, py - g1 + 1, g1 * 0.2, g1 - 2);
    ctx.fillRect(px + 1, py - g1 * 0.6, g1 - 2, g1 * 0.2);

    // Gift 2 (green stacked slightly crooked on top)
    const g2 = g1 * 0.72;
    ctx.save();
    ctx.translate(px + g1 * 0.55, py - g1 - g2 * 0.5);
    ctx.rotate(0.12);
    ctx.fillStyle = '#2b8a3e';
    ctx.beginPath();
    ctx.roundRect(-g2 * 0.5, -g2 * 0.5, g2, g2, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff6b6b';
    ctx.fillRect(-g2 * 0.12, -g2 * 0.5 + 1, g2 * 0.24, g2 - 2);
    ctx.restore();

    // Wooden workbench legs
    ctx.fillStyle = '#733b1c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    const legW = 16;
    ctx.fillRect(wb.x + 12, wb.y + 14, legW, wb.h - 14);
    ctx.strokeRect(wb.x + 12, wb.y + 14, legW, wb.h - 14);
    ctx.fillRect(wb.x + wb.w - 12 - legW, wb.y + 14, legW, wb.h - 14);
    ctx.strokeRect(wb.x + wb.w - 12 - legW, wb.y + 14, legW, wb.h - 14);

    // Cross shelf
    ctx.fillStyle = '#8b4a25';
    ctx.fillRect(wb.x + 22, wb.y + wb.h * 0.58, wb.w - 44, 12);
    ctx.strokeRect(wb.x + 22, wb.y + wb.h * 0.58, wb.w - 44, 12);

    // Thick wooden tabletop
    ctx.fillStyle = '#a85f30';
    ctx.beginPath();
    ctx.roundRect(wb.x - 6, wb.y, wb.w + 12, 18, 6);
    ctx.fill();
    ctx.stroke();

    // Saw slot slit on tabletop
    ctx.fillStyle = '#2a1710';
    ctx.fillRect(saw.x - saw.r * 0.9, wb.y + 2, saw.r * 1.8, 5);

    // Tiny subtle yellow hazard stripe plate under saw (looks like a cute workshop tool!)
    const badgeW = Math.min(54, wb.w * 0.34);
    ctx.fillStyle = '#ffd43b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(saw.x - badgeW * 0.5, wb.y + 22, badgeW, 14, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '900 8.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOY SAW', saw.x, wb.y + 29);

    // Subtle idle sawdust puff occasionally to draw the eye gently
    if (Math.random() < 0.06 && CR.Gore && !sawBloodiness) {
      CR.Gore.spraySparks(saw.x, saw.y - saw.r * 0.3, 1, '#f3d9a4');
    }

    ctx.restore();
  }

  function drawFairyLights(ctx, time) {
    const { w, ceilingY } = layout;
    const swags = w < 520 ? 2 : 3;
    const swagW = w / swags;
    const bulbColors = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#ff924c'];

    ctx.save();
    let bulbIdx = 0;
    for (let s = 0; s < swags; s++) {
      const x0 = s * swagW;
      const x1 = (s + 1) * swagW;
      const sag = (layout.isPortrait ? 28 : 34) + Math.sin(time * 1.8 + s) * 2;
      const cx = (x0 + x1) * 0.5 + lightSway * 22;
      const cy = ceilingY + sag;

      // Dark wire
      ctx.beginPath();
      ctx.moveTo(x0, ceilingY + 2);
      ctx.quadraticCurveTo(cx, cy, x1, ceilingY + 2);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Twinkling glowing bulbs along curve
      const bulbs = w < 520 ? 5 : 7;
      for (let b = 1; b <= bulbs; b++) {
        const t = b / (bulbs + 1);
        const omt = 1 - t;
        const bx = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
        const by = omt * omt * (ceilingY + 2) + 2 * omt * t * cy + t * t * (ceilingY + 2);
        const col = bulbColors[bulbIdx % bulbColors.length];
        const glow = 0.65 + 0.35 * Math.sin(time * 3.2 + bulbIdx * 0.9);

        // Warm halo
        ctx.beginPath();
        ctx.arc(bx, by + 6, 12 * glow, 0, Math.PI * 2);
        ctx.fillStyle = col + '38';
        ctx.fill();

        // Bulb glass
        ctx.beginPath();
        ctx.ellipse(bx, by + 6, 4.5, 6.2, 0, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = INK;
        ctx.stroke();

        // White shine dot
        ctx.beginPath();
        ctx.arc(bx - 1.3, by + 4.2, 1.3, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();

        bulbIdx++;
      }
    }
    ctx.restore();
  }

  // Razor-sharp peppermint Candy-Cane Spikes!
  function drawCandySpikes(ctx) {
    if (spikeExtend <= 0.01) return;
    const spikes = layout.spikes;
    ctx.save();
    for (let i = 0; i < spikes.length; i++) {
      const sp = spikes[i];
      const len = sp.len * spikeExtend;
      const halfBase = 9 * layout.elfScale;
      const ang = Math.atan2(sp.ny, sp.nx);

      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(ang);

      // Triangle razor cone
      ctx.beginPath();
      ctx.moveTo(0, -halfBase);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, halfBase);
      ctx.closePath();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#fff6f6';
      ctx.fill();

      // Peppermint crimson diagonal stripes!
      ctx.strokeStyle = '#e03131';
      ctx.lineWidth = 4.5;
      for (let st = -6; st < len + 12; st += 11) {
        ctx.beginPath();
        ctx.moveTo(st, -halfBase - 4);
        ctx.lineTo(st + 8, halfBase + 4);
        ctx.stroke();
      }
      ctx.restore();

      // Re-trace razor triangle path for crisp dark cartoon ink outline!
      ctx.beginPath();
      ctx.moveTo(0, -halfBase);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, halfBase);
      ctx.closePath();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Glint at sharp tip
      if (spikeExtend > 0.7) {
        ctx.beginPath();
        ctx.arc(len - 3, 0, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
      }

      ctx.restore();
    }
    ctx.restore();
  }

  CR.Workshop = {
    layout,
    computeLayout,
    update,
    impulseLights,
    openDoor,
    boostSaw,
    resetBloodyProps,
    toggleSpikes,
    areSpikesActive() { return spikesActive && spikeExtend > 0.55; },
    getSpikeExtend() { return spikeExtend; },
    drawBackground(ctx, time) {
      drawWallsAndFloor(ctx, time);
      drawWindow(ctx, time);
      drawDoor(ctx);
      drawFireplace(ctx, time);
    },
    drawForegroundProps(ctx, time) {
      drawWorkbenchAndSaw(ctx, time);
      drawCandySpikes(ctx);
      drawFairyLights(ctx, time);
    }
  };
})();
