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
  await drag(s0.elves[0].x * sc, s0.elves[0].y * sc, fpScr.sx * sc, fpScr.sy * sc, 10, 16);
  await sleep(220);

  const sMid = await evalJS('window.__WORKSHOP__.getState()');
  assert(sMid.elves.some((e) => e.onFire), 'expected an elf to ignite in the fireplace');

  const saw = sMid.layout.sawblade;
  const sawScr = isoProj(sMid.layout.iso, saw.x, saw.y, saw.z);
  const sawElf = sMid.elves.find((e) => e.alive && !e.onFire) || sMid.elves[1];
  await drag(sawElf.x * sc, sawElf.y * sc, sawScr.sx * sc, sawScr.sy * sc, 10, 16);
  await sleep(220);

  // Drag an elf into the Electrified Christmas Tree!
  const sTree0 = await evalJS('window.__WORKSHOP__.getState()');
  const tree = sTree0.layout.tree;
  const treeScr = isoProj(sTree0.layout.iso, tree.x, tree.y, tree.centerZ);
  const treeElf = sTree0.elves.find((e) => e.alive && !e.onFire) || sTree0.elves[2];
  await drag(treeElf.x * sc, treeElf.y * sc, treeScr.sx * sc, treeScr.sy * sc, 10, 16);
  await sleep(80);
  const sTree1 = await evalJS('window.__WORKSHOP__.getState()');
  assert(sTree1.treeShock > 0 || sTree1.elves.some((e) => e.shockTimer > 0), 'expected Christmas tree to shock elf');
  await shot('desktop-shock');
  await sleep(200);

  // Drag an elf onto the Toy Crusher Press (hold briefly over anvil bed so it doesn't fling past)!
  const sPress0 = await evalJS('window.__WORKSHOP__.getState()');
  const press = sPress0.layout.press;
  const pressScr = isoProj(sPress0.layout.iso, press.centerX, press.centerY, press.bedZ + 20);
  const pressElf = sPress0.elves.find((e) => e.alive && !e.onFire && e.shockTimer === 0 && e.overFloor) || sPress0.elves[3];
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pressElf.x * sc, y: pressElf.y * sc });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: pressElf.x * sc, y: pressElf.y * sc, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: pressElf.x * sc + (pressScr.sx * sc - pressElf.x * sc) * t,
      y: pressElf.y * sc + (pressScr.sy * sc - pressElf.y * sc) * t,
      buttons: 1,
    });
    await sleep(16);
  }
  await sleep(90);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pressScr.sx * sc, y: pressScr.sy * sc, button: 'left', clickCount: 1 });
  await sleep(220);
  const sPress1 = await evalJS('window.__WORKSHOP__.getState()');
  assert(
    sPress1.pressState !== 'idle' || sPress1.elves.some((e) => e.crushedFlat),
    `expected Toy Crusher Press to slam elf, state=${sPress1.pressState}`
  );
  await shot('desktop-press');

  // Throw an elf out the Back-Left Window!
  const sWin0 = await evalJS('window.__WORKSHOP__.getState()');
  const leftWin = sWin0.layout.windows.find((w) => w.id === 'left');
  const winScr = isoProj(sWin0.layout.iso, 0, (leftWin.a0 + leftWin.a1) * 0.5, (leftWin.z0 + leftWin.z1) * 0.5);
  const winElf = sWin0.elves.find((e) => e.alive && e.overFloor) || sWin0.elves[0];
  await drag(winElf.x * sc, winElf.y * sc, winScr.sx * sc, winScr.sy * sc, 6, 12);
  await sleep(160);
  const sWin1 = await evalJS('window.__WORKSHOP__.getState()');
  assert(sWin1.windows.find((w) => w.id === 'left').broken, 'expected left window to shatter when elf thrown through it');
  await shot('desktop-window');

  // Lift an elf out into the 2.5D Isometric Void (open front-right cutaway edge) and drop them!
  const sVoid0 = await evalJS('window.__WORKSHOP__.getState()');
  const voidElf = sVoid0.elves.find((e) => e.alive && e.overFloor && e.y > 320) ||
    sVoid0.elves.find((e) => e.alive && e.overFloor) ||
    sVoid0.elves[0];
  const voidTargetX = 960;
  const voidTargetY = 630;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: voidElf.x * sc, y: voidElf.y * sc });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: voidElf.x * sc, y: voidElf.y * sc, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: voidElf.x * sc + (voidTargetX - voidElf.x * sc) * t,
      y: voidElf.y * sc + (voidTargetY - voidElf.y * sc) * t,
      buttons: 1,
    });
    await sleep(16);
  }
  await sleep(120);
  const sVoidHeld = await evalJS('window.__WORKSHOP__.getState()');
  assert(sVoidHeld.elves.some((e) => !e.overFloor), 'expected elf to be lifted out into the 2.5D isometric void');
  await shot('desktop-void-lift');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: voidTargetX, y: voidTargetY, button: 'left', clickCount: 1 });
  await sleep(320);
  const sVoidDrop = await evalJS('window.__WORKSHOP__.getState()');
  assert(
    sVoidDrop.elves.some((e) => e.voidFalling || e.z < -30) || sVoidDrop.casualties > sVoidHeld.casualties,
    'expected elf dropped in the void to plummet downward'
  );
  await shot('desktop-action');

  // Test More Elves + Tidy Up (should also repair windows & reset press!)
  await evalJS('document.getElementById("btn-spawn").click()');
  await sleep(150);
  await evalJS('document.getElementById("btn-clean").click()');
  await sleep(150);
  const sClean = await evalJS('window.__WORKSHOP__.getState()');
  assert(sClean.casualties === 0 && sClean.aliveCount === 7, 'Tidy Up should reset casualties and elves');
  assert(sClean.windows.every((w) => !w.broken), 'Tidy Up should repair broken windows');

  // 2. Portrait Mobile (390x844) with touch emulation
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  });
  await cdp('Page.navigate', { url: baseUrl + '?now=2026-12-25T09:00:00' });
  await sleep(800);
  const m0 = await evalJS('window.__WORKSHOP__.getState()');
  assert(m0.isCompact && m0.elfCount === 5, `expected compact mobile layout with 5 elves, got ${m0.isCompact}/${m0.elfCount}`);
  await shot('mobile-christmas');

  assert(errors.length === 0, `Browser errors:\n${errors.join('\n')}`);
  console.log('Smoke test passed (desktop + mobile, zero errors).');
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
