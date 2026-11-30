// Scene picker: every North Pole location on a ring, each one a live view of its (still
// simulating) room with its name underneath. The picked one is large at the front, the rest go
// round behind it, all in view, so it is plain where the ring comes round again.
//
// Touch and mouse: drag or flick sideways and the ring follows the finger, then settles on the
// nearest; a tap on another card brings it to the front; a tap on the front one visits it; a tap
// on none closes the picker. The wheel and Left / Right step, Enter visits, Escape closes.
//
// Opening zooms the scene you are in out to its place at the front of the ring; picking zooms the
// chosen one back up to fill the screen.

const OPEN_SECONDS = 0.3;
const SETTLE_SECONDS = 0.32;
const DRAG_START_PX = 12;
// Cached (non-front) cards are kept at this share of the front card's size: the largest a card
// gets before it becomes the front one and is drawn live.
const CACHE_SHARE = 0.82;

const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

export class SceneCarousel {
  // specs:       [{ id, name, shortName }] in ring order (shortName is used where name won't fit)
  // overlay:     element laid over the page while the picker is open (takes the input)
  // getActiveId: () => id of the scene currently on screen
  // drawScene:   (ctx, id, time, x, y, w) draws that scene's live frame, w device pixels wide,
  //              with its top-left corner at device pixel (x, y)
  // onChoose:    (id) => void, called when a scene is picked
  // onOpenChange:(open) => void
  constructor({ specs, overlay, getActiveId, drawScene, onChoose, onOpenChange }) {
    this.specs = specs;
    this.overlay = overlay;
    this.getActiveId = getActiveId;
    this.drawScene = drawScene;
    this.onChoose = onChoose;
    this.onOpenChange = onOpenChange || (() => {});

    this.isOpen = false;
    this.openLin = 0;     // 0 closed .. 1 open, linear in time
    this.pos = 0;         // where the ring stands, in items: item i is at the front at pos === i
    this.settle = null;   // { from, to, t }
    this.heroId = null;   // the card that zooms to / from full screen
    this.cache = new Map(); // id -> { canvas, ctx, fresh, hasPixels }
    this.cacheTurn = 0;
    this.refreshTick = 0;
    this.backdropCache = null;
    this.backdropKey = '';
    this.cards = [];      // last drawn layout, for hit testing
    this.geom = null;
    this.drag = null;
    this.wheelRest = 0;
    this.lastFocus = -1;
    this.reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    overlay.addEventListener('pointerdown', (ev) => this.onPointerDown(ev));
    overlay.addEventListener('pointermove', (ev) => this.onPointerMove(ev));
    overlay.addEventListener('pointerup', (ev) => this.onPointerUp(ev));
    overlay.addEventListener('pointercancel', () => this.onPointerCancel());
    overlay.addEventListener('wheel', (ev) => this.onWheel(ev), { passive: false });
    overlay.addEventListener('contextmenu', (ev) => ev.preventDefault());
    window.addEventListener('keydown', (ev) => this.onKeyDown(ev));
  }

  get count() { return this.specs.length; }
  // True while there is anything of the picker to draw (open, or still zooming shut)
  get visible() { return this.isOpen || this.openLin > 0; }
  get focusIndex() {
    const n = this.count;
    return n > 0 ? ((Math.round(this.pos) % n) + n) % n : 0;
  }
  get focusId() { return this.specs[this.focusIndex].id; }

  open() {
    if (this.isOpen) return;
    const i = this.specs.findIndex((s) => s.id === this.getActiveId());
    this.pos = i >= 0 ? i : 0;
    this.settle = null;
    this.drag = null;
    this.wheelRest = 0;
    this.heroId = this.specs[this.focusIndex].id;
    for (const entry of this.cache.values()) entry.fresh = false;
    this.isOpen = true;
    this.lastFocus = -1;
    this.overlay.hidden = false;
    this.onOpenChange(true);
  }

  // Close, zooming the scene that is (now) on screen back up to full size
  close(immediate = false) {
    if (!this.isOpen && !(immediate && this.openLin > 0)) return;
    const wasOpen = this.isOpen;
    this.isOpen = false;
    this.drag = null;
    this.settle = null;
    this.heroId = this.getActiveId();
    if (immediate || this.reducedMotion) this.openLin = 0;
    this.overlay.hidden = true;
    if (wasOpen) this.onOpenChange(false);
  }

  choose(index) {
    this.onChoose(this.specs[index].id);
    this.close();
  }

  step(n) {
    const from = this.settle ? this.settle.to : this.pos;
    this.glideTo(Math.round(from) + n);
  }

  glideTo(target) {
    if (this.reducedMotion) {
      this.pos = target;
      this.settle = null;
      return;
    }
    this.settle = { from: this.pos, to: target, t: 0 };
  }

  // How far item `index` is from the front, in items, by the short way round
  offsetOf(index) {
    const n = this.count;
    const d = (((index - this.pos) % n) + n) % n;
    return d > n / 2 ? d - n : d;
  }

  // ---- Ring geometry (CSS pixels) ----
  // An ellipse seen from a little above: the picked card at the front (bottom, large), the others
  // smaller the further round, the one opposite at the back (top). All of it from `d`, a card's
  // distance from the front in items.
  angleAt(d) { return (2 * Math.PI * d) / this.count; }
  frontAt(d) { return (1 + Math.cos(this.angleAt(d))) / 2; } // 1 at the front, 0 at the back
  sizeAt(d) { return 0.3 + 0.7 * Math.pow(this.frontAt(d), 3); }

  computeGeometry(W, H) {
    const aspect = W / H;
    const labelFont = clamp(Math.min(W, H) * 0.045, 15, 24);
    const labelRoom = labelFont * 2.3;
    // Cards have the page's own shape, so a scene looks in its card just as it will on screen
    let fh = Math.min(H * 0.5, (H - labelRoom - 36) / 1.65);
    let fw = fh * aspect;
    if (fw > W * 0.46) {
      fw = W * 0.46;
      fh = fw / aspect;
    }
    const ringX = Math.max(fw * 0.4, Math.min((W / 2 - fw * 0.25 - 10) / 0.95, fw * 1.15));
    // Tall enough that the back cards and their names clear the ones beside the front
    const ringY = fh * 0.5;
    // The front card is the tall one, so the ring's centre sits above the middle
    const cy = H / 2 - (fh * 0.35 + labelRoom) / 2;
    return { W, H, fw, fh, ringX, ringY, cx: W / 2, cy, labelFont, top: cy - ringY - fh * 0.15 };
  }

  cardRect(d, g, time) {
    const s = this.sizeAt(d);
    const a = this.angleAt(d);
    const nearFront = Math.max(0, 1 - Math.abs(d));
    const w = g.fw * s;
    const h = g.fh * s;
    const bob = this.reducedMotion ? 0 : Math.sin(time * 0.9) * 3 * nearFront;
    return {
      x: g.cx + Math.sin(a) * g.ringX - w / 2,
      y: g.cy + Math.cos(a) * g.ringY - h / 2 + bob,
      w, h, s, nearFront,
    };
  }

  // The card under a point, or -1: the nearest to the front of those the point is on
  itemAt(x, y) {
    let best = -1;
    let bestD = Infinity;
    for (const card of this.cards) {
      if (x < card.x || x > card.x + card.w || y < card.y || y > card.y + card.h + card.labelH) continue;
      if (Math.abs(card.d) < bestD) {
        best = card.index;
        bestD = Math.abs(card.d);
      }
    }
    return best;
  }

  // ---- Input ----
  get pxPerItem() {
    // The front of the ring keeps up with the finger
    const ringX = this.geom ? this.geom.ringX : 300;
    return Math.max(1, ((ringX * 2 * Math.PI) / this.count) * 0.8);
  }

  onPointerDown(ev) {
    if (!this.isOpen || this.drag) return;
    ev.preventDefault();
    try { this.overlay.setPointerCapture(ev.pointerId); } catch {}
    this.settle = null;
    this.drag = {
      id: ev.pointerId,
      downX: ev.clientX,
      lastX: ev.clientX,
      lastTime: performance.now(),
      startPos: this.pos,
      velocity: 0, // items per second, smoothed
      dragged: false,
    };
  }

  onPointerMove(ev) {
    const dr = this.drag;
    if (!dr || dr.id !== ev.pointerId) return;
    if (!dr.dragged && Math.abs(ev.clientX - dr.downX) > DRAG_START_PX) dr.dragged = true;
    if (dr.dragged) this.pos = dr.startPos - (ev.clientX - dr.downX) / this.pxPerItem;
    const now = performance.now();
    if (now > dr.lastTime) {
      const v = -(ev.clientX - dr.lastX) / this.pxPerItem / ((now - dr.lastTime) / 1000);
      dr.velocity = dr.velocity * 0.5 + v * 0.5;
    }
    dr.lastX = ev.clientX;
    dr.lastTime = now;
    this.overlay.classList.toggle('dragging', dr.dragged);
  }

  onPointerUp(ev) {
    const dr = this.drag;
    if (!dr || dr.id !== ev.pointerId) return;
    this.drag = null;
    this.overlay.classList.remove('dragging');
    if (!this.isOpen) return;
    if (dr.dragged) {
      // A flick carries on a little; a finger that stopped first doesn't
      const carry = performance.now() - dr.lastTime < 90 ? clamp(dr.velocity * 0.18, -2, 2) : 0;
      this.glideTo(Math.round(this.pos + carry));
      return;
    }
    const rect = this.overlay.getBoundingClientRect();
    const hit = this.itemAt(ev.clientX - rect.left, ev.clientY - rect.top);
    if (hit < 0) {
      this.close();
      return;
    }
    const d = this.offsetOf(hit);
    if (Math.abs(d) < 0.5) this.choose(hit);
    else this.glideTo(Math.round(this.pos + d));
  }

  onPointerCancel() {
    if (!this.drag) return;
    this.drag = null;
    this.overlay.classList.remove('dragging');
    if (this.isOpen) this.glideTo(Math.round(this.pos));
  }

  onWheel(ev) {
    if (!this.isOpen) return;
    ev.preventDefault();
    // Touchpads send many small deltas: one step per wheel notch's worth
    let delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
    if (ev.deltaMode === 1) delta *= 33;
    else if (ev.deltaMode === 2) delta *= 100;
    this.wheelRest += delta;
    while (this.wheelRest >= 100) { this.wheelRest -= 100; this.step(1); }
    while (this.wheelRest <= -100) { this.wheelRest += 100; this.step(-1); }
  }

  onKeyDown(ev) {
    if (!this.isOpen || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'ArrowLeft') this.step(-1);
    else if (ev.key === 'ArrowRight') this.step(1);
    else if (ev.key === 'Enter' || ev.key === ' ') this.choose(this.settle ? ((Math.round(this.settle.to) % this.count) + this.count) % this.count : this.focusIndex);
    else if (ev.key === 'Escape') this.close();
    else return;
    ev.preventDefault();
  }

  // ---- Drawing ----
  getCache(id, pw, ph) {
    let entry = this.cache.get(id);
    if (!entry) {
      const canvas = document.createElement('canvas');
      entry = { canvas, ctx: canvas.getContext('2d', { alpha: false }), fresh: false, hasPixels: false };
      this.cache.set(id, entry);
    }
    if (entry.canvas.width !== pw || entry.canvas.height !== ph) {
      entry.canvas.width = pw;
      entry.canvas.height = ph;
      entry.fresh = false;
      entry.hasPixels = false;
    }
    return entry;
  }

  refreshCache(entry, id, time) {
    this.drawScene(entry.ctx, id, time, 0, 0, entry.canvas.width);
    entry.fresh = true;
    entry.hasPixels = true;
  }

  drawBackdrop(c, g, time, dpr = 1) {
    const { W, H } = g;
    const pw = Math.max(1, Math.round(W * dpr));
    const ph = Math.max(1, Math.round(H * dpr));
    const key = `${pw}x${ph}|${Math.round(g.cy)}|${Math.round(g.ringY)}|${Math.round(g.fw)}`;
    if (!this.backdropCache || this.backdropKey !== key) {
      if (!this.backdropCache) {
        this.backdropCache = document.createElement('canvas');
      }
      if (this.backdropCache.width !== pw || this.backdropCache.height !== ph) {
        this.backdropCache.width = pw;
        this.backdropCache.height = ph;
      }
      const bctx = this.backdropCache.getContext('2d', { alpha: false });
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const sky = bctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#171226');
      sky.addColorStop(0.6, '#261a2e');
      sky.addColorStop(1, '#3a1f16');
      bctx.fillStyle = sky;
      bctx.fillRect(0, 0, W + 2, H + 2);

      const px = g.cx;
      const py = g.cy + g.ringY;
      const pr = Math.max(g.fw, g.fh) * 0.95;
      const pool = bctx.createRadialGradient(px, py, 0, px, py, pr);
      pool.addColorStop(0, 'rgba(255, 226, 153, 0.16)');
      pool.addColorStop(1, 'rgba(255, 226, 153, 0)');
      bctx.fillStyle = pool;
      bctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
      this.backdropKey = key;
    }
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.backdropCache, 0, 0);
    c.restore();

    // Slow snowfall
    c.fillStyle = '#fff5e1';
    for (let i = 0; i < 42; i++) {
      const seed = (i * 0.61803398875) % 1;
      const seed2 = (i * 0.41421356237) % 1;
      const speed = 0.018 + seed2 * 0.03;
      const drift = this.reducedMotion ? 0 : time;
      const x = ((seed + Math.sin(drift * 0.3 + i) * 0.012 + 1) % 1) * W;
      const y = ((seed2 * 7 + drift * speed) % 1) * H;
      c.globalAlpha = 0.18 + seed * 0.35;
      c.beginPath();
      c.arc(x, y, 1.1 + seed2 * 1.9, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  drawLabel(c, card, g, alpha) {
    const font = Math.max(10, g.labelFont * (0.45 + 0.55 * card.s));
    const padX = font * 0.75;
    const h = font * 1.7;
    c.font = `700 ${font}px Fredoka, "Comic Sans MS", system-ui, sans-serif`;
    // The plate may be a little wider than its card, but stays on the page; a name too long for
    // that gives way to the short one
    const room = Math.min(Math.max(card.w * 1.2, 60), g.W - 8);
    let text = card.name;
    if (c.measureText(text).width + padX * 2 > room && card.shortName) text = card.shortName;
    const w = Math.min(c.measureText(text).width + padX * 2, room);
    const x = clamp(card.x + card.w / 2 - w / 2, 4, g.W - 4 - w);
    const y = card.y + card.h + font * 0.45;
    const lw = Math.max(1.5, 3 * card.s);

    c.globalAlpha = alpha * (0.6 + 0.4 * card.nearFront);
    // Painted wood nameplate, as the HUD buttons are
    roundRectPath(c, x, y + lw * 1.2, w, h, h * 0.36);
    c.fillStyle = '#2a1710';
    c.fill();
    roundRectPath(c, x, y, w, h, h * 0.36);
    const wood = c.createLinearGradient(0, y, 0, y + h);
    if (card.nearFront > 0.5) {
      wood.addColorStop(0, '#ffe299');
      wood.addColorStop(1, '#d69335');
    } else {
      wood.addColorStop(0, '#f3cd94');
      wood.addColorStop(1, '#c98e52');
    }
    c.fillStyle = wood;
    c.fill();
    c.lineWidth = lw;
    c.strokeStyle = '#2a1710';
    c.stroke();
    c.fillStyle = '#2a1710';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, x + w / 2, y + h / 2 + font * 0.04, w - padX);
    c.globalAlpha = 1;
    return h + font * 0.45 + lw * 1.2;
  }

  // Draw the whole picker over the page. W, H are the canvas size in CSS pixels.
  draw(c, time, dt, W, H, dpr) {
    // Advance the open / close zoom and the ring settling
    const target = this.isOpen ? 1 : 0;
    if (this.openLin !== target) {
      const stepLin = this.reducedMotion ? 1 : dt / OPEN_SECONDS;
      this.openLin = target > this.openLin ? Math.min(1, this.openLin + stepLin) : Math.max(0, this.openLin - stepLin);
    }
    const o = easeOutCubic(this.openLin);
    if (this.settle) {
      this.settle.t = Math.min(1, this.settle.t + dt / SETTLE_SECONDS);
      this.pos = lerp(this.settle.from, this.settle.to, easeOutCubic(this.settle.t));
      if (this.settle.t >= 1) {
        // Keep pos small: any multiple of count away is the same place
        this.pos = ((this.settle.to % this.count) + this.count) % this.count;
        this.settle = null;
      }
    }
    if (this.focusIndex !== this.lastFocus) {
      this.lastFocus = this.focusIndex;
      this.overlay.setAttribute('aria-label', `Choose a location: ${this.specs[this.focusIndex].name}`);
    }

    const g = this.computeGeometry(W, H);
    this.geom = g;
    const focus = this.focusIndex;
    const zooming = o < 1;

    const cards = this.specs.map((spec, index) => {
      const d = this.offsetOf(index);
      return { index, id: spec.id, name: spec.name, shortName: spec.shortName, d, labelH: 0, ...this.cardRect(d, g, time) };
    });
    // Back to front; the zooming card goes over everything
    cards.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    if (zooming) {
      const hi = cards.findIndex((card) => card.id === this.heroId);
      if (hi >= 0) cards.push(cards.splice(hi, 1)[0]);
    }

    // Live views: the front card (and the zooming one) are drawn straight onto the page every
    // frame; the rest come from small caches, staggered so opening never stalls for 5 renders at once.
    const pw = Math.max(2, Math.round(g.fw * CACHE_SHARE * dpr));
    const ph = Math.max(2, Math.round(g.fh * CACHE_SHARE * dpr));
    const isLive = (card) => card.index === focus || (zooming && card.id === this.heroId);
    const cached = cards.filter((card) => !isLive(card));
    let refreshed = false;
    for (const card of cached) {
      const entry = this.getCache(card.id, pw, ph);
      if (!entry.hasPixels) {
        this.refreshCache(entry, card.id, time);
        refreshed = true;
        if (!this.reducedMotion) break;
      }
    }
    if (!refreshed && !zooming && cached.length > 0 && (++this.refreshTick % 3) === 0) {
      const stale = cached.find((card) => !this.cache.get(card.id).fresh);
      const card = stale || cached[this.cacheTurn++ % cached.length];
      this.refreshCache(this.cache.get(card.id), card.id, time);
    }

    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawBackdrop(c, g, time, dpr);

    if (g.top > 34) {
      c.globalAlpha = 0.75 * o;
      c.fillStyle = '#fff5e1';
      c.font = `${clamp(g.labelFont * 0.85, 14, 19)}px "Patrick Hand", "Comic Sans MS", cursive, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('drag to look around · tap a place to visit', g.cx, Math.max(18, g.top * 0.5));
      c.globalAlpha = 1;
    }

    for (const card of cards) {
      const hero = zooming && card.id === this.heroId;
      const k = hero ? o : 1; // 0 = full screen, 1 = in its place on the ring
      const x = hero ? lerp(0, card.x, k) : card.x;
      const y = hero ? lerp(0, card.y, k) : card.y;
      const w = hero ? lerp(W, card.w, k) : card.w;
      const h = hero ? lerp(H, card.h, k) : card.h;
      const alpha = hero ? 1 : o;
      const radius = Math.min(w, h) * 0.06 * k;
      const line = Math.max(1.5, 4 * card.s) * k;

      c.globalAlpha = alpha;
      if (k > 0) {
        // Hard drop shadow, as under the HUD buttons
        roundRectPath(c, x - line / 2, y - line / 2 + line * 1.6, w + line, h + line, radius + line / 2);
        c.fillStyle = '#2a1710';
        c.fill();
      }

      c.save();
      roundRectPath(c, x, y, w, h, radius);
      c.clip();
      if (isLive(card)) {
        this.drawScene(c, card.id, time, x * dpr, y * dpr, w * dpr);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        const entry = this.cache.get(card.id);
        if (entry && entry.hasPixels) {
          c.drawImage(entry.canvas, x, y, w, h);
        } else {
          c.fillStyle = '#261a2e';
          c.fillRect(x, y, w, h);
        }
      }
      // Cards further round sit in the dark
      const dim = 0.5 * (1 - card.nearFront) * (hero ? k : 1);
      if (dim > 0.01) {
        c.fillStyle = `rgba(23, 18, 38, ${dim})`;
        c.fillRect(x, y, w, h);
      }
      c.restore();

      if (line > 0.05) {
        roundRectPath(c, x, y, w, h, radius);
        c.lineWidth = line;
        c.strokeStyle = card.nearFront > 0.5 ? '#f0b857' : '#2a1710';
        c.stroke();
        roundRectPath(c, x - line / 2, y - line / 2, w + line, h + line, radius + line / 2);
        c.lineWidth = Math.max(1, line * 0.5);
        c.strokeStyle = '#2a1710';
        c.stroke();
      }
      c.globalAlpha = 1;
      card.labelH = this.drawLabel(c, card, g, hero ? o : alpha);
    }
    c.restore();

    this.cards = cards;
  }

  // For automated tests
  getDiagnostics() {
    return {
      open: this.isOpen,
      visible: this.visible,
      settling: Boolean(this.settle),
      focusId: this.specs[this.focusIndex].id,
      cards: this.cards.map((card) => ({
        id: card.id,
        name: card.name,
        d: card.d,
        x: card.x,
        y: card.y,
        w: card.w,
        h: card.h,
      })),
    };
  }
}
