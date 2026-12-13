// SHOVEFALL rules engine. Pure board logic: movement, the universal shove,
// chain pushes, collisions, falls, and enemy intent telegraphs. Rendering and
// input live in main.js / art.js; this file only mutates board state and
// reports what happened as events.

import { COLS, ROWS, DIRS, TERRAIN, HERO_KINDS, FOE_KINDS } from './config.js';

export const key = (x, y) => `${x},${y}`;
export const inBoard = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

export function tileAt(G, x, y) {
  if (!inBoard(x, y)) return 'C'; // off the island is a cliff, always
  return G.rows[y][x];
}
export function terrainAt(G, x, y) { return TERRAIN[tileAt(G, x, y)]; }
export function unitAt(G, x, y) {
  return G.units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
}
export function isLighthouseTile(G, x, y) {
  return G.lighthouse.x === x && G.lighthouse.y === y;
}
export function kindOf(unit) {
  return unit.side === 'hero' ? HERO_KINDS[unit.kind] : FOE_KINDS[unit.kind];
}
export function displayName(unit) {
  return unit.isLighthouse ? 'Lighthouse' : kindOf(unit).name;
}

// Tiles a unit could strike from where it stands, as [x, y] pairs.
export function attackTiles(G, unit) {
  const tiles = [];
  const push = (x, y) => { if (inBoard(x, y)) tiles.push([x, y]); };
  if (unit.side === 'hero') {
    if (unit.kind === 'ram') {
      for (const [dx, dy] of DIRS) push(unit.x + dx, unit.y + dy);
    } else if (unit.kind === 'lancer') {
      for (const [dx, dy] of DIRS) { push(unit.x + dx, unit.y + dy); push(unit.x + 2 * dx, unit.y + 2 * dy); }
    } else { // mortar: lobbed shell, any tile at Manhattan distance 2..3
      for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
        const d = manhattan(unit.x, unit.y, x, y);
        if (d >= 2 && d <= 3) push(x, y);
      }
    }
  } else if (FOE_KINDS[unit.kind].reach === 2) {
    for (const [dx, dy] of DIRS) push(unit.x + 2 * dx, unit.y + 2 * dy);
  } else {
    for (const [dx, dy] of DIRS) push(unit.x + dx, unit.y + dy);
  }
  return tiles;
}

export function canAttack(G, unit, tx, ty) {
  return attackTiles(G, unit).some(([x, y]) => x === tx && y === ty);
}

// Direction a shove travels: away from the attacker, dominant axis wins.
export function shoveDir(attacker, target) {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  if (Math.abs(dx) >= Math.abs(dy)) return [Math.sign(dx) || 1, 0];
  return [0, Math.sign(dy) || 1];
}

// Direct damage of a hit, after high ground (+1 dealt) and pinewood (-1 taken).
export function hitDamage(G, attacker, target, bonus = 0) {
  let dmg = kindOf(attacker).dmg + bonus;
  if (terrainAt(G, attacker.x, attacker.y).power) dmg += 1;
  if (!target.isLighthouse && terrainAt(G, target.x, target.y).armor) dmg -= 1;
  return Math.max(0, dmg);
}

// Plan one shove step for `unit` heading (dx, dy), resolving chains.
// Returns { moves, falls, crashes, advanced } without mutating anything.
function planPush(G, unit, dx, dy, depth = 0) {
  const nx = unit.x + dx;
  const ny = unit.y + dy;
  const plan = { moves: [], falls: [], crashes: [], advanced: false };
  if (depth > 8) { plan.crashes.push(unit); return plan; }
  if (!inBoard(nx, ny) || terrainAt(G, nx, ny).void) {
    plan.falls.push(unit);
    plan.advanced = true; // the tile is vacated, one way or another
    return plan;
  }
  if (terrainAt(G, nx, ny).solid || isLighthouseTile(G, nx, ny)) {
    plan.crashes.push(unit);
    return plan;
  }
  const blocker = unitAt(G, nx, ny);
  if (blocker) {
    const sub = planPush(G, blocker, dx, dy, depth + 1);
    plan.moves.push(...sub.moves);
    plan.falls.push(...sub.falls);
    plan.crashes.push(...sub.crashes);
    if (!sub.advanced) {
      plan.crashes.push(unit); // shoved into someone who could not move
      return plan;
    }
  }
  plan.moves.push({ unit, fromX: unit.x, fromY: unit.y, toX: nx, toY: ny });
  plan.advanced = true;
  return plan;
}

// What would happen if attacker hit target? For hover previews.
export function previewHit(G, attacker, target, bonus = 0, pushPower = 1) {
  const dmg = hitDamage(G, attacker, target, bonus);
  const [dx, dy] = shoveDir(attacker, target);
  const result = {
    dmg, dx, dy, outcome: 'shove', destX: target.x, destY: target.y,
    crash: false, fall: false, chain: 0, stun: false, lethal: false,
  };
  if (target.isLighthouse) {
    result.outcome = 'structure';
    result.lethal = dmg >= target.hp;
    return result;
  }
  if (dmg >= target.hp) { result.outcome = 'kill'; result.lethal = true; return result; }
  // Simulate the push on a scratch copy of positions.
  const scratch = { ...G, units: G.units.map((u) => ({ ...u })) };
  const ghost = scratch.units.find((u) => u.id === target.id);
  let plan = null;
  for (let step = 0; step < pushPower; step++) {
    plan = planPush(scratch, ghost, dx, dy);
    for (const m of plan.moves) { m.unit.x = m.toX; m.unit.y = m.toY; }
    if (plan.falls.includes(ghost)) { result.fall = true; break; }
    if (plan.crashes.includes(ghost)) { result.crash = true; break; }
    result.chain = Math.max(result.chain, plan.moves.length - 1);
    if (!plan.advanced) break;
  }
  result.destX = ghost.x;
  result.destY = ghost.y;
  if (result.fall) result.outcome = 'fall';
  else if (result.crash) result.outcome = 'crash';
  result.stun = result.crash && target.side === 'foe';
  result.totalDmg = dmg + (result.crash ? 1 : 0);
  if (result.totalDmg >= target.hp) result.lethal = true;
  return result;
}

// Apply a hit for real. Returns events for effects, score and the log:
// {type:'damage'|'crash'|'fall'|'death'|'shove', unit, amount, by}
export function applyHit(G, attacker, target, { bonus = 0, pushPower = 1, dir = null } = {}) {
  const events = [];
  const dmg = hitDamage(G, attacker, target, bonus);
  target.hp -= dmg;
  target.flash = 1;
  events.push({ type: 'damage', unit: target, amount: dmg, by: attacker });
  if (target.isLighthouse) {
    if (target.hp <= 0) events.push({ type: 'death', unit: target, by: attacker });
    return events;
  }
  if (target.hp <= 0) {
    events.push({ type: 'death', unit: target, by: attacker });
    return events;
  }
  const [dx, dy] = dir || shoveDir(attacker, target);
  for (let step = 0; step < pushPower && target.hp > 0; step++) {
    const plan = planPush(G, target, dx, dy);
    for (const faller of plan.falls) {
      faller.hp = 0;
      faller.fell = true;
      events.push({ type: 'fall', unit: faller, by: attacker, dx, dy });
    }
    for (const m of plan.moves) {
      m.unit.x = m.toX;
      m.unit.y = m.toY;
      events.push({ type: 'shove', unit: m.unit, dx, dy });
    }
    for (const crasher of plan.crashes) {
      crasher.hp -= 1;
      crasher.flash = 1;
      if (crasher.side === 'foe' && crasher.hp > 0) crasher.stun = Math.max(crasher.stun, 1);
      events.push({ type: 'crash', unit: crasher, amount: 1, by: attacker });
      if (crasher.hp <= 0) events.push({ type: 'death', unit: crasher, by: attacker });
    }
    if (!plan.advanced) break;
  }
  return events;
}

// Shove without a preceding attack (Sweep, Big Shell): 1 damage + push.
// Campaign boons can raise both the damage and the push distance.
export function applyBlast(G, source, target, dir, { pushPower = 1, dmgBonus = 0 } = {}) {
  const events = [];
  const dmg = 1 + dmgBonus;
  target.hp -= dmg;
  target.flash = 1;
  events.push({ type: 'damage', unit: target, amount: dmg, by: source });
  if (target.hp <= 0) {
    events.push({ type: 'death', unit: target, by: source });
    return events;
  }
  for (let step = 0; step < pushPower && target.hp > 0; step++) {
    const plan = planPush(G, target, dir[0], dir[1]);
    for (const faller of plan.falls) {
      faller.hp = 0;
      faller.fell = true;
      events.push({ type: 'fall', unit: faller, by: source, dx: dir[0], dy: dir[1] });
    }
    for (const m of plan.moves) {
      m.unit.x = m.toX;
      m.unit.y = m.toY;
      events.push({ type: 'shove', unit: m.unit, dx: dir[0], dy: dir[1] });
    }
    for (const crasher of plan.crashes) {
      crasher.hp -= 1;
      crasher.flash = 1;
      if (crasher.side === 'foe' && crasher.hp > 0) crasher.stun = Math.max(crasher.stun, 1);
      events.push({ type: 'crash', unit: crasher, amount: 1, by: source });
      if (crasher.hp <= 0) events.push({ type: 'death', unit: crasher, by: source });
    }
    if (!plan.advanced) break;
  }
  return events;
}

// Breadth-first movement range. Units, rocks, water and the lighthouse block.
export function reachable(G, unit) {
  const dist = new Map([[key(unit.x, unit.y), 0]]);
  const parent = new Map();
  const queue = [[unit.x, unit.y]];
  // Long Stride boon: heroes walk one tile farther per stack.
  const budget = kindOf(unit).move + (unit.side === 'hero' ? (G.moveBonus || 0) : 0);
  while (queue.length) {
    const [x, y] = queue.shift();
    const d = dist.get(key(x, y));
    if (d >= budget) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBoard(nx, ny) || dist.has(key(nx, ny))) continue;
      if (!terrainAt(G, nx, ny).walkable) continue;
      if (unitAt(G, nx, ny)) continue;
      dist.set(key(nx, ny), d + 1);
      parent.set(key(nx, ny), key(x, y));
      queue.push([nx, ny]);
    }
  }
  return { dist, parent };
}

export function pathTo(reach, unit, tx, ty) {
  const path = [];
  let cur = key(tx, ty);
  if (!reach.dist.has(cur)) return path;
  while (cur !== key(unit.x, unit.y)) {
    const [x, y] = cur.split(',').map(Number);
    path.unshift([x, y]);
    cur = reach.parent.get(cur);
    if (!cur) break;
  }
  return path;
}

// Everything a foe might hit: living heroes plus the lighthouse.
export function foeTargets(G) {
  const heroes = G.units.filter((u) => u.side === 'hero' && u.hp > 0);
  return [...heroes, G.lighthouse];
}

// Decide a foe's telegraphed intent for the coming enemy phase. The attack
// tile is locked relative to the foe, so shoving the foe moves the red tile.
export function computeIntent(G, foe) {
  if (foe.hp <= 0) { foe.intent = null; return null; }
  if (foe.stun > 0) { foe.intent = { kind: 'stunned' }; return foe.intent; }
  const inRange = foeTargets(G).filter((t) => canAttack(G, foe, t.x, t.y));
  if (inRange.length) {
    const score = (t) => {
      const dmg = hitDamage(G, foe, t);
      if (!t.isLighthouse && dmg >= t.hp) return 100; // finish a hero
      if (t.isLighthouse) return 60; // then the light
      return 40 - t.hp;
    };
    inRange.sort((a, b) => score(b) - score(a));
    const target = inRange[0];
    foe.intent = {
      kind: 'attack',
      dx: target.x - foe.x,
      dy: target.y - foe.y,
      dmg: hitDamage(G, foe, target),
      targetName: displayName(target),
    };
  } else {
    foe.intent = { kind: 'advance' };
  }
  return foe.intent;
}

// Where an advancing foe walks to: the reachable tile closest to being able
// to strike something next turn.
export function advanceDestination(G, foe) {
  const { dist } = reachable(G, foe);
  const targets = foeTargets(G);
  let best = [foe.x, foe.y];
  let bestScore = Infinity;
  for (const [k, steps] of dist) {
    const [x, y] = k.split(',').map(Number);
    const ghost = { ...foe, x, y };
    let penalty = Infinity;
    for (const t of targets) {
      if (canAttack(G, ghost, t.x, t.y)) penalty = Math.min(penalty, 0);
      else penalty = Math.min(penalty, manhattan(x, y, t.x, t.y));
    }
    const score = penalty * 10 + steps;
    if (score < bestScore) { bestScore = score; best = [x, y]; }
  }
  return best;
}

export function boardOutcome(G, pendingWaves) {
  if (G.lighthouse.hp <= 0) return 'lost-light';
  if (!G.units.some((u) => u.side === 'hero' && u.hp > 0)) return 'lost-heroes';
  const foesAlive = G.units.some((u) => u.side === 'foe' && u.hp > 0);
  if (!foesAlive && pendingWaves === 0) return 'won';
  return null;
}
