![PowderBox](docs/banner.png)

# PowderBox

A falling-sand physics sandbox with games in it, running entirely in the browser. Pour, burn, freeze, grow and blow up 32 materials across 16 hand-built scenes, solve puzzles with a limited bottle of ink, or keep a village alive under a falling sky. No install, no account, no runtime dependencies.

![The Volcano scene in the PowderBox sandbox](docs/screenshot.png)

## Play

Play it now at [aieatassam.github.io/powder-box](https://aieatassam.github.io/powder-box/), or run it locally:

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL, pick a material and draw on the screen. Works with mouse, pen and touch.

## Games

The Games button opens all of these. Your sandbox is put away while you play and comes back as you left it.

- **Puzzles.** There are 18, each with its own goal: fill a glass, mend a fuse, put out a fire, or get little people safely to a door. You may use only the materials the puzzle gives you, and every cell you draw takes ink from a limited bottle. Solving a puzzle earns one star, and using less ink earns up to three. Where a plan is needed, nothing moves until you say so. Three unsolved puzzles are open at a time, so one hard one never blocks the way.
- **Daily puzzle.** One of the puzzles comes up each day, sometimes mirrored, and it is the same for everyone. Solving it on consecutive days builds a streak, and a missed day ends it. You can share your result as a few lines of text.
- **Last Village.** Eight people live under a sky that keeps falling: fire rain, rockfall, meteors, acid rain, lightning and lava. Build cover for as long as you like, then let the next disaster come. After each round you survive, you pick one of three gifts, such as more ink, newcomers or a new material. Every round is worse than the last, and later the disasters come two or three at once. Your best run is kept.
- **Discoveries.** A book of 36 reactions to find, each with a hint until you have seen it. A reaction counts only in the few seconds after you draw something, so a volcano left alone fills no pages.

Stars, streak, best run and discoveries are kept in your browser.

## Scenes

Every scene is generated from a seed, so opening one gives a fresh variation each time. "Surprise me" in the menu picks one for you.

![The scenes after 700 ticks](docs/scenes/sheet.png)

| Scene | What is going on |
| --- | --- |
| Volcano | The crater never stops welling up, a lava tube waits under one flank, and the cabins below are in the way. |
| Waterfall Canyon | A spring-fed lake spills over the cliff, and something is sealed inside the rock behind the falls. |
| Frozen Lake | Fish circle under thick ice while snow falls and something hot stirs below the lake bed. |
| Hourglass | Three glass timers are running under a shelf of jars. Crack one open or flip gravity. |
| Powder Keg | Carry a flame from the torch to the fuse, then stand well back from the TNT. |
| Fireworks Night | Half the rooftop wicks are already burning, the rest are yours to light, and a gas main runs under the street. |
| Hanging Gardens | Water steps down the terraces past fish and vines, under a temple whose fire never goes out. |
| Gas Mine | Gas has pooled under the gallery roofs, the timbers are dry, and someone left TNT at the bottom. |
| Alchemist's Lab | Every flask holds something different, so break the glass and mix them, cabinet of TNT included. |
| Desert Oasis | Palms drink at the pool, the pyramid hides a trap over its treasure, and the sun will crack. |
| Crystal Cave | A dripping cavern of ice and glass lit by a lava pool, with an old camp by the ladder. |
| Oil Rig | The drill has stopped just short of the reservoir, so finish the job and mind the flare. |
| Tree Houses | Four houses stand on one trunk each, three of them share a bridge, and termites love wood. |
| Power Station | The batteries pulse once a second but the line to town is cut, so bridge the gap with metal. |
| Bank Vault | The tunnel is dug and the thermite is heaped on the vault roof, so all it needs is a light. |
| Moon Base | A tank of cryo hangs over a lake of lava, with a glass garden on one side and a loaded rocket on the other. |

Most scenes also hide pockets of gas, oil or water in the ground. Dig, and you may find one.

## Materials

| Group | Materials |
| --- | --- |
| Powders | Sand, Snow, Gunpowder, Ash, Gravel, Thermite |
| Fluids | Water, Oil, Lava, Acid, Cement, Cryo, Gas, Steam |
| Solids | Wall, Wood, Stone, Ice, Glass, TNT, Metal |
| Life | Seed, Plant, Fish, Termite |
| Energy | Fire, Firework, Bomb, Lightning, Battery |
| Sources | Spring (water), Vent (lava), Gas jet, Torch (fire), Cloud (snow): each pours its material forever |
| Tools | Clone (a source for whatever touches it first), Void (a drain), Eraser |

Smoke and sparks are materials too, but you cannot pick them: burning, blasts and electricity make them.

Some of the interactions worth trying:

- Fire fuses sand into glass, burns wood to ash and sets oil, gas, plants and seeds alight. Water puts burning wood out.
- Lava cools into stone in thin streams, boils water into steam and stays molten in a pool.
- Seeds that land near water sprout into plants, and plants drink the water they touch to grow taller. A seed that lands on ash roots into it with no water at all and grows about twice as tall, so a burnt forest can be replanted.
- Fish swim in any water, eat seeds that fall in and breed when fed. Out of water they flop about and die; heat cooks them.
- Termites eat wood and plants, and breed as they go.
- TNT blows a large hole when fire, lava or a spark reaches it, and one block sets off the next.
- Blasts throw loose material through the air and break stone into gravel.
- Something that loses its support to fire, acid, termites or a blast falls in one piece. What you draw in mid air stays where you put it.
- Metal carries electricity from lightning or a battery and lights anything flammable it touches.
- Thermite burns through stone, metal and even wall. Cement pours, then sets into stone.
- Cryo freezes water, turns lava to stone and puts out fire.
- Water freezes next to ice. Snow melts next to anything hot.
- Gunpowder burns along a thin trail like a fuse and can explode when packed. Fireworks launch from the top of the stack and burst in colour.
- Acid eats almost everything except glass and wall, and water dilutes it.
- Liquids layer by density: oil floats on water, water on acid, everything on lava.
- Things accelerate as they fall. A stream of water that lands hard splashes wider than one poured gently.

## Controls

| Pointer | Action |
| --- | --- |
| Press and drag | Draw. Hold still to keep pouring. |
| Two fingers | Zoom in and move around. Pinching on a trackpad also zooms. |
| Mouse wheel | Larger or smaller brush |
| Right button | Erase |
| Middle button | Pick up the material under the pointer |

| Key | Action |
| --- | --- |
| `Space` | Pause or play |
| `.` | Step one tick while paused |
| `[` `]` | Smaller or larger brush |
| `w` | Cycle wind |
| `g` | Flip gravity |
| `c` | Clear |
| `n` | Surprise scene |
| `←` `→` | Previous or next scene |
| `r` | Start or stop recording a video. In a puzzle, try again. |
| `?` | Help |
| `Ctrl`/`⌘` `z` | Undo |
| `Ctrl`/`⌘` `s` / `o` | Save or load a `.pbox` file |

Most materials also have their own key, shown beside the description and in the Help dialog. The newest seven have none, because every letter and digit is taken.

Picking up, wind, clearing, changing scene, undo, saving and loading work only in the sandbox. In a game, gravity can be flipped only in the puzzle that asks for it. Sound can be turned off in the menu.

## Saving and recording

- **Save to a file** downloads the whole screen as a `.pbox` file (128 KB: an 8-byte header, then one byte of material and one byte of state per cell). **Load a file**, or dropping the file on the page, restores it exactly. Files from the first release still load. Files that are not a valid save are refused and leave the screen untouched.
- **Record a video** captures up to 30 seconds at 960×600 and downloads it as MP4 or WebM, whichever the browser can encode.
- The sandbox is also saved to browser storage after every stroke and every 10 seconds, and restored on the next visit.
- Wind, gravity and speed are not part of a save file. The browser remembers wind and gravity between visits.

## How it works

```
index.html, src/style.css   interface (tokens in src/tokens.css)
src/main.ts                 input, canvas, undo, save/load, recording
src/view.ts                 fitting, zooming and panning the picture
src/play.ts                 the games on the page: menu, goals, ink, result card
src/progress.ts, book.ts    stars, daily puzzle, streak and discoveries
src/worker/sim.worker.ts    thin message adapter around the engine
src/sim.ts                  the engine: a pure class with no DOM access
src/debris.ts, chunks.ts    matter in flight, structures that lose their support
src/light.ts, sky.ts        soft light and backdrops
src/sound.ts                sounds, synthesised in the browser
src/game.ts, levels.ts      puzzle rules and the 18 puzzles
src/survival.ts, folk.ts    Last Village and the little people
src/scenes.ts               seeded scene generators
src/types.ts                materials, tools, worker protocol, save format
```

- The world is a 320×200 grid of one-byte cells with a second byte of per-cell state (burn time, growth, charge) and a third for fall speed.
- The engine runs in a Web Worker, and so do the rules of the games. Each frame it steps the grid, renders straight into an RGBA buffer and transfers that buffer to the main thread, which draws it with `putImageData`.
- At normal speed the world runs at 60 ticks a second, whatever the refresh rate of the screen. A slow device falls behind instead of piling up work.
- Rows are scanned from the floor upward and the horizontal direction alternates each tick, so nothing drifts to one side. A per-cell stamp keeps a cell that has just moved from moving again in the same tick.
- Cells that cannot change are skipped: walls and glass outright, and most cells whose four neighbours hold the same material, unless they are burning, growing or charged.
- The screen is drawn at a whole number of device pixels per cell, so cells never have uneven widths. Dense screens such as phones are the exception: there the picture fills the space instead.
- Liquids at rest stay at rest, and their shading comes from depth rather than per-cell noise.

## Development

```bash
npm test
```

Runs the tests (vitest) for the engine, the scenes, the games and old save files. The engine takes an injected random source, so a test can repeat a run exactly.

A scripted player solves every puzzle in the tests, through the same engine calls the page makes and with three different random seeds. The tests also check that doing nothing never wins, and that every puzzle the daily can pick is solvable in the mirror.

```bash
npm run build
```

Type-checks and builds to `dist/`. The GitHub Actions workflow tests and builds every pull request, and deploys `main` to GitHub Pages.

To render every scene to PNG without a browser (this is how the scene sheet above and the scene picker thumbnails are made):

```bash
SHOTS=docs/scenes TICKS=700 SCALE=3 npx vitest run tests/shots.test.ts
```

```bash
SHOTS=thumbs TICKS=250 SCALE=1 npx vitest run tests/shots.test.ts
```

The second command makes the thumbnails in `thumbs`. Reduce each one to a palette before copying it to `public/scenes`, which keeps the page small, and leave `sheet.png` out:

```bash
ffmpeg -i thumbs/volcano.png -vf "split[a][b];[a]palettegen=max_colors=255:reserve_transparent=0[p];[b][p]paletteuse=dither=none" -frames:v 1 public/scenes/volcano.png
```
