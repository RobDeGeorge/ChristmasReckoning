// Main entry point for 2.5D Top-Down Isometric Christmas Reckoning:
// Multi-scene North Pole engine (Santa's Workshop, Reindeer Stables & future scenes),
// responsive HiDPI canvas (desktop + mobile), 120 Hz 2.5D Verlet ragdoll loop,
// pinned multi-touch grabbing/whip-throwing/tearing, mass-weighted 3D actor collisions,
// isometric depth-sorted rendering, and HUD controls.

import {
  SUB,
  clamp,
  isoToScreen,
  screenToIsoFloor,
  screenToIsoGrabTarget,
  sortIsoRenderables,
  setPointVel3D,
  clampPointVel3D,
  SwingingSign,
} from './physics.js';
import { EffectsManager } from './blood.js';
import { WorkshopAudio } from './audio.js';
import { resolveFloorPoint } from './actors/ragdoll.js';
import { SCENE_CATALOG, getInitialSceneId } from './scenes/registry.js';

const BASE_W = 1280;
const BASE_H = 720;
const PORTRAIT_W = 560;

const canvas = document.getElementById('workshop');
const ctx = canvas.getContext('2d');
const hintEl = document.getElementById('hint');
const btnScene = document.getElementById('btn-scene');
const btnSpawn = document.getElementById('btn-spawn');
const btnMusic = document.getElementById('btn-music');
const btnSfx = document.getElementById('btn-sfx');

let worldW = BASE_W;
let worldH = BASE_H;
let viewScale = 1;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let hasEverGrabbed = false;

const sign = new SwingingSign();
const audio = new WorkshopAudio();

// Per-scene persistent world states so switching locations preserves your chaos!
const sceneStates = new Map();
let activeState = null;

// Active pointer grabs: pointerId -> { e, i, x, y, z, tx, ty, tz, lastScrX, lastScrY, scrVx, scrVy }
const grabs = new Map();

// Tracked pointer state in world & 3D isometric floor coordinates for actor awareness & cover flushing
const pointerState = {
  active: false,
  inRoom: false,
  worldX: 0,
  worldY: 0,
  floorX: 260,
  floorY: 260,
  speed: 0,
  lastTime: 0,
};

function getOrCreateSceneState(sceneId) {
  if (sceneStates.has(sceneId)) return sceneStates.get(sceneId);
  const spec = SCENE_CATALOG.find((s) => s.id === sceneId) || SCENE_CATALOG[0];
  const scene = spec.create();
  const fx = new EffectsManager(worldW, worldH, sign.w, sign.h, scene.getEffectsConfig());
  const st = {
    id: spec.id,
    scene,
    fx,
    actors: [],
    scares: [],
    layout: null,
    threat: 0,
    spawnTimer: 0,
    initialized: false,
  };
  sceneStates.set(spec.id, st);
  return st;
}

function getNextSceneSpec() {
  const idx = SCENE_CATALOG.findIndex((s) => s.id === activeState.id);
  return SCENE_CATALOG[(idx + 1) % SCENE_CATALOG.length];
}

function raiseThreat(seconds = 10) {
  if (!activeState) return;
  activeState.threat = Math.max(activeState.threat, seconds);
}

function syncHudLabels() {
  if (!activeState) return;
  const { scene } = activeState;
  const narrow = window.innerWidth <= 840;
  const nextSpec = getNextSceneSpec();

  if (btnScene) {
    btnScene.querySelector('.btn-label').textContent = narrow ? nextSpec.shortName : nextSpec.shortName;
    btnScene.title = `Visit ${nextSpec.name}`;
  }
  btnSpawn.querySelector('.btn-label').textContent = narrow ? scene.spawnLabelShort : scene.spawnLabel;
  btnSpawn.title = scene.spawnLabel;
  btnMusic.querySelector('.btn-label').textContent = narrow
    ? 'Tune'
    : (audio.musicEnabled ? 'Tune: On' : 'Tune: Off');
  btnSfx.querySelector('.btn-label').textContent = narrow
    ? (audio.sfxEnabled ? 'SFX' : 'Muted')
    : (audio.sfxEnabled ? 'SFX: On' : 'SFX: Off');

  if (hintEl && !hasEverGrabbed) {
    hintEl.textContent = scene.hintText;
  }
}

function switchScene(sceneId) {
  releaseAllGrabs();
  canvas.classList.remove('can-grab', 'grabbing');

  activeState = getOrCreateSceneState(sceneId);
  audio.setMusicTheme(activeState.scene.musicTheme);
  document.title = `Christmas Reckoning · ${activeState.scene.name}`;

  computeViewport();
  if (!activeState.initialized) {
    activeState.actors = activeState.scene.spawnInitialActors(activeState.layout);
    activeState.initialized = true;
  }
  syncHudLabels();
}

function computeViewport() {
  if (!activeState) return;
  const { scene, fx, actors } = activeState;

  const vv = window.visualViewport;
  const vw = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
  const vh = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  const counterOnly =
    vw < 280 ||
    vh < 210 ||
    (vw < 380 && vh < 380) ||
    (vw < 500 && vh < 290);
  document.body.classList.toggle('counter-only', counterOnly);

  let hudBottomWorld = 32;
  if (counterOnly) {
    releaseAllGrabs();
    canvas.classList.remove('can-grab', 'grabbing');
    viewScale = Math.max(0.18, Math.min((vw - 20) / 460, (vh - 24) / 172, 1.35));
    worldW = vw / viewScale;
    worldH = vh / viewScale;
  } else {
    viewScale = Math.min(vw / PORTRAIT_W, vh / BASE_H);
    worldW = vw / viewScale;
    worldH = vh / viewScale;

    const isLandscapeShort = vh <= 480 && vw > vh;
    const isCenteredMobileHud = vw <= 720 && !isLandscapeShort;
    if (isCenteredMobileHud) {
      const hudPx = vw <= 380 ? 52 : 58;
      hudBottomWorld = hudPx / viewScale;
    } else if (isLandscapeShort) {
      hudBottomWorld = 24;
    }
  }

  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  const layout = scene.getLayout(worldW, worldH, { counterOnly, hudBottomWorld });
  activeState.layout = layout;
  sign.setAnchor(layout.signRestX, layout.signRestY, layout.signW, layout.signH);
  fx.resize(worldW, worldH, layout.signW, layout.signH);
  syncHudLabels();

  if (!counterOnly) {
    const { roomW, roomD, roomH } = layout.iso;
    for (const e of actors) {
      if (!e.isOverFloor(layout.iso)) continue;
      const safe = resolveFloorPoint(e.x, e.y, layout.walkBounds, layout.obstacles, e.species === 'reindeer' ? 20 : 12);
      e.x = safe.x;
      e.y = safe.y;
      for (const pt of e.p) {
        if (pt.impaledOn) {
          pt.impaledOn = null;
          pt.pin = false;
        }
        pt.x = clamp(pt.x, pt.r + 6, roomW - pt.r - 6);
        pt.y = clamp(pt.y, pt.r + 6, roomD - pt.r - 6);
        pt.z = clamp(pt.z, pt.r, roomH - pt.r);
        pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
      }
      e.hasImpaledPoint = false;
    }
  }
}

function clientToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / viewScale,
    y: (clientY - rect.top) / viewScale,
  };
}

function computeGrabTarget3D(mx, my, r) {
  const { scene, layout } = activeState;
  const hoverZ = scene.getGrabHoverZ(mx, my, layout);
  return screenToIsoGrabTarget(layout.iso, mx, my, hoverZ, r);
}

function handleWindowBreak(win, pt, actor) {
  const { scene, layout, fx, scares } = activeState;
  if (!scene.breakWindow || !scene.breakWindow(win.id)) return;
  const { iso } = layout;
  audio.playGlassShatter();
  fx.addShake(9);

  const midA = (win.a0 + win.a1) * 0.5;
  const midZ = (win.z0 + win.z1) * 0.5;
  const wx = win.wall === 'left' ? 0 : midA;
  const wy = win.wall === 'left' ? midA : 0;
  const dirX = win.wall === 'left' ? -1 : 0;
  const dirY = win.wall === 'right' ? -1 : 0;

  fx.burstGlass3D(wx, wy, midZ, dirX, dirY, 28);
  const scr = isoToScreen(iso, wx, wy, midZ);
  fx.addImpactPopup(scr.sx, scr.sy - 16, 'CRASH!', '#8ee8ff');
  scares.push({ x: wx + (win.wall === 'left' ? 40 : 0), y: wy + (win.wall === 'right' ? 40 : 0), t: 2.6 });
  raiseThreat(9.5);
  if (actor && actor.alive) {
    actor.playScreamSfx(audio, 1.25);
  }
}

function handleActorDeath(deadActor) {
  const { scene, layout, fx, actors, scares } = activeState;
  scene.addCasualty(audio);
  raiseThreat(11.5);
  scares.push({ x: deadActor.p[2].x, y: deadActor.p[2].y, t: 3.2 });
  for (const other of actors) {
    if (other !== deadActor && other.alive) {
      const dist = Math.hypot(other.centerX - deadActor.centerX, other.centerY - deadActor.centerY);
      if (dist < 380) {
        other.scare(deadActor.centerX, deadActor.centerY, layout.iso, fx, audio);
      }
    }
  }
}

// ---- 3D Mass-Weighted Actor-to-Actor Bowling & Ragdoll Collisions (120 Hz!) ----
function collideActors() {
  const { layout, fx, actors, scares } = activeState;
  const { iso } = layout;

  for (const A of actors) {
    if (A.state !== 'rag') continue;
    const h = A.p[2];
    const vx = (h.x - h.px) / SUB;
    const vy = (h.y - h.py) / SUB;
    const vz = (h.z - h.pz) / SUB;
    const sp = Math.hypot(vx, vy, vz);

    // Phase 1: Fast flying/thrown actors bowl over standing actors in 3D!
    if (sp > 460) {
      for (const B of actors) {
        if (B === A || B.state === 'rag') continue;
        const mx = (B.p[1].x + B.p[2].x) * 0.5;
        const my = (B.p[1].y + B.p[2].y) * 0.5;
        const mz = (B.p[1].z + B.p[2].z) * 0.5;
        const reach = B.getBowlingReach();
        if (
          Math.hypot(h.x - mx, h.y - my, h.z - mz) > reach &&
          Math.hypot(A.p[0].x - mx, A.p[0].y - my, A.p[0].z - mz) > reach
        ) {
          continue;
        }
        const massRatio = clamp(A.mass / B.mass, 0.55, 2.2);
        B.toRag(vx * 0.78 * massRatio, vy * 0.78 * massRatio, Math.max(220, vz * 0.5 + 240 * Math.sqrt(massRatio)));
        const dmg = (sp - 340) * 0.028 * massRatio;
        B.hurt(dmg, 'head', B.p[1], vx / (sp || 1), vy / (sp || 1), 0.4, iso, fx, audio, handleActorDeath, {
          popupText: A.species === 'reindeer' ? 'TRAMPLED!' : 'BONK!',
        });
        A.hurt(dmg * 0.40 / massRatio, 'torso', A.p[2], -vx / (sp || 1), -vy / (sp || 1), 0.3, iso, fx, audio, handleActorDeath, {
          silentSplat: true,
          noPopup: true,
        });
        const slowFactor = clamp(0.65 + (A.mass - B.mass) * 0.08, 0.45, 0.85);
        for (const pt of A.p) {
          if (pt.pin) continue;
          pt.px = pt.x - (pt.x - pt.px) * slowFactor;
          pt.py = pt.y - (pt.y - pt.py) * slowFactor;
          pt.pz = pt.z - (pt.z - pt.pz) * slowFactor;
        }
        fx.addShake(Math.min(9, 4 * massRatio));
        scares.push({ x: mx, y: my, t: 1.6 });
      }
    }

    // Phase 2: 3D ragdoll-vs-ragdoll mass-weighted sphere separation & high-speed collisions
    const aCore = A.coreIndices;
    for (const B of actors) {
      if (B.id <= A.id || B.state !== 'rag') continue;
      const bCore = B.coreIndices;
      for (const i of aCore) {
        for (const j of bCore) {
          const a = A.p[i];
          const b = B.p[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const min = a.r + b.r;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;

          const d = Math.sqrt(d2);
          const wa = a.pin ? 0 : 1 / A.mass;
          const wb = b.pin ? 0 : 1 / B.mass;
          if (wa + wb === 0) continue;

          const k = (min - d) / d / (wa + wb);
          const rel = Math.hypot(
            (a.x - a.px) - (b.x - b.px),
            (a.y - a.py) - (b.y - b.py),
            (a.z - a.pz) - (b.z - b.pz)
          ) / SUB;

          a.x -= dx * k * wa; a.y -= dy * k * wa; a.z -= dz * k * wa;
          b.x += dx * k * wb; b.y += dy * k * wb; b.z += dz * k * wb;

          if (rel > 860 && a.hit <= 0 && b.hit <= 0) {
            a.hit = b.hit = 0.2;
            const dmg = (rel - 860) * 0.024;
            A.hurt(dmg, 'head', a, -dx / d, -dy / d, -dz / d, iso, fx, audio, handleActorDeath, { popupText: 'WHAM!' });
            B.hurt(dmg, 'head', b, dx / d, dy / d, dz / d, iso, fx, audio, handleActorDeath, {
              silentSplat: true,
              noPopup: true,
            });
          }
        }
      }
    }
  }
}

// ---- Pointer Input (Mouse & Multi-Touch Pinned 2.5D Grabbing) ----
function nearestPoint(wx, wy, isTouch = false, excludeSet = null) {
  const { layout, actors } = activeState;
  let best = null;
  let bestDist = isTouch ? Math.max(62, 44 / Math.max(0.35, viewScale)) : 38;
  const sorted = actors.slice().sort((a, b) => b.isoDepth - a.isoDepth);
  for (const e of sorted) {
    if (e.alpha < 0.5 || e.inChimney) continue;
    for (let i = 0; i < e.p.length; i++) {
      if (excludeSet && excludeSet.has(e.p[i])) continue;
      const pt = e.p[i];
      const scr = isoToScreen(layout.iso, pt.x, pt.y, pt.z);
      const d = Math.hypot(scr.sx - wx, scr.sy - wy) - pt.r * 0.7;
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
  const { layout, fx, scares } = activeState;
  const isTouch = ev.pointerType === 'touch';
  const pos = clientToWorld(ev.clientX, ev.clientY);

  if (layout.counterOnly) {
    const local = sign.worldToLocal(pos.x, pos.y);
    if (Math.abs(local.x) < sign.w * 0.52 && Math.abs(local.y) < sign.h * 0.52) {
      ev.preventDefault();
      const dir = local.x >= 0 ? -1 : 1;
      sign.vx += dir * 95;
      sign.vy += 35;
      sign.vAngle += (local.x / (sign.w * 0.5)) * 1.45;
      audio.playSignBonk();
    }
    return;
  }

  const heldPts = new Set();
  for (const gr of grabs.values()) heldPts.add(gr.e.p[gr.i]);

  const hit = nearestPoint(pos.x, pos.y, isTouch, heldPts);
  if (!hit) return;

  ev.preventDefault();
  try {
    canvas.setPointerCapture(ev.pointerId);
  } catch {}

  const { e, i } = hit;
  e.onGrab(i, layout.iso, fx, audio);
  raiseThreat(8.5);
  scares.push({ x: e.centerX, y: e.centerY, t: 2.2 });
  const pt = e.p[i];
  const target = computeGrabTarget3D(pos.x, pos.y, pt.r);
  grabs.set(ev.pointerId, {
    e,
    i,
    x: pt.x,
    y: pt.y,
    z: pt.z,
    tx: target.x,
    ty: target.y,
    tz: target.z,
    lastScrX: pos.x,
    lastScrY: pos.y,
    lastTime: performance.now(),
    scrVx: 0,
    scrVy: 0,
  });

  canvas.classList.remove('can-grab');
  canvas.classList.add('grabbing');

  if (!hasEverGrabbed) {
    hasEverGrabbed = true;
    hintEl.classList.add('hidden');
  }
}

function updatePointerFloor(pos) {
  const { layout } = activeState;
  if (layout.counterOnly) {
    pointerState.active = false;
    pointerState.inRoom = false;
    return;
  }
  const now = performance.now();
  const dtSec = pointerState.lastTime > 0 ? Math.max(0.008, (now - pointerState.lastTime) * 0.001) : 0.016;
  const fl = screenToIsoFloor(layout.iso, pos.x, pos.y, 26);
  const instSpd = pointerState.active
    ? Math.hypot(fl.x - pointerState.floorX, fl.y - pointerState.floorY) / dtSec
    : 0;
  pointerState.speed = pointerState.speed * 0.45 + Math.min(2400, instSpd) * 0.55;
  pointerState.worldX = pos.x;
  pointerState.worldY = pos.y;
  pointerState.floorX = fl.x;
  pointerState.floorY = fl.y;
  pointerState.active = true;
  pointerState.inRoom = fl.x >= -12 && fl.x <= layout.iso.roomW + 12 && fl.y >= -12 && fl.y <= layout.iso.roomD + 12;
  pointerState.lastTime = now;
}

function onPointerMove(ev) {
  const pos = clientToWorld(ev.clientX, ev.clientY);
  updatePointerFloor(pos);
  const gr = grabs.get(ev.pointerId);
  if (gr) {
    ev.preventDefault();
    const now = performance.now();
    const dtSec = Math.max(0.008, (now - gr.lastTime) * 0.001);
    const instVx = (pos.x - gr.lastScrX) / dtSec;
    const instVy = (pos.y - gr.lastScrY) / dtSec;
    gr.scrVx = gr.scrVx * 0.35 + instVx * 0.65;
    gr.scrVy = gr.scrVy * 0.35 + instVy * 0.65;
    gr.lastScrX = pos.x;
    gr.lastScrY = pos.y;
    gr.lastTime = now;

    const target = computeGrabTarget3D(pos.x, pos.y, gr.e.p[gr.i].r);
    gr.tx = target.x;
    gr.ty = target.y;
    gr.tz = target.z;
    return;
  }

  if (ev.pointerType !== 'touch' && grabs.size === 0) {
    if (activeState.layout.counterOnly) {
      const local = sign.worldToLocal(pos.x, pos.y);
      const onSign = Math.abs(local.x) < sign.w * 0.52 && Math.abs(local.y) < sign.h * 0.52;
      canvas.classList.toggle('can-grab', onSign);
      return;
    }
    const hover = nearestPoint(pos.x, pos.y, false);
    canvas.classList.toggle('can-grab', Boolean(hover));
  }
}

function releaseGrab(pointerId) {
  const gr = grabs.get(pointerId);
  if (!gr) return;
  grabs.delete(pointerId);

  const { scene, layout, fx } = activeState;
  const e = gr.e;
  e.held = Math.max(0, e.held - 1);

  let stillHeld = false;
  for (const other of grabs.values()) {
    if (other.e === e && other.i === gr.i) stillHeld = true;
  }
  const pt = e.p[gr.i];
  if (!stillHeld && !pt.impaledOn) {
    pt.pin = false;
  }

  // Generic breakable window defenestration assist (works in ANY scene with windows!)
  const recentMs = performance.now() - gr.lastTime;
  const { iso, windows } = layout;
  let windowThrow = null;
  if (windows) {
    for (const win of windows) {
      const midA = (win.a0 + win.a1) * 0.5;
      const midZ = (win.z0 + win.z1) * 0.5;
      const ws = win.wall === 'left'
        ? isoToScreen(iso, 0, midA, midZ)
        : isoToScreen(iso, midA, 0, midZ);
      const distToWin = Math.hypot(gr.lastScrX - ws.sx, gr.lastScrY - ws.sy);
      const flickToward = recentMs < 130 && (
        win.wall === 'left'
          ? (gr.scrVx < -170 || gr.scrVy < -170)
          : (gr.scrVx > 170 || gr.scrVy < -170)
      );
      if (distToWin < 70 && (flickToward || (win.broken && distToWin < 46))) {
        windowThrow = win;
        break;
      }
    }
  }

  if (windowThrow) {
    const outSpd = Math.min(960, Math.max(540, Math.hypot(gr.scrVx, gr.scrVy) * 0.72));
    const midA = (windowThrow.a0 + windowThrow.a1) * 0.5;
    const midZ = (windowThrow.z0 + windowThrow.z1) * 0.5;
    for (const p of e.p) {
      if (p.pin) continue;
      if (windowThrow.wall === 'left') {
        const flightT = clamp(Math.max(0.08, p.x / outSpd), 0.08, 0.36);
        const vy = clamp((midA - p.y) / flightT, -780, 780);
        const vz = Math.max(180, (midZ - p.z) / flightT + 1200 * flightT);
        setPointVel3D(p, -outSpd, vy, Math.min(920, vz));
      } else {
        const flightT = clamp(Math.max(0.08, p.y / outSpd), 0.08, 0.36);
        const vx = clamp((midA - p.x) / flightT, -780, 780);
        const vz = Math.max(180, (midZ - p.z) / flightT + 1200 * flightT);
        setPointVel3D(p, vx, -outSpd, Math.min(920, vz));
      }
    }
  } else if (!scene.onReleaseGrab(e, gr, layout, fx, audio)) {
    const upwardLift = recentMs < 90 && gr.scrVy < -350 ? Math.min(950, -gr.scrVy * 0.55) : 0;
    for (const p of e.p) {
      if (p.pin) continue;
      if (upwardLift > 0) p.pz -= upwardLift * SUB;
      clampPointVel3D(p);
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
canvas.addEventListener('pointerleave', () => {
  if (grabs.size === 0) {
    pointerState.active = false;
    pointerState.inRoom = false;
    pointerState.speed = 0;
  }
});
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener('touchstart', (ev) => {
  audio.unlock();
  ev.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (ev) => {
  ev.preventDefault();
}, { passive: false });
canvas.addEventListener('touchend', () => {
  audio.unlock();
  if (grabs.size === 0) {
    pointerState.active = false;
    pointerState.inRoom = false;
    pointerState.speed = 0;
  }
}, { passive: true });
window.addEventListener('blur', () => {
  releaseAllGrabs();
  pointerState.active = false;
  pointerState.inRoom = false;
  pointerState.speed = 0;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllGrabs();
});

// ---- HUD Controls ----
if (btnScene) {
  btnScene.addEventListener('click', () => {
    audio.unlock();
    audio.playBell();
    const next = getNextSceneSpec();
    switchScene(next.id);
  });
}

btnSpawn.addEventListener('click', () => {
  audio.unlock();
  activeState.scene.spawnActorFromButton(activeState.actors, activeState.layout, activeState.fx, audio, true);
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

// ---- 120 Hz Physics Substep + Frame Loop ----
function getEnv() {
  const { scene, layout, fx, actors, threat } = activeState;
  return {
    scene,
    layout,
    iso: layout.iso,
    walkBounds: layout.walkBounds,
    obstacles: layout.obstacles,
    stations: layout.stations,
    hidingSpots: layout.hidingSpots,
    hayBays: layout.hayBays,
    stalls: layout.stalls,
    fireplace: layout.fireplace,
    messes: fx.messes,
    actors,
    elves: actors,
    pointer: pointerState,
    workshopThreat: threat,
    sign,
    windows: layout.windows,
    door: layout.door,
    doorOpen: scene.doorOpenVisual,
    onWindowBreak: handleWindowBreak,
    ...scene.getEnvExtras(),
  };
}

function substep(env) {
  sign.update(SUB);
  if (activeState.layout.counterOnly) return;

  const { fx, actors } = activeState;

  for (const gr of grabs.values()) {
    const pt = gr.e.p[gr.i];
    if (pt.impaledOn) {
      if (Math.hypot(gr.tx - pt.x, gr.ty - pt.y, gr.tz - pt.z) > 42) {
        gr.e.unimpalePoint(gr.i, fx, audio);
        pt.pin = true;
      } else {
        gr.x = pt.x; gr.y = pt.y; gr.z = pt.z;
        continue;
      }
    }
    const k = Math.min(1, SUB * 28);
    gr.x += (gr.tx - gr.x) * k;
    gr.y += (gr.ty - gr.y) * k;
    gr.z += (gr.tz - gr.z) * k;
    pt.px = pt.x; pt.py = pt.y; pt.pz = pt.z;
    pt.x = gr.x; pt.y = gr.y; pt.z = gr.z;
  }

  for (const e of actors) {
    if (e.state === 'rag') {
      e.stepRag(SUB, env, fx, audio, handleActorDeath);
    }
  }

  collideActors();
}

function render(time) {
  const { scene, layout, fx, actors } = activeState;
  ctx.save();
  ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, 0, 0);

  if (layout.counterOnly) {
    scene.renderBackdrop(ctx, layout, time);
    scene.renderCountdownSign(ctx, sign, layout.ceilingY, fx.signCanvas, time);
    ctx.restore();
    return;
  }

  if (fx.screenShake > 0.15) {
    const sx = (Math.random() - 0.5) * fx.screenShake;
    const sy = (Math.random() - 0.5) * fx.screenShake;
    ctx.translate(sx, sy);
  }

  // 0. Starry midnight North Pole backdrop
  scene.renderBackdrop(ctx, layout, time);

  // 0b. Behind-room void actors & behind-room particles
  const behindActors = actors
    .filter((e) => !e.inChimney && e.isBehindRoom(layout.iso))
    .sort((a, b) => a.isoDepth - b.isoDepth);
  for (const e of behindActors) {
    e.render(ctx, layout.iso, time);
  }
  fx.renderParticles(ctx, layout.iso, 'behind');

  // 1. Isometric room shell
  scene.renderRoomShell(ctx, layout, time, true);

  // 2. Persistent cartoon blood splatters, puddles, drag smears & scorch marks
  fx.renderRoomSplatters(ctx, layout.iso, layout.windows);

  // 2b. Swinging door / barn gate leaf with sticky 3D-projected blood splatters
  scene.renderDoorLeaf(ctx, layout, fx.doorCanvas);

  // 3. Exact 3D AABB topological painter's sort for furniture/hazards + foreground actors
  const drawList = scene.getDepthRenderables(layout, time);
  for (const e of actors) {
    if (e.inChimney || e.isBehindRoom(layout.iso)) continue;
    const b = e.getBounds3D();
    drawList.push({
      x0: b.x0, x1: b.x1,
      y0: b.y0, y1: b.y1,
      z0: b.z0, z1: b.z1,
      draw: (c) => e.render(c, layout.iso, time),
    });
  }
  const sortedDrawList = sortIsoRenderables(drawList, layout.iso);
  for (const item of sortedDrawList) {
    item.draw(ctx);
  }

  // 4. Centerpiece swinging countdown sign
  scene.renderCountdownSign(ctx, sign, layout.ceilingY, fx.signCanvas, time);

  // 5. Dynamic 3D particles & comic popups/speech bubbles
  fx.renderParticles(ctx, layout.iso, 'front');
  fx.renderPopups(ctx);

  // 6. Hidden-until-first-kill swinging incident counter plaque
  scene.renderCasualtyPlaque(ctx, layout);

  ctx.restore();
}

// ---- Boot ----
switchScene(getInitialSceneId());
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

  const { scene, layout, fx, scares } = activeState;
  // Refresh hay bay burning flag on layout each frame so reindeer AI reacts live
  if (layout.hayBays && scene.hayFire) {
    for (const b of layout.hayBays) {
      b.burning = (scene.hayFire[b.id] || 0) > 0;
    }
  }

  const env = getEnv();
  acc += dt;
  while (acc >= SUB) {
    substep(env);
    acc -= SUB;
  }

  scene.update(dt, {
    counterOnly: layout.counterOnly,
    layout,
    actors: activeState.actors,
    fx,
    audio,
    scares,
    raiseThreat,
    onActorDeath: handleActorDeath,
  });

  if (!layout.counterOnly) {
    if (grabs.size > 0) {
      activeState.threat = Math.max(activeState.threat, 6.0);
    } else if (activeState.threat > 0) {
      activeState.threat = Math.max(0, activeState.threat - dt);
    }
    pointerState.speed *= Math.pow(0.015, dt);

    for (const e of activeState.actors) {
      e.update(dt, t, env, scares, grabs, fx, audio, handleActorDeath);
    }
    for (let i = scares.length - 1; i >= 0; i--) {
      if ((scares[i].t -= dt) <= 0) scares.splice(i, 1);
    }
    fx.update(dt, layout.iso, sign, layout.door, scene.doorOpenVisual, scene.getDoorOpenAngle(), layout.windows);

    // Fade excess old corpses cleanly
    const corpses = activeState.actors.filter((e) => e.dead && e.held === 0);
    if (corpses.length > 6) {
      corpses[0].deadT = Math.max(corpses[0].deadT, 14);
    }
    for (const e of corpses) {
      if (e.deadT > 14) {
        e.alpha -= dt / 1.5;
      }
    }
    activeState.actors = activeState.actors.filter((e) => e.alpha > 0 || e.held > 0);

    // Scene-managed repopulation
    scene.autoMaintainPopulation(dt, activeState.actors, layout, fx, audio, activeState);
  }

  render(t);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Diagnostic hook for automated testing/inspection (backward-compatible + multi-scene!)
window.__WORKSHOP__ = {
  setScene: (id) => switchScene(id),
  getScenes: () => SCENE_CATALOG.map((s) => ({ id: s.id, name: s.name })),
  getState: () => {
    const { id, scene, layout, fx, actors, threat } = activeState;
    const mappedActors = actors.map((e) => {
      const hs = isoToScreen(layout.iso, e.head.x, e.head.y, e.head.z);
      const cs = isoToScreen(layout.iso, e.centerX, e.centerY, e.centerZ);
      return {
        id: e.id,
        species: e.species,
        name: e.reindeerName || e.palette?.name,
        isRudolph: Boolean(e.isRudolph),
        alive: e.alive,
        state: e.state,
        aiMode: e.aiMode,
        stationId: e.stationId,
        workKind: e.workKind,
        cleaning: Boolean(e.cleanupTarget),
        hidingSpotId: e.hidingSpotId,
        prop: e.prop,
        crouch: Number((e.crouch || 0).toFixed(2)),
        hp: Math.round(e.hp),
        onFire: e.onFire,
        inChimney: e.inChimney,
        shockTimer: Number(e.shockTimer.toFixed(2)),
        crushedFlat: e.crushedFlat,
        windowExited: e.windowExited,
        voidFalling: e.voidFalling,
        overFloor: e.isOverFloor(layout.iso),
        impaled: e.hasImpaledPoint,
        bleed: e.bleed,
        z: Math.round(e.p[2].z),
        floorX: Math.round(e.x),
        floorY: Math.round(e.y),
        x: Math.round(cs.sx),
        y: Math.round(cs.sy),
        headX: Math.round(hs.sx),
        headY: Math.round(hs.sy),
        cutBones: e.s.filter((b) => b.cut && !b.soft).map((b) => b.kind),
      };
    });
    const elfActors = mappedActors.filter((a) => a.species === 'elf');
    const reindeerActors = mappedActors.filter((a) => a.species === 'reindeer');
    return {
      sceneId: id,
      sceneName: scene.name,
      worldW,
      worldH,
      viewScale,
      isCompact: layout.isCompact,
      counterOnly: layout.counterOnly,
      doorOpen: scene.doorOpenVisual,
      doorOpenAngle: scene.getDoorOpenAngle(),
      ...scene.getDiagnosticExtras(),
      actorCount: actors.length,
      elfCount: elfActors.length,
      reindeerCount: reindeerActors.length,
      aliveCount: actors.filter((e) => e.alive).length,
      casualties: scene.casualties,
      workshopThreat: Number(threat.toFixed(2)),
      messCount: fx.messes.length,
      grabCount: grabs.size,
      particleCount: fx.particles.length,
      popupCount: fx.popups.length,
      signAngle: sign.angle,
      signDx: sign.dx,
      layout,
      actors: mappedActors,
      elves: mappedActors, // kept for backward compatibility with existing workshop tests
    };
  },
};
