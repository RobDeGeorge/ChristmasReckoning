// Main entry point for 2D Top-Down Isometric Santa's Workshop:
// Responsive HiDPI canvas (desktop + mobile), 120 Hz 2.5D Verlet ragdoll loop,
// pinned multi-touch grabbing/whip-throwing/tearing, 3D bowling & ragdoll collisions,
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
import { Elf, resolveFloorPoint } from './elf.js';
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
let workshopThreat = 0;

// Tracked pointer state in world & 3D isometric floor coordinates for elf awareness & cover flushing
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

function raiseThreat(seconds = 10) {
  workshopThreat = Math.max(workshopThreat, seconds);
}

// Active pointer grabs: pointerId -> { e, i, x, y, z, tx, ty, tz, lastScrX, lastScrY, scrVx, scrVy }
const grabs = new Map();

function targetAliveCount() {
  return layout.isCompact ? 5 : 7;
}

function syncHudLabels() {
  const narrow = window.innerWidth <= 840;
  btnSpawn.querySelector('.btn-label').textContent = narrow ? 'Elves' : 'More Elves';
  btnMusic.querySelector('.btn-label').textContent = narrow
    ? 'Tune'
    : (audio.musicEnabled ? 'Tune: On' : 'Tune: Off');
  btnSfx.querySelector('.btn-label').textContent = narrow
    ? (audio.sfxEnabled ? 'SFX' : 'Muted')
    : (audio.sfxEnabled ? 'SFX: On' : 'SFX: Off');
}

function computeViewport() {
  const vv = window.visualViewport;
  const vw = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
  const vh = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
  dpr = Math.min(window.devicePixelRatio || 1, 2);

  // When compressed too small for both the workshop diorama and a crisp countdown,
  // prioritize the centerpiece swinging countdown sign (while keeping landscape phones
  // with browser toolbars — e.g. 667x260 or 844x285 — in full workshop mode!).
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
    // Smooth, clip-free scaling across desktop, compressed windows, landscape & mobile portrait!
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
  layout = scene.getLayout(worldW, worldH, { counterOnly, hudBottomWorld });
  sign.setAnchor(layout.signRestX, layout.signRestY, layout.signW, layout.signH);
  fx.resize(worldW, worldH, layout.signW, layout.signH);
  syncHudLabels();

  if (!counterOnly) {
    // Keep existing interior elves cleanly inside the 3D isometric room bounds
    const { roomW, roomD, roomH } = layout.iso;
    for (const e of elves) {
      if (!e.isOverFloor(layout.iso)) continue;
      const safe = resolveFloorPoint(e.x, e.y, layout.walkBounds, layout.obstacles, 12);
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

// Compute natural hoverZ for a screen pointer so dragging directly onto the sawblade,
// fireplace, candy-cane spikes, electrified tree, toy crusher press, or breakable windows
// connects effortlessly, while dragging over open floor or out into the 2.5D void lifts nicely!
function computeGrabTarget3D(mx, my, r) {
  const { iso, sawblade, fireplace, spikes, tree, press, windows } = layout;
  let hoverZ = 52;

  // Snap hover height smoothly when cursor is near the spinning Toy Saw!
  const sawScr = isoToScreen(iso, sawblade.x, sawblade.y, sawblade.z);
  const chimScr = isoToScreen(iso, fireplace.chimCenterX, fireplace.chimCenterY, fireplace.chimTopZ);
  if (Math.hypot(mx - sawScr.sx, my - sawScr.sy) < 76) {
    hoverZ = sawblade.z + 4;
  } else if (Math.hypot(mx - chimScr.sx, my - chimScr.sy) < 54) {
    // Near the open top Chimney Flue!
    hoverZ = fireplace.chimTopZ + 12;
  } else {
    // Near the roaring Fireplace hearth!
    const fpScr = isoToScreen(iso, fireplace.centerX, fireplace.centerY, fireplace.centerZ);
    if (Math.hypot(mx - fpScr.sx, my - fpScr.sy) < 82) {
      hoverZ = fireplace.centerZ;
    } else if (tree && Math.hypot(
      mx - isoToScreen(iso, tree.x, tree.y, tree.centerZ).sx,
      my - isoToScreen(iso, tree.x, tree.y, tree.centerZ).sy
    ) < 74) {
      // Near the High-Voltage Electrified Christmas Tree!
      hoverZ = tree.centerZ;
    } else if (press && Math.hypot(
      mx - isoToScreen(iso, press.centerX, press.centerY, press.centerZ).sx,
      my - isoToScreen(iso, press.centerX, press.centerY, press.centerZ).sy
    ) < 78) {
      // Near the Toy Crusher Press anvil bed!
      hoverZ = press.bedZ + 22;
    } else {
      let matched = false;
      // Near the Candy-Cane Spikes!
      for (const sp of spikes) {
        const spScr = isoToScreen(iso, sp.x, sp.y, sp.tipZ);
        if (Math.hypot(mx - spScr.sx, my - spScr.sy) < 58) {
          hoverZ = sp.tipZ;
          matched = true;
          break;
        }
      }
      // Near either Breakable Isometric Window!
      if (!matched && windows) {
        for (const win of windows) {
          const midA = (win.a0 + win.a1) * 0.5;
          const midZ = (win.z0 + win.z1) * 0.5;
          const ws = win.wall === 'left'
            ? isoToScreen(iso, 0, midA, midZ)
            : isoToScreen(iso, midA, 0, midZ);
          if (Math.hypot(mx - ws.sx, my - ws.sy) < 72) {
            hoverZ = midZ;
            break;
          }
        }
      }
    }
  }

  return screenToIsoGrabTarget(iso, mx, my, hoverZ, r);
}

function handleWindowBreak(win, pt, elf) {
  if (!scene.breakWindow(win.id)) return;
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
  if (elf && elf.alive) {
    audio.playScream(1.25);
  }
}

function handlePressSlam() {
  const { iso, press } = layout;
  audio.playPressSlam();
  fx.addShake(11);
  fx.burstSparks3D(press.centerX, press.centerY, press.bedZ + 6, 14);
  fx.emitDust3D(press.centerX, press.centerY, press.bedZ + 4, 10, '#d8d2c5');

  let crushedAny = false;
  for (const e of elves) {
    const inside = e.p.some(
      (pt) =>
        pt.x >= press.x0 - 6 && pt.x <= press.x1 + 6 &&
        pt.y >= press.y0 - 6 && pt.y <= press.y1 + 6 &&
        pt.z >= press.bedZ - 14 && pt.z <= 106
    );
    if (inside) {
      e.crushByPress(press, iso, fx, audio, handleElfDeath);
      crushedAny = true;
    }
  }
  if (crushedAny) {
    scares.push({ x: press.centerX, y: press.centerY, t: 2.8 });
    raiseThreat(10.5);
  }
}

function handleElfDeath(deadElf) {
  scene.addCasualty(audio);
  raiseThreat(11.5);
  scares.push({ x: deadElf.p[2].x, y: deadElf.p[2].y, t: 3.2 });
  for (const other of elves) {
    if (other !== deadElf && other.alive) {
      const dist = Math.hypot(other.centerX - deadElf.centerX, other.centerY - deadElf.centerY);
      if (dist < 380) {
        other.scare(deadElf.centerX, deadElf.centerY, layout.iso, fx, audio);
      }
    }
  }
}

function spawnInitialElves() {
  elves = [];
  scares = [];
  workshopThreat = 0;
  const count = targetAliveCount();
  const stations = layout.stations || [];

  // Curated opening assignments so the unattended workshop IMMEDIATELY feels alive & busy!
  const starterOrder = [
    'wb_train',
    'crate_pack',
    'wb_saw',
    'tree_decor',
    'press_tune',
    'rug_craft_1',
    'door_list',
    'wb_side',
    'rug_craft_2',
  ];

  for (let i = 0; i < count; i++) {
    const stId = starterOrder[i % starterOrder.length];
    const st = stations.find((s) => s.id === stId);
    let elf;
    if (st && i < 4) {
      // First 4 elves start already at key stations (hammering train, sawing wood, packing crate, crafting on rug!)
      const tool = st.tools && st.tools.length > 0 ? st.tools[0] : null;
      elf = new Elf(st.x, st.y, {
        heading: st.face,
        prop: tool,
        stationId: st.id,
        workKind: st.kind,
      });
      elf.state = 'work';
      elf.aiMode = 'working';
      elf.moving = false;
      elf.workPoint = st.workPoint;
      elf.goalX = st.x;
      elf.goalY = st.y;
      elf.goalFace = st.face;
      elf.stateTimer = 2.6 + Math.random() * 4.2;
      elf.workActionCooldown = 0.25 + Math.random() * 0.5;
    } else if (st) {
      // Remaining elves start walking across the shop toward their first station (some carrying gifts/tools!)
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + 0.5;
      const sx = 270 + Math.cos(angle) * (65 + Math.random() * 55);
      const sy = 275 + Math.sin(angle) * (65 + Math.random() * 55);
      const safe = resolveFloorPoint(sx, sy, layout.walkBounds, layout.obstacles, 18);
      const carrying = st.isDelivery && Math.random() < 0.7;
      const tool = carrying ? 'gift' : (st.tools && st.tools.length > 0 ? st.tools[0] : null);
      elf = new Elf(safe.x, safe.y, {
        heading: Math.atan2(st.y - safe.y, st.x - safe.x),
        prop: tool,
        stationId: st.id,
        workKind: st.kind,
      });
      elf.carryingGift = carrying;
      elf.workPoint = st.workPoint;
      elf.goalX = st.x;
      elf.goalY = st.y;
      elf.goalFace = st.face;
      elf.aiMode = carrying ? 'deliver' : 'to_station';
    } else {
      const safe = resolveFloorPoint(260 + (i - 3) * 32, 270, layout.walkBounds, layout.obstacles, 18);
      elf = new Elf(safe.x, safe.y);
    }
    elves.push(elf);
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

  const { door } = layout;
  const elf = new Elf(door.spawnX, door.spawnY, {
    heading: Math.PI * 0.5 + (Math.random() - 0.5) * 0.6,
    spawnDrop: true,
    zOffset: 10,
    vx: (Math.random() - 0.5) * 140,
    vy: 240 + Math.random() * 130,
    vz: 260 + Math.random() * 120,
  });
  fx.emitDust3D(door.spawnX, door.spawnY, 24, 8, '#fff5e1');
  const scr = isoToScreen(layout.iso, elf.head.x, elf.head.y, elf.head.z);
  fx.addSpeechPopup(scr.sx, scr.sy - 42, 'Hiya!', false, elf.head);
  elves.push(elf);
}

// ---- 3D Elf-to-Elf Bowling & Ragdoll Body-Part Collisions (120 Hz!) ----
function collideElves() {
  const { iso } = layout;
  for (const A of elves) {
    if (A.state !== 'rag') continue;
    const h = A.p[2];
    const vx = (h.x - h.px) / SUB;
    const vy = (h.y - h.py) / SUB;
    const vz = (h.z - h.pz) / SUB;
    const sp = Math.hypot(vx, vy, vz);

    // Phase 1: Fast flying/thrown elves bowl over standing elves in 3D!
    if (sp > 480) {
      for (const B of elves) {
        if (B === A || B.state === 'rag') continue;
        const mx = (B.p[1].x + B.p[2].x) * 0.5;
        const my = (B.p[1].y + B.p[2].y) * 0.5;
        const mz = (B.p[1].z + B.p[2].z) * 0.5;
        const reach = 0.42 * B.L;
        if (
          Math.hypot(h.x - mx, h.y - my, h.z - mz) > reach &&
          Math.hypot(A.p[0].x - mx, A.p[0].y - my, A.p[0].z - mz) > reach
        ) {
          continue;
        }
        B.toRag(vx * 0.8, vy * 0.8, Math.max(220, vz * 0.5 + 240));
        const dmg = (sp - 340) * 0.028;
        B.hurt(dmg, 'head', B.p[1], vx / (sp || 1), vy / (sp || 1), 0.4, iso, fx, audio, handleElfDeath, {
          popupText: 'BONK!',
        });
        A.hurt(dmg * 0.45, 'torso', A.p[2], -vx / (sp || 1), -vy / (sp || 1), 0.3, iso, fx, audio, handleElfDeath, {
          silentSplat: true,
          noPopup: true,
        });
        for (const pt of A.p) {
          if (pt.pin) continue;
          pt.px = pt.x - (pt.x - pt.px) * 0.65;
          pt.py = pt.y - (pt.y - pt.py) * 0.65;
          pt.pz = pt.z - (pt.z - pt.pz) * 0.65;
        }
        fx.addShake(4);
        scares.push({ x: mx, y: my, t: 1.6 });
      }
    }

    // Phase 2: 3D ragdoll-vs-ragdoll sphere separation & high-speed collisions
    for (const B of elves) {
      if (B.id <= A.id || B.state !== 'rag') continue;
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const a = A.p[i];
          const b = B.p[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const min = a.r + b.r;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;

          const d = Math.sqrt(d2);
          const wa = a.pin ? 0 : 1;
          const wb = b.pin ? 0 : 1;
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
            A.hurt(dmg, 'head', a, -dx / d, -dy / d, -dz / d, iso, fx, audio, handleElfDeath, { popupText: 'WHAM!' });
            B.hurt(dmg, 'head', b, dx / d, dy / d, dz / d, iso, fx, audio, handleElfDeath, {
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
  let best = null;
  let bestDist = isTouch ? Math.max(62, 44 / Math.max(0.35, viewScale)) : 38;
  // Sort front-to-back so foreground elves win clicks over background elves!
  const sorted = elves.slice().sort((a, b) => b.isoDepth - a.isoDepth);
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
    if (layout.counterOnly) {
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

  // Check if released right into either Breakable Window so defenestration feels crisp & intuitive!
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
  } else {
    // Check if dunked / released directly over the open Chimney Flue!
    const fp = layout.fireplace;
    const chimScr = isoToScreen(iso, fp.chimCenterX, fp.chimCenterY, fp.chimTopZ);
    if (
      e.chimneyCooldown <= 0 &&
      Math.hypot(gr.lastScrX - chimScr.sx, gr.lastScrY - chimScr.sy) < 58
    ) {
      e.enterChimney(fp, iso, fx, audio, (d) => scene.triggerChimneyRumble(d));
    } else {
      // If flicked rapidly upward on screen, add crisp upward Z arc so you can lob elves into the swinging sign or over the walls!
      const upwardLift = recentMs < 90 && gr.scrVy < -350 ? Math.min(950, -gr.scrVy * 0.55) : 0;

      for (const p of e.p) {
        if (p.pin) continue;
        if (upwardLift > 0) {
          p.pz -= upwardLift * SUB;
        }
        clampPointVel3D(p);
      }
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

// ---- 120 Hz Physics Substep + Frame Loop ----
function getEnv() {
  return {
    iso: layout.iso,
    walkBounds: layout.walkBounds,
    obstacles: layout.obstacles,
    stations: layout.stations,
    hidingSpots: layout.hidingSpots,
    messes: fx.messes,
    elves,
    pointer: pointerState,
    workshopThreat,
    sign,
    tree: layout.tree,
    workbench: layout.workbench,
    fireplace: layout.fireplace,
    sawblade: layout.sawblade,
    spikeBox: layout.spikeBox,
    spikes: layout.spikes,
    press: layout.press,
    toyCrate: layout.toyCrate,
    pressRamZ: scene.pressRamZ,
    pressState: scene.pressState,
    windows: layout.windows,
    door: layout.door,
    doorOpen: scene.doorOpenVisual,
    onTreeShock: () => scene.triggerTreeShock(),
    onChimneyRumble: (d) => scene.triggerChimneyRumble(d),
    onWindowBreak: handleWindowBreak,
    onRepairWindow: (id) => scene.repairWindow(id),
    onPressDetect: () => scene.triggerPress(audio),
  };
}

function substep(env) {
  sign.update(SUB);
  if (layout.counterOnly) return;

  // Pull pinned grabbed nodes smoothly toward 3D isometric pointer targets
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

  // 0b. Behind-room void elves (thrown out windows or over back walls!) & behind-room particles
  const behindElves = elves
    .filter((e) => !e.inChimney && e.isBehindRoom(layout.iso))
    .sort((a, b) => a.isoDepth - b.isoDepth);
  for (const e of behindElves) {
    e.render(ctx, layout.iso, time);
  }
  fx.renderParticles(ctx, layout.iso, 'behind');

  // 1. Isometric room shell (cutaway slab, floorboards, rug, back walls with broken-window cutouts, windows, doorframe, fairy lights)
  scene.renderRoomShell(ctx, layout, time, true);

  // 2. Persistent cartoon blood splatters, puddles, drag smears & scorch marks on floor/walls (broken windows masked out!)
  fx.renderRoomSplatters(ctx, layout.iso, layout.windows);

  // 2b. Swinging arched elf door leaf with sticky 3D-projected blood splatters!
  scene.renderElfDoorLeaf(ctx, layout, fx.doorCanvas);

  // 3. Exact 3D AABB topological painter's sort for isometric furniture/hazards + foreground elves!
  // Elves properly stand in front of, behind, or rest right on top of the workbench, saw, spikes, fireplace & press!
  const drawList = scene.getDepthRenderables(layout, time);
  for (const e of elves) {
    if (e.inChimney || e.isBehindRoom(layout.iso)) continue;
    const b = e.getBounds3D();
    drawList.push({
      x0: b.x0,
      x1: b.x1,
      y0: b.y0,
      y1: b.y1,
      z0: b.z0,
      z1: b.z1,
      draw: (c) => e.render(c, layout.iso, time),
    });
  }
  const sortedDrawList = sortIsoRenderables(drawList, layout.iso);
  for (const item of sortedDrawList) {
    item.draw(ctx);
  }

  // 4. Centerpiece swinging countdown sign hung above the workshop (with its own sticky blood!)
  scene.renderCountdownSign(ctx, sign, layout.ceilingY, fx.signCanvas, time);

  // 5. Dynamic 3D blood spray, sparks, glass shards, fire, smoke & comic popups/head-tracking quotes
  fx.renderParticles(ctx, layout.iso, 'front');
  fx.renderPopups(ctx);

  // 6. Hidden-until-first-kill swinging incident counter plaque
  scene.renderCasualtyPlaque(ctx, layout);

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

  scene.update(dt, layout.counterOnly ? null : handlePressSlam);
  if (!layout.counterOnly) {
    if (grabs.size > 0) {
      workshopThreat = Math.max(workshopThreat, 6.0);
    } else if (workshopThreat > 0) {
      workshopThreat = Math.max(0, workshopThreat - dt);
    }
    pointerState.speed *= Math.pow(0.015, dt);

    for (const e of elves) {
      e.update(dt, t, env, scares, grabs, fx, audio, handleElfDeath);
    }
    for (let i = scares.length - 1; i >= 0; i--) {
      if ((scares[i].t -= dt) <= 0) scares.splice(i, 1);
    }
    fx.update(dt, layout.iso, sign, layout.door, scene.doorOpenVisual, scene.getDoorOpenAngle(), layout.windows);

    // Fade excess old corpses cleanly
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

    // Keep the workshop lively with fresh elves popping out of the chute door!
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
    counterOnly: layout.counterOnly,
    doorOpen: scene.doorOpenVisual,
    doorOpenAngle: scene.getDoorOpenAngle(),
    pressState: scene.pressState,
    pressRamZ: scene.pressRamZ,
    treeShock: scene.treeShock,
    chimneyRumble: scene.chimneyRumble,
    windows: scene.windows.map((w) => ({ id: w.id, broken: w.broken })),
    elfCount: elves.length,
    aliveCount: elves.filter((e) => e.alive).length,
    casualties: scene.casualties,
    workshopThreat: Number(workshopThreat.toFixed(2)),
    messCount: fx.messes.length,
    grabCount: grabs.size,
    particleCount: fx.particles.length,
    popupCount: fx.popups.length,
    signAngle: sign.angle,
    signDx: sign.dx,
    layout,
    elves: elves.map((e) => {
      const hs = isoToScreen(layout.iso, e.head.x, e.head.y, e.head.z);
      const cs = isoToScreen(layout.iso, e.centerX, e.centerY, e.centerZ);
      return {
        id: e.id,
        alive: e.alive,
        state: e.state,
        aiMode: e.aiMode,
        stationId: e.stationId,
        workKind: e.workKind,
        cleaning: Boolean(e.cleanupTarget),
        hidingSpotId: e.hidingSpotId,
        prop: e.prop,
        crouch: Number(e.crouch.toFixed(2)),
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
    }),
  }),
};
