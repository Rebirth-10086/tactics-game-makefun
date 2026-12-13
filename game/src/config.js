// SHOVEFALL — static data: board geometry, unit kinds, terrain, and the five
// hand-made islands. Every attack shoves; the cliff does the killing.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const COLS = 8;
export const ROWS = 7;
export const TILE = 76;
export const BOARD_X = 56;
export const BOARD_Y = 104;
export const PANEL_X = 712;

// Terrain codes used in the map strings below.
//   .  meadow        F  pinewood (damage taken -1)   H  high ground (damage dealt +1)
//   R  rock (blocks, a collision face)               ~  sea (fall = death)
//   C  cliff drop (fall = death)                     L  the lighthouse (guard it)
export const TERRAIN = {
  '.': { name: 'Meadow', walkable: true },
  F: { name: 'Pinewood', walkable: true, armor: 1 },
  H: { name: 'High ground', walkable: true, power: 1 },
  R: { name: 'Rock', walkable: false, solid: true },
  '~': { name: 'Sea', walkable: false, void: true },
  C: { name: 'Cliff', walkable: false, void: true },
  L: { name: 'Lighthouse', walkable: false, solid: true },
};

export const HERO_KINDS = {
  ram: {
    name: 'Bram the Ram', short: 'RAM', hp: 6, move: 3, dmg: 2,
    rangeText: 'Melee · shove 1',
    ability: 'Bull Rush', abilityCd: 3,
    abilityText: 'Dash in a line, shove the first foe 2 tiles.',
    blurb: 'Hits like a gate slamming shut.',
    color: '#e8a33d', dark: '#8a5a1d',
  },
  lancer: {
    name: 'Pike', short: 'PIKE', hp: 5, move: 3, dmg: 2,
    rangeText: 'Reach 2 (straight) · shove 1',
    ability: 'Sweep', abilityCd: 3,
    abilityText: 'Shove every adjacent foe outward, 1 damage.',
    blurb: 'Keeps the cliff between friends and foes.',
    color: '#4fb286', dark: '#256b4c',
  },
  mortar: {
    name: 'Morta', short: 'MORTA', hp: 4, move: 2, dmg: 1,
    rangeText: 'Lob 2–3 · shove 1',
    ability: 'Big Shell', abilityCd: 4,
    abilityText: 'Blast a 3×3 area: foes are blown outward.',
    blurb: 'Artillery is just shoving from far away.',
    color: '#7d9bdb', dark: '#3d5796',
  },
};

export const FOE_KINDS = {
  husk: {
    name: 'Husk', hp: 3, move: 2, dmg: 1, reach: 1,
    blurb: 'Shambles in and shoves.', color: '#b0563f', dark: '#6e2f20',
  },
  spitter: {
    name: 'Spitter', hp: 2, move: 2, dmg: 1, reach: 2,
    blurb: 'Spits from 2 tiles, still shoves.', color: '#9a6bc0', dark: '#5b3a7d',
  },
  dart: {
    name: 'Dart', hp: 2, move: 3, dmg: 1, reach: 1,
    blurb: 'Fast. Arrives before you are ready.', color: '#d8c84a', dark: '#8a7d24',
  },
  brute: {
    name: 'Brute', hp: 6, move: 1, dmg: 2, reach: 1,
    blurb: 'Slow wall of meat. Shove it twice.', color: '#7a4a52', dark: '#47262c',
  },
};

// Each map: terrain rows, hero spawns, opening foes, and reinforcement waves
// keyed by the turn they are telegraphed on (they land at that turn's end).
export const MAPS = [
  {
    name: 'First Light', sub: 'Hold the lighthouse. Mind the edges.',
    rows: [
      '........',
      '.F....~.',
      '...R..~.',
      '.H.L....',
      '...R..F.',
      '.F....~.',
      '........',
    ],
    heroes: [['ram', 4, 3], ['lancer', 5, 2], ['mortar', 4, 4]],
    foes: [['husk', 6, 3], ['husk', 5, 1], ['dart', 5, 5]],
    waves: {
      2: [['husk', 7, 2], ['spitter', 7, 4]],
      4: [['dart', 0, 0], ['husk', 7, 6]],
    },
  },
  {
    name: 'Pine Cover', sub: 'Trees blunt blows. Rocks finish them.',
    rows: [
      '.FF..C..',
      '.F...C..',
      '...RR...',
      '..F.L.F.',
      '...RR...',
      '.F...C..',
      '.FF..C..',
    ],
    heroes: [['ram', 3, 3], ['lancer', 5, 2], ['mortar', 5, 4]],
    foes: [['husk', 6, 1], ['husk', 6, 5], ['spitter', 7, 3], ['dart', 1, 3]],
    waves: {
      2: [['husk', 7, 0], ['husk', 7, 6]],
      4: [['brute', 7, 3], ['dart', 0, 6]],
      6: [['spitter', 0, 0], ['husk', 7, 2]],
    },
  },
  {
    name: 'The Narrows', sub: 'Two bridges. Everything falls somewhere.',
    rows: [
      '~~~..~~~',
      '~~~..~~~',
      '..F..F..',
      '.H.L..R.',
      '..F..F..',
      '~~~..~~~',
      '~~~..~~~',
    ],
    heroes: [['ram', 2, 3], ['lancer', 4, 3], ['mortar', 3, 2]],
    foes: [['husk', 6, 2], ['husk', 6, 4], ['dart', 7, 3], ['spitter', 3, 0]],
    waves: {
      2: [['dart', 4, 6], ['husk', 7, 2]],
      4: [['brute', 7, 3], ['spitter', 4, 0]],
      6: [['dart', 7, 4], ['dart', 0, 3], ['husk', 3, 6]],
    },
  },
  {
    name: 'High Water', sub: 'The sea is winning. Push back.',
    rows: [
      '~......~',
      '..FHHF..',
      '.~....~.',
      '...LL...'.replace('LL', 'L.'),
      '.~.RR.~.',
      '..F..F..',
      '~......~',
    ],
    heroes: [['ram', 2, 3], ['lancer', 5, 3], ['mortar', 4, 5]],
    foes: [['spitter', 0, 3], ['husk', 7, 2], ['husk', 7, 4], ['dart', 4, 0], ['dart', 3, 6]],
    waves: {
      2: [['brute', 7, 3], ['husk', 0, 1]],
      4: [['spitter', 6, 6], ['dart', 0, 5], ['husk', 6, 0]],
      6: [['brute', 0, 3], ['dart', 7, 1]],
    },
  },
  {
    name: 'Last Beam', sub: 'Everything comes for the light tonight.',
    rows: [
      'C..FF..C',
      '..R..R..',
      '.F.HH.F.',
      '..R.L...',
      '.F.HH.F.',
      '..R..R..',
      'C..FF..C',
    ],
    heroes: [['ram', 3, 3], ['lancer', 5, 3], ['mortar', 4, 2]],
    foes: [['brute', 7, 3], ['husk', 0, 2], ['husk', 0, 4], ['spitter', 6, 0], ['dart', 6, 6]],
    waves: {
      2: [['dart', 7, 1], ['dart', 7, 5], ['husk', 1, 0]],
      4: [['brute', 0, 3], ['spitter', 6, 6]],
      6: [['husk', 7, 2], ['husk', 7, 4], ['dart', 3, 0]],
      8: [['brute', 7, 3], ['spitter', 1, 6]],
    },
  },
];

// Between-island boons: pick 1 of 3 after each island (and every 3 endless
// waves). They stack and last the whole campaign run.
export const BOONS = [
  {
    id: 'push', icon: '💪', name: 'Heavy Hands', tag: 'PUSH+1',
    text: 'Every hero attack shoves +1 tile farther.',
    flavor: 'The cliff gets closer for everyone else.',
  },
  {
    id: 'mend', icon: '❤️', name: 'Second Wind', tag: 'HEAL+HP',
    text: 'Heroes heal to full and gain +1 max HP.',
    flavor: 'Hot soup. Dry socks. Back to work.',
  },
  {
    id: 'cd', icon: '⏱️', name: 'Quick Hands', tag: 'CD−1',
    text: 'Hero abilities recharge 1 turn faster.',
    flavor: 'Bull Rush, Sweep and Big Shell, sooner.',
  },
  {
    id: 'lamp', icon: '🏮', name: 'Reinforced Lamp', tag: 'LAMP+2',
    text: 'The lighthouse gains +2 max HP (and heals 2).',
    flavor: 'Thicker glass. Brighter defiance.',
  },
  {
    id: 'bounty', icon: '🪙', name: 'Bounty Hunter', tag: 'SCORE+50%',
    text: 'Kill and shovefall score +50%.',
    flavor: 'The harbor pays by the splash.',
  },
  {
    id: 'move', icon: '🥾', name: 'Long Stride', tag: 'MOVE+1',
    text: 'Heroes move +1 tile each turn.',
    flavor: 'Better boots for wet grass.',
  },
  {
    id: 'dmg', icon: '⚔️', name: 'Sharp Edges', tag: 'DMG+1',
    text: 'Hero attacks and abilities deal +1 damage.',
    flavor: 'Shoving, but pointier.',
  },
];

export const LIGHTHOUSE_HP = 5;
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
