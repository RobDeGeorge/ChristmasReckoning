// Main Loop, Multi-Touch Input Controller, Hit-Stop & Directional Screen Shake
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const canvas = document.getElementById('workshop');
  const ctx = canvas.getContext('2d');

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(2, window.devicePixelRatio || 1);

  // Juicy hit-stop micro-freeze & spring-damped directional screen shake
  let hitStopTimer = 0;
  let shakeMag = 0;
  let shakeDirX = 0;
  let shakeDirY = 0;

  // Multi-touch pointer state keyed by pointerId!
  // Each entry: { id, x, y, startX, startY, isTouch, mode, grabTarget, trail: [{x,y,t}] }
  const pointers = new Map();
  let hoverPos = null;

  // Wholesome subtle idle hint timer (only shown if player sits totally idle for ~6.5s before first interaction)
  let hasInteracted = false;
  let idleTime = 0;

  function resize() {
    viewW = Math.max(300, window.innerWidth);
    viewH = Math.max(300, window.innerHeight);
    dpr = Math.min(2, window.devicePixelRatio || 1);

    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';

    CR.Workshop.computeLayout(viewW, viewH);
    CR.Gore.resize(viewW, viewH);
  }

  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  // Compute snappy exponentially weighted flick velocity from last ~75ms of pointer movement!
  function computeThrowVelocity(trail) {
    if (!trail || trail.length < 2) return { vx: 0, vy: 0 };
    const now = performance.now();
    const recent = trail.filter(pt => now - pt.t <= 85);
    if (recent.length < 2) {
      const a = trail[trail.length - 2];
      const b = trail[trail.length - 1];
      const dt = Math.max(0.012, (b.t - a.t) / 1000);
      return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
    }
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = Math.max(0.016, (last.t - first.t) / 1000);
    // Blend average recent velocity with latest peak delta for crisp flick responsiveness
    const avgVx = (last.x - first.x) / dt;
    const avgVy = (last.y - first.y) / dt;
    const prev = recent[recent.length - 2];
    const instDt = Math.max(0.01, (last.t - prev.t) / 1000);
    const instVx = (last.x - prev.x) / instDt;
    const instVy = (last.y - prev.y) / instDt;
    return {
      vx: avgVx * 0.6 + instVx * 0.4,
      vy: avgVy * 0.6 + instVy * 0.4
    };
  }

  function markInteracted() {
    if (!hasInteracted) {
      hasInteracted = true;
      const hint = document.getElementById('idle-hint');
      if (hint) hint.hidden = true;
    }
    CR.Audio.unlock();
  }

  // ---------------- Pointer Events (Mouse + Full Multi-Touch!) ----------------

  function onPointerDown(e) {
    // Ignore right-click menu buttons
    if (e.button === 2) return;
    markInteracted();

    const pos = getCanvasPos(e);
    const isTouch = e.pointerType === 'touch';
    const tool = CR.Gamification.getActiveTool();

    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}

    const ptr = {
      id: e.pointerId,
      x: pos.x,
      y: pos.y,
      startX: pos.x,
      startY: pos.y,
      isTouch,
      mode: tool,
      grabTarget: null,
      trail: [{ x: pos.x, y: pos.y, t: performance.now() }]
    };

    if (tool === 'grab') {
      const grabbed = CR.Ragdoll.tryGrab(e.pointerId, pos.x, pos.y, isTouch);
      if (grabbed) {
        ptr.grabTarget = grabbed;
        canvas.classList.add('grabbing');
      } else {
        // Clicking empty workshop props gives cute interactive feedback!
        // E.g. tapping the Countdown Clock rattles it slightly; tapping the door spawns a fresh elf if room isn't full!
        const d = CR.Workshop.layout.door;
        if (pos.x >= d.x && pos.x <= d.x + d.w && pos.y >= d.y && pos.y <= d.y + d.h) {
          if (CR.Ragdoll.elves.filter(el => !el.dead).length < 9) {
            CR.Ragdoll.createElf(d.spawnX, d.spawnY, { entering: true });
          }
        } else if (CR.Countdown.containsPoint(pos.x, pos.y, 0)) {
          CR.Countdown.impact(pos.x, pos.y, 0.35);
          CR.Audio.doorJingle();
        }
      }
    } else if (tool === 'anvil') {
      CR.Toys.dropHeavyObject(pos.x);
    } else if (tool === 'bomb') {
      ptr.mode = 'bomb';
    } else if (tool === 'bowling' || tool === 'saw') {
      CR.Toys.setAimPreview({
        x0: pos.x,
        y0: pos.y,
        x1: pos.x,
        y1: pos.y,
        color: tool === 'bowling' ? '#ffe066' : '#ff6b6b'
      });
    }

    pointers.set(e.pointerId, ptr);
  }

  function onPointerMove(e) {
    const pos = getCanvasPos(e);
    if (e.pointerType !== 'touch') {
      hoverPos = pos;
    }

    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;

    ptr.x = pos.x;
    ptr.y = pos.y;
    ptr.trail.push({ x: pos.x, y: pos.y, t: performance.now() });
    if (ptr.trail.length > 12) ptr.trail.shift();

    if (ptr.mode === 'bowling' || ptr.mode === 'saw') {
      CR.Toys.setAimPreview({
        x0: ptr.startX,
        y0: ptr.startY,
        x1: pos.x,
        y1: pos.y,
        color: ptr.mode === 'bowling' ? '#ffe066' : '#ff6b6b'
      });
    }
  }

  function onPointerUp(e) {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    pointers.delete(e.pointerId);

    if (ptr.grabTarget) {
      const vel = computeThrowVelocity(ptr.trail);
      CR.Ragdoll.releaseGrab(ptr.grabTarget, vel.vx, vel.vy);
      if (pointers.size === 0) canvas.classList.remove('grabbing');
    } else if (ptr.mode === 'bowling') {
      CR.Toys.setAimPreview(null);
      const dx = ptr.startX - ptr.x;
      const dy = ptr.startY - ptr.y;
      CR.Toys.launchBowlingBall(ptr.startX, ptr.startY, dx * 7.2, dy * 7.2);
    } else if (ptr.mode === 'saw') {
      CR.Toys.setAimPreview(null);
      const dx = ptr.startX - ptr.x;
      const dy = ptr.startY - ptr.y;
      CR.Toys.launchSawDisc(ptr.startX, ptr.startY, dx * 7.5, dy * 7.5);
    } else if (ptr.mode === 'bomb') {
      const vel = computeThrowVelocity(ptr.trail);
      CR.Toys.tossPresentBomb(ptr.x, ptr.y, vel.vx * 0.55, Math.min(-120, vel.vy * 0.55));
    }
  }

  // ---------------- Audio Buttons & Keyboard Shortcuts ----------------

  function bindControls() {
    const btnMusic = document.getElementById('btn-music');
    const btnSfx = document.getElementById('btn-sfx');
    if (btnMusic) btnMusic.addEventListener('click', () => CR.Audio.toggleMusic());
    if (btnSfx) btnSfx.addEventListener('click', () => CR.Audio.toggleSfx());
    CR.Audio.syncUI();

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'm') CR.Audio.toggleMusic();
      else if (k === '1') CR.Gamification.selectTool('grab');
      else if (k === '2') CR.Gamification.selectTool('bowling');
      else if (k === '3') CR.Gamification.selectTool('anvil');
      else if (k === '4') CR.Gamification.selectTool('saw');
      else if (k === '5') CR.Gamification.selectTool('bomb');
      else if (k === 's' && CR.Gamification.isUnlocked('spikes')) {
        const btn = document.getElementById('btn-spikes');
        if (btn) btn.click();
      } else if (k === 'r' && CR.Gamification.isUnlocked('rush')) {
        const btn = document.getElementById('btn-rush');
        if (btn) btn.click();
      } else if (k === 'c' && CR.Gamification.isRevealed()) {
        CR.Gamification.triggerTidyUp();
      }
    });
  }

  // ---------------- Render & Fixed-Clamped Frame Loop ----------------

  let lastTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    // Gentle wholesome idle hint if untouched for 6.5 seconds
    if (!hasInteracted) {
      idleTime += rawDt;
      if (idleTime > 6.5) {
        const hint = document.getElementById('idle-hint');
        if (hint && hint.hidden) hint.hidden = false;
      }
    }

    // Decay screen shake
    if (shakeMag > 0.1) {
      shakeMag *= Math.pow(0.0015, rawDt);
    } else {
      shakeMag = 0;
    }

    // Hit-stop micro-freeze (pauses ragdoll/toy sim for 30-60ms on brutal hits for ultra-juicy impact!)
    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - rawDt);
    } else {
      CR.Workshop.update(rawDt);
      CR.Countdown.update(rawDt);
      CR.Ragdoll.update(rawDt, pointers, hoverPos);
      CR.Toys.update(rawDt);
      CR.Gore.update(rawDt);
      CR.Gamification.update(rawDt);
    }

    // ---- Draw Full Crisp Storybook Scene ----
    const timeSec = now * 0.001;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Apply directional camera shake!
    if (shakeMag > 0.2) {
      const sx = (Math.random() - 0.5) * 2 * shakeMag + shakeDirX * shakeMag * 0.45;
      const sy = (Math.random() - 0.5) * 2 * shakeMag + shakeDirY * shakeMag * 0.45;
      ctx.translate(sx, sy);
    }

    // 1. Cozy timber walls, floor, snowy window, door, crackling fireplace
    CR.Workshop.drawBackground(ctx, timeSec);

    // 2. Persistent cartoon blood splatters & drips on walls & floor!
    CR.Gore.drawWallBlood(ctx);

    // 3. Centerpiece Grand Christmas Countdown Clock (+ its own sticky blood splatters & drips!)
    CR.Countdown.draw(ctx, timeSec, CR.Gamification.getRankIndex());

    // 4. Foreground workshop props: Toy Workbench + Spinning Buzzsaw, Candy-Cane Spikes, Fairy Lights!
    CR.Workshop.drawForegroundProps(ctx, timeSec);

    // 5. Elves, ragdolls & detached tumbling gibs!
    CR.Ragdoll.drawAll(ctx);

    // 6. Active Chaos Toys (Bowling balls, Anvils, Saw discs, Present bombs, Aim arrows)
    CR.Toys.drawAll(ctx);

    // 7. Dynamic particles, starburst flashes, floating comic popups & Tidy-Up squeegee wipe!
    CR.Gore.drawParticlesAndFX(ctx);

    ctx.restore();
  }

  CR.Main = {
    triggerHitStop(sec) {
      hitStopTimer = Math.max(hitStopTimer, sec || 0.04);
    },
    addShake(mag, dx, dy) {
      shakeMag = Math.min(20, Math.max(shakeMag, mag || 6));
      const len = Math.hypot(dx || 0, dy || 0);
      if (len > 0.1) {
        shakeDirX = dx / len;
        shakeDirY = dy / len;
      }
    }
  };

  // Boot!
  resize();
  CR.Gamification.init();
  CR.Ragdoll.seedWholesomeCrew();
  bindControls();

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('resize', resize);

  requestAnimationFrame(frame);
})();
