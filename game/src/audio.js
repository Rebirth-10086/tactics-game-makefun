// Tiny synthesized sound kit — no audio files, everything is oscillators
// and filtered noise, created lazily on the first user gesture.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
  if (muted) return;
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, gain = 0.1, freq = 800, delay = 0) {
  if (muted) return;
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.06); },
  move() { noise(0.09, 0.04, 500); },
  shove() { noise(0.16, 0.16, 900); tone(150, 0.16, 'square', 0.07, 70); },
  crash() { noise(0.24, 0.2, 420); tone(90, 0.26, 'square', 0.1, 45); },
  splash() { noise(0.5, 0.14, 1400); tone(520, 0.42, 'sine', 0.05, 110); },
  hurt() { tone(220, 0.14, 'sawtooth', 0.07, 140); },
  die() { tone(340, 0.3, 'triangle', 0.09, 60); },
  horn() { tone(196, 0.34, 'sawtooth', 0.06); tone(294, 0.34, 'sawtooth', 0.045, null, 0.02); },
  bell() { tone(880, 0.5, 'sine', 0.08); tone(1318, 0.4, 'sine', 0.04, null, 0.03); },
  boom() { noise(0.42, 0.22, 300); tone(70, 0.42, 'sine', 0.16, 38); },
  denied() { tone(180, 0.1, 'square', 0.05, 150); },
};
