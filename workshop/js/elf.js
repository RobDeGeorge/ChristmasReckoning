// Articulated 2D Verlet Ragdoll Elf with cute storybook cartoon drawing style,
// cheerful-to-panicked AI, gore/blood/dismemberment, fire burning, and impalement.

import { VerletPoint, StickConstraint, FIXED_DT } from './physics.js';

const INK = '#2a1710';

const ELF_PALETTES = [
  { name: 'Holly', tunic: '#3c9a4c', trim: '#e03c31', pants: '#ffffff', stripe: '#d9382e', hat: '#3c9a4c', shoe: '#8b4513' },
  { name: 'Berry', tunic: '#d9382e', trim: '#f4c542', pants: '#fff5e1', stripe: '#3c9a4c', hat: '#d9382e', shoe: '#2c5f34' },
  { name: 'Frost', tunic: '#3b8ec4', trim: '#fff5e1', pants: '#ffffff', stripe: '#3b8ec4', hat: '#3b8ec4', shoe: '#7c3f1d' },
  { name: 'Plum', tunic: '#94489e', trim: '#f4c542', pants: '#fff5e1', stripe: '#d9382e', hat: '#94489e', shoe: '#4e2a1e' },
  { name: 'Ginger', tunic: '#d9822b', trim: '#3c9a4c', pants: '#fff5e1', stripe: '#c94c24', hat: '#3c9a4c', shoe: '#5e2c14' },
];

const SKIN_TONES = ['#ffd6b5', '#f5be95', '#e4a374', '#ffe1c6'];
const HAIR_COLORS = ['#6b3e26', '#d48c3b', '#3b2416', '#b84624', '#e8c05a'];

const CHEERFUL_LINES = ['♪', '♫', 'Ho ho!', 'Almost done!', 'Paint!', 'Toy time!'];
const GRAB_LINES = ['EEK!', 'HEY!!', 'PUT ME DOWN!', 'SANTA?!', 'NOOO!', 'MY HAT!'];
const PANIC_LINES = ['AAAH!!', 'HR!!', 'NOT AGAIN!', 'RUN!!', 'SANTA HELP!', 'OH NO!!'];
const FIRE_LINES = ['HOT!!', 'FIRE!!', 'TOASTY!', 'AAAHH!!'];
const SPLAT_WORDS = ['SPLAT!', 'CRUNCH!', 'BONK!', 'WHAM!', 'OUCH!'];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

let nextElfId = 1;

export class Elf {
  constructor(x, floorY, opts = {}) {
    this.id = nextElfId++;
    this.palette = pick(ELF_PALETTES);
    this.skin = pick(SKIN_TONES);
    this.hair = pick(HAIR_COLORS);
    this.facing = Math.random() < 0.5 ? 1 : -1;
    this.scale = rand(0.92, 1.08);
    const s = this.scale;

    // Build articulated ragdoll skeleton standing on floorY
    const footY = floorY - 6 * s;
    const kneeY = footY - 17 * s;
    const pelvisY = kneeY - 17 * s;
    const neckY = pelvisY - 26 * s;
    const headY = neckY - 17 * s;

    this.head = new VerletPoint(x, headY, 15 * s, 1.15, 'head');
    this.hatTip = new VerletPoint(x - 14 * s * this.facing, headY - 28 * s, 5 * s, 0.22, 'hatTip');
    this.neck = new VerletPoint(x, neckY, 7 * s, 1.0, 'neck');
    this.pelvis = new VerletPoint(x, pelvisY, 10 * s, 1.45, 'pelvis');

    this.lElbow = new VerletPoint(x - 13 * s, neckY + 12 * s, 5 * s, 0.45, 'lElbow');
    this.lHand = new VerletPoint(x - 20 * s, neckY + 25 * s, 5.5 * s, 0.4, 'lHand');
    this.rElbow = new VerletPoint(x + 13 * s, neckY + 12 * s, 5 * s, 0.45, 'rElbow');
    this.rHand = new VerletPoint(x + 20 * s, neckY + 25 * s, 5.5 * s, 0.4, 'rHand');

    this.lKnee = new VerletPoint(x - 8 * s, kneeY, 5.5 * s, 0.55, 'lKnee');
    this.lFoot = new VerletPoint(x - 10 * s, footY, 6.5 * s, 0.65, 'lFoot');
    this.rKnee = new VerletPoint(x + 8 * s, kneeY, 5.5 * s, 0.55, 'rKnee');
    this.rFoot = new VerletPoint(x + 10 * s, footY, 6.5 * s, 0.65, 'rFoot');

    // Anchor references for each limb (swapped to a stump point when severed!)
    this.neckHeadAnchor = this.neck;
    this.lArmShoulder = this.neck;
    this.rArmShoulder = this.neck;
    this.lLegHip = this.pelvis;
    this.rLegHip = this.pelvis;

    this.points = [
      this.head, this.hatTip, this.neck, this.pelvis,
      this.lElbow, this.lHand, this.rElbow, this.rHand,
      this.lKnee, this.lFoot, this.rKnee, this.rFoot,
    ];

    this.sticks = [
      // Head & floppy hat
      new StickConstraint(this.neck, this.head, 17 * s, { stiffness: 1.0, tearable: true, tearGroup: 'neck' }),
      new StickConstraint(this.head, this.hatTip, 30 * s, { stiffness: 0.72 }),
      // Torso spine
      new StickConstraint(this.neck, this.pelvis, 26 * s, { stiffness: 1.0, tearable: true, tearGroup: 'waist' }),
      // Left arm
      new StickConstraint(this.neck, this.lElbow, 16 * s, { stiffness: 0.96, tearable: true, tearGroup: 'lArm' }),
      new StickConstraint(this.lElbow, this.lHand, 15 * s, { stiffness: 0.96 }),
      // Right arm
      new StickConstraint(this.neck, this.rElbow, 16 * s, { stiffness: 0.96, tearable: true, tearGroup: 'rArm' }),
      new StickConstraint(this.rElbow, this.rHand, 15 * s, { stiffness: 0.96 }),
      // Left leg
      new StickConstraint(this.pelvis, this.lKnee, 18 * s, { stiffness: 0.98, tearable: true, tearGroup: 'lLeg' }),
      new StickConstraint(this.lKnee, this.lFoot, 18 * s, { stiffness: 0.98 }),
      // Right leg
      new StickConstraint(this.pelvis, this.rKnee, 18 * s, { stiffness: 0.98, tearable: true, tearGroup: 'rLeg' }),
      new StickConstraint(this.rKnee, this.rFoot, 18 * s, { stiffness: 0.98 }),
      // Soft anti-collapse braces (keep head from folding right through chest)
      new StickConstraint(this.head, this.pelvis, 34 * s, { stiffness: 0.25, minOnly: true, structural: false, tearGroup: 'neck' }),
    ];

    this.severed = {
      neck: false,
      waist: false,
      lArm: false,
      rArm: false,
      lLeg: false,
      rLeg: false,
    };

    // Health, state & AI
    this.hp = 100;
    this.maxHp = 100;
    this.alive = true;
    this.countedDead = false;
    this.bloodiness = 0; // 0..1 blood stains on elf body
    this.onFire = false;
    this.burnAmount = 0; // 0..1 charring
    this.dizzyTimer = 0;
    this.hurtFlash = 0;
    this.deathTimer = 0;
    this.poolTimer = 0;

    // AI state
    this.state = opts.spawnDrop ? 'ragdoll' : 'walk';
    this.walkPhase = rand(0, Math.PI * 2);
    this.stateTimer = rand(1.4, 4.5);
    this.panicTimer = 0;
    this.settleTimer = 0;
    this.speechCooldown = rand(1.5, 5.0);
    this.prop = Math.random() < 0.42 ? (Math.random() < 0.55 ? 'hammer' : 'gift') : null;
    this.giftColor = pick(['#e03c31', '#3b8ec4', '#f4c542', '#94489e']);
    this.grabbedPoint = null;
    this.wasThrown = false;
    this.hasImpaledPoint = false;
    this.lastSeverTime = 0;
  }

  get centerX() {
    return (this.neck.x + this.pelvis.x) * 0.5;
  }

  get centerY() {
    return (this.neck.y + this.pelvis.y) * 0.5;
  }

  // Triggered when grabbed by pointer
  onGrab(pt, fx, audio) {
    this.grabbedPoint = pt;
    this.prop = null;
    this.wasThrown = false;
    if (this.alive) {
      this.state = 'grabbed';
      this.panicTimer = Math.max(this.panicTimer, 4.5);
      audio.playGrab();
      if (Math.random() < 0.72) {
        fx.addSpeechPopup(this.head.x, this.head.y - 26, pick(GRAB_LINES), true);
      }
      if (Math.random() < 0.5) {
        audio.playScream(1.0);
      }
    }
  }

  onRelease(vx, vy) {
    if (this.grabbedPoint) {
      // Impart throw velocity across connected body points so the whole elf launches smoothly!
      const speed = Math.hypot(vx, vy);
      if (speed > 2.5) {
        this.wasThrown = true;
        for (const p of this.points) {
          if (p.pinned) continue;
          // Closer points to the grabbed limb get stronger direct throw velocity
          const d = Math.hypot(p.x - this.grabbedPoint.x, p.y - this.grabbedPoint.y);
          const influence = Math.max(0.45, 1 - d / 160);
          p.setVelocity(
            p.vx * (1 - influence) + vx * influence,
            p.vy * (1 - influence) + vy * influence
          );
        }
      }
    }
    this.grabbedPoint = null;
    if (this.alive && !this.hasImpaledPoint) {
      this.state = 'ragdoll';
      this.settleTimer = 0;
    }
  }

  scare(sourceX, fx, audio) {
    if (!this.alive || this.state === 'grabbed' || this.state === 'ragdoll' || this.state === 'impaled') return;
    this.panicTimer = rand(3.5, 6.0);
    this.state = 'panic';
    this.prop = null;
    this.facing = this.centerX >= sourceX ? 1 : -1;
    if (this.speechCooldown <= 0) {
      this.speechCooldown = rand(2.2, 4.5);
      fx.addSpeechPopup(this.head.x, this.head.y - 26, pick(PANIC_LINES), true);
      if (Math.random() < 0.35) audio.playScream(0.9);
    }
  }

  ignite(fx, audio) {
    if (this.onFire) return;
    this.onFire = true;
    this.prop = null;
    audio.playFireWhoosh();
    if (this.alive) {
      this.panicTimer = 6.0;
      if (this.state !== 'grabbed' && this.state !== 'impaled') {
        this.state = 'panic';
      }
      fx.addSpeechPopup(this.head.x, this.head.y - 28, pick(FIRE_LINES), true);
      audio.playScream(1.25);
    }
  }

  takeDamage(amount, hitPoint, nx, ny, fx, audio, onFirstDeath, opts = {}) {
    if (amount <= 0) return;

    this.hurtFlash = 0.25;
    this.bloodiness = Math.min(1, this.bloodiness + amount * 0.011);
    const wasAlive = this.alive;

    if (this.alive) {
      this.hp -= amount;
      this.dizzyTimer = Math.max(this.dizzyTimer, amount > 24 ? 1.8 : 0.7);
      this.panicTimer = Math.max(this.panicTimer, 4.5);
      if (amount > 16 && this.state !== 'grabbed' && this.state !== 'impaled') {
        this.state = 'ragdoll';
        this.prop = null;
        this.settleTimer = 0;
      }
    }

    // Visual blood burst & sound scaled by hit severity
    const intensity = Math.min(1.5, amount / 38);
    const pt = hitPoint || this.pelvis;
    const count = Math.round(4 + intensity * 10);
    fx.burstBlood(
      pt.x,
      pt.y,
      count,
      nx * (110 + intensity * 140),
      ny * (110 + intensity * 140) - 50,
      210 + intensity * 130,
      0.75 + intensity * 0.28
    );

    if (!opts.silentSplat) {
      audio.playSplat(intensity);
    }
    if (amount > 32) {
      audio.playCrunch();
      fx.shake(Math.min(12, amount * 0.14));
      if (!opts.noPopup) {
        fx.addImpactPopup(pt.x, pt.y - 18, opts.popupText || pick(SPLAT_WORDS));
      }
    }

    // Check death
    if (wasAlive && this.hp <= 0) {
      this.die(fx, audio, onFirstDeath);
    } else if (wasAlive && amount > 18 && Math.random() < 0.45) {
      audio.playScream(1.1);
    }

    // Brutal impacts can pop off a limb or head!
    if ((amount > 62 || (!wasAlive && amount > 46)) && !opts.noAutoSever) {
      const candidate = this._closestTearGroup(pt);
      if (candidate && Math.random() < (amount > 85 ? 0.65 : 0.32)) {
        this.severJoint(candidate, fx, audio, onFirstDeath);
      }
    }
  }

  die(fx, audio, onFirstDeath) {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.prop = null;
    this.state = this.hasImpaledPoint ? 'impaled' : 'dead';
    this.deathTimer = 0;
    if (!this.countedDead) {
      this.countedDead = true;
      if (onFirstDeath) onFirstDeath(this);
    }
  }

  _closestTearGroup(pt) {
    const options = [];
    if (!this.severed.neck && (pt === this.head || pt === this.hatTip)) options.push('neck');
    if (!this.severed.lArm && (pt === this.lElbow || pt === this.lHand)) options.push('lArm');
    if (!this.severed.rArm && (pt === this.rElbow || pt === this.rHand)) options.push('rArm');
    if (!this.severed.lLeg && (pt === this.lKnee || pt === this.lFoot)) options.push('lLeg');
    if (!this.severed.rLeg && (pt === this.rKnee || pt === this.rFoot)) options.push('rLeg');
    if (options.length > 0) return options[0];

    // Otherwise pick any intact limb
    const intact = ['lArm', 'rArm', 'lLeg', 'rLeg', 'neck'].filter((g) => !this.severed[g]);
    return intact.length ? pick(intact) : null;
  }

  severJoint(group, fx, audio, onFirstDeath) {
    if (this.severed[group]) return false;
    const nowSec = performance.now() * 0.001;
    if (nowSec - this.lastSeverTime < 0.22) return false;
    this.lastSeverTime = nowSec;
    this.severed[group] = true;
    this.bloodiness = 1;

    // Identify the primary stick & socket to split
    let mainStick = null;
    for (const st of this.sticks) {
      if (st.tearGroup === group && st.structural && !st.broken) {
        mainStick = st;
        break;
      }
    }
    if (!mainStick) return false;

    // Break all non-structural braces in this group
    for (const st of this.sticks) {
      if (st.tearGroup === group && !st.structural) {
        st.broken = true;
      }
    }

    const socket = mainStick.a; // body side (neck or pelvis)
    const distal = mainStick.b; // limb side (head, elbow, knee, or pelvis for waist)

    // Create a detached stump Verlet point right where the break occurred
    const stump = new VerletPoint(
      socket.x + (distal.x - socket.x) * 0.25,
      socket.y + (distal.y - socket.y) * 0.25,
      5 * this.scale,
      0.45,
      `${group}Stump`
    );
    stump.isStump = true;
    stump.bleedTimer = 3.2;
    socket.bleedTimer = 3.2;
    this.points.push(stump);

    // Pop impulse pushing limb away from body
    const dx = distal.x - socket.x;
    const dy = distal.y - socket.y;
    const len = Math.hypot(dx, dy) || 1;
    const popX = (dx / len) * 6 + rand(-4, 4);
    const popY = (dy / len) * 6 - rand(3, 8);
    stump.setVelocity(distal.vx + popX, distal.vy + popY);
    distal.addImpulse(popX * 0.8, popY * 0.8);

    if (group === 'neck') {
      mainStick.broken = true;
      this.neckHeadAnchor = stump;
      this.head.bleedTimer = 3.0;
      this.die(fx, audio, onFirstDeath);
    } else if (group === 'waist') {
      mainStick.broken = true;
      this.pelvis.bleedTimer = 3.2;
      this.die(fx, audio, onFirstDeath);
    } else {
      // Re-attach the severed limb's upper segment to its new stump so the limb remains intact as a floppy severed arm/leg!
      mainStick.a = stump;
      mainStick.length *= 0.78;
      if (group === 'lArm') this.lArmShoulder = stump;
      if (group === 'rArm') this.rArmShoulder = stump;
      if (group === 'lLeg') this.lLegHip = stump;
      if (group === 'rLeg') this.rLegHip = stump;

      // Losing a limb is fatal (shock/blood loss)
      this.hp -= 80;
      if (this.hp <= 0) {
        this.die(fx, audio, onFirstDeath);
      }
    }

    fx.burstBlood(socket.x, socket.y, 16, popX * 35, popY * 35 - 110, 340, 0.95);
    fx.splatRoom(socket.x, socket.y, rand(9, 14), popX * 26, popY * 26, true);
    fx.shake(8);
    fx.addImpactPopup(socket.x, socket.y - 24, group === 'neck' ? 'POP!' : 'RIP!', '#ff2424');
    audio.playTear();
    return true;
  }

  // Impale a node onto a candy-cane spike
  impaleOn(pt, spike, fx, audio, onFirstDeath) {
    if (pt.impaledOn) return;
    pt.impaledOn = spike;
    pt.pinned = true;
    pt.x = spike.tipX;
    pt.y = spike.tipY + 6;
    pt.oldX = pt.x;
    pt.oldY = pt.y;
    pt.bleedTimer = 4.0;
    this.hasImpaledPoint = true;
    this.prop = null;

    audio.playImpale();
    fx.burstBlood(spike.tipX, spike.tipY, 24, 0, -140, 320, 1.1);
    fx.splatRoom(spike.tipX, spike.tipY + 4, 15, 0, 120, true);
    fx.addImpactPopup(spike.tipX, spike.tipY - 26, 'SKEWERED!', '#ff2e2e');
    fx.shake(8);

    if (pt === this.head || pt === this.neck || pt === this.pelvis) {
      this.die(fx, audio, onFirstDeath);
    } else {
      this.takeDamage(45, pt, 0, -1, fx, audio, onFirstDeath, { silentSplat: true, noPopup: true });
      if (this.alive) this.state = 'impaled';
    }
  }

  unimpalePoint(pt, fx, audio) {
    if (!pt.impaledOn) return;
    pt.impaledOn = null;
    pt.pinned = false;
    pt.bleedTimer = 2.5;
    this.hasImpaledPoint = this.points.some((p) => p.impaledOn !== null);
    audio.playSplat(0.9);
    fx.burstBlood(pt.x, pt.y, 14, 0, -90, 220, 0.9);
  }

  // Find closest grabbable point within radius
  findGrabbablePoint(wx, wy, maxDist = 34) {
    let best = null;
    let bestDist = maxDist;
    for (const p of this.points) {
      if (p === this.hatTip) continue;
      const d = Math.hypot(p.x - wx, p.y - wy) - p.radius * 0.45;
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  // Softly guide ragdoll skeleton into cheerful walking/working/panicking animation
  _applyActivePose(dt, floorY, walkMinX, walkMaxX, fx, audio) {
    const s = this.scale;
    this.stateTimer -= dt;
    this.speechCooldown -= dt;

    if (this.panicTimer > 0) {
      this.panicTimer -= dt;
      if (this.panicTimer <= 0 && !this.onFire) {
        this.state = 'walk';
        this.stateTimer = rand(2.0, 4.5);
      }
    }

    // Decide AI transitions when calm
    if (this.state === 'walk' || this.state === 'work') {
      if (this.stateTimer <= 0) {
        if (this.state === 'walk' && Math.random() < 0.42) {
          this.state = 'work';
          this.stateTimer = rand(1.6, 3.4);
          if (!this.prop && Math.random() < 0.6) this.prop = 'hammer';
        } else {
          this.state = 'walk';
          this.stateTimer = rand(2.2, 5.0);
          if (Math.random() < 0.45) this.facing *= -1;
        }
      }
      // Occasional cheerful musical note or quip
      if (this.speechCooldown <= 0 && Math.random() < 0.015) {
        this.speechCooldown = rand(5.0, 10.0);
        fx.addSpeechPopup(this.head.x, this.head.y - 26, pick(CHEERFUL_LINES), false);
      }
    }

    const isPanicking = this.state === 'panic' || this.onFire;
    const isMoving = this.state === 'walk' || isPanicking;
    const speed = isPanicking ? 175 : 58;
    const stepFreq = isPanicking ? 15.5 : 6.6;

    // Anchor root X on the ground
    let rootX = this.pelvis.x;
    if (isMoving) {
      rootX += this.facing * speed * dt;
      if (rootX < walkMinX) {
        rootX = walkMinX;
        this.facing = 1;
      } else if (rootX > walkMaxX) {
        rootX = walkMaxX;
        this.facing = -1;
      }
      this.walkPhase += stepFreq * dt;
    } else {
      // Gentle idle / hammering bob
      this.walkPhase += 4.5 * dt;
    }

    const bounce = isMoving ? Math.abs(Math.sin(this.walkPhase)) * (isPanicking ? 7.5 : 4.2) * s : Math.sin(this.walkPhase) * 1.6 * s;
    const lean = isMoving ? this.facing * (isPanicking ? 7 : 2.5) * s : 0;

    const footBaseY = floorY - 6.5 * s;
    const pelvisTargetX = rootX;
    const pelvisTargetY = footBaseY - 33 * s - bounce;
    const neckTargetX = pelvisTargetX + lean;
    const neckTargetY = pelvisTargetY - 26 * s;
    const headTargetX = neckTargetX + lean * 0.4;
    const headTargetY = neckTargetY - 17 * s;

    const stride = isMoving ? Math.sin(this.walkPhase) * (isPanicking ? 17 : 12) * s : 0;
    const lLift = isMoving ? Math.max(0, Math.cos(this.walkPhase)) * (isPanicking ? 11 : 6.5) * s : 0;
    const rLift = isMoving ? Math.max(0, -Math.cos(this.walkPhase)) * (isPanicking ? 11 : 6.5) * s : 0;

    const lFootX = pelvisTargetX - 6 * s + stride;
    const lFootY = footBaseY - lLift;
    const rFootX = pelvisTargetX + 6 * s - stride;
    const rFootY = footBaseY - rLift;

    // Arm targets
    let lHandX, lHandY, rHandX, rHandY;
    if (isPanicking) {
      // Frantic arms waving overhead!
      const wave = Math.sin(this.walkPhase * 1.4) * 14 * s;
      lHandX = neckTargetX - 18 * s + wave * 0.4;
      lHandY = neckTargetY - 22 * s + Math.abs(wave) * 0.5;
      rHandX = neckTargetX + 18 * s - wave * 0.4;
      rHandY = neckTargetY - 22 * s + Math.abs(wave) * 0.5;
    } else if (this.state === 'work') {
      // Cute hammering motion!
      const hammerSwing = Math.sin(this.walkPhase * 2.2);
      lHandX = neckTargetX - 12 * s * this.facing;
      lHandY = neckTargetY + 14 * s;
      rHandX = neckTargetX + (18 + hammerSwing * 5) * s * this.facing;
      rHandY = neckTargetY + (2 - hammerSwing * 14) * s;
    } else if (this.prop === 'gift') {
      // Holding a cute wrapped gift in front
      lHandX = neckTargetX + 12 * s * this.facing;
      lHandY = neckTargetY + 14 * s;
      rHandX = neckTargetX + 19 * s * this.facing;
      rHandY = neckTargetY + 12 * s;
    } else {
      // Happy arm swing while waddling
      const swing = Math.sin(this.walkPhase) * 12 * s;
      lHandX = neckTargetX - 14 * s - swing;
      lHandY = neckTargetY + 21 * s;
      rHandX = neckTargetX + 14 * s + swing;
      rHandY = neckTargetY + 21 * s;
    }

    const pull = (pt, tx, ty, k) => {
      if (pt.pinned) return;
      const dx = tx - pt.x;
      const dy = ty - pt.y;
      pt.x += dx * k;
      pt.y += dy * k;
      // Dampen old position slightly so pose stays silky smooth
      pt.oldX += dx * k * 0.72;
      pt.oldY += dy * k * 0.72;
    };

    pull(this.pelvis, pelvisTargetX, pelvisTargetY, 0.32);
    pull(this.neck, neckTargetX, neckTargetY, 0.34);
    if (!this.severed.neck) pull(this.head, headTargetX, headTargetY, 0.36);
    if (!this.severed.lLeg) pull(this.lFoot, lFootX, lFootY, 0.34);
    if (!this.severed.rLeg) pull(this.rFoot, rFootX, rFootY, 0.34);
    if (!this.severed.lArm) pull(this.lHand, lHandX, lHandY, 0.28);
    if (!this.severed.rArm) pull(this.rHand, rHandX, rHandY, 0.28);

    // Floppy hat gently trails opposite movement
    const hatTargetX = this.head.x - this.facing * 14 * s;
    const hatTargetY = this.head.y - 26 * s;
    pull(this.hatTip, hatTargetX, hatTargetY, 0.14);
  }

  update(dt, env, fx, audio, onFirstDeath) {
    const { worldW, floorY, ceilingY, walkMinX, walkMaxX, sign, workbench, fireplace, sawblade, spikes } = env;

    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.dizzyTimer > 0) this.dizzyTimer = Math.max(0, this.dizzyTimer - dt);

    // Fire burning logic
    if (this.onFire) {
      this.burnAmount = Math.min(1, this.burnAmount + dt * 0.28);
      if (Math.random() < 0.65) {
        const p = pick([this.pelvis, this.neck, this.head]);
        fx.emitFlame(p.x, p.y, 1);
      }
      if (Math.random() < 0.32) {
        fx.emitSmoke(this.head.x, this.head.y - 10, 1);
      }
      if (Math.random() < 0.08 && Math.abs(this.pelvis.y - floorY) < 42) {
        fx.scorchRoom(this.pelvis.x, floorY + 2, rand(10, 20));
      }
      if (this.alive) {
        this.hp -= dt * 36;
        if (this.hp <= 0) {
          this.die(fx, audio, onFirstDeath);
          fx.addImpactPopup(this.head.x, this.head.y - 26, 'CRISPY!', '#ff9e00');
        }
      } else if (this.burnAmount >= 1 && Math.random() < 0.015) {
        // Eventually flames burn down to smoldering smoke
        this.onFire = false;
      }
    }

    // Bleeding stumps & dead pooling
    for (const p of this.points) {
      if (p.bleedTimer > 0) {
        p.bleedTimer -= dt;
        if (Math.random() < 0.32) {
          fx.sprayBlood(p.x, p.y, rand(-0.6, 0.6), rand(-1.0, -0.1), 1, rand(90, 220));
        }
      }
    }

    if (!this.alive) {
      this.deathTimer += dt;
      // Slow expanding blood puddle under corpse on floor
      if (this.deathTimer < 6.0 && this.bloodiness > 0.25 && Math.abs(this.pelvis.y - floorY) < 28) {
        this.poolTimer -= dt;
        if (this.poolTimer <= 0) {
          this.poolTimer = 0.28;
          fx.poolFloor(this.pelvis.x + rand(-14, 14), floorY + 2, 10 + this.deathTimer * 5.2);
        }
      }
    }

    // Step 1: Integrate all Verlet points
    const isActiveAI = this.alive && (this.state === 'walk' || this.state === 'work' || this.state === 'panic');
    const gravScale = isActiveAI ? 0.35 : 1.0;
    for (const p of this.points) {
      p.integrate(dt, gravScale, isActiveAI ? 0.92 : 0.994);
    }

    // Step 2: Apply cheerful/panicked walking posture if standing & alive
    if (isActiveAI) {
      this._applyActivePose(dt, floorY, walkMinX, walkMaxX, fx, audio);
    }

    // Step 3: Solve constraints (7 iterations for rock-solid limbs)
    for (let iter = 0; iter < 7; iter++) {
      for (const st of this.sticks) {
        st.solve();
      }
      // Keep impaled points locked to their spike tips
      for (const p of this.points) {
        if (p.impaledOn) {
          p.x = p.impaledOn.tipX;
          p.y = p.impaledOn.tipY + 6;
          p.oldX = p.x;
          p.oldY = p.y;
        }
      }
    }

    // Step 4: Collisions with room boundaries, workbench, countdown sign, and hazards!
    const nowSec = performance.now() * 0.001;
    let maxSpeedSq = 0;

    for (const p of this.points) {
      if (p.pinned) continue;
      const vx = p.vx;
      const vy = p.vy;
      const spdSq = vx * vx + vy * vy;
      if (spdSq > maxSpeedSq) maxSpeedSq = spdSq;

      const handleSurfaceImpact = (impactPxPerSec, nx, ny, hitSign = null) => {
        if (impactPxPerSec < 430) return;
        if (nowSec - p.lastImpactTime < 0.09) return;
        p.lastImpactTime = nowSec;

        const dmg = (impactPxPerSec - 370) * 0.068;
        this.takeDamage(dmg, p, nx, ny, fx, audio, onFirstDeath);

        if (hitSign) {
          audio.playSignBonk();
          if (dmg > 8) {
            fx.splatSign(hitSign.localX, hitSign.localY, Math.min(24, 7 + dmg * 0.35), vx * 12, vy * 12);
          }
        } else if (dmg > 8) {
          fx.splatRoom(p.x, p.y, Math.min(26, 7 + dmg * 0.36), vx * 12, vy * 12, ny === 0);
        }
      };

      // Floor collision
      const floorLimit = floorY - p.radius;
      if (p.y > floorLimit) {
        const impact = (vy / FIXED_DT);
        p.y = floorLimit;
        p.oldY = p.y + vy * 0.34;
        // Floor friction + bloody drag smear!
        const slideVx = (p.x - p.oldX);
        p.oldX = p.x - slideVx * 0.78;
        if ((this.bloodiness > 0.35 || p.bleedTimer > 0) && Math.abs(slideVx) > 2.2) {
          fx.smearRoom(p.x - slideVx, floorY + 1, p.x, floorY + 1, p.radius * 0.9, 0.42);
        }
        if (impact > 430 && !isActiveAI) {
          handleSurfaceImpact(impact, 0, -1);
        }
      }

      // Ceiling collision
      const ceilLimit = ceilingY + p.radius;
      if (p.y < ceilLimit) {
        const impact = (-vy / FIXED_DT);
        p.y = ceilLimit;
        p.oldY = p.y + vy * 0.45;
        if (impact > 430) {
          handleSurfaceImpact(impact, 0, 1);
        }
      }

      // Left wall
      const leftLimit = 14 + p.radius;
      if (p.x < leftLimit) {
        const impact = (-vx / FIXED_DT);
        p.x = leftLimit;
        p.oldX = p.x + vx * 0.45;
        if ((this.bloodiness > 0.35 || p.bleedTimer > 0) && Math.abs(vy) > 2.0) {
          fx.smearRoom(12, p.y - vy, 12, p.y, p.radius * 0.9, 0.42);
        }
        if (impact > 430) {
          handleSurfaceImpact(impact, 1, 0);
        }
      }

      // Right wall
      const rightLimit = worldW - 14 - p.radius;
      if (p.x > rightLimit) {
        const impact = (vx / FIXED_DT);
        p.x = rightLimit;
        p.oldX = p.x + vx * 0.45;
        if ((this.bloodiness > 0.35 || p.bleedTimer > 0) && Math.abs(vy) > 2.0) {
          fx.smearRoom(worldW - 12, p.y - vy, worldW - 12, p.y, p.radius * 0.9, 0.42);
        }
        if (impact > 430) {
          handleSurfaceImpact(impact, -1, 0);
        }
      }

      // Workbench top platform collision (one-way from above + front edge when ragdolling)
      if (workbench && !isActiveAI) {
        const wb = workbench;
        if (p.x > wb.x - p.radius && p.x < wb.x + wb.w + p.radius) {
          const prevBottom = p.oldY + p.radius;
          const currBottom = p.y + p.radius;
          if (prevBottom <= wb.topY + 14 && currBottom >= wb.topY && vy >= 0) {
            const impact = vy / FIXED_DT;
            p.y = wb.topY - p.radius;
            p.oldY = p.y + vy * 0.32;
            p.oldX = p.x - (p.x - p.oldX) * 0.8;
            if (impact > 430) handleSurfaceImpact(impact, 0, -1);
          }
        }
      }

      // Swinging Countdown Sign collision!
      if (sign && !isActiveAI) {
        const hit = sign.collidePoint(p, 0.45);
        if (hit && hit.impactSpeed > 320) {
          handleSurfaceImpact(hit.impactSpeed * 1.15, hit.nx, hit.ny, hit);
        }
      }

      // HAZARD 1: Roaring Stone Fireplace!
      if (fireplace) {
        if (
          p.x > fireplace.fireX &&
          p.x < fireplace.fireX + fireplace.fireW &&
          p.y > fireplace.fireY &&
          p.y < fireplace.fireY + fireplace.fireH
        ) {
          this.ignite(fx, audio);
        }
      }

      // HAZARD 2: Spinning Toy-Making Sawblade!
      if (sawblade && p !== this.hatTip) {
        const dx = p.x - sawblade.cx;
        const dy = p.y - sawblade.cy;
        const dist = Math.hypot(dx, dy);
        if (dist < sawblade.r + p.radius + 2) {
          // Shred & launch off the spinning blade!
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          // Tangential spin fling + push out
          p.x = sawblade.cx + nx * (sawblade.r + p.radius + 4);
          p.y = sawblade.cy + ny * (sawblade.r + p.radius + 4);
          p.setVelocity(nx * 10 - ny * 14, ny * 10 + nx * 14 - 8);

          if (nowSec - p.lastImpactTime > 0.24) {
            p.lastImpactTime = nowSec;
            audio.playSawHit();
            fx.burstSparks(sawblade.cx + nx * sawblade.r, sawblade.cy + ny * sawblade.r, 10);
            fx.sprayBlood(p.x, p.y, nx - ny * 0.5, ny + nx * 0.5 - 0.5, 11, 420);
            fx.splatRoom(p.x + rand(-20, 20), p.y - rand(10, 38), rand(7, 12), nx * 160, -150, true);
            fx.shake(7);
            fx.addImpactPopup(sawblade.cx, sawblade.cy - 44, 'BZZZT!', '#ffea00');

            // Immediately sever whichever limb touched the saw!
            const group = this._closestTearGroup(p);
            if (group) {
              this.severJoint(group, fx, audio, onFirstDeath);
            } else {
              this.takeDamage(55, p, nx, ny, fx, audio, onFirstDeath, { silentSplat: true, noPopup: true, noAutoSever: true });
            }
          }
        }
      }

      // HAZARD 3: Festive Candy-Cane Spikes!
      if (spikes && !isActiveAI && p !== this.hatTip && !p.impaledOn && this.grabbedPoint !== p) {
        const speedPx = Math.hypot(vx, vy) / FIXED_DT;
        if (speedPx > 190 && (p === this.pelvis || p === this.neck || p === this.head || p === this.lKnee || p === this.rKnee)) {
          for (const sp of spikes) {
            const d = Math.hypot(p.x - sp.tipX, p.y - sp.tipY);
            if (d < 17) {
              this.impaleOn(p, sp, fx, audio, onFirstDeath);
              break;
            }
          }
        }
      }
    }

    // Recovery from ragdoll if still alive & settled on floor
    if (this.alive && this.state === 'ragdoll' && !this.hasImpaledPoint) {
      const nearFloor = Math.abs(this.pelvis.y - (floorY - 26 * this.scale)) < 42 || Math.abs(this.lFoot.y - floorY) < 18;
      if (maxSpeedSq < 3.2 && nearFloor) {
        this.settleTimer += dt;
        if (this.settleTimer > 1.05 && this.dizzyTimer < 0.4) {
          this.state = this.panicTimer > 0 ? 'panic' : 'walk';
          this.settleTimer = 0;
        }
      } else {
        this.settleTimer = Math.max(0, this.settleTimer - dt * 0.5);
      }
    }
  }

  // ---- Hand-drawn storybook cartoon rendering ----
  render(ctx, time) {
    const s = this.scale;
    const burn = this.burnAmount;

    const shadeColor = (hex) => {
      if (burn < 0.08) return hex;
      // Blend toward crispy charcoal brown
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const t = Math.min(0.84, burn * 0.88);
      const nr = Math.round(r * (1 - t) + 38 * t);
      const ng = Math.round(g * (1 - t) + 27 * t);
      const nb = Math.round(b * (1 - t) + 24 * t);
      return `rgb(${nr},${ng},${nb})`;
    };

    const tunicCol = shadeColor(this.palette.tunic);
    const trimCol = shadeColor(this.palette.trim);
    const hatCol = shadeColor(this.palette.hat);
    const skinCol = shadeColor(this.skin);
    const pantsCol = shadeColor(this.palette.pants);
    const stripeCol = shadeColor(this.palette.stripe);
    const shoeCol = shadeColor(this.palette.shoe);

    // Helper: draw a chunky ink-outlined cartoon limb segment
    const drawLimb = (a, b, width, color, striped = false) => {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(ang);

      // Thick dark ink outer stroke
      ctx.lineCap = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = width + 5.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();

      // Inner fill
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();

      // Candy stripes for stockings!
      if (striped && len > 6) {
        ctx.strokeStyle = stripeCol;
        ctx.lineWidth = width * 0.86;
        ctx.lineCap = 'butt';
        const step = 6.5 * s;
        for (let x = 3 * s; x < len - 2 * s; x += step * 2) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(Math.min(len - 1, x + step), 0);
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    // Helper: draw cute cartoon severed stump with tiny bone nub!
    const drawStump = (pt) => {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.fillStyle = '#c41017';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tiny white cartoon bone center
      ctx.fillStyle = '#fff5e6';
      ctx.beginPath();
      ctx.arc(0, 0, 2.3 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // Helper: curly-toed elf shoe
    const drawShoe = (knee, foot) => {
      const ang = Math.atan2(foot.y - knee.y, foot.x - knee.x) - Math.PI * 0.5;
      ctx.save();
      ctx.translate(foot.x, foot.y);
      ctx.rotate(ang);
      const dir = this.facing;
      ctx.scale(dir, 1);

      ctx.fillStyle = shoeCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-6 * s, -4 * s);
      ctx.lineTo(8 * s, -3 * s);
      ctx.quadraticCurveTo(15 * s, -3 * s, 14 * s, -9 * s);
      ctx.quadraticCurveTo(11 * s, -6 * s, 9 * s, 4 * s);
      ctx.lineTo(-7 * s, 4 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny jingle bell on shoe toe!
      ctx.fillStyle = shadeColor('#f4c542');
      ctx.beginPath();
      ctx.arc(14 * s, -9 * s, 2.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // 1. Back leg (left)
    drawLimb(this.lLegHip, this.lKnee, 7.5 * s, pantsCol, true);
    drawLimb(this.lKnee, this.lFoot, 7.0 * s, pantsCol, true);
    drawShoe(this.lKnee, this.lFoot);

    // 2. Back arm (left)
    drawLimb(this.lArmShoulder, this.lElbow, 7 * s, tunicCol, false);
    drawLimb(this.lElbow, this.lHand, 6.2 * s, tunicCol, false);
    // Cute mitten/hand
    ctx.fillStyle = skinCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(this.lHand.x, this.lHand.y, 4.8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 3. Front leg (right)
    drawLimb(this.rLegHip, this.rKnee, 7.5 * s, pantsCol, true);
    drawLimb(this.rKnee, this.rFoot, 7.0 * s, pantsCol, true);
    drawShoe(this.rKnee, this.rFoot);

    // 4. Torso (cute trapezoid elf tunic + belt + zigzag collar)
    if (!this.severed.waist) {
      const tx = this.neck.x;
      const ty = this.neck.y;
      const px = this.pelvis.x;
      const py = this.pelvis.y;
      const torsoAng = Math.atan2(py - ty, px - tx) - Math.PI * 0.5;
      const torsoLen = Math.hypot(px - tx, py - ty);

      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(torsoAng);

      // Tunic body
      ctx.fillStyle = tunicCol;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-10 * s, -2 * s);
      ctx.lineTo(10 * s, -2 * s);
      ctx.lineTo(14.5 * s, torsoLen + 5 * s);
      ctx.lineTo(-14.5 * s, torsoLen + 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Black leather belt + gold buckle
      const beltY = torsoLen * 0.68;
      ctx.fillStyle = '#2d1b14';
      ctx.fillRect(-13 * s, beltY - 3 * s, 26 * s, 6.5 * s);
      ctx.fillStyle = shadeColor('#f4c542');
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.fillRect(-4.5 * s, beltY - 4 * s, 9 * s, 8.5 * s);
      ctx.strokeRect(-4.5 * s, beltY - 4 * s, 9 * s, 8.5 * s);

      // Cute zigzag festive collar
      ctx.fillStyle = trimCol;
      ctx.beginPath();
      ctx.moveTo(-11 * s, -1 * s);
      ctx.lineTo(-6 * s, 8 * s);
      ctx.lineTo(0, 2 * s);
      ctx.lineTo(6 * s, 8 * s);
      ctx.lineTo(11 * s, -1 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Blood stains on tunic when injured
      if (this.bloodiness > 0.2) {
        ctx.fillStyle = 'rgba(185, 14, 20, 0.78)';
        ctx.beginPath();
        ctx.ellipse(3 * s, torsoLen * 0.45, 5.5 * s * this.bloodiness, 7 * s * this.bloodiness, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      // Split torso halves!
      drawStump(this.neck);
      drawStump(this.pelvis);
    }

    // Draw stumps for any severed limbs
    if (this.severed.neck) {
      drawStump(this.neck);
      drawStump(this.neckHeadAnchor);
    }
    if (this.severed.lArm) drawStump(this.lArmShoulder);
    if (this.severed.rArm) drawStump(this.rArmShoulder);
    if (this.severed.lLeg) drawStump(this.lLegHip);
    if (this.severed.rLeg) drawStump(this.rLegHip);

    // 5. Front arm (right) + cute prop (wooden toy hammer or wrapped gift)
    drawLimb(this.rArmShoulder, this.rElbow, 7 * s, tunicCol, false);
    drawLimb(this.rElbow, this.rHand, 6.2 * s, tunicCol, false);
    ctx.fillStyle = skinCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(this.rHand.x, this.rHand.y, 4.8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (this.prop === 'hammer' && !this.severed.rArm) {
      ctx.save();
      ctx.translate(this.rHand.x, this.rHand.y);
      const hang = Math.atan2(this.rHand.y - this.rElbow.y, this.rHand.x - this.rElbow.x);
      ctx.rotate(hang - 0.5 * this.facing);
      // Wooden handle
      ctx.fillStyle = '#b97b45';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.fillRect(-2 * s, -16 * s, 4 * s, 18 * s);
      ctx.strokeRect(-2 * s, -16 * s, 4 * s, 18 * s);
      // Mallet head
      ctx.fillStyle = '#d9382e';
      ctx.beginPath();
      ctx.roundRect(-8 * s, -22 * s, 16 * s, 8 * s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (this.prop === 'gift' && !this.severed.rArm) {
      const gx = (this.lHand.x + this.rHand.x) * 0.5;
      const gy = (this.lHand.y + this.rHand.y) * 0.5 - 4 * s;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.fillStyle = this.giftColor;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-10 * s, -10 * s, 20 * s, 18 * s, 3);
      ctx.fill();
      ctx.stroke();
      // Ribbon
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(-2.5 * s, -10 * s, 5 * s, 18 * s);
      ctx.fillRect(-10 * s, -3 * s, 20 * s, 4.5 * s);
      ctx.restore();
    }

    // 6. Head, pointy elf ears, expressive cartoon face & floppy pointy hat!
    const headAng = this.severed.neck
      ? Math.atan2(this.hatTip.y - this.head.y, this.hatTip.x - this.head.x) + Math.PI * 0.5
      : Math.atan2(this.head.y - this.neck.y, this.head.x - this.neck.x) + Math.PI * 0.5;

    ctx.save();
    ctx.translate(this.head.x, this.head.y);
    ctx.rotate(headAng);

    // Pointy elf ears sticking out both sides
    ctx.fillStyle = skinCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 12 * s, -2 * s);
      ctx.lineTo(dir * 22 * s, -7 * s);
      ctx.lineTo(dir * 13 * s, 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Big round adorable storybook head
    ctx.fillStyle = this.hurtFlash > 0 ? '#ffb5b5' : skinCol;
    ctx.beginPath();
    ctx.arc(0, 0, 14.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute hair bangs peeking under hat
    ctx.fillStyle = shadeColor(this.hair);
    ctx.beginPath();
    ctx.arc(0, -3 * s, 14 * s, Math.PI * 1.08, Math.PI * 1.92);
    ctx.quadraticCurveTo(4 * s, -5 * s, 0, -9 * s);
    ctx.quadraticCurveTo(-5 * s, -5 * s, -13 * s, -7 * s);
    ctx.fill();

    // Rosy cartoon cheeks (unless dead/charred)
    if (this.alive && burn < 0.5) {
      ctx.fillStyle = 'rgba(240, 98, 114, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-7.5 * s, 4.2 * s, 3.2 * s, 2.1 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(7.5 * s, 4.2 * s, 3.2 * s, 2.1 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Facial expressions!
    const eyeShift = this.facing * 1.8 * s;
    if (!this.alive) {
      // DEAD: classic cartoon X_X eyes + floppy pink tongue sticking out!
      ctx.strokeStyle = burn > 0.5 ? '#f5efe6' : INK;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2.8 * s, -3 * s);
        ctx.lineTo(ex + 2.8 * s, 2.6 * s);
        ctx.moveTo(ex + 2.8 * s, -3 * s);
        ctx.lineTo(ex - 2.8 * s, 2.6 * s);
        ctx.stroke();
      }
      // Open mouth + tongue
      ctx.fillStyle = '#5c1216';
      ctx.beginPath();
      ctx.ellipse(eyeShift, 7.2 * s, 4.5 * s, 3 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff6b81';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(eyeShift + 2 * s, 10 * s, 3 * s, 4.2 * s, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (this.state === 'grabbed' || this.state === 'panic' || this.state === 'impaled' || this.onFire) {
      // TERRIFIED: huge cartoon O_O saucer eyes + screaming mouth!
      for (const ex of [-5.2 * s + eyeShift, 5.2 * s + eyeShift]) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ex, -0.8 * s, 4.2 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Tiny trembling pupils
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex + Math.sin(time * 40) * 0.8, -0.8 * s, 1.5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      // Screaming O mouth
      ctx.fillStyle = '#6e1418';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(eyeShift, 7.2 * s, 4.2 * s, 5.0 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (this.dizzyTimer > 0) {
      // DAZED: spiral / uneven eyes + wavy grimace
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.beginPath();
        ctx.arc(ex, -0.5 * s, 3.2 * s, 0, Math.PI * 1.5);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4 * s + eyeShift, 7 * s);
      ctx.quadraticCurveTo(eyeShift, 4.5 * s, 4 * s + eyeShift, 7 * s);
      ctx.stroke();
    } else {
      // HAPPY & WHOLESOME: sparkling cartoon eyes + sweet grin!
      for (const ex of [-5 * s + eyeShift, 5 * s + eyeShift]) {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(ex, -0.6 * s, 2.6 * s, 0, Math.PI * 2);
        ctx.fill();
        // Little white sparkle
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex - 0.8 * s, -1.6 * s, 1.0 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      // Big cheerful smile
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(eyeShift, 3.8 * s, 4.5 * s, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    // Blood smudge on face if bloody
    if (this.bloodiness > 0.35) {
      ctx.fillStyle = 'rgba(195, 16, 22, 0.72)';
      ctx.beginPath();
      ctx.arc(-6 * s, -4 * s, 3.6 * s * this.bloodiness, 0, Math.PI * 2);
      ctx.fill();
    }

    // White fluffy hat brim
    ctx.fillStyle = shadeColor('#fff8eb');
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-15 * s, -15 * s, 30 * s, 7.5 * s, 4 * s);
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // 7. Floppy Pointy Elf Hat Cone (drawn in world space connecting head rim -> floppy hatTip!)
    const rimLeftX = this.head.x + Math.cos(headAng) * (-13 * s) - Math.sin(headAng) * (-12 * s);
    const rimLeftY = this.head.y + Math.sin(headAng) * (-13 * s) + Math.cos(headAng) * (-12 * s);
    const rimRightX = this.head.x + Math.cos(headAng) * (13 * s) - Math.sin(headAng) * (-12 * s);
    const rimRightY = this.head.y + Math.sin(headAng) * (13 * s) + Math.cos(headAng) * (-12 * s);

    ctx.save();
    ctx.fillStyle = hatCol;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(rimLeftX, rimLeftY);
    ctx.lineTo(this.hatTip.x, this.hatTip.y);
    ctx.lineTo(rimRightX, rimRightY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fluffy white pom-pom at hatTip
    ctx.fillStyle = shadeColor('#fff8eb');
    ctx.beginPath();
    ctx.arc(this.hatTip.x, this.hatTip.y, 5.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 8. Spinning cartoon dizzy stars above head when stunned!
    if (this.alive && this.dizzyTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 5.2 + (i * Math.PI * 2) / 3;
        const sx = this.head.x + Math.cos(a) * 18 * s;
        const sy = this.head.y - 24 * s + Math.sin(a) * 5 * s;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = '#ffe066';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const sa = (k * 4 * Math.PI) / 5 - Math.PI / 2;
          const px = Math.cos(sa) * 4.5;
          const py = Math.sin(sa) * 4.5;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}
