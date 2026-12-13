// SHOVEFALL — a turn-based tactics game where every attack shoves and the
// cliff does the killing. Three heroes guard a lighthouse on a dusk island;
// foes telegraph exactly where they will strike, and the correct answer is
// usually to push them somewhere worse.
//
// This file owns game state, input, turn flow and all screen drawing.
// Rules live in engine.js, unit/terrain painting in art.js, data in config.js.

import {
  VIEW_W, VIEW_H, COLS, ROWS, TILE, BOARD_X, BOARD_Y, PANEL_X,
  HERO_KINDS, FOE_KINDS, MAPS, LIGHTHOUSE_HP, DIRS, BOONS,
} from './config.js';
import {
  key, inBoard, manhattan, terrainAt, unitAt, isLighthouseTile, kindOf,
  displayName, attackTiles, canAttack, previewHit, applyHit, applyBlast,
  reachable, pathTo, computeIntent, advanceDestination, boardOutcome,
} from './engine.js';
import { drawSea, drawTile, drawLighthouse, drawUnit, drawHpPips } from './art.js';
import { sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let screen = 'title'; // 'title' | 'play'
let G = null;
let buttons = [];
let hover = null; // {x, y} board tile under the mouse
let mousePos = { x: -1, y: -1 };
let cursor = { x: 2, y: 3 }; // keyboard cursor tile
let particles = [];
let floaters = [];
let ghosts = []; // units tumbling into the sea
let shake = 0;
let banner = null;
let runToken = 0;

const store = {
  get unlocked() { return Math.min(5, Math.max(1, Number(localStorage.getItem('shovefall-unlocked') || 1))); },
  set unlocked(v) { localStorage.setItem('shovefall-unlocked', String(v)); },
  get best() { return Number(localStorage.getItem('shovefall-best') || 0); },
  set best(v) { localStorage.setItem('shovefall-best', String(v)); },
};

const tileCenter = (x, y) => [BOARD_X + x * TILE + TILE / 2, BOARD_Y + y * TILE + TILE / 2];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let nextId = 1;

function makeUnit(side, kind, x, y, hpOverride = null, maxHpOverride = null) {
  const def = side === 'hero' ? HERO_KINDS[kind] : FOE_KINDS[kind];
  const [px, py] = tileCenter(x, y);
  const maxHp = maxHpOverride ?? def.hp;
  return {
    id: nextId++, side, kind, x, y,
    hp: hpOverride ?? maxHp, maxHp,
    moved: false, acted: false, cd: 0, stun: 0, intent: null,
    px, py, face: side === 'hero' ? 1 : -1, flash: 0, spawnT: 0, fell: false,
    slide: null, // {fromPx, fromPy, t, dur, waypoints} while animating
  };
}

// Campaign boons, chosen 1-of-3 between islands. One object rides through
// startMap calls so stacks persist; a fresh run starts empty.
function freshBoons() {
  return { push: 0, mend: 0, cd: 0, lamp: 0, bounty: 0, move: 0, dmg: 0, taken: [] };
}
function boons() { return G ? G.boons : freshBoons(); }
function heroPush() { return 1 + boons().push; }
function scoreFor(base) { return Math.round(base * (1 + 0.5 * boons().bounty)); }

function findLighthouse(rows) {
  for (let y = 0; y < rows.length; y++) {
    const x = rows[y].indexOf('L');
    if (x >= 0) return { x, y };
  }
  return { x: 0, y: 0 };
}

function startMap(mapIdx, { endless = false, carry = null, score = 0, boonState = null } = {}) {
  const map = MAPS[mapIdx];
  runToken++;
  const lh = findLighthouse(map.rows);
  const b = boonState || freshBoons();
  const lampHp = LIGHTHOUSE_HP + b.lamp * 2;
  G = {
    mapIdx, map, rows: map.rows, endless, boons: b, moveBonus: b.move,
    lighthouse: { isLighthouse: true, x: lh.x, y: lh.y, hp: lampHp, maxHp: lampHp, flash: 0 },
    units: [], turn: 1, phase: 'player', score,
    selectedId: null, mode: 'move', inspectedId: null,
    pendingSpawns: [], log: [], kills: 0, falls: 0, scoreAtStart: score,
    preMove: null, result: null, stars: 0,
    boonChoices: null, boonNext: null, inputLockUntil: 0,
  };
  for (const [kind, x, y] of map.heroes) {
    const maxHp = HERO_KINDS[kind].hp + b.mend;
    const hp = carry && carry[kind] ? Math.min(maxHp, carry[kind] + 2) : null;
    G.units.push(makeUnit('hero', kind, x, y, hp, maxHp));
  }
  for (const [kind, x, y] of map.foes) G.units.push(makeUnit('foe', kind, x, y));
  queueWave(1);
  refreshIntents();
  selectHero(G.units.find((u) => u.side === 'hero'));
  logLine(endless ? 'Endless night: survive. The light must hold.' : `${map.name} — ${map.sub}`);
  showBanner(endless ? 'ENDLESS NIGHT' : map.name.toUpperCase(), 'Red tiles are where foes strike. Shove them first.');
  screen = 'play';
}

function queueWave(turn) {
  if (G.endless) {
    if (turn === 1) return;
    const kinds = ['husk', 'dart', 'spitter', 'husk', 'brute'];
    const count = Math.min(4, 1 + Math.floor(turn / 2));
    for (let i = 0; i < count; i++) {
      const kind = kinds[Math.floor(Math.random() * Math.min(kinds.length, 2 + turn))];
      const edge = [[0, 3], [7, 3], [7, 1], [7, 5], [1, 0], [6, 6], [0, 1], [7, 6]][Math.floor(Math.random() * 8)];
      G.pendingSpawns.push({ kind, x: edge[0], y: edge[1] });
    }
    return;
  }
  const wave = G.map.waves[turn];
  if (wave) for (const [kind, x, y] of wave) G.pendingSpawns.push({ kind, x, y });
}

function futureWaveCount() {
  if (G.endless) return 1;
  return Object.keys(G.map.waves).filter((t) => Number(t) > G.turn).length;
}

function refreshIntents() {
  for (const foe of G.units) if (foe.side === 'foe' && foe.hp > 0) computeIntent(G, foe);
}

function heroes() { return G.units.filter((u) => u.side === 'hero' && u.hp > 0); }
function foes() { return G.units.filter((u) => u.side === 'foe' && u.hp > 0); }
function selected() { return G.units.find((u) => u.id === G.selectedId && u.hp > 0) || null; }

function selectHero(unit) {
  if (!unit) { G.selectedId = null; return; }
  G.selectedId = unit.id;
  G.mode = 'move';
  G.inspectedId = null;
  cursor = { x: unit.x, y: unit.y };
}

function logLine(text) {
  G.log.unshift(text);
  G.log = G.log.slice(0, 5);
}

function showBanner(text, sub = '') {
  banner = { text, sub, until: performance.now() + 1900 };
}

function addFloater(x, y, text, color = '#fff', big = false) {
  const [px, py] = tileCenter(x, y);
  floaters.push({ px, py: py - 34, text, color, big, t: 0 });
}

function burst(x, y, color, count = 14, speed = 130) {
  const [px, py] = tileCenter(x, y);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.9);
    particles.push({
      px, py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
      t: 0, life: 0.45 + Math.random() * 0.4, color, size: 2 + Math.random() * 3.4,
    });
  }
}

// ---- slide animation + input lock ------------------------------------------
// The engine moves units instantly; we snapshot tile positions before an
// action and slide every unit that changed tile from its old pixels to the
// new tile centre (~190ms per tile, eased). Input locks for the longest
// slide so fast clicking can't queue actions mid-shove.

function snapshotPos() {
  const snap = new Map();
  for (const u of G.units) snap.set(u.id, { x: u.x, y: u.y, px: u.px, py: u.py });
  return snap;
}

function animateFrom(snap, { perTile = 190 } = {}) {
  let longest = 0;
  for (const u of G.units) {
    const before = snap.get(u.id);
    if (!before || (before.x === u.x && before.y === u.y)) continue;
    const dist = Math.abs(u.x - before.x) + Math.abs(u.y - before.y);
    const dur = Math.min(420, perTile * Math.max(1, dist));
    u.slide = { fromPx: before.px, fromPy: before.py, t: 0, dur, waypoints: null };
    u.px = before.px;
    u.py = before.py;
    longest = Math.max(longest, dur);
  }
  if (longest > 0) G.inputLockUntil = Math.max(G.inputLockUntil, performance.now() + longest);
  return longest;
}

function inputLocked() {
  return G && performance.now() < G.inputLockUntil;
}

// Expanding impact ring (crashes, splashes, landings).
let rings = [];
function addRing(x, y, color, maxR = 40) {
  const [px, py] = tileCenter(x, y);
  rings.push({ px, py, color, maxR, t: 0 });
}

// Turn engine events into effects, score and log lines.
function processEvents(events) {
  for (const ev of events) {
    const u = ev.unit;
    if (ev.type === 'damage' && ev.amount > 0) {
      addFloater(u.x, u.y, `-${ev.amount}`, u.side === 'hero' || u.isLighthouse ? '#ff8a7a' : '#ffe27a');
      if (u.isLighthouse) { shake = Math.max(shake, 7); logLine(`The lighthouse takes ${ev.amount}! (${Math.max(0, u.hp)} left)`); }
    } else if (ev.type === 'crash') {
      addFloater(u.x, u.y, 'CRASH -1', '#ffb35c', true);
      burst(u.x, u.y, '#cfd8dc', 14, 130);
      addRing(u.x, u.y, '#ffb35c', 42);
      u.flash = 1;
      shake = Math.max(shake, 6);
      sfx.crash();
      if (u.side === 'foe' && u.hp > 0) logLine(`${displayName(u)} is stunned by the crash.`);
    } else if (ev.type === 'fall') {
      const [px, py] = tileCenter(u.x, u.y);
      ghosts.push({ unit: { ...u }, px, py, dx: ev.dx || 0, dy: ev.dy || 0, t: 0 });
      const pts = scoreFor(150);
      addFloater(u.x, u.y, u.side === 'foe' ? `SHOVEFALL! +${pts}` : 'OVERBOARD!', u.side === 'foe' ? '#8be9c8' : '#ff8a7a', true);
      burst(u.x + (ev.dx || 0), u.y + (ev.dy || 0), '#a8d8f0', 26, 110);
      addRing(u.x + (ev.dx || 0), u.y + (ev.dy || 0), '#a8d8f0', 48);
      shake = Math.max(shake, 5);
      sfx.splash();
      if (u.side === 'foe') { G.score += pts; G.falls++; G.kills++; logLine(`${displayName(u)} goes over the edge. The cliff does the killing.`); }
      else logLine(`${displayName(u)} is shoved overboard!`);
    } else if (ev.type === 'death' && !u.isLighthouse && !u.fell) {
      burst(u.x, u.y, u.side === 'foe' ? '#e88a6a' : '#ffd76a', 22, 150);
      sfx.die();
      if (u.side === 'foe') { const pts = scoreFor(100); G.score += pts; G.kills++; logLine(`${displayName(u)} is down. +${pts}`); }
      else logLine(`${displayName(u)} has fallen!`);
    }
  }
  G.units = G.units.filter((u) => u.hp > 0);
  refreshIntents();
}

function checkOutcome() {
  const outcome = boardOutcome(G, G.pendingSpawns.length + futureWaveCount());
  if (!outcome) return false;
  G.phase = 'over';
  G.result = outcome;
  if (outcome === 'won') {
    const bonus = G.lighthouse.hp * 40 + heroes().length * 60;
    G.score += bonus;
    G.stars = G.lighthouse.hp >= 4 && heroes().length === 3 ? 3 : G.lighthouse.hp >= 2 ? 2 : 1;
    store.unlocked = Math.max(store.unlocked, Math.min(5, G.mapIdx + 2));
    sfx.bell();
    logLine(`Island held! Bonus +${bonus}.`);
  } else {
    sfx.horn();
  }
  if (G.score > store.best) store.best = G.score;
  return true;
}

// If the board is clear but reinforcements are telegraphed, land them now
// instead of forcing a dead end-turn.
function maybeLandSpawnsEarly() {
  if (foes().length === 0 && G.pendingSpawns.length > 0 && G.phase === 'player') {
    landSpawns();
    showBanner('REINFORCEMENTS', 'They were coming anyway. Shove them too.');
    refreshIntents();
  }
}

function landSpawns() {
  const still = [];
  for (const spawn of G.pendingSpawns) {
    if (terrainAt(G, spawn.x, spawn.y).walkable && !unitAt(G, spawn.x, spawn.y)) {
      const foe = makeUnit('foe', spawn.kind, spawn.x, spawn.y);
      foe.spawnT = 1;
      G.units.push(foe);
      burst(spawn.x, spawn.y, '#ffe27a', 10, 80);
    } else {
      still.push(spawn); // tile blocked: they wait, still telegraphed
    }
  }
  if (still.length < G.pendingSpawns.length) sfx.horn();
  G.pendingSpawns = still;
}

function afterHeroAction(hero) {
  processEvents([]);
  if (checkOutcome()) return;
  maybeLandSpawnsEarly();
  if (checkOutcome()) return;
  const next = heroes().find((h) => !h.acted);
  if (next) selectHero(next);
  else G.selectedId = null;
}

function heroAttack(hero, target) {
  const snap = snapshotPos();
  hero.face = target.x >= hero.x ? 1 : -1;
  hero.lunge = { dx: Math.sign(target.x - hero.x), dy: Math.sign(target.y - hero.y), t: 1 };
  const events = applyHit(G, hero, target, { bonus: boons().dmg, pushPower: heroPush() });
  hero.acted = true;
  sfx.shove();
  shake = Math.max(shake, 3);
  processEvents(events);
  animateFrom(snap);
  afterHeroAction(hero);
}

function heroMove(hero, tx, ty) {
  G.preMove = { id: hero.id, x: hero.x, y: hero.y };
  // Walk the real path tile by tile instead of teleporting.
  const path = pathTo(reachable(G, hero), hero, tx, ty);
  const fromPx = hero.px;
  const fromPy = hero.py;
  hero.x = tx;
  hero.y = ty;
  hero.moved = true;
  if (path.length) {
    hero.slide = {
      fromPx, fromPy, t: 0, dur: Math.min(420, 110 * path.length),
      waypoints: path.map(([x, y]) => tileCenter(x, y)),
    };
    hero.px = fromPx;
    hero.py = fromPy;
    G.inputLockUntil = Math.max(G.inputLockUntil, performance.now() + hero.slide.dur);
  }
  sfx.move();
  refreshIntents(); // red tiles stay locked to foes, but previews update
}

function undoMove() {
  const hero = selected();
  if (!hero || !G.preMove || G.preMove.id !== hero.id || hero.acted) { sfx.denied(); return; }
  const snap = snapshotPos();
  hero.x = G.preMove.x;
  hero.y = G.preMove.y;
  hero.moved = false;
  G.preMove = null;
  animateFrom(snap, { perTile: 120 });
  sfx.select();
}

function heroWait(hero) {
  hero.acted = true;
  logLine(`${displayName(hero)} holds position.`);
  afterHeroAction(hero);
}

function abilityTiles(hero) {
  const tiles = [];
  if (hero.kind === 'ram') {
    for (const [dx, dy] of DIRS) for (let d = 1; d <= 3; d++) {
      const x = hero.x + dx * d;
      const y = hero.y + dy * d;
      if (inBoard(x, y)) tiles.push([x, y]);
    }
  } else if (hero.kind === 'mortar') {
    for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
      const d = manhattan(hero.x, hero.y, x, y);
      if (d >= 2 && d <= 4) tiles.push([x, y]);
    }
  }
  return tiles;
}

function abilityCooldown(hero) {
  return Math.max(1, HERO_KINDS[hero.kind].abilityCd - boons().cd);
}

function useAbility(hero, tx = null, ty = null) {
  const def = HERO_KINDS[hero.kind];
  if (hero.cd > 0 || hero.acted) { sfx.denied(); return; }
  if (hero.kind === 'lancer') {
    const adjacent = foes().filter((f) => manhattan(hero.x, hero.y, f.x, f.y) === 1);
    if (!adjacent.length) { sfx.denied(); logLine('Sweep needs an adjacent foe.'); return; }
    const snap = snapshotPos();
    hero.acted = true;
    hero.cd = abilityCooldown(hero);
    sfx.shove();
    shake = Math.max(shake, 5);
    for (const foe of adjacent) {
      if (foe.hp > 0) {
        processEvents(applyBlast(G, hero, foe, [foe.x - hero.x, foe.y - hero.y],
          { pushPower: heroPush(), dmgBonus: boons().dmg }));
      }
    }
    animateFrom(snap);
    logLine('Pike sweeps the deck clear!');
    afterHeroAction(hero);
    return;
  }
  if (tx === null) { G.mode = 'ability'; sfx.select(); return; }
  if (hero.kind === 'ram') {
    const dx = Math.sign(tx - hero.x);
    const dy = Math.sign(ty - hero.y);
    const dist = manhattan(hero.x, hero.y, tx, ty);
    let foe = null;
    let foeDist = 0;
    for (let d = 1; d <= dist; d++) {
      const u = unitAt(G, hero.x + dx * d, hero.y + dy * d);
      if (u && u.side === 'foe') { foe = u; foeDist = d; break; }
      if (u || !terrainAt(G, hero.x + dx * d, hero.y + dy * d).walkable) break;
    }
    const stopDist = foe ? foeDist - 1 : dist;
    const destX = hero.x + dx * stopDist;
    const destY = hero.y + dy * stopDist;
    if (!foe && (!terrainAt(G, destX, destY).walkable || unitAt(G, destX, destY))) { sfx.denied(); return; }
    const snap = snapshotPos();
    hero.x = destX;
    hero.y = destY;
    hero.moved = true;
    hero.acted = true;
    hero.cd = abilityCooldown(hero);
    hero.face = dx || hero.face;
    sfx.shove();
    shake = Math.max(shake, 5);
    if (foe) {
      const push = 2 + boons().push;
      processEvents(applyHit(G, hero, foe, { bonus: -1 + boons().dmg, pushPower: push, dir: [dx, dy] }));
      logLine(`Bull Rush! Shoved ${push} tiles.`);
    } else {
      logLine('Bram charges across the island.');
    }
    animateFrom(snap, { perTile: 150 });
    G.mode = 'move';
    afterHeroAction(hero);
    return;
  }
  if (hero.kind === 'mortar') {
    const snap = snapshotPos();
    hero.acted = true;
    hero.cd = abilityCooldown(hero);
    sfx.boom();
    shake = Math.max(shake, 8);
    burst(tx, ty, '#ffb35c', 30, 190);
    burst(tx, ty, '#8a8f9a', 18, 110);
    addRing(tx, ty, '#ffb35c', 86);
    const caught = foes()
      .filter((f) => Math.abs(f.x - tx) <= 1 && Math.abs(f.y - ty) <= 1)
      .sort((a, b) => manhattan(b.x, b.y, tx, ty) - manhattan(a.x, a.y, tx, ty));
    for (const foe of caught) {
      if (foe.hp <= 0) continue;
      let dir = [Math.sign(foe.x - tx), Math.sign(foe.y - ty)];
      if (dir[0] === 0 && dir[1] === 0) dir = [Math.sign(foe.x - hero.x) || 1, 0];
      if (Math.abs(dir[0]) && Math.abs(dir[1])) dir = Math.abs(foe.x - tx) >= Math.abs(foe.y - ty) ? [dir[0], 0] : [0, dir[1]];
      processEvents(applyBlast(G, hero, foe, dir, { pushPower: heroPush(), dmgBonus: boons().dmg }));
    }
    animateFrom(snap);
    logLine(caught.length ? `Big Shell catches ${caught.length} foe(s)!` : 'Big Shell thuds into empty grass.');
    G.mode = 'move';
    afterHeroAction(hero);
  }
}

// ---- boon draft (1 of 3) ---------------------------------------------------
// Offered after clearing islands 1–4 and every 3 endless waves. `next` says
// what happens after the pick: sail to the next island, or resume endless.

function offerBoons(next) {
  const pool = [...BOONS];
  const choices = [];
  while (choices.length < 3 && pool.length) {
    choices.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  G.boonChoices = choices;
  G.boonNext = next;
  G.phase = 'boon';
  sfx.bell();
}

function pickBoon(index) {
  if (!G || G.phase !== 'boon' || !G.boonChoices || !G.boonChoices[index]) return;
  const boon = G.boonChoices[index];
  const b = boons();
  b[boon.id]++;
  b.taken.push(boon.id);
  const next = G.boonNext;
  G.boonChoices = null;
  G.boonNext = null;
  sfx.bell();
  if (next && next.kind === 'island') {
    // Mend heals through the carry: full HP into the next island.
    const carry = { ...next.carry };
    if (boon.id === 'mend') {
      for (const kind of Object.keys(HERO_KINDS)) carry[kind] = HERO_KINDS[kind].hp + b.mend;
    }
    startMap(next.mapIdx, { carry, score: next.score, boonState: b });
    logLine(`Boon chosen: ${boon.name}. ${boon.text}`);
    return;
  }
  // Endless: apply in place and hand the turn back.
  G.moveBonus = b.move;
  if (boon.id === 'mend') {
    for (const hero of heroes()) { hero.maxHp++; hero.hp = hero.maxHp; }
  }
  if (boon.id === 'lamp') { G.lighthouse.maxHp += 2; G.lighthouse.hp += 2; }
  G.phase = 'player';
  logLine(`Boon chosen: ${boon.name}. ${boon.text}`);
  selectHero(heroes().find((h) => !h.acted) || heroes()[0]);
  showBanner(`TURN ${G.turn}`, 'The boon is yours. Shove something off a cliff.');
}

async function endTurn() {
  if (!G || G.phase !== 'player') return;
  const token = runToken;
  G.phase = 'enemy';
  G.selectedId = null;
  G.mode = 'move';
  showBanner('FOES STRIKE', 'The red tiles were honest. Mostly.');
  sfx.horn();
  await sleep(620);
  if (token !== runToken) return;

  // 1) Telegraphed attacks land on whatever stands on the red tile now.
  for (const foe of [...foes()]) {
    if (token !== runToken || foe.hp <= 0) continue;
    if (!foe.intent || foe.intent.kind !== 'attack') continue;
    const tx = foe.x + foe.intent.dx;
    const ty = foe.y + foe.intent.dy;
    foe.face = foe.intent.dx >= 0 ? 1 : -1;
    foe.lunge = { dx: foe.intent.dx, dy: foe.intent.dy, t: 1 };
    const victim = unitAt(G, tx, ty);
    const target = victim && victim.side === 'hero' ? victim
      : isLighthouseTile(G, tx, ty) ? G.lighthouse : null;
    if (target) {
      const snap = snapshotPos();
      sfx.shove();
      shake = Math.max(shake, 4);
      processEvents(applyHit(G, foe, target));
      animateFrom(snap);
    } else if (victim && victim.side === 'foe') {
      const snap = snapshotPos();
      sfx.shove();
      processEvents(applyHit(G, foe, victim));
      animateFrom(snap);
      logLine('Friendly fire! Foes shove each other too.');
    } else {
      addFloater(tx, ty, 'MISS', '#a8d8f0');
      sfx.move();
    }
    if (checkOutcome()) return;
    await sleep(540);
  }

  // 2) Everyone else advances toward the light.
  for (const foe of [...foes()]) {
    if (token !== runToken || foe.hp <= 0) continue;
    if (foe.intent && foe.intent.kind === 'stunned') {
      addFloater(foe.x, foe.y, 'STUNNED', '#ffe27a');
      continue;
    }
    if (foe.intent && foe.intent.kind === 'advance') {
      const [dx, dy] = advanceDestination(G, foe);
      if (dx !== foe.x || dy !== foe.y) {
        const snap = snapshotPos();
        foe.face = dx >= foe.x ? 1 : -1;
        foe.x = dx;
        foe.y = dy;
        animateFrom(snap, { perTile: 150 });
        sfx.move();
        await sleep(330);
      }
    }
  }
  if (token !== runToken) return;

  // 3) Reinforcements land on their telegraphed tiles.
  landSpawns();
  for (const foe of foes()) if (foe.stun > 0) foe.stun--;

  // 4) New player turn.
  G.turn++;
  for (const hero of heroes()) {
    hero.moved = false;
    hero.acted = false;
    if (hero.cd > 0) hero.cd--;
  }
  G.preMove = null;
  queueWave(G.turn);
  refreshIntents();
  G.phase = 'player';
  if (checkOutcome()) return;
  // Endless pays a boon draft every 3 waves survived.
  if (G.endless && G.turn > 1 && (G.turn - 1) % 3 === 0) {
    offerBoons({ kind: 'endless' });
    return;
  }
  selectHero(heroes()[0]);
  showBanner(`TURN ${G.turn}`, G.pendingSpawns.length ? 'Yellow tiles: reinforcements land tonight.' : 'Shove something off a cliff.');
  sfx.bell();
}

// ---- input -----------------------------------------------------------------

function boardTileAt(mx, my) {
  const x = Math.floor((mx - BOARD_X) / TILE);
  const y = Math.floor((my - BOARD_Y) / TILE);
  return inBoard(x, y) ? { x, y } : null;
}

function clickTile(tx, ty) {
  if (!G || screen !== 'play' || G.phase !== 'player' || inputLocked()) return;
  cursor = { x: tx, y: ty };
  const clicked = unitAt(G, tx, ty);
  const hero = selected();

  if (hero && G.mode === 'ability') {
    if (abilityTiles(hero).some(([x, y]) => x === tx && y === ty)) useAbility(hero, tx, ty);
    else { G.mode = 'move'; sfx.denied(); }
    return;
  }
  if (clicked && clicked.side === 'hero' && !clicked.acted) {
    selectHero(clicked);
    sfx.select();
    return;
  }
  if (hero && !hero.acted && clicked && clicked.side === 'foe' && canAttack(G, hero, tx, ty)) {
    heroAttack(hero, clicked);
    return;
  }
  if (hero && !hero.moved && !hero.acted) {
    const reach = reachable(G, hero);
    if (reach.dist.has(key(tx, ty)) && (tx !== hero.x || ty !== hero.y)) {
      heroMove(hero, tx, ty);
      return;
    }
  }
  if (clicked && clicked.side === 'foe') {
    G.inspectedId = clicked.id;
    sfx.select();
    return;
  }
  if (isLighthouseTile(G, tx, ty)) {
    G.inspectedId = 'lighthouse';
    sfx.select();
  }
}

function pressButton(id) {
  if (id === 'mute') { setMuted(!isMuted()); return; }
  if (id.startsWith('map-')) {
    const idx = Number(id.slice(4));
    if (idx < store.unlocked) { sfx.bell(); startMap(idx); }
    else sfx.denied();
    return;
  }
  if (id === 'endless') { sfx.bell(); startMap(4, { endless: true }); return; }
  if (id === 'title') { screen = 'title'; runToken++; return; }
  if (!G) return;
  if (id.startsWith('boon-')) { pickBoon(Number(id.slice(5))); return; }
  if (inputLocked() && ['end-turn', 'undo', 'wait', 'ability'].includes(id)) return;
  if (id === 'end-turn') endTurn();
  else if (id === 'undo') undoMove();
  else if (id === 'wait') { const h = selected(); if (h && !h.acted) heroWait(h); }
  else if (id === 'ability') { const h = selected(); if (h) useAbility(h); }
  else if (id === 'restart') {
    startMap(G.mapIdx, { endless: G.endless, score: G.scoreAtStart, boonState: G.boons });
  } else if (id === 'next-map') {
    const carry = {};
    for (const h of heroes()) carry[h.kind] = h.hp;
    offerBoons({ kind: 'island', mapIdx: Math.min(4, G.mapIdx + 1), carry, score: G.score });
  } else if (id.startsWith('hero-')) {
    const hero = heroes()[Number(id.slice(5))];
    if (hero && !hero.acted && G.phase === 'player') { selectHero(hero); sfx.select(); }
  }
}

canvas.addEventListener('mousemove', (event) => {
  const rect = canvas.getBoundingClientRect();
  const mx = (event.clientX - rect.left) * (VIEW_W / rect.width);
  const my = (event.clientY - rect.top) * (VIEW_H / rect.height);
  mousePos = { x: mx, y: my };
  hover = boardTileAt(mx, my);
  if (hover) cursor = { ...hover };
});

canvas.addEventListener('click', (event) => {
  const rect = canvas.getBoundingClientRect();
  const mx = (event.clientX - rect.left) * (VIEW_W / rect.width);
  const my = (event.clientY - rect.top) * (VIEW_H / rect.height);
  for (const b of [...buttons].reverse()) {
    if (!b.disabled && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      pressButton(b.id);
      return;
    }
  }
  const tile = boardTileAt(mx, my);
  if (tile) clickTile(tile.x, tile.y);
});

window.addEventListener('keydown', (event) => {
  const k = event.key.toLowerCase();
  if (k === 'm') { setMuted(!isMuted()); return; }
  if (screen === 'title') {
    if (k === 'enter' || k === ' ') { event.preventDefault(); startMap(Math.min(store.unlocked, 5) - 1); }
    return;
  }
  if (!G) return;
  if (G.phase === 'boon') {
    if (['1', '2', '3'].includes(k)) pickBoon(Number(k) - 1);
    return;
  }
  if (inputLocked() && [' ', 'e', 'q', 'u', 'f', 'enter'].includes(k)) return;
  if (k === 'tab') {
    event.preventDefault();
    const ready = heroes().filter((h) => !h.acted);
    if (ready.length) {
      const idx = ready.findIndex((h) => h.id === G.selectedId);
      selectHero(ready[(idx + 1) % ready.length]);
      sfx.select();
    }
  } else if (['1', '2', '3'].includes(k)) {
    const hero = heroes()[Number(k) - 1];
    if (hero && !hero.acted) { selectHero(hero); sfx.select(); }
  } else if (k === ' ' || k === 'e') {
    event.preventDefault();
    endTurn();
  } else if (k === 'q') {
    const h = selected();
    if (h && G.phase === 'player') useAbility(h);
  } else if (k === 'u') undoMove();
  else if (k === 'f') { const h = selected(); if (h && !h.acted) heroWait(h); }
  else if (k === 'r') startMap(G.mapIdx, { endless: G.endless, score: G.scoreAtStart, boonState: G.boons });
  else if (k === 'escape') {
    G.mode = 'move';
    G.inspectedId = null;
  } else if (k === 'enter') {
    clickTile(cursor.x, cursor.y);
  } else {
    const moves = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
      arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
    if (moves[k]) {
      event.preventDefault();
      cursor.x = Math.max(0, Math.min(COLS - 1, cursor.x + moves[k][0]));
      cursor.y = Math.max(0, Math.min(ROWS - 1, cursor.y + moves[k][1]));
      hover = { ...cursor };
    }
  }
});

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---- drawing ---------------------------------------------------------------

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function card(x, y, w, h, fill = 'rgba(18,26,48,0.88)') {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  rr(x + 3, y + 5, w, h, 14);
  ctx.fill();
  ctx.fillStyle = fill;
  rr(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,190,235,0.35)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function text(str, x, y, size = 16, color = '#eef3ff', align = 'left', bold = false) {
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function button(id, x, y, w, h, label, { fill = '#2c4a7d', color = '#fff', size = 16, disabled = false } = {}) {
  buttons.push({ id, x, y, w, h, disabled });
  ctx.fillStyle = disabled ? 'rgba(70,80,100,0.55)' : fill;
  rr(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = disabled ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(label, x + w / 2, y + h / 2 + size * 0.36, size, disabled ? '#9aa7bd' : color, 'center', true);
}

function drawArrow(x1, y1, x2, y2, color, width = 6) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - Math.cos(ang) * 12, y2 - Math.sin(ang) * 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - Math.cos(ang - 0.45) * 18, y2 - Math.sin(ang - 0.45) * 18);
  ctx.lineTo(x2 - Math.cos(ang + 0.45) * 18, y2 - Math.sin(ang + 0.45) * 18);
  ctx.closePath();
  ctx.fill();
}

function currentPreview() {
  const hero = selected();
  if (!hero || hero.acted || G.phase !== 'player' || G.mode !== 'move' || !hover) return null;
  const target = unitAt(G, hover.x, hover.y);
  if (!target || target.side !== 'foe' || !canAttack(G, hero, hover.x, hover.y)) return null;
  return { hero, target, ...previewHit(G, hero, target, boons().dmg, heroPush()) };
}

function drawBoard(t) {
  // island plinth
  ctx.fillStyle = 'rgba(6,10,24,0.55)';
  rr(BOARD_X - 18, BOARD_Y - 12, COLS * TILE + 36, ROWS * TILE + 40, 26);
  ctx.fill();
  const sand = ctx.createLinearGradient(0, BOARD_Y - 16, 0, BOARD_Y + ROWS * TILE + 24);
  sand.addColorStop(0, '#d8bd8d');
  sand.addColorStop(1, '#a98a5c');
  ctx.fillStyle = sand;
  rr(BOARD_X - 14, BOARD_Y - 16, COLS * TILE + 28, ROWS * TILE + 32, 22);
  ctx.fill();

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      drawTile(ctx, G.rows[y][x], x, y, BOARD_X + x * TILE, BOARD_Y + y * TILE, t);
    }
  }
  // grid lines
  ctx.strokeStyle = 'rgba(20,34,24,0.28)';
  ctx.lineWidth = 1.4;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(BOARD_X + x * TILE, BOARD_Y);
    ctx.lineTo(BOARD_X + x * TILE, BOARD_Y + ROWS * TILE);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(BOARD_X, BOARD_Y + y * TILE);
    ctx.lineTo(BOARD_X + COLS * TILE, BOARD_Y + y * TILE);
    ctx.stroke();
  }

  const hero = selected();
  const inPlayer = screen === 'play' && G.phase === 'player';

  // foe intent tiles: where they strike when you end the turn
  for (const foe of foes()) {
    if (!foe.intent || foe.intent.kind !== 'attack') continue;
    const tx = foe.x + foe.intent.dx;
    const ty = foe.y + foe.intent.dy;
    if (!inBoard(tx, ty)) continue;
    const px = BOARD_X + tx * TILE;
    const py = BOARD_Y + ty * TILE;
    ctx.fillStyle = `rgba(220,48,48,${0.3 + 0.1 * Math.sin(t * 0.006)})`;
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 3.5, py + 3.5, TILE - 7, TILE - 7);
    ctx.save();
    ctx.beginPath();
    ctx.rect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,120,100,0.4)';
    ctx.lineWidth = 4;
    for (let i = -2; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(px + i * 22, py + TILE);
      ctx.lineTo(px + i * 22 + TILE * 0.7, py);
      ctx.stroke();
    }
    ctx.restore();
  }

  // reinforcement telegraphs
  for (const spawn of G.pendingSpawns) {
    const px = BOARD_X + spawn.x * TILE;
    const py = BOARD_Y + spawn.y * TILE;
    ctx.fillStyle = `rgba(255,205,60,${0.22 + 0.1 * Math.sin(t * 0.007)})`;
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8);
    ctx.setLineDash([]);
    text('!', px + TILE - 13, py + 24, 22, '#ffd23e', 'center', true);
    text(FOE_KINDS[spawn.kind].name.toUpperCase(), px + TILE / 2, py + TILE - 8, 11, '#ffe9a8', 'center', true);
  }

  // movement / ability range
  if (inPlayer && hero && !hero.acted) {
    if (G.mode === 'ability') {
      for (const [x, y] of abilityTiles(hero)) {
        ctx.fillStyle = 'rgba(255,150,50,0.32)';
        ctx.fillRect(BOARD_X + x * TILE + 3, BOARD_Y + y * TILE + 3, TILE - 6, TILE - 6);
      }
    } else if (!hero.moved) {
      const reach = reachable(G, hero);
      for (const k of reach.dist.keys()) {
        const [x, y] = k.split(',').map(Number);
        if (x === hero.x && y === hero.y) continue;
        ctx.fillStyle = 'rgba(80,160,255,0.30)';
        ctx.fillRect(BOARD_X + x * TILE + 3, BOARD_Y + y * TILE + 3, TILE - 6, TILE - 6);
      }
      if (hover && reach.dist.has(key(hover.x, hover.y))) {
        ctx.fillStyle = '#fff';
        for (const [x, y] of pathTo(reach, hero, hover.x, hover.y)) {
          const [cx, cy] = tileCenter(x, y);
          ctx.beginPath();
          ctx.arc(cx, cy, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // attackable foes get a pulsing ring
    if (G.mode === 'move') {
      for (const [x, y] of attackTiles(G, hero)) {
        const u = unitAt(G, x, y);
        if (u && u.side === 'foe') {
          const [cx, cy] = tileCenter(x, y);
          ctx.strokeStyle = `rgba(255,90,74,${0.65 + 0.3 * Math.sin(t * 0.008)})`;
          ctx.lineWidth = 3.4;
          ctx.beginPath();
          ctx.arc(cx, cy, 31, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  // lighthouse + units, back to front
  drawLighthouse(ctx, BOARD_X + G.lighthouse.x * TILE, BOARD_Y + G.lighthouse.y * TILE,
    G.lighthouse.hp, G.lighthouse.maxHp, t);
  const sorted = [...G.units].sort((a, b) => a.py - b.py);
  for (const unit of sorted) {
    let { px, py } = unit;
    if (unit.lunge && unit.lunge.t > 0) {
      const k = Math.sin((1 - unit.lunge.t) * Math.PI) * 20;
      px += unit.lunge.dx * k;
      py += unit.lunge.dy * k;
    }
    if (hero && unit.id === hero.id && inPlayer) {
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = 3.4;
      ctx.setLineDash([9, 6]);
      ctx.lineDashOffset = -t * 0.03;
      ctx.beginPath();
      ctx.ellipse(px, py + 27, 27, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.save();
    if (unit.spawnT > 0) {
      const s = 1.5 - unit.spawnT * 0.5;
      ctx.translate(px, py);
      ctx.scale(s, s);
      ctx.translate(-px, -py - unit.spawnT * 46);
      ctx.globalAlpha = 1 - unit.spawnT * 0.35;
    }
    drawUnit(ctx, unit, px, py, t);
    ctx.restore();
    if (unit.side === 'hero' && unit.acted && G.phase === 'player') {
      ctx.fillStyle = 'rgba(16,22,40,0.42)';
      ctx.beginPath();
      ctx.arc(px, py - 2, 27, 0, Math.PI * 2);
      ctx.fill();
      text('✓', px + 20, py - 22, 18, '#8be9c8', 'center', true);
    }
    drawHpPips(ctx, px, unit.y === 0 ? py + 31 : py - 46, unit.hp, unit.maxHp,
      unit.side === 'hero' ? '#7ee787' : '#ff9a7a');
    // intent badge
    const badgeY = unit.y === 0 ? py - 32 : py - 64;
    if (unit.side === 'foe' && unit.intent && unit.intent.kind === 'attack') {
      ctx.fillStyle = '#c22e2e';
      rr(px + 8, badgeY, 48, 20, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      text(`HIT ${unit.intent.dmg}`, px + 32, badgeY + 15, 13, '#fff', 'center', true);
    } else if (unit.side === 'foe' && unit.intent && unit.intent.kind === 'advance') {
      ctx.fillStyle = 'rgba(70,60,30,0.85)';
      rr(px + 10, badgeY, 44, 20, 9);
      ctx.fill();
      text('MOVE', px + 32, badgeY + 15, 11, '#ffe9a8', 'center', true);
    }
  }

  // hover preview: the shove, drawn before you commit
  const preview = inPlayer ? currentPreview() : null;
  if (preview) {
    const [fx, fy] = tileCenter(preview.target.x, preview.target.y);
    const destX = preview.fall ? preview.target.x + preview.dx : preview.destX;
    const destY = preview.fall ? preview.target.y + preview.dy : preview.destY;
    const [tx2, ty2] = tileCenter(
      Math.max(-0.4, Math.min(COLS - 0.6, destX)),
      Math.max(-0.4, Math.min(ROWS - 0.6, destY)),
    );
    if (preview.outcome !== 'kill') {
      drawArrow(fx, fy - 6, tx2, ty2 - 6, preview.fall ? '#8be9c8' : '#ffd23e', 7);
      ctx.strokeStyle = preview.fall ? '#8be9c8' : '#ffd23e';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(tx2, ty2 - 6, 24, 0, Math.PI * 2);
      ctx.stroke();
    }
    const label = preview.outcome === 'kill' ? `KILL · ${preview.dmg} DMG`
      : preview.fall ? 'SHOVEFALL!'
        : preview.crash ? `${preview.totalDmg} DMG · CRASH + STUN`
          : `${preview.dmg} DMG · SHOVE`;
    ctx.font = 'bold 17px "Trebuchet MS", sans-serif';
    const w = ctx.measureText(label).width + 22;
    const labelY = fy - 74 < BOARD_Y + 4 ? fy + 42 : fy - 74;
    ctx.fillStyle = 'rgba(12,18,36,0.92)';
    rr(fx - w / 2, labelY, w, 30, 9);
    ctx.fill();
    ctx.strokeStyle = preview.fall || preview.outcome === 'kill' ? '#8be9c8' : '#ffd23e';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(label, fx, labelY + 21, 17, '#fff', 'center', true);
  }


  // keyboard cursor
  if (inPlayer) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2.4;
    rr(BOARD_X + cursor.x * TILE + 2, BOARD_Y + cursor.y * TILE + 2, TILE - 4, TILE - 4, 7);
    ctx.stroke();
  }
}

function drawTopBar() {
  card(40, 18, 1200, 66, 'rgba(14,22,42,0.9)');
  text('SHOVEFALL', 62, 52, 30, '#ffd76a', 'left', true);
  text('Every attack shoves. The cliff does the killing.', 62, 74, 13.5, '#a9bde0');
  const mapLabel = G.endless ? 'Endless Night' : `Island ${G.mapIdx + 1}/5 · ${G.map.name}`;
  text(mapLabel, 430, 46, 17, '#fff', 'left', true);
  text(`Turn ${G.turn} · ${G.phase === 'player' ? 'YOUR MOVE' : G.phase === 'enemy' ? 'FOES STRIKE' : G.result === 'won' ? 'ISLAND HELD' : 'ISLAND FALLEN'}`,
    430, 70, 14, G.phase === 'player' ? '#8be9c8' : '#ff9a7a', 'left', true);
  // turn order strip: heroes, then the foe pack
  let cx = 664;
  text('ORDER', cx, 46, 11, '#8fa5cc', 'left', true);
  cx += 42;
  for (const hero of heroes()) {
    const def = HERO_KINDS[hero.kind];
    ctx.fillStyle = hero.acted ? 'rgba(90,100,120,0.6)' : def.dark;
    rr(cx, 30, 56, 24, 8);
    ctx.fill();
    text(def.short, cx + 28, 47, 13, hero.acted ? '#aab4c6' : '#fff', 'center', true);
    cx += 62;
  }
  text('→', cx + 2, 48, 18, '#8fa5cc', 'center', true);
  cx += 24;
  ctx.fillStyle = '#7d2a24';
  rr(cx, 30, 78, 24, 8);
  ctx.fill();
  text(`FOES ×${foes().length}`, cx + 39, 47, 13, '#ffd9d2', 'center', true);
  text(`Score ${G.score}`, 1006, 46, 16, '#ffe27a', 'left', true);
  text(`Best ${Math.max(store.best, G.score)}`, 1006, 70, 13, '#8fa5cc');
  button('title', 1096, 30, 64, 34, 'Islands', { size: 13 });
  button('mute', 1168, 30, 52, 34, isMuted() ? '♪✕' : '♪', { size: 16 });
}

function drawPanel() {
  const x = PANEL_X;
  const w = 528;
  card(x, BOARD_Y, w, ROWS * TILE);
  const pad = x + 22;
  let y = BOARD_Y + 30;
  const foesLeft = foes().length + G.pendingSpawns.length
    + (G.endless ? 0 : Object.values(G.map.waves).filter((_, i) => Number(Object.keys(G.map.waves)[i]) > G.turn).flat().length);
  text(`Lighthouse ${Math.max(0, G.lighthouse.hp)}/${G.lighthouse.maxHp}`, pad, y, 18, '#ffd76a', 'left', true);
  text(G.endless ? `Foes on island: ${foes().length}` : `Foes to clear: ${foesLeft}`,
    x + w - 22, y, 16, '#ff9a7a', 'right', true);
  y += 10;
  // boons earned so far, as chips (stacks shown as ×n)
  if (boons().taken.length) {
    let chipX = pad - 8;
    text('BOONS', chipX, y + 14, 11, '#8fa5cc', 'left', true);
    chipX += 46;
    for (const boon of BOONS) {
      const n = boons()[boon.id];
      if (!n) continue;
      const label = n > 1 ? `${boon.tag} ×${n}` : boon.tag;
      ctx.font = 'bold 11.5px "Trebuchet MS", sans-serif';
      const cw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(125,79,168,0.5)';
      rr(chipX, y, cw, 20, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(200,170,255,0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      text(label, chipX + cw / 2, y + 14.5, 11.5, '#eadcff', 'center', true);
      chipX += cw + 6;
    }
    y += 26;
  } else {
    y += 2;
  }

  // hero cards
  heroes().forEach((hero, i) => {
    const def = HERO_KINDS[hero.kind];
    const cy = y + i * 60;
    const isSel = G.selectedId === hero.id;
    ctx.fillStyle = isSel ? 'rgba(255,215,106,0.16)' : 'rgba(255,255,255,0.05)';
    rr(pad - 8, cy, w - 28, 58, 12);
    ctx.fill();
    ctx.strokeStyle = isSel ? '#ffd76a' : 'rgba(160,190,235,0.25)';
    ctx.lineWidth = isSel ? 2.4 : 1.4;
    ctx.stroke();
    buttons.push({ id: `hero-${i}`, x: pad - 8, y: cy, w: w - 28, h: 58, disabled: hero.acted || G.phase !== 'player' });
    ctx.save();
    rr(pad - 8, cy, w - 28, 58, 12);
    ctx.clip();
    drawUnit(ctx, { ...hero, flash: 0, stun: 0 }, pad + 38, cy + 34, performance.now());
    ctx.restore();
    text(def.name, pad + 80, cy + 24, 17, '#fff', 'left', true);
    text(def.rangeText.replace('shove 1', `shove ${heroPush()}`), pad + 80, cy + 44, 13, '#a9bde0');
    drawHpPips(ctx, pad + 308, cy + 14, hero.hp, hero.maxHp, '#7ee787');
    const status = hero.acted ? 'DONE ✓' : hero.moved ? 'MOVED · strike!' : 'READY';
    text(status, x + w - 34, cy + 24, 14, hero.acted ? '#8fa5cc' : '#8be9c8', 'right', true);
    text(hero.cd > 0 ? `${def.ability} in ${hero.cd}` : `${def.ability} ready (Q)`,
      x + w - 34, cy + 44, 13, hero.cd > 0 ? '#8fa5cc' : '#ffd76a', 'right');
  });
  y += 3 * 60 + 8;

  // detail / preview box
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  rr(pad - 8, y, w - 28, 76, 12);
  ctx.fill();
  const preview = currentPreview();
  const inspected = G.inspectedId === 'lighthouse' ? G.lighthouse
    : G.units.find((u) => u.id === G.inspectedId);
  if (preview) {
    const p = preview;
    text(`${HERO_KINDS[p.hero.kind].name} → ${displayName(p.target)}`, pad + 6, y + 28, 17, '#ffd76a', 'left', true);
    const lines = p.outcome === 'kill'
      ? [`${p.dmg} damage — that finishes it.`]
      : p.fall
        ? [`${p.dmg} damage, then shoved off the island.`, 'SHOVEFALL! +150. The cliff does the killing.']
        : p.crash
          ? [`${p.dmg} damage + 1 crash into what's behind it.`, 'Crashed foes are STUNNED: their red tile cancels.']
          : [`${p.dmg} damage and shoved ${heroPush()} tile${heroPush() > 1 ? 's' : ''}.`, 'Check its red tile moves somewhere harmless.'];
    lines.forEach((line, i) => text(line, pad + 6, y + 48 + i * 19, 15, '#eef3ff'));
  } else if (inspected && inspected.isLighthouse) {
    text('The Lighthouse', pad + 6, y + 28, 17, '#ffd76a', 'left', true);
    text(`HP ${Math.max(0, inspected.hp)}/${inspected.maxHp}. If the light goes out, the island falls.`, pad + 6, y + 50, 15);
    text('Foes that can reach it will strike it. Shove them away.', pad + 6, y + 67, 15, '#a9bde0');
  } else if (inspected) {
    const def = FOE_KINDS[inspected.kind];
    text(`${def.name} · HP ${inspected.hp}/${inspected.maxHp}`, pad + 6, y + 28, 17, '#ff9a7a', 'left', true);
    text(def.blurb, pad + 6, y + 50, 15);
    const intent = inspected.intent;
    text(intent && intent.kind === 'attack'
      ? `HIT: strikes the red tile for ${intent.dmg} when you end the turn.`
      : intent && intent.kind === 'stunned'
        ? '✦ Stunned — it skips its strike.'
        : 'MOVE: advances toward the light when you end the turn.',
    pad + 6, y + 67, 15, '#ffd9d2');
  } else if (selected()) {
    const hero = selected();
    const def = HERO_KINDS[hero.kind];
    text(G.mode === 'ability' ? `${def.ability}: pick an orange tile` : def.name,
      pad + 6, y + 28, 17, '#ffd76a', 'left', true);
    text(G.mode === 'ability' ? def.abilityText : def.blurb, pad + 6, y + 50, 15);
    text(hero.moved ? 'Now strike a ringed foe, use Q, or wait (F).'
      : 'Click a blue tile to move, a ringed foe to shove it.', pad + 6, y + 67, 15, '#a9bde0');
  } else {
    text(G.phase === 'enemy' ? 'Foes are striking…' : 'All heroes done.', pad + 6, y + 28, 17, '#ffd76a', 'left', true);
    text('End the turn when the red tiles look survivable.', pad + 6, y + 50, 15);
  }
  y += 86;

  const hero = selected();
  const bw = (w - 28 - 16) / 3;
  button('ability', pad - 8, y, bw, 40,
    hero ? `✦ ${HERO_KINDS[hero.kind].ability}` : '✦ Ability',
    { fill: '#7d4fa8', disabled: !hero || hero.acted || hero.cd > 0 || G.phase !== 'player' });
  button('undo', pad - 8 + bw + 8, y, bw, 40, '↩ Undo move (U)',
    { disabled: !hero || !hero.moved || hero.acted || G.phase !== 'player' });
  button('wait', pad - 8 + (bw + 8) * 2, y, bw, 40, '⏸ Wait (F)',
    { disabled: !hero || hero.acted || G.phase !== 'player' });
  y += 48;
  button('end-turn', pad - 8, y, w - 28, 48,
    G.phase === 'enemy' ? 'FOES STRIKING…' : 'END TURN  ⏎ Space',
    { fill: '#c74b3f', size: 19, disabled: G.phase !== 'player' });
  y += 58;
  text('■ red = foe strikes there   ■ yellow = reinforcements land', pad, y, 13.5, '#c9d6f2');
  y += 20;
  text('pine −1 dmg taken   ▲ high ground +1 dmg   sea/cliff = fall', pad, y, 13.5, '#c9d6f2');
  y += 24;
  for (const line of G.log.slice(0, 2)) {
    text(line.length > 62 ? `${line.slice(0, 62)}…` : line, pad, y, 13.5, '#8fa5cc');
    y += 19;
  }
}

function drawTitle() {
  const x = PANEL_X;
  const w = 528;
  card(x, BOARD_Y, w, ROWS * TILE, 'rgba(14,22,42,0.94)');
  const pad = x + 30;
  let y = BOARD_Y + 54;
  text('SHOVEFALL', pad, y, 50, '#ffd76a', 'left', true);
  y += 30;
  text('Every attack shoves. The cliff does the killing.', pad, y, 18, '#eef3ff', 'left', true);
  y += 32;
  const how = [
    '●  Three heroes, 5 islands — draft a boon after each.',
    '🔴  Foes paint red tiles: that is where they strike.',
    '●  Every hit shoves 1 tile. Walls crash (+1, stun).',
    '●  Sea and cliff edges kill outright. Aim for them.',
    '🟡  Yellow tiles: reinforcements land there tonight.',
  ];
  for (const line of how) { text(line, pad, y, 15.5, '#c9d6f2'); y += 24; }
  y += 6;
  text('CHOOSE AN ISLAND', pad, y, 14, '#8fa5cc', 'left', true);
  y += 14;
  MAPS.forEach((map, i) => {
    const unlocked = i < store.unlocked;
    button(`map-${i}`, pad, y, w - 60, 36,
      unlocked ? `${i + 1}. ${map.name} — ${map.sub}` : `🔒 ${i + 1}. ???`,
      { fill: i === 0 ? '#c74b3f' : '#2c4a7d', size: 14.5, disabled: !unlocked });
    y += 43;
  });
  if (store.unlocked >= 5) {
    button('endless', pad, y, w - 60, 36, 'Endless Night — survive the dark',
      { fill: '#5b3a7d', size: 14.5 });
    y += 43;
  }
  text(`Best score ${store.best} · Click / Tab / 1-3 select · Q ability · Space end turn`,
    pad, BOARD_Y + ROWS * TILE - 18, 13.5, '#8fa5cc');
}

function drawResult() {
  ctx.fillStyle = 'rgba(8,12,26,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 560;
  const h = 372;
  const x = (VIEW_W - w) / 2;
  const y = (VIEW_H - h) / 2;
  card(x, y, w, h, 'rgba(16,24,46,0.97)');
  const won = G.result === 'won';
  text(won ? '🏮 THE LIGHT HOLDS' : G.result === 'lost-light' ? '🌑 THE LIGHT IS OUT' : '🌊 HEROES OVERBOARD',
    VIEW_W / 2, y + 66, 34, won ? '#ffd76a' : '#ff9a7a', 'center', true);
  if (won) {
    text('★'.repeat(G.stars) + '☆'.repeat(3 - G.stars), VIEW_W / 2, y + 112, 40, '#ffd76a', 'center', true);
  }
  const lines = [
    `${G.map.name} · cleared in ${G.turn} turns`,
    `Foes down ${G.kills} · shovefalls ${G.falls} · lighthouse ${Math.max(0, G.lighthouse.hp)}/${G.lighthouse.maxHp}`,
    `Score ${G.score} · Best ${store.best}`,
  ];
  lines.forEach((line, i) => text(line, VIEW_W / 2, y + 152 + i * 28, 17, '#eef3ff', 'center'));
  let by = y + 248;
  if (won && G.mapIdx < 4) {
    button('next-map', x + 60, by, w - 120, 50, `▶ Choose a boon, then sail to ${MAPS[G.mapIdx + 1].name}`,
      { fill: '#c74b3f', size: 17 });
    by += 60;
  } else if (won && G.mapIdx === 4 && !G.endless) {
    button('endless', x + 60, by, w - 120, 50, '🌙 Campaign clear! Enter Endless Night',
      { fill: '#5b3a7d', size: 17 });
    by += 60;
  }
  button('restart', x + 60, by, (w - 132) / 2, 46, '↻ Replay island', { size: 16 });
  button('title', x + 72 + (w - 132) / 2, by, (w - 132) / 2, 46, 'Islands', { size: 16 });
}

function drawBoonDraft() {
  ctx.fillStyle = 'rgba(8,12,26,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const next = G.boonNext;
  text('✦ CHOOSE A BOON ✦', VIEW_W / 2, 128, 36, '#ffd76a', 'center', true);
  text(next && next.kind === 'island'
    ? `The light holds. Take one blessing to ${MAPS[next.mapIdx].name} — it lasts the whole campaign.`
    : 'Three waves survived. Take one blessing — it lasts the whole night.',
  VIEW_W / 2, 160, 16.5, '#c9d6f2', 'center');
  const cardW = 320;
  const cardH = 300;
  const gap = 28;
  const startX = (VIEW_W - (cardW * 3 + gap * 2)) / 2;
  const y = 196;
  G.boonChoices.forEach((boon, i) => {
    const x = startX + i * (cardW + gap);
    const owned = boons()[boon.id];
    const hovered = mousePos.x >= x && mousePos.x <= x + cardW && mousePos.y >= y && mousePos.y <= y + cardH;
    card(x, y, cardW, cardH, hovered ? 'rgba(52,38,86,0.98)' : 'rgba(22,30,56,0.97)');
    ctx.strokeStyle = hovered ? '#ffd76a' : 'rgba(200,170,255,0.5)';
    ctx.lineWidth = hovered ? 3 : 1.8;
    rr(x, y, cardW, cardH, 14);
    ctx.stroke();
    text(boon.icon, x + cardW / 2, y + 86, 56, '#fff', 'center');
    text(boon.name, x + cardW / 2, y + 132, 24, '#ffd76a', 'center', true);
    if (owned) text(`owned ×${owned} — stacks`, x + cardW / 2, y + 156, 13.5, '#c8aaff', 'center', true);
    // wrap the effect text by hand into two centred lines
    const words = boon.text.split(' ');
    const lines = [''];
    for (const word of words) {
      if ((lines[lines.length - 1] + ' ' + word).trim().length > 30) lines.push(word);
      else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + word).trim();
    }
    lines.forEach((line, li) => text(line, x + cardW / 2, y + 190 + li * 24, 16.5, '#eef3ff', 'center'));
    text(boon.flavor, x + cardW / 2, y + cardH - 44, 13.5, '#8fa5cc', 'center');
    buttons.push({ id: `boon-${i}`, x, y, w: cardW, h: cardH, disabled: false });
    text(`press ${i + 1}`, x + cardW / 2, y + cardH - 14, 12.5, '#8fa5cc', 'center');
  });
}


function drawBanner(t) {
  if (!banner || t > banner.until) return;
  const remain = banner.until - t;
  const alpha = Math.min(1, remain / 350, (1900 - remain) / 200 + 0.2);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const cx = BOARD_X + (COLS * TILE) / 2;
  ctx.font = 'bold 34px "Trebuchet MS", sans-serif';
  const w = Math.max(ctx.measureText(banner.text).width, ctx.measureText(banner.sub).width * 0.72) + 56;
  ctx.fillStyle = 'rgba(12,18,36,0.9)';
  rr(cx - w / 2, BOARD_Y + 16, w, banner.sub ? 76 : 54, 14);
  ctx.fill();
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(banner.text, cx, BOARD_Y + 52, 34, '#ffd76a', 'center', true);
  if (banner.sub) text(banner.sub, cx, BOARD_Y + 78, 15, '#c9d6f2', 'center');
  ctx.restore();
}

function draw(t) {
  buttons = [];
  drawSea(ctx, VIEW_W, VIEW_H, t);
  ctx.save();
  if (shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }
  drawBoard(t);
  // falling ghosts
  for (const ghost of ghosts) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - ghost.t * 1.6);
    const s = 1 - ghost.t * 0.55;
    ctx.translate(ghost.px, ghost.py);
    ctx.scale(s, s);
    ctx.rotate(ghost.t * 2.4 * (ghost.dx || 1));
    ctx.translate(-ghost.px, -ghost.py);
    drawUnit(ctx, { ...ghost.unit, flash: 0, stun: 0 }, ghost.px, ghost.py, t);
    ctx.restore();
  }
  for (const r of rings) {
    const p = r.t / 0.45;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 0.75 * (1 - p));
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 4 * (1 - p) + 1;
    ctx.beginPath();
    ctx.ellipse(r.px, r.py + 16, r.maxR * p, r.maxR * 0.42 * p, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.px, p.py, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawTopBar();
  if (screen === 'title') drawTitle();
  else drawPanel();
  drawBanner(t);
  for (const f of floaters) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - f.t / 1.15);
    text(f.text, f.px, f.py - f.t * 42, f.big ? 21 : 17, f.color, 'center', true);
    ctx.restore();
  }
  text('Mouse: select · move · strike    Keys: Tab/1-3 hero · Arrows+Enter act · Q ability · U undo · F wait · Space end turn · R restart · M mute',
    VIEW_W / 2, VIEW_H - 22, 14.5, '#8fa5cc', 'center');
  if (screen === 'play' && G.phase === 'over') drawResult();
  if (screen === 'play' && G.phase === 'boon' && G.boonChoices) drawBoonDraft();
}

let lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  if (G) {
    for (const unit of G.units) {
      const [tx, ty] = tileCenter(unit.x, unit.y);
      if (unit.slide) {
        const s = unit.slide;
        s.t += (dt * 1000) / s.dur;
        const p = Math.min(1, s.t);
        const ease = 1 - Math.pow(1 - p, 3); // easeOutCubic: fast launch, soft landing
        if (s.waypoints && s.waypoints.length) {
          const pts = [[s.fromPx, s.fromPy], ...s.waypoints];
          const seg = Math.min(pts.length - 2, Math.floor(ease * (pts.length - 1)));
          const local = ease * (pts.length - 1) - seg;
          unit.px = pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * local;
          unit.py = pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * local;
        } else {
          unit.px = s.fromPx + (tx - s.fromPx) * ease;
          unit.py = s.fromPy + (ty - s.fromPy) * ease;
        }
        if (p >= 1) {
          unit.px = tx;
          unit.py = ty;
          unit.slide = null;
          burst(unit.x, unit.y, 'rgba(216,189,141,0.9)', 5, 55); // landing dust
        }
      } else {
        const k = Math.min(1, dt * 11);
        unit.px += (tx - unit.px) * k;
        unit.py += (ty - unit.py) * k;
      }
      if (unit.flash > 0) unit.flash = Math.max(0, unit.flash - dt * 3.2);
      if (unit.spawnT > 0) unit.spawnT = Math.max(0, unit.spawnT - dt * 2.2);
      if (unit.lunge && unit.lunge.t > 0) unit.lunge.t = Math.max(0, unit.lunge.t - dt * 3);
    }
    if (G.lighthouse.flash > 0) G.lighthouse.flash = Math.max(0, G.lighthouse.flash - dt * 3);
  }
  rings = rings.filter((r) => (r.t += dt) < 0.45);
  particles = particles.filter((p) => (p.t += dt) < p.life);
  for (const p of particles) { p.px += p.vx * dt; p.py += p.vy * dt; p.vy += 260 * dt; }
  floaters = floaters.filter((f) => (f.t += dt) < 1.15);
  ghosts = ghosts.filter((g) => (g.t += dt) < 0.85);
  for (const g of ghosts) { g.px += g.dx * 90 * dt; g.py += g.dy * 90 * dt + 130 * dt * g.t; }
  shake *= Math.pow(0.001, dt);
  if (shake < 0.2) shake = 0;
  draw(t);
  requestAnimationFrame(frame);
}

// Title backdrop: island 1 already telegraphing its first strikes.
startMap(0);
screen = 'title';
banner = null;
requestAnimationFrame(frame);

// Small handle for automated playtests (state inspection only).
window.__shovefall = {
  get screen() { return screen; },
  get game() { return G; },
  start: (idx) => startMap(idx),
};
