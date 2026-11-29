// Main entry point: responsive HiDPI canvas (desktop + mobile),
// 120 Hz substepped Verlet ragdoll loop, pinned multi-touch grab/whip-throw/tear controls,
// bowling & ragdoll-vs-ragdoll collisions, scare zones, and HUD bindings.

import { SUB, MAX_STEP_VEL, clamp, SwingingSign } from './physics.js';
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
let scares = [];
let layout = scene.getLayout(worldW, worldH);
let spawnTimer = 0;
let hasEverGrabbed = false;

// Active pointer grabs: pointerId -> { e, i, x, y, tx, ty }
const grabs = new Map();

function targetAliveCount() {
  return layout.isCompact ? 5 : 7;
}

function syncHudLabels() {
  const narrow = window.innerWidth <= 720;
  btnSpawn.querySelector('.btn-label').textContent = narrow ? 'Elves' : 'More Elves';
  btnMusic.querySelector('.btn-label').textContent = narrow
    ? 'Tune'
    : (audio.musicEnabled ? 'Tune: On' : 'Tune: Off');
  btnSfx.querySelector('.btn-label').textContent = narrow
    ? (audio.sfxEnabled ? 'SFX' : 'Muted')
    : (audio.sfxEnabled ? 'SFX: On' : 'SFX: Off');
  btnClean.querySelector('.btn-label').textContent = narrow ? 'Tidy' : 'Tidy Up';
}

function computeViewport() {
  const vv = window.visualViewport;
  const vw = Math.round(vv ? vv.width : window.innerWidth);
  const vh = Math.round(vv ? vv.height : window.innerHeight);
  const oldW = worldW;
  const oldFloorY = layout ? layout.floorY : BASE_H - 56;
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  const aspect = vw / Math.max(1, vh);
  if (aspect < 1.05) {
    worldW = PORTRAIT_W;
    viewScale = vw / worldW;
    worldH = Math.max(760, vh / viewScale);
  } else if (aspect >= BASE_W / BASE_H) {
    viewScale = vh / BASE_H;
    worldH = BASE_H;
    worldW = vw / viewScale;
  } else {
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

  // Keep existing elves cleanly inside room bounds after resize/rotation
  const dxShift = (worldW - oldW) * 0.5;
  const dyShift = layout.floorY - oldFloorY;
  for (const e of elves) {
    e.x = clamp(e.x + dxShift, layout.walkMinX, layout.walkMaxX);
    for (const pt of e.p) {
      if (pt.impaledOn) {
        pt.impaledOn = null;
        pt.pin = false;
      }
      pt.x = clamp(pt.x + dxShift, 24, worldW - 24);
      pt.y = clamp(pt.y + dyShift, layout.ceilingY + 14, layout.floorY + e.z - pt.r);
      pt.px = pt.x;
      pt.py = pt.y;
    }
    e.hasImpaledPoint = false;
  }
  for (const gr of grabs.values()) {
    gr.x = clamp(gr.x + dxShift, 20, worldW - 20);
    gr.y = clamp(gr.y + dyShift, layout.ceilingY + 14, layout.floorY - 8);
    gr.tx = clamp(gr.tx + dxShift, 20, worldW - 20);
    gr.ty = clamp(gr.ty + dyShift, layout.ceilingY + 14, layout.floorY - 8);
  }
}

function clientToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / viewScale,
    y: (clientY - rect.top) / viewScale,
  };
}

function handleElfDeath(deadElf) {
  scene.addCasualty(audio);
  scares.push({ x: deadElf.p[2].x, t: 2.8 });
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
  scares = [];
  const count = targetAliveCount();
  const span = Math.max(80, layout.walkMaxX - layout.walkMinX);
  for (let i = 0; i < count; i++) {
    const x = layout.walkMinX + ((i + 0.5) / count) * span + (Math.random() - 0.5) * 20;
    elves.push(new Elf(x, layout.floorY));
  }
}

function spawnElfFromDoor(ringBell = true) {
  if (elves.length >= MAX_ELVES) {
    const oldestDeadIdx = elves.findIndex((e) => e.dead && e.held === 0);
    if (oldestDeadIdx !== -1) {
      elves.splice(oldestDeadIdx, 1);
    } else {
      return;
    }
  }

  scene.triggerDoor();
  if (ringBell) audio.playBell();

  const sx = layout.door.x + layout.door.w * 0.5;
  const dir = layout.isCompact ? (Math.random() < 0.5 ? -1 : 1) : 1;
  const elf = new Elf(sx, layout.floorY - 6, {
    dir,
    spawnDrop: true,
    vx: dir * (220 + Math.random() * 140),
    vy: -(320 + Math.random() * 140),
  });
  fx.emitDust(sx, layout.floorY - 24, 8, '#fff5e1');
  fx.addSpeechPopup(elf.head.x, elf.head.y - 42, 'Hiya!', false, elf.head);
  elves.push(elf);
}

// ---- Elf-to-Elf Bowling & Ragdoll Body-Part Collisions (from Exp 2, 120 Hz!) ----
function collideElves() {
  for (const A of elves) {
    if (A.state !== 'rag') continue;
    const h = A.p[2];
    const vx = (h.x - h.px) / SUB;
    const vy = (h.y - h.py) / SUB;
    const sp = Math.hypot(vx, vy);

    // Phase 1: Fast flying/thrown elves bowl over standing elves!
    if (sp > 520) {
      for (const B of elves) {
        if (B === A || B.state === 'rag') continue;
        const mx = (B.p[1].x + B.p[2].x) * 0.5;
        const my = (B.p[1].y + B.p[2].y) * 0.5;
        const reach = 0.34 * B.L;
        if (Math.hypot(h.x - mx, h.y - my) > reach && Math.hypot(A.p[0].x - mx, A.p[0].y - my) > reach) {
          continue;
        }
        B.toRag(vx * 0.8, vy * 0.5 - 260);
        const dmg = (sp - 350) * 0.028;
        B.hurt(dmg, 'head', B.p[1], vx / (sp || 1), -0.4, fx, audio, handleElfDeath, { popupText: 'BONK!' });
        A.hurt(dmg * 0.45, 'torso', A.p[2], -vx / (sp || 1), -0.3, fx, audio, handleElfDeath, {
          silentSplat: true,
          noPopup: true,
        });
        for (const pt of A.p) {
          if (pt.pin) continue;
          pt.px = pt.x - (pt.x - pt.px) * 0.65;
          pt.py = pt.y - (pt.y - pt.py) * 0.65;
        }
        fx.addShake(4);
        scares.push({ x: mx, t: 1.6 });
      }
    }

    // Phase 2: Ragdoll-vs-ragdoll solid body separation & high-speed collisions
    for (const B of elves) {
      if (B.id <= A.id || B.state !== 'rag') continue;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const a = A.p[i];
          const b = B.p[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const min = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min || d2 < 1e-6) continue;

          const d = Math.sqrt(d2);
          const wa = a.pin ? 0 : 1;
          const wb = b.pin ? 0 : 1;
          if (wa + wb === 0) continue;

          const k = (min - d) / d / (wa + wb);
          const rel = Math.hypot((a.x - a.px) - (b.x - b.px), (a.y - a.py) - (b.y - b.py)) / SUB;
          a.x -= dx * k * wa;
          a.y -= dy * k * wa;
          b.x += dx * k * wb;
          b.y += dy * k * wb;

          if (rel > 900 && a.hit <= 0 && b.hit <= 0) {
            a.hit = b.hit = 0.2;
            const dmg = (rel - 900) * 0.024;
            A.hurt(dmg, 'head', a, -dx / d, -dy / d, fx, audio, handleElfDeath, { popupText: 'WHAM!' });
            B.hurt(dmg, 'head', b, dx / d, dy / d, fx, audio, handleElfDeath, {
              silentSplat: true,
              noPopup: true,
            });
          }
        }
      }
    }
  }
}

// ---- Pointer Input (Mouse & Multi-Touch Pinned Grabbing) ----
function nearestPoint(wx, wy, isTouch = false, excludeMap = null) {
  let best = null;
  // Ensure generous >= 44 CSS px thumb grab radius on touchscreens across all viewport scales
  let bestDist = isTouch ? Math.max(62, 44 / Math.max(0.35, viewScale)) : 38;
  for (let idx = elves.length - 1; idx >= 0; idx--) {
    const e = elves[idx];
    if (e.alpha < 0.5) continue;
    for (let i = 0; i < e.p.length; i++) {
      if (excludeMap && excludeMap.has(e.p[i])) continue;
      const pt = e.p[i];
      const d = Math.hypot(pt.x - wx, pt.y - wy) - pt.r * 0.7;
      if (d < bestDist) {
        bestDist = d;
        best = { e, i };
      }
    }
  }
  return best;
}

function onPointerDown(ev) {
  audio.unlock();
  const isTouch = ev.pointerType === 'touch';
  const pos = clientToWorld(ev.clientX, ev.clientY);

  // Exclude points already held by another finger so 2 fingers can rip an elf apart!
  const heldPts = new Set();
  for (const gr of grabs.values()) heldPts.add(gr.e.p[gr.i]);

  const hit = nearestPoint(pos.x, pos.y, isTouch, heldPts);
  if (!hit) return;

  ev.preventDefault();
  try {
    canvas.setPointerCapture(ev.pointerId);
  } catch {}

  const { e, i } = hit;
  e.onGrab(i, fx, audio);
  const pt = e.p[i];
  grabs.set(ev.pointerId, {
    e,
    i,
    x: pt.x,
    y: pt.y,
    tx: clamp(pos.x, pt.r + 14, worldW - 14 - pt.r),
    ty: clamp(pos.y, layout.ceilingY + pt.r, layout.floorY + e.z - pt.r),
  });

  canvas.classList.remove('can-grab');
  canvas.classList.add('grabbing');

  if (!hasEverGrabbed) {
    hasEverGrabbed = true;
    hintEl.classList.add('hidden');
  }
}

function onPointerMove(ev) {
  const pos = clientToWorld(ev.clientX, ev.clientY);
  const gr = grabs.get(ev.pointerId);
  if (gr) {
    ev.preventDefault();
    const r = gr.e.p[gr.i].r;
    gr.tx = clamp(pos.x, 14 + r, worldW - 14 - r);
    gr.ty = clamp(pos.y, layout.ceilingY + r, layout.floorY + gr.e.z - r);
    return;
  }

  if (ev.pointerType !== 'touch' && grabs.size === 0) {
    const hover = nearestPoint(pos.x, pos.y, false);
    canvas.classList.toggle('can-grab', Boolean(hover));
  }
}

function releaseGrab(pointerId) {
  const gr = grabs.get(pointerId);
  if (!gr) return;
  grabs.delete(pointerId);

  const e = gr.e;
  e.held = Math.max(0, e.held - 1);

  // Unpin point unless another pointer is still holding it or it's impaled on a spike
  let stillHeld = false;
  for (const other of grabs.values()) {
    if (other.e === e && other.i === gr.i) stillHeld = true;
  }
  const pt = e.p[gr.i];
  if (!stillHeld && !pt.impaledOn) {
    pt.pin = false;
  }

  // Natural Verlet throw momentum clamped safely so elves never tunnel
  for (const p of e.p) {
    if (p.pin) continue;
    const vx = p.x - p.px;
    const vy = p.y - p.py;
    const v = Math.hypot(vx, vy);
    if (v > MAX_STEP_VEL) {
      p.px = p.x - (vx / v) * MAX_STEP_VEL;
      p.py = p.y - (vy / v) * MAX_STEP_VEL;
    }
  }

  if (grabs.size === 0) {
    canvas.classList.remove('grabbing');
  }
}

function releaseAllGrabs() {
  for (const id of Array.from(grabs.keys())) {
    releaseGrab(id);
  }
}

function onPointerUp(ev) {
  if (grabs.has(ev.pointerId)) {
    releaseGrab(ev.pointerId);
  }
}

canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
window.addEventListener('pointermove', onPointerMove, { passive: false });
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
// Prevent iOS Safari rubber-band scroll, pinch-zoom & double-tap zoom on the canvas + unlock audio
canvas.addEventListener('touchstart', (ev) => {
  audio.unlock();
  ev.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (ev) => {
  ev.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => audio.unlock(), { passive: true });
window.addEventListener('blur', releaseAllGrabs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllGrabs();
});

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
  releaseAllGrabs();
  fx.clearAll();
  scene.resetCasualties();
  spawnInitialElves();
});

// ---- 120 Hz Physics Substep + Frame Loop ----
function getEnv() {
  return {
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
}

function substep(env) {
  sign.update(SUB);

  // Smoothly pull pinned grabbed nodes toward pointer target
  for (const gr of grabs.values()) {
    const pt = gr.e.p[gr.i];
    if (pt.impaledOn) {
      // Yank directly on an impaled node to pull it free off the candy-cane spike!
      if (Math.hypot(gr.tx - pt.x, gr.ty - pt.y) > 38) {
        gr.e.unimpalePoint(gr.i, fx, audio);
        pt.pin = true;
      } else {
        gr.x = pt.x;
        gr.y = pt.y;
        continue;
      }
    }
    const k = Math.min(1, SUB * 28);
    gr.x += (gr.tx - gr.x) * k;
    gr.y += (gr.ty - gr.y) * k;
    pt.px = pt.x;
    pt.py = pt.y;
    pt.x = gr.x;
    pt.y = gr.y;
  }

  for (const e of elves) {
    if (e.state === 'rag') {
      e.stepRag(SUB, env, fx, audio, handleElfDeath);
    }
  }

  collideElves();
}

function render(time) {
  ctx.save();
  ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, 0, 0);

  if (fx.screenShake > 0.15) {
    const sx = (Math.random() - 0.5) * fx.screenShake;
    const sy = (Math.random() - 0.5) * fx.screenShake;
    ctx.translate(sx, sy);
  }

  // 1. Cozy storybook workshop interior & hazards
  scene.renderBackground(ctx, layout, time);

  // 2. Persistent cartoon blood splatters, puddles, smears & scorch marks
  fx.renderRoomSplatters(ctx);

  // 3. Swinging centerpiece countdown sign (with its own clipped sticky blood!)
  scene.renderCountdownSign(ctx, sign, layout.ceilingY, fx.signCanvas, time);

  // 4. Elves sorted back-to-front: corpses -> standing -> held on top, depth-sorted by z
  const order = elves.slice().sort((a, b) => {
    const ah = a.held > 0 ? 1 : 0;
    const bh = b.held > 0 ? 1 : 0;
    if (ah !== bh) return ah - bh;
    const aa = a.alive ? 1 : 0;
    const ba = b.alive ? 1 : 0;
    if (aa !== ba) return aa - ba;
    return a.z - b.z;
  });
  for (const e of order) {
    e.render(ctx, layout.floorY, time);
  }

  // 5. Dynamic blood spray, sparks, fire, smoke & comic popups/quotes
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
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', computeViewport);
}

let lastMs = performance.now();
let acc = 0;

function frame(ms) {
  const t = ms * 0.001;
  const dt = Math.min(0.05, Math.max(0, (ms - lastMs) * 0.001));
  lastMs = ms;

  const env = getEnv();
  acc += dt;
  while (acc >= SUB) {
    substep(env);
    acc -= SUB;
  }

  scene.update(dt);
  for (const e of elves) {
    e.update(dt, t, env, scares, grabs, fx, audio, handleElfDeath);
  }
  for (let i = scares.length - 1; i >= 0; i--) {
    if ((scares[i].t -= dt) <= 0) scares.splice(i, 1);
  }
  fx.update(dt, layout.floorY, worldW, sign);

  // Tidy up excess old corpses gently so the room stays lively & 60fps
  const corpses = elves.filter((e) => e.dead && e.held === 0);
  if (corpses.length > 6) {
    corpses[0].deadT = Math.max(corpses[0].deadT, 14);
  }
  for (const e of corpses) {
    if (e.deadT > 14) {
      e.alpha -= dt / 1.5;
    }
  }
  elves = elves.filter((e) => e.alpha > 0 || e.held > 0);

  // Keep the workshop populated with fresh elves popping out of the chute door!
  const aliveCount = elves.filter((e) => e.alive).length;
  if (aliveCount < targetAliveCount()) {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnElfFromDoor(aliveCount === 0);
      spawnTimer = 1.6 + Math.random() * 1.8;
    }
  } else {
    spawnTimer = 1.4;
  }

  render(t);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Diagnostic hook for automated testing/inspection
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
    popupCount: fx.popups.length,
    signAngle: sign.angle,
    signDx: sign.dx,
    layout,
    elves: elves.map((e) => ({
      id: e.id,
      alive: e.alive,
      state: e.state,
      hp: Math.round(e.hp),
      onFire: e.onFire,
      bleed: e.bleed,
      x: Math.round(e.centerX),
      y: Math.round(e.centerY),
      headX: Math.round(e.head.x),
      headY: Math.round(e.head.y),
      cutBones: e.s.filter((b) => b.cut && !b.soft).map((b) => b.kind),
    })),
  }),
};
