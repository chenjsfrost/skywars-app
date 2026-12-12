// All sound is synthesised here with the Web Audio API. There are no audio files.
let ctx = null, master = null, noiseBuf = null, blade = null, muted = false, shine = null;
const LEVEL = 0.72; // overall loudness
let vol = 1; // loudness of the sound being started right now: see play()
// Sounds heard many times a minute sit further back than the rare ones.
const SOFT = { coin: 0.45, ui: 0.5, kill: 0.7, pickup: 0.65, drop: 0.7, swing: 0.75, quick: 0.75, shot: 0.8, bolt: 0.6, talk: 0.6, skillReady: 0.5, heal: 0.6, boon: 0.75, upgrade: 0.8, bladeHit: 0.85, shotHit: 0.8, arrowHit: 0.85, windup: 0.7, voice: 0.8, guardUp: 0.7, dodge: 0.8, thud: 0.8 };
const last = {};
// The browser was minimised, the tab hidden or another app brought forward: everything stops at once, the hum
// and any echo included, and comes back when the game is in front again.
let away = false;
function setAway(a) {
  if (a === away) return;
  away = a;
  if (!ctx) return;
  try { if (a) ctx.suspend(); else ctx.resume(); } catch (e) { /* ignore */ }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => setAway(document.hidden));
  window.addEventListener('pagehide', () => setAway(true));
  window.addEventListener('pageshow', () => setAway(document.hidden));
  window.addEventListener('blur', () => setAway(true)); // another window or app in front
  window.addEventListener('focus', () => setAway(document.hidden));
}
const rnd = (a, b) => a + Math.random() * (b - a);

function init() {
  if (away) return false;
  if (ctx) { if (ctx.state !== 'running') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : LEVEL;
  // Take the edge off: roll the top end away so bells and zaps do not pierce, then a gentle ceiling.
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 2800; shelf.gain.value = -7;
  const top = ctx.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 7000; top.Q.value = 0.5;
  shelf.connect(top).connect(comp);
  master.connect(shelf);
  comp.connect(ctx.destination);
  // A stone-hall tail made from decaying noise. Everything gets a little of it; chimes and steel send more through "shine".
  const len = Math.floor(ctx.sampleRate * 1.9), imp = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const b = imp.getChannelData(c); for (let i = 0; i < len; i++) b[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * (i < 400 ? i / 400 : 1); }
  const hall = ctx.createConvolver(); hall.buffer = imp;
  const wet = ctx.createGain(); wet.gain.value = 0.28;
  const room = ctx.createGain(); room.gain.value = 0.07;
  shine = ctx.createGain(); shine.gain.value = 0.5;
  master.connect(room).connect(hall);
  shine.connect(hall);
  hall.connect(wet).connect(shelf);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

// One pitched voice: glides f0 -> f1 over dur, optional vibrato and filter sweep.
function tone({ type = 'sine', f0, f1 = f0, dur = 0.2, gain = 0.1, delay = 0, attack = 0.004, vib = 0, vibRate = 30, lp0 = 0, lp1 = 0, bp0 = 0, bp1 = 0, rev = 0 }) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  if (vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = vibRate; lg.gain.value = vib; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * vol), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out = o;
  if (lp0) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(lp0, t); f.frequency.exponentialRampToValueAtTime(lp1 || lp0, t + dur); o.connect(f); out = f; }
  if (bp0) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3.5; f.frequency.setValueAtTime(bp0, t); f.frequency.exponentialRampToValueAtTime(bp1 || bp0, t + dur); out.connect(f); out = f; }
  out.connect(g).connect(master);
  if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(shine); }
  o.start(t); o.stop(t + dur + 0.05);
}
// Struck metal: a handful of partials that are not whole multiples of each other, the higher ones dying first.
const BELL = [1, 2.76, 5.4, 8.93], PLATE = [1, 1.59, 2.14, 3.01, 4.2];
function ring(f, dur, gain, { delay = 0, set = BELL, rev = 0.5 } = {}) {
  set.forEach((m, i) => tone({ type: 'sine', f0: f * m, f1: f * m * 0.996, dur: dur / (1 + i * 0.7), gain: gain / (1 + i * 1.5), delay, attack: 0.002, rev }));
}
// A run of small bells, for anything precious.
function chime(notes, { step = 0.07, dur = 0.6, gain = 0.07, delay = 0, rev = 0.7 } = {}) {
  notes.forEach((f, i) => { tone({ type: 'sine', f0: f, dur, gain, delay: delay + i * step, attack: 0.002, rev }); tone({ type: 'sine', f0: f * 3.01, dur: dur * 0.35, gain: gain * 0.15, delay: delay + i * step, attack: 0.002, rev }); });
}
// Filtered noise burst with a filter sweep.
function noise({ dur = 0.2, gain = 0.1, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, delay = 0, attack = 0.004, rev = 0 }) {
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * vol), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(shine); }
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}

const SOUNDS = {
  // ---- arc blade
  ignite() { // the blade snapping on: a rising snarl, a crack, then it settles
    tone({ type: 'sawtooth', f0: 40, f1: 190, dur: 0.38, gain: 0.16, lp0: 300, lp1: 2600, vib: 14, vibRate: 33 });
    tone({ type: 'square', f0: 60, f1: 95, dur: 0.5, gain: 0.07, delay: 0.05 });
    noise({ dur: 0.3, gain: 0.12, f0: 500, f1: 5000, q: 2 });
    noise({ dur: 0.07, gain: 0.2, type: 'highpass', f0: 4000, delay: 0.3 });
  },
  retract() {
    tone({ type: 'sawtooth', f0: 180, f1: 38, dur: 0.3, gain: 0.12, lp0: 2200, lp1: 250 });
    noise({ dur: 0.22, gain: 0.07, f0: 3000, f1: 300, q: 2 });
  },
  swing(o) { // steel through air: a fast whoosh with a thin edge whistle, alternating direction per swing
    const up = o && o.dir > 0, a = rnd(0.94, 1.08);
    noise({ dur: 0.22, gain: 0.16, f0: up ? 500 : 3400, f1: up ? 4200 : 420, q: 1.1, attack: 0.03 });
    noise({ dur: 0.16, gain: 0.07, type: 'highpass', f0: up ? 3000 : 7000, f1: up ? 8000 : 2500, attack: 0.04, delay: 0.02 });
    tone({ type: 'sawtooth', f0: (up ? 150 : 260) * a, f1: (up ? 300 : 110) * a, dur: 0.24, gain: 0.09, lp0: 900, lp1: 2800, vib: 18, vibRate: 41 });
    tone({ type: 'triangle', f0: 95 * a, f1: 140 * a, dur: 0.28, gain: 0.07 });
  },
  bladeHit() { // a cut landing: the crack of impact, a short ring of steel, a spit of sparks, and weight underneath
    const f = rnd(1500, 2100);
    noise({ dur: 0.05, gain: 0.34, type: 'highpass', f0: 1800 });
    noise({ dur: 0.16, gain: 0.2, f0: 2600, f1: 700, q: 0.8 });
    ring(f, 0.22, 0.07, { set: PLATE, rev: 0.4 });
    for (let i = 0; i < 4; i++) noise({ dur: 0.03, gain: 0.13, f0: rnd(3000, 8000), q: 8, delay: 0.03 + i * rnd(0.02, 0.045) });
    tone({ type: 'sine', f0: 170, f1: 46, dur: 0.2, gain: 0.34 });
    tone({ type: 'square', f0: 240, f1: 60, dur: 0.12, gain: 0.1, lp0: 1400, lp1: 300 });
  },
  clash() { // blade catching a blow on guard: a hard clang that rings on in the hall
    const f = rnd(1050, 1350);
    noise({ dur: 0.04, gain: 0.32, type: 'highpass', f0: 3500 });
    ring(f, 0.8, 0.11, { set: PLATE, rev: 0.8 });
    ring(f * 1.34, 0.5, 0.05, { set: BELL, rev: 0.6, delay: 0.012 });
    tone({ type: 'square', f0: f * 0.5, f1: f * 0.24, dur: 0.1, gain: 0.09, lp0: 3000, lp1: 600 });
    tone({ type: 'sine', f0: 150, f1: 60, dur: 0.14, gain: 0.22 });
  },
  guardUp() { tone({ type: 'sawtooth', f0: 120, f1: 210, dur: 0.12, gain: 0.07, lp0: 1500, lp1: 2500 }); },
  // ---- twin sparklocks
  shot(o) { // a tight capacitor snap: zap, click, sub thump; the two guns are tuned a third apart
    const a = (o && o.side ? 1.19 : 1) * rnd(0.97, 1.04);
    tone({ type: 'square', f0: 1900 * a, f1: 210 * a, dur: 0.13, gain: 0.1, lp0: 6000, lp1: 900 });
    tone({ type: 'sawtooth', f0: 3200 * a, f1: 700 * a, dur: 0.06, gain: 0.05 });
    tone({ type: 'sine', f0: 170, f1: 48, dur: 0.12, gain: 0.2 });
    noise({ dur: 0.05, gain: 0.16, type: 'highpass', f0: 3500 });
    noise({ dur: 0.22, gain: 0.03, f0: 1800 * a, f1: 500, q: 6, delay: 0.04 }); // tail
  },
  shotHit() {
    noise({ dur: 0.04, gain: 0.22, type: 'highpass', f0: 2600 });
    noise({ dur: 0.1, gain: 0.14, f0: 3800, f1: 1000, q: 2 });
    tone({ type: 'triangle', f0: 760, f1: 170, dur: 0.1, gain: 0.1 });
    tone({ type: 'sine', f0: 150, f1: 55, dur: 0.12, gain: 0.18 });
  },
  holster() { // guns spinning up when drawn
    tone({ type: 'sine', f0: 300, f1: 1700, dur: 0.3, gain: 0.05 });
    tone({ type: 'sine', f0: 360, f1: 2040, dur: 0.3, gain: 0.04, delay: 0.07 });
    noise({ dur: 0.04, gain: 0.12, type: 'highpass', f0: 3000, delay: 0.3 });
    noise({ dur: 0.04, gain: 0.12, type: 'highpass', f0: 3600, delay: 0.37 });
  },
  // ---- world
  hurt() { // you, taking it: a dull body blow and the breath going out
    tone({ type: 'sine', f0: 130, f1: 40, dur: 0.3, gain: 0.4 });
    tone({ type: 'sawtooth', f0: 170, f1: 52, dur: 0.26, gain: 0.14, lp0: 1300, lp1: 260 });
    noise({ dur: 0.07, gain: 0.22, type: 'lowpass', f0: 1800 });
    noise({ dur: 0.22, gain: 0.07, f0: 900, f1: 300, q: 1.5, delay: 0.05 });
  },
  kill(o) {
    if (o && o.drone) { // a drone coming apart: descending whine and a pop
      tone({ type: 'square', f0: 900, f1: 60, dur: 0.4, gain: 0.08, vib: 60, vibRate: 22, lp0: 3000, lp1: 400 });
      noise({ dur: 0.3, gain: 0.16, f0: 2500, f1: 200, q: 1, delay: 0.08 });
      noise({ dur: 0.05, gain: 0.2, type: 'highpass', f0: 3000, delay: 0.1 });
    } else { // the finishing blow: a heavy drop, armour giving way, and a faint bright tail
      tone({ type: 'sine', f0: 140, f1: 34, dur: 0.45, gain: 0.4 });
      tone({ type: 'sawtooth', f0: 210, f1: 44, dur: 0.36, gain: 0.1, lp0: 1500, lp1: 200 });
      noise({ dur: 0.28, gain: 0.14, type: 'lowpass', f0: 1100, f1: 200, delay: 0.04 });
      ring(rnd(700, 900), 0.3, 0.035, { set: PLATE, rev: 0.6, delay: 0.05 });
    }
  },
  bolt() { tone({ type: 'sawtooth', f0: 520, f1: 1500, dur: 0.14, gain: 0.05, lp0: 2500 }); noise({ dur: 0.1, gain: 0.04, f0: 2800, q: 4 }); },
  windup() { tone({ type: 'sawtooth', f0: 110, f1: 240, dur: 0.3, gain: 0.05, lp0: 900, lp1: 2200, vib: 10, vibRate: 37 }); },
  // A raider's voice: a buzzing throat shaped by a moving mouth filter. pitch varies per soldier.
  voice(o) {
    const p = (o && o.pitch) || 1, k = o && o.kind, v = (f0, f1, dur, b0, b1, gain = 0.3, delay = 0) => { tone({ type: 'sawtooth', f0: f0 * p, f1: f1 * p, dur, gain, bp0: b0, bp1: b1, vib: 6, vibRate: 11, delay }); noise({ dur: dur * 0.6, gain: 0.02, f0: 2400, q: 1, delay }); };
    if (k === 'attack') v(170, 120, 0.24, 1100, 650, 0.4);
    else if (k === 'hurt') v(230, 150, 0.16, 1300, 700, 0.35);
    else if (k === 'death') { v(210, 80, 0.6, 900, 320, 0.4); }
    else if (k === 'alert') v(140, 215, 0.22, 650, 1250);
    else { v(150, 190, 0.16, 800, 1100); v(195, 125, 0.26, 1100, 600, 0.3, 0.17); } // taunt
  },
  thud() { tone({ type: 'sine', f0: 120, f1: 38, dur: 0.2, gain: 0.36 }); noise({ dur: 0.1, gain: 0.16, type: 'lowpass', f0: 700 }); noise({ dur: 0.03, gain: 0.1, type: 'highpass', f0: 2500 }); },
  slam() { tone({ type: 'sine', f0: 90, f1: 28, dur: 0.5, gain: 0.45 }); noise({ dur: 0.35, gain: 0.3, type: 'lowpass', f0: 900, f1: 120 }); noise({ dur: 0.08, gain: 0.2, type: 'highpass', f0: 3000 }); },
  charge() { tone({ type: 'sawtooth', f0: 240, f1: 1300, dur: 0.55, gain: 0.05, lp0: 900, lp1: 4000, vib: 20, vibRate: 45 }); },
  dodge() { noise({ dur: 0.2, gain: 0.11, f0: 700, f1: 3200, q: 1, attack: 0.03 }); noise({ dur: 0.12, gain: 0.04, type: 'highpass', f0: 5000, delay: 0.05 }); },
  quick(o) { // the fangs: short, high, alternating
    const a = (o && o.dir > 0 ? 1.12 : 1) * (0.96 + Math.random() * 0.09);
    noise({ dur: 0.11, gain: 0.13, f0: 4200 * a, f1: 1100, q: 1.4, attack: 0.015 });
    tone({ type: 'sawtooth', f0: 420 * a, f1: 190 * a, dur: 0.12, gain: 0.07, lp0: 1800, lp1: 3600, vib: 22, vibRate: 55 });
  },
  shieldBlock() { // a blow landing on the bulwark: a deep gong under a buzz of energy
    tone({ type: 'sine', f0: 210, f1: 196, dur: 0.9, gain: 0.22 }); tone({ type: 'sine', f0: 317, f1: 300, dur: 0.6, gain: 0.1 });
    tone({ type: 'sawtooth', f0: 95, f1: 70, dur: 0.25, gain: 0.12, lp0: 900, lp1: 300, vib: 12, vibRate: 48 });
    noise({ dur: 0.08, gain: 0.2, type: 'highpass', f0: 3500 });
  },
  staffDraw() { [392, 587, 880].forEach((f, i) => tone({ type: 'sine', f0: f, f1: f * 1.01, dur: 0.7, gain: 0.06, delay: i * 0.08, vib: 4, vibRate: 6 })); noise({ dur: 0.5, gain: 0.03, f0: 4000, f1: 9000, q: 3 }); },
  cast() { // gathering air, then release
    noise({ dur: 0.3, gain: 0.1, f0: 500, f1: 4200, q: 2.5 });
    tone({ type: 'sine', f0: 330, f1: 990, dur: 0.28, gain: 0.1, vib: 30, vibRate: 19 });
    tone({ type: 'triangle', f0: 660, f1: 1480, dur: 0.22, gain: 0.05, delay: 0.05 });
    tone({ type: 'sine', f0: 140, f1: 60, dur: 0.2, gain: 0.14, delay: 0.1 });
  },
  boom(o) { // a burst: crack, body, rumble
    const big = o && o.big ? 1.4 : 1;
    noise({ dur: 0.07, gain: 0.3 * big, type: 'highpass', f0: 2200 });
    noise({ dur: 0.5 * big, gain: 0.3 * big, type: 'lowpass', f0: 1400, f1: 120 });
    tone({ type: 'sine', f0: 120, f1: 32, dur: 0.5 * big, gain: 0.4 });
    for (let i = 0; i < 3; i++) noise({ dur: 0.04, gain: 0.1, f0: 2000 + Math.random() * 4000, q: 8, delay: 0.08 + i * (0.04 + Math.random() * 0.05) });
  },
  bowPull() { // limbs flexing and the string charging up
    tone({ type: 'sawtooth', f0: 70, f1: 110, dur: 0.8, gain: 0.05, lp0: 400, lp1: 900, vib: 5, vibRate: 23 });
    tone({ type: 'sine', f0: 500, f1: 1400, dur: 0.85, gain: 0.035 });
  },
  bowLoose(o) { // twang and the arrow tearing away
    const p = (o && o.power) || 1;
    tone({ type: 'triangle', f0: 300 + 260 * p, f1: 120, dur: 0.35, gain: 0.16, vib: 25, vibRate: 70 });
    tone({ type: 'sine', f0: 900 + 500 * p, f1: 500, dur: 0.12, gain: 0.07 });
    noise({ dur: 0.25 + 0.2 * p, gain: 0.07 + 0.08 * p, f0: 5000, f1: 900, q: 1.2 });
  },
  arrowHit() { tone({ type: 'sine', f0: 200, f1: 60, dur: 0.14, gain: 0.3 }); tone({ type: 'square', f0: 190, f1: 70, dur: 0.1, gain: 0.1, lp0: 1200, lp1: 300 }); noise({ dur: 0.04, gain: 0.22, type: 'highpass', f0: 2400 }); noise({ dur: 0.1, gain: 0.12, f0: 4200, f1: 1500, q: 3 }); },
  cannon() { // coils dump, then a shell the size of a fist leaves
    tone({ type: 'sine', f0: 150, f1: 28, dur: 0.55, gain: 0.5 });
    tone({ type: 'sawtooth', f0: 700, f1: 60, dur: 0.3, gain: 0.16, lp0: 3000, lp1: 300 });
    noise({ dur: 0.09, gain: 0.35, type: 'highpass', f0: 1800 });
    noise({ dur: 0.6, gain: 0.2, type: 'lowpass', f0: 1100, f1: 150 });
    tone({ type: 'sine', f0: 200, f1: 1600, dur: 0.9, gain: 0.03, delay: 0.25 }); // recharge whine
  },
  parry() { // a perfect parry: one clear bell over a thump, the sound of time catching
    ring(1320, 1.1, 0.16, { set: BELL, rev: 1 });
    ring(1980, 0.7, 0.06, { set: PLATE, rev: 0.8, delay: 0.01 });
    tone({ type: 'sine', f0: 160, f1: 50, dur: 0.25, gain: 0.32 });
    noise({ dur: 0.05, gain: 0.28, type: 'highpass', f0: 5000 });
  },
  counter() { // the answering blow
    tone({ type: 'sawtooth', f0: 900, f1: 120, dur: 0.22, gain: 0.2, lp0: 5000, lp1: 600 });
    tone({ type: 'sine', f0: 110, f1: 36, dur: 0.35, gain: 0.4 });
    noise({ dur: 0.12, gain: 0.25, f0: 2600, f1: 500, q: 1 });
  },
  boon() { chime([523, 659, 784, 1047, 1319], { step: 0.07, dur: 0.7, gain: 0.07 }); },
  horn() { // a wave is coming
    tone({ type: 'sawtooth', f0: 98, f1: 110, dur: 0.9, gain: 0.12, lp0: 500, lp1: 900, attack: 0.15 });
    tone({ type: 'sawtooth', f0: 147, f1: 165, dur: 0.9, gain: 0.07, lp0: 600, lp1: 1100, attack: 0.15 });
  },
  fail() { [392, 330, 262].forEach((f, i) => tone({ type: 'triangle', f0: f, f1: f * 0.97, dur: 0.4, gain: 0.1, delay: i * 0.16 })); },
  step() { noise({ dur: 0.06, gain: rnd(0.025, 0.04), type: 'lowpass', f0: rnd(260, 420) }); },
  coin() { // loose coin: two small bright pings
    const a = rnd(0.97, 1.05);
    tone({ type: 'sine', f0: 2090 * a, dur: 0.09, gain: 0.06, attack: 0.002, rev: 0.3 });
    tone({ type: 'sine', f0: 3140 * a, dur: 0.22, gain: 0.055, delay: 0.055, attack: 0.002, rev: 0.4 });
    tone({ type: 'sine', f0: 5210 * a, dur: 0.1, gain: 0.02, delay: 0.055, attack: 0.002 });
  },
  ui() { tone({ type: 'sine', f0: 880, f1: 1100, dur: 0.05, gain: 0.05, attack: 0.002 }); noise({ dur: 0.015, gain: 0.05, type: 'highpass', f0: 4000 }); },
  talk() { tone({ type: 'triangle', f0: rnd(170, 230), f1: rnd(140, 260), dur: 0.09, gain: 0.05, lp0: 900 }); },
  upgrade(o) { // hammer on the anvil, twice, then a rising run of bells that gets richer with each glow tier
    const tier = (o && o.tier) || 0;
    [0, 0.16].forEach((d, i) => {
      noise({ dur: 0.04, gain: 0.26, type: 'highpass', f0: 2500, delay: d });
      ring(i ? 2350 : 2100, 0.5, 0.07, { set: PLATE, rev: 0.7, delay: d });
      tone({ type: 'sine', f0: 190, f1: 70, dur: 0.1, gain: 0.2, delay: d });
    });
    chime([392, 494, 587, 784, 988, 1175].slice(0, 3 + Math.min(3, tier)), { step: 0.07, dur: 0.6, gain: 0.06, delay: 0.3 });
  },
  glow() { // a new glow tier: a wide rising shimmer
    chime([523, 659, 784, 1047, 1319, 1568, 2093], { step: 0.085, dur: 1.1, gain: 0.06, rev: 1 });
    noise({ dur: 1.2, gain: 0.03, type: 'highpass', f0: 5000, f1: 11000, attack: 0.4, rev: 0.8 });
    tone({ type: 'sine', f0: 131, f1: 262, dur: 1.2, gain: 0.1, attack: 0.3 });
  },
  skill() { tone({ type: 'sawtooth', f0: 220, f1: 880, dur: 0.22, gain: 0.09, lp0: 1200, lp1: 5000 }); tone({ type: 'sine', f0: 1320, f1: 1760, dur: 0.3, gain: 0.06, delay: 0.08 }); noise({ dur: 0.2, gain: 0.08, f0: 2000, f1: 6000, q: 0.8 }); },
  skillReady() { tone({ type: 'triangle', f0: 880, f1: 1320, dur: 0.12, gain: 0.05 }); },
  snipe() { noise({ dur: 0.08, gain: 0.3, type: 'highpass', f0: 2500 }); tone({ type: 'sawtooth', f0: 1800, f1: 200, dur: 0.25, gain: 0.12, lp0: 5000, lp1: 600 }); tone({ type: 'sine', f0: 120, f1: 50, dur: 0.2, gain: 0.2 }); },
  fuse() { for (let i = 0; i < 6; i++) tone({ type: 'square', f0: 900 + i * 140, dur: 0.05, gain: 0.07, delay: i * (0.16 - i * 0.012), lp0: 3000 }); },
  heal() { chime([660, 990, 1320], { step: 0.08, dur: 0.4, gain: 0.04 }); },
  // ---- treasure and the forge
  drop(o) { // something precious hitting the ground: common is one small bell, legendary is a struck bell with a rising run above it
    const r = (o && o.r) || 0;
    if (r === 0) { ring(1568, 0.5, 0.06, { rev: 0.6 }); return; }
    noise({ dur: 0.05, gain: 0.14, type: 'highpass', f0: 6000 });
    ring(r === 2 ? 784 : 1047, r === 2 ? 1.8 : 1.1, 0.12, { rev: 1 });
    chime(r === 2 ? [1568, 1976, 2349, 3136, 3951] : [1568, 2093, 2637], { step: 0.075, dur: 0.8, gain: 0.05, delay: 0.1, rev: 1 });
    if (r === 2) tone({ type: 'sine', f0: 98, f1: 196, dur: 1.2, gain: 0.14, attack: 0.2 });
  },
  pickup(o) { // taking it: a quick upward flick of bells
    const r = (o && o.r) || 0, base = [1319, 1760, 2637];
    chime(r === 2 ? base.concat(3520, 4186) : r ? base.concat(3520) : base.slice(0, 2), { step: 0.045, dur: 0.35, gain: 0.055 });
    noise({ dur: 0.12, gain: 0.04, type: 'highpass', f0: 5000, f1: 9000, attack: 0.03 });
  },
  relic() { // a relic: a deep bell, then a slow bright chord opening above it
    ring(196, 2.6, 0.22, { rev: 1 });
    ring(392, 1.8, 0.08, { set: PLATE, rev: 1, delay: 0.02 });
    chime([784, 988, 1175, 1568, 1976, 2349], { step: 0.11, dur: 1.3, gain: 0.06, delay: 0.25, rev: 1 });
    noise({ dur: 1.6, gain: 0.03, type: 'highpass', f0: 6000, f1: 12000, attack: 0.5, delay: 0.2, rev: 1 });
  },
  craft() { // a weapon made: three hammer blows speeding up, a quench, and the finished ring
    [0, 0.2, 0.36].forEach((d, i) => {
      noise({ dur: 0.04, gain: 0.28, type: 'highpass', f0: 2400, delay: d });
      ring(1900 + i * 240, 0.45, 0.08, { set: PLATE, rev: 0.7, delay: d });
      tone({ type: 'sine', f0: 180, f1: 60, dur: 0.12, gain: 0.26, delay: d });
    });
    noise({ dur: 0.7, gain: 0.1, type: 'highpass', f0: 3000, f1: 9000, attack: 0.05, delay: 0.52 }); // quench
    ring(880, 1.6, 0.12, { rev: 1, delay: 0.75 });
    chime([1319, 1760, 2217, 2637], { step: 0.08, dur: 0.9, gain: 0.05, delay: 0.85, rev: 1 });
  },
  thunder() {
    noise({ dur: 0.12, gain: 0.3, type: 'highpass', f0: 1500 });
    noise({ dur: 2.6, gain: 0.35, type: 'lowpass', f0: 320, f1: 60, delay: 0.12, attack: 0.05 });
    tone({ type: 'sine', f0: 60, f1: 30, dur: 1.8, gain: 0.25, delay: 0.1 });
  },
};

// The arc blade's live hum: three detuned oscillators with an electrical flutter. Pitch and volume follow
// how fast the blade is moving, so turning or swinging makes it swell. Higher forge tiers add a shimmer.
function ensureBlade() {
  if (blade) return blade;
  const mk = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
  const o1 = mk('sawtooth', 92), o2 = mk('sawtooth', 138.4), o3 = mk('square', 46), shim = mk('sine', 736);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 2;
  const trem = ctx.createGain(); trem.gain.value = 0.8;
  const lfo = mk('sine', 27), lfoG = ctx.createGain(); lfoG.gain.value = 0.2;
  lfo.connect(lfoG).connect(trem.gain);
  const out = ctx.createGain(); out.gain.value = 0;
  const g3 = ctx.createGain(); g3.gain.value = 0.5;
  o1.connect(lp); o2.connect(lp); o3.connect(g3).connect(lp);
  const sg = ctx.createGain(); sg.gain.value = 0;
  const sl = mk('sine', 5.3), slg = ctx.createGain(); slg.gain.value = 9;
  sl.connect(slg).connect(shim.frequency);
  shim.connect(sg).connect(master);
  lp.connect(trem).connect(out).connect(master);
  blade = { o1, o2, o3, lp, out, sg, lfo };
  return blade;
}

export const audio = {
  get ctx() { return ctx; },
  get muted() { return muted; },
  unlock() { return init(); },
  setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : LEVEL, ctx.currentTime, 0.05); },
  play(name, opts) {
    try {
      if (!init() || muted) return;
      // The same sound again straight away is dropped; again within a second or so it comes in quieter each time,
      // so a run of kills or pickups fades into the background instead of ringing at full strength every time.
      const now = ctx.currentTime, L = last[name] || (last[name] = { t: -9, n: 0 });
      if (now - L.t < 0.05) return;
      L.n = now - L.t < 1.3 ? Math.min(L.n + 1, 5) : 0;
      L.t = now;
      vol = (SOFT[name] || 1) * Math.pow(0.84, L.n);
      SOUNDS[name](opts);
    } catch (e) { /* audio unavailable */ } finally { vol = 1; }
  },
  // active: blade drawn and in play. motion 0..1: how fast it is moving. guard 0..1. tier 0..4.
  blade(active, motion, guard, tier) {
    if (!ctx || away) return;
    try {
      const b = ensureBlade(), now = ctx.currentTime, k = 1 + motion * 0.5 + guard * 0.16;
      b.o1.frequency.setTargetAtTime(92 * k, now, 0.04);
      b.o2.frequency.setTargetAtTime(138.4 * k, now, 0.04);
      b.o3.frequency.setTargetAtTime(46 * k, now, 0.04);
      b.lp.frequency.setTargetAtTime(650 + motion * 2400 + guard * 500, now, 0.05);
      b.lfo.frequency.setTargetAtTime(27 + guard * 22 + motion * 10, now, 0.1);
      b.out.gain.setTargetAtTime(active ? 0.014 + motion * 0.07 + guard * 0.015 : 0, now, 0.06); // the hum is always there, so it stays low
      b.sg.gain.setTargetAtTime(active ? tier * 0.0035 * (1 + motion * 2) : 0, now, 0.2);
    } catch (e) { /* ignore */ }
  },
};
