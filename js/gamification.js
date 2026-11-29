// Dopamine Gamification Engine: Hidden-until-first-blood HUD, Combo Streaks,
// Reckoning Ranks, Trick Callouts, Escalating Toy Unlocks & localStorage Persistence
(function () {
  'use strict';

  const CR = (window.CR = window.CR || {});

  const STORAGE_KEY = 'cr_workshop_stats_v1';

  const RANKS = [
    { name: 'Nice',                pts: 0,     color: '#2b8a3e' },
    { name: 'Mischievous',         pts: 120,   color: '#e67700' },
    { name: 'Naughty',             pts: 550,   color: '#e8590c' },
    { name: 'Coal Baron',          pts: 1400,  color: '#d92626' },
    { name: 'Krampus',             pts: 3200,  color: '#b51220' },
    { name: 'Holiday Menace',      pts: 6500,  color: '#9c36b5' },
    { name: 'Sleigher',            pts: 11500, color: '#701a75' },
    { name: 'Christmas Reckoning', pts: 20000, color: '#2a1710' }
  ];

  // Crisp hand-drawn storybook SVG icons (zero missing emoji boxes on any OS!)
  const TOOL_SVGS = {
    grab: `<svg viewBox="0 0 28 28"><path d="M9 14V7a1.8 1.8 0 0 1 3.6 0v5M12.6 12V5.8a1.8 1.8 0 0 1 3.6 0V12M16.2 12V7.2a1.8 1.8 0 0 1 3.6 0v7.3c0 4.8-3 8.5-7.4 8.5-3.4 0-5.8-2.2-6.8-5.2L4.4 14a1.7 1.7 0 0 1 3-1.4L9 14Z" fill="#ffd8be" stroke="#2a1710" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
    bowling: `<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="10.5" fill="#d92626" stroke="#2a1710" stroke-width="2.3"/><path d="M4.2 14h19.6" stroke="#ffd43b" stroke-width="3"/><circle cx="11.5" cy="9.5" r="1.5" fill="#2a1710"/><circle cx="16.5" cy="9.5" r="1.5" fill="#2a1710"/><circle cx="14" cy="6.8" r="1.5" fill="#2a1710"/></svg>`,
    anvil: `<svg viewBox="0 0 28 28"><path d="M5 9h14l6 3.5-5 3.5 2.5 6H6.5L9 16 3.5 12Z" fill="#495057" stroke="#2a1710" stroke-width="2.3" stroke-linejoin="round"/><path d="M9 12.5h9" stroke="#ffe066" stroke-width="2" stroke-linecap="round"/></svg>`,
    saw: `<svg viewBox="0 0 28 28"><path d="M14 2.5 16.5 6 20.5 4.5 20.5 8.8 24.5 9.8 22.2 13.5 25.5 16 21.5 18 22.5 22 18.2 21.5 17 25.5 14 22.8 11 25.5 9.8 21.5 5.5 22 6.5 18 2.5 16 5.8 13.5 3.5 9.8 7.5 8.8 7.5 4.5 11.5 6Z" fill="#fff5f5" stroke="#2a1710" stroke-width="2" stroke-linejoin="round"/><circle cx="14" cy="14" r="5.5" fill="#e03131" stroke="#2a1710" stroke-width="1.8"/><circle cx="14" cy="14" r="2.2" fill="#ffd43b"/></svg>`,
    bomb: `<svg viewBox="0 0 28 28"><rect x="5" y="10" width="18" height="14" rx="2.5" fill="#e03131" stroke="#2a1710" stroke-width="2.2"/><path d="M14 10v14M5 17h18" stroke="#ffd43b" stroke-width="3.2"/><path d="M14 10c-2-4-6-3-5 0M14 10c2-4 6-3 5 0" fill="none" stroke="#ffd43b" stroke-width="2.4" stroke-linecap="round"/><circle cx="14" cy="4.5" r="2.6" fill="#ff922b" stroke="#2a1710" stroke-width="1.4"/></svg>`
  };

  // Active selectable tools on the bottom Chaos Toybox Dock
  const TOOLS = [
    { id: 'grab',    svg: TOOL_SVGS.grab,    name: 'Grab',      unlockPts: 0,    key: '1', hint: 'Grab & whip elves!' },
    { id: 'bowling', svg: TOOL_SVGS.bowling, name: 'Elf Ball',  unlockPts: 300,  key: '2', hint: 'Drag or tap to bowl elves!' },
    { id: 'anvil',   svg: TOOL_SVGS.anvil,   name: 'Anvil',     unlockPts: 1000, key: '3', hint: 'Tap anywhere to drop 10 tons!' },
    { id: 'saw',     svg: TOOL_SVGS.saw,     name: 'Saw Disc',  unlockPts: 2100, key: '4', hint: 'Swipe to fire ricocheting peppermint saws!' },
    { id: 'bomb',    svg: TOOL_SVGS.bomb,    name: 'Gift Bomb', unlockPts: 3200, key: '5', hint: 'Toss a curious present bomb!' }
  ];

  const HAZARD_UNLOCKS = {
    spikes: { pts: 600,  name: 'Candy-Cane Spikes', sub: 'Deploy razor peppermint spikes along the rafters & walls!' },
    rush:   { pts: 1500, name: 'Overtime Rush Bell', sub: 'Ring the bell to flood the workshop with fresh elves!' }
  };

  // Runtime state
  let revealed = false;
  let sceneClean = true; // True on load & right after Tidy Up so clock returns to sweet wholesome subtitle!
  let score = 0;
  let displayScore = 0;
  let sessionKills = 0;
  let rankIndex = 0;
  let combo = 0;
  let comboTimer = 0;
  const COMBO_WINDOW = 4.2;

  let activeTool = 'grab';
  const unlockedIds = new Set(['grab']);

  // Multi-kill rapid window tracking
  let recentKillCount = 0;
  let recentKillTimer = 0;

  // Persistent stats
  let stats = {
    bestScore: 0,
    bestCombo: 1,
    lifetimeKills: 0,
    highestRank: 0
  };

  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (typeof raw.bestScore === 'number') stats.bestScore = raw.bestScore;
    if (typeof raw.bestCombo === 'number') stats.bestCombo = Math.max(1, raw.bestCombo);
    if (typeof raw.lifetimeKills === 'number') stats.lifetimeKills = raw.lifetimeKills;
    if (typeof raw.highestRank === 'number') stats.highestRank = raw.highestRank;
  } catch (_) {}

  function saveStats() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    } catch (_) {}
  }

  // Banner toast queue so Rank Ups & Tool Unlocks never stomp on each other!
  const bannerQueue = [];
  let bannerActive = false;
  let bannerTimeout = null;

  // DOM refs
  let dom = {};

  function formatCompact(n) {
    if (n >= 10000) return (n / 1000).toFixed(1) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }

  function formatScore(n) {
    return Math.round(n).toLocaleString();
  }

  function showBanner(eyebrow, title, sub, styleClass) {
    // Collapse superseded rank-up banners so jumping multiple ranks always announces the highest!
    if (styleClass === 'rank-style') {
      for (let i = bannerQueue.length - 1; i >= 0; i--) {
        if (bannerQueue[i].styleClass === 'rank-style') bannerQueue.splice(i, 1);
      }
    }
    // Keep queue crisp (max 2 items) so old banners never linger long after action
    while (bannerQueue.length >= 2) bannerQueue.shift();
    bannerQueue.push({ eyebrow, title, sub, styleClass });
    if (!bannerActive) pumpBanner();
  }

  function pumpBanner() {
    if (!bannerQueue.length) {
      bannerActive = false;
      return;
    }
    bannerActive = true;
    const item = bannerQueue.shift();
    if (!dom.banner) return;

    dom.bannerEyebrow.textContent = item.eyebrow;
    dom.bannerTitle.textContent = item.title;
    dom.bannerSub.textContent = item.sub || '';
    dom.banner.className = 'banner-toast show ' + (item.styleClass || '');
    dom.banner.hidden = false;

    clearTimeout(bannerTimeout);
    bannerTimeout = setTimeout(() => {
      dom.banner.hidden = true;
      dom.banner.className = 'banner-toast';
      setTimeout(pumpBanner, 100);
    }, 1750);
  }

  function pushKillFeed(label, pts, tier) {
    if (!dom.killFeed || !revealed) return;
    const el = document.createElement('div');
    el.className = 'feed-item' + (tier === 'brutal' ? ' brutal' : tier === 'big' ? ' big' : '');
    el.innerHTML = `<span>${label}</span><span class="feed-pts">+${pts}</span>`;
    dom.killFeed.prepend(el);

    while (dom.killFeed.children.length > 4) {
      dom.killFeed.lastElementChild.remove();
    }

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 380);
    }, 2400);
  }

  function buildDock() {
    if (!dom.dockTools) return;
    dom.dockTools.innerHTML = '';
    TOOLS.forEach((tool) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-btn' + (tool.id === activeTool ? ' active' : '') + (unlockedIds.has(tool.id) ? '' : ' locked');
      btn.dataset.tool = tool.id;
      btn.title = `${tool.name} (${tool.key}) — ${tool.hint}`;
      btn.innerHTML = `
        <span class="dock-icon" aria-hidden="true">${tool.svg}</span>
        <span class="dock-name">${tool.name}</span>
        <span class="dock-lock">${formatCompact(tool.unlockPts)}</span>
      `;
      btn.addEventListener('click', () => {
        if (!unlockedIds.has(tool.id)) return;
        selectTool(tool.id);
      });
      dom.dockTools.appendChild(btn);
    });
  }

  function selectTool(id) {
    if (!unlockedIds.has(id)) return;
    activeTool = id;
    if (dom.dockTools) {
      const btns = dom.dockTools.querySelectorAll('.dock-btn');
      btns.forEach(b => b.classList.toggle('active', b.dataset.tool === id));
    }
    const canvas = document.getElementById('workshop');
    if (canvas) {
      canvas.classList.toggle('tool-aim', id !== 'grab');
    }
    if (CR.Audio) CR.Audio.doorJingle();
  }

  function revealHUD() {
    if (revealed) return;
    revealed = true;
    const app = document.getElementById('app');
    if (app) app.classList.remove('wholesome');

    const hint = document.getElementById('idle-hint');
    if (hint) hint.hidden = true;

    if (dom.hud) {
      dom.hud.hidden = false;
      dom.hud.classList.add('revealed');
    }
    if (dom.dock) {
      dom.dock.hidden = false;
      dom.dock.classList.add('revealed');
    }

    showBanner(
      'NAUGHTY LIST UPDATED',
      'FIRST BLOOD!',
      'Keep wrecking elves to unlock workshop chaos toys!',
      'rank-style'
    );
    updateHUDDOM();
  }

  function checkUnlocksAndRank() {
    // 1. Check Rank progression
    let newRank = 0;
    for (let i = RANKS.length - 1; i >= 0; i--) {
      if (score >= RANKS[i].pts) {
        newRank = i;
        break;
      }
    }
    if (newRank > rankIndex) {
      rankIndex = newRank;
      if (rankIndex > stats.highestRank) {
        stats.highestRank = rankIndex;
        saveStats();
      }
      if (CR.Audio) CR.Audio.fanfare(false);
      showBanner(
        'RECKONING RANK UP!',
        RANKS[rankIndex].name.toUpperCase(),
        rankIndex === RANKS.length - 1 ? 'Peak Holiday Carnage Achieved!' : 'The North Pole trembles…',
        'rank-style'
      );
    }

    // 2. Check Active Toy Unlocks!
    TOOLS.forEach((tool) => {
      if (!unlockedIds.has(tool.id) && score >= tool.unlockPts) {
        unlockedIds.add(tool.id);
        const btn = dom.dockTools && dom.dockTools.querySelector(`[data-tool="${tool.id}"]`);
        if (btn) {
          btn.classList.remove('locked');
          btn.classList.add('just-unlocked');
          setTimeout(() => btn.classList.remove('just-unlocked'), 900);
        }
        if (CR.Audio) CR.Audio.fanfare(true);
        showBanner('NEW CHAOS TOY UNLOCKED!', tool.name.toUpperCase(), tool.hint, 'unlock-style');
      }
    });

    // 3. Check Room Hazard / Action Unlocks (Spikes & Overtime Rush!)
    if (!unlockedIds.has('spikes') && score >= HAZARD_UNLOCKS.spikes.pts) {
      unlockedIds.add('spikes');
      if (dom.btnSpikes) {
        dom.btnSpikes.classList.remove('locked');
        dom.btnSpikes.classList.add('just-unlocked');
      }
      if (CR.Audio) CR.Audio.fanfare(true);
      showBanner('HAZARD UNLOCKED!', 'CANDY-CANE SPIKES', HAZARD_UNLOCKS.spikes.sub, 'unlock-style');
    }
    if (!unlockedIds.has('rush') && score >= HAZARD_UNLOCKS.rush.pts) {
      unlockedIds.add('rush');
      if (dom.btnRush) {
        dom.btnRush.classList.remove('locked');
        dom.btnRush.classList.add('just-unlocked');
      }
      if (CR.Audio) CR.Audio.fanfare(true);
      showBanner('ACTION UNLOCKED!', 'OVERTIME ELF RUSH', HAZARD_UNLOCKS.rush.sub, 'unlock-style');
    }
  }

  function addPoints(rawPts, label, x, y, isKill) {
    sceneClean = false;
    if (!revealed) revealHUD();

    // Increment combo streak!
    combo++;
    comboTimer = COMBO_WINDOW;
    if (combo > stats.bestCombo) {
      stats.bestCombo = combo;
    }

    const mult = Math.min(25, Math.max(1, combo));
    const earned = Math.round(rawPts * (1 + (mult - 1) * 0.28));
    score += earned;

    if (score > stats.bestScore) {
      stats.bestScore = score;
    }
    saveStats();

    if (CR.Audio) CR.Audio.comboChime(combo);

    // Floating score popup right over the action
    if (CR.Gore && x !== undefined && y !== undefined) {
      const col = mult >= 6 ? '#ff6b6b' : (mult >= 3 ? '#ffe066' : '#fff6e5');
      CR.Gore.addPopup(x, y - 4, `+${earned}` + (mult >= 2 ? ` ×${mult}` : ''), {
        color: col,
        size: mult >= 5 ? 21 : 17,
        speed: 74,
        life: 0.78
      });
    }

    const tier = isKill ? (mult >= 4 ? 'brutal' : 'big') : (mult >= 5 ? 'big' : 'normal');
    if (label) {
      pushKillFeed(label, earned, tier);
    }

    // Score odometer bump
    if (dom.score) {
      dom.score.classList.add('bump');
      setTimeout(() => dom.score && dom.score.classList.remove('bump'), 110);
    }

    // Combo pill spring pop
    if (dom.comboPill) {
      dom.comboPill.classList.remove('pop');
      void dom.comboPill.offsetWidth;
      dom.comboPill.classList.add('pop');
    }

    checkUnlocksAndRank();
    updateHUDDOM();
  }

  function updateHUDDOM() {
    if (!dom.score) return;
    dom.score.textContent = formatScore(displayScore);
    dom.best.textContent = formatScore(stats.bestScore);
    dom.kills.textContent = String(sessionKills);

    const curRank = RANKS[rankIndex];
    const nextRank = RANKS[rankIndex + 1];
    dom.rankName.textContent = curRank.name;
    dom.rankName.style.background = curRank.color;

    if (nextRank) {
      const pct = Math.max(0, Math.min(100, ((score - curRank.pts) / (nextRank.pts - curRank.pts)) * 100));
      dom.rankBar.style.width = pct.toFixed(1) + '%';
    } else {
      dom.rankBar.style.width = '100%';
    }

    // Combo display
    if (combo >= 2 && comboTimer > 0) {
      dom.comboWrap.hidden = false;
      dom.comboMult.textContent = `x${combo}`;
      dom.comboPill.classList.toggle('hot', combo >= 5 && combo < 10);
      dom.comboPill.classList.toggle('insane', combo >= 10);
      dom.comboTimerFill.style.transform = `scaleX(${Math.max(0, comboTimer / COMBO_WINDOW)})`;
      dom.bestCombo.textContent = `BEST x${stats.bestCombo}`;
    } else {
      dom.comboWrap.hidden = true;
    }
  }

  const Gamification = {
    init() {
      dom = {
        hud: document.getElementById('reckoning-hud'),
        score: document.getElementById('hud-score'),
        best: document.getElementById('hud-best'),
        kills: document.getElementById('hud-kills'),
        rankName: document.getElementById('hud-rank-name'),
        rankBar: document.getElementById('hud-rank-bar'),
        comboWrap: document.getElementById('hud-combo-wrap'),
        comboPill: document.querySelector('.combo-pill'),
        comboMult: document.getElementById('hud-combo-mult'),
        comboTimerFill: document.getElementById('hud-combo-timer'),
        bestCombo: document.getElementById('hud-best-combo'),
        killFeed: document.getElementById('kill-feed'),
        dock: document.getElementById('chaos-dock'),
        dockTools: document.getElementById('dock-tools'),
        btnSpikes: document.getElementById('btn-spikes'),
        btnRush: document.getElementById('btn-rush'),
        btnTidy: document.getElementById('btn-tidy'),
        banner: document.getElementById('banner-toast'),
        bannerEyebrow: document.getElementById('banner-eyebrow'),
        bannerTitle: document.getElementById('banner-title'),
        bannerSub: document.getElementById('banner-sub')
      };

      buildDock();

      if (dom.btnSpikes) {
        dom.btnSpikes.addEventListener('click', () => {
          if (!unlockedIds.has('spikes')) return;
          const active = CR.Workshop.toggleSpikes();
          dom.btnSpikes.classList.toggle('hazard-on', active);
          if (!active) CR.Ragdoll.releaseAllImpales();
        });
      }

      if (dom.btnRush) {
        dom.btnRush.addEventListener('click', () => {
          if (!unlockedIds.has('rush')) return;
          CR.Ragdoll.spawnOvertimeRush();
        });
      }

      if (dom.btnTidy) {
        dom.btnTidy.addEventListener('click', () => {
          this.triggerTidyUp();
        });
      }

      updateHUDDOM();
    },

    isRevealed() { return revealed; },
    getRankIndex() { return (revealed && !sceneClean) ? rankIndex : 0; },
    getActiveTool() { return activeTool; },
    selectTool,
    isUnlocked(id) { return unlockedIds.has(id); },
    getScore() { return score; },
    getCombo() { return combo; },

    onElfInjured(elf, x, y, label, pts) {
      addPoints(pts || 60, label, x, y, false);
    },

    onElfKilled(elf, x, y, label, pts) {
      sessionKills++;
      stats.lifetimeKills++;
      recentKillCount++;
      recentKillTimer = 1.45;

      addPoints(pts || 200, label, x, y, true);

      // Multi-kill dopamine callouts!
      if (recentKillCount >= 2) {
        const mkLabel = recentKillCount === 2
          ? 'DOUBLE RECKONING!'
          : (recentKillCount === 3 ? 'TRIPLE RECKONING!' : `OVERKILL x${recentKillCount}!`);
        const mkBonus = recentKillCount * 160;
        addPoints(mkBonus, mkLabel, x, y - 34, true);
        if (CR.Gore) {
          CR.Gore.addPopup(x, y - 56, mkLabel, { color: '#ff8787', size: 28 });
        }
      }
    },

    // Tidy Up / Clean Crime Scene button!
    triggerTidyUp() {
      sceneClean = true;
      bannerQueue.length = 0;
      clearTimeout(bannerTimeout);
      bannerActive = false;
      if (dom.banner) {
        dom.banner.hidden = true;
        dom.banner.className = 'banner-toast';
      }
      if (CR.Audio) CR.Audio.tidySqueegee();
      if (CR.Toys) CR.Toys.clearAll();
      if (CR.Workshop) CR.Workshop.resetBloodyProps();
      if (dom.btnSpikes) dom.btnSpikes.classList.remove('hazard-on');

      combo = 0;
      comboTimer = 0;
      recentKillCount = 0;

      // Start the super-satisfying cartoon squeegee wipe!
      if (CR.Gore) {
        CR.Gore.startSqueegeeClean(() => {
          CR.Ragdoll.seedWholesomeCrew();
        });
      } else {
        CR.Ragdoll.seedWholesomeCrew();
      }
      // Also clear dead bodies right as squeegee sweeps in
      for (let i = CR.Ragdoll.elves.length - 1; i >= 0; i--) {
        if (CR.Ragdoll.elves[i].dead) CR.Ragdoll.elves.splice(i, 1);
        else {
          const e = CR.Ragdoll.elves[i];
          e.state = 'walking';
          e.hp = e.maxHp;
          e.bleedTimer = 0;
          e.dizzyTimer = 0;
          e.burnTimer = 0;
          e.quip = 'So sparkling clean!';
          e.quipTimer = 2.0;
        }
      }
      CR.Ragdoll.gibs.length = 0;

      // Clear kill feed & refresh HUD
      if (dom.killFeed) dom.killFeed.innerHTML = '';
      updateHUDDOM();
    },

    update(dt) {
      // Smooth rolling odometer animation for Naughty Points
      if (displayScore < score) {
        const diff = score - displayScore;
        displayScore = diff < 2 ? score : displayScore + diff * Math.min(1, dt * 14);
        if (dom.score) dom.score.textContent = formatScore(displayScore);
      }

      // Drain combo streak bar
      if (combo > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) {
          combo = 0;
          comboTimer = 0;
        }
        if (dom.comboWrap && !dom.comboWrap.hidden) {
          dom.comboTimerFill.style.transform = `scaleX(${Math.max(0, comboTimer / COMBO_WINDOW)})`;
        }
        if (combo === 0 && dom.comboWrap) {
          dom.comboWrap.hidden = true;
        }
      }

      if (recentKillTimer > 0) {
        recentKillTimer -= dt;
        if (recentKillTimer <= 0) recentKillCount = 0;
      }
    }
  };

  CR.Gamification = Gamification;
})();
