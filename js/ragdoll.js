// 2D Verlet Ragdoll Physics, Dismemberment, Expressive Elf AI & Hand-Drawn Cartoon Renderer
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const INK = '#2a1710';
  const GRAVITY = 1280;

  const ELF_NAMES = [
    'Pip', 'Jingles', 'Nutmeg', 'Tinsel', 'Bramble', 'Sprout', 'Clover',
    'Figgy', 'Twinkle', 'Mistle', 'Cinnamon', 'Buttons', 'Pudding', 'Crumb',
    'Peppermint', 'Gingersnap', 'Snowdrop', 'Bells', 'Cookie', 'Waffles'
  ];

  const PALETTES = [
    { tunic: '#2b8a3e', hat: '#d92626', stripe: '#fff6e5', shoe: '#2b8a3e' },
    { tunic: '#d92626', hat: '#2b8a3e', stripe: '#ffd43b', shoe: '#b51220' },
    { tunic: '#1e8875', hat: '#e03131', stripe: '#fff6e5', shoe: '#146355' },
    { tunic: '#862e9c', hat: '#2b8a3e', stripe: '#ffe066', shoe: '#672178' },
    { tunic: '#c92a2a', hat: '#1971c2', stripe: '#fff6e5', shoe: '#1864ab' },
    { tunic: '#37b24d', hat: '#e8590c', stripe: '#fff6e5', shoe: '#2b8a3e' }
  ];

  const SKIN_TONES = ['#ffd8be', '#f7c6a3', '#e8af84', '#c98b62', '#ffdfc8'];

  const WHOLESOME_QUIPS = [
    'Ho ho ho!', 'Almost Christmas!', 'So cozy!', 'More glitter!',
    'Tra la la~', 'Nice list!', 'Wrapping gifts!', 'Jingle bells!',
    'Hot cocoa soon!', 'Best job ever!', 'Merry vibes!', 'Shiny ribbon!'
  ];

  const ARRIVAL_QUIPS = [
    'Morning gang!', 'Fresh cocoa!', 'Hey everyone!', 'Ready to wrap!',
    'Delivery time!', 'What a nice day—', 'Hi Timmy!—'
  ];

  const GRAB_QUIPS = [
    'EEP!!', 'WHOA!!', 'Put me down!', 'NOT THE FACE!',
    'I HAVE A FAMILY!', 'HR VIOLATION!', 'MY HAT!!', 'HEEEELP!!',
    'I\'M TICKLISH!', 'WRONG ELF!'
  ];

  const PANIC_QUIPS = [
    'TIMMY!! NOOO!!', 'CALL SANTA!!', 'OH DEAR GOD!', 'I QUIT!!',
    'UNIONIZE NOW!', 'MY SPLEEN!', 'NOT THE CLOCK!', 'SAFETY INSPECTOR!!',
    'MRS. CLAUS!!', 'WHY?! WHY?!', 'TOO NAUGHTY!', 'RUN AWAY!!'
  ];

  const FIRE_QUIPS = [
    'HOT! HOT! HOT!', 'I\'M TOASTY!', 'MY TUNICS!', 'STOP DROP ROLL!', 'ROASTED!!'
  ];

  const LIMB_LOSS_QUIPS = [
    'MY ARM!!', 'I NEEDED THAT!', 'TIS A SCRATCH!', 'NOT MY HAND!', 'WHOOPS!'
  ];

  let nextElfId = 1;
  const elves = [];
  const gibs = []; // Detached tumbling body parts (still grabbable & collidable!)

  const MAX_LIVE_ELVES = 9;
  const MAX_TOTAL_ELVES = 13;
  const MAX_GIBS = 26;

  let spawnTimer = 3.5;

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function makeNode(x, y, r, mass, name) {
    return {
      x, y,
      ox: x, oy: y,
      r,
      mass,
      invMass: 1 / mass,
      name,
      pinned: false,
      pinX: 0,
      pinY: 0,
      grabbedBy: null, // pointerId
      impaled: false,
      impaleSpike: null
    };
  }

  function createElf(x, y, opts) {
    const o = opts || {};
    const s = CR.Workshop ? CR.Workshop.layout.elfScale : 1;
    const pal = pick(PALETTES);
    const skin = pick(SKIN_TONES);
    const name = pick(ELF_NAMES);

    // Build articulated ragdoll centered around (x, y)
    const pelvis = makeNode(x, y, 11 * s, 1.4, 'pelvis');
    const chest = makeNode(x, y - 19 * s, 12.5 * s, 1.5, 'chest');
    const head = makeNode(x, y - 41 * s, 15.5 * s, 1.15, 'head');
    const hatTip = makeNode(x + 14 * s, y - 64 * s, 5 * s, 0.22, 'hatTip');
    const lHand = makeNode(x - 18 * s, y - 10 * s, 6.5 * s, 0.5, 'lHand');
    const rHand = makeNode(x + 18 * s, y - 10 * s, 6.5 * s, 0.5, 'rHand');
    const lFoot = makeNode(x - 9 * s, y + 23 * s, 7.5 * s, 0.7, 'lFoot');
    const rFoot = makeNode(x + 9 * s, y + 23 * s, 7.5 * s, 0.7, 'rFoot');

    const nodes = [head, hatTip, chest, pelvis, lHand, rHand, lFoot, rFoot];

    // Structural joints (can detach cleanly for dismemberment!)
    const joints = {
      hat:   { a: 0, b: 1, len: 25 * s, stiff: 0.45, intact: true },
      neck:  { a: 0, b: 2, len: 22 * s, stiff: 0.96, intact: true },
      spine: { a: 2, b: 3, len: 19 * s, stiff: 0.96, intact: true },
      lArm:  { a: 2, b: 4, len: 22 * s, stiff: 0.88, intact: true },
      rArm:  { a: 2, b: 5, len: 22 * s, stiff: 0.88, intact: true },
      lLeg:  { a: 3, b: 6, len: 23 * s, stiff: 0.90, intact: true },
      rLeg:  { a: 3, b: 7, len: 23 * s, stiff: 0.90, intact: true }
    };

    const elf = {
      id: nextElfId++,
      name,
      scale: s,
      pal,
      skin,
      pitch: 0.86 + Math.random() * 0.4,
      nodes,
      joints,
      hp: 100,
      maxHp: 100,
      dead: false,
      deadTime: 0,
      fadeAlpha: 1,
      facing: Math.random() < 0.5 ? -1 : 1,
      walkPhase: Math.random() * Math.PI * 2,
      walkSpeed: (62 + Math.random() * 34) * s,
      state: o.entering ? 'entering' : 'walking', // entering, walking, panicking, ragdoll, burning, charred, dead
      stateTimer: o.entering ? 0.85 : (1.5 + Math.random() * 3),
      targetX: x,
      // Props carried wholesomely
      carrying: Math.random() < 0.55 ? (Math.random() < 0.65 ? 'gift' : 'hammer') : null,
      giftColor: pick(['#e03131', '#1971c2', '#f59f00', '#9c36b5', '#2b8a3e']),
      // Expressions & speech
      quip: o.quip || '',
      quipTimer: o.quip ? 1.8 : 0,
      blinkTimer: 1.5 + Math.random() * 3,
      hurtFlash: 0,
      dizzyTimer: 0,
      burnTimer: 0,
      charTimer: 0,
      bleedTimer: 0,
      airborneTime: 0,
      lastHitTime: 0,
      lastThrownTime: 0,
      thrownByPlayer: false,
      smearTimer: 0,
      wishboneStrain: 0,
      hasHat: true,
      shockedExclaim: 0, // "!" over head when first witnessing murder
      wavingAtCursor: false,
      hitCooldowns: {}
    };

    // Initial walk target
    pickNewWalkTarget(elf);
    if (o.entering && CR.Workshop) {
      CR.Workshop.openDoor();
      if (CR.Audio) CR.Audio.doorJingle();
      elf.quip = pick(ARRIVAL_QUIPS);
      elf.quipTimer = 1.9;
    }

    elves.push(elf);

    // Cap old dead bodies cleanly
    trimBodies();
    return elf;
  }

  function trimBodies() {
    while (elves.length > MAX_TOTAL_ELVES) {
      const deadIdx = elves.findIndex(e => e.dead);
      if (deadIdx >= 0) elves.splice(deadIdx, 1);
      else break;
    }
    while (gibs.length > MAX_GIBS) {
      gibs.shift();
    }
  }

  function pickNewWalkTarget(elf) {
    const L = CR.Workshop ? CR.Workshop.layout : { w: 1000, fireplace: { x: 20, w: 150 }, workbench: { x: 800 } };
    const safeLeft = L.fireplace.x + L.fireplace.w + 26 * elf.scale;
    const safeRight = L.workbench.x - 28 * elf.scale;
    if (safeRight <= safeLeft + 16) {
      elf.targetX = (safeLeft + safeRight) * 0.5;
    } else {
      elf.targetX = safeLeft + Math.random() * (safeRight - safeLeft);
    }
    elf.facing = elf.targetX >= elf.nodes[3].x ? 1 : -1;
  }

  function say(elf, text, dur) {
    if (elf.dead && elf.state !== 'charred') return;
    elf.quip = text;
    elf.quipTimer = dur || 1.7;
  }

  function isGrabbed(elf) {
    for (let i = 0; i < elf.nodes.length; i++) {
      if (elf.nodes[i].grabbedBy !== null) return true;
    }
    return false;
  }

  function countGrabPointers(elf) {
    const ids = [];
    for (let i = 0; i < elf.nodes.length; i++) {
      const g = elf.nodes[i].grabbedBy;
      if (g !== null && !ids.includes(g)) ids.push(g);
    }
    return ids;
  }

  function isImpaled(elf) {
    for (let i = 0; i < elf.nodes.length; i++) {
      if (elf.nodes[i].impaled) return true;
    }
    return false;
  }

  function releaseAllImpales() {
    for (let i = 0; i < elves.length; i++) {
      const e = elves[i];
      for (let j = 0; j < e.nodes.length; j++) {
        if (e.nodes[j].impaled) {
          e.nodes[j].impaled = false;
          e.nodes[j].impaleSpike = null;
          e.nodes[j].pinned = false;
        }
      }
    }
  }

  // Trigger room-wide panic when an elf is harmed in front of others!
  function alertWitnesses(victim, x, y) {
    for (let i = 0; i < elves.length; i++) {
      const e = elves[i];
      if (e === victim || e.dead || e.state === 'burning' || isGrabbed(e)) continue;
      if (e.state === 'walking' || e.state === 'entering') {
        e.state = 'panicking';
        e.stateTimer = 4 + Math.random() * 4;
        e.carrying = null;
        e.shockedExclaim = 0.85;
        e.facing = e.nodes[2].x < x ? -1 : 1;
        if (Math.random() < 0.72) {
          say(e, pick(PANIC_QUIPS), 2.0);
        }
      }
    }
  }

  // Spawn an independent tumbling gib body part (still grabbable & bloody!)
  function spawnGib(kind, x, y, vx, vy, elf) {
    const s = elf.scale;
    const r = kind === 'head' ? 14 * s : (kind === 'lower' ? 13 * s : 8 * s);
    gibs.push({
      kind, // 'head', 'lArm', 'rArm', 'lLeg', 'rLeg', 'lower', 'hat'
      x, y,
      ox: x - vx * 0.016,
      oy: y - vy * 0.016,
      r,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 18,
      scale: s,
      pal: elf.pal,
      skin: elf.skin,
      bleedTimer: kind === 'hat' ? 0 : 2.6,
      life: 32,
      grabbedBy: null
    });
    trimBodies();
  }

  // Cleanly detach a joint (dismemberment!)
  function severJoint(elf, jointKey, cause, impactVx, impactVy) {
    const j = elf.joints[jointKey];
    if (!j || !j.intact) return false;
    j.intact = false;

    const a = elf.nodes[j.a];
    const b = elf.nodes[j.b];
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const vx = (impactVx || (Math.random() - 0.5) * 320);
    const vy = (impactVy || -240 - Math.random() * 180);

    // Release grab on severed detached end cleanly if needed
    if (jointKey === 'neck') {
      elf.joints.hat.intact = false;
      a.grabbedBy = null;
      spawnGib('head', a.x, a.y, vx * 1.15, vy - 120, elf);
      if (elf.hasHat) {
        elf.hasHat = false;
        spawnGib('hat', elf.nodes[1].x, elf.nodes[1].y, vx * 0.6, vy - 200, elf);
      }
    } else if (jointKey === 'lArm' || jointKey === 'rArm' || jointKey === 'lLeg' || jointKey === 'rLeg') {
      b.grabbedBy = null;
      spawnGib(jointKey, b.x, b.y, vx, vy, elf);
    } else if (jointKey === 'spine') {
      elf.joints.lLeg.intact = false;
      elf.joints.rLeg.intact = false;
      b.grabbedBy = null;
      spawnGib('lower', b.x, b.y, vx * 0.9, vy - 80, elf);
    }

    elf.bleedTimer = Math.max(elf.bleedTimer, 4.5);
    elf.carrying = null;

    // Massive cartoon blood burst + bone crunch + hit-stop!
    if (CR.Gore) {
      CR.Gore.stampSplat(mx, my, 24 * elf.scale, vx, vy, true);
      CR.Gore.sprayBlood(mx, my, 22, vx, vy, 1.25);
      CR.Gore.burstFestiveBits(mx, my, 12, true);
      CR.Gore.addImpactFlash(mx, my, 42 * elf.scale, '#fff3bf');
    }
    if (CR.Audio) CR.Audio.boneCrunch();
    if (CR.Main) {
      CR.Main.triggerHitStop(0.055);
      CR.Main.addShake(11, vx, vy);
    }

    const fatal = (jointKey === 'neck' || jointKey === 'spine');
    if (fatal) {
      const label = cause === 'wishbone'
        ? 'WISHBONE!'
        : (jointKey === 'neck' ? 'HEADSHOT!' : 'BISECTED!');
      killElf(elf, label, mx, my, jointKey === 'neck' ? 280 : 320);
    } else {
      say(elf, pick(LIMB_LOSS_QUIPS), 1.8);
      if (CR.Audio) CR.Audio.elfScream(elf.pitch, 1.0);
      damageElf(elf, 42, cause || 'LIMB RIP!', mx, my, 140);
    }
    return true;
  }

  function damageElf(elf, amount, trickLabel, x, y, bonusPts) {
    if (elf.dead) {
      // Overkill corpse abuse still splatters & gives tiny dopamine pops!
      if (amount > 22 && CR.Gore) {
        CR.Gore.sprayBlood(x, y, 8, (Math.random() - 0.5) * 200, -180, 0.8);
        CR.Gore.stampSplat(x, y, 13 * elf.scale, 0, 0, true);
      }
      return;
    }

    elf.hp -= amount;
    elf.hurtFlash = 0.22;
    elf.dizzyTimer = Math.max(elf.dizzyTimer, 1.4);
    elf.bleedTimer = Math.max(elf.bleedTimer, 3.0);
    elf.carrying = null;
    if (elf.state === 'walking' || elf.state === 'entering') {
      elf.state = 'ragdoll';
    }

    // Knock hat off on hard hits!
    if (elf.hasHat && amount >= 28 && Math.random() < 0.45) {
      elf.hasHat = false;
      elf.joints.hat.intact = false;
      spawnGib('hat', elf.nodes[1].x, elf.nodes[1].y, (Math.random() - 0.5) * 260, -240, elf);
    }

    alertWitnesses(elf, x, y);

    if (CR.Gamification) {
      CR.Gamification.onElfInjured(elf, x, y, trickLabel, bonusPts || Math.round(amount * 2));
    }

    if (elf.hp <= 0) {
      killElf(elf, trickLabel || 'WALL SPLAT!', x, y, bonusPts || 180);
    }
  }

  function killElf(elf, trickLabel, x, y, pts) {
    if (elf.dead) return;
    elf.dead = true;
    elf.hp = 0;
    elf.state = elf.state === 'charred' ? 'charred' : 'dead';
    elf.deadTime = 0;
    elf.bleedTimer = Math.max(elf.bleedTimer, 3.5);
    elf.carrying = null;
    elf.quip = '';
    elf.quipTimer = 0;

    alertWitnesses(elf, x, y);

    if (CR.Gore) {
      CR.Gore.burstFestiveBits(x, y, 14, true);
      CR.Gore.addPopup(x, y - 22, trickLabel, {
        color: '#ff6b6b',
        size: 26
      });
    }
    if (CR.Gamification) {
      CR.Gamification.onElfKilled(elf, x, y, trickLabel, pts || 200);
    }
  }

  function igniteElf(elf) {
    if (elf.state === 'burning' || elf.state === 'charred') return;
    elf.state = 'burning';
    elf.burnTimer = 2.0 + Math.random() * 0.6;
    elf.carrying = null;
    say(elf, pick(FIRE_QUIPS), 2.1);
    if (CR.Audio) {
      CR.Audio.fireIgnite();
      CR.Audio.elfScream(elf.pitch * 1.15, 1.0);
    }
    const c = elf.nodes[2];
    if (CR.Gore) {
      CR.Gore.emitFire(c.x, c.y, 12);
      CR.Gore.addPopup(c.x, c.y - 30, 'TOASTY!', { color: '#ffa94d', size: 28 });
    }
    if (CR.Gamification) {
      CR.Gamification.onElfInjured(elf, c.x, c.y, 'TOASTY!', 160);
    }
    // Kick elf out of fireplace so they sprint around hilariously on fire!
    for (let i = 0; i < elf.nodes.length; i++) {
      elf.nodes[i].ox -= 5.5;
      elf.nodes[i].oy += 5.5;
    }
    alertWitnesses(elf, c.x, c.y);
  }

  // Apply radial explosion blast (from Present Bomb or Anvil shockwave!)
  function applyExplosion(x, y, radius, power, label) {
    let hitCount = 0;
    for (let i = 0; i < elves.length; i++) {
      const elf = elves[i];
      const chest = elf.nodes[2];
      const dx = chest.x - x;
      const dy = chest.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;

      hitCount++;
      const falloff = 1 - dist / radius;
      const nx = dist > 1 ? dx / dist : (Math.random() - 0.5);
      const ny = dist > 1 ? dy / dist : -1;
      const impulse = power * (0.45 + 0.55 * falloff);

      for (let k = 0; k < elf.nodes.length; k++) {
        const n = elf.nodes[k];
        if (n.impaled) {
          n.impaled = false;
          n.pinned = false;
        }
        n.ox -= nx * impulse * 0.016;
        n.oy -= (ny * impulse - 340 * falloff) * 0.016;
      }

      elf.state = 'ragdoll';
      elf.thrownByPlayer = true;
      elf.lastThrownTime = performance.now();

      if (falloff > 0.42) {
        const limbKeys = ['lArm', 'rArm', 'lLeg', 'rLeg', 'neck', 'spine'];
        const pickKey = limbKeys[Math.floor(Math.random() * limbKeys.length)];
        severJoint(elf, pickKey, label, nx * 620, ny * 620 - 200);
      }
      damageElf(elf, 65 + 70 * falloff, label || 'FESTIVE BLAST!', chest.x, chest.y, 240);
    }
    return hitCount;
  }

  // ---------------- Physics Integration & Constraint Solver ----------------

  function stepNode(n, dt, drag) {
    if (n.pinned || n.impaled) {
      n.x = n.pinX;
      n.y = n.pinY;
      n.ox = n.x;
      n.oy = n.y;
      return;
    }
    const vx = (n.x - n.ox) * drag;
    const vy = (n.y - n.oy) * drag;
    n.ox = n.x;
    n.oy = n.y;
    n.x += vx;
    n.y += vy + GRAVITY * dt * dt;
  }

  function solveDistance(a, b, targetLen, stiff) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const diff = (dist - targetLen) / dist;
    const wA = (a.pinned || a.impaled) ? 0 : a.invMass;
    const wB = (b.pinned || b.impaled) ? 0 : b.invMass;
    const sum = wA + wB;
    if (sum <= 0) return dist;

    const corr = diff * stiff;
    const cx = dx * corr;
    const cy = dy * corr;
    a.x += cx * (wA / sum);
    a.y += cy * (wA / sum);
    b.x -= cx * (wB / sum);
    b.y -= cy * (wB / sum);
    return dist;
  }

  function solveMinDistance(a, b, minLen, stiff) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    if (dist >= minLen) return;
    const diff = (dist - minLen) / dist;
    const wA = (a.pinned || a.impaled) ? 0 : a.invMass;
    const wB = (b.pinned || b.impaled) ? 0 : b.invMass;
    const sum = wA + wB;
    if (sum <= 0) return;
    const corr = diff * stiff;
    a.x += dx * corr * (wA / sum);
    a.y += dy * corr * (wA / sum);
    b.x -= dx * corr * (wB / sum);
    b.y -= dy * corr * (wB / sum);
  }

  function handleSurfaceImpact(elf, n, vx, vy, surface) {
    const speed = Math.hypot(vx, vy);
    const now = performance.now();
    if (speed < 420) return;
    if (now - elf.lastHitTime < 140) return;

    const L = CR.Workshop.layout;
    elf.lastHitTime = now;

    // Check if impact is on/near the Countdown Clock!
    const nearClock = CR.Countdown && CR.Countdown.containsPoint(n.x, n.y, 38);
    const isAirJuggle = elf.airborneTime > 0.35 && elf.thrownByPlayer && surface !== 'floor';

    const dmg = Math.min(110, (speed - 360) * 0.125);
    const force = Math.min(1.5, speed / 750);

    if (CR.Audio) CR.Audio.splat(force);
    if (CR.Gore) {
      const splatR = Math.min(34, (11 + speed * 0.018) * elf.scale);
      const hitClock = CR.Gore.stampSplat(n.x, n.y, splatR, vx, vy, true);
      CR.Gore.sprayBlood(n.x, n.y, Math.min(22, Math.floor(speed / 55)), -vx * 0.4, -vy * 0.4, force * 0.9);
      CR.Gore.addImpactFlash(n.x, n.y, Math.min(48, 22 + speed * 0.025), '#fff3bf');

      if (hitClock || nearClock) {
        CR.Countdown.impact(n.x, n.y, force);
      }
    }

    if (CR.Workshop) CR.Workshop.impulseLights((vx > 0 ? 1 : -1) * force * 0.8);
    if (CR.Main) {
      if (speed > 760) CR.Main.triggerHitStop(0.036);
      CR.Main.addShake(Math.min(14, force * 8.5), vx, vy);
    }

    if (!elf.dead && speed > 520 && CR.Audio) {
      CR.Audio.elfScream(elf.pitch, force);
    }

    // Extreme-velocity impacts can snap heads/limbs clean off!
    if (speed > 1020 && !elf.dead) {
      if (n.name === 'head' && elf.joints.neck.intact) {
        severJoint(elf, 'neck', 'WALL SPLAT!', -vx * 0.3, -vy * 0.3);
        return;
      } else if (Math.random() < 0.45) {
        const intactLimbs = ['lArm', 'rArm', 'lLeg', 'rLeg'].filter(k => elf.joints[k].intact);
        if (intactLimbs.length) {
          severJoint(elf, pick(intactLimbs), 'CRUNCH!', -vx * 0.25, -vy * 0.25);
        }
      }
    }

    const label = nearClock
      ? 'CLOCK SMEAR!'
      : (isAirJuggle ? 'AIR SLAM!' : (surface === 'ceiling' ? 'CEILING BONK!' : (surface === 'floor' ? 'FLOOR SLAM!' : 'WALL SPLAT!')));

    const bonus = nearClock ? 220 : Math.round(90 + speed * 0.14);
    if (CR.Gore && speed > 560) {
      const words = nearClock ? ['CLOCK SPLAT!', 'SPLAT!'] : ['SPLAT!', 'WHACK!', 'CRUNCH!', 'BONK!'];
      CR.Gore.addPopup(n.x, n.y - 16, pick(words), { color: '#ffe066', size: 22 + Math.min(10, force * 6) });
    }
    damageElf(elf, dmg, label, n.x, n.y, bonus);
  }

  function updateElfAI(elf, dt) {
    const L = CR.Workshop.layout;
    const s = elf.scale;
    const chest = elf.nodes[2];
    const pelvis = elf.nodes[3];
    const head = elf.nodes[0];
    const lHand = elf.nodes[4];
    const rHand = elf.nodes[5];
    const lFoot = elf.nodes[6];
    const rFoot = elf.nodes[7];

    // Burning elf runs wildly screaming in flames!
    if (elf.state === 'burning') {
      elf.burnTimer -= dt;
      if (Math.random() < 0.45 && CR.Gore) {
        CR.Gore.emitFire(chest.x, chest.y - 6 * s, 2);
      }
      if (!isGrabbed(elf) && pelvis.y > L.floorY - 46 * s) {
        const runSpd = elf.walkSpeed * 2.7;
        elf.walkPhase += dt * 22;
        if (pelvis.x < L.fireplace.x + L.fireplace.w + 26) elf.facing = 1;
        if (pelvis.x > L.workbench.x - 36) elf.facing = -1;
        const dx = elf.facing * runSpd * dt;
        pelvis.x += dx;
        chest.x += dx * 0.95;
        // Stand upright & wave flaming arms wildly
        chest.y += ((pelvis.y - 19 * s) - chest.y) * Math.min(1, dt * 10);
        head.y += ((chest.y - 22 * s) - head.y) * Math.min(1, dt * 10);
        lHand.y += ((chest.y - 24 * s + Math.sin(elf.walkPhase) * 8) - lHand.y) * 0.25;
        rHand.y += ((chest.y - 24 * s - Math.sin(elf.walkPhase) * 8) - rHand.y) * 0.25;
      }

      if (elf.burnTimer <= 0) {
        // Turn crispy charred black with huge cartoon blinking white eyes for 0.6s!
        elf.state = 'charred';
        elf.charTimer = 0.65;
        elf.quip = '*cough*';
        elf.quipTimer = 0.6;
        if (CR.Gore) {
          CR.Gore.emitFire(chest.x, chest.y, 14);
          CR.Gore.addPopup(chest.x, chest.y - 32, 'EXTRA CRISPY!', { color: '#ffd43b', size: 25 });
        }
        killElf(elf, 'ROASTED CHESTNUT!', chest.x, chest.y, 260);
      }
      return;
    }

    if (elf.dead || isGrabbed(elf) || isImpaled(elf)) return;

    // If flung or airborne, stay in full ragdoll until settled on floor!
    const speed = Math.hypot(chest.x - chest.ox, chest.y - chest.oy) / Math.max(0.008, dt);
    const onFloor = (lFoot.y >= L.floorY - 14 * s || rFoot.y >= L.floorY - 14 * s || pelvis.y >= L.floorY - 34 * s);

    if (!onFloor) {
      elf.airborneTime += dt;
      elf.state = 'ragdoll';
      return;
    }

    if (elf.state === 'ragdoll') {
      if (speed < 90 && elf.dizzyTimer <= 0.3 && elf.joints.spine.intact && elf.joints.neck.intact) {
        // Recover upright! If carnage has started, panic; otherwise keep walking!
        const hasCarnage = CR.Gamification && CR.Gamification.isRevealed();
        elf.state = hasCarnage ? 'panicking' : 'walking';
        elf.stateTimer = 2.5 + Math.random() * 2.5;
        pickNewWalkTarget(elf);
      }
      return;
    }

    elf.airborneTime = 0;

    // Entering through the door!
    if (elf.state === 'entering') {
      elf.stateTimer -= dt;
      if (elf.stateTimer <= 0) {
        const hasCarnage = CR.Gamification && CR.Gamification.isRevealed();
        if (hasCarnage) {
          // Hilarious comedic double-take upon seeing the slaughterhouse!
          elf.state = 'panicking';
          elf.stateTimer = 5 + Math.random() * 3;
          elf.carrying = null;
          elf.shockedExclaim = 1.0;
          say(elf, pick(['AAAAAH!!', 'WHAT HAPPENED?!', 'TIMMY?!', 'NOPE NOPE NOPE!', 'WRONG DOOR!!']), 2.2);
          if (CR.Audio) CR.Audio.elfScream(elf.pitch, 0.7);
        } else {
          elf.state = 'walking';
          elf.stateTimer = 2 + Math.random() * 3;
        }
      }
    }

    // Active upright procedural walking / panicking cycle driving Verlet nodes smoothly!
    const isPanic = elf.state === 'panicking';
    const hasLegs = elf.joints.lLeg.intact && elf.joints.rLeg.intact;
    const spd = elf.walkSpeed * (isPanic ? 2.15 : 1.0) * (hasLegs ? 1 : 0.45);

    const distToTarget = elf.targetX - pelvis.x;
    if (Math.abs(distToTarget) < 22 || elf.stateTimer <= 0) {
      pickNewWalkTarget(elf);
      elf.stateTimer = isPanic ? (1.2 + Math.random() * 1.8) : (2.4 + Math.random() * 3.5);
      // Occasional wholesome speech bubble
      if (!isPanic && elf.quipTimer <= 0 && Math.random() < 0.35) {
        say(elf, pick(WHOLESOME_QUIPS), 2.1);
      } else if (isPanic && elf.quipTimer <= 0 && Math.random() < 0.3) {
        say(elf, pick(PANIC_QUIPS), 1.8);
      }
    }
    elf.stateTimer -= dt;
    elf.facing = distToTarget >= 0 ? 1 : -1;

    // Avoid walking straight into the fireplace or saw when calm
    const safeMinX = L.fireplace.x + L.fireplace.w + 24 * s;
    const safeMaxX = Math.max(safeMinX + 10, L.workbench.x - 26 * s);
    if (pelvis.x < safeMinX) {
      elf.facing = 1;
      if (!isPanic) pelvis.x = safeMinX;
    }
    if (pelvis.x > safeMaxX) {
      elf.facing = -1;
      if (!isPanic) pelvis.x = safeMaxX;
    }

    elf.walkPhase += dt * (isPanic ? 17 : 8.5);
    const bob = Math.abs(Math.sin(elf.walkPhase)) * 5 * s;

    const targetPelvisY = L.floorY - 24 * s - bob;
    const stepDx = elf.facing * spd * dt;

    // Softly steer pelvis, chest, head upright
    pelvis.x += stepDx;
    pelvis.y += (targetPelvisY - pelvis.y) * Math.min(1, dt * 14);
    pelvis.ox = pelvis.x - stepDx * 0.5;
    pelvis.oy = pelvis.y;

    if (elf.joints.spine.intact) {
      const lean = elf.facing * (isPanic ? 5 : 2) * s;
      chest.x += ((pelvis.x + lean) - chest.x) * Math.min(1, dt * 14);
      chest.y += ((pelvis.y - 19 * s) - chest.y) * Math.min(1, dt * 16);
      chest.ox = chest.x - stepDx * 0.5;
      chest.oy = chest.y;
    }

    if (elf.joints.neck.intact) {
      const headBob = Math.sin(elf.walkPhase * 2) * 1.8 * s;
      head.x += ((chest.x + elf.facing * 1.5 * s) - head.x) * Math.min(1, dt * 15);
      head.y += ((chest.y - 22 * s + headBob) - head.y) * Math.min(1, dt * 16);
      head.ox = head.x - stepDx * 0.4;
      head.oy = head.y;
    }

    // Waddling feet
    const stride = (isPanic ? 14 : 9) * s;
    const lift = (isPanic ? 10 : 6) * s;
    if (elf.joints.lLeg.intact) {
      const lx = pelvis.x + Math.sin(elf.walkPhase) * stride;
      const ly = L.floorY - 6 * s - Math.max(0, Math.cos(elf.walkPhase)) * lift;
      lFoot.x += (lx - lFoot.x) * Math.min(1, dt * 16);
      lFoot.y += (ly - lFoot.y) * Math.min(1, dt * 16);
    }
    if (elf.joints.rLeg.intact) {
      const rx = pelvis.x - Math.sin(elf.walkPhase) * stride;
      const ry = L.floorY - 6 * s - Math.max(0, -Math.cos(elf.walkPhase)) * lift;
      rFoot.x += (rx - rFoot.x) * Math.min(1, dt * 16);
      rFoot.y += (ry - rFoot.y) * Math.min(1, dt * 16);
    }

    // Arms: carry gift wholesomely, wave up at hovered cursor, or flail overhead in panic!
    if (elf.joints.lArm.intact && elf.joints.rArm.intact) {
      if (isPanic) {
        lHand.x += ((chest.x - 16 * s) - lHand.x) * 0.24;
        lHand.y += ((chest.y - 20 * s + Math.sin(elf.walkPhase * 1.3) * 8 * s) - lHand.y) * 0.24;
        rHand.x += ((chest.x + 16 * s) - rHand.x) * 0.24;
        rHand.y += ((chest.y - 20 * s - Math.sin(elf.walkPhase * 1.3) * 8 * s) - rHand.y) * 0.24;
      } else if (elf.wavingAtCursor) {
        rHand.x += ((chest.x + elf.facing * 18 * s + Math.sin(elf.walkPhase * 2.5) * 6 * s) - rHand.x) * 0.3;
        rHand.y += ((chest.y - 22 * s) - rHand.y) * 0.3;
        lHand.x += ((chest.x - elf.facing * 14 * s) - lHand.x) * 0.2;
        lHand.y += ((chest.y + 4 * s) - lHand.y) * 0.2;
      } else if (elf.carrying === 'gift') {
        const fx = chest.x + elf.facing * 15 * s;
        lHand.x += ((fx - 4 * s) - lHand.x) * 0.25;
        rHand.x += ((fx + 4 * s) - rHand.x) * 0.25;
        lHand.y += ((chest.y + 1 * s) - lHand.y) * 0.25;
        rHand.y += ((chest.y + 1 * s) - rHand.y) * 0.25;
      } else {
        const swing = Math.sin(elf.walkPhase) * 10 * s;
        lHand.x += ((chest.x - 12 * s + swing) - lHand.x) * 0.2;
        rHand.x += ((chest.x + 12 * s - swing) - rHand.x) * 0.2;
        lHand.y += ((chest.y + 9 * s) - lHand.y) * 0.2;
        rHand.y += ((chest.y + 9 * s) - rHand.y) * 0.2;
      }
    }
  }

  function update(dt, pointers, hoverPos) {
    const L = CR.Workshop.layout;

    // Periodic arrival of blissfully unaware fresh elves through the workshop door!
    const liveCount = elves.filter(e => !e.dead).length;
    spawnTimer -= dt;
    const desiredMin = (CR.Gamification && CR.Gamification.isRevealed()) ? 5 : 4;
    if ((spawnTimer <= 0 && liveCount < MAX_LIVE_ELVES) || liveCount < 2) {
      spawnTimer = liveCount < desiredMin ? (2.2 + Math.random() * 1.4) : (4.8 + Math.random() * 2.6);
      createElf(L.door.spawnX, L.door.spawnY, { entering: true });
    }

    // Update each elf
    for (let i = elves.length - 1; i >= 0; i--) {
      const elf = elves[i];
      if (elf.quipTimer > 0) elf.quipTimer = Math.max(0, elf.quipTimer - dt);
      if (elf.hurtFlash > 0) elf.hurtFlash = Math.max(0, elf.hurtFlash - dt);
      if (elf.dizzyTimer > 0) elf.dizzyTimer = Math.max(0, elf.dizzyTimer - dt);
      if (elf.shockedExclaim > 0) elf.shockedExclaim = Math.max(0, elf.shockedExclaim - dt);
      if (elf.charTimer > 0) elf.charTimer = Math.max(0, elf.charTimer - dt);

      elf.blinkTimer -= dt;
      if (elf.blinkTimer <= -0.14) elf.blinkTimer = 2.2 + Math.random() * 3.5;

      // Cute wholesome cursor wave in innocent mode!
      elf.wavingAtCursor = false;
      if (hoverPos && !elf.dead && elf.state === 'walking' && !(CR.Gamification && CR.Gamification.isRevealed())) {
        const d = Math.hypot(hoverPos.x - elf.nodes[0].x, hoverPos.y - elf.nodes[0].y);
        if (d < 92 * elf.scale) {
          elf.wavingAtCursor = true;
          elf.facing = hoverPos.x >= elf.nodes[0].x ? 1 : -1;
          if (elf.quipTimer <= 0 && Math.random() < 0.04) {
            say(elf, pick(['Hi there!', 'Hello!', 'Need a toy?', 'Merry Christmas!']), 1.6);
          }
        }
      }

      // Fade out very old dead bodies smoothly so room stays crisp at 60fps
      if (elf.dead) {
        elf.deadTime += dt;
        if (elf.deadTime > 26 && !isGrabbed(elf)) {
          elf.fadeAlpha -= dt * 0.4;
          if (elf.fadeAlpha <= 0) {
            elves.splice(i, 1);
            continue;
          }
        }
      }

      // Bleeding emitter from open wounds/stumps!
      if (elf.bleedTimer > 0) {
        elf.bleedTimer = Math.max(0, elf.bleedTimer - dt);
        if (Math.random() < 0.34 && CR.Gore) {
          const chest = elf.nodes[2];
          CR.Gore.sprayBlood(chest.x, chest.y, 1, (Math.random() - 0.5) * 140, -140, 0.55);
        }
        // Smear trail when dragging/sliding a bleeding elf across the wall or Countdown Clock!
        elf.smearTimer -= dt;
        if (elf.smearTimer <= 0) {
          const chest = elf.nodes[2];
          const spd = Math.hypot(chest.x - chest.ox, chest.y - chest.oy) / Math.max(0.008, dt);
          if (spd > 130 && CR.Gore) {
            const hitClock = CR.Gore.addSmear(chest.ox, chest.oy, chest.x, chest.y, 14 * elf.scale);
            if (hitClock && CR.Countdown && spd > 280) {
              CR.Countdown.impact(chest.x, chest.y, 0.25);
            }
            elf.smearTimer = 0.03;
          }
        }
      }

      // Multi-touch Wishbone Rip check! (2 pointers pulling same elf apart!)
      const activePtrs = countGrabPointers(elf);
      if (activePtrs.length >= 2) {
        const heldNodes = elf.nodes.filter(n => n.grabbedBy !== null);
        if (heldNodes.length >= 2) {
          const n1 = heldNodes[0];
          const n2 = heldNodes[heldNodes.length - 1];
          const stretch = Math.hypot(n1.x - n2.x, n1.y - n2.y);
          if (stretch > 78 * elf.scale) {
            elf.wishboneStrain += dt * (stretch / (70 * elf.scale));
            if (elf.quipTimer <= 0 && !elf.dead) {
              say(elf, 'WAIT—NOOO!!', 0.9);
              if (CR.Audio) CR.Audio.elfScream(elf.pitch * 1.2, 1.0);
            }
            if (elf.wishboneStrain > 0.32) {
              elf.wishboneStrain = 0;
              if (elf.joints.spine.intact) {
                severJoint(elf, 'spine', 'wishbone', (n2.x - n1.x) * 4, (n2.y - n1.y) * 4);
              } else if (elf.joints.neck.intact) {
                severJoint(elf, 'neck', 'wishbone', (n2.x - n1.x) * 4, (n2.y - n1.y) * 4);
              }
            }
          } else {
            elf.wishboneStrain = Math.max(0, elf.wishboneStrain - dt * 2);
          }
        }
      } else {
        elf.wishboneStrain = Math.max(0, elf.wishboneStrain - dt * 3);
      }

      // Apply Verlet integration to each node
      const drag = isGrabbed(elf) ? 0.96 : 0.992;
      for (let k = 0; k < elf.nodes.length; k++) {
        const n = elf.nodes[k];
        if (n.grabbedBy !== null && pointers && pointers.has(n.grabbedBy)) {
          const ptr = pointers.get(n.grabbedBy);
          // Snappy spring-tether toward pointer!
          const pull = 0.56;
          n.ox = n.x;
          n.oy = n.y;
          n.x += (ptr.x - n.x) * pull;
          n.y += (ptr.y - n.y) * pull;

          // If elf is impaled on a spike and player yanks another node far away -> RIP & TEAR!
          if (isImpaled(elf)) {
            const impNode = elf.nodes.find(nd => nd.impaled);
            if (impNode && impNode !== n) {
              const pullDist = Math.hypot(n.x - impNode.x, n.y - impNode.y);
              if (pullDist > 88 * elf.scale) {
                if (elf.joints.spine.intact) severJoint(elf, 'spine', 'wishbone', (n.x - impNode.x) * 5, (n.y - impNode.y) * 5);
                else if (elf.joints.neck.intact) severJoint(elf, 'neck', 'RIP & TEAR!', (n.x - impNode.x) * 5, (n.y - impNode.y) * 5);
              }
            }
          }
        } else {
          n.grabbedBy = null;
          stepNode(n, dt, drag);
        }
      }

      // Run cute/panicking AI posture forces
      updateElfAI(elf, dt);

      // Iterative constraint solver (6 crisp iterations)
      const j = elf.joints;
      const nd = elf.nodes;
      for (let iter = 0; iter < 6; iter++) {
        if (j.spine.intact) solveDistance(nd[2], nd[3], j.spine.len, j.spine.stiff);
        if (j.neck.intact) solveDistance(nd[0], nd[2], j.neck.len, j.neck.stiff);
        if (j.lArm.intact) solveDistance(nd[2], nd[4], j.lArm.len, j.lArm.stiff);
        if (j.rArm.intact) solveDistance(nd[2], nd[5], j.rArm.len, j.rArm.stiff);
        if (j.lLeg.intact) solveDistance(nd[3], nd[6], j.lLeg.len, j.lLeg.stiff);
        if (j.rLeg.intact) solveDistance(nd[3], nd[7], j.rLeg.len, j.rLeg.stiff);
        if (j.hat.intact && elf.hasHat) {
          // Gentle gravity-defying perkiness so hat tip bounces cutely!
          nd[1].y -= 0.25 * elf.scale;
          solveDistance(nd[0], nd[1], j.hat.len, j.hat.stiff);
        }
        // Prevent head collapsing into pelvis
        if (j.neck.intact && j.spine.intact) {
          solveMinDistance(nd[0], nd[3], 34 * elf.scale, 0.5);
        }
      }

      // Room boundary collisions + Workshop Hazards!
      const fb = L.fireplace.fireBox;
      const saw = L.workbench.saw;
      const wb = L.workbench;
      const spikesOn = CR.Workshop.areSpikesActive();

      for (let k = 0; k < nd.length; k++) {
        const n = nd[k];
        if (k === 1 && !elf.hasHat) continue;
        // Skip detached nodes (handled by gibs)
        if (k === 0 && !j.neck.intact) continue;
        if (k === 3 && !j.spine.intact) continue;
        if (k === 4 && !j.lArm.intact) continue;
        if (k === 5 && !j.rArm.intact) continue;
        if (k === 6 && (!j.lLeg.intact || !j.spine.intact)) continue;
        if (k === 7 && (!j.rLeg.intact || !j.spine.intact)) continue;

        const vx = (n.x - n.ox) / Math.max(0.008, dt);
        const vy = (n.y - n.oy) / Math.max(0.008, dt);

        // Floor collision
        if (n.y + n.r > L.floorY) {
          n.y = L.floorY - n.r;
          const bounce = 0.32;
          n.oy = n.y + vy * dt * bounce;
          n.ox = n.x - vx * dt * 0.78;
          if (Math.abs(vy) > 420 && k !== 1) {
            handleSurfaceImpact(elf, n, vx, vy, 'floor');
          }
        }
        // Ceiling collision
        if (n.y - n.r < L.ceilingY) {
          n.y = L.ceilingY + n.r;
          n.oy = n.y + vy * dt * 0.45;
          if (Math.abs(vy) > 420 && k !== 1) {
            handleSurfaceImpact(elf, n, vx, vy, 'ceiling');
          }
        }
        // Left wall collision
        if (n.x - n.r < L.leftWallX) {
          n.x = L.leftWallX + n.r;
          n.ox = n.x + vx * dt * 0.48;
          if (Math.abs(vx) > 420 && k !== 1) {
            handleSurfaceImpact(elf, n, vx, vy, 'wall');
          }
        }
        // Right wall collision
        if (n.x + n.r > L.rightWallX) {
          n.x = L.rightWallX - n.r;
          n.ox = n.x + vx * dt * 0.48;
          if (Math.abs(vx) > 420 && k !== 1) {
            handleSurfaceImpact(elf, n, vx, vy, 'wall');
          }
        }

        // Workbench tabletop solid ledge (below saw)
        if (
          n.x > wb.x - 4 && n.x < wb.x + wb.w + 4 &&
          n.y + n.r > wb.y && n.y - n.r < wb.y + 22 && vy > 0
        ) {
          n.y = wb.y - n.r;
          n.oy = n.y + vy * dt * 0.25;
        }

        // Clock smash mid-air! (Slamming an elf at high speed straight across the Countdown Clock!)
        if (
          k === 2 &&
          elf.thrownByPlayer &&
          CR.Countdown &&
          CR.Countdown.containsPoint(n.x, n.y, 12)
        ) {
          const spd = Math.hypot(vx, vy);
          if (spd > 680 && performance.now() - elf.lastHitTime > 260) {
            handleSurfaceImpact(elf, n, vx, vy, 'clock');
          }
        }

        // Room hazards (Fireplace & Buzzsaw) NEVER accidentally trigger on calmly strolling wholesome elves!
        const hazardEligible = isGrabbed(elf) || elf.state === 'ragdoll' || elf.state === 'panicking' || elf.state === 'burning' || elf.dead || elf.thrownByPlayer;

        // HAZARD 1: Cozy Stone Fireplace!
        if (
          hazardEligible &&
          (k === 2 || k === 3 || k === 0) &&
          n.x > fb.x && n.x < fb.x + fb.w &&
          n.y > fb.y + 10 && n.y < fb.y + fb.h
        ) {
          igniteElf(elf);
        }

        // HAZARD 2: Workbench Spinning Buzzsaw!
        if (hazardEligible && k !== 1) {
          const dSaw = Math.hypot(n.x - saw.x, n.y - saw.y);
          if (dSaw < saw.r + n.r * 0.85 && n.y <= wb.y + 12) {
            const now = performance.now();
            if (!elf.hitCooldowns.saw || now - elf.hitCooldowns.saw > 210) {
              elf.hitCooldowns.saw = now;
              CR.Workshop.boostSaw();
              if (CR.Audio) CR.Audio.sawShred();
              if (CR.Gore) {
                CR.Gore.sprayBlood(saw.x, saw.y - 6, 20, -220, -340, 1.3);
                CR.Gore.stampSplat(n.x, n.y - 8, 22 * elf.scale, -180, -260, true);
                CR.Gore.spraySparks(saw.x, saw.y - 4, 10);
                CR.Gore.addImpactFlash(saw.x, saw.y - 6, 40, '#ff8787');
                CR.Gore.addPopup(saw.x, saw.y - 42, pick(['SLICED!', 'BZZZT!', 'SHREDDED!']), {
                  color: '#ff6b6b', size: 26
                });
              }
              if (CR.Main) {
                CR.Main.triggerHitStop(0.045);
                CR.Main.addShake(10, -1, -1);
              }

              // Launch elf up and left off the saw!
              for (let m = 0; m < nd.length; m++) {
                nd[m].ox += 7.5;
                nd[m].oy += 9.5;
              }
              elf.state = 'ragdoll';

              // Slice the limb that hit the saw!
              const mapKey = { 0: 'neck', 4: 'lArm', 5: 'rArm', 6: 'lLeg', 7: 'rLeg', 2: 'spine', 3: 'spine' }[k];
              if (mapKey && j[mapKey] && j[mapKey].intact) {
                severJoint(elf, mapKey, 'SAWMILL SPECIAL!', -320, -440);
              } else {
                damageElf(elf, 65, 'SAWMILL SPECIAL!', saw.x, saw.y - 10, 230);
              }
            }
          }
        }

        // HAZARD 3: Spring-loaded Candy-Cane Spikes!
        if (spikesOn && (k === 0 || k === 2 || k === 3) && !n.impaled && n.grabbedBy === null) {
          const spd = Math.hypot(vx, vy);
          if (spd > 210) {
            const spikes = L.spikes;
            for (let sIdx = 0; sIdx < spikes.length; sIdx++) {
              const sp = spikes[sIdx];
              const tipX = sp.x + sp.nx * sp.len;
              const tipY = sp.y + sp.ny * sp.len;
              const d = Math.hypot(n.x - tipX, n.y - tipY);
              if (d < n.r + 11) {
                n.impaled = true;
                n.pinned = true;
                n.pinX = tipX - sp.nx * 5;
                n.pinY = tipY - sp.ny * 5;
                n.impaleSpike = sp;
                elf.state = 'ragdoll';
                if (CR.Audio) CR.Audio.impale();
                if (CR.Gore) {
                  CR.Gore.stampSplat(n.pinX, n.pinY, 20 * elf.scale, vx * 0.3, vy * 0.3, true);
                  CR.Gore.sprayBlood(n.pinX, n.pinY, 18, sp.nx * 240, sp.ny * 240, 1.1);
                  CR.Gore.addPopup(n.pinX, n.pinY + 18, 'CANDY KEBAB!', { color: '#ff8787', size: 24 });
                }
                if (CR.Main) {
                  CR.Main.triggerHitStop(0.04);
                  CR.Main.addShake(8, vx, vy);
                }
                damageElf(elf, 58, 'CANDY KEBAB!', n.pinX, n.pinY, 220);
                break;
              }
            }
          }
        }
      }
    }

    // Elf-into-Elf Ragdoll Pinball / Bowling Collisions!
    const now = performance.now();
    for (let i = 0; i < elves.length; i++) {
      const e1 = elves[i];
      const c1 = e1.nodes[2];
      const vx1 = (c1.x - c1.ox) / Math.max(0.008, dt);
      const vy1 = (c1.y - c1.oy) / Math.max(0.008, dt);
      const spd1 = Math.hypot(vx1, vy1);
      if (spd1 < 360) continue;

      for (let j = 0; j < elves.length; j++) {
        if (i === j) continue;
        const e2 = elves[j];
        const c2 = e2.nodes[2];
        const dx = c2.x - c1.x;
        const dy = c2.y - c1.y;
        const dist = Math.hypot(dx, dy);
        const minDist = (c1.r + c2.r) * 1.45;
        if (dist < minDist && dist > 0.1) {
          const key = 'elf_' + e2.id;
          if (e1.hitCooldowns[key] && now - e1.hitCooldowns[key] < 320) continue;
          e1.hitCooldowns[key] = now;
          e2.hitCooldowns['elf_' + e1.id] = now;

          const nx = dx / dist;
          const ny = dy / dist;
          const knock = Math.min(920, spd1 * 0.92);
          for (let k = 0; k < e2.nodes.length; k++) {
            e2.nodes[k].ox -= nx * knock * dt;
            e2.nodes[k].oy -= (ny * knock - 220) * dt;
          }
          e2.state = 'ragdoll';
          e2.thrownByPlayer = true;
          e2.lastThrownTime = now;

          if (CR.Audio) CR.Audio.bowlingStrike(2);
          if (CR.Gore) {
            const mx = (c1.x + c2.x) * 0.5;
            const my = (c1.y + c2.y) * 0.5;
            CR.Gore.addImpactFlash(mx, my, 36, '#ffe066');
            CR.Gore.sprayBlood(mx, my, 12, nx * 240, ny * 240, 0.95);
            CR.Gore.stampSplat(mx, my, 16 * e2.scale, nx * 200, ny * 200, true);
            CR.Gore.addPopup(mx, my - 26, pick(['PINBALL DOUBLE!', 'ELF BOWLING!', 'STRIKE!']), {
              color: '#ffe066', size: 24
            });
          }
          if (CR.Main) {
            CR.Main.triggerHitStop(0.032);
            CR.Main.addShake(8, nx, ny);
          }
          damageElf(e2, Math.min(85, spd1 * 0.085), 'PINBALL DOUBLE!', c2.x, c2.y, 240);
        }
      }
    }

    // Update independent Gibs (severed heads, limbs, hats!)
    for (let i = gibs.length - 1; i >= 0; i--) {
      const g = gibs[i];
      g.life -= dt;
      if (g.life <= 0) {
        gibs.splice(i, 1);
        continue;
      }

      if (g.grabbedBy !== null && pointers && pointers.has(g.grabbedBy)) {
        const ptr = pointers.get(g.grabbedBy);
        g.ox = g.x;
        g.oy = g.y;
        g.x += (ptr.x - g.x) * 0.6;
        g.y += (ptr.y - g.y) * 0.6;
      } else {
        g.grabbedBy = null;
        const vx = (g.x - g.ox) * 0.99;
        const vy = (g.y - g.oy) * 0.99;
        g.ox = g.x;
        g.oy = g.y;
        g.x += vx;
        g.y += vy + GRAVITY * dt * dt;
        g.rot += g.vrot * dt;

        // Floor & walls
        if (g.y + g.r > L.floorY) {
          g.y = L.floorY - g.r;
          g.oy = g.y + vy * 0.42;
          g.ox = g.x - vx * 0.78;
          g.vrot *= 0.85;
          if (Math.abs(vy / Math.max(0.008, dt)) > 320 && g.kind !== 'hat' && CR.Gore) {
            CR.Gore.stampSplat(g.x, L.floorY, 10 * g.scale, vx * 10, 0, false);
          }
        }
        if (g.y - g.r < L.ceilingY) {
          g.y = L.ceilingY + g.r;
          g.oy = g.y + vy * 0.45;
        }
        if (g.x - g.r < L.leftWallX) {
          g.x = L.leftWallX + g.r;
          g.ox = g.x + vx * 0.5;
        }
        if (g.x + g.r > L.rightWallX) {
          g.x = L.rightWallX - g.r;
          g.ox = g.x + vx * 0.5;
        }
      }

      if (g.bleedTimer > 0) {
        g.bleedTimer -= dt;
        if (Math.random() < 0.22 && CR.Gore) {
          CR.Gore.sprayBlood(g.x, g.y, 1, (Math.random() - 0.5) * 90, -100, 0.45);
        }
      }
    }
  }

  // ---------------- Pointer Grab & Fling API ----------------

  function tryGrab(pointerId, x, y, isTouch) {
    const grabRad = (isTouch ? 54 : 38);
    let bestDist = grabRad;
    let bestTarget = null;

    // Prioritize living elves, then dead elves, then gibs
    for (let pass = 0; pass < 2; pass++) {
      for (let i = elves.length - 1; i >= 0; i--) {
        const elf = elves[i];
        if ((pass === 0 && elf.dead) || (pass === 1 && !elf.dead)) continue;
        for (let k = 0; k < elf.nodes.length; k++) {
          if (k === 1 && !elf.hasHat) continue;
          if (k === 0 && !elf.joints.neck.intact) continue;
          if (k === 3 && !elf.joints.spine.intact) continue;
          if (k === 4 && !elf.joints.lArm.intact) continue;
          if (k === 5 && !elf.joints.rArm.intact) continue;
          if (k === 6 && (!elf.joints.lLeg.intact || !elf.joints.spine.intact)) continue;
          if (k === 7 && (!elf.joints.rLeg.intact || !elf.joints.spine.intact)) continue;

          const n = elf.nodes[k];
          if (n.grabbedBy !== null) continue;
          const d = Math.hypot(n.x - x, n.y - y) - n.r * 0.4;
          if (d < bestDist) {
            bestDist = d;
            bestTarget = { type: 'elf', elf, node: n };
          }
        }
      }
      if (bestTarget) break;
    }

    // Check detached gibs too (yes, you can throw severed heads!)
    if (!bestTarget) {
      for (let i = gibs.length - 1; i >= 0; i--) {
        const g = gibs[i];
        if (g.grabbedBy !== null) continue;
        const d = Math.hypot(g.x - x, g.y - y) - g.r * 0.4;
        if (d < bestDist) {
          bestDist = d;
          bestTarget = { type: 'gib', gib: g };
        }
      }
    }

    if (!bestTarget) return null;

    if (bestTarget.type === 'elf') {
      const { elf, node } = bestTarget;
      node.grabbedBy = pointerId;
      // Unpin from spike if grabbed directly
      if (node.impaled) {
        node.impaled = false;
        node.pinned = false;
      }
      if (!elf.dead) {
        elf.state = elf.state === 'burning' ? 'burning' : 'ragdoll';
        elf.carrying = null;
        say(elf, pick(GRAB_QUIPS), 1.5);
        if (CR.Audio) CR.Audio.grabSqueak(elf.pitch);
      } else if (CR.Audio) {
        CR.Audio.grabSqueak(0.72);
      }
      return bestTarget;
    } else {
      bestTarget.gib.grabbedBy = pointerId;
      if (CR.Audio) CR.Audio.grabSqueak(0.8);
      return bestTarget;
    }
  }

  function releaseGrab(target, vx, vy) {
    if (!target) return;
    // Clamp max launch speed so ragdolls feel super punchy yet never tunnel out of the room
    const maxV = 1850;
    const spd = Math.hypot(vx, vy);
    const scale = spd > maxV ? maxV / spd : 1;
    const lvX = vx * scale;
    const lvY = vy * scale;

    if (target.type === 'elf') {
      const { elf, node } = target;
      node.grabbedBy = null;
      const dtStep = 1 / 60;
      // Impart crisp cohesive throw velocity across the whole ragdoll so flings feel WEIGHTY!
      for (let i = 0; i < elf.nodes.length; i++) {
        const nd = elf.nodes[i];
        if (nd.impaled) continue;
        const w = nd === node ? 1.05 : 0.86;
        nd.ox = nd.x - lvX * dtStep * w;
        nd.oy = nd.y - lvY * dtStep * w;
      }
      if (spd > 280) {
        elf.thrownByPlayer = true;
        elf.lastThrownTime = performance.now();
        if (!elf.dead && CR.Audio) {
          CR.Audio.elfScream(elf.pitch, Math.min(1, spd / 1100));
        }
      }
    } else if (target.type === 'gib') {
      const g = target.gib;
      g.grabbedBy = null;
      g.ox = g.x - lvX * (1 / 60);
      g.oy = g.y - lvY * (1 / 60);
      g.vrot = (lvX > 0 ? 1 : -1) * Math.min(26, spd * 0.025);
    }
  }

  // ---------------- Hand-Drawn Storybook Cartoon Renderer ----------------

  function drawBoneStump(ctx, x, y, ang, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    // Crimson cartoon flesh stump
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.5 * s, 5.5 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c91224';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Little white cartoon bone poking out!
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.roundRect(0, -2 * s, 7 * s, 4 * s, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(6.5 * s, -2 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.arc(6.5 * s, 2 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawElfHead(ctx, x, y, ang, s, elf, isSevered, hatTipPos) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);

    const charred = elf.state === 'charred';
    const r = 15.5 * s;

    // Pointy elf ears!
    [-1, 1].forEach((side) => {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.82, -2 * s);
      ctx.quadraticCurveTo(side * (r + 10 * s), -8 * s, side * (r + 11 * s), -1 * s);
      ctx.quadraticCurveTo(side * (r + 5 * s), 5 * s, side * r * 0.78, 4 * s);
      ctx.closePath();
      ctx.fillStyle = charred ? '#262321' : elf.skin;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = INK;
      ctx.stroke();
    });

    // Chubby storybook cartoon head circle
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = charred ? '#24211f' : (elf.wishboneStrain > 0.08 ? '#ff8787' : elf.skin);
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Rosy innocent storybook cheeks (unless dead or charred)
    if (!charred && !isSevered && !elf.dead) {
      ctx.fillStyle = 'rgba(240, 90, 100, 0.36)';
      ctx.beginPath();
      ctx.ellipse(-7.5 * s, 4 * s, 3.8 * s, 2.4 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(7.5 * s, 4 * s, 3.8 * s, 2.4 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expressions!
    const eyeY = -1.5 * s;
    const eyeOff = 5.6 * s;
    const grabbed = !isSevered && isGrabbed(elf);
    const panicked = !isSevered && (grabbed || elf.state === 'panicking' || elf.state === 'burning' || elf.state === 'ragdoll');

    if (charred && elf.charTimer > 0) {
      // Classic Looney Tunes blinking huge white eyes on soot-black charred elf!
      [-1, 1].forEach((side) => {
        ctx.beginPath();
        ctx.arc(side * eyeOff, eyeY, 4.4 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(side * eyeOff, eyeY, 1.5 * s, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
      });
    } else if (isSevered || elf.dead) {
      // Classic cartoon X_X dead eyes + tiny sticking-out pink tongue!
      ctx.strokeStyle = charred ? '#e9ecef' : INK;
      ctx.lineWidth = 2.4 * s;
      ctx.lineCap = 'round';
      [-1, 1].forEach((side) => {
        const ex = side * eyeOff;
        const d = 3.2 * s;
        ctx.beginPath();
        ctx.moveTo(ex - d, eyeY - d); ctx.lineTo(ex + d, eyeY + d);
        ctx.moveTo(ex + d, eyeY - d); ctx.lineTo(ex - d, eyeY + d);
        ctx.stroke();
      });
      // Mouth + little cartoon tongue
      ctx.beginPath();
      ctx.arc(0, 6.2 * s, 4 * s, 0, Math.PI, false);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(2.4 * s, 9.2 * s, 2.8 * s, 3.8 * s, 0.25, 0, Math.PI * 2);
      ctx.fillStyle = '#ff6b81';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = INK;
      ctx.stroke();
    } else if (elf.dizzyTimer > 0.25 && !grabbed) {
      // Spiral dizzy eyes!
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.9 * s;
      [-1, 1].forEach((side) => {
        const ex = side * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY, 3.6 * s, 0, Math.PI * 1.6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, eyeY, 1.6 * s, 0, Math.PI * 2);
        ctx.stroke();
      });
      // Squiggly grimace
      ctx.beginPath();
      ctx.moveTo(-5 * s, 7 * s);
      ctx.quadraticCurveTo(-2 * s, 4.5 * s, 0, 7 * s);
      ctx.quadraticCurveTo(2 * s, 9.5 * s, 5 * s, 7 * s);
      ctx.stroke();
    } else if (panicked) {
      // HUGE POPPING O_O PANIC EYES + SCREAMING O MOUTH!
      [-1, 1].forEach((side) => {
        const ex = side * eyeOff;
        ctx.beginPath();
        ctx.arc(ex, eyeY, 4.8 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        // Tiny terrified pinprick pupil!
        ctx.beginPath();
        ctx.arc(ex, eyeY, 1.45 * s, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
      });
      // Screaming open mouth
      ctx.beginPath();
      ctx.ellipse(0, 7.2 * s, 4.5 * s, 5.5 * s, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#750b16';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Little pink tongue inside scream
      ctx.beginPath();
      ctx.ellipse(0, 10 * s, 2.6 * s, 1.6 * s, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ff6b81';
      ctx.fill();
    } else {
      // 100% ADORABLE WHOLESOME HAPPY TREE FRIENDS STORYBOOK FACE!
      const blinking = elf.blinkTimer < 0;
      [-1, 1].forEach((side) => {
        const ex = side * eyeOff;
        if (blinking) {
          ctx.beginPath();
          ctx.arc(ex, eyeY + 1 * s, 3.2 * s, Math.PI * 1.1, Math.PI * 1.9);
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = INK;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.ellipse(ex, eyeY, 3.1 * s, 3.8 * s, 0, 0, Math.PI * 2);
          ctx.fillStyle = INK;
          ctx.fill();
          // Big shiny innocent catchlight!
          ctx.beginPath();
          ctx.arc(ex - 1 * s, eyeY - 1.3 * s, 1.35 * s, 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
        }
      });

      // Cute happy smile with little buck tooth!
      ctx.beginPath();
      ctx.arc(0, 4.2 * s, 5.2 * s, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }

    // Floppy Pointy Elf Hat (if still wearing it!)
    if (!isSevered && elf.hasHat && hatTipPos) {
      // Transform world hatTipPos into head-local coords
      const dx = hatTipPos.x - x;
      const dy = hatTipPos.y - y;
      const cos = Math.cos(-ang);
      const sin = Math.sin(-ang);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      // Hat cone curving smoothly toward spring-driven tip!
      ctx.beginPath();
      ctx.moveTo(-r * 0.96, -r * 0.45);
      ctx.quadraticCurveTo(-r * 0.2, -r * 1.45, lx, ly);
      ctx.quadraticCurveTo(r * 0.65, -r * 1.05, r * 0.96, -r * 0.45);
      ctx.closePath();
      ctx.fillStyle = charred ? '#2d2926' : elf.pal.hat;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Fluffy white hat brim cuff
      ctx.fillStyle = charred ? '#4a4542' : '#fff6e5';
      ctx.beginPath();
      ctx.roundRect(-r * 1.06, -r * 0.66, r * 2.12, 7.5 * s, 5 * s);
      ctx.fill();
      ctx.stroke();

      // Jingle-bell pompom on tip
      ctx.beginPath();
      ctx.arc(lx, ly, 4.8 * s, 0, Math.PI * 2);
      ctx.fillStyle = charred ? '#5c554e' : '#ffd43b';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawLimb(ctx, x1, y1, x2, y2, width, color, endColor, isFoot, facing, s) {
    // Limb segment with dark cartoon ink outline!
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = width + 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();

    if (isFoot) {
      // Cute curled-toe elf shoe!
      ctx.save();
      ctx.translate(x2, y2);
      ctx.scale(facing, 1);
      ctx.fillStyle = endColor;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(2 * s, 1 * s, 8.5 * s, 5.2 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Little curled elf shoe tip
      ctx.beginPath();
      ctx.arc(10 * s, -2 * s, 2.6 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else {
      // Cute mitten hand
      ctx.beginPath();
      ctx.arc(x2, y2, 5.4 * s, 0, Math.PI * 2);
      ctx.fillStyle = endColor;
      ctx.fill();
      ctx.lineWidth = 2.3;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }

  function drawElf(ctx, elf) {
    const s = elf.scale;
    const nd = elf.nodes;
    const j = elf.joints;
    const charred = elf.state === 'charred';
    const [head, hatTip, chest, pelvis, lHand, rHand, lFoot, rFoot] = nd;

    ctx.save();
    ctx.globalAlpha = Math.max(0, elf.fadeAlpha);

    // Subtle soft ground shadow under elf
    const L = CR.Workshop.layout;
    const hAboveFloor = Math.max(0, L.floorY - pelvis.y);
    if (hAboveFloor < 220) {
      const shScale = Math.max(0.25, 1 - hAboveFloor / 220);
      ctx.beginPath();
      ctx.ellipse(pelvis.x, L.floorY + 2, 19 * s * shScale, 5 * s * shScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(28, 12, 6, ${0.26 * shScale})`;
      ctx.fill();
    }

    const tunicCol = charred ? '#262321' : (elf.hurtFlash > 0 ? '#ff6b6b' : elf.pal.tunic);
    const tightsCol = charred ? '#36322f' : elf.pal.stripe;
    const shoeCol = charred ? '#1f1c1a' : elf.pal.shoe;
    const handCol = charred ? '#2c2826' : elf.skin;

    // 1. Legs (if lower torso intact)
    if (j.spine.intact) {
      if (j.lLeg.intact) drawLimb(ctx, pelvis.x - 4 * s, pelvis.y + 4 * s, lFoot.x, lFoot.y, 6.2 * s, tightsCol, shoeCol, true, elf.facing, s);
      else drawBoneStump(ctx, pelvis.x - 5 * s, pelvis.y + 8 * s, Math.PI * 0.65, s);

      if (j.rLeg.intact) drawLimb(ctx, pelvis.x + 4 * s, pelvis.y + 4 * s, rFoot.x, rFoot.y, 6.2 * s, tightsCol, shoeCol, true, elf.facing, s);
      else drawBoneStump(ctx, pelvis.x + 5 * s, pelvis.y + 8 * s, Math.PI * 0.35, s);
    }

    // 2. Back Arm
    if (j.lArm.intact) drawLimb(ctx, chest.x - 7 * s, chest.y - 2 * s, lHand.x, lHand.y, 5.5 * s, tunicCol, handCol, false, elf.facing, s);
    else drawBoneStump(ctx, chest.x - 10 * s, chest.y - 2 * s, Math.PI, s);

    // 3. Torso / Tunic
    const torsoAng = j.spine.intact ? Math.atan2(pelvis.y - chest.y, pelvis.x - chest.x) - Math.PI * 0.5 : 0;
    const torsoMidX = j.spine.intact ? (chest.x + pelvis.x) * 0.5 : chest.x;
    const torsoMidY = j.spine.intact ? (chest.y + pelvis.y) * 0.5 : chest.y;
    ctx.save();
    ctx.translate(torsoMidX, torsoMidY);
    ctx.rotate(torsoAng);

    // Tunic bell silhouette
    const th = j.spine.intact ? 16 * s : 10 * s;
    ctx.beginPath();
    ctx.moveTo(-10 * s, -th);
    ctx.lineTo(10 * s, -th);
    ctx.lineTo(14 * s, th);
    // Cute scalloped elf tunic hem!
    ctx.lineTo(7 * s, th - 4 * s);
    ctx.lineTo(0, th + 2 * s);
    ctx.lineTo(-7 * s, th - 4 * s);
    ctx.lineTo(-14 * s, th);
    ctx.closePath();
    ctx.fillStyle = tunicCol;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Belt + shiny golden buckle!
    if (j.spine.intact) {
      ctx.fillStyle = INK;
      ctx.fillRect(-11.5 * s, 2 * s, 23 * s, 5.5 * s);
      ctx.fillStyle = charred ? '#665e55' : '#ffd43b';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.fillRect(-4.5 * s, 1 * s, 9 * s, 7.5 * s);
      ctx.strokeRect(-4.5 * s, 1 * s, 9 * s, 7.5 * s);
    } else {
      // Exposed bisected rib-bone stump!
      drawBoneStump(ctx, 0, th + 1 * s, Math.PI * 0.5, s * 1.15);
    }

    // Cute white/jagged elf collar
    ctx.fillStyle = charred ? '#494440' : '#fff6e5';
    ctx.beginPath();
    ctx.moveTo(-9 * s, -th);
    ctx.lineTo(-4 * s, -th + 6 * s);
    ctx.lineTo(0, -th + 1 * s);
    ctx.lineTo(4 * s, -th + 6 * s);
    ctx.lineTo(9 * s, -th);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 4. Head (or bloody neck bone stump if decapitated!)
    if (j.neck.intact) {
      const headAng = Math.atan2(head.y - chest.y, head.x - chest.x) + Math.PI * 0.5;
      drawElfHead(ctx, head.x, head.y, headAng, s, elf, false, hatTip);
    } else {
      drawBoneStump(ctx, chest.x, chest.y - 12 * s, -Math.PI * 0.5, s * 1.1);
    }

    // 5. Front Arm + Wholesome Toy/Gift prop!
    if (j.rArm.intact) drawLimb(ctx, chest.x + 7 * s, chest.y - 2 * s, rHand.x, rHand.y, 5.5 * s, tunicCol, handCol, false, elf.facing, s);
    else drawBoneStump(ctx, chest.x + 10 * s, chest.y - 2 * s, 0, s);

    if (elf.carrying === 'gift' && !elf.dead && j.rArm.intact) {
      const gx = (lHand.x + rHand.x) * 0.5;
      const gy = (lHand.y + rHand.y) * 0.5 - 4 * s;
      const gs = 15 * s;
      ctx.fillStyle = elf.giftColor;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(gx - gs * 0.5, gy - gs * 0.5, gs, gs, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(gx - 2 * s, gy - gs * 0.5 + 1, 4 * s, gs - 2);
      ctx.fillRect(gx - gs * 0.5 + 1, gy - 2 * s, gs - 2, 4 * s);
    } else if (elf.carrying === 'hammer' && !elf.dead && j.rArm.intact) {
      ctx.save();
      ctx.translate(rHand.x, rHand.y);
      ctx.rotate(elf.facing * -0.45);
      ctx.fillStyle = '#b06d38';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.fillRect(-2 * s, -14 * s, 4 * s, 16 * s);
      ctx.strokeRect(-2 * s, -14 * s, 4 * s, 16 * s);
      ctx.fillStyle = '#ced4da';
      ctx.beginPath();
      ctx.roundRect(-7 * s, -18 * s, 14 * s, 7 * s, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 6. Active Flame aura if burning!
    if (elf.state === 'burning') {
      const f = Math.sin(performance.now() * 0.025) * 4;
      ctx.save();
      ctx.translate(chest.x, chest.y - 10 * s);
      ctx.beginPath();
      ctx.moveTo(-16 * s, 18 * s);
      ctx.quadraticCurveTo(-22 * s, -6 * s, -4 * s + f, -32 * s);
      ctx.quadraticCurveTo(6 * s, -14 * s, 14 * s - f, -26 * s);
      ctx.quadraticCurveTo(22 * s, 0, 16 * s, 18 * s);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 110, 20, 0.72)';
      ctx.fill();
      ctx.restore();
    }

    // 7. Shocked "!" icon when witnessing carnage!
    const topNode = j.neck.intact ? head : chest;
    if (elf.shockedExclaim > 0 && !elf.dead) {
      ctx.save();
      ctx.font = `900 ${Math.round(22 * s)}px "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.fillStyle = '#ff3b3b';
      ctx.strokeText('!', topNode.x, topNode.y - 44 * s);
      ctx.fillText('!', topNode.x, topNode.y - 44 * s);
      ctx.restore();
    }

    // 8. Cute Storybook Speech Bubble!
    if (elf.quip && elf.quipTimer > 0) {
      const bx = Math.max(62, Math.min(L.w - 62, topNode.x));
      const by = Math.max(58, topNode.y - 44 * s);
      ctx.save();
      const fontSize = Math.max(10.5, Math.min(13, 12.5 * s));
      ctx.font = `800 ${fontSize}px "Trebuchet MS", system-ui, sans-serif`;
      const tw = ctx.measureText(elf.quip).width;
      const bw = tw + 16;
      const bh = fontSize + 11;

      ctx.fillStyle = 'rgba(255, 250, 240, 0.96)';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, 9);
      ctx.fill();
      ctx.stroke();

      // Little speech tail
      ctx.beginPath();
      ctx.moveTo(bx - 4, by + bh * 0.5 - 1);
      ctx.lineTo(bx, by + bh * 0.5 + 6);
      ctx.lineTo(bx + 5, by + bh * 0.5 - 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(elf.quip, bx, by + 0.5);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawGib(ctx, g) {
    const s = g.scale;
    const alpha = Math.min(1, g.life / 3);
    ctx.save();
    ctx.globalAlpha = alpha;

    if (g.kind === 'head') {
      drawElfHead(ctx, g.x, g.y, g.rot, s, { pal: g.pal, skin: g.skin, state: 'dead', dead: true }, true, null);
    } else if (g.kind === 'hat') {
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      ctx.beginPath();
      ctx.moveTo(-12 * s, 6 * s);
      ctx.quadraticCurveTo(0, -16 * s, 14 * s, -12 * s);
      ctx.lineTo(12 * s, 6 * s);
      ctx.closePath();
      ctx.fillStyle = g.pal.hat;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = '#fff6e5';
      ctx.beginPath();
      ctx.roundRect(-13 * s, 3 * s, 26 * s, 6 * s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(14 * s, -12 * s, 4 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fill();
      ctx.stroke();
    } else if (g.kind === 'lower') {
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      // Lower pelvis + cute shoes
      ctx.fillStyle = g.pal.tunic;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-11 * s, -6 * s, 22 * s, 12 * s, 4);
      ctx.fill();
      ctx.stroke();
      drawLimb(ctx, -5 * s, 5 * s, -8 * s, 20 * s, 5.5 * s, g.pal.stripe, g.pal.shoe, true, -1, s);
      drawLimb(ctx, 5 * s, 5 * s, 8 * s, 20 * s, 5.5 * s, g.pal.stripe, g.pal.shoe, true, 1, s);
      drawBoneStump(ctx, 0, -6 * s, -Math.PI * 0.5, s);
    } else {
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      const isLeg = g.kind === 'lLeg' || g.kind === 'rLeg';
      drawLimb(
        ctx, -9 * s, 0, 9 * s, 0,
        5.5 * s,
        isLeg ? g.pal.stripe : g.pal.tunic,
        isLeg ? g.pal.shoe : g.skin,
        isLeg, 1, s
      );
      drawBoneStump(ctx, -10 * s, 0, Math.PI, s * 0.85);
    }

    ctx.restore();
  }

  function drawAll(ctx) {
    for (let i = 0; i < gibs.length; i++) {
      drawGib(ctx, gibs[i]);
    }
    for (let i = 0; i < elves.length; i++) {
      drawElf(ctx, elves[i]);
    }
  }

  // Spawn initial wholesome workshop crew!
  function seedWholesomeCrew() {
    elves.length = 0;
    gibs.length = 0;
    const L = CR.Workshop.layout;
    const minX = L.fireplace.x + L.fireplace.w + 26 * L.elfScale;
    const maxX = Math.max(minX + 36, L.workbench.x - 28 * L.elfScale);
    const count = L.isPortrait ? 4 : 5;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const ex = minX + (maxX - minX) * t;
      const elf = createElf(ex, L.floorY - 28 * L.elfScale, { entering: false });
      if (i === 1) say(elf, 'Almost Christmas!', 3.2);
      else if (i === count - 1) say(elf, 'So cozy~', 2.8);
    }
  }

  // Overtime Rush button: clown-car stampede of 6 fresh elves out of the workshop door!
  function spawnOvertimeRush() {
    const L = CR.Workshop.layout;
    if (CR.Audio) CR.Audio.overtimeBell();
    CR.Workshop.openDoor();
    for (let i = 0; i < 6; i++) {
      const elf = createElf(
        L.door.spawnX + (Math.random() - 0.5) * 26,
        L.door.spawnY - i * 4,
        { entering: true }
      );
      elf.quip = pick(['OVERTIME?!', 'RUSH ORDER!', 'MAKE WAY!', 'COMING THROUGH!', 'DOUBLE SHIFT!']);
      elf.quipTimer = 2.0;
      // Scatter outward cheerfully!
      const pushX = (L.door.spawnX > L.w * 0.5 ? -1 : 1) * (160 + Math.random() * 240);
      for (let k = 0; k < elf.nodes.length; k++) {
        elf.nodes[k].ox -= pushX * 0.016;
        elf.nodes[k].oy += (120 + Math.random() * 140) * 0.016;
      }
    }
  }

  CR.Ragdoll = {
    elves,
    gibs,
    createElf,
    seedWholesomeCrew,
    spawnOvertimeRush,
    releaseAllImpales,
    tryGrab,
    releaseGrab,
    damageElf,
    killElf,
    severJoint,
    igniteElf,
    applyExplosion,
    update,
    drawAll
  };
})();
