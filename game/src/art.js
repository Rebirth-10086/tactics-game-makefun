// SHOVEFALL artwork: every sprite is painted with canvas paths at runtime —
// dusk sea, grassy island tiles, pines, rocks, the lighthouse, three heroes
// and four kinds of foe. No image files anywhere.

import { TILE } from './config.js';

export function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function drawSea(ctx, w, h, t) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1d2c52');
  grad.addColorStop(0.55, '#16264a');
  grad.addColorStop(1, '#0f1c3a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // moon glitter + slow wave strokes
  ctx.strokeStyle = 'rgba(150,190,240,0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 46; i++) {
    const x = hash2(i, 7) * w;
    const y = hash2(i, 13) * h;
    const len = 14 + hash2(i, 21) * 34;
    const drift = Math.sin(t * 0.0006 + i * 1.7) * 6;
    ctx.beginPath();
    ctx.moveTo(x + drift, y);
    ctx.quadraticCurveTo(x + drift + len / 2, y - 3, x + drift + len, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(240,246,255,0.85)';
  for (let i = 0; i < 40; i++) {
    const x = hash2(i, 31) * w;
    const y = hash2(i, 47) * 90;
    ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t * 0.001 + i));
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;
}

const TILE_COLORS = {
  '.': ['#5d8a4c', '#547f45'],
  F: ['#4c7a44', '#446e3d'],
  H: ['#8a9a58', '#7d8c4f'],
  R: ['#6f7a72', '#657068'],
  L: ['#7d8a5c', '#728052'],
};

export function drawTile(ctx, code, x, y, px, py, t) {
  const s = TILE;
  if (code === '~' || code === 'C') {
    // open water / cliff drop inside the island outline
    const grad = ctx.createLinearGradient(px, py, px, py + s);
    if (code === '~') { grad.addColorStop(0, '#27497e'); grad.addColorStop(1, '#1a3560'); }
    else { grad.addColorStop(0, '#3a3f5e'); grad.addColorStop(1, '#141830'); }
    ctx.fillStyle = grad;
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = code === '~' ? 'rgba(170,210,250,0.35)' : 'rgba(190,200,240,0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 16 + i * 22 + Math.sin(t * 0.002 + x + i) * 2;
      ctx.beginPath();
      ctx.moveTo(px + 10 + hash2(x * 3 + i, y) * 14, wy);
      ctx.quadraticCurveTo(px + s / 2, wy - 4, px + s - 12 - hash2(x, y * 3 + i) * 12, wy);
      ctx.stroke();
    }
    if (code === 'C') {
      ctx.fillStyle = 'rgba(10,12,28,0.5)';
      ctx.beginPath();
      ctx.moveTo(px + 8, py + s - 6);
      ctx.lineTo(px + s / 2, py + 22);
      ctx.lineTo(px + s - 8, py + s - 6);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }
  const [a, b] = TILE_COLORS[code] || TILE_COLORS['.'];
  ctx.fillStyle = (x + y) % 2 === 0 ? a : b;
  ctx.fillRect(px, py, s, s);
  // grass speckles, fixed per tile
  ctx.fillStyle = 'rgba(255,255,220,0.10)';
  for (let i = 0; i < 7; i++) {
    const gx = px + 6 + hash2(x * 9 + i, y * 5) * (s - 12);
    const gy = py + 6 + hash2(x * 5, y * 9 + i) * (s - 12);
    ctx.fillRect(gx, gy, 3, 2);
  }
  ctx.fillStyle = 'rgba(20,40,20,0.14)';
  for (let i = 0; i < 5; i++) {
    const gx = px + 6 + hash2(x * 7 + i, y * 11) * (s - 12);
    const gy = py + 6 + hash2(x * 11, y * 7 + i) * (s - 12);
    ctx.fillRect(gx, gy, 4, 2);
  }
  if (code === 'H') {
    // sun-bleached plateau rim
    ctx.strokeStyle = 'rgba(250,230,160,0.55)';
    ctx.lineWidth = 3;
    rr(ctx, px + 5, py + 5, s - 10, s - 10, 8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(250,230,160,0.9)';
    ctx.font = 'bold 13px Trebuchet MS, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('+1', px + s - 8, py + 18);
  }
  if (code === 'F') drawPines(ctx, px, py, x, y);
  if (code === 'R') drawRock(ctx, px, py, x, y);
}

function drawPines(ctx, px, py, x, y) {
  const spots = [[0.26, 0.62, 1], [0.68, 0.5, 1.2], [0.48, 0.78, 0.8]];
  for (const [fx, fy, scale] of spots) {
    const cx = px + TILE * fx + (hash2(x, y) - 0.5) * 6;
    const base = py + TILE * fy + 12;
    const hgt = 34 * scale;
    ctx.fillStyle = '#5a3d24';
    ctx.fillRect(cx - 2.5, base - 8, 5, 9);
    for (let layer = 0; layer < 3; layer++) {
      const wdt = (26 - layer * 6) * scale;
      const ly = base - 6 - layer * (hgt / 3.2);
      ctx.fillStyle = ['#2e5c38', '#356a40', '#3e7a49'][layer];
      ctx.beginPath();
      ctx.moveTo(cx - wdt / 2, ly);
      ctx.lineTo(cx, ly - hgt / 2.6);
      ctx.lineTo(cx + wdt / 2, ly);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(220,255,220,0.85)';
  ctx.font = 'bold 12px Trebuchet MS, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('−1', px + 6, py + 16);
}

function drawRock(ctx, px, py, x, y) {
  const cx = px + TILE / 2;
  const base = py + TILE - 12;
  const jitter = (hash2(x * 3, y * 7) - 0.5) * 8;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, base + 4, 26, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  const grad = ctx.createLinearGradient(px, py, px + TILE, base);
  grad.addColorStop(0, '#9aa5a8');
  grad.addColorStop(0.55, '#77828a');
  grad.addColorStop(1, '#57616c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - 27, base);
  ctx.lineTo(cx - 18 + jitter, py + 26);
  ctx.lineTo(cx - 2, py + 12);
  ctx.lineTo(cx + 16 - jitter, py + 24);
  ctx.lineTo(cx + 27, base);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,36,44,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(cx - 14 + jitter, py + 30);
  ctx.lineTo(cx - 2, py + 16);
  ctx.lineTo(cx + 10 - jitter, py + 30);
  ctx.stroke();
}

export function drawLighthouse(ctx, px, py, hp, maxHp, t) {
  const cx = px + TILE / 2;
  const base = py + TILE - 8;
  // rotating beam, drawn under the tower
  const ang = t * 0.00045;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const flip of [0, Math.PI]) {
    const a = ang + flip;
    const grad = ctx.createRadialGradient(cx, py + 14, 4, cx, py + 14, 300);
    grad.addColorStop(0, 'rgba(255,236,170,0.34)');
    grad.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, py + 14);
    ctx.arc(cx, py + 14, 300, a - 0.13, a + 0.13);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(cx, base + 3, 24, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // striped tower
  const bands = ['#e8e2d4', '#c74b3f', '#e8e2d4', '#c74b3f', '#e8e2d4'];
  for (let i = 0; i < bands.length; i++) {
    const wTop = 15 + i * 2.4;
    const wBot = 15 + (i + 1) * 2.4;
    const yTop = py + 18 + i * 10;
    ctx.fillStyle = bands[i];
    ctx.beginPath();
    ctx.moveTo(cx - wTop / 2, yTop);
    ctx.lineTo(cx + wTop / 2, yTop);
    ctx.lineTo(cx + wBot / 2, yTop + 10);
    ctx.lineTo(cx - wBot / 2, yTop + 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(40,30,30,0.45)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(cx - 8, py + 6, 16, 12);
  const lampGlow = 0.75 + 0.25 * Math.sin(t * 0.004);
  ctx.fillStyle = `rgba(255,224,130,${lampGlow})`;
  ctx.fillRect(cx - 7, py + 7, 14, 10);
  ctx.fillStyle = '#37415c';
  ctx.beginPath();
  ctx.moveTo(cx - 12, py + 7);
  ctx.lineTo(cx, py - 4);
  ctx.lineTo(cx + 12, py + 7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#4a3428';
  rr(ctx, cx - 4.5, base - 13, 9, 13, 4);
  ctx.fill();
  drawHpPips(ctx, cx, py - 12, hp, maxHp, '#ffd76a');
}

export function drawHpPips(ctx, cx, y, hp, maxHp, color = '#7ee787') {
  const w = 9;
  const total = maxHp * w + (maxHp - 1) * 2;
  let x = cx - total / 2;
  for (let i = 0; i < maxHp; i++) {
    ctx.fillStyle = 'rgba(10,14,24,0.65)';
    rr(ctx, x - 0.5, y - 0.5, w + 1, 6, 2);
    ctx.fill();
    ctx.fillStyle = i < hp ? color : 'rgba(255,255,255,0.18)';
    rr(ctx, x, y, w, 5, 2);
    ctx.fill();
    x += w + 2;
  }
}

function eyes(ctx, cx, cy, gap, r, color = '#1c1c26') {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx - gap, cy, r, 0, Math.PI * 2);
  ctx.arc(cx + gap, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

// Paint one unit centred at (cx, cy); `s` is the tile size scale reference.
export function drawUnit(ctx, unit, cx, cy, t) {
  const bob = Math.sin(t * 0.004 + unit.id * 1.9) * 1.6;
  const y = cy + bob;
  const face = unit.face || 1;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 27, 21, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(cx, y);
  ctx.scale(face, 1);
  const painters = { ram: paintRam, lancer: paintLancer, mortar: paintMortar,
    husk: paintHusk, spitter: paintSpitter, dart: paintDart, brute: paintBrute };
  (painters[unit.kind] || paintHusk)(ctx, unit, t);
  ctx.restore();
  if (unit.flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.75, unit.flash);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (unit.stun > 0) {
    ctx.fillStyle = '#ffe27a';
    ctx.font = 'bold 15px Trebuchet MS, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const a = t * 0.005 + (i * Math.PI * 2) / 3;
      ctx.fillText('✦', cx + Math.cos(a) * 17, cy - 30 + Math.sin(a) * 5);
    }
  }
}

function body(ctx, color, dark, w = 34, h = 38, top = -16) {
  const grad = ctx.createLinearGradient(0, top, 0, top + h);
  grad.addColorStop(0, color);
  grad.addColorStop(1, dark);
  ctx.fillStyle = grad;
  rr(ctx, -w / 2, top, w, h, 13);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,30,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // feet
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.ellipse(-9, top + h + 2, 8, 4.5, 0, 0, Math.PI * 2);
  ctx.ellipse(10, top + h + 2, 8, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintRam(ctx) {
  body(ctx, '#e8a33d', '#8a5a1d', 38, 40, -14);
  // curled horns
  ctx.strokeStyle = '#f3e3c2';
  ctx.lineWidth = 6;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(side * 19, -18, 9, side > 0 ? -0.4 : Math.PI - 2.2, side > 0 ? 2.4 : Math.PI + 0.6, side < 0);
    ctx.stroke();
  }
  // face plate + determined brow
  ctx.fillStyle = '#f6d9ae';
  ctx.beginPath();
  ctx.ellipse(0, -10, 13, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  eyes(ctx, 0, -12, 5.5, 2.4);
  ctx.strokeStyle = '#6e4514';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-9, -19); ctx.lineTo(-2, -16);
  ctx.moveTo(9, -19); ctx.lineTo(2, -16);
  ctx.stroke();
  // tower shield
  ctx.fillStyle = '#b8c4cc';
  rr(ctx, 10, -4, 17, 28, 5);
  ctx.fill();
  ctx.strokeStyle = '#5c6a72';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#c74b3f';
  ctx.beginPath();
  ctx.moveTo(18.5, 2); ctx.lineTo(23, 12); ctx.lineTo(14, 12);
  ctx.closePath();
  ctx.fill();
}

function paintLancer(ctx) {
  body(ctx, '#4fb286', '#256b4c', 32, 40, -14);
  // hood + face
  ctx.fillStyle = '#2f7d5c';
  ctx.beginPath();
  ctx.arc(0, -14, 15, Math.PI, 0);
  ctx.lineTo(13, -2); ctx.lineTo(-13, -2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f2cfa4';
  ctx.beginPath();
  ctx.ellipse(0, -10, 10.5, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  eyes(ctx, 0, -11, 4.5, 2.2);
  ctx.strokeStyle = '#8a5a3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -4, 4, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  // long pike, held diagonally
  ctx.strokeStyle = '#8a5f36';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-16, 20);
  ctx.lineTo(24, -34);
  ctx.stroke();
  ctx.fillStyle = '#d7dee6';
  ctx.beginPath();
  ctx.moveTo(24, -40); ctx.lineTo(29, -28); ctx.lineTo(19, -29);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath();
  ctx.moveTo(17, -25); ctx.lineTo(27, -22); ctx.lineTo(18, -16);
  ctx.closePath();
  ctx.fill();
}

function paintMortar(ctx) {
  body(ctx, '#7d9bdb', '#3d5796', 34, 38, -12);
  // mortar tube over the shoulder
  ctx.save();
  ctx.translate(-13, -8);
  ctx.rotate(-0.5);
  ctx.fillStyle = '#46536b';
  rr(ctx, -6, -26, 12, 30, 4);
  ctx.fill();
  ctx.fillStyle = '#222a3c';
  ctx.beginPath();
  ctx.ellipse(0, -26, 6, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#f2cfa4';
  ctx.beginPath();
  ctx.ellipse(2, -12, 12, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // goggles
  ctx.fillStyle = '#2c3550';
  rr(ctx, -9, -19, 22, 9, 4);
  ctx.fill();
  ctx.fillStyle = '#a8d8f0';
  ctx.beginPath();
  ctx.arc(-3, -14.5, 3.6, 0, Math.PI * 2);
  ctx.arc(8, -14.5, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8a5a3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(2, -5, 4.5, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();
  // shell in hand
  ctx.fillStyle = '#37415c';
  ctx.beginPath();
  ctx.ellipse(17, 12, 6, 9, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c74b3f';
  ctx.fillRect(13.5, 4, 7, 3.4);
}

function paintHusk(ctx) {
  body(ctx, '#b0563f', '#6e2f20', 36, 36, -10);
  // hunched shell plates
  ctx.fillStyle = '#8a4030';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(-8 + i * 8, -12 + (i % 2) * 3, 8, Math.PI, 0);
    ctx.fill();
  }
  eyes(ctx, 0, -2, 6, 3, '#ffd76a');
  // jagged mouth + claws
  ctx.fillStyle = '#f3e3c2';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-9 + i * 6, 7);
    ctx.lineTo(-6 + i * 6, 13);
    ctx.lineTo(-3 + i * 6, 7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#f3e3c2';
  ctx.lineWidth = 3;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(side * 18, 12 + i * 5);
      ctx.lineTo(side * 26, 16 + i * 5);
      ctx.stroke();
    }
  }
}

function paintSpitter(ctx) {
  body(ctx, '#9a6bc0', '#5b3a7d', 32, 38, -14);
  // swollen cheek sacs
  for (const side of [-1, 1]) {
    const grad = ctx.createRadialGradient(side * 13, -6, 2, side * 13, -6, 11);
    grad.addColorStop(0, '#c9a6e8');
    grad.addColorStop(1, '#7d4fa8');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(side * 13, -6, 10.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#e6d4f7';
  ctx.beginPath();
  ctx.ellipse(0, -12, 10, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  eyes(ctx, 0, -15, 4.5, 2.4, '#3a2154');
  ctx.fillStyle = '#5b3a7d';
  ctx.beginPath();
  ctx.ellipse(0, -4, 4.6, 3.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b6e36a';
  ctx.beginPath();
  ctx.arc(0, 1.5, 2.4, 0, Math.PI * 2);
  ctx.fill();
}

function paintDart(ctx) {
  // slim, leaning forward, fin crest
  ctx.save();
  ctx.rotate(0.1);
  body(ctx, '#d8c84a', '#8a7d24', 26, 38, -16);
  ctx.fillStyle = '#e87a4a';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-4 + i * 5, -24);
    ctx.lineTo(1 + i * 5, -38 + i * 3);
    ctx.lineTo(6 + i * 5, -23);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f7ecc0';
  ctx.beginPath();
  ctx.ellipse(1, -13, 10, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  eyes(ctx, 1, -14, 4.5, 2.6, '#4a3d10');
  ctx.strokeStyle = '#8a6d1d';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-4, -5);
  ctx.quadraticCurveTo(2, -1, 8, -6);
  ctx.stroke();
  ctx.restore();
}

function paintBrute(ctx) {
  body(ctx, '#7a4a52', '#47262c', 46, 44, -18);
  // shoulder boulders
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#5d363e';
    ctx.beginPath();
    ctx.arc(side * 21, -14, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6e424b';
    ctx.beginPath();
    ctx.arc(side * 19, -18, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#a8766e';
  ctx.beginPath();
  ctx.ellipse(0, -12, 14, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  eyes(ctx, 0, -15, 6, 2.8, '#ff9a5c');
  ctx.strokeStyle = '#3c1f24';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-11, -22); ctx.lineTo(-3, -19);
  ctx.moveTo(11, -22); ctx.lineTo(3, -19);
  ctx.stroke();
  // tusks
  ctx.fillStyle = '#f3e3c2';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 9, -2);
    ctx.lineTo(side * 13, -13);
    ctx.lineTo(side * 5, -4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#3c1f24';
  rr(ctx, -7, -5, 14, 4.5, 2);
  ctx.fill();
}
