// Zero-dependency headless Chrome/Chromium smoke test for Christmas Reckoning.
// Verifies desktop + mobile portrait rendering, interactive grab/throw, hazards,
// HUD buttons, and zero console/page errors.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function parseArgs(argv) {
  const args = { chrome: null, out: null };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--chrome' && argv[i + 1]) args.chrome = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function findChrome(explicit) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  for (const bin of [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error('Could not find Chrome/Chromium binary; pass --chrome /path/to/chrome');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

const { chrome: chromeArg, out: outDir } = parseArgs(process.argv);
if (outDir) fs.mkdirSync(outDir, { recursive: true });

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/`;

const chromeBin = findChrome(chromeArg);
const chrome = spawn(chromeBin, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--remote-debugging-port=0',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Chrome startup timeout')), 15000);
  chrome.stderr.on('data', (chunk) => {
    const m = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (m) {
      clearTimeout(timer);
      resolve(m[1]);
    }
  });
  chrome.on('exit', (code) => {
    clearTimeout(timer);
    reject(new Error(`Chrome exited early (${code})`));
  });
});

const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
const targets = await (await fetch(`${baseHttp}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener('open', resolve));

let msgId = 0;
const pending = new Map();
const errors = [];

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(`Exception: ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description || ''}`);
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push(`Console error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  }
});

function cdp(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evalJS(expr) {
  const res = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
  return res.result.value;
}
async function shot(name) {
  if (!outDir) return;
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}
function isoProj(iso, x, y, z) {
  return {
    sx: iso.originX + (x - y) * iso.isoX,
    sy: iso.originY + (x + y) * iso.isoY - z,
  };
}
function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function pressKey(key, keyCode) {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: keyCode });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: keyCode });
}
async function click(x, y) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
// Tap the scene's door (high up it, clear of anyone standing in front) to call another one in
async function knockOnDoor() {
  const st = await evalJS('window.__WORKSHOP__.getState()');
  const { door, iso } = st.layout;
  const p = isoProj(iso, (door.x0 + door.x1) / 2, 0, door.h * 0.8);
  await click(p.sx * st.viewScale, p.sy * st.viewScale);
}
// Open the scene picker from the HUD, step the ring one place on and visit that scene
async function visitNextScene() {
  await evalJS('document.getElementById("btn-scene").click()');
  await sleep(120);
  await pressKey('ArrowRight', 39);
  await pressKey('Enter', 13);
}

async function drag(x1, y1, x2, y2, steps = 10, delay = 15) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: x1 + (x2 - x1) * t,
      y: y1 + (y2 - y1) * t,
      buttons: 1,
    });
    await sleep(delay);
  }
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
}

// The drag most recently performed by grabElfAndDrag, so waitFor can repeat it. The physics runs
// in real time, and on a slow CI runner one drag-and-hold does not always carry the actor into
// the hazard, so a wait that times out re-drags (holding longer) before giving up.
let lastDrag = null;

async function pollFor(predicate, timeoutMs, intervalMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await evalJS('window.__WORKSHOP__.getState()');
    if (predicate(last)) return last;
    await sleep(intervalMs);
  }
  return last;
}

async function waitFor(predicate, timeoutMs = 1800, intervalMs = 45) {
  const drag = lastDrag;
  lastDrag = null;
  let last = await pollFor(predicate, timeoutMs, intervalMs);
  for (let retry = 1; retry <= 2 && drag && !predicate(last); retry++) {
    console.warn(`smoke: drag did not land, retry ${retry}`);
    await grabElfAndDrag(drag.pickElf, drag.targetX, drag.targetY, { ...drag.opts, holdMs: (drag.opts.holdMs ?? 0) + retry * 150 });
    lastDrag = null;
    last = await pollFor(predicate, timeoutMs, intervalMs);
  }
  return last;
}

async function grabElfAndDrag(pickElf, targetX, targetY, opts = {}) {
  const steps = opts.steps ?? 10;
  const delay = opts.delay ?? 18;
  const holdMs = opts.holdMs ?? 0;
  const release = opts.release ?? true;

  let grabbed = false;
  let startX = 0;
  let startY = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const st = await evalJS('window.__WORKSHOP__.getState()');
    const sc = st.viewScale;
    const elf = pickElf(st);
    assert(elf, 'expected an elf to grab');
    startX = elf.headX * sc;
    startY = elf.headY * sc;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: startX, y: startY });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1 });
    await sleep(30);
    const afterDown = await evalJS('window.__WORKSHOP__.getState()');
    if (afterDown.grabCount > 0) {
      grabbed = true;
      break;
    }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: startX, y: startY, button: 'left', clickCount: 1 });
    await sleep(40);
  }
  assert(grabbed, 'expected pointerdown to grab an elf');

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX + (targetX - startX) * t,
      y: startY + (targetY - startY) * t,
      buttons: 1,
    });
    await sleep(delay);
  }
  if (holdMs > 0) await sleep(holdMs);
  if (release) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: targetX, y: targetY, button: 'left', clickCount: 1 });
    lastDrag = { pickElf, targetX, targetY, opts };
  } else {
    lastDrag = null;
  }
}

try {
  await cdp('Page.enable');
  await cdp('Runtime.enable');

  // 1. Desktop (1280x720)
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: baseUrl });
  await sleep(900);

  const s0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(s0.elfCount === 7 && s0.aliveCount === 7, `expected 7 initial desktop elves, got ${s0.elfCount}/${s0.aliveCount}`);
  await shot('desktop-initial');

  // Drag an elf into the fireplace and another into the sawblade
  const sc = s0.viewScale;
  const fp = s0.layout.fireplace;
  const fpScr = isoProj(s0.layout.iso, fp.centerX, fp.centerY, fp.centerZ);
  await grabElfAndDrag((s) => s.elves.find((e) => e.alive && e.overFloor) || s.elves[0], fpScr.sx * sc, fpScr.sy * sc, { holdMs: 60 });
  const sMid = await waitFor((s) => s.elves.some((e) => e.onFire), 1500);
  assert(sMid.elves.some((e) => e.onFire), 'expected an elf to ignite in the fireplace');

  // Dunk an elf straight down the top of the Chimney Flue -> shoots out the hearth flaming!
  const chimScr = isoProj(s0.layout.iso, fp.chimCenterX, fp.chimCenterY, fp.chimTopZ);
  await grabElfAndDrag(
    (s) => s.elves.find((e) => e.alive && !e.onFire && e.overFloor) || s.elves[0],
    chimScr.sx * sc,
    chimScr.sy * sc,
    { holdMs: 40 }
  );
  const sChim = await waitFor((s) => s.chimneyRumble > 0 || s.elves.some((e) => e.inChimney), 1500);
  assert(sChim.chimneyRumble > 0 || sChim.elves.some((e) => e.inChimney), 'expected elf to drop down the chimney');
  await shot('desktop-chimney-drop');
  const sChimOut = await waitFor((s) => !s.elves.some((e) => e.inChimney) && s.elves.filter((e) => e.onFire).length >= 2, 1800);
  assert(!sChimOut.elves.some((e) => e.inChimney), 'expected elf to blast back out of the fireplace hearth');
  await shot('desktop-chimney-blast');

  const saw = sMid.layout.sawblade;
  const sawScr = isoProj(sMid.layout.iso, saw.x, saw.y, saw.z);
  await grabElfAndDrag((s) => s.elves.find((e) => e.alive && !e.onFire && e.overFloor) || s.elves[0], sawScr.sx * sc, sawScr.sy * sc, { holdMs: 50 });
  await sleep(160);

  // Drag an elf into the Electrified Christmas Tree!
  const tree = sMid.layout.tree;
  const treeScr = isoProj(sMid.layout.iso, tree.x, tree.y, tree.centerZ);
  await grabElfAndDrag(
    (s) => s.elves.find((e) => e.alive && !e.onFire && e.overFloor) || s.elves[0],
    treeScr.sx * sc,
    treeScr.sy * sc,
    { holdMs: 80 }
  );
  const sTree1 = await waitFor((s) => s.treeShock > 0 || s.elves.some((e) => e.shockTimer > 0), 1500);
  assert(sTree1.treeShock > 0 || sTree1.elves.some((e) => e.shockTimer > 0), 'expected Christmas tree to shock elf');
  await shot('desktop-shock');
  await sleep(160);

  // Drag an elf onto the Toy Crusher Press!
  const press = sMid.layout.press;
  const pressScr = isoProj(sMid.layout.iso, press.centerX, press.centerY, press.bedZ + 20);
  await grabElfAndDrag(
    (s) => s.elves.find((e) => e.alive && !e.onFire && e.shockTimer === 0 && e.overFloor) || s.elves.find((e) => e.overFloor) || s.elves[0],
    pressScr.sx * sc,
    pressScr.sy * sc,
    { holdMs: 120 }
  );
  const sPress1 = await waitFor((s) => s.pressState !== 'idle' || s.elves.some((e) => e.crushedFlat), 1800);
  assert(
    sPress1.pressState !== 'idle' || sPress1.elves.some((e) => e.crushedFlat),
    `expected Toy Crusher Press to slam elf, state=${sPress1.pressState}`
  );
  await shot('desktop-press');

  // Throw an elf out the Back-Left Window!
  const leftWin = sMid.layout.windows.find((w) => w.id === 'left');
  const winScr = isoProj(sMid.layout.iso, 0, (leftWin.a0 + leftWin.a1) * 0.5, (leftWin.z0 + leftWin.z1) * 0.5);
  await grabElfAndDrag(
    (s) => s.elves.find((e) => e.alive && !e.impaled && e.overFloor && e.x > winScr.sx + 70) ||
      s.elves.find((e) => !e.impaled && e.overFloor) ||
      s.elves[0],
    winScr.sx * sc,
    winScr.sy * sc,
    { steps: 7, delay: 14 }
  );
  const sWin1 = await waitFor((s) => s.windows.find((w) => w.id === 'left').broken, 1500);
  assert(sWin1.windows.find((w) => w.id === 'left').broken, 'expected left window to shatter when elf thrown through it');
  await shot('desktop-window');

  // Lift an elf out into the 2.5D Isometric Void (open front-right cutaway edge) and drop them!
  const voidTargetX = 980;
  const voidTargetY = 630;
  // The grab can land on a limb that then tears off, or the body can snag on the toy crate on
  // the way out, leaving the hip over the floor; let go and try again a couple of times.
  let sVoidHeld = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    await grabElfAndDrag(
      (s) => s.elves.find((e) => e.alive && !e.impaled && e.overFloor && e.y > 300) ||
        s.elves.find((e) => e.alive && !e.impaled && e.overFloor) ||
        s.elves.find((e) => !e.impaled && e.overFloor) ||
        s.elves[0],
      voidTargetX,
      voidTargetY,
      { steps: 10, delay: 18, release: false }
    );
    sVoidHeld = await waitFor((s) => s.elves.some((e) => !e.overFloor), 1800);
    if (sVoidHeld.elves.some((e) => !e.overFloor)) break;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: voidTargetX, y: voidTargetY, button: 'left', clickCount: 1 });
    await sleep(400);
  }
  assert(sVoidHeld.elves.some((e) => !e.overFloor), 'expected elf to be lifted out into the 2.5D isometric void');
  await shot('desktop-void-lift');
  assert(!(await evalJS('window.__WORKSHOP__.isHintShown()')), 'expected the hint to go once the chaos starts');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: voidTargetX, y: voidTargetY, button: 'left', clickCount: 1 });
  const sVoidDrop = await waitFor(
    (s) => s.elves.some((e) => e.voidFalling || e.z < -30) || s.casualties > sVoidHeld.casualties,
    1800
  );
  assert(
    sVoidDrop.elves.some((e) => e.voidFalling || e.z < -30) || sVoidDrop.casualties > sVoidHeld.casualties,
    'expected elf dropped in the void to plummet downward'
  );
  await shot('desktop-action');

  // Test a tap on the door for more elves & verify Tidy Up button was removed in favor of autonomous elf cleanup!
  await knockOnDoor();
  await sleep(150);
  const hasCleanBtn = await evalJS('Boolean(document.getElementById("btn-clean"))');
  assert(!hasCleanBtn, 'Tidy Up button should be removed');
  assert(!(await evalJS('Boolean(document.getElementById("btn-spawn"))')), 'the spawn button should be gone: the door does it now');

  // 1b. Switch to Reindeer Stables via the HUD scene switcher button & test ALL stable hazards!
  await visitNextScene();
  await sleep(600);
  const st0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(st0.sceneId === 'stables', `expected sceneId="stables", got ${st0.sceneId}`);
  assert(await evalJS('window.__WORKSHOP__.isHintShown()'), 'expected the hint to come back on a scene switch');
  assert(st0.reindeerCount === 4 && st0.elfCount === 3, `expected 4 reindeer & 3 elves in Stables, got ${st0.reindeerCount}/${st0.elfCount}`);
  await shot('stables-initial');

  const ssc = st0.viewScale;

  // Test Hanging Oil Lantern (Fire) -> then drag burning actor into Hay Bay to trigger HAY FIRE!!
  const lantern = st0.layout.lantern;
  const lanternScr = isoProj(st0.layout.iso, lantern.x, lantern.y, lantern.z);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.species === 'reindeer' && a.alive && a.overFloor) || s.actors[0],
    lanternScr.sx * ssc,
    lanternScr.sy * ssc,
    { holdMs: 80 }
  );
  const stFire = await waitFor((s) => s.actors.some((a) => a.onFire), 1600);
  assert(stFire.actors.some((a) => a.onFire), 'expected actor to ignite on the hanging oil lantern');
  await shot('stables-lantern-fire');

  // Toss the burning reindeer into the Golden Hay Bay -> triggers hay poof & roaring hay bay fire!
  const bayR = stFire.layout.hayBays[0];
  const bayRScr = isoProj(stFire.layout.iso, bayR.centerX, bayR.centerY, bayR.topZ + 10);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.onFire && a.overFloor) || s.actors[0],
    bayRScr.sx * ssc,
    bayRScr.sy * ssc,
    { holdMs: 120 }
  );
  const stHayFire = await waitFor((s) => (s.hayFire && s.hayFire[bayR.id] > 0), 1600);
  assert(stHayFire.hayFire && stHayFire.hayFire[bayR.id] > 0, 'expected burning actor to ignite hay bay');
  await shot('stables-hay-fire');

  // Test Hanging Icicles (Impale!) — lift an elf or reindeer up onto a hanging icicle tip!
  const ic = st0.layout.icicles.find((c) => c.id === 'ic_r2') || st0.layout.icicles[0];
  const icScr = isoProj(st0.layout.iso, ic.x, ic.y, ic.tipZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.alive && !a.impaled && !a.onFire && a.overFloor) || s.actors[0],
    icScr.sx * ssc,
    icScr.sy * ssc,
    { holdMs: 100 }
  );
  const stIcicle = await waitFor((s) => s.actors.some((a) => a.impaled), 1600);
  assert(stIcicle.actors.some((a) => a.impaled), 'expected actor to be impaled on hanging icicle');
  await shot('stables-icicle-impale');

  // Test Watering Trough plop (reindeer splashes right into the water basin!)
  const tr = st0.layout.trough;
  const trScr = isoProj(st0.layout.iso, tr.centerX, tr.centerY, tr.waterZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.species === 'reindeer' && a.alive && !a.impaled && a.overFloor) || s.actors[0],
    trScr.sx * ssc,
    trScr.sy * ssc,
    { holdMs: 110 }
  );
  const stSplash = await waitFor((s) => s.troughSplash > 0, 1500);
  assert(stSplash.troughSplash > 0, 'expected reindeer to splash into the watering trough');
  await shot('stables-water-splash');

  // Test Electrified Light Pole (X-ray shock!)
  const pole = st0.layout.lightPoles[0];
  const poleScr = isoProj(st0.layout.iso, pole.x, pole.y, pole.centerZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.species === 'reindeer' && a.alive && !a.impaled && a.overFloor) ||
      s.actors.find((a) => !a.impaled && a.overFloor) || s.actors[0],
    poleScr.sx * ssc,
    poleScr.sy * ssc,
    { holdMs: 90 }
  );
  const stShock = await waitFor(
    (s) => (s.poleShock && Object.values(s.poleShock).some((v) => v > 0)) || s.actors.some((a) => a.shockTimer > 0),
    1600
  );
  assert(
    (stShock.poleShock && Object.values(stShock.poleShock).some((v) => v > 0)) || stShock.actors.some((a) => a.shockTimer > 0),
    'expected electrified light pole to shock actor'
  );
  await shot('stables-electric-pole');

  // Test Barn Gate spawn button (spawns a new reindeer & opens barn gate!)
  const prevReindeer = stShock.reindeerCount;
  await knockOnDoor();
  const stGate = await waitFor((s) => s.doorOpen > 0.1 || s.reindeerCount > prevReindeer, 1200);
  assert(stGate.doorOpen > 0.1 || stGate.reindeerCount > prevReindeer, 'expected barn gate to swing open and spawn a reindeer');
  await shot('stables-action');

  // 1c. Switch to Mrs. Claus's Bakery via the HUD scene switcher button & test ALL bakery hazards!
  const sumBefore = (await evalJS('window.__WORKSHOP__.getSceneSummaries()')).find((x) => x.id === 'stables');
  assert(sumBefore.active, 'expected Stables to be the active scene before switching away');
  await visitNextScene();
  await sleep(600);
  const bk0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(bk0.sceneId === 'bakery', `expected sceneId="bakery", got ${bk0.sceneId}`);
  assert(bk0.gingerbreadCount === 4 && bk0.elfCount === 3, `expected 4 gingerbread & 3 chefs in Bakery, got ${bk0.gingerbreadCount}/${bk0.elfCount}`);
  await shot('bakery-initial');

  const bsc = bk0.viewScale;

  // Test Brick Cookie Oven (bake a gingerbread man -> door slams -> DING! fires out baked & on fire!)
  const oven = bk0.layout.oven;
  const ovenScr = isoProj(bk0.layout.iso, oven.mouthX, oven.mouthY, oven.mouthZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.species === 'gingerbread' && a.alive && a.overFloor) || s.actors[0],
    ovenScr.sx * bsc,
    ovenScr.sy * bsc,
    { holdMs: 40 }
  );
  const bkOven = await waitFor((s) => s.ovenRumble > 0 || s.actors.some((a) => a.inOven), 1600);
  assert(bkOven.ovenRumble > 0 || bkOven.actors.some((a) => a.inOven), 'expected gingerbread man to bake in the Brick Cookie Oven');
  await shot('bakery-oven-bake');
  const bkOvenOut = await waitFor((s) => !s.actors.some((a) => a.inOven) && s.actors.some((a) => a.bakedHard || a.onFire), 2000);
  assert(!bkOvenOut.actors.some((a) => a.inOven), 'expected baked actor to launch out of the oven');

  // Test Giant Stand Mixer (whip + frosting splatter!)
  const mixer = bk0.layout.mixer;
  const mixerScr = isoProj(bk0.layout.iso, mixer.x, mixer.y, mixer.bowlZ + 20);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.alive && !a.inOven && a.overFloor) || s.actors[0],
    mixerScr.sx * bsc,
    mixerScr.sy * bsc,
    { holdMs: 90 }
  );
  const bkMix = await waitFor((s) => s.mixerBoost > 0, 1500);
  assert(bkMix.mixerBoost > 0, 'expected Stand Mixer to whip actor');
  await shot('bakery-mixer');

  // Test Motorized Dough Sheeter / Rolling Pin (flatten actor paper-thin!)
  const roller = bk0.layout.roller;
  const rollerScr = isoProj(bk0.layout.iso, roller.centerX, roller.centerY, roller.rollerZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.alive && !a.inOven && a.overFloor) || s.actors[0],
    rollerScr.sx * bsc,
    rollerScr.sy * bsc,
    { holdMs: 90 }
  );
  const bkRoll = await waitFor((s) => s.rollerFlash > 0 || s.actors.some((a) => a.crushedFlat), 1600);
  assert(bkRoll.rollerFlash > 0 || bkRoll.actors.some((a) => a.crushedFlat), 'expected Dough Sheeter to flatten actor');
  await shot('bakery-roller');

  // Test Bubbling Copper Hot Cocoa Vat splash!
  const vat = bk0.layout.cocoaVat;
  const vatScr = isoProj(bk0.layout.iso, vat.centerX, vat.centerY, vat.liquidZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.alive && !a.inOven && a.overFloor) || s.actors[0],
    vatScr.sx * bsc,
    vatScr.sy * bsc,
    { holdMs: 100 }
  );
  const bkCocoa = await waitFor((s) => s.cocoaSplash > 0, 1500);
  assert(bkCocoa.cocoaSplash > 0, 'expected actor to splash into the Hot Cocoa Vat');
  await shot('bakery-cocoa');

  // Test More Cookies button (swings arched pantry door open & spawns a new gingerbread man!)
  const prevGb = bkCocoa.gingerbreadCount;
  await knockOnDoor();
  const bkSpawn = await waitFor((s) => s.doorOpen > 0.1 || s.gingerbreadCount > prevGb, 1200);
  assert(bkSpawn.doorOpen > 0.1 || bkSpawn.gingerbreadCount > prevGb, 'expected pantry door to open and spawn a gingerbread man');
  await shot('bakery-action');

  // 1c-2. Scene switcher from Bakery -> Nutcracker Guard Hall
  await visitNextScene();
  await sleep(700);
  const gh0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(gh0.sceneId === 'guardhall', `expected scene switch to guardhall, got ${gh0.sceneId}`);
  assert(gh0.nutcrackerCount === 5 && gh0.elfCount === 2, `expected 5 nutcrackers & 2 elves, got ${gh0.nutcrackerCount}/${gh0.elfCount}`);
  await shot('guardhall-initial');
  const gsc = gh0.viewScale;

  // Test Giant Nutcracker statue (drop a soldier on the jaw tray -> CRACK!)
  const statue = gh0.layout.statue;
  const mouthScr = isoProj(gh0.layout.iso, statue.mouthX, statue.mouthY, statue.mouthZ);
  await grabElfAndDrag(
    (s) => s.actors.find((a) => a.species === 'nutcracker' && a.alive && a.overFloor) || s.actors[0],
    mouthScr.sx * gsc,
    mouthScr.sy * gsc,
    { holdMs: 120 }
  );
  const ghChomp = await waitFor((s) => s.statueChomp > 0 || s.casualties > 0, 1600);
  assert(ghChomp.statueChomp > 0 || ghChomp.casualties > 0, 'expected the Giant Nutcracker to chomp');
  await shot('guardhall-statue');

  // Test Candelabra + Toy Cannon: set a soldier alight at the candle, then drop him at the
  // muzzle. A burning load lights its own fuse -> KABOOM! The fire can go out on the way
  // across the room (leaving an unlit load that later slides out as a dud), so try a few rounds.
  const candle = gh0.layout.candles[0];
  const candleScr = isoProj(gh0.layout.iso, candle.x, candle.y, candle.flameZ);
  const cannon = gh0.layout.cannon;
  const muzScr = isoProj(gh0.layout.iso, cannon.muzzle.x, cannon.muzzle.y, cannon.z);
  let ghShot = null;
  let everLit = false;
  for (let round = 0; round < 4; round++) {
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.species === 'nutcracker' && a.alive && !a.onFire && a.overFloor)
        || s.actors.find((a) => !a.onFire && a.overFloor) || s.actors[0],
      candleScr.sx * gsc,
      candleScr.sy * gsc,
      { holdMs: 140 }
    );
    const lit = await waitFor((s) => s.actors.some((a) => a.onFire), 1600);
    if (!lit.actors.some((a) => a.onFire)) continue;
    everLit = true;
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.onFire && a.overFloor) || s.actors.find((a) => a.onFire) || s.actors[0],
      muzScr.sx * gsc,
      muzScr.sy * gsc,
      { holdMs: 80 }
    );
    lastDrag = null;
    ghShot = await pollFor((s) => s.cannonShots > 0, 2400, 45);
    if (ghShot.cannonShots > 0) break;
    // Unlit load sitting in the barrel: wait for it to slide out before the next round
    await pollFor((s) => !s.cannonLoaded, 9500, 120);
  }
  assert(everLit, 'expected the candelabra to set an actor alight');
  assert(ghShot && ghShot.cannonShots > 0, 'expected the lit toy cannon to fire');
  await shot('guardhall-cannon');

  // Test More Guards button (door swings open & a fresh nutcracker reports for duty)
  const prevGuards = ghShot.nutcrackerCount;
  await knockOnDoor();
  const ghSpawn = await waitFor((s) => s.doorOpen > 0.1 || s.nutcrackerCount > prevGuards, 1200);
  assert(ghSpawn.doorOpen > 0.1 || ghSpawn.nutcrackerCount > prevGuards, 'expected the hall door to open and spawn a nutcracker');

  // 1c-3. Scene switcher from Guard Hall -> Sleigh Hangar
  await visitNextScene();
  await sleep(700);
  const hg0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(hg0.sceneId === 'hangar', `expected scene switch to hangar, got ${hg0.sceneId}`);
  assert(hg0.snowmanCount === 5 && hg0.elfCount === 2, `expected 5 snowmen & 2 elves, got ${hg0.snowmanCount}/${hg0.elfCount}`);
  assert(hg0.sleighState === 'parked', `expected the sleigh to start parked, got ${hg0.sleighState}`);
  await shot('hangar-initial');
  const hsc = hg0.viewScale;
  const hiso = hg0.layout.iso;

  // Test the sleigh: buckle a snowman into the seats, then press a second body down on the
  // big red button -> 3… 2… 1… LIFT-OFF! Passengers climb out if nobody launches in time, and
  // a drag can miss on a slow runner, so try a few rounds.
  const hSleigh = hg0.layout.sleigh;
  const seatScr = isoProj(hiso, hSleigh.seatX, hSleigh.seatY, hSleigh.seatTopZ);
  const hConsole = hg0.layout.launchConsole;
  const buttonScr = isoProj(hiso, hConsole.x, hConsole.y, hConsole.buttonZ + 6);
  let hgLaunch = null;
  let everBoarded = false;
  for (let round = 0; round < 4; round++) {
    const before = await evalJS('window.__WORKSHOP__.getState()');
    if (before.sleighState !== 'parked') {
      await pollFor((s) => s.sleighState === 'parked', 6000, 100);
    }
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.species === 'snowman' && a.alive && !a.inCannon && a.overFloor) || s.actors.find((a) => !a.inCannon && a.overFloor) || s.actors[0],
      seatScr.sx * hsc,
      seatScr.sy * hsc,
      { holdMs: 100 }
    );
    lastDrag = null;
    const boarded = await pollFor((s) => s.sleighLoadCount > 0 || s.sleighLaunches > 0, 1500, 45);
    if (boarded.sleighLoadCount > 0) everBoarded = true;
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.alive && !a.inCannon && a.overFloor && a.z < 120) || s.actors.find((a) => !a.inCannon && a.overFloor),
      buttonScr.sx * hsc,
      buttonScr.sy * hsc,
      { holdMs: 420 }
    );
    lastDrag = null;
    hgLaunch = await pollFor((s) => s.sleighLaunches > 0, 4200, 45);
    if (hgLaunch.sleighLaunches > 0 && everBoarded) break;
  }
  assert(everBoarded, 'expected a body dropped over the seats to be buckled into the sleigh');
  assert(hgLaunch && hgLaunch.sleighLaunches > 0, 'expected the launch button to fire the sleigh off the ramp');
  await shot('hangar-launch');
  const hgBack = await pollFor((s) => s.sleighState === 'parked', 7000, 100);
  assert(hgBack.sleighState === 'parked', `expected the crane to lower a spare sleigh, got ${hgBack.sleighState}`);

  // Test the conveyor + Wrap-O-Matic: a body left on the belt rides into the machine
  const hBelt = hg0.layout.conveyor;
  const beltScr = isoProj(hiso, hBelt.centerX, hBelt.y0 + 60, hBelt.topZ + 14);
  let hgWrap = null;
  for (let round = 0; round < 3; round++) {
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.alive && !a.inCannon && a.overFloor && a.z < 120) || s.actors.find((a) => !a.inCannon && a.overFloor),
      beltScr.sx * hsc,
      beltScr.sy * hsc,
      { holdMs: 120 }
    );
    lastDrag = null;
    hgWrap = await pollFor((s) => s.wrapCount > 0, 3200, 45);
    if (hgWrap.wrapCount > 0) break;
  }
  assert(hgWrap && hgWrap.wrapCount > 0, 'expected the conveyor to carry a body into the Wrap-O-Matic');
  await shot('hangar-wrapped');

  // Test the magic dust tank: a dunk makes the body float
  const hTank = hg0.layout.dustTank;
  const tankScr = isoProj(hiso, hTank.centerX, hTank.centerY, hTank.dustZ + 8);
  let hgDust = null;
  for (let round = 0; round < 3; round++) {
    await grabElfAndDrag(
      (s) => s.actors.find((a) => a.alive && !a.inCannon && a.overFloor && a.z < 120) || s.actors.find((a) => !a.inCannon && a.overFloor),
      tankScr.sx * hsc,
      tankScr.sy * hsc,
      { holdMs: 160 }
    );
    lastDrag = null;
    hgDust = await pollFor((s) => s.dustDunks > 0, 1500, 45);
    if (hgDust.dustDunks > 0) break;
  }
  assert(hgDust && hgDust.dustDunks > 0, 'expected a dunk in the magic dust tank');
  await sleep(900);
  await shot('hangar-floating');

  // Test More Crew button (door swings open & a fresh snowman reports for duty)
  const prevCrew = (await evalJS('window.__WORKSHOP__.getState()')).snowmanCount;
  await knockOnDoor();
  const hgSpawn = await waitFor((s) => s.doorOpen > 0.1 || s.snowmanCount > prevCrew, 1200);
  assert(hgSpawn.doorOpen > 0.1 || hgSpawn.snowmanCount > prevCrew, 'expected the hangar door to open and spawn a snowman');

  // 1d. Scenes persist AND keep simulating off-screen; AND the countdown sign (physics + blood canvas)
  // is shared across every scene!
  await visitNextScene();
  await sleep(700);
  const awayState = await evalJS('window.__WORKSHOP__.getState()');
  assert(awayState.sceneId === 'workshop', `expected to cycle back to the workshop, got ${awayState.sceneId}`);
  assert(awayState.signShared, 'expected countdown sign blood surface to be shared across scenes');
  assert(awayState.casualties > 0, 'expected Workshop casualties to persist while visiting Stables & Bakery');
  const sumAway = (await evalJS('window.__WORKSHOP__.getSceneSummaries()')).find((x) => x.id === 'stables');
  assert(!sumAway.active, 'expected Stables to be simulating in the background');
  assert(sumAway.casualties >= sumBefore.casualties && sumAway.casualties > 0, 'expected Stables casualties to persist off-screen');
  assert(
    JSON.stringify(sumAway.positions) !== JSON.stringify(sumBefore.positions),
    'expected off-screen Stables actors to keep moving while visiting Bakery & Workshop'
  );
  await visitNextScene();
  await sleep(700);
  const backState = await evalJS('window.__WORKSHOP__.getState()');
  assert(backState.sceneId === 'stables' && backState.casualties >= sumAway.casualties, 'expected to return to the same persistent Stables');
  await shot('stables-return');

  // 1d-2. Scene picker: a ring of live scene cards with their names
  const picker = async () => evalJS('window.__WORKSHOP__.getScenePicker()');
  await evalJS('document.getElementById("btn-scene").click()');
  await sleep(600);
  let pk = await picker();
  assert(pk.open && pk.focusId === 'stables', `expected the picker to open on the current scene, got ${pk.focusId}`);
  assert(pk.cards.length === 5, `expected 5 scene cards, got ${pk.cards.length}`);
  const hudOpacity = await evalJS('getComputedStyle(document.getElementById("hud")).opacity');
  assert(Number(hudOpacity) < 0.05, 'expected the HUD to hide while the picker is open');
  await shot('scene-picker');
  // A tap on a card further round brings it to the front without visiting it
  const sideCard = pk.cards.find((cd) => cd.id === 'bakery');
  await click(sideCard.x + sideCard.w * 0.8, sideCard.y + sideCard.h * 0.5);
  await sleep(600);
  pk = await picker();
  assert(pk.open && pk.focusId === 'bakery', `expected the tapped card to come to the front, got ${pk.focusId}`);
  assert((await evalJS('window.__WORKSHOP__.getState()')).sceneId === 'stables', 'expected a side tap not to switch scene');
  // Dragging turns the ring
  const frontCard = pk.cards.find((cd) => cd.id === 'bakery');
  const fcx = frontCard.x + frontCard.w / 2;
  const fcy = frontCard.y + frontCard.h / 2;
  await drag(fcx, fcy, fcx + 420, fcy, 8, 30);
  await sleep(600);
  pk = await picker();
  assert(pk.open && pk.focusId !== 'bakery', 'expected a drag to turn the ring');
  // Escape closes it and leaves the scene alone
  await pressKey('Escape', 27);
  await sleep(500);
  pk = await picker();
  assert(!pk.open && !pk.visible, 'expected Escape to close the picker');
  assert((await evalJS('window.__WORKSHOP__.getState()')).sceneId === 'stables', 'expected Escape to keep the current scene');
  // A tap on the front card visits it; then go back to the Stables for the tests below
  await evalJS('document.getElementById("btn-scene").click()');
  await sleep(500);
  await pressKey('ArrowLeft', 37);
  await sleep(500);
  pk = await picker();
  assert(pk.focusId === 'workshop', `expected Left to step back to the workshop, got ${pk.focusId}`);
  const wsCard = pk.cards.find((cd) => cd.id === 'workshop');
  await click(wsCard.x + wsCard.w / 2, wsCard.y + wsCard.h / 2);
  await sleep(600);
  assert((await evalJS('window.__WORKSHOP__.getState()')).sceneId === 'workshop', 'expected a tap on the front card to visit it');
  assert(!(await picker()).visible, 'expected the picker to close after picking');
  await visitNextScene();
  await sleep(600);
  assert((await evalJS('window.__WORKSHOP__.getState()')).sceneId === 'stables', 'expected to be back in the Stables');

  // 1e. Grab & ragdoll the centerpiece "CHRISTMAS RECKONING" countdown sign!
  const sgSc = backState.viewScale;
  const signGrabX = (backState.signCx + backState.layout.signW * 0.38) * sgSc;
  const signGrabY = (backState.signCy + backState.layout.signH * 0.28) * sgSc;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: signGrabX, y: signGrabY });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: signGrabX, y: signGrabY, button: 'left', clickCount: 1 });
  await sleep(50);
  const sgHeld = await evalJS('window.__WORKSHOP__.getState()');
  assert(sgHeld.signGrabCount === 1, `expected pointerdown on sign to grab it, got signGrabCount=${sgHeld.signGrabCount}`);

  // Swing & tilt it by its right corner first
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: signGrabX + 65 * t,
      y: signGrabY + 88 * t,
      buttons: 1,
    });
    await sleep(18);
  }
  const sgTilt = await evalJS('window.__WORKSHOP__.getState()');
  assert(
    Math.abs(sgTilt.signAngle) > 0.15 || Math.abs(sgTilt.signDy) > 25,
    `expected grabbed sign to tilt/swing like a ragdoll, angle=${sgTilt.signAngle}, dy=${sgTilt.signDy}`
  );
  assert(
    sgTilt.signRopesIntact === 2,
    `expected moderate tug not to snap ropes yet, intact=${sgTilt.signRopesIntact}`
  );
  await shot('sign-tilt');

  // Work at yanking a corner hard down into the room to fray & snap the ropes!
  const targetActor = sgTilt.actors.find((a) => a.alive && a.overFloor) || sgTilt.actors[0];
  const smashX = (targetActor ? targetActor.x : 640) * sgSc;
  const smashY = Math.max(540 * sgSc, (targetActor ? targetActor.y : 540) * sgSc);
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: (signGrabX + 65) + (smashX - (signGrabX + 65)) * t,
      y: (signGrabY + 88) + (smashY - (signGrabY + 88)) * t,
      buttons: 1,
    });
    await sleep(22);
  }
  // Keep tugging/shaking at the bottom so the rope frays and finally snaps
  for (let j = 0; j < 18; j++) {
    const wob = (j % 2 === 0 ? 1 : -1) * 48 * sgSc;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: smashX + wob,
      y: smashY + 45 * sgSc,
      buttons: 1,
    });
    await sleep(45);
    const cur = await evalJS('window.__WORKSHOP__.getState()');
    if (cur.signRopesIntact < 2) break;
  }
  const sgSnapped = await evalJS('window.__WORKSHOP__.getState()');
  assert(
    sgSnapped.signRopesIntact < 2,
    `expected sustained hard yanking to snap at least one rope, intact=${sgSnapped.signRopesIntact}`
  );
  await shot('sign-ragdoll-free');

  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: smashX, y: smashY, button: 'left', clickCount: 1 });
  await sleep(220);
  const sgAfter = await evalJS('window.__WORKSHOP__.getState()');
  assert(sgAfter.signGrabCount === 0, 'expected sign grab to release cleanly');
  assert(
    Number.isFinite(sgAfter.signCx) && Number.isFinite(sgAfter.signCy) && Number.isFinite(sgAfter.signAngle),
    'expected sign physics state to stay finite after release'
  );
  await shot('sign-released');

  // 1f. Calm down all scenes -> Sign-Cleaning Penguin pops out from behind the bloody countdown sign,
  // hops onto the front with a soapy sponge to scrub it, and can be grabbed right off the sign!
  await evalJS('window.__WORKSHOP__.fastForwardCalm(6.5)');
  // Ensure any lingering alive ragdolls settle if needed
  await sleep(150);
  await evalJS('window.__WORKSHOP__.fastForwardCalm(6.5)');
  const pgPeek = await waitFor((s) => s.signPenguinCount >= 1, 2400);
  assert(
    pgPeek.signPenguinCount >= 1,
    `expected a sign-cleaning penguin to peek out when calm & sign is dirty (messes=${pgPeek.signMessCount}, calm=${pgPeek.globalCalmTimer})`
  );
  await sleep(320);
  await shot('penguin-peek');

  const pgClean = await waitFor(
    (s) => s.signPenguins.some((p) => p.signMode === 'clean' && !p.behindSign),
    4200
  );
  assert(
    pgClean.signPenguins.some((p) => p.signMode === 'clean' && !p.behindSign),
    `expected penguin to hop over onto the front of the sign to scrub it (state=${JSON.stringify(pgClean.signPenguins)}, threat=${pgClean.workshopThreat})`
  );
  await sleep(450);
  await shot('penguin-clean');

  // Grab the penguin right off the sign and fling it into the room!
  const cleanP = (await evalJS('window.__WORKSHOP__.getState()')).signPenguins.find((p) => !p.behindSign) || pgClean.signPenguins[0];
  const pgSc = pgClean.viewScale;
  const pgStartX = cleanP.headX * pgSc;
  const pgStartY = cleanP.headY * pgSc;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pgStartX, y: pgStartY });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pgStartX, y: pgStartY, button: 'left', clickCount: 1 });
  await sleep(50);
  const pgGrab = await evalJS('window.__WORKSHOP__.getState()');
  assert(
    pgGrab.grabCount === 1 && pgGrab.penguinCount >= 1,
    `expected clicking penguin on sign to grab it into the room (grabCount=${pgGrab.grabCount}, penguinCount=${pgGrab.penguinCount})`
  );
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: pgStartX + (640 * pgSc - pgStartX) * t,
      y: pgStartY + (430 * pgSc - pgStartY) * t,
      buttons: 1,
    });
    await sleep(18);
  }
  await shot('penguin-grabbed');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640 * pgSc, y: 430 * pgSc, button: 'left', clickCount: 1 });
  await sleep(180);

  // 2. Portrait Mobile (390x844) with touch emulation — Workshop, Stables & Bakery!
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  });
  await cdp('Page.navigate', { url: baseUrl + '?now=2026-12-25T09:00:00' });
  await sleep(800);
  const m0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(m0.isCompact && m0.elfCount === 5, `expected compact mobile layout with 5 elves, got ${m0.isCompact}/${m0.elfCount}`);
  await shot('mobile-christmas');
  // The hint sits bottom middle, and goes by itself after a while
  const hintBox = await evalJS('(() => { const r = document.getElementById("hint").getBoundingClientRect(); return { cx: r.left + r.width / 2, bottom: r.bottom }; })()');
  assert(await evalJS('window.__WORKSHOP__.isHintShown()'), 'expected the hint to show on load');
  assert(Math.abs(hintBox.cx - 195) < 8 && hintBox.bottom > 700, `expected the hint at the bottom middle, got ${JSON.stringify(hintBox)}`);
  await sleep(9500);
  assert(!(await evalJS('window.__WORKSHOP__.isHintShown()')), 'expected the hint to fade after a while');

  await cdp('Page.navigate', { url: baseUrl + '?scene=stables' });
  await sleep(800);
  const ms0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(ms0.sceneId === 'stables' && ms0.isCompact && ms0.reindeerCount === 3 && ms0.elfCount === 2, `expected compact mobile stables with 3 reindeer & 2 elves, got ${ms0.sceneId}/${ms0.reindeerCount}/${ms0.elfCount}`);
  await shot('mobile-stables');

  await cdp('Page.navigate', { url: baseUrl + '?scene=bakery' });
  await sleep(800);
  const mb0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(mb0.sceneId === 'bakery' && mb0.isCompact && mb0.gingerbreadCount === 3 && mb0.elfCount === 2, `expected compact mobile bakery with 3 gingerbread & 2 chefs, got ${mb0.sceneId}/${mb0.gingerbreadCount}/${mb0.elfCount}`);
  await shot('mobile-bakery');

  await cdp('Page.navigate', { url: baseUrl + '?scene=hangar' });
  await sleep(800);
  const mh0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(mh0.sceneId === 'hangar' && mh0.isCompact && mh0.snowmanCount === 4 && mh0.elfCount === 2, `expected compact mobile hangar with 4 snowmen & 2 elves, got ${mh0.sceneId}/${mh0.snowmanCount}/${mh0.elfCount}`);
  await shot('mobile-hangar');

  // The scene picker on a phone: every card and its name stays on screen
  await evalJS('document.getElementById("btn-scene").click()');
  await sleep(600);
  const mpk = await evalJS('window.__WORKSHOP__.getScenePicker()');
  assert(mpk.open && mpk.focusId === 'hangar' && mpk.cards.length === 5, 'expected the mobile picker to open on the hangar');
  for (const cd of mpk.cards) {
    assert(cd.x >= 0 && cd.x + cd.w <= 390 && cd.y >= 0 && cd.y + cd.h <= 844, `expected the ${cd.id} card to fit the phone screen`);
  }
  await shot('mobile-scene-picker');
  await pressKey('ArrowRight', 39);
  await pressKey('Enter', 13);
  await sleep(600);
  assert((await evalJS('window.__WORKSHOP__.getState()')).sceneId === 'workshop', 'expected the mobile picker to wrap round to the workshop');

  assert(errors.length === 0, `Browser errors:\n${errors.join('\n')}`);
  console.log('Smoke test passed (Workshop + Stables + Bakery + Guard Hall + Sleigh Hangar, desktop + mobile, zero errors).');
} finally {
  if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  ws.close();
  chrome.kill();
  server.close();
}
