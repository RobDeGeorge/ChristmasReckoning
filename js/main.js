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
import { Penguin } from './actors/penguin.js';
import { SCENE_CATALOG, getInitialSceneId } from './scenes/registry.js';
import { SceneCarousel } from './sceneCarousel.js';

const BASE_W = 1280;
const BASE_H = 720;
const PORTRAIT_W = 560;

const canvas = document.getElementById('workshop');
const ctx = canvas.getContext('2d', { alpha: false });
const hintEl = document.getElementById('hint');
const btnScene = document.getElementById('btn-scene');
const btnMusic = document.getElementById('btn-music');
const btnSfx = document.getElementById('btn-sfx');
const pickerEl = document.getElementById('scene-picker');

let worldW = BASE_W;
let worldH = BASE_H;
let viewScale = 1;
let viewW = BASE_W; // canvas size in CSS pixels
let viewH = BASE_H;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

// The "psst…" nudge shows for a while, goes as soon as chaos starts, and comes back on a scene
// switch or once the room has been quiet for a while.
const HINT_SHOW_SECONDS = 9;
const HINT_IDLE_SECONDS = 30;
let hintTimeLeft = HINT_SHOW_SECONDS;
let hintCalmTime = 0;
let hintAboutDoor = false; // which of the two tips it is showing: picking up, or the door

const audio = new WorkshopAudio();

// Off-screen scenes keep simulating, but silently: every play*() call becomes a no-op
const NOOP = () => {};
const silentAudio = new Proxy(audio, {
  get(target, prop) {
    const v = target[prop];
    if (typeof v !== 'function') return v;
    return typeof prop === 'string' && prop.startsWith('play') ? NOOP : v.bind(target);
  },
});

// Single shared centerpiece Swinging Countdown Sign & persistent blood-splatter surface across ALL scenes:
// swinging momentum and blood stains carry seamlessly whenever you jump between North Pole locations!
const sharedSign = new SwingingSign();
const sharedSignCanvas = document.createElement('canvas');
sharedSignCanvas.width = Math.ceil(sharedSign.w);
sharedSignCanvas.height = Math.ceil(sharedSign.h);
const sharedSignSurface = {
  canvas: sharedSignCanvas,
  ctx: sharedSignCanvas.getContext('2d'),
  w: sharedSign.w,
  h: sharedSign.h,
  messes: [],
  nextMessId: 1,
  hasSplats: false,
};
// Sign-cleaning penguins currently perched behind/on the shared countdown sign (carried across scenes until grabbed/shaken off!)
const sharedSignPenguins = [];
let globalCalmTimer = 0;
let penguinSpawnCooldown = 0;

// Per-scene persistent, continuously-simulated world states: every scene is created at boot and
// keeps running in the background, so the chaos you start carries on while you visit another
// location, and switching is just a pointer swap (no rebuild, no canvas resize, no hitch).
const sceneStates = new Map();
let activeState = null; // the scene on screen (rendered + receives input)
let simState = null;    // the scene currently being simulated (=== activeState outside the sim loop)
let sfx = audio;        // audio sink for simState (real for the visible scene, silent otherwise)
let viewportCounterOnly = false;
let viewportHudBottomWorld = 32;

const NO_GRABS = new Map();
const idlePointer = { active: false, inRoom: false, worldX: 0, worldY: 0, floorX: 260, floorY: 260, speed: 0, lastTime: 0 };

// Active pointer grabs: pointerId -> { e, i, x, y, z, tx, ty, tz, lastScrX, lastScrY, scrVx, scrVy }
const grabs = new Map();
// Active pointer grabs on the swinging countdown sign: pointerId -> { lx, ly, tx, ty, ... }
const signGrabs = new Map();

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
  const sign = sharedSign;
  const fx = new EffectsManager(worldW, worldH, sign.w, sign.h, {
    ...scene.getEffectsConfig(),
    sharedSignSurface,
  });
  const st = {
    id: spec.id,
    scene,
    fx,
    sign,
    actors: [],
    scares: [],
    layout: null,
    threat: 0,
    spawnTimer: 0,
    bgDt: 0,
    bgSteps: 0,
    initialized: false,
  };
  sceneStates.set(spec.id, st);
  return st;
}

function raiseThreat(seconds = 10) {
  if (!simState) return;
  simState.threat = Math.max(simState.threat, seconds);
}

function syncHudLabels() {
  if (!activeState) return;
  const { scene } = activeState;
  const narrow = window.innerWidth <= 840;

  // Each label reserves room for every text it can ever show (all scenes, both toggle states),
  // so the buttons keep one size and never shift when the wording changes.
  const setLabel = (btn, text, allTexts) => {
    const label = btn.querySelector('.btn-label');
    label.textContent = text;
    label.dataset.sizer = [...new Set(allTexts)].join('\n');
  };
  setLabel(
    btnMusic,
    narrow ? 'Tune' : (audio.musicEnabled ? 'Tune: On' : 'Tune: Off'),
    narrow ? ['Tune'] : ['Tune: On', 'Tune: Off'],
  );
  setLabel(
    btnSfx,
    narrow ? (audio.sfxEnabled ? 'SFX' : 'Muted') : (audio.sfxEnabled ? 'SFX: On' : 'SFX: Off'),
    narrow ? ['SFX', 'Muted'] : ['SFX: On', 'SFX: Off'],
  );

  hintEl.textContent = hintAboutDoor ? scene.doorHintText : scene.hintText;
}

// Each time the hint comes back by itself it swaps between its two tips; a scene switch starts
// again with the first.
function showHint(aboutDoor = !hintAboutDoor) {
  hintAboutDoor = aboutDoor;
  hintEl.textContent = aboutDoor ? activeState.scene.doorHintText : activeState.scene.hintText;
  hintTimeLeft = HINT_SHOW_SECONDS;
  hintCalmTime = 0;
  hintEl.classList.remove('hidden');
}

function hideHint() {
  hintTimeLeft = 0;
  hintCalmTime = 0;
  hintEl.classList.add('hidden');
}

function updateHint(dt) {
  if (scenePicker.visible) return;
  const chaos = grabs.size > 0 || signGrabs.size > 0 || activeState.threat > 0.5;
  if (chaos) {
    if (hintTimeLeft > 0) hideHint();
    hintCalmTime = 0;
  } else if (hintTimeLeft > 0) {
    hintTimeLeft -= dt;
    if (hintTimeLeft <= 0) hideHint();
  } else {
    hintCalmTime += dt;
    if (hintCalmTime >= HINT_IDLE_SECONDS) showHint();
  }
}

function switchScene(sceneId) {
  const next = getOrCreateSceneState(sceneId);
  if (next === activeState) return;
  releaseAllGrabs();
  canvas.classList.remove('can-grab', 'can-knock', 'grabbing');

  activeState = next;
  simState = next;
  sfx = audio;
  ensureSceneReady(next);
  sharedSign.setAnchor(
    next.layout.signRestX,
    next.layout.signRestY,
    next.layout.signW,
    next.layout.signH,
    next.layout.ceilingY,
    worldW,
    worldH,
    viewportCounterOnly,
    viewportHudBottomWorld
  );
  audio.setMusicTheme(next.scene.musicTheme);
  document.title = `Christmas Reckoning · ${next.scene.name}`;

  // Re-project the resting pointer onto the new room's floor
  pointerState.speed = 0;
  if (pointerState.active && !next.layout.counterOnly) {
    const fl = screenToIsoFloor(next.layout.iso, pointerState.worldX, pointerState.worldY, 26);
    pointerState.floorX = fl.x;
    pointerState.floorY = fl.y;
    pointerState.inRoom = fl.x >= -12 && fl.x <= next.layout.iso.roomW + 12 && fl.y >= -12 && fl.y <= next.layout.iso.roomD + 12;
  }
  syncHudLabels();
  showHint(false);
}

// Lay a scene out for the current viewport and keep its actors inside the (possibly resized) room
function layoutSceneState(st) {
  const { scene, fx, sign, actors } = st;
  const layout = scene.getLayout(worldW, worldH, { counterOnly: viewportCounterOnly, hudBottomWorld: viewportHudBottomWorld });
  st.layout = layout;
  sign.setAnchor(
    layout.signRestX,
    layout.signRestY,
    layout.signW,
    layout.signH,
    layout.ceilingY,
    worldW,
    worldH,
    viewportCounterOnly,
    viewportHudBottomWorld
  );
  fx.resize(worldW, worldH, layout.signW, layout.signH);

  if (viewportCounterOnly) return;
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

function ensureSceneReady(st) {
  if (!st.layout) layoutSceneState(st);
  if (!st.initialized) {
    st.actors = st.scene.spawnInitialActors(st.layout);
    st.initialized = true;
  }
}

function computeViewport() {
  if (!activeState) return;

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
    canvas.classList.remove('can-grab', 'can-knock', 'grabbing');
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
  viewportCounterOnly = counterOnly;
  viewportHudBottomWorld = hudBottomWorld;
  viewW = vw;
  viewH = vh;
  // The HUD (and with it the way into the picker) is gone in counter-only mode
  if (counterOnly) scenePicker.close(true);

  // Only touch the backing store when the size really changed (resizing clears + reallocates it)
  const cw = Math.round(vw * dpr);
  const ch = Math.round(vh * dpr);
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;

  // Every scene (visible or not) tracks the live viewport so it is always ready to show
  for (const st of sceneStates.values()) layoutSceneState(st);
  warmFramesLeft = WARM_FRAMES;
  syncHudLabels();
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
  const { scene, layout, fx, scares } = simState;
  if (!scene.breakWindow || !scene.breakWindow(win.id)) return;
  const { iso } = layout;
  sfx.playGlassShatter();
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
    actor.playScreamSfx(sfx, 1.25);
  }
}

function handleActorDeath(deadActor) {
  const { scene, layout, fx, actors, scares } = simState;
  scene.addCasualty(sfx);
  raiseThreat(11.5);
  scares.push({ x: deadActor.p[2].x, y: deadActor.p[2].y, t: 3.2 });
  for (const other of actors) {
    if (other !== deadActor && other.alive) {
      const dist = Math.hypot(other.centerX - deadActor.centerX, other.centerY - deadActor.centerY);
      if (dist < 380) {
        other.scare(deadActor.centerX, deadActor.centerY, layout.iso, fx, sfx);
      }
    }
  }
}

// ---- 3D Mass-Weighted Actor-to-Actor Bowling & Ragdoll Collisions (120 Hz!) ----
function collideActors() {
  const { layout, fx, actors, scares } = simState;
  const { iso } = layout;

  for (let ai = 0; ai < actors.length; ai++) {
    const A = actors[ai];
    if (A.state !== 'rag') continue;
    const h = A.p[2];
    const vx = (h.x - h.px) / SUB;
    const vy = (h.y - h.py) / SUB;
    const vz = (h.z - h.pz) / SUB;
    const sp2 = vx * vx + vy * vy + vz * vz;

    // Phase 1: Fast flying/thrown actors bowl over standing actors in 3D!
    if (sp2 > 460 * 460) {
      const sp = Math.sqrt(sp2);
      for (let bi = 0; bi < actors.length; bi++) {
        const B = actors[bi];
        if (B === A || B.state === 'rag') continue;
        const mx = (B.p[1].x + B.p[2].x) * 0.5;
        const my = (B.p[1].y + B.p[2].y) * 0.5;
        const mz = (B.p[1].z + B.p[2].z) * 0.5;
        const reach = B.getBowlingReach();
        const reach2 = reach * reach;
        const dx1 = h.x - mx, dy1 = h.y - my, dz1 = h.z - mz;
        const dx2 = A.p[0].x - mx, dy2 = A.p[0].y - my, dz2 = A.p[0].z - mz;
        if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 > reach2 && dx2 * dx2 + dy2 * dy2 + dz2 * dz2 > reach2) {
          continue;
        }
        const massRatio = clamp(A.mass / B.mass, 0.55, 2.2);
        B.toRag(vx * 0.78 * massRatio, vy * 0.78 * massRatio, Math.max(220, vz * 0.5 + 240 * Math.sqrt(massRatio)));
        const dmg = (sp - 340) * 0.028 * massRatio;
        B.hurt(dmg, 'head', B.p[1], vx / (sp || 1), vy / (sp || 1), 0.4, iso, fx, sfx, handleActorDeath, {
          popupText: A.species === 'reindeer' ? 'TRAMPLED!' : 'BONK!',
        });
        A.hurt(dmg * 0.40 / massRatio, 'torso', A.p[2], -vx / (sp || 1), -vy / (sp || 1), 0.3, iso, fx, sfx, handleActorDeath, {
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
    for (let bi = ai + 1; bi < actors.length; bi++) {
      const B = actors[bi];
      if (B.state !== 'rag') continue;
      const bCore = B.coreIndices;
      for (const i of aCore) {
        const a = A.p[i];
        for (const j of bCore) {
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
            A.hurt(dmg, 'head', a, -dx / d, -dy / d, -dz / d, iso, fx, sfx, handleActorDeath, { popupText: 'WHAM!' });
            B.hurt(dmg, 'head', b, dx / d, dy / d, dz / d, iso, fx, sfx, handleActorDeath, {
              silentSplat: true,
              noPopup: true,
            });
          }
        }
      }
    }
  }
}

function handleSignEvent(ev) {
  if (!activeState) return;
  const { layout, fx } = activeState;
  if (ev.type === 'snap') {
    audio.playRopeSnap();
    fx.addShake(5.0);
    fx.addImpactPopup(ev.x, Math.max(26, ev.y), 'SNAP!', '#ffd26b');
    if (!layout.counterOnly) {
      const p3 = screenToIsoFloor(layout.iso, ev.x, ev.y, 240);
      fx.emitSawdust3D(p3.x, p3.y, 240, 10);
    }
  } else if (ev.type === 'bounce') {
    audio.playSignBonk(clamp(ev.speed / 500, 0.45, 1.3));
    if (ev.speed > 340) {
      fx.addShake(clamp(ev.speed * 0.0085, 1.8, 6.5));
    }
  } else if (ev.type === 'reattach') {
    audio.playSignBonk(0.6);
  } else if (ev.type === 'reelStart') {
    audio.playSignGrab();
  }
}

// ---- Ragdoll Countdown Sign vs Standing Actors (smash & bowl them over!) ----
function collideSignWithActors() {
  const { layout, fx, actors, scares } = simState;
  if (layout.counterOnly) return;
  if (!sharedSign.isActiveWeapon(signGrabs.size > 0)) return;

  const { iso } = layout;
  const halfW = sharedSign.w * 0.5;
  const halfH = sharedSign.h * 0.5;

  for (const A of actors) {
    if (A.state === 'rag' || A.alpha < 0.5 || A.inChimney || A.inOven || A.inCannon) continue;
    let hitPt = null;
    let hitScr = null;
    let hitLocal = null;

    for (const idx of [1, 0]) {
      const pt = A.p[idx];
      if (!pt || pt.hit > 0) continue;
      const scr = isoToScreen(iso, pt.x, pt.y, pt.z);
      const local = sharedSign.worldToLocal(scr.sx, scr.sy);
      if (Math.abs(local.x) < halfW + pt.r && Math.abs(local.y) < halfH + pt.r) {
        hitPt = pt;
        hitScr = scr;
        hitLocal = local;
        break;
      }
    }
    if (!hitPt) continue;

    const svx = sharedSign.vx - sharedSign.vAngle * (hitScr.sy - sharedSign.cy);
    const svy = sharedSign.vy + sharedSign.vAngle * (hitScr.sx - sharedSign.cx);
    const spd = Math.hypot(svx, svy);
    if (spd < 150) continue;

    const lvx = clamp((svx / (2 * iso.isoX)) * 0.85, -1400, 1400);
    const lvy = clamp((-svx / (2 * iso.isoX)) * 0.85, -1400, 1400);
    const lvz = svy > 80
      ? clamp(svy * 0.35 + 170, 190, 680)
      : clamp(-svy * 0.78 + 200, 190, 920);

    A.toRag(lvx, lvy, lvz);
    for (const pt of A.p) pt.hit = 0.22;

    const dmg = Math.max(8, (spd - 130) * 0.045);
    const popupText = spd > 680 ? 'RECKONED!' : (spd > 420 ? 'WHACK!' : 'BONK!');
    const lMag = Math.hypot(lvx, lvy, lvz) || 1;
    A.hurt(dmg, 'head', hitPt, lvx / lMag, lvy / lMag, 0.3, iso, fx, sfx, handleActorDeath, { popupText });

    if (spd > 310) {
      fx.splatSign(
        clamp(hitLocal.x, -halfW + 6, halfW - 6),
        clamp(hitLocal.y, -halfH + 6, halfH - 6),
        clamp(spd * 0.02, 7, 19),
        svx * 0.2,
        svy * 0.2
      );
    }

    sfx.playSignBonk(clamp(spd / 450, 0.55, 1.35));
    fx.addShake(clamp(spd * 0.011, 2.5, 9));
    scares.push({ x: A.centerX, y: A.centerY, t: 2.0 });
    raiseThreat(8.0);

    // Subtle mass-weighted recoil on the sign
    const recoil = clamp(A.mass * 0.14, 0.08, 0.36);
    sharedSign.applyImpulseAt(hitScr.sx, hitScr.sy, -svx * recoil, -svy * recoil);
  }
}

// ---- Pointer Input (Mouse & Multi-Touch Pinned 2.5D Grabbing) ----
function nearestPoint(wx, wy, isTouch = false, excludeSet = null) {
  const { layout, actors } = activeState;
  let best = null;
  let bestDist = isTouch ? Math.max(62, 44 / Math.max(0.35, viewScale)) : 38;
  const sorted = actors.slice().sort((a, b) => b.isoDepth - a.isoDepth);
  for (const e of sorted) {
    if (e.alpha < 0.5 || e.inChimney || e.inOven || e.inCannon) continue;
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

function nearestSignPenguinPoint(wx, wy, isTouch = false, excludeSet = null) {
  if (sharedSignPenguins.length === 0) return null;
  const { layout, sign } = activeState;
  const halfW = sign.w * 0.5;
  const halfH = sign.h * 0.5;
  let best = null;
  let bestDist = isTouch ? Math.max(54, 38 / Math.max(0.35, viewScale)) : 32;
  for (let pIdx = sharedSignPenguins.length - 1; pIdx >= 0; pIdx--) {
    const e = sharedSignPenguins[pIdx];
    for (let i = 0; i < e.p.length; i++) {
      if (excludeSet && excludeSet.has(e.p[i])) continue;
      const pt = e.p[i];
      const scr = isoToScreen(layout.iso, pt.x, pt.y, pt.z);
      // When still peeking behind the sign, only allow grabbing points sticking past the wooden edge!
      if (e.behindSign) {
        const local = sign.worldToLocal(scr.sx, scr.sy);
        if (Math.abs(local.x) < halfW - 6 && local.y > -halfH + 8) continue;
      }
      const d = Math.hypot(scr.sx - wx, scr.sy - wy) - pt.r * 0.75;
      if (d < bestDist) {
        bestDist = d;
        best = { e, i, fromSign: true };
      }
    }
  }
  return best;
}

// Is this world point on the scene's door? The door is in the back-right wall (the y = 0 plane),
// so the point maps straight onto that wall: along it, and up it.
function isOnDoor(wx, wy) {
  const { layout } = activeState;
  const { door, iso } = layout;
  if (!door || layout.counterOnly) return false;
  const along = (wx - iso.originX) / iso.isoX;
  const up = iso.originY + along * iso.isoY - wy;
  if (along < door.x0 || along > door.x1 || up < 0 || up > door.h) return false;
  if (door.shape !== 'arch') return true;
  const r = (door.x1 - door.x0) / 2;
  const overSpring = up - (door.h - r);
  return overSpring <= 0 || Math.hypot(along - (door.x0 + door.x1) / 2, overSpring) <= r;
}

function onPointerDown(ev) {
  audio.unlock();
  const { layout, fx, scares, sign } = activeState;
  const isTouch = ev.pointerType === 'touch';
  const pos = clientToWorld(ev.clientX, ev.clientY);

  const heldPts = new Set();
  for (const gr of grabs.values()) heldPts.add(gr.e.p[gr.i]);

  // 1. Check sign-cleaning penguins perched on/peeking over the sign BEFORE the sign itself!
  let hit = !layout.counterOnly ? nearestSignPenguinPoint(pos.x, pos.y, isTouch, heldPts) : null;
  if (hit) {
    const idx = sharedSignPenguins.indexOf(hit.e);
    if (idx !== -1) sharedSignPenguins.splice(idx, 1);
    activeState.actors.push(hit.e);
    penguinSpawnCooldown = Math.max(penguinSpawnCooldown, 5.0);
  }

  // 2. Otherwise check the centerpiece "CHRISTMAS RECKONING" sign (it renders in front of the room!)
  if (!hit) {
    const signMargin = layout.counterOnly ? 8 : (isTouch ? 8 : 0);
    if (sign.containsWorldPoint(pos.x, pos.y, signMargin)) {
      ev.preventDefault();
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {}

      const local = sign.worldToLocal(pos.x, pos.y);
      const now = performance.now();
      sign.reeling = false;
      signGrabs.set(ev.pointerId, {
        lx: clamp(local.x, -sign.w * 0.5, sign.w * 0.5),
        ly: clamp(local.y, -sign.h * 0.5, sign.h * 0.5),
        tx: pos.x,
        ty: pos.y,
        downX: pos.x,
        downY: pos.y,
        lastScrX: pos.x,
        lastScrY: pos.y,
        lastTime: now,
        downTime: now,
        scrVx: 0,
        scrVy: 0,
        moved: false,
      });
      audio.playSignGrab();

      canvas.classList.remove('can-grab', 'can-knock');
      canvas.classList.add('grabbing');
      return;
    }

    if (layout.counterOnly) {
      return;
    }

    // 3. Then actors in the 3D room
    hit = nearestPoint(pos.x, pos.y, isTouch, heldPts);
    // 4. A tap on the door (with nobody in the way) calls another one in through it
    if (!hit) {
      if (isOnDoor(pos.x, pos.y)) {
        ev.preventDefault();
        activeState.scene.spawnActorFromDoor(activeState.actors, layout, fx, audio, true);
      }
      return;
    }
  }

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

  canvas.classList.remove('can-grab', 'can-knock');
  canvas.classList.add('grabbing');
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
  if (scenePicker.visible) return; // the scene picker has the pointer
  const pos = clientToWorld(ev.clientX, ev.clientY);
  updatePointerFloor(pos);
  const sgr = signGrabs.get(ev.pointerId);
  if (sgr) {
    ev.preventDefault();
    const now = performance.now();
    const dtSec = Math.max(0.008, (now - sgr.lastTime) * 0.001);
    const instVx = (pos.x - sgr.lastScrX) / dtSec;
    const instVy = (pos.y - sgr.lastScrY) / dtSec;
    sgr.scrVx = sgr.scrVx * 0.35 + instVx * 0.65;
    sgr.scrVy = sgr.scrVy * 0.35 + instVy * 0.65;
    sgr.lastScrX = pos.x;
    sgr.lastScrY = pos.y;
    sgr.lastTime = now;
    sgr.tx = pos.x;
    sgr.ty = pos.y;
    if (!sgr.moved && Math.hypot(pos.x - sgr.downX, pos.y - sgr.downY) > 6) {
      sgr.moved = true;
    }
    return;
  }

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

  if (ev.pointerType !== 'touch' && grabs.size === 0 && signGrabs.size === 0) {
    const { sign, layout } = activeState;
    const onSign = sign.containsWorldPoint(pos.x, pos.y, layout.counterOnly ? 8 : 0);
    if (layout.counterOnly) {
      canvas.classList.toggle('can-grab', onSign);
      return;
    }
    const hover =
      Boolean(nearestSignPenguinPoint(pos.x, pos.y, false)) ||
      onSign ||
      Boolean(nearestPoint(pos.x, pos.y, false));
    canvas.classList.toggle('can-grab', hover);
    canvas.classList.toggle('can-knock', !hover && isOnDoor(pos.x, pos.y));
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
    // Only the piece being held gets thrown; parts torn off earlier stay where they lie.
    for (const pi of e._pieceOf(gr.i)) {
      const p = e.p[pi];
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
    for (const pi of e._pieceOf(gr.i)) {
      const p = e.p[pi];
      if (p.pin) continue;
      if (upwardLift > 0) p.pz -= upwardLift * SUB;
      clampPointVel3D(p);
    }
  }

  if (grabs.size === 0 && signGrabs.size === 0) {
    canvas.classList.remove('grabbing');
  }
}

function releaseSignGrab(pointerId) {
  const sgr = signGrabs.get(pointerId);
  if (!sgr) return;
  signGrabs.delete(pointerId);

  const sign = sharedSign;
  const now = performance.now();
  if (!sgr.moved && (now - sgr.downTime) < 260) {
    // Quick click/tap gives the hanging sign a fun hollow wooden bonk!
    const dir = sgr.lx >= 0 ? -1 : 1;
    sign.applyImpulseAt(sgr.downX, sgr.downY, dir * 120, 90);
    audio.playSignBonk(0.85);
  } else if (signGrabs.size === 0 && (now - sgr.lastTime) < 95) {
    const flickSpd = Math.hypot(sgr.scrVx, sgr.scrVy);
    if (flickSpd > 140) {
      const wp = sign.localToWorld(sgr.lx, sgr.ly);
      const scale = clamp(flickSpd, 140, 1800) / flickSpd;
      sign.applyImpulseAt(wp.x, wp.y, sgr.scrVx * scale * 0.16, sgr.scrVy * scale * 0.16);
    }
  }

  if (grabs.size === 0 && signGrabs.size === 0) {
    canvas.classList.remove('grabbing');
  }
}

function releaseAllGrabs() {
  for (const id of Array.from(grabs.keys())) {
    releaseGrab(id);
  }
  for (const id of Array.from(signGrabs.keys())) {
    releaseSignGrab(id);
  }
}

function onPointerUp(ev) {
  if (signGrabs.has(ev.pointerId)) {
    releaseSignGrab(ev.pointerId);
  }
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
    scenePicker.open();
  });
}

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
function getEnv(st, isActive) {
  const { scene, layout, fx, actors, threat, sign } = st;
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
    oven: layout.oven,
    messes: fx.messes,
    actors,
    elves: actors,
    pointer: isActive ? pointerState : idlePointer,
    workshopThreat: threat,
    sign: isActive ? sharedSign : null,
    windows: layout.windows,
    door: layout.door,
    doorOpen: scene.doorOpenVisual,
    onWindowBreak: handleWindowBreak,
    ...scene.getEnvExtras(),
  };
}

function substep(st, env, isActive) {
  if (isActive) sharedSign.update(SUB, signGrabs, handleSignEvent);
  if (st.layout.counterOnly) return;

  const { fx, actors } = st;

  if (isActive && grabs.size > 0) {
    for (const gr of grabs.values()) {
      const pt = gr.e.p[gr.i];
      if (pt.impaledOn) {
        if (Math.hypot(gr.tx - pt.x, gr.ty - pt.y, gr.tz - pt.z) > 42) {
          gr.e.unimpalePoint(gr.i, fx, sfx);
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
  }

  let anyRag = false;
  for (let i = 0; i < actors.length; i++) {
    const e = actors[i];
    if (e.state === 'rag') {
      anyRag = true;
      e.stepRag(SUB, env, fx, sfx, handleActorDeath);
    }
  }

  if (anyRag) collideActors();
  if (isActive) collideSignWithActors();
}

// Advance one scene's whole world by dt (identical for the visible scene and background scenes,
// except background scenes get no pointer, no grabs and a silent audio sink).
function simulateScene(st, dt, t, steps) {
  const isActive = st === activeState;
  simState = st;
  sfx = isActive ? audio : silentAudio;
  const sceneGrabs = isActive ? grabs : NO_GRABS;

  const { scene, layout, fx, scares } = st;
  // Refresh hay bay burning flag on layout each frame so reindeer AI reacts live
  if (layout.hayBays && scene.hayFire) {
    for (const b of layout.hayBays) {
      b.burning = (scene.hayFire[b.id] || 0) > 0;
    }
  }

  const env = getEnv(st, isActive);
  let needSubsteps = isActive;
  if (!needSubsteps && !layout.counterOnly) {
    for (let i = 0; i < st.actors.length; i++) {
      if (st.actors[i].state === 'rag') { needSubsteps = true; break; }
    }
  }
  if (needSubsteps) {
    for (let i = 0; i < steps; i++) substep(st, env, isActive);
  }

  scene.update(dt, {
    counterOnly: layout.counterOnly,
    layout,
    actors: st.actors,
    fx,
    audio: sfx,
    scares,
    raiseThreat,
    onActorDeath: handleActorDeath,
  });

  if (layout.counterOnly) return;

  if (sceneGrabs.size > 0) {
    st.threat = Math.max(st.threat, 6.0);
  } else if (st.threat > 0) {
    st.threat = Math.max(0, st.threat - dt);
  }

  for (const e of st.actors) {
    e.update(dt, t, env, scares, sceneGrabs, fx, sfx, handleActorDeath);
  }
  for (let i = scares.length - 1; i >= 0; i--) {
    if ((scares[i].t -= dt) <= 0) scares.splice(i, 1);
  }
  fx.update(dt, layout.iso, isActive ? sharedSign : null, layout.door, scene.doorOpenVisual, scene.getDoorOpenAngle(), layout.windows);

  // Fade excess old corpses cleanly
  let corpseCount = 0;
  let oldest = null;
  let anyGone = false;
  for (const e of st.actors) {
    if (!e.dead || e.held !== 0) continue;
    corpseCount++;
    if (!oldest) oldest = e;
  }
  if (corpseCount > 6) oldest.deadT = Math.max(oldest.deadT, 14);
  for (const e of st.actors) {
    if (e.dead && e.held === 0 && e.deadT > 14) e.alpha -= dt / 1.5;
    if (e.alpha <= 0 && e.held <= 0) anyGone = true;
  }
  if (anyGone) st.actors = st.actors.filter((e) => e.alpha > 0 || e.held > 0);

  // Scene-managed repopulation
  scene.autoMaintainPopulation(dt, st.actors, layout, fx, sfx, st);
}

// (ox, oy) is where the scene's top-left corner goes on the target, in device pixels
function render(time, st = activeState, c = ctx, scale = dpr * viewScale, ox = 0, oy = 0) {
  const { scene, layout, fx, actors, sign } = st;
  c.save();
  c.setTransform(scale, 0, 0, scale, ox, oy);

  if (layout.counterOnly) {
    scene.renderBackdrop(c, layout, time);
    scene.renderCountdownSign(c, sign, layout.ceilingY, fx.signSurface.hasSplats ? fx.signCanvas : null, time);
    c.restore();
    return;
  }

  if (fx.screenShake > 0.15) {
    const sx = (Math.random() - 0.5) * fx.screenShake;
    const sy = (Math.random() - 0.5) * fx.screenShake;
    c.translate(sx, sy);
  }

  // 0. Starry midnight North Pole backdrop
  scene.renderBackdrop(c, layout, time);

  // 0b. Behind-room void actors & behind-room particles
  let behindActors = null;
  for (let i = 0; i < actors.length; i++) {
    const e = actors[i];
    if (!e.inChimney && !e.inOven && !e.inCannon && e.isBehindRoom(layout.iso)) {
      if (!behindActors) behindActors = [];
      behindActors.push(e);
    }
  }
  if (behindActors) {
    if (behindActors.length > 1) behindActors.sort((a, b) => a.isoDepth - b.isoDepth);
    for (let i = 0; i < behindActors.length; i++) {
      behindActors[i].render(c, layout.iso, time);
    }
  }
  fx.renderParticles(c, layout.iso, 'behind');

  // 1. Isometric room shell (cached static walls/floor/decor + lightweight dynamic overlays)
  scene.renderRoomShell(c, layout, time, true);

  // 2. Persistent cartoon blood splatters, puddles, drag smears & scorch marks
  fx.renderRoomSplatters(c, layout.iso, layout.windows);

  // 2b. Swinging door / barn gate leaf with sticky 3D-projected blood splatters
  scene.renderDoorLeaf(c, layout, fx.hasDoorSplats ? fx.doorCanvas : null);

  // 3. Exact 3D AABB topological painter's sort for furniture/hazards + foreground actors
  const drawList = scene.getDepthRenderables(layout, time);
  for (const e of actors) {
    if (e.inChimney || e.inOven || e.inCannon || e.isBehindRoom(layout.iso)) continue;
    const b = e.clampBoundsToBasin(e.getBounds3D());
    drawList.push({
      x0: b.x0, x1: b.x1,
      y0: b.y0, y1: b.y1,
      z0: b.z0, z1: b.z1,
      sortTie: e.id,
      draw: (cc) => e.render(cc, layout.iso, time),
    });
    if (e.getDetachedRenderables) {
      const pieces = e.getDetachedRenderables(layout.iso, time);
      if (pieces) {
        for (const piece of pieces) drawList.push(piece);
      }
    }
  }
  const sortedDrawList = sortIsoRenderables(drawList, layout.iso);
  for (const item of sortedDrawList) {
    item.draw(c);
  }

  // 4. Centerpiece swinging countdown sign + Sign-Cleaning Penguins peeking behind & scrubbing in front!
  const drawSignPenguins = st === activeState && sharedSignPenguins.length > 0;
  if (drawSignPenguins) {
    for (const p of sharedSignPenguins) {
      if (p.behindSign) p.render(c, layout.iso, time);
    }
  }
  scene.renderCountdownSign(c, sign, layout.ceilingY, fx.signSurface.hasSplats ? fx.signCanvas : null, time);
  if (drawSignPenguins) {
    for (const p of sharedSignPenguins) {
      if (!p.behindSign) p.render(c, layout.iso, time);
    }
  }

  // 5. Dynamic 3D particles & comic popups/speech bubbles
  fx.renderParticles(c, layout.iso, 'front');
  fx.renderPopups(c);

  // 6. Hidden-until-first-kill swinging incident counter plaque
  scene.renderCasualtyPlaque(c, layout);

  c.restore();
}

// ---- Off-screen warm-up ----
// A scene that has never been drawn pays one-off costs on its first frame (JIT of its draw code,
// texture patterns, glyphs). Draw ONE hidden scene at a time into a small scratch canvas after
// boot / resize so warm-up never causes a multi-scene frame spike.
const WARM_FRAMES = 8;
const WARM_EVERY = 8;
let warmFramesLeft = WARM_FRAMES;
let warmTick = 0;
let warmSceneIdx = 0;
const warmCanvas = document.createElement('canvas');
warmCanvas.width = 320;
warmCanvas.height = 180;
const warmCtx = warmCanvas.getContext('2d', { alpha: false });

function warmHiddenScenes(t) {
  if (warmFramesLeft <= 0 || (++warmTick % WARM_EVERY) !== 0) return;
  const hidden = [];
  for (const st of sceneStates.values()) {
    if (st !== activeState) hidden.push(st);
  }
  if (hidden.length === 0) { warmFramesLeft = 0; return; }
  warmFramesLeft--;
  const target = hidden[warmSceneIdx++ % hidden.length];
  const scale = Math.min(warmCanvas.width / worldW, warmCanvas.height / worldH);
  render(t, target, warmCtx, scale);
}

// ---- Scene picker ----
// The scene button opens a ring of every location, each shown live (they all keep simulating
// anyway), to scroll through and pick from.
const scenePicker = new SceneCarousel({
  specs: SCENE_CATALOG,
  overlay: pickerEl,
  getActiveId: () => activeState.id,
  drawScene: (c, id, time, x, y, w) => render(time, sceneStates.get(id), c, w / worldW, x, y),
  onChoose: (id) => {
    if (id !== activeState.id) audio.playBell();
    switchScene(id);
  },
  onOpenChange: (open) => {
    document.body.classList.toggle('picking-scene', open);
    if (!open) return;
    releaseAllGrabs();
    canvas.classList.remove('can-grab', 'can-knock', 'grabbing');
    pointerState.active = false;
    pointerState.inRoom = false;
    pointerState.speed = 0;
  },
});

// ---- Boot ----
for (const spec of SCENE_CATALOG) getOrCreateSceneState(spec.id);
activeState = simState = getOrCreateSceneState(getInitialSceneId());
computeViewport();
for (const st of sceneStates.values()) ensureSceneReady(st);
audio.setMusicTheme(activeState.scene.musicTheme);
document.title = `Christmas Reckoning · ${activeState.scene.name}`;
syncHudLabels();

window.addEventListener('resize', computeViewport);
window.addEventListener('orientationchange', () => setTimeout(computeViewport, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', computeViewport);
}

// Build the suspended audio graph now, while the page is still loading, so neither the first
// grab nor the first scene switch has to pay for it mid-play.
audio.prewarm();

let lastMs = performance.now();
let acc = 0;

function isAnySceneChaotic() {
  if (grabs.size > 0 || signGrabs.size > 0) return true;
  if (
    sharedSign.intactRopeCount < 2 ||
    sharedSign.reeling ||
    Math.hypot(sharedSign.vx, sharedSign.vy) > 35 ||
    Math.abs(sharedSign.vAngle) > 0.25
  ) {
    return true;
  }
  for (const st of sceneStates.values()) {
    if (st.threat > 0.5) return true;
    for (const e of st.actors) {
      if (!e.alive) continue;
      if (e.onFire || e.shockTimer > 0 || e.inChimney || e.inOven) {
        return true;
      }
      if (e.state === 'rag') {
        const pt = e.p[2];
        const spd = Math.hypot((pt.x - pt.px) / SUB, (pt.y - pt.py) / SUB, (pt.z - pt.pz) / SUB);
        if (spd > 95) return true;
      }
    }
  }
  return false;
}

function updateSignPenguins(dt, t) {
  if (!activeState || !activeState.layout || viewportCounterOnly) {
    sharedSignPenguins.length = 0;
    return;
  }
  const { layout, fx } = activeState;
  const chaosNow = isAnySceneChaotic();
  if (penguinSpawnCooldown > 0) penguinSpawnCooldown = Math.max(0, penguinSpawnCooldown - dt);

  const signMesses = sharedSignSurface.messes;
  if (chaosNow) {
    globalCalmTimer = 0;
  } else if (signMesses.length > 0) {
    globalCalmTimer += dt;
    const desired = signMesses.length >= 3 ? 2 : 1;
    if (globalCalmTimer >= 5.0 && penguinSpawnCooldown <= 0 && sharedSignPenguins.length < desired) {
      const halfW = sharedSign.w * 0.5;
      const halfH = sharedSign.h * 0.5;
      // Pick left or right side nearest a dirty spot (and alternate sides when spawning a 2nd penguin!)
      const targetMess = signMesses[sharedSignPenguins.length % signMesses.length];
      let side = (targetMess.x - halfW) >= 0 ? 1 : -1;
      if (sharedSignPenguins.some((other) => other.signSide === side)) {
        side = -side;
      }
      const spawnLy = clamp(targetMess.y - halfH, -halfH + 30, halfH - 34);
      const p = new Penguin(260, 260, {
        onSign: true,
        signSide: side,
        signLx: side * (halfW - 28),
        signLy: spawnLy,
      });
      p.syncSignPose(sharedSign, layout.iso, t);
      sharedSignPenguins.push(p);
      penguinSpawnCooldown = 1.4;
    }
  } else {
    globalCalmTimer = 0;
  }

  const retreatChaos = grabs.size > 0 || activeState.threat > 1.8;
  for (let i = sharedSignPenguins.length - 1; i >= 0; i--) {
    const p = sharedSignPenguins[i];
    const res = p.updateOnSign(dt, t, sharedSign, layout.iso, fx, audio, sharedSignPenguins, retreatChaos);
    if (res === 'detach') {
      sharedSignPenguins.splice(i, 1);
      activeState.actors.push(p);
      penguinSpawnCooldown = Math.max(penguinSpawnCooldown, 4.5);
    } else if (res === 'done') {
      sharedSignPenguins.splice(i, 1);
    }
  }
  if (sharedSignPenguins.length > 0) {
    fx.syncAnchoredPopups(layout.iso);
  }
}

let frameParity = 0;

function frame(ms) {
  const t = ms * 0.001;
  const dt = Math.min(0.05, Math.max(0, (ms - lastMs) * 0.001));
  lastMs = ms;

  acc += dt;
  let steps = 0;
  while (acc >= SUB) {
    steps++;
    acc -= SUB;
  }

  pointerState.speed *= Math.pow(0.015, dt);

  // Active scene simulates every frame; off-screen scenes stay alive at staggered half-rate
  // so 5 concurrent rooms never double/triple frame simulation overhead.
  const parity = (frameParity++) & 1;
  let bgIdx = 0;
  for (const st of sceneStates.values()) {
    if (st === activeState) {
      simulateScene(st, dt, t, steps);
    } else {
      st.bgDt += dt;
      st.bgSteps += steps;
      if ((bgIdx++ & 1) === parity) {
        const bdt = Math.min(0.05, st.bgDt);
        const bsteps = Math.min(6, st.bgSteps);
        st.bgDt = 0;
        st.bgSteps = 0;
        simulateScene(st, bdt, t, bsteps);
      }
    }
  }
  simState = activeState;
  sfx = audio;

  updateSignPenguins(dt, t);
  updateHint(dt);

  if (scenePicker.visible) scenePicker.draw(ctx, t, dt, viewW, viewH, dpr);
  else render(t);
  warmHiddenScenes(t);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Diagnostic hook for automated testing/inspection (backward-compatible + multi-scene!)
window.__WORKSHOP__ = {
  setScene: (id) => switchScene(id),
  openScenePicker: () => scenePicker.open(),
  closeScenePicker: () => scenePicker.close(),
  getScenePicker: () => scenePicker.getDiagnostics(),
  isHintShown: () => !hintEl.classList.contains('hidden'),
  getScenes: () => SCENE_CATALOG.map((s) => ({ id: s.id, name: s.name })),
  // Helper for automated tests to fast-forward calm idle time across scenes
  fastForwardCalm: (seconds = 6.0) => {
    for (const st of sceneStates.values()) {
      st.threat = 0;
      st.scares.length = 0;
      if (st.scene.hayFire) {
        for (const k of Object.keys(st.scene.hayFire)) st.scene.hayFire[k] = 0;
      }
      for (const e of st.actors) {
        if (!e.alive) continue;
        e.onFire = false;
        e.shockTimer = 0;
        e.fear = 0;
        if (e.floatT > 0) e.floatT = 0;      // magic dust (Sleigh Hangar)
        if (e.heatT > 0) e.heatT = 0;        // melting snowmen
        e.hp = Math.max(e.hp, e.maxHp);
        for (const pt of e.p) {
          pt.bleedTimer = 0;
          pt.shock = 0;
          pt.shockCd = 0;
        }
        if (e.state === 'rag' && e.held === 0) {
          e.state = 'walk';
          e.x = 260; e.y = 260;
          for (const pt of e.p) { pt.x = pt.px = 260; pt.y = pt.py = 260; pt.z = pt.pz = 20; pt.pin = false; pt.impaledOn = null; }
          e.hasImpaledPoint = false;
        }
      }
    }
    sharedSign.vx = 0; sharedSign.vy = 0; sharedSign.vAngle = 0;
    sharedSign.dx = 0; sharedSign.dy = 0; sharedSign.angle = 0;
    for (const r of sharedSign.ropes) { r.intact = true; r.strain = 0; r.visualStress = 0; }
    sharedSign.reeling = false;
    penguinSpawnCooldown = 0;
    globalCalmTimer += seconds;
  },
  // Lightweight per-scene summary (including scenes simulating off-screen)
  getSceneSummaries: () => Array.from(sceneStates.values()).map((st) => ({
    id: st.id,
    active: st === activeState,
    actorCount: st.actors.length,
    aliveCount: st.actors.filter((e) => e.alive).length,
    casualties: st.scene.casualties,
    particleCount: st.fx.particles.length,
    threat: Number(st.threat.toFixed(2)),
    positions: st.actors.map((e) => [Math.round(e.p[2].x), Math.round(e.p[2].y), Math.round(e.p[2].z)]),
  })),
  getState: () => {
    const { id, scene, layout, fx, actors, threat, sign } = activeState;
    const mappedActors = actors.map((e) => {
      const hs = isoToScreen(layout.iso, e.head.x, e.head.y, e.head.z);
      const cs = isoToScreen(layout.iso, e.centerX, e.centerY, e.centerZ);
      return {
        id: e.id,
        species: e.species,
        name: e.reindeerName || e.cookieName || e.penguinName || e.palette?.name,
        isRudolph: Boolean(e.isRudolph),
        isChef: Boolean(e.isChef),
        bakedHard: Boolean(e.bakedHard),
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
        inOven: e.inOven,
        inCannon: e.inCannon,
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
    const gingerbreadActors = mappedActors.filter((a) => a.species === 'gingerbread');
    const penguinActors = mappedActors.filter((a) => a.species === 'penguin');
    const nutcrackerActors = mappedActors.filter((a) => a.species === 'nutcracker');
    const snowmanActors = mappedActors.filter((a) => a.species === 'snowman');
    const mappedSignPenguins = sharedSignPenguins.map((p) => {
      const hs = isoToScreen(layout.iso, p.head.x, p.head.y, p.head.z);
      const cs = isoToScreen(layout.iso, p.centerX, p.centerY, p.centerZ);
      return {
        id: p.id,
        name: p.penguinName,
        signMode: p.signMode,
        behindSign: p.behindSign,
        isScrubbing: p.isScrubbing,
        x: Math.round(cs.sx),
        y: Math.round(cs.sy),
        headX: Math.round(hs.sx),
        headY: Math.round(hs.sy),
      };
    });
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
      gingerbreadCount: gingerbreadActors.length,
      penguinCount: penguinActors.length,
      nutcrackerCount: nutcrackerActors.length,
      snowmanCount: snowmanActors.length,
      signPenguinCount: sharedSignPenguins.length,
      signMessCount: sharedSignSurface.messes.length,
      globalCalmTimer: Number(globalCalmTimer.toFixed(2)),
      aliveCount: actors.filter((e) => e.alive).length,
      casualties: scene.casualties,
      workshopThreat: Number(threat.toFixed(2)),
      messCount: fx.messes.length,
      grabCount: grabs.size,
      signGrabCount: signGrabs.size,
      particleCount: fx.particles.length,
      popupCount: fx.popups.length,
      signAngle: sign.angle,
      signDx: sign.dx,
      signDy: sign.dy,
      signCx: sign.cx,
      signCy: sign.cy,
      signVx: sign.vx,
      signVy: sign.vy,
      signVAngle: sign.vAngle,
      signRopesIntact: sign.intactRopeCount,
      signReeling: sign.reeling,
      signShared: sharedSignSurface.canvas === fx.signCanvas,
      layout,
      signPenguins: mappedSignPenguins,
      actors: mappedActors,
      elves: mappedActors, // kept for backward compatibility with existing workshop tests
    };
  },
};
