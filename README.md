# SHOVEFALL

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Rebirth-10086/tactics-game-makefun/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Rebirth-10086/tactics-game-makefun/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

**Every attack shoves. The cliff does the killing.**

A turn-based tactics game about three heroes guarding a lighthouse on a dusk
island. Foes telegraph exactly where they will strike — red tiles, honest
numbers — and every hit, theirs and yours, shoves its target one tile.
Shove a foe into a rock and it crashes (+1, stunned). Shove it off the
cliff or into the sea and it is simply gone. The correct answer is usually
to push something somewhere worse.

## How to play

- **Select** a hero (click, Tab, or 1–3), click a **blue tile** to move,
  then click a **ringed foe** to strike and shove it. Hovering a foe
  previews the damage, the shove arrow, crashes, stuns and falls.
- **Red tiles** are where foes strike when you end the turn. Shove the foe
  and its red tile moves with it. **Yellow tiles** are where
  reinforcements land.
- Terrain matters: pinewood −1 damage taken, high ground +1 damage dealt,
  rocks are collision faces, sea and cliff edges kill.
- Each hero has a signature ability (**Q**): Bram's Bull Rush shoves two
  tiles, Pike's Sweep clears every adjacent foe, Morta's Big Shell blows
  a 3×3 area outward.
- **U** undoes a move, **F** waits, **Space** ends the turn, **R**
  restarts, **M** mutes. Keyboard cursor: arrows/WASD + Enter.
- Hold the lighthouse through **5 hand-made islands**, then survive the
  **Endless Night**. Heroes heal +2 between islands; score rewards
  shovefalls (+150) over plain kills (+100).

## Running it

Static files, no build step, no network: serve `game/` with any static
server (or open `game/index.html` in desktop Chrome). All art is painted
with canvas paths and all sound is synthesized with WebAudio — there are
no image or audio assets.

Hand-in program: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
(Node 22+) copies `game/` and `screenshots/` out and writes
`dossier.json` via the vendored make.fun library.

## Layout

- `game/src/config.js` — board, unit kinds, terrain, the five islands
- `game/src/engine.js` — rules: movement, shoves, chains, crashes, falls, enemy intents
- `game/src/art.js` — every sprite painted at runtime (sea, island, lighthouse, heroes, foes)
- `game/src/audio.js` — synthesized sound effects
- `game/src/main.js` — state, input, turn flow, screens

Built for the make.fun turn-based tactics competition:
https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600
