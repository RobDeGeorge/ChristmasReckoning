// Grand Santa's Workshop Christmas Countdown Clock + sticky blood splatter overlay
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const INK = '#2a1710';

  // Optional ?now=YYYY-MM-DDTHH:MM:SSZ query param for easy testing
  let timeOffsetMs = 0;
  try {
    const params = new URLSearchParams(window.location.search);
    const nowParam = params.get('now');
    if (nowParam) {
      const parsed = Date.parse(nowParam);
      if (!Number.isNaN(parsed)) {
        timeOffsetMs = parsed - Date.now();
      }
    }
  } catch (_) {}

  // Subtitle shifts with dark-comedy escalation as Reckoning Rank rises!
  const RANK_SUBTITLES = [
    'Until Christmas Morning!',       // 0: Wholesome / Nice
    'Santa Is Checking His List…',    // 1: Mischievous
    'Definitely Getting Coal.',       // 2: Naughty
    'Workshop Safety Violation!',     // 3: Coal Baron
    'Krampus Has Entered The Chat',   // 4: Krampus
    'HR Has Left The North Pole',     // 5: Holiday Menace
    'No Elf Is Safe Until Dec 25',    // 6: Sleigher
    'THE CHRISTMAS RECKONING'         // 7: Christmas Reckoning
  ];

  // Offscreen canvas specifically for blood splatters stuck onto the clock glass/frame
  const bloodCanvas = document.createElement('canvas');
  const bloodCtx = bloodCanvas.getContext('2d');
  let bloodW = 0;
  let bloodH = 0;

  // Live oozing blood drips running down the clock face
  const clockDrips = [];

  // Spring-physics nail tilt when an elf slams into the clock!
  let tiltAngle = 0;
  let tiltVel = 0;
  let rattleTimer = 0;

  // Current rect in CSS pixels (updated by Workshop layout)
  let rect = { x: 0, y: 0, w: 360, h: 150, cx: 180, cy: 75, r: 22 };

  function getNow() {
    return new Date(Date.now() + timeOffsetMs);
  }

  function getCountdownParts() {
    const now = getNow();
    const year = now.getFullYear();
    const month = now.getMonth(); // 0-indexed, Dec = 11
    const date = now.getDate();

    // If it's Christmas Day (Dec 25)!
    if (month === 11 && date === 25) {
      return {
        isChristmas: true,
        days: 0,
        hours: 0,
        mins: 0,
        secs: 0,
        targetYear: year
      };
    }

    let target = new Date(year, 11, 25, 0, 0, 0, 0);
    if (now >= target) {
      target = new Date(year + 1, 11, 25, 0, 0, 0, 0);
    }
    const diffSec = Math.max(0, Math.floor((target - now) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hours = Math.floor((diffSec % 86400) / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;

    return {
      isChristmas: false,
      days,
      hours,
      mins,
      secs,
      targetYear: target.getFullYear()
    };
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function ensureBloodSurface(w, h) {
    const bw = Math.max(1, Math.round(w));
    const bh = Math.max(1, Math.round(h));
    if (bw === bloodW && bh === bloodH) return;

    // Preserve existing splatters when resizing
    let prev = null;
    if (bloodW > 0 && bloodH > 0) {
      prev = document.createElement('canvas');
      prev.width = bloodW;
      prev.height = bloodH;
      prev.getContext('2d').drawImage(bloodCanvas, 0, 0);
    }

    bloodW = bw;
    bloodH = bh;
    bloodCanvas.width = bw;
    bloodCanvas.height = bh;

    if (prev) {
      bloodCtx.drawImage(prev, 0, 0, bw, bh);
    }
  }

  // Draw crisp hand-drawn holly sprig with berries
  function drawHollySprig(ctx, x, y, scale, flip) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);

    // Two leaves
    const leafAngles = [-0.55, 0.35];
    leafAngles.forEach((ang, idx) => {
      ctx.save();
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(10, -10, 22, -4);
      ctx.quadraticCurveTo(18, 2, 26, 6);
      ctx.quadraticCurveTo(14, 12, 0, 0);
      ctx.fillStyle = idx === 0 ? '#2b8a3e' : '#237032';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Leaf vein
      ctx.beginPath();
      ctx.moveTo(3, 0);
      ctx.lineTo(18, 2);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#69db7c';
      ctx.stroke();
      ctx.restore();
    });

    // 3 shiny red berries
    const berries = [[0, 0], [5, -4], [5, 4]];
    berries.forEach(([bx, by]) => {
      ctx.beginPath();
      ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#e03131';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Gloss dot
      ctx.beginPath();
      ctx.arc(bx - 1.3, by - 1.4, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#fff5f5';
      ctx.fill();
    });

    ctx.restore();
  }

  const Countdown = {
    getRect() {
      return rect;
    },

    setLayout(newRect) {
      rect = newRect;
      ensureBloodSurface(rect.w, rect.h);
    },

    containsPoint(x, y, margin) {
      const m = margin || 0;
      return (
        x >= rect.x - m &&
        x <= rect.x + rect.w + m &&
        y >= rect.y - m &&
        y <= rect.y + rect.h + m
      );
    },

    // Rattle the wooden clock on its wall nail when slammed!
    impact(x, y, strength) {
      const dir = x < rect.cx ? 1 : -1;
      const force = Math.min(1.4, Math.max(0.25, strength || 0.6));
      tiltVel += dir * force * 2.4;
      rattleTimer = Math.max(rattleTimer, 0.25);
    },

    // Stamp sticky cartoon blood directly onto the countdown clock surface!
    addBloodSplat(worldX, worldY, radius, vx, vy) {
      if (!bloodW || !bloodH) return false;
      // Check overlap with generous margin so sprays near edges still land on clock
      const margin = radius * 1.4;
      if (!this.containsPoint(worldX, worldY, margin)) return false;

      const lx = worldX - rect.x;
      const ly = worldY - rect.y;

      bloodCtx.save();
      roundRectPath(bloodCtx, 4, 4, bloodW - 8, bloodH - 8, Math.max(10, rect.r - 4));
      bloodCtx.clip();

      const speed = Math.hypot(vx || 0, vy || 0);
      const stretch = Math.min(2.1, 1 + speed / 700);
      const ang = speed > 40 ? Math.atan2(vy, vx) : Math.random() * Math.PI * 2;

      // Main irregular cartoon splat blob
      bloodCtx.save();
      bloodCtx.translate(lx, ly);
      bloodCtx.rotate(ang);
      bloodCtx.scale(stretch, 1 / Math.sqrt(stretch));

      const lobes = 7 + Math.floor(Math.random() * 4);
      bloodCtx.beginPath();
      for (let i = 0; i < lobes; i++) {
        const a = (i / lobes) * Math.PI * 2;
        const nextA = ((i + 1) / lobes) * Math.PI * 2;
        const midA = (a + nextA) * 0.5;
        const r1 = radius * (0.65 + Math.random() * 0.55);
        const r2 = radius * (0.35 + Math.random() * 0.35);
        const px = Math.cos(a) * r1;
        const py = Math.sin(a) * r1;
        const cx = Math.cos(midA) * r2;
        const cy = Math.sin(midA) * r2;
        if (i === 0) bloodCtx.moveTo(px, py);
        bloodCtx.quadraticCurveTo(cx, cy, Math.cos(nextA) * r1, Math.sin(nextA) * r1);
      }
      bloodCtx.closePath();

      // Deep cartoon crimson fill + dark ink edge
      bloodCtx.fillStyle = Math.random() < 0.35 ? 'rgba(184, 14, 28, 0.92)' : 'rgba(217, 22, 43, 0.9)';
      bloodCtx.fill();
      bloodCtx.lineWidth = 1.6;
      bloodCtx.strokeStyle = 'rgba(72, 6, 12, 0.65)';
      bloodCtx.stroke();

      // Glossy cartoon specular dot
      bloodCtx.beginPath();
      bloodCtx.arc(-radius * 0.22, -radius * 0.24, Math.max(1.5, radius * 0.16), 0, Math.PI * 2);
      bloodCtx.fillStyle = 'rgba(255, 215, 220, 0.45)';
      bloodCtx.fill();
      bloodCtx.restore();

      // Satellite spray droplets
      const drops = 5 + Math.floor(Math.random() * 6);
      for (let i = 0; i < drops; i++) {
        const da = ang + (Math.random() - 0.5) * 1.9;
        const dist = radius * (0.9 + Math.random() * 1.9);
        const dr = Math.max(1.8, radius * (0.12 + Math.random() * 0.22));
        const dx = lx + Math.cos(da) * dist;
        const dy = ly + Math.sin(da) * dist;
        bloodCtx.beginPath();
        bloodCtx.arc(dx, dy, dr, 0, Math.PI * 2);
        bloodCtx.fillStyle = 'rgba(208, 18, 36, 0.88)';
        bloodCtx.fill();
      }

      bloodCtx.restore();

      // Spawn 1-2 slow-oozing drips sliding down over the countdown digits!
      if (radius >= 9 && clockDrips.length < 48) {
        const count = radius > 18 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const dlx = Math.min(bloodW - 14, Math.max(14, lx + (Math.random() - 0.5) * radius * 0.9));
          const dly = Math.min(bloodH - 18, Math.max(10, ly + radius * 0.2));
          clockDrips.push({
            x: dlx,
            y: dly,
            w: 2.8 + Math.random() * 3.6,
            speed: 9 + Math.random() * 18,
            life: 2.2 + Math.random() * 4.5
          });
        }
      }

      return true;
    },

    // Smear trail when dragging a bleeding elf right across the clock!
    addSmear(x1, y1, x2, y2, width) {
      if (!bloodW || !bloodH) return false;
      if (!this.containsPoint(x2, y2, width) && !this.containsPoint(x1, y1, width)) return false;

      bloodCtx.save();
      roundRectPath(bloodCtx, 4, 4, bloodW - 8, bloodH - 8, Math.max(10, rect.r - 4));
      bloodCtx.clip();

      bloodCtx.beginPath();
      bloodCtx.moveTo(x1 - rect.x, y1 - rect.y);
      bloodCtx.lineTo(x2 - rect.x, y2 - rect.y);
      bloodCtx.lineCap = 'round';
      bloodCtx.lineWidth = Math.max(4, width || 12);
      bloodCtx.strokeStyle = 'rgba(206, 18, 35, 0.42)';
      bloodCtx.stroke();
      bloodCtx.restore();
      return true;
    },

    // Wipe a horizontal strip clean during the squeegee Tidy-Up sweep!
    clearAboveWorldY(worldY) {
      if (!bloodW || !bloodH) return;
      const localY = Math.ceil(worldY - rect.y);
      if (localY <= 0) return;
      bloodCtx.clearRect(0, 0, bloodW, Math.min(bloodH, localY));
      for (let i = clockDrips.length - 1; i >= 0; i--) {
        if (clockDrips[i].y <= localY) clockDrips.splice(i, 1);
      }
    },

    clearAllBlood() {
      if (bloodW && bloodH) bloodCtx.clearRect(0, 0, bloodW, bloodH);
      clockDrips.length = 0;
      tiltAngle = 0;
      tiltVel = 0;
    },

    update(dt) {
      // Spring pendulum for clock frame tilt
      const k = 42;
      const damp = 5.5;
      const acc = -k * tiltAngle - damp * tiltVel;
      tiltVel += acc * dt;
      tiltAngle += tiltVel * dt;
      if (Math.abs(tiltAngle) < 0.0005 && Math.abs(tiltVel) < 0.001) {
        tiltAngle = 0;
        tiltVel = 0;
      }
      if (rattleTimer > 0) rattleTimer = Math.max(0, rattleTimer - dt);

      // Advance slow oozing drips directly onto the clock blood canvas
      if (clockDrips.length > 0 && bloodW > 0 && bloodH > 0) {
        bloodCtx.save();
        roundRectPath(bloodCtx, 4, 4, bloodW - 8, bloodH - 8, Math.max(10, rect.r - 4));
        bloodCtx.clip();

        for (let i = clockDrips.length - 1; i >= 0; i--) {
          const d = clockDrips[i];
          const prevY = d.y;
          d.y += d.speed * dt;
          d.speed *= Math.pow(0.86, dt);
          d.life -= dt;
          const r = Math.max(1.2, d.w * (0.45 + 0.55 * Math.min(1, d.life / 2)));

          bloodCtx.beginPath();
          bloodCtx.moveTo(d.x, prevY);
          bloodCtx.lineTo(d.x, d.y);
          bloodCtx.lineCap = 'round';
          bloodCtx.lineWidth = r * 1.5;
          bloodCtx.strokeStyle = 'rgba(196, 15, 32, 0.88)';
          bloodCtx.stroke();

          // Rounded hanging droplet bulb at tip
          bloodCtx.beginPath();
          bloodCtx.arc(d.x, d.y, r * 0.92, 0, Math.PI * 2);
          bloodCtx.fillStyle = 'rgba(218, 20, 40, 0.94)';
          bloodCtx.fill();

          if (d.life <= 0 || d.y > bloodH - 6 || d.speed < 1.2) {
            clockDrips.splice(i, 1);
          }
        }
        bloodCtx.restore();
      }
    },

    draw(ctx, time, rankIndex) {
      const { x, y, w, h, cx, r } = rect;
      if (w < 10 || h < 10) return;

      const parts = getCountdownParts();
      const subtitle = parts.isChristmas
        ? (rankIndex >= 3 ? 'MERRY CHRISTMAS… SURVIVORS!' : 'Merry Christmas Everyone!')
        : RANK_SUBTITLES[Math.min(RANK_SUBTITLES.length - 1, rankIndex || 0)];

      ctx.save();

      // Hang from a brass nail at top-center
      const nailX = cx;
      const nailY = y - 10;

      // Subtle hanging string
      ctx.beginPath();
      ctx.moveTo(x + w * 0.25, y + 6);
      ctx.lineTo(nailX, nailY);
      ctx.lineTo(x + w * 0.75, y + 6);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#6c492c';
      ctx.stroke();

      // Nail pin
      ctx.beginPath();
      ctx.arc(nailX, nailY, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#e8b948';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Pivot clock around nail with spring tilt
      ctx.translate(nailX, nailY);
      ctx.rotate(tiltAngle);
      ctx.translate(-nailX, -nailY);

      // Soft warm wall drop shadow
      ctx.save();
      roundRectPath(ctx, x + 5, y + 8, w, h, r);
      ctx.fillStyle = 'rgba(28, 12, 6, 0.34)';
      ctx.fill();
      ctx.restore();

      // Outer carved wooden clock frame
      const frameGrad = ctx.createLinearGradient(x, y, x, y + h);
      frameGrad.addColorStop(0, '#9c522b');
      frameGrad.addColorStop(0.5, '#7c3c1e');
      frameGrad.addColorStop(1, '#582812');
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = frameGrad;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Inner brass bevel trim
      const pad = Math.max(9, Math.min(14, w * 0.032));
      roundRectPath(ctx, x + pad - 3, y + pad - 3, w - (pad - 3) * 2, h - (pad - 3) * 2, Math.max(10, r - 6));
      ctx.strokeStyle = '#e9bd4e';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Cozy warm parchment clock face
      const fx = x + pad;
      const fy = y + pad;
      const fw = w - pad * 2;
      const fh = h - pad * 2;
      const faceGrad = ctx.createLinearGradient(fx, fy, fx, fy + fh);
      faceGrad.addColorStop(0, '#fffaf0');
      faceGrad.addColorStop(0.7, '#fae8c8');
      faceGrad.addColorStop(1, '#f0d5a8');
      roundRectPath(ctx, fx, fy, fw, fh, Math.max(8, r - 8));
      ctx.fillStyle = faceGrad;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Top decorative banner text: "CHRISTMAS RECKONING" or "SANTA'S WORKSHOP"
      const eyebrowSize = Math.max(10, Math.min(14, fh * 0.11));
      ctx.font = `900 ${eyebrowSize}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rankIndex >= 3 ? '#b51220' : '#2b7a4b';
      const headerLabel = rankIndex >= 4 ? '★ CHRISTMAS RECKONING ★' : "★ SANTA'S WORKSHOP COUNTDOWN ★";
      ctx.fillText(headerLabel, cx, fy + fh * 0.15);

      // Big Crisp Countdown Digits!
      if (parts.isChristmas) {
        const bigSize = Math.max(22, Math.min(44, fw * 0.1));
        ctx.font = `900 ${bigSize}px "Trebuchet MS", "Arial Rounded MT Bold", sans-serif`;
        ctx.fillStyle = '#c92a2a';
        ctx.lineWidth = 4;
        ctx.strokeStyle = INK;
        ctx.strokeText("IT'S CHRISTMAS!", cx, fy + fh * 0.54);
        ctx.fillText("IT'S CHRISTMAS!", cx, fy + fh * 0.54);
      } else {
        const units = [
          { val: String(parts.days), label: 'DAYS' },
          { val: pad2(parts.hours), label: 'HRS' },
          { val: pad2(parts.mins), label: 'MIN' },
          { val: pad2(parts.secs), label: 'SEC' }
        ];

        const cellGap = Math.max(6, fw * 0.025);
        const totalGap = cellGap * 3 + Math.max(16, fw * 0.08);
        const cellW = (fw - totalGap) / 4;
        const cellH = fh * 0.48;
        const startX = fx + (fw - (cellW * 4 + cellGap * 3)) * 0.5;
        const cellY = fy + fh * 0.25;

        const digitSize = Math.max(18, Math.min(44, Math.min(cellW * 0.54, cellH * 0.62)));
        const labelSize = Math.max(8.5, Math.min(12, cellH * 0.19));

        for (let i = 0; i < 4; i++) {
          const bx = startX + i * (cellW + cellGap);

          // Flip-tile storybook card
          roundRectPath(ctx, bx, cellY, cellW, cellH, Math.max(6, cellW * 0.14));
          ctx.fillStyle = i === 3 ? '#fff3d6' : '#fffdf8';
          ctx.fill();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = INK;
          ctx.stroke();

          // Subtle wooden center seam like a vintage flip-clock
          ctx.beginPath();
          ctx.moveTo(bx + 3, cellY + cellH * 0.44);
          ctx.lineTo(bx + cellW - 3, cellY + cellH * 0.44);
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(42, 23, 16, 0.12)';
          ctx.stroke();

          // Digit value
          ctx.font = `900 ${digitSize}px "Trebuchet MS", "Arial Rounded MT Bold", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = i === 3 ? '#c92a2a' : INK;
          ctx.fillText(units[i].val, bx + cellW * 0.5, cellY + cellH * 0.44);

          // Unit label
          ctx.font = `900 ${labelSize}px system-ui, sans-serif`;
          ctx.fillStyle = '#7a4b2a';
          ctx.fillText(units[i].label, bx + cellW * 0.5, cellY + cellH * 0.82);

          // Cute colon dots between tiles
          if (i < 3) {
            const dotX = bx + cellW + cellGap * 0.5;
            const pulse = 0.72 + 0.28 * Math.sin(time * 4);
            ctx.fillStyle = `rgba(180, 32, 32, ${pulse})`;
            ctx.beginPath();
            ctx.arc(dotX, cellY + cellH * 0.34, Math.max(2, cellGap * 0.2), 0, Math.PI * 2);
            ctx.arc(dotX, cellY + cellH * 0.58, Math.max(2, cellGap * 0.2), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Bottom sweet / dark-comedy subtitle
      const subSize = Math.max(10.5, Math.min(15, fh * 0.12));
      ctx.font = `800 italic ${subSize}px "Trebuchet MS", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rankIndex >= 3 ? '#a6111e' : '#5e3a20';
      ctx.fillText(subtitle, cx, fy + fh * 0.87);

      // Subtle glossy clock glass highlight sheen
      ctx.save();
      roundRectPath(ctx, fx, fy, fw, fh, Math.max(8, r - 8));
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(fx - 10, fy + fh * 0.35);
      ctx.lineTo(fx + fw * 0.42, fy - 10);
      ctx.lineTo(fx + fw * 0.54, fy - 10);
      ctx.lineTo(fx - 10, fy + fh * 0.52);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
      ctx.restore();

      // STICKY BLOOD SPLATTERS & OOZING DRIPS LAYER ON TOP OF THE CLOCK!
      if (bloodW > 0 && bloodH > 0) {
        ctx.drawImage(bloodCanvas, x, y, w, h);
      }

      // Decorative holly sprigs perched on top corners of the wooden frame
      const hollyScale = Math.max(0.68, Math.min(1.15, w / 380));
      drawHollySprig(ctx, x + 16, y + 6, hollyScale, false);
      drawHollySprig(ctx, x + w - 16, y + 6, hollyScale, true);

      // Little brass corner bolts
      const boltInset = 7;
      [[x + boltInset, y + h - boltInset], [x + w - boltInset, y + h - boltInset]].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e9bd4e';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.stroke();
      });

      ctx.restore();
    }
  };

  CR.Countdown = Countdown;
})();
