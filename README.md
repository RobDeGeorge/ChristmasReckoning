# Christmas Reckoning

**www.ChristmasReckoning.com** is an interactive 2.5D isometric Santa's Workshop Christmas countdown built with pure HTML5 Canvas, zero runtime dependencies, and a custom 120 Hz 3D Verlet ragdoll physics engine.

## What's in the workshop

- **Swinging Christmas countdown sign**: Counts down live to December 25th local time (and flips to `IT IS CHRISTMAS!` on Christmas Day). Throw elves up into it to make it swing, bonk, and catch splatters.
- **2.5D Isometric Verlet ragdoll elves**: Elves roam freely across the isometric workshop floor using analytical 2-bone inverse kinematics, hammer away at toys, panic when danger strikes, tumble with full 120 Hz ragdoll physics, bowl into each other, and smoothly scramble back to their feet.
- **Interactive workshop hazards**:
  - **Roaring Stone Fireplace & Open Chimney**: Toss elves into the hearth to ignite them (leaving charred scorch marks across the floorboards), or dunk them down the open top of the chimney to shoot them out the hearth like flaming cannonballs.
  - **Spinning Toy Saw**: Drag or fling elves onto the workbench's circular sawblade for sparks, comic `BZZZT!` popups, and limb dismemberment.
  - **Candy-Cane Spikes (`POINTY!`)**: Skewer flying elves onto sharpened peppermint spikes—pull them off, or yank a limb to tear them apart.
  - **Toy Crusher Press (`CRUSH!`)**: Drop or fling elves onto the hydraulic anvil bed in the top-right corner to arm and slam the heavy spring-loaded ram down for a comic `SQUISH!` / `SMUSH!`.
  - **High-Voltage Christmas Tree**: Shove elves into the corner tree's sketchy wiring for crackling lightning arcs, cartoon X-ray skeleton flashes, and `1000V!` electrocution.
  - **Breakable Windows & 2.5D Isometric Void**: Hurl elves straight through either frosted back window to shatter the glass into the starry night sky behind the workshop, or lift and dangle elves right off the cutaway edges into the surrounding 2.5D isometric void.
- **Nutcracker Guard Hall** (`?scene=guardhall`): Wooden nutcracker soldiers march a patrol square in step and splinter instead of bleeding.
  - **Giant Nutcracker statue**: Rest anything on the Colonel's jaw tray and the jaw slams shut with a `CRACK!!`.
  - **Toy Cannon & Candelabra**: Stuff up to ten bodies (or torn-off parts) down the muzzle, then bring fire to the fuse: set someone alight at a candelabra and touch them to the breech, or just load something that is already burning. The whole barrel-load is blasted out in flames as one volley, losing limbs on the way and flattening anyone in front of the gun; the more bodies packed in, the bigger the bang. An unlit load slides back out after a few seconds. The cannon sits toward the back corner and fires diagonally across the whole hall.
  - **Bass Drum**: Land something on the skin and every soldier still standing falls in around the drum and salutes.
  - **Wood Lathe, Walnut Bin & Paint Vats**: The lathe shaves and snaps limbs, the walnut bin rattles, and a dunk in the red, green, blue, gold or purple vat repaints a soldier's uniform, an elf's tunic and hat, or a penguin's scarf and Santa hat.
  - **A nutcracker is a tool**: Hold one by the body and his jaw cracks walnuts in the bin, or bites whoever his head is pressed against.
- **Sleigh Hangar** (`?scene=hangar`): A snowman ground crew in hi-vis vests and ear defenders shuffle from post to post waving marshalling batons. Snow crumbles instead of bleeding, and melts instead of burning.
  - **Sleigh, Launch Rail & Rocket Booster**: Drop up to four bodies (or torn-off parts) into the seats, then hit the big red **LAUNCH** button: land something on it, or hold the part you are gripping down on it. After a `3… 2… 1…` countdown, with the crew lined up waving it off, the booster fires the sleigh down the rail and off the ramp, throwing every passenger out past the edge of the floor. Anything on the rail ahead gets `SLEIGHED!`, anything behind gets torched by the exhaust, and the crane lowers a spare sleigh afterwards. Passengers nobody launches climb back out after a while.
  - **Pilot Flame**: The booster's pilot light, at the nozzle behind the parked sleigh, is the hangar's open fire. It sets elves alight and melts snowmen.
  - **Conveyor & Wrap-O-Matic**: Leave a body on the belt and it rides into the machine, comes out `GIFT WRAPPED!` with a bow on, and is flung at the sleigh's seats.
  - **De-Icing Gantry**: Anything under the nozzle is hosed with hot de-icer, which puts out fires and melts snowmen.
  - **Magic Dust Tank**: A dunk sends a body floating up, up and out of the top of the hangar, until the dust wears off and it comes all the way back down.
- **Comic book flair & procedural Web Audio**: Head-tracking speech bubbles, punchy comic onomatopoeia (`BONK!`, `SPLAT!`, `CRUNCH!`, `WHAM!`, `RIP!`, `POP!`, `BZZZT!`, `CRISPY!`, `SKEWERED!`), persistent isometric floor/wall/sign blood splatters, a hidden-until-first-kill swinging **Workshop Incidents** counter, procedural sound effects, and an optional music-box *Deck the Halls* toggle.
- **Desktop & mobile ready**: Responsive portrait and landscape phone layouts, generous touch targets, and **2-finger multi-touch** support so you can grab two limbs on a touchscreen and pull them apart.

## Running locally

No build step or dependencies required—just serve the repository root over HTTP:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

Preview any date or Christmas Day itself with `?now=`:

```text
http://localhost:8000/?now=2026-12-25T09:00:00
```

## Smoke testing

Requires Node 22+ and Chromium or Google Chrome:

```sh
node tools/smoke.mjs
```

## Repository layout

```text
index.html        Main page, HUD controls, scene picker layer, and metadata
style.css         Responsive desktop & mobile wooden HUD styling
js/
  sceneCarousel.js  Scene picker: a ring of live scene cards to scroll through and pick from
  main.js         Multi-scene 120 Hz loop, 2.5D grabbing, mass-weighted actor collisions
  physics.js      Isometric projection, 3D Verlet helpers, 2-bone IK & swinging sign
  blood.js        Persistent floor/wall/door/sign splatters, drips, 3D particles & comic popups
  audio.js        Procedural Web Audio SFX & music-box Deck the Halls / Jingle Bells / Sugar Plum Fairy / Good King Wenceslas / We Wish You a Merry Christmas
  countdown.js    Local Christmas countdown + ?now= preview override
  actors/
    ragdoll.js      Shared 3D Verlet ragdoll physics, tearing, severing & damage base class
    elf.js          Articulated humanoid elf (workshop, stablehand & chef), AI steering & cleanup
    reindeer.js     Quadruped ragdoll reindeer, 4-leg IK, tearable antlers & X-ray rendering
    gingerbread.js  Brittle-limb ragdoll gingerbread man, icing trim, gumdrops & oven hardening
    penguin.js      Sign-cleaning penguins in Santa hats
    nutcracker.js   Stiff wooden nutcracker soldier: patrol drill, salute, working jaw & splinters
    snowman.js      Three-snowball ground crew: marshalling batons, powder instead of blood & melting
  scenes/
    baseScene.js      Shared isometric framing, backdrop, countdown sign & casualty plaque
    workshopScene.js  Santa's Workshop diorama, hazards, stations & hiding spots
    stablesScene.js   Reindeer Stables diorama (icicles, hay bays, lantern, light poles & gate)
    bakeryScene.js    Mrs. Claus's Bakery diorama (brick oven, stand mixer, dough sheeter & cocoa vat)
    guardHallScene.js Nutcracker Guard Hall diorama (giant statue, cannon, candelabra, drum, lathe, walnuts & paint vats)
    hangarScene.js    Sleigh Hangar diorama (launchable sleigh, rocket booster, conveyor, Wrap-O-Matic, de-icer & magic dust)
    registry.js       Pluggable North Pole scene catalog (?scene=stables, ?scene=bakery, ?scene=guardhall, ?scene=hangar)
tools/smoke.mjs   Zero-dependency headless Chrome smoke test (Workshop + Stables + Bakery + Guard Hall + Sleigh Hangar, desktop + mobile)
.github/workflows/site.yml  CI smoke test and GitHub Pages deployment
```

## Branches

- `master` — Live 2.5D isometric Santa's Workshop deployed to GitHub Pages.
- `qt-santa-tracker` — Previous Qt 6 / QML WebAssembly live Santa tracker build.
- `workshop-experiment` through `workshop-experiment-6` — Earlier workshop iterations and prototypes.

## Licence

Licensed under **GPL-3.0-or-later** (`LICENSE`). See `THIRD_PARTY_NOTICES.md` for font credits.
