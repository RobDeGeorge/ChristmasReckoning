// North Pole Scene Registry:
// Add new isometric scenes here so main.js and the HUD switcher discover them automatically!

import { WorkshopScene } from './workshopScene.js';
import { StablesScene } from './stablesScene.js';
import { BakeryScene } from './bakeryScene.js';
import { GuardHallScene } from './guardHallScene.js';

export const SCENE_CATALOG = [
  {
    id: 'workshop',
    name: "Santa's Workshop",
    shortName: 'Workshop',
    create: () => new WorkshopScene(),
  },
  {
    id: 'stables',
    name: 'Reindeer Stables',
    shortName: 'Stables',
    create: () => new StablesScene(),
  },
  {
    id: 'bakery',
    name: "Mrs. Claus's Bakery",
    shortName: 'Bakery',
    create: () => new BakeryScene(),
  },
  {
    id: 'guardhall',
    name: 'Nutcracker Guard Hall',
    shortName: 'Guard Hall',
    tinyName: 'Hall',      // used on the scene button when the HUD is narrow
    create: () => new GuardHallScene(),
  },
];

export function getInitialSceneId() {
  try {
    const p = new URLSearchParams(window.location.search).get('scene');
    if (p && SCENE_CATALOG.some((s) => s.id === p)) return p;
  } catch {}
  return 'workshop';
}
