# Christmas Reckoning

A Christmas countdown set in a very breakable North Pole. Pick up the elves, throw them at things, and watch the days tick down.

**[Play it at www.christmasreckoning.com](https://www.christmasreckoning.com/)**

[![Elves at work in Santa's Workshop under the hanging countdown sign](docs/images/hero.jpg)](https://www.christmasreckoning.com/)

It runs in the browser on desktop and mobile, drawn on an HTML5 Canvas with a custom 120 Hz ragdoll physics engine. There is no build step and there are no runtime dependencies. Expect plenty of cartoon blood.

## How to play

- **Grab and throw** anyone with the mouse or a finger. On a touchscreen, use two fingers to grab two limbs and pull them apart.
- **Tap the door** in any scene to bring in more characters.
- **Throw someone at the countdown sign** to make it swing. It counts down to December 25th in your local time and reads `IT IS CHRISTMAS!` on the day.
- **Change scene** with the **North Pole** button. Drag, scroll or use the arrow keys to look around, then tap a scene or press Enter to visit it. Escape closes the picker.
- **Turn on the music** with the **Tune** button. Each scene has its own music-box carol. Sound effects have a separate button.

Elves mop up the mess and repair broken windows. When things calm down, penguins come out to scrub the sign, and you can grab them too. A counter in the corner appears after the first casualty.

![The Workshop, Bakery and Sleigh Hangar on a phone](docs/images/phones.jpg)

## Scenes

![The scene picker, with all five scenes arranged in a ring](docs/images/scene-picker.jpg)

Each scene has its own link, such as [`?scene=bakery`](https://www.christmasreckoning.com/?scene=bakery).

| Scene | Link | Who lives there | Music |
| --- | --- | --- | --- |
| Santa's Workshop | `?scene=workshop` (default) | Elves | Deck the Halls |
| Reindeer Stables | `?scene=stables` | Reindeer and stablehand elves | Jingle Bells |
| Mrs. Claus's Bakery | `?scene=bakery` | Gingerbread men and chef elves | Dance of the Sugar Plum Fairy |
| Nutcracker Guard Hall | `?scene=guardhall` | Nutcracker soldiers and elves | Good King Wenceslas |
| Sleigh Hangar | `?scene=hangar` | Snowman ground crew and elves | We Wish You a Merry Christmas |

### Santa's Workshop

![An elf shot out of the fireplace after going down the chimney](docs/images/workshop.jpg)

- **Fireplace and chimney**: Sets elves on fire. Drop one down the chimney and they shoot out of the hearth.
- **Toy saw**: Takes limbs off.
- **Candy-cane spikes**: Skewer anyone who lands on them. Pull them off, or pull a limb to tear them apart.
- **Toy crusher**: Slams down on anyone dropped on its bed.
- **Christmas tree**: Has bad wiring, and electrocutes anyone who touches it.
- **Windows and floor edges**: Throw elves through the glass or off the side of the room.

### Reindeer Stables

![A reindeer lit up like an X-ray by the electrified light pole](docs/images/stables.jpg)

- **Oil lantern**: Sets fire to anyone who touches it.
- **Hay bay**: A soft landing, until someone on fire lands in it. Then it burns and ignites anyone else who falls in.
- **Icicles**: Hang from the eaves and impale anyone thrown or lifted onto them.
- **Light pole**: Electrocutes on contact.
- **Water trough**: Puts out fires.

### Mrs. Claus's Bakery

![A gingerbread man going through the stand mixer](docs/images/bakery.jpg)

- **Cookie oven**: Bakes whoever goes in, then spits them back out.
- **Stand mixer**: Flings people around in the frosting and sometimes takes a limb. Gingerbread snaps more easily.
- **Dough sheeter**: Rolls people flat and spits them across the room.
- **Hot cocoa vat**: Scalds, but puts out fires. Gingerbread men go soggy.
- **Flour sack**: Bursts into a cloud when hit.

### Nutcracker Guard Hall

![The toy cannon going off and knocking over the nutcrackers](docs/images/guard-hall.jpg)

Nutcrackers march in step, and splinter instead of bleeding.

- **Giant nutcracker**: Rest anything on his jaw tray and the jaw slams shut.
- **Toy cannon**: Holds up to ten bodies or torn-off parts. Light it by touching someone on fire to the breech, or by loading something already burning. The more you pack in, the bigger the bang. An unlit load slides back out after a few seconds.
- **Candelabra**: Sets people alight, which is how you light the cannon.
- **Bass drum**: Land something on it and the soldiers fall in and salute.
- **Wood lathe**: Shaves and snaps limbs.
- **Paint vats**: Dunk someone to recolour their outfit.
- **Handheld nutcrackers**: Hold a soldier by the body and his jaw cracks walnuts from the bin, or bites whoever his head is pressed against.

### Sleigh Hangar

![The rocket sleigh launching and hitting a snowman on the rail](docs/images/hangar.jpg)

Snowmen crumble instead of bleeding, and melt instead of burning.

- **Sleigh**: Seats up to four bodies or torn-off parts. Land something on the red **LAUNCH** button, or hold a part down on it, to fire the sleigh off the ramp after a countdown. Stay off the rail and away from the exhaust.
- **Pilot flame**: Sits behind the parked sleigh. It sets elves alight and melts snowmen.
- **Conveyor and Wrap-O-Matic**: Gift-wraps whoever rides the belt and flings them at the sleigh's seats.
- **De-icing gantry**: Puts out fires and melts snowmen.
- **Magic dust tank**: Makes anyone dunked in it float out of the top of the hangar, then come back down when it wears off.

## Running locally

Serve the repository root over HTTP:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000/>. Opening `index.html` directly from disk won't work, because browsers block JavaScript modules on `file://` pages.

Add `?now=` to preview any date, and combine it with `scene` if you like:

```text
http://localhost:8000/?now=2026-12-25T09:00:00
http://localhost:8000/?scene=stables&now=2026-12-24T23:59:50
```

## Testing

The smoke test plays through all five scenes in headless Chrome, at desktop and mobile sizes, and fails on any page error. It needs Node 22 or later and Chrome or Chromium.

```sh
node tools/smoke.mjs
```

Use `--chrome /path/to/chrome` if it can't find your browser, and `--out some-folder` to save screenshots.

## Deployment

Every push to `master` runs the smoke test and, if it passes, deploys to GitHub Pages. Pull requests run the test only. The workflow is in `.github/workflows/site.yml`.

## Repository layout

```text
index.html        Main page, HUD controls, scene picker layer, and metadata
404.html          Not-found page (about, blog and writeToSanta.html just redirect old links home)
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
docs/images/      Screenshots used in this README
tools/smoke.mjs   Zero-dependency headless Chrome smoke test (Workshop + Stables + Bakery + Guard Hall + Sleigh Hangar, desktop + mobile)
.github/workflows/site.yml  CI smoke test and GitHub Pages deployment
```

## History

- **October 2018**: The first version, a simple countdown page with falling snow and a sparkle trail.
- **Spring 2020**: The countdown code was reworked, and a menu and a "Write to Santa" page were added.
- **November 2025**: A big restyle, plus an elf blog and an About page of facts about Santa's journey.
- **1 November 2026**: A redesign with an illustrated village, daily gifts and a snowflake game. It was replaced the same day by North Pole Mission Control, a Qt and WebAssembly simulation of Santa's flight built on real population data.
- **25 November 2026**: Mission Control was cut down to a single-screen Santa tracker.
- **28 and 29 November 2026**: Several prototypes of a workshop full of throwable elves. The isometric one replaced the tracker on 29 November, and the Stables and Bakery followed the same day.
- **30 November 2026**: The Guard Hall, Sleigh Hangar and scene picker were added.

## Branches

- `master`: The live site.
- `qt-santa-tracker`: The previous version, a live Santa tracker built with Qt 6, QML and WebAssembly.

The other branches are earlier experiments and prototypes.

## Licence

Christmas Reckoning is licensed under [GPL-3.0-or-later](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for font credits.
