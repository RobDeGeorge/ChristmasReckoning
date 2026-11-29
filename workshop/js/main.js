// Main entry point: responsive HiDPI canvas (desktop + mobile portrait/landscape),
// fixed-timestep physics loop, multi-touch pointer grab/fling/tear controls, and HUD bindings.

import { FIXED_DT, MAX_NODE_SPEED, SwingingSign } from './physics.js';
import { EffectsManager } from './blood.js';
import { WorkshopAudio } from './audio.js';
import { Elf } from './elf.js';
import { WorkshopScene } from './scene.js';

const BASE_W = 1280;
const BASE_H = 720;
const PORTRAIT_W = 560;
const MAX_ELVES = 18;

const canvas = document.getElementById('workshop');
const ctx = canvas.getContext('2d');
const hintEl = document.getElementById('hint');
const btnSpawn = document.getElementById('btn-spawn');
const btnMusic = document.getElementById('btn-music');
const btnSfx = document.getElementById('btn-sfx');
const btnClean = document.getElementById('btn-clean');

let worldW = BASE_W;
let worldH = BASE_H;
let viewScale = 1;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

const scene = new WorkshopScene();
const sign = new SwingingSign();
const audio = new WorkshopAudio();
const fx = new EffectsManager(worldW, worldH, sign.w, sign.h);

let elves = [];
let layout = scene.getLayout(worldW, worldH);
let autoRespawnTimer = 0;
let hasEverGrabbed = false;

// Multi-touch / mouse drag map: pointerId -> { elf, point, worldX, worldY, history }
const activeDrags = new Map();

function syncHudLabels() {
  const narrow = window.innerWidth <= 720;
  btnSpawn.querySelector('.btn-label').textContent = narrow ? 'Elves' : 'More Elves';
  btnMusic.querySelector('.btn-label').textContent = narrow
    ? (audio.musicEnabled ? 'Tune' : 'Tune')
    : (audio.musicEnabled ? 'Tune: On' : 'Tune: Off');
  btnSfx.querySelector('.btn-label').textContent = narrow
    ? (audio.sfxEnabled ? 'SFX' : 'Muted')
    : (audio.sfxEnabled ? 'SFX: On' : 'SFX: Off');
  btnClean.querySelector('.btn-label').textContent = narrow ? 'Tidy' : 'Tidy Up';
}

function computeViewport() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const oldW = worldW;
  const oldFloorY = layout ? layout.floorY : BASE_H - 56;
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  const aspect = vw / Math.max(1, vh);
  if (aspect < 1.05) {
    // Portrait phone / narrow tablet: dedicated 560px logical width so elves are big & thumb-friendly!
    worldW = PORTRAIT_W;
    viewScale = vw / worldW;
    worldH = Math.max(760, vh / viewScale);
  } else if (aspect >= BASE_W / BASE_H) {
    viewScale = vh / BASE_H;
    worldH = BASE_H;
    worldW = vw / viewScale;
  } else {
    // Square-ish tablet or small desktop window
    viewScale = vw / BASE_W;
    worldW = BASE_W;
    worldH = vh / viewScale;
  }

  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  layout = scene.getLayout(worldW, worldH);
  sign.setAnchor(layout.signRestX, layout.signRestY);
  fx.resize(worldW, worldH);
  syncHudLabels();

  // Keep existing elves cleanly inside room bounds after device rotation or resize
  const dxShift = (worldW - oldW) * 0.5;
  const dyShift = layout.floorY - oldFloorY;
  for (const elf of elves) {
    for (const p of elf.points) {
      if (p.impaledOn) {
        p.impaledOn = null;
        p.pinned = false;
      }
      p.x = Math.max(24, Math.min(worldW - 24, p.x + dxShift));
      p.y = Math.max(layout.ceilingY + 14, Math.min(layout.floorY - p.radius, p.y + dyShift));
      p.oldX = p.x;
      p.oldY = p.y;
    }
    elf.hasImpaledPoint = false;
  }
}

function clientToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / viewScale,
    y: (clientY - rect.top) / viewScale,
  };
}

function isElfGrabbed(elf) {
  for (const d of activeDrags.values()) {
    if (d.elf === elf) return true;
  }
  return false;
}

function handleElfDeath(deadElf) {
  scene.addCasualty(audio);
  for (const other of elves) {
    if (other !== deadElf && other.alive) {
      const dist = Math.hypot(other.centerX - deadElf.centerX, other.centerY - deadElf.centerY);
      if (dist < 420) {
        other.scare(deadElf.centerX, fx, audio);
      }
    }
  }
}

function spawnInitialElves() {
  elves = [];
  const count = layout.isCompact ? 5 : 7;
  const span = Math.max(80, layout.walkMaxX - layout.walkMinX);
  for (let i = 0; i < count; i++) {
    const x = layout.walkMinX + ((i + 0.5) / count) * span + (Math.random() - 0.5) * 20;
    elves.push(new Elf(x, layout.floorY));
  }
}

function spawnElfFromDoor(ringBell = true) {
  if (elves.length >= MAX_ELVES) {
    const oldestDeadIdx = elves.findIndex((e) => !e.alive && !isElfGrabbed(e));
    if (oldestDeadIdx !== -1) {
      elves.splice(oldestDeadIdx, 1);
    } else {
      return;
    }
  }

  scene.triggerDoor();
  if (ringBell) audio.playBell();

  const sx = layout.door.x + layout.door.w * 0.5;
  const sy = layout.floorY - 6;
  const elf = new Elf(sx, sy, { spawnDrop: true });
  const dir = layout.isCompact ? (Math.random() < 0.5 ? -1 : 1) : 1;
  elf.facing = dir;
  for (const p of elf.points) {
    p.setVelocity(dir * (3.6 + Math.random() * 2.2), -5.0 - Math.random() * 2.2);
  }
  fx.emitDust(sx, layout.floorY - 24, 8, '#fff5e1');
  fx.addSpeechPopup(sx, layout.door.topY - 12, 'Hiya!', false);
  elves.push(elf);
}

// Elf-on-elf bowling / collision impacts!
function resolveElfCollisions() {
  for (let i = 0; i < elves.length; i++) {
    const a = elves[i];
    const ax = a.pelvis.x;
    const ay = a.pelvis.y;
    const avx = a.pelvis.vx;
    const avy = a.pelvis.vy;
    const aSpd = Math.hypot(avx, avy);

    for (let j = i + 1; j < elves.length; j++) {
      const b = elves[j];
      const bx = b.pelvis.x;
      const by = b.pelvis.y;
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      const minDist = 30;
      if (dist >= minDist || dist < 0.01) continue;

      const bvx = b.pelvis.vx;
      const bvy = b.pelvis.vy;
      const relVx = avx - bvx;
      const relVy = avy - bvy;
      const relSpdPx = Math.hypot(relVx, relVy) / FIXED_DT;

      if (relSpdPx > 320 && (aSpd > 5 || Math.hypot(bvx, bvy) > 5)) {
        const nx = dx / dist;
        const ny = dy / dist;
        const knock = Math.min(14, relSpdPx / 120);

        for (const p of b.points) {
          if (!p.pinned) p.addImpulse(nx * knock * 0.65, ny * knock * 0.5 - 2.4);
        }
        for (const p of a.points) {
          if (!p.pinned) p.addImpulse(-nx * knock * 0.25, -ny * knock * 0.25);
        }

        if (b.alive && b.state !== 'grabbed' && b.state !== 'impaled') {
          b.state = 'ragdoll';
          b.settleTimer = 0;
          b.scare(ax, fx, audio);
        }
        if (a.alive && a.state !== 'grabbed' && a.state !== 'impaled' && Math.hypot(bvx, bvy) > 5) {
          a.state = 'ragdoll';
          a.settleTimer = 0;
        }

        if (relSpdPx > 560) {
          const dmg = (relSpdPx - 480) * 0.045;
          b.takeDamage(dmg, b.pelvis, nx, ny, fx, audio, handleElfDeath, { popupText: 'BONK!' });
        } else {
          audio.playSplat(0.35);
        }
      }
    }
  }
}

// ---- Pointer Input (Mouse & Multi-Touch) ----
function findElfUnderPointer(wx, wy, isTouch = false, excludePoints = null) {
  let bestElf = null;
  let bestPoint = null;
  let bestDist = isTouch ? 64 : 38;
  for (let i = elves.length - 1; i >= 0; i--) {
    const elf = elves[i];
    for (const p of elf.points) {
      if (p === elf.hatTip) continue;
      if (excludePoints && excludePoints.has(p)) continue;
      const d = Math.hypot(p.x - wx, p.y - wy) - p.radius * 0.45;
      if (d < bestDist) {
        bestDist = d;
        bestElf = elf;
        bestPoint = p;
      }
    }
  }
  return bestElf ? { elf: bestElf, point: bestPoint } : null;
}

function onPointerDown(e) {
  audio.unlock();
  const isTouch = e.pointerType === 'touch';
  const pos = clientToWorld(e.clientX, e.clientY);

  // Exclude points already held by another finger so 2 fingers can grab 2 different limbs or 2 elves!
  const heldPoints = new Set();
  for (const d of activeDrags.values()) heldPoints.add(d.point);

  const hit = findElfUnderPointer(pos.x, pos.y, isTouch, heldPoints);
  if (!hit) return;

  e.preventDefault();
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {}

  activeDrags.set(e.pointerId, {
    elf: hit.elf,
    point: hit.point,
    worldX: pos.x,
    worldY: pos.y,
    history: [{ x: pos.x, y: pos.y, t: performance.now() }],
  });

  hit.elf.onGrab(hit.point, fx, audio);
  canvas.classList.remove('can-grab');
  canvas.classList.add('grabbing');

  if (!hasEverGrabbed) {
    hasEverGrabbed = true;
    hintEl.classList.add('hidden');
  }

  for (const other of elves) {
    if (other !== hit.elf && other.alive) {
      const d = Math.hypot(other.centerX - hit.elf.centerX, other.centerY - hit.elf.centerY);
      if (d < 160 && Math.random() < 0.55) {
        other.scare(hit.elf.centerX, fx, audio);
      }
    }
  }
}

function onPointerMove(e) {
  const pos = clientToWorld(e.clientX, e.clientY);
  const d = activeDrags.get(e.pointerId);
  if (d) {
    e.preventDefault();
    d.worldX = pos.x;
    d.worldY = pos.y;
    const now = performance.now();
    d.history.push({ x: pos.x, y: pos.y, t: now });
    while (d.history.length > 2 && now - d.history[0].t > 75) {
      d.history.shift();
    }
    return;
  }

  // Hover grab cursor feedback on desktop mouse
  if (e.pointerType !== 'touch' && activeDrags.size === 0) {
    const hover = findElfUnderPointer(pos.x, pos.y, false);
    canvas.classList.toggle('can-grab', Boolean(hover));
  }
}

function releaseDragById(pointerId) {
  const d = activeDrags.get(pointerId);
  if (!d) return;
  activeDrags.delete(pointerId);

  let vx = 0;
  let vy = 0;
  if (d.history.length >= 2) {
    const oldest = d.history[0];
    const newest = d.history[d.history.length - 1];
    const dtMs = Math.max(8, newest.t - oldest.t);
    const scale = (FIXED_DT * 1000) / dtMs;
    vx = (newest.x - oldest.x) * scale * 1.18;
    vy = (newest.y - oldest.y) * scale * 1.18;

    const spd = Math.hypot(vx, vy);
    const maxThrow = MAX_NODE_SPEED * 0.92;
    if (spd > maxThrow) {
      const s = maxThrow / spd;
      vx *= s;
      vy *= s;
    }
  }

  // Only launch elf if no other finger is still holding it
  if (d.elf && !isElfGrabbed(d.elf)) {
    d.elf.onRelease(vx, vy);
  } else if (d.point) {
    d.point.setVelocity(vx, vy);
  }

  if (activeDrags.size === 0) {
    canvas.classList.remove('grabbing');
  }
}

function releaseAllDrags() {
  for (const id of Array.from(activeDrags.keys())) {
    releaseDragById(id);
  }
}

function onPointerUp(e) {
  if (activeDrags.has(e.pointerId)) {
    releaseDragById(e.pointerId);
  }
}

canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
window.addEventListener('pointermove', onPointerMove, { passive: false });
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);
// Extra iOS Safari audio unlock + scroll guard
canvas.addEventListener('touchstart', () => audio.unlock(), { passive: true });

// ---- HUD Controls ----
btnSpawn.addEventListener('click', () => {
  audio.unlock();
  spawnElfFromDoor(true);
});

btnMusic.addEventListener('click', () => {
  const next = !audio.musicEnabled;
  audio.setMusicEnabled(next);
  btnMusic.classList.toggle('active', next);
  btnMusic.setAttribute('aria-pressed', String(next));
  syncHudLabels();
});

btnSfx.addEventListener('click', () => {
  const next = !audio.sfxEnabled;
  audio.setSfxEnabled(next);
  btnSfx.classList.toggle('active', next);
  btnSfx.setAttribute('aria-pressed', String(next));
  const waves = document.getElementById('icon-sfx-waves');
  const mute = document.getElementById('icon-sfx-mute');
  if (waves) waves.style.display = next ? '' : 'none';
  if (mute) mute.style.display = next ? 'none' : '';
  syncHudLabels();
});

btnClean.addEventListener('click', () => {
  audio.unlock();
  audio.playMop();
  releaseAllDrags();
  fx.clearAll();
  scene.resetCasualties();
  spawnInitialElves();
});

// ---- Fixed-Timestep Simulation & Rendering ----
function stepPhysics(dt) {
  scene.update(dt);
  sign.update(dt);

  // Pull every grabbed ragdoll node smoothly toward its finger/cursor!
  const dragsArr = Array.from(activeDrags.values());
  for (const d of dragsArr) {
    const pt = d.point;
    const tx = Math.max(16, Math.min(worldW - 16, d.worldX));
    const ty = Math.max(layout.ceilingY + 12, Math.min(layout.floorY - 8, d.worldY));

    if (pt.impaledOn) {
      const pullDist = Math.hypot(tx - pt.x, ty - pt.y);
      if (pullDist > 42) {
        d.elf.unimpalePoint(pt, fx, audio);
      }
    } else {
      if (d.elf.hasImpaledPoint) {
        const pullDist = Math.hypot(tx - pt.x, ty - pt.y);
        if (pullDist > 118) {
          const group = d.elf._closestTearGroup(pt);
          if (group) d.elf.severJoint(group, fx, audio, handleElfDeath);
        }
      }

      const dx = tx - pt.x;
      const dy = ty - pt.y;
      const dist = Math.hypot(dx, dy);
      const maxStep = 28;
      if (dist > maxStep) {
        pt.x += (dx / dist) * maxStep;
        pt.y += (dy / dist) * maxStep;
      } else {
        pt.x = tx;
        pt.y = ty;
      }
      pt.oldX = pt.x - dx * 0.25;
      pt.oldY = pt.y - dy * 0.25;
    }
  }

  // Multi-touch bonus: pulling two different limbs on the SAME elf far apart rips them apart!
  for (let i = 0; i < dragsArr.length; i++) {
    for (let j = i + 1; j < dragsArr.length; j++) {
      const a = dragsArr[i];
      const b = dragsArr[j];
      if (a.elf === b.elf) {
        const stretch = Math.hypot(a.worldX - b.worldX, a.worldY - b.worldY);
        if (stretch > 155) {
          const group = a.elf._closestTearGroup(a.point) || a.elf._closestTearGroup(b.point);
          if (group) a.elf.severJoint(group, fx, audio, handleElfDeath);
        }
      }
    }
  }

  const env = {
    worldW,
    floorY: layout.floorY,
    ceilingY: layout.ceilingY,
    walkMinX: layout.walkMinX,
    walkMaxX: layout.walkMaxX,
    sign,
    workbench: layout.workbench,
    fireplace: layout.fireplace,
    sawblade: layout.sawblade,
    spikes: layout.spikes,
  };

  let aliveCount = 0;
  for (const elf of elves) {
    elf.update(dt, env, fx, audio, handleElfDeath);
    if (elf.alive) aliveCount++;
  }

  resolveElfCollisions();
  fx.update(dt, layout.floorY, worldW, sign);

  if (aliveCount === 0) {
    autoRespawnTimer += dt;
    if (autoRespawnTimer > 3.6) {
      autoRespawnTimer = 0;
      spawnElfFromDoor(true);
    }
  } else {
    autoRespawnTimer = 0;
  }
}

function render(time) {
  ctx.save();
  ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, 0, 0);

  if (fx.screenShake > 0.1) {
    const sx = (Math.random() - 0.5) * fx.screenShake;
    const sy = (Math.random() - 0.5) * fx.screenShake;
    ctx.translate(sx, sy);
  }

  // 1. Cozy cartoon workshop interior & hazards
  scene.renderBackground(ctx, layout, time);

  // 2. Persistent cartoon blood splatters, puddles, smears & scorch marks
  fx.renderRoomSplatters(ctx);

  // 3. Centerpiece swinging countdown sign (with its own sticky blood splatters!)
  scene.renderCountdownSign(ctx, sign, layout.ceilingY, fx.signCanvas, time);

  // 4. Articulated ragdoll elves (dead/back elves first, grabbed elves on top!)
  for (const elf of elves) {
    if (!elf.alive && !isElfGrabbed(elf)) elf.render(ctx, time);
  }
  for (const elf of elves) {
    if (elf.alive && !isElfGrabbed(elf)) elf.render(ctx, time);
  }
  for (const elf of elves) {
    if (isElfGrabbed(elf)) elf.render(ctx, time);
  }

  // 5. Dynamic blood spray, sparks, fire, smoke & comic speech/impact popups
  fx.renderParticles(ctx);
  fx.renderPopups(ctx);

  // 6. Hidden-until-first-kill swinging incident counter plaque
  scene.renderCasualtyPlaque(ctx, layout.ceilingY, layout.isCompact);

  ctx.restore();
}

// ---- Boot ----
computeViewport();
spawnInitialElves();
window.addEventListener('resize', computeViewport);
window.addEventListener('orientationchange', () => setTimeout(computeViewport, 120));

let lastTime = performance.now();
let accumulator = 0;

function frame(now) {
  const elapsed = Math.min(0.05, (now - lastTime) * 0.001);
  lastTime = now;
  accumulator += elapsed;

  while (accumulator >= FIXED_DT) {
    stepPhysics(FIXED_DT);
    accumulator -= FIXED_DT;
  }

  render(now * 0.001);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Light diagnostic hook for automated testing/inspection
window.__WORKSHOP__ = {
  getState: () => ({
    worldW,
    worldH,
    viewScale,
    isCompact: layout.isCompact,
    elfCount: elves.length,
    aliveCount: elves.filter((e) => e.alive).length,
    casualties: scene.casualties,
    particleCount: fx.particles.length,
    layout,
    elves: elves.map((e) => ({
      id: e.id,
      alive: e.alive,
      state: e.state,
      hp: Math.round(e.hp),
      onFire: e.onFire,
      x: Math.round(e.centerX),
      y: Math.round(e.centerY),
      headX: Math.round(e.head.x),
      headY: Math.round(e.head.y),
      severed: { ...e.severed },
    })),
  }),
};
