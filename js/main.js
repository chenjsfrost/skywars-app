import { THREE, createRenderer, buildSurfaces, hdr, softGlow, mesh, sphere, lerp, clamp } from './gfx.js?v=6dd79211';
import { buildWorld, ISLAND_R, SPAWN, VENN_POS, FORGE_POS } from './world.js?v=6dd79211';
import { buildViewmodel as makeViewmodel, buildEnemy, buildNest, buildAnchor, buildCompanion, freeModel } from './models.js?v=6dd79211';
import { createSky, WEATHERS, TIME_PRESETS } from './sky.js?v=6dd79211';
import { audio } from './audio.js?v=6dd79211';
import { buildWarDecor, buildCamp, buildNpcProps } from './war.js?v=6dd79211';
import { createLink } from './net.js?v=6dd79211';
import { cloud, pretty } from './cloud.js?v=6dd79211';
import { buildShip, buildReef, buildVault, SHIP_POS, LANDING, ROD_POS, ZONES, PYLON_POS, PYLON_GOAL, WELL_R } from './voyage.js?v=6dd79211';
import {
  RELICS, GEAR_SLOTS, GEAR_LEGEND, ARMOUR_K, GEAR_RECIPES, COMPANIONS,
  LEGIONS, BLADE_COLORS, WEAPONS, MATS, GLOW_TIERS, MAX_LEVEL, QUESTS, INTRO, NPC_NAME, SEASON,
  upgradeCost, upgradeNeed, patrolQuest, missionQuest, MISSION_KINDS, BOONS, NPC_INFO, CONTRACTS, SCOUT_RUMOURS, DESERTER, DESERTER_AFTER, SKILLS, ENEMY_HINTS, RARITY, MOD_STATS, MOD_POWERS,
} from './data.js?v=6dd79211';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');
const SAVE_KEY = 'skywars-save-v1';
const ease = (rate, dt) => 1 - Math.exp(-rate * dt); // how far to close a gap this frame, whatever the frame rate
const damp = (f, dt) => 1 - Math.pow(1 - f, dt * 60); // a per-frame blend written for 60 fps, made frame-rate independent
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- save
function newSave() {
  return {
    v: 1, color: BLADE_COLORS[0], legion: null, bucks: 0, mats: { ion: 0, void: 0, core: 0 },
    level: 0, owned: ['arcblade'], equipped: 'arcblade',
    quest: 0, qState: 'offer', qCount: 0, patrols: 0, intro: false,
    autoScrap: false, voy: { ch: 0, storm: false, reefDone: false }, mkind: null, contracts: [], charm: null, des: { step: 0, st: 'offer' }, seen: {}, mods: [], slots: [null, null, null, null], modN: 0, relics: {}, pity: {}, gear: [], worn: {}, pets: [], pet: null, petOut: false, name: '', plv: 1, xp: 0, petXp: {},
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && s.v === 1 && LEGIONS[s.legion]) {
      const o = Object.assign(newSave(), s);
      if (!Array.isArray(s.contracts)) o.contracts = s.contract ? [s.contract] : []; // older saves held one wager at a time
      delete o.contract;
      return o;
    }
  } catch (e) { /* no save */ }
  return null;
}
function save() {
  if (!S || !S.legion) return;
  S.ts = Date.now(); // when this save was written: the newer of the local and online copies wins
  let json = '';
  try { json = JSON.stringify(S); localStorage.setItem(SAVE_KEY, json); } catch (e) { /* storage blocked */ }
  if (json && cloud.queue(json, S.ts)) { toast('Your progress now saves online. Your recovery code is in the pause menu: write it down.', 9000); cloudUi(); }
}
// Take a save that came from the online copy. Returns false if it is not a save this game can read.
// keepLevels: the online copy is this same character saved from another device. Levels never go backwards then:
// two devices sharing one save would otherwise overwrite each other's progress with whichever saved last.
function adopt(json, keepLevels) {
  try {
    const s = JSON.parse(json);
    if (!s || s.v !== 1 || !LEGIONS[s.legion]) return false;
    if (keepLevels && S) {
      const lv = (o) => Math.max(1, Math.floor(Number(o && o.plv) || 1)), xp = (o) => Math.max(0, Number(o && o.xp) || 0);
      if (lv(S) > lv(s) || (lv(S) === lv(s) && xp(S) > xp(s))) { s.plv = lv(S); s.xp = xp(S); }
      s.level = Math.max(Number(s.level) || 0, Number(S.level) || 0);
      const mine = S.petXp || {}, theirs = s.petXp && typeof s.petXp === 'object' ? s.petXp : (s.petXp = {});
      for (const id in mine) { const a = mine[id], b = theirs[id]; if (a && (!b || a.lv > b.lv || (a.lv === b.lv && a.xp > b.xp))) theirs[id] = { lv: a.lv, xp: a.xp }; }
      for (const id of S.pets || []) if (!(s.pets || (s.pets = [])).includes(id)) s.pets.push(id); // a companion crafted here is not lost either
      s.ts = Date.now(); // this merged copy is now the newest, so it is what goes back online
      json = JSON.stringify(s);
    }
    localStorage.setItem(SAVE_KEY, json);
    return true;
  } catch (e) { return false; }
}
let S = load();
// The voyage: which island is out, and how the expedition there is going. See the voyage section near the end.
const VOY = { zone: 'home', rods: [0, 0, 0], phase: 'rods', wave: null, zapT: 4, marks: [], boss: null, bossT: 0, callT: 5, sum: 0, parked: [], homeObs: null, weather: null, time: null, pyl: [3, 1, 2], woke: [0, 0, 0], knockT: 12 };
let arcing = false;
const voyCh = () => { if (!S.voy) S.voy = { ch: 0, storm: false, reefDone: false }; if (S.voy.ch > 4) S.voy.ch = 4; if (S.voy.ch === 0 && S.quest >= QUESTS.length) S.voy.ch = 1; return S.voy.ch; };
const SHIP_COST = { bucks: 400, ion: 5 };
// Co-op state. on: linked to a friend. host: this game runs the enemies. guest: this game follows the host's.
const NET = { on: false, host: false, guest: false, nid: 0, boons: {}, hud: ['', ''], hudSent: null, sendT: 0, hudT: 0, downAt: -1e9, mateDownAt: -1e9, rival: undefined, stat: null, charm: null, pup: new Map(), gb: new Map() };
let MATE = null, link = null;
let state = 'title'; // title | create | legion | dialogue | play | forge | pause

// ---------------------------------------------------------------- sound
const sfx = (name, opts) => audio.play(name, opts);

// ---------------------------------------------------------------- renderer and world
const canvas = $('c');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, 1, 0.05, 1200);
camera.rotation.order = 'YXZ';
scene.add(camera);
const GFX_KEY = 'skywars-gfx';
const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
const gfx = createRenderer(canvas, scene, camera);
// Until the player picks a graphics level, the game looks after it: see perfWatch.
const GFX_AUTO = 'skywars-gfx-auto2';
let gfxAuto = true;
{
  let q = null;
  try { q = localStorage.getItem(GFX_KEY); gfxAuto = !q; if (!q) q = localStorage.getItem(GFX_AUTO); } catch (e) { /* ignore */ }
  gfx.setQuality(q === 'high' ? 2 : q === 'saver' ? 0 : q === 'low' ? 1 : coarse ? 1 : 2); // phones start on the lighter setting
  try { if (gfxAuto && localStorage.getItem(GFX_AUTO + '-s')) gfx.setScale(0.75); } catch (e) { /* ignore */ }
}
window.addEventListener('resize', gfx.resize);
// Turning a phone: some browsers report the new size late, or not through 'resize' at all, so fit the view again shortly after.
window.addEventListener('orientationchange', () => { for (const ms of [60, 300, 800]) setTimeout(gfx.resize, ms); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', gfx.resize);
buildSurfaces();
const kids0 = scene.children.length;
const W = buildWorld(scene);
const homeObjs = scene.children.slice(kids0).filter((o) => Math.hypot(o.position.x, o.position.z) < 100); // the far islands stay in every sky
const sky = createSky(scene, gfx.renderer, W);
sky.onThunder = () => audio.play('thunder');
const SKY_KEY = 'skywars-sky';
try { const k = JSON.parse(localStorage.getItem(SKY_KEY)); if (k) { if (k.time === 'auto' || typeof k.time === 'number') sky.timeMode = k.time; if (k.weather === 'auto' || WEATHERS[k.weather]) sky.weatherMode = k.weather; if (k.muted) audio.setMuted(true); } } catch (e) { /* ignore */ }
if (typeof sky.timeMode === 'number') sky.hour = sky.timeMode;
const obstacles = W.obstacles, vennMarker = W.vennMarker;
const kids1 = scene.children.length;
const war = buildWarDecor(scene, W);
homeObjs.push(...scene.children.slice(kids1).filter((o) => Math.hypot(o.position.x, o.position.z) < 100));

function applyLegion() {
  const L = LEGIONS[S.legion];
  document.documentElement.style.setProperty('--accent', L.css);
  W.legionMats.forEach((m) => m.color.setHex(L.color));
  $('legionTag').textContent = L.name;
}

// ---------------------------------------------------------------- first-person hands and weapons
let VM = null;
// Per-weapon combat numbers. guard = share of damage stopped while guarding.
const WSTAT = {
  arcblade: { melee: true, dmg: 34, cd: 0.46, swing: 0.36, range: 3.1, guard: 0.85 },
  shield: { melee: true, dmg: 27, cd: 0.4, swing: 0.3, range: 2.8, guard: 0.97, wide: true },
  fangs: { melee: true, dmg: 18, cd: 0.23, swing: 0.22, range: 2.7, guard: 0.6 },
  pistols: { gun: true, dmg: 11, cd: 0.17 },
  staff: { cast: true, dmg: 38, cd: 0.75, aoe: 3, guard: 0.7 },
  bow: { bow: true, dmg: 80 },
  cannon: { shell: true, dmg: 95, cd: 1.15, aoe: 4.2 },
};
const wstat = () => WSTAT[VM ? VM.weapon : 'arcblade'];

function buildViewmodel() {
  if (VM) camera.remove(VM.root);
  const weapon = S ? S.equipped : 'arcblade';
  VM = makeViewmodel(camera, P, { weapon, color: S ? S.color : BLADE_COLORS[0], sleeve: S && S.legion ? LEGIONS[S.legion].color : 0x596274, bracer: S ? gearLook().arms : null });
  const ws = WSTAT[weapon];
  $('btnAttack').textContent = ws.gun || ws.shell ? 'Fire' : ws.cast ? 'Cast' : ws.bow ? 'Draw' : 'Strike';
  $('btnBlock').textContent = ws.cast ? 'Ward' : 'Guard';
  $('btnBlock').style.display = ws.guard ? '' : 'none';
  P.draw = 0; P.full = 0; P.swingT = -1; P.seq = null;
}

// ---------------------------------------------------------------- player, input
const P = { pos: SPAWN.clone(), yaw: 0, pitch: 0, hp: 100, sinceHurt: 99, swingT: -1, swingDir: 1, hitDone: true, cd: 0, block: 0, blocking: false, bob: 0, gunSide: 0, draw: 0, full: 0, swingDur: 0.36, maxHp: 100, dashT: 0, dvx: 0, dvz: 0, iframe: 0, dodgeCd: 0, counter: 0, guardT: 9, guardDown: 9, mx: 0, mz: 0, skillCd: 0, rushT: 0, seq: null, shotN: 0, swingN: 0 };
const I = { keys: new Set(), jx: 0, jy: 0, attack: false, block: false };
let touchMode = coarse;
const CTL_KEY = 'skywars-ctl';
let oneHand = true, lockTarget = null, oneHint = false;
try { oneHand = localStorage.getItem(CTL_KEY) !== 'two'; } catch (e) { /* ignore */ }
const setTouchMode = (on) => { touchMode = on; document.body.classList.toggle('touch', on); refreshChrome(); };
const locked = () => document.pointerLockElement === canvas;

function refreshChrome() {
  document.body.classList.toggle('onehand', touchMode && oneHand);
  const playing = state === 'play';
  $('touch').hidden = !(playing && touchMode);
  $('lockHint').hidden = !(playing && !touchMode && !locked());
  $('cross').hidden = !playing;
}

window.addEventListener('touchstart', () => { if (!touchMode) setTouchMode(true); }, { passive: true });
// iPhone and iPad zoom the page on a pinch, a double tap or a tap into a small text box, and ignore the page's
// request not to. Two thumbs on the controls look like a pinch, so every one of those is stopped here.
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (typeof e.scale === 'number' && e.scale !== 1)) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
// The strongest stop: a touch that begins on the play area or the controls, or any second finger, is taken away
// from the browser before it can become a zoom. The controls read pointer events, which still arrive.
document.addEventListener('touchstart', (e) => { if (e.cancelable && (e.touches.length > 1 || (e.target.closest && e.target.closest('#c, #touch')))) e.preventDefault(); }, { passive: false });
{ let lastTap = 0; // a quick second tap on the scene or on plain text is a double-tap zoom; buttons and boxes keep their taps
  document.addEventListener('touchend', (e) => {
    const now = performance.now(), quick = now - lastTap < 350;
    lastTap = now;
    if (quick && e.cancelable && !(e.target.closest && e.target.closest('button, input, a, summary, [data-arg], [data-b], [data-l], [data-c]'))) e.preventDefault();
  }, { passive: false }); }
// If the page ends up zoomed anyway, put it back: there is no way to pinch out of it with the controls in the way.
if (window.visualViewport) {
  let fixing = false;
  const unzoom = () => {
    if (fixing || window.visualViewport.scale < 1.02 || (document.activeElement && document.activeElement.tagName === 'INPUT')) return;
    const m = document.querySelector('meta[name=viewport]');
    if (!m) return;
    fixing = true;
    const keep = m.content;
    m.content = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
    setTimeout(() => { m.content = keep; fixing = false; }, 400);
  };
  window.visualViewport.addEventListener('resize', unzoom);
  document.addEventListener('focusout', () => setTimeout(unzoom, 250)); // leaving a text box
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.code;
  if (state === 'dialogue' && (k === 'KeyE' || k === 'Enter' || k === 'Space')) { e.preventDefault(); advanceDialogue(); return; }
  if (state === 'forge' && (k === 'Escape' || k === 'KeyE')) { closeForge(); return; }
  if (state === 'npc' && (k === 'Escape' || k === 'KeyE')) { enterPlay(); return; }
  if (state === 'pause' && k === 'Escape') { resume(); return; }
  if (state === 'boon' && /^Digit[123]$/.test(k)) { const c = document.querySelectorAll('.bcard')[+k.slice(5) - 1]; if (c) pickBoon(c.dataset.b); return; }
  if (state !== 'play') return;
  if (k === 'Tab' || k === 'Space') e.preventDefault();
  I.keys.add(k);
  if (k === 'KeyE') interact();
  if (k === 'KeyQ') swapWeapon();
  if (k === 'KeyF') useSkill();
  if (k === 'KeyC') togglePet();
  if (k === 'KeyG') gearTipTake();
  if (k === 'Space' || k === 'ShiftLeft') dodge();
  if (k === 'Escape') openPause();
});
window.addEventListener('keyup', (e) => I.keys.delete(e.code));
window.addEventListener('blur', () => { I.keys.clear(); I.attack = I.block = false; });

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'play' || touchMode) return;
  if (!locked()) { requestLock(); return; }
  if (e.button === 0) I.attack = true;
  if (e.button === 2) I.block = true;
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) I.attack = false; if (e.button === 2) I.block = false; });
window.addEventListener('mousemove', (e) => {
  if (state !== 'play' || !locked()) return;
  look(e.movementX * 0.0023, e.movementY * 0.0023);
});
function look(dx, dy) {
  P.yaw -= dx;
  P.pitch = clamp(P.pitch - dy, -1.35, 1.35);
}
function requestLock() {
  if (touchMode || !canvas.requestPointerLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* refused */ }
}
document.addEventListener('pointerlockchange', () => {
  if (!locked() && state === 'play' && !touchMode) openPause();
  if (locked() && touchMode) setTouchMode(false);
  refreshChrome();
});

// Touch: left zone is a floating stick, anywhere else on the canvas drags the view.
{
  const zone = $('stickZone'), base = $('stickBase'), knob = $('stickKnob');
  let sid = null, ox = 0, oy = 0, st0 = 0;
  zone.addEventListener('pointerdown', (e) => {
    if (sid !== null) return;
    sid = e.pointerId; ox = e.clientX; oy = e.clientY; I.touching = true; st0 = performance.now();
    zone.setPointerCapture(sid);
    const r = zone.getBoundingClientRect();
    base.style.left = (ox - r.left) + 'px'; base.style.top = (oy - r.top) + 'px';
    base.hidden = false; knob.style.transform = '';
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return;
    let dx = (e.clientX - ox) / 46, dy = (e.clientY - oy) / 46;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    I.jx = dx; I.jy = dy;
    knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
  });
  const end = (e) => {
    if (e.pointerId !== sid) return;
    // One-hand play: a quick flick is a dodge in that direction.
    if (touchMode && oneHand && performance.now() - st0 < 260 && Math.hypot(I.jx, I.jy) > 0.7) dodge(I.jx, -I.jy);
    sid = null; I.jx = I.jy = 0; I.touching = false; base.hidden = true;
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);

  let lid = null, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || lid !== null || state !== 'play') return;
    lid = e.pointerId; lx = e.clientX; ly = e.clientY;
    canvas.setPointerCapture(lid);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lid) return;
    if (state === 'play') look((e.clientX - lx) * 0.0055, (e.clientY - ly) * 0.0055);
    lx = e.clientX; ly = e.clientY;
  });
  const lend = (e) => { if (e.pointerId === lid) lid = null; };
  canvas.addEventListener('pointerup', lend);
  canvas.addEventListener('pointercancel', lend);

  const hold = (id, on, off) => {
    const b = $(id);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('down'); on(); });
    const up = () => { b.classList.remove('down'); if (off) off(); };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  hold('btnAttack', () => { I.attack = true; }, () => { I.attack = false; });
  hold('btnBlock', () => { I.block = true; }, () => { I.block = false; });
  hold('btnUse', () => interact());
  hold('btnSwap', () => swapWeapon());
  hold('btnDodge', () => dodge());
  hold('btnSkill', () => useSkill());
  hold('btnPet', () => togglePet());
  hold('btnMenu', () => openPause());
}

// ---------------------------------------------------------------- HUD and messages
function toast(text, ms = 3300) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = text;
  d.style.animationDuration = ms + 'ms'; // the fade is part of the animation, so it has to last as long as the message
  $('toasts').appendChild(d);
  setTimeout(() => d.remove(), ms);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
}
// What you just picked up: one short line under the wallet, never over the fight. A line with a key is updated in place.
function gain(text, css, key, ms = 2600) {
  const box = $('gains');
  let d = key ? box.querySelector('[data-k="' + key + '"]') : null;
  if (d) { clearTimeout(d._t); d.style.animation = 'none'; void d.offsetWidth; d.style.animation = ''; }
  else { d = document.createElement('div'); d.className = 'gain'; if (key) d.dataset.k = key; box.appendChild(d); }
  d.textContent = text;
  if (css) d.style.color = css;
  d.style.animationDuration = ms + 'ms';
  d._t = setTimeout(() => d.remove(), ms);
  while (box.children.length > 4) box.firstChild.remove();
}
let payAcc = null; // kill rewards in quick succession add up in a single line
function gainPay(r) {
  if (!payAcc || !$('gains').querySelector('[data-k="pay"]')) payAcc = {};
  for (const k in r) if (r[k]) payAcc[k] = (payAcc[k] || 0) + r[k];
  const bits = [payAcc.bucks ? fmt(payAcc.bucks) : ''].concat(['ion', 'void', 'core'].map((k) => (payAcc[k] ? payAcc[k] + ' ' + { ion: 'Ion', void: 'Void', core: 'Core' }[k] : ''))).filter(Boolean);
  if (bits.length) gain('+' + bits.join(' · '), '#ffd45a', 'pay');
}
const fmt = (n) => n.toLocaleString('en-US');
const fill = (text) => {
  const L = LEGIONS[S.legion];
  return text.replace(/\{legion\}/g, L.name).replace(/\{rival\}/g, LEGIONS[L.rival].name).replace(/\{creed\}/g, L.creed);
};
const matsHtml = () => Object.keys(MATS).map((k) => `<span style="color:${MATS[k].css}">${MATS[k].plural} ${S.mats[k]}</span>`).join('');
function currentQuest() {
  if (S.quest < QUESTS.length) return QUESTS[S.quest];
  if (!MISSION_KINDS.includes(S.mkind)) S.mkind = MISSION_KINDS[0];
  return missionQuest(S.mkind, S.patrols);
}

function refreshHud() {
  if (!S || !S.legion) return;
  shipBeacon();
  $('hpFill').style.width = clamp((P.hp / P.maxHp) * 100, 0, 100) + '%';
  $('legionTag').textContent = 'Lv ' + S.plv + ' · ' + (S.name || LEGIONS[S.legion].name);
  $('xpFill').style.width = (S.plv >= PLV_MAX ? 100 : clamp((S.xp / xpNeed(S.plv)) * 100, 0, 100)) + '%';
  $('bucks').textContent = fmt(S.bucks) + ' skybucks';
  $('mats').innerHTML = matsHtml();
  if (NET.guest) { // a guest follows the host's mission
    const bl = BOONS.filter((b) => NET.boons[b.id]).map((b) => b.name + (NET.boons[b.id] > 1 ? ' x' + NET.boons[b.id] : '')).join(' · ');
    $('quest').innerHTML = '<b>Co-op: ' + esc(NET.hud[0] || 'your friend\'s island') + '</b>' + esc(NET.hud[1] || 'Fight beside your friend') + (bl ? '<i>Blessings: ' + bl.split(' · ').length + '</i>' : '') + sideLines() + mateLine();
    vennMarker.visible = false;
    return;
  }
  const q = currentQuest();
  let line;
  const vh = voyHud();
  shipBeacon();
  if (VOY.zone !== 'home' && vh) { // away from home the voyage is the only business
    $('quest').innerHTML = '<b>' + vh[0] + '</b>' + esc(vh[1]) + mateLine();
    if (NET.host && vh[0] + vh[1] !== NET.hudSent) { NET.hudSent = vh[0] + vh[1]; netEv('hud', vh[0], vh[1]); }
    vennMarker.visible = false;
    return;
  }
  if (S.qState === 'offer') line = 'See Marshal Venn';
  else if (S.qState === 'active') line = M ? missionLine() : `${fill(q.objective)}: ${S.qCount} / ${q.goal}`;
  else line = 'Report to Venn';
  if (vh && S.qState === 'offer') $('quest').innerHTML = '<b>' + vh[0] + '</b>' + esc(vh[1]) + '<i>Venn: orders ready</i>' + sideLines() + mateLine();
  else $('quest').innerHTML = `<b>${S.qState === 'offer' ? 'Main quest' : q.title}</b>${line}${vh ? '<i>' + vh[0] + ': ' + esc(vh[1]) + '</i>' : '<i>Skyship: after Venn\'s first orders · ' + Math.min(S.quest, QUESTS.length) + '/' + QUESTS.length + '</i>'}${sideLines()}${mateLine()}`;
  if (NET.host) { const tl = S.qState === 'offer' ? 'Main quest' : q.title; if (tl + line !== NET.hudSent) { NET.hudSent = tl + line; netEv('hud', tl, line); } }
  vennMarker.visible = S.qState !== 'active' && VOY.zone === 'home';
}

// ---------------------------------------------------------------- dialogue
let dlg = null;
function dialogue(lines, onDone, name) {
  setState('dialogue');
  dlg = { lines: lines.map(fill), i: 0, onDone };
  $('dialogName').textContent = name || NPC_NAME;
  showLine();
}
function showLine() {
  $('dialogText').textContent = dlg.lines[dlg.i];
  $('btnDialogNext').textContent = dlg.i < dlg.lines.length - 1 ? 'Next' : 'Continue';
}
function advanceDialogue() {
  if (!dlg) return;
  sfx('talk');
  if (++dlg.i < dlg.lines.length) { showLine(); return; }
  const done = dlg.onDone;
  dlg = null;
  if (done) done();
  enterPlay();
}
$('btnDialogNext').addEventListener('click', advanceDialogue);

// ---------------------------------------------------------------- state changes
function setState(s) {
  state = s;
  I.attack = I.block = false; I.jx = I.jy = 0; I.keys.clear();
  for (const id of ['title', 'create', 'legion', 'dialog', 'forge', 'pause', 'boon', 'npc']) $(id).hidden = true;
  const map = { title: 'title', create: 'create', legion: 'legion', dialogue: 'dialog', forge: 'forge', pause: 'pause', boon: 'boon', npc: 'npc' };
  if (map[s]) $(map[s]).hidden = false;
  $('hud').hidden = !(S && S.legion) || s === 'title' || s === 'create' || s === 'legion';
  if (s !== 'play' && locked()) document.exitPointerLock();
  refreshChrome();
}
let drawn = false;
const drawSound = () => { const w = wstat(); sfx(w.melee ? 'ignite' : w.cast ? 'staffDraw' : w.bow ? 'bowPull' : 'holster'); };
function enterPlay() {
  setState('play');
  applyMods();
  if (boonPending) { if (M && M.stage < 2) { offerBoons(); return; } boonPending = false; }
  if (S.pet && S.petOut && !PET) spawnPet();
  if (voyCh() >= 1 && VOY.zone === 'home' && !NET.guest) hintOnce('ship');
  petUi();
  gearTip();
  if (cloud.enabled && !cloud.code) save(); // an existing save gets its online copy and recovery code straight away, not at the next kill
  if (!LIFE.ready) populateWorld();
  if (!drawn) { drawn = true; drawSound(); }
  if (!oneHint) {
    oneHint = true;
    toast(touchMode && oneHand ? 'One-hand mode: drag to move, flick to dodge. Lift your thumb just before a blow lands to parry.' : 'Dodge through attacks, or raise your guard just before a blow lands to parry. Then strike back for a counter.');
  }
  refreshHud();
  requestLock();
}
function openPause() { if (state === 'play') { $('namePause').value = S.name || ''; restoreArmed = false; cloudUi(); if (cloud.enabled) cloud.warm(); setState('pause'); eraseArmed = false; $('btnErase').textContent = 'Erase save and start over'; } }
function resume() { setName($('namePause').value); enterPlay(); }
$('namePause').addEventListener('change', () => setName($('namePause').value));
$('namePause').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('namePause').blur(); });
$('nameCreate').addEventListener('keydown', (e) => e.stopPropagation());
$('btnResume').addEventListener('click', resume);
// ---- full screen: hides the browser's address bar and tabs where the browser allows it (not iPhone Safari, which
// only does so for a game added to the home screen).
const fsEl = document.documentElement, fsReq = fsEl.requestFullscreen || fsEl.webkitRequestFullscreen;
const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const standalone = () => !!((window.matchMedia && window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) || navigator.standalone);
function goFull(on) {
  try {
    if (on && !fsOn() && fsReq) { const p = fsReq.call(fsEl, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); }
    else if (!on && fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  } catch (e) { /* not allowed here */ }
}
function fullUi() { $('btnFull').hidden = !fsReq || standalone(); $('btnFull').textContent = fsOn() ? 'Leave full screen' : 'Full screen'; }
$('btnFull').addEventListener('click', () => goFull(!fsOn()));
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => { fullUi(); gfx.resize(); });
fullUi();
// On a phone the game takes the whole screen as soon as you start or resume playing.
for (const id of ['btnContinue', 'btnResume']) $(id).addEventListener('click', () => { if (touchMode && !standalone()) goFull(true); });
let eraseArmed = false;
$('btnErase').addEventListener('click', () => {
  if (!eraseArmed) { eraseArmed = true; $('btnErase').textContent = 'Tap again to erase everything'; return; }
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  $('btnErase').textContent = 'Erasing';
  cloud.erase().then(() => location.reload(), () => location.reload()); // the online copy goes too
});
// ---- online save
function cloudUi(text) {
  $('cloud').hidden = !cloud.enabled;
  $('btnCopyCode').hidden = $('btnLinkGoogle').hidden = !cloud.code;
  $('restoreBox').hidden = !cloud.enabled;
  $('cloudCode').textContent = pretty(cloud.code);
  $('btnLinkGoogle').textContent = cloud.linked ? 'Linked to Google (tap to link another)' : 'Link a Google account';
  if (text) $('cloudStatus').textContent = text;
}
async function doRestore(typed, say) {
  say('Looking for that save.');
  try {
    const r = await cloud.restore(typed);
    if (!adopt(r.data)) { say('That save could not be read.'); return; }
    location.reload();
  } catch (e) {
    say(e.message === 'bad' ? 'A recovery code is 16 letters and numbers.' : e.message === 'none' ? 'No save was found under that code.' : 'Could not reach the online save. Check your connection and try again.');
  }
}
const GOOGLE_MSG = {
  cancel: 'Sign-in was cancelled.', blocked: 'The browser blocked the sign-in window. Tap the button once more; if it is blocked again, allow pop-ups for this site.',
  domain: 'Google sign-in is not allowed from this address yet.', off: 'Google sign-in is not switched on for this game.',
  google: 'Google sign-in did not complete. Try again.', net: 'Could not reach the online save. Check your connection and try again.',
  nocode: 'There is no online save to link yet.', nolink: 'No save is linked to that Google account.', none: 'The save linked to that account no longer exists.',
};
let restoreArmed = false;
$('btnRestoreOpen').addEventListener('click', () => { $('restoreRow').hidden = false; $('btnRestoreGoogle').hidden = false; $('btnRestoreOpen').hidden = true; cloud.warm(); $('restoreIn').focus(); });
$('btnRestoreGoogle').addEventListener('click', async () => {
  const say = (t) => { $('restoreMsg').textContent = t; };
  if (S && !restoreArmed) { restoreArmed = true; say('This replaces the save on this device. Tap again to go ahead.'); return; }
  say('Waiting for Google sign-in.');
  try {
    const r = await cloud.restoreGoogle();
    if (!adopt(r.data)) { say('That save could not be read.'); return; }
    location.reload();
  } catch (e) { say(GOOGLE_MSG[e.message] || GOOGLE_MSG.google); }
});
$('btnLinkGoogle').addEventListener('click', async () => {
  cloudUi('Waiting for Google sign-in.');
  try {
    const had = await cloud.linkGoogle();
    if (had) { // that account already has a save: carry on from it
      if (!adopt(had.data)) { cloudUi('The save on that account could not be read.'); return; }
      cloudUi('Loading the save from that Google account.');
      location.reload();
      return;
    }
    cloudUi('Linked. Signing in with that Google account on the title screen now brings this save back. Your recovery code still works too.');
  } catch (e) { cloudUi(GOOGLE_MSG[e.message] || GOOGLE_MSG.google); }
});
$('btnRestoreGo').addEventListener('click', () => {
  if (S && !restoreArmed) { restoreArmed = true; $('restoreMsg').textContent = 'This replaces the save on this device. Tap Restore again to go ahead.'; return; }
  doRestore($('restoreIn').value, (t) => { $('restoreMsg').textContent = t; });
});
$('btnCloudRestore').addEventListener('click', () => {
  if (!restoreArmed) { restoreArmed = true; cloudUi('This replaces your progress on this device with the save under that code. Tap Restore again to go ahead.'); return; }
  doRestore($('cloudIn').value, (t) => cloudUi(t));
});
$('btnCopyCode').addEventListener('click', () => {
  const done = () => { $('btnCopyCode').textContent = 'Copied'; setTimeout(() => { $('btnCopyCode').textContent = 'Copy recovery code'; }, 1800); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pretty(cloud.code)).then(done, () => {}); // if copying is refused the code is still on screen to select
});
cloud.onStatus = (t) => { if (state === 'pause') $('cloudStatus').textContent = t + ' Keep your recovery code somewhere safe.'; };
document.addEventListener('visibilitychange', () => { if (document.hidden) cloud.flush(); });
window.addEventListener('pagehide', () => cloud.flush());
cloudUi();
// If the online copy is newer than the one on this device (another device, or a cleared browser), use it.
{ const ts0 = S ? S.ts || 0 : 0; // compared with the save as it was when the page opened: tapping Continue early must not let the older copy win
  if (cloud.enabled) cloud.latest().then((r) => { if (r && !NET.on && r.ts > ts0 + 2000 && adopt(r.data, true)) location.reload(); }); }
const saveSky = () => { try { localStorage.setItem(SKY_KEY, JSON.stringify({ time: sky.timeMode, weather: sky.weatherMode, muted: audio.muted })); } catch (e) { /* ignore */ } };
const skyLabels = () => {
  $('btnTime').textContent = 'Time of day: ' + (TIME_PRESETS.find((p) => p[0] === sky.timeMode) || TIME_PRESETS[0])[1];
  $('btnWeather').textContent = 'Weather: ' + (sky.weatherMode === 'auto' ? 'Auto' : WEATHERS[sky.weatherMode].label);
  $('btnSound').textContent = 'Sound: ' + (audio.muted ? 'Off' : 'On');
};
skyLabels();
$('btnTime').addEventListener('click', () => {
  const i = TIME_PRESETS.findIndex((p) => p[0] === sky.timeMode);
  sky.timeMode = TIME_PRESETS[(i + 1) % TIME_PRESETS.length][0];
  skyLabels(); saveSky();
});
$('btnWeather').addEventListener('click', () => {
  const list = ['auto'].concat(Object.keys(WEATHERS));
  sky.weatherMode = list[(list.indexOf(sky.weatherMode) + 1) % list.length];
  skyLabels(); saveSky();
});
$('btnSound').addEventListener('click', () => { audio.setMuted(!audio.muted); skyLabels(); saveSky(); });
const ctlLabel = () => { $('btnCtl').textContent = 'Touch controls: ' + (oneHand ? 'One hand' : 'Two hands'); };
ctlLabel();
$('btnCtl').addEventListener('click', () => {
  oneHand = !oneHand;
  try { localStorage.setItem(CTL_KEY, oneHand ? 'one' : 'two'); } catch (e) { /* ignore */ }
  I.attack = I.block = false;
  ctlLabel(); refreshChrome();
});
const gfxLabel = () => { $('btnGfx').textContent = 'Graphics: ' + ['Battery saver', 'Light', 'High'][gfx.level]; };
gfxLabel();
$('btnGfx').addEventListener('click', () => {
  gfx.setQuality((gfx.level + 2) % 3); // High, Light, Battery saver
  gfxAuto = false;
  if (gfx.scale < 1) gfx.setScale(1);
  try { localStorage.setItem(GFX_KEY, ['saver', 'low', 'high'][gfx.level]); } catch (e) { /* ignore */ }
  gfxLabel();
});
$('eraseNote').textContent = 'Erasing is the only way to pick a different legion.';
if (TEST) {
  $('btnTestGrant').hidden = false;
  $('btnTestGrant').addEventListener('click', () => { S.bucks += 5000; for (const k in S.mats) S.mats[k] += 10; if (new URLSearchParams(location.search).has('relics')) for (const k in RELICS) S.relics[k] = 1; save(); refreshHud(); toast('Test grant added'); });
}

// Title, blade colour, legion.
$('seasonTag').textContent = SEASON;
$('btnContinue').hidden = !S;
if (S) $('btnNew').textContent = 'New game';
$('btnContinue').addEventListener('click', () => {
  sfx('ui');
  applyLegion();
  buildViewmodel();
  if (!S.intro) startIntro(); else { if (S.qState === 'active') startSpawns(); enterPlay(); }
  applyMods(); P.hp = P.maxHp; // a session starts at full health, whatever level and gear add
});
let newArmed = false;
$('btnNew').addEventListener('click', () => {
  sfx('ui');
  if (S && S.legion && !newArmed) { newArmed = true; $('btnNew').textContent = 'Tap again to erase your save'; return; }
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  S = newSave(); ship.setFit(false);
  buildViewmodel();
  renderSwatches();
  setState('create');
});
function renderSwatches() {
  $('swatches').innerHTML = BLADE_COLORS.map((c) => `<button class="swatch${c === S.color ? ' on' : ''}" style="color:${c}" data-c="${c}" aria-label="Blade colour ${c}"></button>`).join('');
}
$('swatches').addEventListener('click', (e) => {
  const c = e.target.dataset.c;
  if (!c) return;
  S.color = c;
  VM.setColor(c);
  renderSwatches();
  sfx('ui');
});
$('btnCreateNext').addEventListener('click', () => {
  sfx('ui');
  S.name = cleanName($('nameCreate').value);
  $('legionCards').innerHTML = Object.keys(LEGIONS).map((k) => {
    const L = LEGIONS[k];
    return `<button class="lcard" data-l="${k}" style="--lc:${L.css}"><b>${L.name}</b><i>${L.motto}</i><span>${L.creed}</span></button>`;
  }).join('');
  $('legionConfirm').hidden = true;
  setState('legion');
});
let pendingLegion = null;
$('legionCards').addEventListener('click', (e) => {
  const card = e.target.closest('.lcard');
  if (!card) return;
  pendingLegion = card.dataset.l;
  document.querySelectorAll('.lcard').forEach((c) => c.classList.toggle('on', c === card));
  $('legionConfirmText').textContent = `Swear to the ${LEGIONS[pendingLegion].name}? This can never be undone.`;
  $('legionConfirm').hidden = false;
  $('legionConfirm').scrollIntoView({ block: 'nearest' });
  sfx('ui');
});
$('btnLegionNo').addEventListener('click', () => { $('legionConfirm').hidden = true; pendingLegion = null; });
$('btnLegionYes').addEventListener('click', () => {
  if (!pendingLegion) return;
  S.legion = pendingLegion;
  save();
  sfx('upgrade');
  applyLegion();
  buildViewmodel();
  startIntro();
});
function startIntro() {
  P.pos.copy(SPAWN);
  P.yaw = Math.atan2(-(VENN_POS.x - SPAWN.x), -(VENN_POS.z - SPAWN.z));
  P.pitch = 0;
  dialogue(INTRO, () => { S.intro = true; save(); });
}

// ---------------------------------------------------------------- interaction and quests
function nearest() {
  if (Math.hypot(P.pos.x - SHIP_POS.x, P.pos.z - SHIP_POS.z) < 3.6) return 'ship';
  if (VOY.zone !== 'home') return voyNear();
  const dv = Math.hypot(P.pos.x - VENN_POS.x, P.pos.z - VENN_POS.z), df = Math.hypot(P.pos.x - FORGE_POS.x, P.pos.z - FORGE_POS.z);
  if (dv < 3.4 && dv <= df) return 'venn';
  if (df < 3.8) return 'forge';
  for (const id in NPCS) if (NPCS[id].g.visible && Math.hypot(P.pos.x - NPCS[id].pos.x, P.pos.z - NPCS[id].pos.z) < 3.2) return id;
  return null;
}
function interact() {
  if (state !== 'play') return;
  const n = nearest();
  if (NET.guest && n === 'venn') { toast('Marshal Venn gives the orders to your friend here. You share the reward.'); return; }
  if (n === 'ship') { useShip(); return; }
  if (n === 'rod' || n === 'dais' || n === 'pylon') { voyUse(n); return; }
  if (n === 'venn') talkVenn();
  if (n === 'forge') openForge();
  if (NPCS[n]) openNpc(n);
}
function talkVenn() {
  const q = currentQuest();
  if (S.qState === 'offer') {
    dialogue(q.offer, () => { S.qState = 'active'; S.qCount = 0; save(); startSpawns(); toast('Quest started: ' + q.title); });
  } else if (S.qState === 'active') {
    dialogue([q.remind]);
  } else {
    dialogue(q.done, () => {
      const r = q.reward, bits = [fmt(r.bucks) + ' skybucks'];
      S.bucks += r.bucks;
      for (const k in MATS) if (r[k]) { S.mats[k] += r[k]; bits.push(`${r[k]} ${r[k] > 1 ? MATS[k].plural : MATS[k].name}`); }
      if (S.quest < QUESTS.length) S.quest++; else S.patrols++;
      if (S.quest >= QUESTS.length) rollMission();
      endMission();
      rollStock();
      S.qState = 'offer'; S.qCount = 0;
      save();
      sfx('coin');
      toast('Reward: ' + bits.join(', ') + questXp(r, 1), 5000);
      netEv('reward', 'Mission reward', r, 1); // your friend earned it too
      rewardGear(0.5, Math.random() < 0.3 ? 1 : 0);
    });
  }
}

// ---------------------------------------------------------------- missions, boons, combo
// M is the live mission run (null during story quests). It is not saved: reloading restarts the mission.
let M = null, combo = 0, comboT = 0, comboLast = -1, slowT = 0, hudT = 0;
const ANCHOR_POS = new THREE.Vector3(0, 0, 14);
const anchor = buildAnchor(0x9fe8ff);
anchor.g.position.copy(ANCHOR_POS);
anchor.g.visible = false;
scene.add(anchor.g);
const boonN = (id) => ((M && M.boons[id]) || NET.boons[id] || 0) + (NET.charm === id ? 1 : 0) + modPow(id);
const mstat = () => (M ? M.stat : NET.guest ? NET.stat : null); // this mission's tally, for the quartermaster's wagers // blessings picked this mission, plus any carried by a legendary mod
const cdMul = () => Math.pow(0.85, boonN('quick')) * (P.rushT > 0 ? 0.75 : 1) * (1 - modStat('haste'));
// Forge perks belong to the weapon in hand: tier 1 = level 5 ... tier 4 = level 20.
const perk = (weapon, tier) => !!VM && VM.weapon === weapon && tierOf(S.level) >= tier;
function hintOnce(id) {
  if (!S.seen) S.seen = {};
  if (S.seen[id] || !ENEMY_HINTS[id]) return;
  S.seen[id] = 1;
  toast(ENEMY_HINTS[id], 7000);
}
// Which kind of raider lands next in a mission: more specialists in later stages, never too many of one kind.
function pickRaider() {
  if (!M || Math.random() > 0.3 + M.stage * 0.1) return 'raider';
  const live = (r) => enemies.filter((e) => !e.dead && e.role === r).length + spawnQueue.filter((x) => x === r).length;
  const pool = ['bulwark', 'burner', 'marksman', 'mender'].filter((r) => live(r) < (r === 'mender' ? 1 : 2));
  return pool.length ? pickOf(pool) : 'raider';
}
const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
function popup(text) {
  const d = document.createElement('div');
  d.className = 'pop';
  d.textContent = text;
  $('hud').appendChild(d);
  setTimeout(() => d.remove(), 900);
}
function rollMission() { S.mkind = pickOf(MISSION_KINDS.filter((k) => k !== S.mkind)); }
function renderBoons() {
  if (NET.host) netEv('boons', M ? M.boons : {});
  $('boons').textContent = M ? BOONS.filter((b) => M.boons[b.id]).map((b) => b.name + (M.boons[b.id] > 1 ? ' x' + M.boons[b.id] : '')).join(' · ') : '';
}
function startMission() {
  boonPending = false;
  clearEnemies();
  const q = currentQuest();
  M = { q, kind: q.kind, n: S.patrols, stage: 0, boons: {}, stat: { dmg: 0, parry: 0, counter: 0, maxCombo: 0, swapped: false, weapon: S.equipped }, anchorHp: 300, mode: 'clear', timer: 0, rate: 0, spawnT: 0, cap: 3, nest: null, target: null };
  questHpMul = q.hpMul;
  P.maxHp = baseHp(); P.hp = Math.min(P.hp, P.maxHp);
  combo = 0;
  netEv('mstart');
  if (S.charm) { M.charm = S.charm; M.boons[S.charm] = 1; if (S.charm === 'vigor') { P.maxHp += 30; P.hp = P.maxHp; } } // bought from the wind-trader
  anchor.g.visible = M.kind === 'defend';
  renderBoons();
  beginStage();
}
function endMission() {
  M = null;
  boonPending = false;
  anchor.g.visible = false;
  P.maxHp = baseHp(); P.hp = Math.min(P.hp, P.maxHp);
  renderBoons();
}
function beginStage() {
  const s = M.stage, n = Math.min(M.n, 8), k = M.kind;
  const add = (type, c) => { for (let i = 0; i < c; i++) spawnQueue.push(type === 'raider' ? pickRaider() : type); };
  spawnQueue = []; spawnTimer = 1.6;
  M.mode = 'clear'; M.timer = 0; M.spawnT = 1.5; M.cap = 3 + (s > 0 ? 1 : 0) + (n >= 4 ? 1 : 0);
  let label = 'Wave ' + (s + 1);
  if (k === 'purge') {
    add('raider', 3 + s + Math.floor(n / 3)); add('drone', 1 + s);
    spawnQueue.sort(() => Math.random() - 0.5);
    if (s === 2 && M.n % 2 === 1) spawnQueue.push('captain');
  } else if (k === 'defend') {
    M.mode = 'timer'; M.timer = 26 + s * 4; M.rate = 3.4 - s * 0.5; label = 'Push ' + (s + 1);
  } else if (k === 'survive') {
    M.mode = 'timer'; M.timer = 25; M.rate = 2.8 - s * 0.6; M.cap = 4 + s; label = s === 2 ? 'Final minute' : 'Hold on';
  } else if (k === 'hunt') {
    if (s < 2) { add('raider', 3 + s); add('drone', 1 + s); label = 'Escort ' + (s + 1); }
    else {
      add('raider', 2);
      const kind = pickOf(['swift', 'juggernaut', 'storm']);
      M.target = spawnEnemy('captain', { elite: kind });
      M.targetName = { swift: 'the Swift Captain', juggernaut: 'the Juggernaut', storm: 'the Stormbound Captain' }[kind];
      M.mode = 'target'; label = 'Target: ' + M.targetName;
    }
  } else if (k === 'nests') {
    M.nest = spawnNest(); M.mode = 'nest'; M.cap += 1; M.rate = 4.5 - s * 0.5; M.spawnT = 2.5;
    add('raider', 2 + Math.floor(n / 4)); label = 'Nest ' + (s + 1) + ' of 3';
  }
  sfx('horn');
  popup(label);
  netEv('pop', label);
  refreshHud();
}
function missionLine() {
  const s = M.stage, left = spawnQueue.length + enemies.filter((e) => !e.dead && e.state !== 'flee' && !e.amb).length, sec = Math.max(0, Math.ceil(M.timer));
  if (M.kind === 'purge') return 'Wave ' + (s + 1) + '/3 · ' + left + ' left';
  if (M.kind === 'defend') return 'Push ' + (s + 1) + '/3 · ' + sec + 's · Anchor ' + Math.max(0, Math.round(M.anchorHp / 3)) + '%';
  if (M.kind === 'survive') return 'Stage ' + (s + 1) + '/3 · hold ' + sec + 's';
  if (M.kind === 'hunt') return s < 2 ? 'Escort ' + (s + 1) + '/2 · ' + left + ' left' : 'Target: ' + M.targetName;
  return 'Nest ' + (s + 1) + '/3 · ' + Math.max(0, Math.round((M.nest.hp / M.nest.maxHp) * 100)) + '%';
}
function updateMission(dt) {
  if (!M || S.qState !== 'active') return;
  hudT -= dt;
  if (hudT <= 0) { hudT = 0.25; refreshHud(); }
  const alive = enemies.filter((e) => !e.dead && e.state !== 'flee' && !e.amb).length;
  if (M.mode === 'timer') {
    M.timer -= dt; M.spawnT -= dt;
    if (M.spawnT <= 0 && alive < M.cap) {
      M.spawnT = M.rate;
      const drone = Math.random() < (M.kind === 'defend' ? 0.2 : 0.3);
      const rt = drone ? 'drone' : pickRaider();
      spawnEnemy(rt, { sap: M.kind === 'defend' && !drone && rt !== 'marksman' && rt !== 'mender' && Math.random() < 0.7 });
    }
    if (M.timer <= 0) stageDone();
  } else if (M.mode === 'target') { if (M.target.dead) stageDone(); }
  else if (M.mode === 'nest') {
    if (M.nest.dead) { stageDone(); return; }
    M.spawnT -= dt;
    if (M.spawnT <= 0 && enemies.filter((e) => !e.dead && e.type === 'drone').length < 3) { M.spawnT = M.rate; spawnEnemy('drone', { at: M.nest.g.position }); }
  } else if (!spawnQueue.length && !alive) stageDone();
}
function stageDone() {
  if (M.stage < 2) { offerBoons(); return; }
  S.qState = 'turnin';
  spawnQueue = [];
  checkContract();
  netEv('evt', 'mission');
  if (M && M.charm) S.charm = null; // a charm bought part-way through was never used: it waits for the next mission
  enemies.forEach((o) => { if (!o.dead && o.type !== 'nest' && !o.amb) { o.state = 'flee'; o.timer = 5; o.mats.forEach((m) => m.emissive.setScalar(0)); } });
  sfx('upgrade');
  popup('Mission complete');
  netEv('pop', 'Mission complete');
  dropLoot(P.pos.x - Math.sin(P.yaw) * 3, P.pos.z - Math.cos(P.yaw) * 3, rollLoot(M.n % 3 === 2 ? 1 : 0)); // every finished mission leaves a trinket or a piece of gear
  toast('Report back to Marshal Venn.');
  save();
  refreshHud();
}
function failMission(why) {
  sfx('fail');
  toast(why + ' The mission starts over and your blessings are lost.');
  P.hp = baseHp();
  startMission();
  if (state === 'boon') enterPlay(); // the blessing on offer belonged to the run that just failed
}
function hurtAnchor(dmg) {
  if (!M || M.kind !== 'defend' || S.qState !== 'active' || state === 'boon' || boonPending) return; // the anchor is safe while a blessing is being chosen
  M.anchorHp -= dmg;
  sfx('clash');
  burst(ANCHOR_POS.x, 1.6, ANCHOR_POS.z, 0x9fe8ff, 8);
  if (M.anchorHp <= 0) failMission('The anchor fell.');
}
let boonPending = false; // co-op: a stage was cleared while you were in a conversation or a menu; the choice waits until you are back
function offerBoons() {
  if (state !== 'play') { boonPending = true; return; }
  boonPending = false;
  const pool = BOONS.filter((b) => b.id !== 'thunder' || wstat().guard).sort(() => Math.random() - 0.5).slice(0, 3);
  $('boonTitle').textContent = 'Stage ' + (M.stage + 1) + ' of 3 cleared. Choose a blessing';
  $('boonCards').innerHTML = pool.map((b) => '<button class="bcard" data-b="' + b.id + '"><b>' + b.name + '</b><span>' + b.text + '</span>' + (M.boons[b.id] ? '<i>You have ' + M.boons[b.id] + '. It stacks.</i>' : '') + '</button>').join('');
  setState('boon');
  sfx('boon');
}
function pickBoon(id) {
  if (state !== 'boon' || !M || !BOONS.some((b) => b.id === id)) return;
  M.boons[id] = (M.boons[id] || 0) + 1;
  if (id === 'vigor') { P.maxHp += 30; P.hp = P.maxHp; } else P.hp = Math.min(P.maxHp, P.hp + 25);
  M.stage++;
  renderBoons();
  sfx('ui');
  enterPlay();
  beginStage();
}
$('boonCards').addEventListener('click', (e) => { const c = e.target.closest('.bcard'); if (c) pickBoon(c.dataset.b); });
function spawnNest() {
  const model = buildNest(LEGIONS[LEGIONS[S.legion].rival].color), g = model.g;
  let x = 0, z = 0;
  for (let tries = 0; tries < 20; tries++) {
    const a = Math.random() * Math.PI * 2, d = 14 + Math.random() * 11;
    x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (Math.hypot(x - P.pos.x, z - P.pos.z) > 11 && !obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 2.2) && Math.hypot(x - VENN_POS.x, z - VENN_POS.z) > 6 && Math.hypot(x - FORGE_POS.x, z - FORGE_POS.z) > 6) break;
  }
  g.position.set(x, 0, z);
  const hp = 420 * questHpMul;
  const e = { type: 'nest', arche: 'trooper', g, mats: model.mats, scale: 1, barY: model.barY, core: model.core, hp, maxHp: hp, def: { r: 1.15, cy: 1, bucks: 60, dmg: 0, speed: 0 }, state: 'nest', timer: 0, flash: 0, dead: 0, phase: 0, face: 0 };
  e.bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff5a5a, depthTest: false }));
  e.bar.scale.set(1.6, 0.1, 1);
  e.bar.position.y = e.barY;
  g.add(e.bar);
  foeMark(e, true);
  scene.add(g);
  enemies.push(e);
  if (!NET.guest) { e.id = ++NET.nid; if (NET.host) link.send(spawnInfo(e), true); }
  return e;
}
function stormRing(e) {
  const p = e.g.position;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, m = mesh(boltGeo, boltMat, p.x, 1.3, p.z, scene);
    mesh(boltGlowGeo, boltGlowMat, 0, 0, 0, m);
    bolts.push({ m, v: new THREE.Vector3(Math.cos(a) * 9, 0, Math.sin(a) * 9), life: 2.4, owner: e });
  }
  sfx('bolt');
}
function stagger(e, time) {
  if (NET.guest) { netEv('stag', e.id, time); return; }
  if (e.dead || e.type === 'nest' || e.type === 'drone' || ['leap', 'drop', 'crouch', 'flee'].includes(e.state)) return;
  e.timer = e.state === 'stagger' ? Math.max(e.timer, time) : time;
  e.state = 'stagger';
}
function zap(a, b) {
  const A = eCentre(a, new THREE.Vector3()), B = eCentre(b, new THREE.Vector3());
  const tr = mesh(new THREE.BoxGeometry(0.035, 0.035, 1), hdr(S.color, 5), 0, 0, 0, scene);
  tr.position.copy(A).lerp(B, 0.5);
  tr.lookAt(B);
  tr.scale.z = A.distanceTo(B);
  tracers.push({ m: tr, life: 0.12 });
}
function shockwave(x, z, r, dmg, time) {
  for (const e of enemies.slice()) {
    if (e.dead) continue;
    const dx = e.g.position.x - x, dz = e.g.position.z - z, d = Math.hypot(dx, dz) || 0.01;
    if (d > r + e.def.r) continue;
    hurtEnemy(e, dmg, dx / d, dz / d);
    if (time) stagger(e, time);
  }
  const b = mesh(sphere(1, 24, 16), softGlow(S.color, 2.2, 1.6), x, 1.2, z, scene);
  b.scale.setScalar(0.3);
  blasts.push({ m: b, life: 0.4, r });
}
// Every hit the player lands goes through here: combo, counter-strike and chain boon.
function playerHit(e, dmg, kx, kz) {
  if (e.dead) return;
  dmg *= (1 + Math.min(combo, 15) * 0.04 * (boonN('keeper') ? 2 : 1)) * (1 + 0.25 * boonN('heavy')) * (1 + modStat('dmg'));
  if (Math.random() < modStat('crit')) { dmg *= 2; burst(e.g.position.x, e.def.cy, e.g.position.z, 0xffe08a, 8); }
  if (P.counter > 0) {
    P.counter = 0;
    dmg *= perk('arcblade', 2) ? 3.2 : 2.5;
    sfx('counter');
    popup('Counter!');
    { const ms = mstat(); if (ms) ms.counter++; }
    burst(e.g.position.x, e.def.cy, e.g.position.z, 0xffe08a, 14);
    stagger(e, e.type === 'captain' ? 0.5 : 0.8);
  }
  hurtEnemy(e, dmg, kx, kz);
  combo++; comboT = boonN('keeper') ? 7 : 3.5;
  { const ms = mstat(); if (ms && combo > ms.maxCombo) ms.maxCombo = combo; }
  const n = boonN('chain');
  if (n) {
    const p = e.g.position;
    enemies.filter((o) => o !== e && !o.dead && Math.hypot(o.g.position.x - p.x, o.g.position.z - p.z) < 7)
      .sort((a, b) => a.g.position.distanceToSquared(p) - b.g.position.distanceToSquared(p)).slice(0, n)
      .forEach((o) => { zap(e, o); hurtEnemy(o, dmg * 0.4, 0, 0); });
  }
}
// Dodge: a short dash that nothing can hit you during. dx, dz: local direction (dz forward), default the way you are moving, else back.
function dodge(dx, dz) {
  if (state !== 'play' || P.dodgeCd > 0) return;
  let mx = dx === undefined ? P.mx : dx, mz = dz === undefined ? P.mz : dz;
  const m = Math.hypot(mx, mz);
  if (m < 0.2) { mx = 0; mz = -1; } else { mx /= m; mz /= m; }
  const sin = Math.sin(P.yaw), cos = Math.cos(P.yaw);
  P.dvx = (-sin * mz + cos * mx) * 17; P.dvz = (-cos * mz - sin * mx) * 17;
  P.dashT = 0.2; P.iframe = 0.38; P.dodged = false;
  P.dodgeCd = boonN('tail') ? 0.45 : 0.9;
  sfx('dodge');
}
function parry(src) {
  sfx('parry');
  popup('Parry!');
  { const ms = mstat(); if (ms) ms.parry++; }
  slowT = 0.35; P.counter = 1.8;
  camKick(0.3); camShake(0.2);
  burst(P.pos.x - Math.sin(P.yaw) * 0.9, 1.45, P.pos.z - Math.cos(P.yaw) * 0.9, 0xffffff, 12);
  if (src && !src.dead) {
    if (src.type === 'drone') hurtEnemy(src, 45 * damageMul(), 0, 0); // the bolt goes back where it came from
    else { stagger(src, src.type === 'captain' ? 0.8 : 1.2); src.open = 1.8; if (NET.guest) netEv('open', src.id); }
  }
  if (boonN('thunder')) shockwave(P.pos.x, P.pos.z, 5.5, 60 * boonN('thunder') * damageMul(), 0.8);
  if (perk('shield', 4)) shockwave(P.pos.x, P.pos.z, 5, 50 * damageMul(), 0.8);
}

// ---------------------------------------------------------------- the living island: allies, loiterers, camps, side characters
// None of this is saved except the side-quest progress in S (contract, charm, des).
const allies = [], NPCS = {};
const LIFE = { ready: false, light: false, camps: [], tick: 1, spawnT: 6, bounty: null, bountyCd: 0, stock: null, offers: [] };
function freeSpot(minR, maxR, pad, away = 14) {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * 6.283, d = minR + Math.random() * (maxR - minR), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x - P.pos.x, z - P.pos.z) < away) continue;
    if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + pad)) continue;
    if (LIFE.camps.some((c) => Math.hypot(x - c.x, z - c.z) < 10)) continue;
    if (Math.hypot(x - war.forward.x, z - war.forward.z) < 9 || Math.hypot(x - war.garrison.x, z - war.garrison.z) < 7) continue;
    return { x, z };
  }
  return null;
}
function nameTag(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  x.font = 'bold 44px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 8; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(text, 256, 48);
  x.fillStyle = '#fff'; x.fillText(text, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(2.3, 0.43, 1);
  return s;
}
const give = (r) => {
  const bits = [];
  if (r.bucks) { S.bucks += r.bucks; bits.push(fmt(r.bucks) + ' skybucks'); }
  for (const k in MATS) if (r[k]) { S.mats[k] += r[k]; bits.push(r[k] + ' ' + (r[k] > 1 ? MATS[k].plural : MATS[k].name)); }
  return bits.join(', ');
};
// ---- crafting a weapon: skybucks, forging materials, and for the great weapons a relic
const craftNeed = (w, off = 1) => ({ bucks: Math.round(w.price * off / 10) * 10, mats: w.mats || {}, relic: w.relic || null });
const canCraft = (w, off) => { const n = craftNeed(w, off); return S.bucks >= n.bucks && Object.keys(n.mats).every((k) => S.mats[k] >= n.mats[k]) && (!n.relic || (S.relics[n.relic] || 0) > 0); };
function craft(w, off) {
  if (!w || !w.available || S.owned.includes(w.id) || !canCraft(w, off)) return false;
  const n = craftNeed(w, off);
  S.bucks -= n.bucks;
  for (const k in n.mats) S.mats[k] -= n.mats[k];
  if (n.relic) S.relics[n.relic]--;
  S.owned.push(w.id);
  if (S.equipped !== w.id) { const ms = mstat(); if (ms) ms.swapped = true; }
  S.equipped = w.id;
  buildViewmodel();
  drawn = false;
  sfx('craft');
  toast(w.name + ' crafted. It starts at your forge level ' + S.level + '.', 5000);
  return true;
}
function needHtml(w, off) {
  const n = craftNeed(w, off), bit = (ok, t) => '<span class="' + (ok ? 'has' : 'lack') + '">' + t + '</span>';
  const bits = [bit(S.bucks >= n.bucks, fmt(n.bucks) + ' skybucks')];
  for (const k in n.mats) bits.push(bit(S.mats[k] >= n.mats[k], n.mats[k] + ' ' + (n.mats[k] > 1 ? MATS[k].plural : MATS[k].name)));
  if (n.relic) { const has = (S.relics[n.relic] || 0) > 0; bits.push(bit(has, RELICS[n.relic].name + (has ? ' (found)' : ', carried by ' + RELICS[n.relic].from))); }
  return '<span class="need">Needs ' + bits.join(', ') + '</span>';
}
// Which relic this enemy can carry, if any.
const relicOf = (e) => (LIFE.bounty && LIFE.bounty.e === e ? 'heart' : e.type === 'captain' ? 'coil' : e.elite ? 'sinew' : null);
// Each miss makes the next roll likelier, so the hunt always ends. Nothing drops once you hold the relic or own its weapon.
function rollRelic(k) {
  const w = WEAPONS.find((x) => x.relic === k);
  if (!RELICS[k] || !w || S.owned.includes(w.id) || (S.relics[k] || 0) > 0) return;
  const miss = S.pity[k] || 0;
  if (Math.random() > 0.25 + miss * 0.2) { S.pity[k] = miss + 1; return; }
  S.pity[k] = 0;
  S.relics[k] = 1;
  sfx('relic');
  popup('Relic: ' + RELICS[k].name);
  toast('Relic found: ' + RELICS[k].name + '. The forge can now craft the ' + w.name + '.', 7000);
  hintOnce('relic');
}
const rewardText = (r) => [r.bucks ? fmt(r.bucks) + ' skybucks' : ''].concat(Object.keys(MATS).map((k) => (r[k] ? r[k] + ' ' + (r[k] > 1 ? MATS[k].plural : MATS[k].name) : ''))).filter(Boolean).join(', ');

// ---- friend or foe, the same for every legion: whatever colours a soldier wears, a red arrow overhead is an
// enemy and a green diamond is on your side. Legion colours alone cannot say it: an Ashen ally wears red.
const FOE = 0xff1414, FRIEND = 0x0fd850;
const foeGeo = new THREE.ConeGeometry(0.11, 0.2, 4), foeMat = hdr(FOE, 1.25), friendGeo = new THREE.OctahedronGeometry(0.12, 0), friendMat = hdr(FRIEND, 1.15); // kept dim enough to stay coloured, not bloom to white
function foeMark(e, big) { e.mark = mesh(foeGeo, foeMat, 0, e.barY + 0.24, 0, e.g); e.mark.rotation.x = Math.PI; if (big) e.mark.scale.setScalar(1.7); }
// ---- allies: soldiers of your own legion who hold the dock and the forward post
function spawnAlly(home, arche) {
  const col = LEGIONS[S.legion].color, model = buildEnemy('raider', col, arche), g = model.g;
  g.rotation.order = 'YXZ';
  g.position.set(home.x, 0, home.z);
  mesh(friendGeo, friendMat, 0, model.barY + 0.08, 0, g).scale.y = 1.6;
  scene.add(g);
  const a = { g, type: 'raider', arche, mats: model.mats, arm: model.arm, offArm: model.offArm, legs: model.legs, upper: model.upper, head: model.head, scale: model.scale, hp: 240, maxHp: 240, home, state: 'idle', timer: 0, wait: 0, wp: null, tgt: null, face: Math.random() * 6, gait: 0, phase: Math.random() * 6, dead: 0, flash: 0, pitch: 0.85 + Math.random() * 0.3 };
  allies.push(a);
  return a;
}
function hurtAlly(a, dmg) {
  if (a.dead) return;
  a.hp -= dmg; a.flash = 0.12;
  burst(a.g.position.x, 1.1, a.g.position.z, 0xffffff, 4);
  if (a.hp <= 0) { a.dead = 0.001; voice(a, 'death'); }
}
// Soldiers of either side cannot walk through rocks, crystals, barricades or tents: they are pushed out and slide round.
function avoid(p, side, dt) {
  for (const o of obstacles) {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 0.01, min = o.r + 0.5;
    if (d >= min) continue;
    p.x = o.x + (dx / d) * min - (dz / d) * side * 3 * dt;
    p.z = o.z + (dz / d) * min + (dx / d) * side * 3 * dt;
  }
}
function updateAllies(dt, t) {
  for (const a of allies) {
    const p = a.g.position;
    if (a.dead) { // falls, and a replacement walks out of the garrison later
      a.dead += dt;
      const k = Math.min(1, a.dead / 0.6);
      a.g.rotation.x = (-Math.PI / 2) * k * k; p.y = 0.2 * k * a.scale;
      a.g.visible = a.dead < 4;
      if (a.dead > 30) { a.dead = 0; a.hp = a.maxHp; a.g.rotation.x = 0; p.set(a.home.x, 0, a.home.z); a.g.visible = true; a.state = 'idle'; a.tgt = null; }
      continue;
    }
    if (a.flash > 0) { a.flash -= dt; const v = a.flash > 0 ? 0.22 : 0; a.mats.forEach((m) => m.emissive.setScalar(v)); }
    if (a.hp < a.maxHp) a.hp += dt * 3;
    if (!a.tgt || a.tgt.dead || a.tgt.state === 'flee' || Math.random() < dt) {
      let best = null, bd = 13;
      for (const e of enemies) {
        if (e.dead || (e.type !== 'raider' && e.type !== 'captain') || e.state === 'drop' || e.state === 'flee' || e.state === 'leap') continue;
        const d = Math.hypot(e.g.position.x - p.x, e.g.position.z - p.z);
        if (d < bd && Math.hypot(e.g.position.x - a.home.x, e.g.position.z - a.home.z) < 17) { bd = d; best = e; }
      }
      a.tgt = best;
    }
    let vx = 0, vz = 0, armX = -0.25 + Math.sin(t * 3 + a.phase) * 0.06, lean = 0, twist = 0, da = 0, dist = 20;
    a.timer -= dt;
    if (a.tgt) {
      const dx = a.tgt.g.position.x - p.x, dz = a.tgt.g.position.z - p.z;
      dist = Math.hypot(dx, dz) || 0.01;
      const nx = dx / dist, nz = dz / dist;
      da = Math.atan2(dx, dz) - a.face; da = Math.atan2(Math.sin(da), Math.cos(da));
      a.face += da * Math.min(1, dt * 8);
      if (a.state === 'windup') { armX = -2.2; lean = -0.25; twist = -0.4; if (a.timer <= 0) { a.state = 'strike'; a.timer = 0.2; a.hit = false; } }
      else if (a.state === 'strike') {
        armX = -0.35; lean = 0.5; twist = 0.5;
        if (!a.hit) { a.hit = true; if (dist < 3.1) { hurtEnemy(a.tgt, 10, nx, nz, true); if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 16) sfx('bladeHit'); } }
        if (a.timer <= 0) { a.state = 'recover'; a.timer = 0.6 + Math.random() * 0.6; }
      } else if (a.state === 'recover') { if (dist < 1.7) { vx = -nx * 1.5; vz = -nz * 1.5; } if (a.timer <= 0) a.state = 'idle'; }
      else if (dist > 2.1) { vx = nx * 3.4; vz = nz * 3.4; lean = 0.2; }
      else if (a.timer <= 0) { a.state = 'windup'; a.timer = 0.5; }
    } else { // stand watch: pace about the post, keep an eye on the player
      a.state = 'idle'; a.wait -= dt;
      if (!a.wp || a.wait <= 0) { const an = Math.random() * 6.283, r = Math.random() * 3.2; a.wp = { x: a.home.x + Math.cos(an) * r, z: a.home.z + Math.sin(an) * r }; a.wait = 4 + Math.random() * 7; }
      const wx = a.wp.x - p.x, wz = a.wp.z - p.z, wd = Math.hypot(wx, wz);
      if (wd > 0.4) { vx = (wx / wd) * 1.3; vz = (wz / wd) * 1.3; let d2 = Math.atan2(wx, wz) - a.face; d2 = Math.atan2(Math.sin(d2), Math.cos(d2)); a.face += d2 * Math.min(1, dt * 5); }
      const px = P.pos.x - p.x, pz = P.pos.z - p.z;
      dist = Math.hypot(px, pz);
      da = Math.atan2(px, pz) - a.face; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (dist > 7) da = 0;
    }
    a.g.rotation.y = a.face;
    a.vx = lerp(a.vx || 0, vx, ease(9, dt)); a.vz = lerp(a.vz || 0, vz, ease(9, dt));
    p.x += a.vx * dt; p.z += a.vz * dt;
    avoid(p, a.phase > 3 ? 1 : -1, dt);
    poseSoldier(a, dt, t, a.vx, a.vz, armX, 0, lean, twist, 0, 0, 0, da, a.tgt ? dist : 0);
  }
}

// ---- rival camps
function makeCamp() {
  const s = freeSpot(18, 35, 3.6, 18);
  if (!s) return;
  const c = buildCamp(LEGIONS[LEGIONS[S.legion].rival].color);
  c.g.position.set(s.x, 0, s.z);
  scene.add(c.g);
  const camp = { x: s.x, z: s.z, g: c.g, flame: c.flame, banner: c.banner, members: [], cleared: false, timer: 0, ob: { x: s.x + c.tentOff.x, z: s.z + c.tentOff.z, r: 1.35 } };
  obstacles.push(camp.ob);
  war.flames.push(c.flame);
  LIFE.camps.push(camp);
  const n = LIFE.light ? 2 : 3;
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + 1; camp.members.push(spawnEnemy(i === 0 && Math.random() < 0.6 ? pickOf(['bulwark', 'mender']) : 'raider', { amb: true, ground: true, camp, home: { x: s.x + Math.cos(a) * 1.9, z: s.z + Math.sin(a) * 1.9 } })); }
}
function removeCamp(camp) {
  scene.remove(camp.g);
  obstacles.splice(obstacles.indexOf(camp.ob), 1);
  war.flames.splice(war.flames.indexOf(camp.flame), 1);
  LIFE.camps.splice(LIFE.camps.indexOf(camp), 1);
}
function campProgress() { // the Camp Breaker wager
  const c = S.contracts.find((x) => x.id === 'camps');
  if (c && !c.done) { c.n = (c.n || 0) + 1; if (c.n >= 2) { c.done = true; toast('Contract complete: Camp Breaker. See the quartermaster.'); } }
}
function campCleared(camp) {
  camp.cleared = true; camp.timer = 100;
  camp.flame.visible = false; camp.banner.visible = false;
  popup('Camp cleared');
  sfx('upgrade');
  toast('Camp supplies: ' + give({ bucks: 120, ion: 2 }) + questXp({ bucks: 120 }));
  rewardGear(0.25);
  netEv('reward', 'Camp supplies', { bucks: 120, ion: 2 });
  netEv('evt', 'camp');
  if (Math.random() < 0.5) dropLoot(camp.x, camp.z + 2.2, rollLoot(0));
  campProgress();
  desEvent('camp');
}
// Called for every enemy death, whoever dealt it.
function lifeKill(e) {
  if (e.camp && !e.camp.cleared && e.camp.members.every((m) => m.dead)) campCleared(e.camp);
  if (LIFE.bounty && LIFE.bounty.e === e) {
    popup('Bounty claimed');
    toast('Bounty: ' + give({ bucks: 250, core: 1 }) + questXp({ bucks: 250 }));
    rewardGear(0.5, 1);
    netEv('reward', 'Bounty', { bucks: 250, core: 1 });
    netEv('evt', 'bounty');
    LIFE.bounty = null; LIFE.bountyCd = 120;
    desEvent('bounty');
  }
}

// ---- side characters
function makeNpc(id, pos, color, arche, propOff) {
  const info = NPC_INFO[id], model = buildEnemy('raider', color, arche), g = new THREE.Group();
  model.arm.rotation.x = 0.05;
  g.add(model.g);
  g.add(buildNpcProps(id));
  g.position.set(pos.x, 0, pos.z);
  g.rotation.y = Math.atan2(-pos.x, -pos.z) + (id === 'deserter' ? 0 : 0.3);
  const tag = nameTag(info.name);
  tag.position.y = 2.6; g.add(tag);
  const marker = mesh(new THREE.OctahedronGeometry(0.14, 0), hdr(0xffd35a, 2.4), 0, 3.05, 0, g);
  marker.scale.y = 1.6;
  scene.add(g);
  obstacles.push({ x: pos.x, z: pos.z, r: 0.8 });
  if (propOff) { const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y); obstacles.push({ x: pos.x + c * propOff, z: pos.z - s * propOff, r: 1.15 }); }
  NPCS[id] = { id, name: info.name, role: info.role, g, pos, marker, model };
}
function rollStock() {
  const pool = WEAPONS.filter((w) => w.available && !S.owned.includes(w.id)), ids = BOONS.map((b) => b.id).sort(() => Math.random() - 0.5);
  LIFE.stock = { weapon: pool.length ? pickOf(pool).id : null, charms: ids.slice(0, 2) };
  LIFE.offers = CONTRACTS.map((c) => c.id).sort(() => Math.random() - 0.5).slice(0, 3);
}
function populateWorld() {
  LIFE.ready = true; LIFE.light = !gfx.high;
  const L = LEGIONS[S.legion], rivalC = LEGIONS[L.rival].color;
  war.rivalMats.forEach((m) => m.color.setHex(rivalC));
  makeNpc('qm', { x: -6.8, z: 1.5 }, L.color, 'brute');
  makeNpc('scout', { x: 6.6, z: 2.2 }, L.color, 'scout');
  makeNpc('trader', { x: 9.3, z: -9.3 }, 0x8a6a3a, 'trooper', 1.5);
  let dp = { x: -25, z: 24 };
  for (const c of [[-25, 24], [-22, 27], [-28, 21], [-20, 29], [-30, 18]]) if (!obstacles.some((o) => Math.hypot(c[0] - o.x, c[1] - o.z) < o.r + 2)) { dp = { x: c[0], z: c[1] }; break; }
  makeNpc('deserter', dp, new THREE.Color(rivalC).lerp(new THREE.Color(0x30323a), 0.6).getHex(), 'trooper');
  NPCS.deserter.model.upper.rotation.x = 0.3; NPCS.deserter.model.head.rotation.x = 0.25;
  if (NPCS.deserter.g.children[1].userData.flame) war.flames.push(NPCS.deserter.g.children[1].userData.flame);
  spawnAlly({ x: -2.6, z: 10.4 }, 'trooper');
  if (!LIFE.light) spawnAlly({ x: 3.2, z: 10.6 }, 'brute');
  spawnAlly({ x: war.forward.x + 1.5, z: war.forward.z + 1.5 }, 'trooper');
  spawnAlly({ x: war.forward.x - 1, z: war.forward.z - 1.5 }, 'scout');
  rollStock();
  if (!S.des) S.des = { step: 0, st: 'offer' };
}
function desEvent(kind) {
  const d = S.des, q = d && DESERTER[d.step];
  if (q && d.st === 'active' && q.task === kind) { d.st = 'ready'; toast('You have what Kael Orrin asked for. Find his fire after dusk.'); }
  save();
  refreshHud();
}
function talkDeserter() {
  const d = S.des, q = DESERTER[d.step], nm = NPCS.deserter.name;
  if (!q) { dialogue(DESERTER_AFTER, null, nm); return; }
  if (d.st === 'offer') { dialogue(q.ask, () => { d.st = 'active'; save(); refreshHud(); }, nm); return; }
  if (d.st === 'active' && q.task === 'give' && S.mats.ion >= 2) d.st = 'ready';
  if (d.st !== 'ready') { dialogue([q.remind], null, nm); return; }
  dialogue(q.done, () => {
    if (q.task === 'give') { if (S.mats.ion < 2) { d.st = 'active'; save(); return; } S.mats.ion -= 2; } // the shards were spent since he last asked
    const got = give(q.reward) + questXp(q.reward);
    rewardGear(0.5);
    d.step++; d.st = 'offer';
    save();
    sfx('coin');
    toast('Kael Orrin: ' + got);
  }, nm);
}
function markBeam(e) { // the gold light over a marked captain
  if (e.mark) return;
  e.mark = true;
  const beam = mesh(new THREE.CylinderGeometry(0.12, 0.45, 26, 12, 1, true), softGlow(0xffd35a, 0.6, 1.2), 0, 13 / e.scale, 0, e.g);
  beam.material.side = THREE.DoubleSide;
}
function startBounty() {
  const s = freeSpot(22, 35, 2, 20);
  if (!s || LIFE.bounty) return false;
  const kind = pickOf(['swift', 'juggernaut', 'storm']);
  const e = spawnEnemy('captain', { amb: true, ground: true, home: s, elite: kind });
  markBeam(e);
  netEv('mark', e.id);
  LIFE.bounty = { e, t: 240, name: { swift: 'the Swift Captain', juggernaut: 'the Juggernaut', storm: 'the Stormbound Captain' }[kind] };
  toast('Bounty marked: ' + LIFE.bounty.name + '. Follow the gold light. Four minutes.');
  netEv('toast', 'Bounty marked: ' + LIFE.bounty.name + '. Follow the gold light. Four minutes.');
  sfx('horn');
  return true;
}
function sideLines() {
  let s = '';
  const bt = $('boons').textContent;
  if (bt) s += '<i>Blessings: ' + bt.split(' · ').length + '</i>';
  if (LIFE.bounty) { const t = Math.max(0, Math.ceil(LIFE.bounty.t)); s += '<i>Bounty ' + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + '</i>'; }
  for (const k of S.contracts) { const c = CONTRACTS.find((x) => x.id === k.id); s += '<i>' + c.name + (k.done ? ' ✓' : k.id === 'camps' ? ' ' + (k.n || 0) + '/2' : '') + '</i>'; }
  if (S.charm && !M) s += '<i>Charm: ' + BOONS.find((b) => b.id === S.charm).name + '</i>';
  if (S.des && S.des.st !== 'offer' && DESERTER[S.des.step]) s += '<i>Kael: ' + (S.des.st === 'ready' ? 'his fire, after dusk' : { give: '2 Ion Shards', camp: 'clear a camp', bounty: 'a marked captain' }[DESERTER[S.des.step].task]) + '</i>';
  return s;
}
function checkContract() { // a mission just ended: settle every wager that was riding on it
  const st = mstat();
  if (!st) return;
  for (const c of S.contracts) {
    if (c.done || c.id === 'camps') continue;
    const def = CONTRACTS.find((x) => x.id === c.id);
    const ok = { clean: st.dmg < 40, special: !st.swapped && st.weapon === c.weapon && S.equipped === c.weapon, show: st.maxCombo >= 15, parry: st.parry >= 4, counter: st.counter >= 6 }[c.id];
    if (ok) { c.done = true; toast('Contract complete: ' + def.name + '. See the quartermaster.', 5000); } else toast('Contract not met this time: ' + def.name + '.', 5000);
  }
}
let npcOpen = null;
function openNpc(id) {
  if (id === 'deserter') { talkDeserter(); return; }
  npcOpen = id;
  setState('npc');
  renderNpc();
  sfx('talk');
}
function renderNpc() {
  const n = NPCS[npcOpen], row = (title, sub, b) => '<div class="wrow"><div><b>' + title + '</b><small>' + sub + '</small></div>' + b + '</div>';
  const btn = (act, text, ok = true, arg = '') => '<button class="btn small primary" data-act="' + act + '" data-arg="' + arg + '"' + (ok ? '' : ' disabled') + '>' + text + '</button>';
  let text = '', h = '';
  if (npcOpen === 'qm') {
    const cs = S.contracts, wname = (id) => WEAPONS.find((w) => w.id === id).name;
    const open = LIFE.offers.filter((id) => !cs.some((c) => c.id === id));
    text = cs.some((c) => c.done) ? 'Well. You actually did it. A wager is a wager.'
      : cs.length ? 'Your wagers stand until you make good on them or walk away from them. Take another if you think you can carry it.'
      : 'Venn hands out orders. I hand out wagers. Take as many as you like: they all ride on the next mission you finish.';
    h = cs.map((c) => {
      const def = CONTRACTS.find((x) => x.id === c.id);
      if (c.done) return row(def.name, 'Completed. Reward: ' + rewardText(def.reward) + '.', btn('claim', 'Claim', true, c.id));
      return row(def.name, def.text.replace('{weapon}', c.weapon ? wname(c.weapon) : '') + (c.id === 'camps' ? ' Progress: ' + (c.n || 0) + ' of 2.' : '') + ' Reward: ' + rewardText(def.reward) + '.', '<button class="btn small" data-act="abandon" data-arg="' + c.id + '">Abandon</button>');
    }).join('') + open.map((id) => { const d = CONTRACTS.find((x) => x.id === id); return row(d.name, d.text.replace('{weapon}', 'weapon I name') + ' Reward: ' + rewardText(d.reward) + '.', btn('accept', 'Accept', true, id)); }).join('');
  } else if (npcOpen === 'scout') {
    if (LIFE.bounty) { text = 'Your mark is still out there. Follow the gold light before it moves on.'; }
    else if (LIFE.bountyCd > 0) { text = 'Nothing worth your blade right now. Give me a little while to watch the rim.'; }
    else { text = 'I have eyes on a named captain camped out on the grass. I can light it up for you, but it will not sit still for long.'; h += row('Mark a bounty', 'A named captain, somewhere on the island, for four minutes. Reward: 250 skybucks and a Star Core.', btn('bounty', 'Mark it')); }
    h += row('Ask about the island', 'What she has seen from the rim.', btn('rumour', 'Ask'));
  } else {
    const st = LIFE.stock, w = st.weapon && WEAPONS.find((x) => x.id === st.weapon);
    text = 'Pell Varrow, at your service and at nobody\'s side. Everything on the cart fell off something that was already falling.';
    if (w && !S.owned.includes(w.id)) h += row(w.name + ' (30% off the skybucks)', w.kind + '. ' + w.blurb + '<br>' + needHtml(w, 0.7), btn('tweapon', 'Craft', canCraft(w, 0.7), w.id));
    for (const id of st.charms) { const b = BOONS.find((x) => x.id === id); h += row('Charm: ' + b.name, b.text + ' You start your next mission with it.', S.charm === id ? '<button class="btn small" disabled>Carried</button>' : btn('charm', 'Buy 180', S.bucks >= 180 && !S.charm, id)); }
    h += row('Ion Shard', 'For forge levels 6 to 10.', btn('mat', 'Buy 150', S.bucks >= 150, 'ion'));
    h += row('Void Crystal', 'For forge levels 11 to 15.', btn('mat', 'Buy 450', S.bucks >= 450, 'void'));
    if (S.charm) text += ' You are already carrying a charm; use it before you buy another.';
  }
  $('npcName').textContent = n.name + ', ' + n.role;
  $('npcWallet').innerHTML = '<b>' + fmt(S.bucks) + ' skybucks</b>' + matsHtml();
  $('npcText').textContent = fill(text);
  $('npcBody').innerHTML = h;
}
$('btnNpcClose').addEventListener('click', () => enterPlay());
$('npcBody').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled || state !== 'npc' || b.dataset.sail) return;
  const act = b.dataset.act, arg = b.dataset.arg;
  if (act === 'accept') {
    if (!CONTRACTS.some((x) => x.id === arg) || S.contracts.some((c) => c.id === arg)) return;
    const c = { id: arg, done: false, n: 0 };
    S.contracts.push(c);
    if (arg === 'special') { c.weapon = pickOf(S.owned); toast('Specialist: finish a mission with the ' + WEAPONS.find((w) => w.id === c.weapon).name + '.'); }
    sfx('ui');
  } else if (act === 'abandon') S.contracts = S.contracts.filter((c) => c.id !== arg);
  else if (act === 'claim') {
    const c = S.contracts.find((x) => x.id === arg && x.done);
    if (!c) return;
    { const cr = CONTRACTS.find((x) => x.id === c.id).reward; toast('Contract paid: ' + give(cr) + questXp(cr)); }
    rewardGear(0.4);
    S.contracts = S.contracts.filter((x) => x !== c);
    LIFE.offers = CONTRACTS.map((x) => x.id).filter((id) => !S.contracts.some((k) => k.id === id)).sort(() => Math.random() - 0.5).slice(0, 3); // fresh wagers on the table
    sfx('coin');
  } else if (act === 'bounty') {
    if (NET.guest) { netEv('bounty'); enterPlay(); return; } // the host's scout does the marking
    if (startBounty()) { save(); enterPlay(); return; } toast('She has lost sight of it. Try again in a moment.');
  } else if (act === 'rumour') { dialogue([pickOf(SCOUT_RUMOURS)], null, NPCS.scout.name); return; }
  else if (act === 'tweapon') {
    if (!craft(WEAPONS.find((x) => x.id === arg), 0.7)) return;
  } else if (act === 'charm') { if (S.bucks < 180 || S.charm) return; S.bucks -= 180; S.charm = arg; sfx('boon'); }
  else if (act === 'mat') { const price = arg === 'ion' ? 150 : 450; if (S.bucks < price) return; S.bucks -= price; S.mats[arg]++; sfx('coin'); }
  save();
  refreshHud();
  renderNpc();
});
function updateLife(dt, t) {
  if (!LIFE.ready || VOY.zone !== 'home') return;
  if (!NET.guest) updateAllies(dt, t);
  LIFE.tick -= dt;
  if (LIFE.tick > 0) return;
  LIFE.tick = 1;
  // Who is on the island at this hour.
  const h = sky.hour;
  NPCS.trader.g.visible = h >= 7 && h < 19;
  NPCS.deserter.g.visible = h >= 17 || h < 7;
  NPCS.qm.marker.visible = !S.contracts.length || S.contracts.some((c) => c.done);
  NPCS.scout.marker.visible = !LIFE.bounty && LIFE.bountyCd <= 0;
  NPCS.trader.marker.visible = false;
  NPCS.deserter.marker.visible = !!DESERTER[S.des.step] && S.des.st !== 'active';
  for (const id in NPCS) NPCS[id].marker.rotation.y = t * 2;
  if (NET.guest) return; // camps, stragglers and the bounty clock belong to the host
  // Camps come back somewhere else a while after they are broken.
  for (const c of LIFE.camps.slice()) if (c.cleared && --c.timer <= 0 && Math.hypot(P.pos.x - c.x, P.pos.z - c.z) > 22) removeCamp(c);
  if (LIFE.camps.length < (LIFE.light ? 3 : 5)) makeCamp();
  // Stragglers on the grass, and a steady trickle against the forward post.
  if (--LIFE.spawnT <= 0) {
    LIFE.spawnT = 14;
    const amb = enemies.filter((e) => e.amb && !e.dead && e.type === 'raider');
    if (amb.filter((e) => e.post).length < 2) {
      const a = Math.random() * 6.283, home = { x: war.forward.x * 1.22 + Math.cos(a) * 3, z: war.forward.z * 1.22 + Math.sin(a) * 3 };
      if (Math.hypot(home.x - P.pos.x, home.z - P.pos.z) > 9) spawnEnemy('raider', { amb: true, post: true, home });
    } else if (amb.filter((e) => !e.post && !e.camp).length < (LIFE.light ? 1 : 3)) {
      const s = freeSpot(20, 37, 1.5, 18);
      if (s) spawnEnemy('raider', { amb: true, home: s });
    }
  }
  if (LIFE.bounty) {
    LIFE.bounty.t -= 1;
    if (LIFE.bounty.t <= 0) { const e = LIFE.bounty.e; if (!e.dead) { e.state = 'flee'; e.timer = 6; } LIFE.bounty = null; LIFE.bountyCd = 60; toast('The marked captain has moved on.'); }
    refreshHud();
  } else if (LIFE.bountyCd > 0) LIFE.bountyCd -= 1;
}

// ---------------------------------------------------------------- enemies
const enemies = [], bolts = [], tracers = [];
let spawnQueue = [], spawnTimer = 0, questHpMul = 1;
const ENEMY = {
  drone: { hp: 45, dmg: 8, speed: 3, bucks: 15, r: 0.55, cy: 1.6 },
  raider: { hp: 95, dmg: 13, speed: 3.5, bucks: 30, r: 0.6, cy: 1.1 },
  captain: { hp: 420, dmg: 24, speed: 3.1, bucks: 150, r: 0.85, cy: 1.5 },
};
// Specialist raiders. Each one needs a different answer. hp, dmg and speed multiply the raider's numbers.
const ROLES = {
  bulwark: { arche: 'brute', hp: 1.5, dmg: 1.25, speed: 0.72, bucks: 45 }, // blocks from the front
  marksman: { arche: 'scout', hp: 0.6, dmg: 2, speed: 1.15, bucks: 45 }, // aims, then fires a heavy shot from range
  mender: { arche: 'trooper', hp: 0.85, dmg: 0.7, speed: 1, bucks: 50 }, // heals the others
  burner: { arche: 'scout', hp: 0.5, dmg: 2.6, speed: 1.55, bucks: 35 }, // runs in and explodes
};
const aimGeo = new THREE.BoxGeometry(0.025, 0.025, 1);
aimGeo.translate(0, 0, 0.5);
const aimMat = hdr(0xff2a2a, 4), snipeMat = hdr(0xff3a3a, 5), healMat = hdr(0x6dff9a, 4);
function healBeam(a, b) {
  const A = eCentre(a, new THREE.Vector3()), B = eCentre(b, new THREE.Vector3());
  const tr = mesh(new THREE.BoxGeometry(0.06, 0.06, 1), healMat, 0, 0, 0, scene);
  tr.position.copy(A).lerp(B, 0.5);
  tr.lookAt(B);
  tr.scale.z = A.distanceTo(B);
  tracers.push({ m: tr, life: 0.3 });
  burst(B.x, B.y, B.z, 0x6dff9a, 5);
}
function snipe(e) {
  const p = e.g.position, m = mesh(boltGeo, snipeMat, p.x + Math.sin(e.face) * 0.9, 1.35, p.z + Math.cos(e.face) * 0.9, scene);
  mesh(boltGlowGeo, boltGlowMat, 0, 0, 0, m);
  m.scale.setScalar(1.3);
  const v = new THREE.Vector3(e.aimAt.x - m.position.x, 0, e.aimAt.z - m.position.z).normalize().multiplyScalar(58);
  bolts.push({ m, v, life: 1.1, owner: e, dmg: e.def.dmg });
  sfx('snipe');
}
function fireBlast(x, z, r) {
  if (NET.host) netEv('blast', r2(x), r2(z), r);
  const b = mesh(sphere(1, 24, 16), softGlow(0xff7a2a, 2.2, 1.6), x, 1, z, scene);
  b.scale.setScalar(0.3);
  blasts.push({ m: b, life: 0.4, r });
  burst(x, 1, z, 0xffa040, 22);
  sfx('boom', { big: true });
}
// A burner going off on its own: it hurts everyone near it, its own side included.
function detonate(e) {
  const x = e.g.position.x, z = e.g.position.z;
  e.blown = true; e.dead = 0.001; e.bar.visible = false;
  netEv('kill', e.id, 1);
  fireBlast(x, z, 4.2);
  for (const o of enemies.slice()) {
    if (o === e || o.dead) continue;
    const dx = o.g.position.x - x, dz = o.g.position.z - z, d = Math.hypot(dx, dz) || 0.01;
    if (d < 4.2 + o.def.r) hurtEnemy(o, 70, dx / d, dz / d, true);
  }
  for (const a of allies) if (!a.dead && Math.hypot(a.g.position.x - x, a.g.position.z - z) < 4.2) hurtAlly(a, 40);
  lifeKill(e);
  if (e.sap && Math.hypot(ANCHOR_POS.x - x, ANCHOR_POS.z - z) < 5) hurtAnchor(40);
  if (!enemies.includes(e)) return; // the anchor fell and the field was reset
  if (nearMate(x, z, 4.2)) hurtMate(e.def.dmg, x, z, null, true);
  if (Math.hypot(P.pos.x - x, P.pos.z - z) < 4.2) hurtPlayer(e.def.dmg, x, z, null, true);
}

function startSpawns() {
  if (S.quest >= QUESTS.length) { startMission(); return; }
  M = null;
  clearEnemies();
  const q = currentQuest();
  questHpMul = q.hpMul || 1;
  spawnQueue = [];
  for (let i = 0; i < (q.escort || 0); i++) spawnQueue.push('raider');
  for (let i = 0; i < q.goal - S.qCount; i++) spawnQueue.push(q.type);
  if (q.boss) spawnQueue.splice(Math.floor(spawnQueue.length / 2), 0, 'captain');
  spawnTimer = 1.5;
}
// A figure that is gone for good also gives back what it held on the graphics card.
function drop(g) { scene.remove(g); freeModel(g); }
function clearEnemies() {
  for (let i = enemies.length - 1; i >= 0; i--) if (!enemies[i].amb) { drop(enemies[i].g); enemies.splice(i, 1); } // the island's own stragglers and camps stay
  bolts.forEach((b) => scene.remove(b.m));
  shots.forEach((s) => scene.remove(s.m)); shots.length = 0;
  bolts.length = 0;
  spawnQueue = [];
}

// type: 'drone' | 'raider' | 'captain', or a specialist's name from ROLES (which is a raider with that role).
function spawnEnemy(type, opt = {}) {
  const role = ROLES[type] ? type : null, RO = role && ROLES[role];
  if (RO) type = 'raider';
  const base = ENEMY[type], rival = opt.rival || LEGIONS[LEGIONS[S.legion].rival].color;
  const arche = opt.arche || (RO ? RO.arche : type === 'raider' ? ['scout', 'trooper', 'trooper', 'brute'][Math.floor(Math.random() * 4)] : 'trooper');
  const mod = RO ? [RO.hp, RO.dmg, RO.speed] : { scout: [0.7, 0.8, 1.3], trooper: [1, 1, 1], brute: [1.6, 1.35, 0.78] }[arche]; // hp, damage, speed
  const model = buildEnemy(type, rival, arche, role), g = model.g;
  const def = Object.assign({}, base, { dmg: base.dmg * mod[1], speed: base.speed * mod[2] * (0.92 + Math.random() * 0.16) });
  if (RO) def.bucks = RO.bucks;
  const e = { type, arche, g, mats: model.mats, arm: model.arm, offArm: model.offArm, legs: model.legs, scale: model.scale, barY: model.barY, hp: base.hp * mod[0] * (type === 'drone' ? 1 : questHpMul), def, state: 'chase', timer: 1 + Math.random(), flash: 0, dead: 0, phase: Math.random() * 6 };
  if (NET.host && type !== 'drone') e.hp *= 1.5; // two blades: tougher enemies
  e.maxHp = e.hp;
  Object.assign(e, {
    upper: model.upper, head: model.head, kind: model.kind, gait: Math.random() * 6, circleT: 0, strafe: Math.random() < 0.5 ? 1 : -1,
    flair: 3 + Math.random() * 5, flairT: 0, leapCd: 4, jink: 0, vy: 0, hTarget: 1.3 + Math.random() * 2, orbit: 4.5 + Math.random() * 3,
    dodge: type === 'captain' ? 0.25 : { scout: 0.45, trooper: 0.2, brute: 0 }[arche], fallDir: Math.random() < 0.7 ? 1 : -1,
    pitch: (type === 'captain' ? 0.7 : { scout: 1.3, trooper: 1, brute: 0.75 }[arche]) * (0.92 + Math.random() * 0.16),
  });
  if (role) {
    e.role = role; e.dodge = role === 'marksman' ? 0.3 : 0; e.shield = model.shield; e.healT = 1;
    if (role === 'marksman') { e.beam = mesh(aimGeo, aimMat, 0.3, 0.95, 0.9, g); e.beam.visible = false; }
    if (!opt.amb) hintOnce(role);
  }
  g.rotation.order = 'YXZ';
  if (type !== 'drone') e.state = 'drop';
  e.bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff5a5a, depthTest: false }));
  e.bar.scale.set(0.9, 0.08, 1);
  e.bar.position.y = e.barY;
  e.bar.visible = false;
  g.add(e.bar);
  foeMark(e, type === 'captain');
  let a = Math.random() * Math.PI * 2;
  const d = type === 'drone' ? 27 + Math.random() * 9 : 11 + Math.random() * 10;
  if (Math.hypot(Math.cos(a) * d - P.pos.x, Math.sin(a) * d - P.pos.z) < 16) a += Math.PI;
  g.position.set(Math.cos(a) * d, type === 'drone' ? 7 : 14, Math.sin(a) * d);
  if (type !== 'drone') { // soldiers jump in around you, not across the island
    const sd = 9 + Math.random() * 6;
    g.position.x = P.pos.x + Math.cos(a) * sd; g.position.z = P.pos.z + Math.sin(a) * sd;
    const sr = Math.hypot(g.position.x, g.position.z);
    if (sr > ISLAND_R - 3) { g.position.x *= (ISLAND_R - 3) / sr; g.position.z *= (ISLAND_R - 3) / sr; }
  }
  e.face = Math.atan2(P.pos.x - g.position.x, P.pos.z - g.position.z);
  if (opt.at) g.position.set(opt.at.x, type === 'drone' ? 2.2 : 14, opt.at.z);
  if (opt.amb) { // belongs to the island, not to a mission
    e.amb = true; e.home = opt.home; e.camp = opt.camp || null; e.post = !!opt.post; e.wait = Math.random() * 3;
    g.position.set(opt.home.x, opt.ground ? 0 : 14, opt.home.z);
    if (opt.ground) e.state = 'idle';
  }
  if (opt.sap) e.sap = true;
  let elite = opt.elite;
  if (!elite && M && !opt.amb && type === 'raider' && !role && S.qState === 'active' && Math.random() < 0.07 + 0.01 * Math.min(M.n, 8)) { // now and then an ordinary raider is anything but
    elite = pickOf(['swift', 'juggernaut', 'storm']);
    g.scale.setScalar(e.scale *= 1.15);
    hintOnce('elite');
  }
  if (elite) { // a named captain, or an elite raider, with a twist
    e.elite = elite; e.hp *= 1.4; def.bucks *= 2;
    if (elite === 'swift') { def.speed *= 1.4; e.dodge = 0.55; }
    if (elite === 'juggernaut') { e.hp *= 1.6; e.noFlinch = true; }
    if (elite === 'storm') e.stormT = 4;
    e.maxHp = e.hp;
    mesh(sphere(1.15), softGlow({ swift: 0x7fffd0, juggernaut: 0xff5a3a, storm: 0xb48cff }[elite], 0.6, 2), 0, 1.25, 0, g);
  }
  scene.add(g);
  enemies.push(e);
  if (!opt.pup) { e.id = ++NET.nid; if (NET.host) link.send(spawnInfo(e), true); }
  return e;
}

function damageMul() { return (1 + 0.12 * S.level) * (1 + 0.02 * (S.plv - 1)); }
// ---- levels: you and the companion that is out both earn experience from every kill you are paid for.
const PLV_MAX = 30, PETLV_MAX = 20;
const xpNeed = (lv) => 120 * lv, petXpNeed = (lv) => 100 * lv;
const petRec = (id) => S.petXp[id] || (S.petXp[id] = { lv: 1, xp: 0 });
const petLv = (id) => (S.petXp[id] ? S.petXp[id].lv : 1);
function gainXp(n) {
  n = Math.round(n);
  if (!(n > 0)) return;
  if (S.plv < PLV_MAX) {
    S.xp += n;
    let up = false;
    while (S.plv < PLV_MAX && S.xp >= xpNeed(S.plv)) { S.xp -= xpNeed(S.plv); S.plv++; up = true; }
    if (S.plv >= PLV_MAX) S.xp = 0;
    if (up) { applyMods(); P.hp = P.maxHp; sfx('upgrade'); burst(P.pos.x, 1, P.pos.z, LEGIONS[S.legion].color, 14); toast('Level ' + S.plv + '. Health and damage rise.', 4500); }
  }
  if (PET && S.pet) {
    const r = petRec(S.pet);
    if (r.lv < PETLV_MAX) {
      r.xp += n;
      let up = false;
      const was = r.lv;
      while (r.lv < PETLV_MAX && r.xp >= petXpNeed(r.lv)) { r.xp -= petXpNeed(r.lv); r.lv++; up = true; }
      for (const k of COMPANIONS[S.pet].skills) if (k.lv > was && k.lv <= r.lv) setTimeout(() => toast(COMPANIONS[S.pet] ? COMPANIONS[S.pet].name + ' learned ' + k.name + ': ' + k.text : '', 6500), 900);
      if (r.lv >= PETLV_MAX) r.xp = 0;
      if (up) { sfx('boon'); burst(PET.g.position.x, 0.8, PET.g.position.z, LEGIONS[S.legion].color, 12); toast(COMPANIONS[S.pet].name + ' reached level ' + r.lv + '.', 4500); }
    }
  }
  refreshHud();
}
const sparksFx = [];
const sparkGeo = sphere(0.035, 6, 5);
const sparkMats = {};
function burst(x, y, z, color, n = 7) {
  const mat = sparkMats[color] || (sparkMats[color] = hdr(color, 4));
  for (let i = 0; i < n; i++) {
    const m = mesh(sparkGeo, mat, x, y, z, scene);
    sparksFx.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7), life: 0.3 + Math.random() * 0.2 });
  }
}
function hurtEnemy(e, dmg, kx, kz, byAlly) {
  if (e.dead) return;
  if (NET.guest) { // the host decides what the blow does; show it landing straight away
    e.flash = 0.12; e.rec = 1; e.recSide = Math.random() < 0.5 ? 1 : -1; e.bar.visible = true;
    burst(e.g.position.x, e.type === 'drone' ? e.g.position.y : e.def.cy, e.g.position.z, S.color);
    netEv('hit', e.id, Math.round(dmg), r2(kx || 0), r2(kz || 0));
    return;
  }
  if (!byAlly) { e.hate = 8; if (e.camp) e.camp.members.forEach((m) => { m.hate = 8; }); }
  if (e.keeper && !(vault.lit && Math.hypot(e.g.position.x, e.g.position.z) < WELL_R + 0.5)) { // the Keeper's stone only cracks in the gathered light
    dmg *= 0.06;
    if (!byAlly && performance.now() - (e.shT || 0) > 1600) { e.shT = performance.now(); popup(vault.lit ? 'Lure it onto the seal' : 'Shielded'); }
  }
  if (!byAlly && !arcing && S.voy && S.voy.storm && dmg > 4) stormArc(e, dmg);
  if (e.open > 0) dmg *= 1.5; // staggered by a parry: wide open
  let blocked = false;
  if (e.role === 'bulwark' && (kx || kz) && !(e.open > 0) && (e.state === 'chase' || e.state === 'windup' || e.state === 'idle' || e.state === 'retreat')) {
    // The shield stops what comes at its face. From behind, or while the guard is down, it does nothing.
    if (-(kx * Math.sin(e.face) + kz * Math.cos(e.face)) / Math.hypot(kx, kz) > 0.25) { blocked = true; dmg *= 0.1; sfx('shieldBlock'); }
  }
  e.hp -= dmg;
  e.flash = 0.12;
  if (!byAlly) e.sap = false; // a sapper the player hits turns on the player
  burst(e.g.position.x, e.type === 'drone' ? e.g.position.y : e.def.cy, e.g.position.z, blocked ? 0xffffff : S.color);
  e.bar.visible = true;
  e.bar.scale.x = (e.type === 'nest' ? 1.6 : 0.9) * clamp(e.hp / e.maxHp, 0, 1);
  if (e.type !== 'nest') {
    const kb = (blocked ? 0.1 : e.type === 'captain' ? 0.25 : 0.7) * (e.hp <= 0 ? 1.8 : 1);
    e.kvx = (e.kvx || 0) + kx * kb * 9; e.kvz = (e.kvz || 0) + kz * kb * 9; // a shove that plays out over a few frames
    e.rec = 1; e.recSide = Math.random() < 0.5 ? 1 : -1;
    if (e.type === 'drone') e.jink = (Math.random() < 0.5 ? 1 : -1) * 7;
    else if (e.hp > 0) {
      voice(e, 'hurt');
      const flinch = e.noFlinch || byAlly || blocked ? 0 : e.type === 'captain' ? 0.25 : e.arche === 'brute' ? 0.4 : 1; // big ones shrug hits off
      // Most hits rock them on their feet; a heavy one knocks them off balance.
      if (Math.random() < flinch * (dmg > e.maxHp * 0.3 ? 1 : 0.5) && e.state !== 'stagger') stagger(e, 0.3);
    }
  }
  if (e.hp <= 0) killEnemy(e, byAlly);
}
function killEnemy(e, byAlly) {
  e.dead = 0.001;
  if (e.boss) setTimeout(e.keeper ? keeperDown : wardenDown, 700);
  netEv('kill', e.id, 0);
  e.bar.visible = false;
  if (e.beam) e.beam.visible = false;
  e.dvx = (e.g.position.x - P.pos.x) * 0.4; e.dvz = (e.g.position.z - P.pos.z) * 0.4;
  if (e.type === 'raider' || e.type === 'captain') voice(e, 'death');
  if (byAlly) { if (Math.hypot(P.pos.x - e.g.position.x, P.pos.z - e.g.position.z) < 18) sfx('kill', { drone: false }); lifeKill(e); questKill(e); save(); refreshHud(); return; }
  const mat0 = [S.mats.ion, S.mats.void, S.mats.core];
  const pay = Math.round(e.def.bucks * (1 + Math.min(combo, 20) * 0.03) * (1 + 0.5 * boonN('bounty') + modStat('pay')));
  S.bucks += pay;
  const xp = Math.round(e.def.bucks);
  gainXp(xp);
  let msg = '+' + pay + ' skybucks';
  if (e.type === 'raider' && Math.random() < 0.3) { S.mats.ion++; msg += ', +1 Ion Shard'; }
  if (e.type === 'nest') { S.mats.ion++; msg += ', +1 Ion Shard'; }
  if (e.type === 'captain') {
    S.mats.void++; msg += ', +1 Void Crystal';
    if (Math.random() < 0.35 || e.elite) { S.mats.core++; msg += ', +1 Star Core'; }
  }
  if (e.elite && e.type === 'raider') { S.mats.void++; msg += ', +1 Void Crystal'; }
  gainPay({ bucks: pay, ion: S.mats.ion - mat0[0], void: S.mats.void - mat0[1], core: S.mats.core - mat0[2] });
  const rk = relicOf(e);
  netEv('pay', pay, S.mats.ion - mat0[0], S.mats.void - mat0[1], S.mats.core - mat0[2], rk || 0, xp); // both players are paid for every kill, and each rolls for the relic
  if (rk) rollRelic(rk);
  sfx('kill', { drone: e.type === 'drone' });
  sfx('coin');
  if (boonN('leech')) P.hp = Math.min(P.maxHp, P.hp + 8 * boonN('leech'));
  if (boonN('volatile')) shockwave(e.g.position.x, e.g.position.z, 3.5, 40 * boonN('volatile') * damageMul(), 0);
  if (e.role === 'burner' && !e.blown) { e.blown = true; fireBlast(e.g.position.x, e.g.position.z, 4.2); shockwave(e.g.position.x, e.g.position.z, 4.2, 70 * damageMul(), 0.6); } // killed with the keg still on its back
  if (perk('fangs', 4)) { P.dodgeCd = 0; P.rushT = 3; }
  rollDrop(e);
  lifeKill(e);
  questKill(e);
  save();
  refreshHud();
}
// A story quest counts its enemies whoever lands the last blow, you or one of your soldiers.
function questKill(e) {
  const q = currentQuest();
  if (!M && S.qState === 'active' && e.type === q.type && !e.amb) { // camp raiders, stragglers and bounty targets are not the quest's enemies
    S.qCount++;
    if (S.qCount >= q.goal) {
      S.qState = 'turnin';
      spawnQueue = [];
      enemies.forEach((o) => { if (!o.dead && o !== e && !o.amb) { o.state = 'flee'; o.timer = 5; o.mats.forEach((m) => m.emissive.setScalar(0)); } });
      toast('Objective complete. The rest are running. Report back to Marshal Venn.');
    }
  }
}

// src: the enemy responsible, if any. heavy: cannot be parried, only dodged. ranged: a bolt or shot.
function hurtPlayer(dmg, fromX, fromZ, src, heavy, ranged) {
  if (NET.on && state !== 'play' && state !== 'forge' && state !== 'npc') return; // safe while paused or choosing a blessing
  if (P.iframe > 0) { // dodged clean through it
    if (!P.dodged) { P.dodged = true; P.counter = 1.5; popup('Dodged!'); }
    return;
  }
  // Guarding only works against what you are facing.
  const dx = fromX - P.pos.x, dz = fromZ - P.pos.z, m = Math.hypot(dx, dz) || 1;
  const facing = (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / m;
  const wg = wstat(), guarded = P.blocking && facing > (wg.wide ? -0.3 : 0.25);
  if (guarded && !heavy && P.guardT < (wg.wide ? 0.36 : 0.28) * (perk('arcblade', 2) ? 1.5 : 1)) { parry(src); return; } // guard raised at the last moment
  if (guarded) {
    dmg *= perk('shield', 4) ? 0 : 1 - wg.guard;
    sfx(wg.wide ? 'shieldBlock' : 'clash');
    if (ranged && src && !src.dead && perk('shield', 2)) hurtEnemy(src, 35 * damageMul(), 0, 0); // Mirror Guard
  } else { sfx('hurt'); combo = 0; }
  dmg *= Math.pow(0.8, boonN('iron')) * (1 - armourCut()) * (PET && PET.id === 'moss' && petLv('moss') >= 10 ? 0.9 : 1);
  P.hp -= dmg;
  { // the blow shoves you and rocks the view; a guard soaks most of it
    const kn = guarded ? 1.4 : Math.min(4, 1.5 + dmg * 0.12);
    P.kx = (P.kx || 0) - (dx / m) * kn; P.kz = (P.kz || 0) - (dz / m) * kn;
    camKick(guarded ? 0.35 : 1.1, (Math.random() < 0.5 ? 1 : -1) * (guarded ? 0.2 : 0.7));
    camShake(guarded ? 0.15 : 0.4);
  }
  { const ms = mstat(); if (ms) ms.dmg += dmg; }
  P.sinceHurt = 0;
  $('hurt').style.opacity = Math.min(1, dmg / 14);
  if (P.hp <= 0) {
    P.hp = baseHp();
    P.pos.copy(VOY.zone === 'home' ? SPAWN : LANDING);
    P.vx = P.vz = P.kx = P.kz = 0; blackout();
    combo = 0; P.seq = null;
    if (NET.on && coopDown()) { refreshHud(); return; }
    if (VOY.zone !== 'home') { voyDowned(); refreshHud(); return; }
    if (M && S.qState === 'active') failMission('You were downed.');
    else {
      toast('You were downed. Venn drags you back to the dock.');
      if (S.qState === 'active') startSpawns(); else clearEnemies();
    }
  }
  refreshHud();
}

const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
let swingEvent = false, voiceCd = 0;
function voice(e, kind) {
  if (voiceCd > 0 && kind !== 'death') return;
  voiceCd = 0.3;
  sfx('voice', { kind, pitch: e.pitch });
}
function fireBolt(e, spread) {
  const p = e.g.position;
  for (const off of spread) {
    const m = mesh(boltGeo, boltMat, p.x, p.y, p.z, scene);
    mesh(boltGlowGeo, boltGlowMat, 0, 0, 0, m);
    const tp = e.tgt === MATE && MATE ? MATE.g.position : P.pos;
    tmpV.set(tp.x - p.x, 1.4 - p.y, tp.z - p.z).normalize();
    const c = Math.cos(off), s = Math.sin(off), vx = tmpV.x * c - tmpV.z * s, vz = tmpV.x * s + tmpV.z * c;
    bolts.push({ m, v: new THREE.Vector3(vx, tmpV.y, vz).multiplyScalar(13), life: 3.5, owner: e });
  }
  sfx('bolt');
}
function animateDeath(e, dt, i) {
  e.dead += dt;
  const p = e.g.position;
  if (e.blown && e.dead > 0.05) { drop(e.g); enemies.splice(i, 1); return; } // a burner leaves nothing behind
  if (e.type === 'nest') { // cracks open and collapses
    if (e.dead < 0.05) { burst(p.x, 1.2, p.z, 0xffa040, 26); sfx('boom', { big: true }); }
    e.g.scale.set(1 + e.dead * 0.3, Math.max(0.05, 1 - e.dead * 2.2), 1 + e.dead * 0.3);
    if (e.dead > 0.45) { drop(e.g); enemies.splice(i, 1); }
    return;
  }
  if (e.type === 'drone') { // spins out of the air and bursts on the ground
    e.vy = (e.vy === undefined ? 2.5 : e.vy) - 14 * dt;
    p.y += e.vy * dt; p.x += (e.dvx || 0) * dt; p.z += (e.dvz || 0) * dt;
    e.g.rotation.z += dt * 9; e.g.rotation.x += dt * 5;
    if (Math.random() < dt * 25) burst(p.x, p.y, p.z, 0xffa040, 1);
    if (p.y < 0.35 || e.dead > 2.5) { burst(p.x, 0.35, p.z, 0xffa040, 14); sfx('thud'); drop(e.g); enemies.splice(i, 1); }
    return;
  }
  // Soldiers crumple: knees give, then they topple backwards or forwards.
  const k = Math.min(1, e.dead / 0.6), ease = k * k;
  e.g.rotation.x = (-Math.PI / 2) * ease * e.fallDir;
  p.y = 0.2 * ease * e.scale;
  e.upper.rotation.x = lerp(e.upper.rotation.x, -0.25 * e.fallDir, damp(0.1, dt));
  e.head.rotation.x = lerp(e.head.rotation.x, -0.5 * e.fallDir, damp(0.1, dt));
  e.arm.rotation.x = lerp(e.arm.rotation.x, -2.5, damp(0.1, dt)); e.arm.rotation.z = lerp(e.arm.rotation.z, 0.7, damp(0.1, dt));
  e.offArm.rotation.x = lerp(e.offArm.rotation.x, -2.0, damp(0.1, dt)); e.offArm.rotation.z = lerp(e.offArm.rotation.z, -0.8, damp(0.1, dt));
  e.legs.forEach((l, n) => { l.hip.rotation.x = lerp(l.hip.rotation.x, n ? -0.6 : 0.15, damp(0.12, dt)); l.knee.rotation.x = lerp(l.knee.rotation.x, n ? 1.1 : 0.25, damp(0.12, dt)); });
  if (e.dead > 1.7) e.g.scale.setScalar(e.scale * Math.max(0.01, 1 - (e.dead - 1.7) / 0.3));
  if (e.dead > 2) { drop(e.g); enemies.splice(i, 1); }
}
function updateDrone(e, dt, t, dist, nx, nz, da) {
  const p = e.g.position, sx = -nz, sz = nx;
  e.face += da * Math.min(1, dt * 6);
  e.timer -= dt;
  if (e.state === 'flee') { // objective done: climb away
    p.y += 7 * dt; p.x -= nx * 9 * dt; p.z -= nz * 9 * dt;
    e.g.rotation.set(-0.4, e.face + Math.PI, 0);
    return e.timer <= 0 || p.y > 26;
  }
  // It gets bored of one height and one direction.
  if (Math.random() < dt * 0.35) { e.hTarget = 1.25 + Math.random() * 2.1; if (Math.random() < 0.5) e.strafe *= -1; }
  let vx = 0, vz = 0, pitch = 0;
  if (e.state === 'charge') { // rears back and glows red before it fires: the tell
    const k = clamp(1 - e.timer / 0.6, 0, 1);
    pitch = -0.4 * k;
    e.mats.forEach((m) => m.emissive.setRGB(k * 0.9, k * 0.12, 0));
    if (e.timer <= 0) {
      fireBolt(e, e.kind === 2 ? [-0.22, 0, 0.22] : [0]);
      if (--e.shots > 0) e.timer = 0.2;
      else { e.state = 'chase'; e.timer = 1.6 + Math.random() * 1.8; e.mats.forEach((m) => m.emissive.setScalar(0)); }
    }
  } else {
    const radial = dist > e.orbit + 1 ? 1 : dist < e.orbit - 1.5 ? -1 : 0;
    const hurry = dist > 14 ? 2.4 : 1; // close the gap quickly, then hover
    vx = (nx * radial * hurry + sx * e.strafe * 0.85) * e.def.speed; vz = (nz * radial * hurry + sz * e.strafe * 0.85) * e.def.speed;
    pitch = radial * 0.12;
    if (e.timer <= 0 && dist < 22) { e.state = 'charge'; e.timer = 0.6; e.shots = e.kind === 1 ? 2 : 1; sfx('charge'); }
  }
  e.vx = lerp(e.vx || 0, vx, ease(5, dt)); e.vz = lerp(e.vz || 0, vz, ease(5, dt)); // drifts rather than darts
  vx = e.vx; vz = e.vz;
  e.jink *= Math.pow(0.03, dt); // a sideways dart after being hit
  vx += sx * e.jink; vz += sz * e.jink;
  p.x += vx * dt; p.z += vz * dt;
  p.y = lerp(p.y, e.hTarget + Math.sin(t * 2.3 + e.phase) * 0.18, Math.min(1, dt * 1.6));
  const lat = vx * sx + vz * sz; // bank into turns
  e.g.rotation.set(lerp(e.g.rotation.x, pitch, damp(0.15, dt)), e.face, lerp(e.g.rotation.z, -lat * 0.1, damp(0.12, dt)));
  return false;
}
function updateSoldier(e, dt, t, dist, nx, nz, da, attackers, swung) {
  const TP = e.tgt ? e.tgt.g.position : P.pos; // who it is after: you, your friend, or one of your soldiers
  const p = e.g.position, cap = e.type === 'captain', reach = (cap ? 3.0 : 2.3) * (e.arche === 'brute' ? 1.1 : 1), sx = -nz, sz = nx, spd = e.def.speed;
  if (e.state !== 'idle') e.face += da * Math.min(1, dt * (e.state === 'strike' || e.state === 'stagger' ? 2 : e.role === 'bulwark' ? 1.8 : 8)); // a shield-bearer turns slowly: you can get round it
  let vx = 0, vz = 0, armX = -0.25 + Math.sin(t * 3 + e.phase) * 0.06, armZ = 0, lean = 0, twist = 0, crouch = 0, headPitch = 0, offUp = 0, gone = false;
  e.timer -= dt; e.leapCd -= dt;
  if (e.beam && e.state !== 'aim') e.beam.visible = false;
  if (e.shield) e.shield.rotation.y = lerp(e.shield.rotation.y, e.open > 0 || e.state === 'strike' || e.state === 'recover' || e.state === 'stagger' ? -1.5 : 0, Math.min(1, dt * 12));
  switch (e.state) {
    case 'idle': { // loitering: amble about a home point until someone comes close
      if (dist < (e.camp ? 9 : 11) || e.hate > 0) { e.state = 'chase'; e.timer = 0.4 + Math.random() * 0.5; voice(e, 'alert'); if (e.role) hintOnce(e.role); if (e.camp) e.camp.members.forEach((m) => { m.hate = Math.max(m.hate || 0, 6); }); break; }
      e.wait -= dt;
      if (!e.wp || e.wait <= 0) { const an = Math.random() * 6.283, r = Math.random() * (e.camp ? 2.6 : 6); e.wp = { x: e.home.x + Math.cos(an) * r, z: e.home.z + Math.sin(an) * r }; e.wait = 3 + Math.random() * 7; }
      const wx = e.wp.x - p.x, wz = e.wp.z - p.z, wd = Math.hypot(wx, wz);
      if (wd > 0.4) { vx = (wx / wd) * 1.3; vz = (wz / wd) * 1.3; let d2 = Math.atan2(wx, wz) - e.face; d2 = Math.atan2(Math.sin(d2), Math.cos(d2)); e.face += d2 * Math.min(1, dt * 5); }
      armX = -0.1;
      if (dist > 16) da = 0;
      break;
    }
    case 'drop': // arrives by jumping in
      e.vy -= 26 * dt; p.y += e.vy * dt; armX = -2.4; offUp = 1.6; crouch = 0.25;
      if (p.y <= 0) { p.y = 0; e.state = 'land'; e.timer = 0.42; burst(p.x, 0.1, p.z, 0xd8dde6, 8); sfx('thud'); }
      break;
    case 'land':
      crouch = clamp(e.timer / 0.42, 0, 1) * 0.9; lean = 0.5 * crouch;
      if (e.timer <= 0) { if (e.amb && dist > 12) e.state = 'idle'; else { e.state = 'chase'; e.timer = 0.3 + Math.random() * 0.7; voice(e, 'alert'); } }
      break;
    case 'chase': {
      if (e.role === 'burner') { // straight at the target, then light the fuse
        if (dist < 2.7) { e.state = 'fuse'; e.timer = 0.85; sfx('fuse'); voice(e, 'attack'); }
        else { vx = nx * spd * 1.1; vz = nz * spd * 1.1; lean = 0.4; armX = -0.5; offUp = 0.4; }
        break;
      }
      if (e.role === 'marksman' && dist > 4.5 && (!e.tgt || e.tgt === MATE)) { // keep the range open and line up a shot
        const want = dist > 26 ? 1 : dist < 13 ? -1 : 0;
        vx = (nx * want + sx * e.strafe * 0.45) * spd; vz = (nz * want + sz * e.strafe * 0.45) * spd; armX = -0.4;
        if (Math.random() < dt * 0.4) e.strafe *= -1;
        if (e.timer <= 0 && dist < 36) { e.state = 'aim'; e.timer = 1.5; e.aimAt = null; sfx('charge'); }
        break;
      }
      if (e.role === 'mender') { // hang back and patch up whoever is worst hurt; alone, it fights like anyone else
        let pal = null, worst = 1, near = 0;
        for (const o of enemies) {
          if (o === e || o.dead || o.type === 'nest' || o.role === 'mender' || o.state === 'flee') continue;
          if (Math.hypot(o.g.position.x - p.x, o.g.position.z - p.z) > 14) continue;
          near++;
          const hr = o.hp / o.maxHp;
          if (hr < worst) { worst = hr; pal = o; }
        }
        if (near) {
          const want = dist > 15 ? 1 : dist < 9 ? -1 : 0;
          vx = (nx * want + sx * e.strafe * 0.4) * spd; vz = (nz * want + sz * e.strafe * 0.4) * spd; armX = -1.1; offUp = 0.5;
          if (Math.random() < dt * 0.3) e.strafe *= -1;
          e.healT -= dt;
          if (e.healT <= 0 && pal) {
            e.healT = 1.2;
            pal.hp = Math.min(pal.maxHp, pal.hp + 18 * questHpMul);
            pal.bar.scale.x = 0.9 * clamp(pal.hp / pal.maxHp, 0, 1);
            healBeam(e, pal);
            if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 30) sfx('heal');
          }
          break;
        }
      }
      if (dist > 7) { vx = nx * spd * 1.2; vz = nz * spd * 1.2; lean = 0.28; } // sprint in
      else if ((attackers >= 2 && dist < 7) || e.circleT > 0) { // wait for an opening: circle at sword's length
        e.circleT -= dt;
        const radial = dist > 4.8 ? 1 : dist < 3.6 ? -1 : 0;
        vx = (nx * radial * 0.7 + sx * e.strafe) * spd * 0.75; vz = (nz * radial * 0.7 + sz * e.strafe) * spd * 0.75;
        armX = -0.9 + Math.sin(t * 2 + e.phase) * 0.15; twist = 0.25 * e.strafe;
        if (Math.random() < dt * 0.35) e.strafe *= -1;
      } else if (dist > reach - 0.3) { // close in, weaving
        const weave = Math.sin(t * 1.7 + e.phase) * 0.45;
        vx = (nx + sx * weave) * spd; vz = (nz + sz * weave) * spd; lean = 0.15;
      }
      if (dist < reach && e.timer <= 0 && attackers < 2) {
        e.state = 'windup'; e.timer = cap ? 0.65 : e.arche === 'brute' ? 0.75 : e.arche === 'scout' ? 0.42 : 0.55;
        sfx('windup'); voice(e, 'attack');
      } else if (cap && dist > 5 && dist < 11 && e.leapCd <= 0) { e.state = 'crouch'; e.timer = 0.5; e.leapCd = 7 + Math.random() * 4; voice(e, 'taunt'); }
      else if (swung && dist < 3.8 && Math.random() < e.dodge) { e.state = 'dodge'; e.timer = 0.28; e.strafe = Math.random() < 0.5 ? 1 : -1; sfx('dodge'); }
      else if (e.circleT <= 0 && dist < 6 && dist > reach && Math.random() < dt * 0.25) e.circleT = 1 + Math.random() * 1.6;
      e.flair -= dt; // now and then, show off
      if (e.flair <= 0 && dist > 4) { e.flair = 5 + Math.random() * 7; e.flairT = 0.9; if (Math.random() < 0.6) voice(e, 'taunt'); }
      break;
    }
    case 'aim': { // marksman: the red line is the tell. It follows you until the last instant, then holds.
      armX = -0.42; offUp = 0.9; lean = 0.08; crouch = 0.25;
      if (e.timer > 0.14 || !e.aimAt) e.aimAt = { x: TP.x, z: TP.z };
      e.beam.visible = Math.sin(t * (e.timer < 0.5 ? 60 : 18)) > -0.6;
      e.beam.lookAt(e.aimAt.x, 1.3, e.aimAt.z);
      e.beam.scale.z = Math.hypot(e.aimAt.x - p.x, e.aimAt.z - p.z) / e.scale;
      if (e.timer <= 0) { snipe(e); e.beam.visible = false; e.state = 'chase'; e.timer = 2.2 + Math.random() * 1.2; }
      break;
    }
    case 'fuse': { // burner: flashing faster and faster
      crouch = 0.35; lean = 0.3; offUp = 1.6; armX = -2.4;
      const fk = 1 - e.timer / 0.85, on = Math.sin(t * 45) > 0 ? 1 : 0.35;
      e.mats.forEach((m) => m.emissive.setRGB(fk * on, fk * on * 0.3, 0));
      if (e.timer <= 0) detonate(e);
      break;
    }
    case 'windup': // weapon up, weight back: the tell
      lean = -0.3; twist = -0.45; armX = -2.2; offUp = 0.6; vx = -nx * 0.6; vz = -nz * 0.6;
      if (e.timer <= 0) { e.state = 'strike'; e.timer = 0.2; e.hit = false; }
      break;
    case 'strike': // lunge
      lean = 0.55; twist = 0.5; armX = -0.35; offUp = -0.5;
      if (dist > 1.5) { vx = nx * 5.5; vz = nz * 5.5; }
      if (!e.hit && e.timer < 0.12) { e.hit = true; if (dist < reach + 0.8) { if (e.sap) hurtAnchor(e.def.dmg); else if (e.tgt === MATE) hurtMate(e.def.dmg, p.x, p.z, e); else if (e.tgt) hurtAlly(e.tgt, e.def.dmg); else hurtPlayer(e.def.dmg, p.x, p.z, e); } }
      if (e.timer <= 0) {
        if (cap && !e.combo && Math.random() < 0.5) { e.combo = true; e.state = 'windup'; e.timer = 0.32; }
        else { e.combo = false; e.state = 'recover'; e.timer = e.role === 'bulwark' ? 1 : 0.45; } // a shield-bearer is slow to get its guard back
      }
      break;
    case 'recover':
      lean = 0.2; armX = -0.1;
      if (e.timer <= 0) { if (Math.random() < 0.5) { e.state = 'retreat'; e.timer = 0.4 + Math.random() * 0.3; } else { e.state = 'chase'; e.timer = 0.5; } }
      break;
    case 'retreat': // hop back out of reach
      vx = -nx * spd * 1.3; vz = -nz * spd * 1.3; armX = -0.9;
      if (e.timer <= 0) { e.state = 'chase'; e.timer = 0.3; e.circleT = Math.random() < 0.5 ? 1.2 : 0; }
      break;
    case 'dodge': // sidestep a swing
      vx = sx * e.strafe * 7.5; vz = sz * e.strafe * 7.5; lean = 0.2; twist = -0.5 * e.strafe; crouch = 0.3;
      if (e.timer <= 0) { e.state = 'chase'; e.timer = 0.15; }
      break;
    case 'stagger': // rocked by a hit
      lean = -0.5; armX = -1.3; offUp = 1; headPitch = -0.4; vx = -nx * 2.5; vz = -nz * 2.5;
      if (e.timer <= 0) { e.state = 'chase'; e.timer = 0.25; }
      break;
    case 'crouch': // captain coils for a leap
      crouch = 0.7; lean = 0.5; armX = -2.6;
      if (e.timer <= 0) { e.state = 'leap'; e.timer = 0.75; e.lx = p.x; e.lz = p.z; e.tx = TP.x - nx * 1.6; e.tz = TP.z - nz * 1.6; }
      break;
    case 'leap': {
      const k = clamp(1 - e.timer / 0.75, 0, 1);
      p.x = lerp(e.lx, e.tx, k); p.z = lerp(e.lz, e.tz, k); p.y = Math.sin(k * Math.PI) * 3;
      armX = -2.8; lean = 0.3; crouch = 0.3;
      if (e.timer <= 0) {
        p.y = 0; e.state = 'land'; e.timer = 0.6;
        burst(p.x, 0.2, p.z, 0xffd08a, 18); sfx('slam');
        camShake(clamp(1 - Math.hypot(P.pos.x - p.x, P.pos.z - p.z) / 14, 0, 0.6));
        if (nearMate(p.x, p.z, 3.4)) hurtMate(e.def.dmg * 1.2, p.x, p.z, e, true);
        if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < 3.4) hurtPlayer(e.def.dmg * 1.2, p.x, p.z, e, true);
      }
      break;
    }
    case 'flee': // objective done: the survivors run for the edge
      vx = -nx * spd * 1.7; vz = -nz * spd * 1.7; lean = 0.35;
      e.face = Math.atan2(-nx, -nz);
      gone = e.timer <= 0 || Math.hypot(p.x, p.z) > ISLAND_R - 1.5;
      break;
  }
  e.g.rotation.y = e.face;
  // Bodies have weight: they speed up and slow down, quicker for a lunge or a sidestep.
  const va = ease(e.state === 'strike' || e.state === 'dodge' ? 26 : 9, dt);
  e.vx = lerp(e.vx || 0, vx, va); e.vz = lerp(e.vz || 0, vz, va);
  p.x += e.vx * dt; p.z += e.vz * dt;
  if (e.flairT > 0) { e.flairT -= dt; armX = -2.5; armZ = Math.sin(e.flairT * 14) * 0.5; twist += Math.sin(e.flairT * 7) * 0.2; }
  if (e.rec > 0) { e.rec -= dt * 4.5; const rk = Math.max(0, e.rec); lean -= 0.4 * rk; headPitch -= 0.35 * rk; twist += 0.35 * rk * e.recSide; } // rocked by a hit

  poseSoldier(e, dt, t, e.vx, e.vz, armX, armZ, lean, twist, crouch, headPitch, offUp, da, dist);
  return gone;
}
// Shared by enemies and allies: legs, torso, arms and head follow what the body is doing.
function poseSoldier(e, dt, t, vx, vz, armX, armZ, lean, twist, crouch, headPitch, offUp, da, dist) {
  const p = e.g.position;
  // Stride length follows speed, and the cadence follows stride length, so feet do not slide over the ground.
  const sp = Math.hypot(vx, vz), air = e.state === 'leap' || e.state === 'drop', run = clamp(sp / 3.5, 0, 1);
  const fwd = vx * Math.sin(e.face) + vz * Math.cos(e.face) >= 0 ? 1 : -1;
  e.amp = lerp(e.amp || 0, air ? 0 : Math.sqrt(run), ease(9, dt));
  const A = e.amp;
  e.gait += dt * (Math.PI * sp) / (1.05 * Math.max(A, 0.3) * e.scale);
  const gs = Math.sin(e.gait), kl = ease(20, dt), ku = ease(11, dt), ka = ease(14, dt), kh = ease(8, dt);
  const idle = 1 - A, sway = Math.sin(t * 0.7 + e.phase);
  e.legs.forEach((l, n) => {
    const ph = e.gait + n * Math.PI, sn = Math.sin(ph), sw = Math.max(0, Math.cos(ph)); // sw: this foot is off the ground, coming through
    const hip = -sn * fwd * (0.4 + 0.32 * run) * A - crouch * 0.9;
    const knee = (sw * sw * (0.85 + 0.55 * run) + 0.1 + Math.max(0, -sn * fwd) * 0.18) * A + crouch * 1.6 + idle * 0.04;
    l.hip.rotation.x = lerp(l.hip.rotation.x, hip, kl);
    l.hip.rotation.z = lerp(l.hip.rotation.z, (n ? 1 : -1) * idle * 0.035, kl); // a slightly wider stance when standing
    l.knee.rotation.x = lerp(l.knee.rotation.x, knee, kl);
    if (l.ankle) l.ankle.rotation.x = lerp(l.ankle.rotation.x, clamp(-(hip + knee) * 0.75 + Math.max(0, -sn * fwd) * 0.35 * A, -0.7, 0.6), kl); // the foot stays near level and pushes off the toe
  });
  // The body sinks as the feet spread and rises over the standing leg.
  if (!air) p.y = (-0.05 * gs * gs * A - crouch * 0.2) * e.scale;
  // Upper body: breathing, a lean into the run, shoulders turning against the hips, weight shifting when stood still.
  e.upper.rotation.x = lerp(e.upper.rotation.x, lean + 0.1 * run * A * fwd + Math.sin(t * 2.2 + e.phase) * 0.022, ku);
  e.upper.rotation.y = lerp(e.upper.rotation.y, twist - gs * (0.1 + 0.08 * run) * A + sway * 0.05 * idle, ku);
  e.upper.rotation.z = lerp(e.upper.rotation.z, gs * 0.035 * A + sway * 0.025 * idle, ku);
  // Sword arm: the elbow folds as the arm is drawn back and snaps out as it comes down.
  e.arm.rotation.x = lerp(e.arm.rotation.x, armX - gs * 0.12 * A, ka);
  e.arm.rotation.z = lerp(e.arm.rotation.z, armZ, ka);
  const se = e.arm.userData.elbow, oe = e.offArm.userData.elbow;
  if (se) se.rotation.x = lerp(se.rotation.x, -0.3 - clamp(-armX - 0.4, 0, 2.6) * 0.3, ease(18, dt));
  // Off arm swings against its leg, bending more the faster the run.
  e.offArm.rotation.x = lerp(e.offArm.rotation.x, gs * (0.32 + 0.38 * run) * A * fwd - offUp + Math.sin(t * 1.1 + e.phase) * 0.03 * idle, ka);
  e.offArm.rotation.z = lerp(e.offArm.rotation.z, -0.08 - Math.abs(offUp) * 0.3 - idle * 0.04, ka);
  if (oe) oe.rotation.x = lerp(oe.rotation.x, -0.22 - 0.75 * run * A - Math.max(0, -gs * fwd) * 0.35 * A - Math.abs(offUp) * 0.5, ka);
  // The head keeps its eyes on you, and glances about when you are far off.
  e.head.rotation.y = lerp(e.head.rotation.y, clamp(da * 1.3 - e.upper.rotation.y + (dist > 9 ? Math.sin(t * 0.9 + e.phase) * 0.5 : 0), -1, 1), kh);
  e.head.rotation.x = lerp(e.head.rotation.x, headPitch - lean * 0.6 - 0.08 * run * A + Math.sin(t * 1.3 + e.phase) * 0.05, kh);
  e.head.rotation.z = lerp(e.head.rotation.z, -e.upper.rotation.z * 0.8, kh); // the head stays level while the shoulders roll
}
const boltGeo = sphere(0.1, 12, 8), boltGlowGeo = sphere(0.26, 14, 10), boltMat = hdr(0xff6a3a, 3.5), boltGlowMat = softGlow(0xff4a2a, 1.2, 2);
function updateEnemies(dt, t) {
  for (const e of enemies) if (e.mark) { e.mark.visible = !e.dead; e.mark.rotation.y = t * 2 + (e.phase || 0); }
  if (NET.guest) { updatePuppets(dt, t); return; }
  spawnTimer -= dt;
  if (spawnQueue.length && spawnTimer <= 0 && enemies.filter((e) => !e.dead && !e.amb).length < (M ? M.cap : 3)) { spawnEnemy(spawnQueue.shift()); spawnTimer = 1.4; }

  const attackers = enemies.filter((e) => !e.dead && (e.state === 'windup' || e.state === 'strike' || e.state === 'leap' || e.state === 'crouch') && !e.tgt).length;
  const attackersMate = MATE ? enemies.filter((e) => !e.dead && (e.state === 'windup' || e.state === 'strike' || e.state === 'leap' || e.state === 'crouch') && e.tgt === MATE).length : 0; // the same two-at-a-time rule for those on your friend
  const swung = swingEvent;
  swingEvent = false;
  voiceCd -= dt;
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i], p = e.g.position;
    if (e.kvx || e.kvz) { // knockback slides out and settles
      const kd = Math.exp(-9 * dt);
      p.x += e.kvx * dt; p.z += e.kvz * dt; e.kvx *= kd; e.kvz *= kd;
      if (Math.abs(e.kvx) + Math.abs(e.kvz) < 0.05) e.kvx = e.kvz = 0;
    }
    if (e.dead) { animateDeath(e, dt, i); continue; }
    if (e.flash > 0) { e.flash -= dt; const v = e.flash > 0 ? 0.22 : 0; e.mats.forEach((m) => m.emissive.setScalar(v)); }
    if (e.open > 0) e.open -= dt;
    if (e.stormT !== undefined) { e.stormT -= dt; if (e.stormT <= 0) { e.stormT = 4.5; stormRing(e); } }
    if (e.type === 'nest') { e.core.scale.setScalar(1 + Math.sin(t * 4) * 0.14); continue; }
    let T = P.pos;
    e.tgt = null;
    if (e.hate > 0) e.hate -= dt;
    if (e.sap && M && anchor.g.visible) T = ANCHOR_POS; // sappers go for the anchor
    else if (e.amb && e.type === 'raider' && !(e.hate > 0)) { // the island's own raiders fight whoever is nearest, your soldiers included
      let bd = Math.min(12, Math.hypot(P.pos.x - p.x, P.pos.z - p.z));
      for (const a of allies) { if (a.dead) continue; const d = Math.hypot(a.g.position.x - p.x, a.g.position.z - p.z); if (d < bd) { bd = d; e.tgt = a; T = a.g.position; } }
    }
    if (MATE && NET.host && T === P.pos) { // go for whoever is nearer, and stick with them rather than dithering
      const mp = MATE.g.position, dm = Math.hypot(mp.x - p.x, mp.z - p.z), dp = Math.hypot(P.pos.x - p.x, P.pos.z - p.z);
      e.onMate = dm + (e.onMate ? -3 : 3) < dp;
      if (e.onMate) { e.tgt = MATE; T = mp; }
    }
    const dx = T.x - p.x, dz = T.z - p.z, dist = Math.hypot(dx, dz) || 0.001, nx = dx / dist, nz = dz / dist;
    if (e.amb && e.state === 'chase' && dist > 26 && !(e.hate > 0)) e.state = 'idle'; // lost interest
    let da = Math.atan2(dx, dz) - e.face;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    const edt = e.stopT > 0 ? dt * 0.15 : dt; // a blade that lands holds them for an instant
    if (e.stopT > 0) e.stopT -= dt;
    const gone = e.type === 'drone' ? updateDrone(e, edt, t, dist, nx, nz, da) : updateSoldier(e, edt, t, dist, nx, nz, da, MATE && e.tgt === MATE ? attackersMate : attackers, swung);
    if (enemies[i] !== e) break; // the player was downed and the field was reset mid-update
    if (gone) { drop(e.g); enemies.splice(i, 1); continue; }
    if (e.state === 'flee' || e.state === 'drop' || e.state === 'leap') continue;
    // Keep enemies apart and on the island.
    for (let j = 0; j < i; j++) {
      if (enemies[j].type === 'nest') continue;
      const o = enemies[j].g.position, sx = p.x - o.x, sz = p.z - o.z, sd = Math.hypot(sx, sz) || 0.01;
      if (sd < 1.3) { const push = ((1.3 - sd) / 2) * Math.min(1, dt * 12); p.x += (sx / sd) * push; p.z += (sz / sd) * push; o.x -= (sx / sd) * push; o.z -= (sz / sd) * push; }
    }
    const rr = Math.hypot(p.x, p.z);
    if (rr > ISLAND_R - 1) { p.x *= (ISLAND_R - 1) / rr; p.z *= (ISLAND_R - 1) / rr; }
    if (e.type !== 'drone') avoid(p, e.strafe, dt);
  }

  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    if (!b) continue; // the player was downed by an earlier bolt this frame and the field was cleared
    const steps = b.dmg ? 4 : 1;
    let hit = false, mh = false;
    for (let k = 0; k < steps && !hit && !mh; k++) {
      b.m.position.addScaledVector(b.v, dt / steps);
      hit = Math.hypot(b.m.position.x - P.pos.x, b.m.position.z - P.pos.z) < 0.6 && Math.abs(b.m.position.y - 1.3) < 0.9;
      mh = !hit && nearMate(b.m.position.x, b.m.position.z, 0.6) && Math.abs(b.m.position.y - 1.3) < 0.9;
    }
    b.life -= dt;
    if (mh) { hurtMate(b.dmg || ENEMY.drone.dmg, b.m.position.x - b.v.x, b.m.position.z - b.v.z, b.owner, false, true); b.life = 0; }
    if (hit) hurtPlayer(b.dmg || ENEMY.drone.dmg, b.m.position.x - b.v.x, b.m.position.z - b.v.z, b.owner, false, true);
    if (hit || b.life <= 0 || b.m.position.y < 0) { scene.remove(b.m); bolts.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- combat
// One-hand play: lock on to the nearest enemy, face it, strike when in reach, guard when the thumb is lifted.
function oneHandAssist(dt) {
  let best = null, bd = wstat().melee ? 9 : 22;
  for (const e of enemies) {
    if (e.dead || e.state === 'flee') continue;
    const d = Math.hypot(e.g.position.x - P.pos.x, e.g.position.z - P.pos.z) - (e === lockTarget ? 2.5 : 0); // stick with the current target
    if (e.state === 'idle' && d > 11) continue; // leave loiterers alone until you walk up to them
    if (d < bd) { bd = d; best = e; }
  }
  lockTarget = best;
  if (!best) { P.pitch = lerp(P.pitch, 0, Math.min(1, dt * 4)); I.attack = I.block = false; return null; }
  const ex = best.g.position.x - P.pos.x, ez = best.g.position.z - P.pos.z, d = Math.hypot(ex, ez) || 0.01;
  let da = Math.atan2(-ex, -ez) - P.yaw;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  if (Math.abs(da) > 0.035) P.yaw += da * Math.min(1, dt * 3.5); // ease on to the target instead of snapping
  const ty = best.type === 'drone' ? best.g.position.y : best.g.position.y + best.def.cy * best.scale;
  P.pitch = lerp(P.pitch, clamp(Math.atan2(ty - 1.65, d), -0.9, 0.9), Math.min(1, dt * 3));
  const w = wstat(), aimed = Math.abs(da) < 0.3;
  I.attack = !!I.touching && aimed && (w.melee ? d - best.def.r < w.range - 0.2 : d < 42);
  I.block = !I.touching && !!w.guard && d < 9;
  best.bar.visible = true;
  return best;
}
const shots = [], blasts = [];
function tryAttack() {
  const w = wstat();
  if (w.bow || P.cd > 0) return; // the bow is handled by the draw logic in updatePlayer
  if (w.gun) { P.cd = w.cd * cdMul(); fireGun(); }
  else if (w.melee) {
    if (P.blocking) return;
    P.cd = w.cd * cdMul(); P.swingDur = w.swing; P.swingT = 0; P.swingDir *= -1; P.hitDone = false; swingEvent = true;
    sfx(VM.weapon === 'fangs' ? 'quick' : 'swing', { dir: P.swingDir });
    camKick(0, P.swingDir * 0.45);
    { // step into the swing when someone is just out of reach
      const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
      for (const e of enemies) {
        if (e.dead || e.type === 'drone') continue;
        const dx = e.g.position.x - P.pos.x, dz = e.g.position.z - P.pos.z, d = Math.hypot(dx, dz) || 0.01;
        if (d > 1.9 && d - e.def.r < w.range + 1.2 && (fx * dx + fz * dz) / d > 0.7) { P.kx = (P.kx || 0) + fx * 3; P.kz = (P.kz || 0) + fz * 3; break; }
      }
    }
    if (perk('arcblade', 4) && ++P.swingN % 3 === 0) launchWave();
  } else if (!P.blocking) {
    P.cd = w.cd * cdMul();
    launch(w.cast ? 'orb' : 'shell', 1);
    if (w.cast && perk('staff', 4)) { launch('orb', 1, { off: 0.16, mul: 0.5, quiet: true }); launch('orb', 1, { off: -0.16, mul: 0.5, quiet: true }); }
  }
}
function meleeHit() {
  const w = wstat(), fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  if (!w.melee) return;
  let any = false;
  for (const e of enemies) {
    if (e.dead) continue;
    const dx = e.g.position.x - P.pos.x, dz = e.g.position.z - P.pos.z, d = Math.hypot(dx, dz) || 0.01;
    if (d - e.def.r > w.range) continue;
    if ((fx * dx + fz * dz) / d < 0.5 && d > 1.2) continue;
    const back = perk('fangs', 2) && e.type !== 'drone' && e.type !== 'nest' && (Math.sin(e.face) * dx + Math.cos(e.face) * dz) / d > 0.25;
    if (back) burst(e.g.position.x, e.def.cy, e.g.position.z, 0xffe08a, 6);
    playerHit(e, w.dmg * damageMul() * (back ? 1.6 : 1), dx / d, dz / d);
    e.stopT = 0.07;
    any = true;
  }
  if (any) { sfx('bladeHit'); P.bite = w.swing * 0.12; camKick(-0.3, -P.swingDir * 0.25); camShake(0.12); }
}
const eCentre = (e, out) => out.set(e.g.position.x, e.type === 'drone' ? e.g.position.y : e.g.position.y + e.def.cy * e.scale, e.g.position.z);
const eRadius = (e) => (e.type === 'drone' ? 0.6 : e.type === 'nest' ? 1.15 : 0.95 * e.scale);
// First enemy along a ray from the camera. Returns { e, t }.
function rayEnemy(dir, skip) {
  const o = camera.position;
  let best = null, bestT = 70;
  for (const e of enemies) {
    if (e.dead || e === skip) continue;
    eCentre(e, tmpV2).sub(o);
    const tc = tmpV2.dot(dir);
    if (tc < 0 || tc > bestT) continue;
    const rad = eRadius(e);
    if (tmpV2.lengthSq() - tc * tc < rad * rad) { best = e; bestT = tc; }
  }
  return { e: best, t: bestT };
}
// target (optional): aim at this enemy instead of along the crosshair. mul: damage multiplier.
function fireGun(target, mul = 1) {
  const gun = VM.guns[P.gunSide ^= 1], w = wstat();
  gun.recoil = 1;
  camKick(0.16, (P.gunSide ? 1 : -1) * 0.1);
  sfx('shot', { side: P.gunSide });
  if (target) eCentre(target, tmpV).sub(camera.position).normalize(); else camera.getWorldDirection(tmpV);
  const dir = tmpV.clone(), hit = rayEnemy(dir);
  const charged = perk('pistols', 4) && ++P.shotN % 6 === 0; // Overcharge
  const end = new THREE.Vector3().copy(camera.position).addScaledVector(dir, hit.t);
  const start = gun.muzzle.getWorldPosition(new THREE.Vector3());
  const tw = charged ? 0.045 : 0.014;
  const tr = mesh(new THREE.BoxGeometry(tw, tw, 1), hdr(S.color, 5), 0, 0, 0, scene);
  tr.position.copy(start).lerp(end, 0.5);
  tr.lookAt(end);
  tr.scale.z = start.distanceTo(end);
  tracers.push({ m: tr, life: charged ? 0.14 : 0.07 });
  netEv('tr', r2(start.x), r2(start.y), r2(start.z), r2(end.x), r2(end.y), r2(end.z), charged ? 1 : 0);
  if (!hit.e) return;
  playerHit(hit.e, w.dmg * mul * (charged ? 3 : 1) * damageMul(), dir.x, dir.z);
  sfx('shotHit');
  if (perk('pistols', 2)) { const h2 = rayEnemy(dir, hit.e); if (h2.e) playerHit(h2.e, w.dmg * mul * 0.6 * damageMul(), dir.x, dir.z); } // Piercing Rounds
  if (charged) explode(end, { aoe: 2.5, dmg: w.dmg * 2, seen: new Set([hit.e]) });
}
// Storm orbs, cannon shells and arrows are real projectiles: they fly, can miss, and the first two burst.
const UP = new THREE.Vector3(0, 1, 0);
// x (optional): off = turn the shot this many radians, mul = damage multiplier, quiet = no sound.
function launch(kind, power, x = {}) {
  const w = wstat(), mul = x.mul || 1;
  VM.st.kick = 1;
  if (!x.quiet) camKick(kind === 'shell' ? 0.9 : kind === 'arrow' ? 0.35 * power : 0.4);
  camera.getWorldDirection(tmpV);
  const hit = rayEnemy(tmpV);
  const aim = new THREE.Vector3().copy(camera.position).addScaledVector(tmpV, hit.e ? hit.t : 40);
  const start = VM.muzzle.getWorldPosition(new THREE.Vector3());
  const dir = aim.sub(start).normalize();
  if (x.off) dir.applyAxisAngle(UP, x.off);
  let m, speed, o;
  if (kind === 'orb') {
    m = mesh(sphere(0.14, 16, 12), hdr(S.color, 3), 0, 0, 0, scene);
    mesh(sphere(0.4, 18, 12), softGlow(S.color, 1.3, 2), 0, 0, 0, m);
    speed = 24; o = { dmg: w.dmg * mul, aoe: w.aoe * (perk('staff', 2) ? 1.4 : 1) };
    if (!x.quiet) sfx('cast');
  } else if (kind === 'shell') {
    m = mesh(sphere(0.11, 14, 10), hdr(S.color, 4), 0, 0, 0, scene);
    mesh(sphere(0.45, 18, 12), softGlow(S.color, 1.5, 2), 0, 0, 0, m);
    speed = 62; o = { dmg: w.dmg * mul, aoe: w.aoe * (perk('cannon', 2) ? 1.35 : 1), big: true, stun: perk('cannon', 4) };
    sfx('cannon');
  } else {
    m = mesh(new THREE.CapsuleGeometry(0.012, 0.6, 4, 8), hdr(S.color, 3.5), 0, 0, 0, scene);
    mesh(new THREE.CapsuleGeometry(0.05, 0.6, 4, 10), softGlow(S.color, 1.1, 1.8), 0, 0, 0, m);
    speed = 28 + 50 * power; o = { dmg: w.dmg * mul * (0.22 + 0.78 * power * power), pierce: true, grav: 5 };
    if (!x.quiet) sfx('bowLoose', { power });
  }
  m.position.copy(start);
  shots.push(Object.assign({ m, v: dir.multiplyScalar(speed), life: 3, seen: new Set(), kind }, o));
  netEv('shot', kind, r2(start.x), r2(start.y), r2(start.z), r2(dir.x), r2(dir.y), r2(dir.z), o.aoe || 0);
}
function explode(pos, s) {
  camShake(clamp(0.55 * (1 - Math.hypot(pos.x - P.pos.x, pos.z - P.pos.z) / 14), 0, 0.55));
  for (const e of enemies.slice()) {
    if (e.dead || s.seen.has(e)) continue;
    const d = eCentre(e, tmpV2).distanceTo(pos) - eRadius(e);
    if (d < s.aoe && s.stun) stagger(e, 1); // Concussion
    if (d < s.aoe) playerHit(e, s.dmg * 0.6 * damageMul() * (1 - 0.5 * Math.max(0, d) / s.aoe), (e.g.position.x - pos.x) / (d + 1), (e.g.position.z - pos.z) / (d + 1));
  }
  const b = mesh(sphere(1, 24, 16), softGlow(S.color, 2.2, 1.6), pos.x, pos.y, pos.z, scene);
  b.scale.setScalar(0.3);
  blasts.push({ m: b, life: 0.4, r: s.aoe });
  burst(pos.x, pos.y, pos.z, S.color, s.big ? 22 : 14);
  sfx('boom', { big: s.big });
}
const prevP = new THREE.Vector3(), segV = new THREE.Vector3(), cV = new THREE.Vector3();
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i], p = s.m.position;
    prevP.copy(p);
    if (s.grav) s.v.y -= s.grav * dt;
    p.addScaledVector(s.v, dt);
    s.life -= dt;
    if (s.kind === 'arrow') s.m.quaternion.setFromUnitVectors(UP, segV.copy(s.v).normalize());
    if (s.kind === 'glaive') { // the thrown blade spins out, turns, and comes home
      s.m.rotation.y += dt * 28;
      if (p.y < 0.7) { p.y = 0.7; s.v.y = 0; }
      s.back -= dt;
      if (s.back <= 0) {
        if (!s.turned) { s.turned = true; if (s.ret) s.seen.clear(); }
        cV.set(P.pos.x - p.x, 1.25 - p.y, P.pos.z - p.z);
        const home = cV.length();
        if (home < 1.3) s.life = 0; else s.v.copy(cV).multiplyScalar(32 / home);
      }
    }
    let done = s.life <= 0;
    segV.copy(p).sub(prevP);
    const segLen = segV.length() || 0.001;
    segV.divideScalar(segLen);
    for (const e of enemies) {
      if (e.dead || s.seen.has(e)) continue;
      eCentre(e, cV).sub(prevP);
      const dot = cV.dot(segV), along = clamp(dot, 0, segLen), rad = eRadius(e) + 0.1 + (s.rad || 0);
      if (cV.lengthSq() - 2 * along * dot + along * along > rad * rad) continue; // closest point on this frame's path
      s.seen.add(e);
      if (!s.ghost) playerHit(e, s.dmg * damageMul(), segV.x, segV.z);
      if (s.pierce) sfx(s.kind === 'arrow' ? 'arrowHit' : 'bladeHit'); else { done = true; break; }
    }
    if (p.y < 0.08 && Math.hypot(p.x, p.z) < ISLAND_R + 2) { p.y = 0.08; done = true; }
    if (done) {
      if (s.aoe) { if (s.ghost) boomFx(p, s); else explode(p, s); }
      scene.remove(s.m);
      shots.splice(i, 1);
    }
  }
  for (let i = blasts.length - 1; i >= 0; i--) {
    const b = blasts[i];
    b.life -= dt;
    const k = 1 - Math.max(0, b.life) / 0.4;
    b.m.scale.setScalar(0.3 + b.r * k);
    b.m.material.setOpacity(2.2 * (1 - k) * (1 - k));
    if (b.life <= 0) { scene.remove(b.m); blasts.splice(i, 1); }
  }
}
// ---------------------------------------------------------------- weapon abilities (forge levels 5, 10, 15, 20)
// P.seq runs a short timed sequence (a flurry of hits, a barrage of shells): fn(i) is called n times.
function runSeq(n, every, first, fn) { P.seq = { n, every, t: first, i: 0, fn }; }
function frontEnemies(range, minDot) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), list = [];
  for (const e of enemies) {
    if (e.dead || e.state === 'flee') continue;
    const dx = e.g.position.x - P.pos.x, dz = e.g.position.z - P.pos.z, d = Math.hypot(dx, dz) || 0.01;
    if (d - e.def.r > range || (fx * dx + fz * dz) / d < minDot) continue;
    list.push({ e, d });
  }
  return list.sort((a, b) => a.d - b.d).map((o) => o.e);
}
function puff(x, y, z, r) {
  const b = mesh(sphere(1, 24, 16), softGlow(S.color, 2.2, 1.6), x, y, z, scene);
  b.scale.setScalar(0.3);
  blasts.push({ m: b, life: 0.4, r });
}
function skyBolt(e) {
  const B = eCentre(e, new THREE.Vector3());
  const tr = mesh(new THREE.BoxGeometry(0.09, 0.09, 1), hdr(S.color, 6), B.x, B.y + 8, B.z, scene);
  tr.rotation.x = Math.PI / 2;
  tr.scale.z = 16;
  tracers.push({ m: tr, life: 0.16 });
}
function launchWave() { // Stormcut: a flat wave of force along the swing
  camera.getWorldDirection(tmpV);
  const m = mesh(new THREE.BoxGeometry(1.9, 0.05, 0.16), hdr(S.color, 4), 0, 0, 0, scene);
  m.position.copy(camera.position).addScaledVector(tmpV, 1.2).y -= 0.3;
  m.lookAt(tmpV2.copy(m.position).add(tmpV));
  shots.push({ m, v: tmpV.clone().multiplyScalar(30), life: 0.5, seen: new Set(), kind: 'wave', dmg: wstat().dmg * 0.6, pierce: true, rad: 0.8 });
}
function useSkill() {
  if (state !== 'play' || !VM) return;
  const id = VM.weapon, sk = SKILLS[id], T = tierOf(S.level), w = wstat(), up = T >= 3;
  if (T < 1) { toast(sk.tiers[0].name + ' unlocks at forge level 5.'); return; }
  if (P.skillCd > 0 || P.seq) return;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), dm = damageMul();
  if (id === 'arcblade') {
    camera.getWorldDirection(tmpV);
    const m = new THREE.Group();
    mesh(new THREE.BoxGeometry(1.7, 0.03, 0.09), hdr(S.color, 4), 0, 0, 0, m);
    mesh(sphere(0.9, 16, 10), softGlow(S.color, 0.9, 2), 0, 0, 0, m).scale.y = 0.12;
    scene.add(m);
    m.position.copy(camera.position).addScaledVector(tmpV, 1).y -= 0.35;
    shots.push({ m, v: tmpV.clone().multiplyScalar(30), life: 3, seen: new Set(), kind: 'glaive', dmg: w.dmg * (up ? 2.5 : 1.8), pierce: true, back: 0.5, ret: up, rad: 0.7 });
    sfx('swing', { dir: 1 });
  } else if (id === 'shield') {
    P.dvx = fx * 22; P.dvz = fz * 22; P.dashT = 0.2; P.iframe = 0.4; P.dodged = true;
    runSeq(1, 0, 0.17, () => {
      const hold = up ? 2 : 1.2;
      for (const e of frontEnemies(up ? 4.8 : 3.4, 0.1)) { stagger(e, hold); e.open = Math.max(e.open || 0, hold); playerHit(e, w.dmg * (up ? 2.4 : 1.6) * dm, fx, fz); }
      puff(P.pos.x + fx * 1.5, 1.2, P.pos.z + fz * 1.5, up ? 4.8 : 3.4);
      sfx('slam');
    });
  } else if (id === 'fangs') {
    let tgt = touchMode && oneHand && lockTarget && !lockTarget.dead ? lockTarget : frontEnemies(11, 0.5)[0];
    if (tgt && Math.hypot(tgt.g.position.x - P.pos.x, tgt.g.position.z - P.pos.z) > 12) tgt = null;
    if (!tgt) { toast('No enemy in reach.'); return; }
    const ex = tgt.g.position.x - P.pos.x, ez = tgt.g.position.z - P.pos.z, d = Math.hypot(ex, ez) || 0.01, stop = tgt.def.r + 1.3;
    if (d > stop) { P.pos.x += (ex / d) * (d - stop); P.pos.z += (ez / d) * (d - stop); }
    P.yaw = Math.atan2(-ex, -ez);
    P.iframe = 0.75; P.dodged = true;
    const n = up ? 8 : 5;
    runSeq(n, 0.08, 0.05, (i) => {
      P.swingDur = 0.16; P.swingT = 0; P.swingDir *= -1; P.hitDone = true;
      sfx('quick', { dir: P.swingDir });
      if (tgt.dead) return;
      if (up && i === n - 1) stagger(tgt, 1.2);
      playerHit(tgt, w.dmg * 0.7 * dm, ex / d, ez / d);
    });
  } else if (id === 'pistols') {
    runSeq(up ? 14 : 8, 0.07, 0, (i) => { const c = frontEnemies(34, 0.3).slice(0, 4); fireGun(c.length ? c[i % c.length] : null, 1.3); });
  } else if (id === 'staff') {
    runSeq(up ? 2 : 1, 0.55, 0, () => {
      for (const e of enemies.slice()) {
        if (e.dead || e.state === 'flee' || Math.hypot(e.g.position.x - P.pos.x, e.g.position.z - P.pos.z) > 14) continue;
        skyBolt(e);
        stagger(e, up ? 1.2 : 0.6);
        playerHit(e, w.dmg * 1.5 * dm, 0, 0);
      }
      puff(P.pos.x, 1.2, P.pos.z, 7);
      sfx('thunder');
    });
  } else if (id === 'bow') {
    camera.getWorldDirection(tmpV);
    const hit = rayEnemy(tmpV), tt = tmpV.y < -0.06 ? Math.min(30, camera.position.y / -tmpV.y) : 14;
    const cx = hit.e ? hit.e.g.position.x : camera.position.x + tmpV.x * tt, cz = hit.e ? hit.e.g.position.z : camera.position.z + tmpV.z * tt;
    const rad = up ? 5 : 3.6;
    sfx('bowPull');
    runSeq(up ? 18 : 10, 0.07, 0.2, (i) => {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * rad;
      const m = mesh(new THREE.CapsuleGeometry(0.012, 0.6, 4, 8), hdr(S.color, 3.5), cx + Math.cos(a) * r, 16, cz + Math.sin(a) * r, scene);
      mesh(new THREE.CapsuleGeometry(0.05, 0.6, 4, 10), softGlow(S.color, 1.1, 1.8), 0, 0, 0, m);
      shots.push({ m, v: new THREE.Vector3(0, -46, 0), life: 1, seen: new Set(), kind: 'arrow', dmg: w.dmg * 0.4, aoe: 1.9 });
      if (i % 3 === 0) sfx('bowLoose', { power: 0.5 });
    });
  } else if (id === 'cannon') {
    runSeq(up ? 5 : 3, 0.2, 0, () => launch('shell', 1));
  }
  P.skillCd = sk.cd * (1 - modStat('skill'));
  sfx('skill');
  popup(sk.tiers[up ? 2 : 0].name);
}
let skillKey = '';
function skillHud() {
  const T = tierOf(S.level), sk = SKILLS[VM.weapon], cd = Math.ceil(Math.max(0, P.skillCd)), key = VM.weapon + T + ':' + cd;
  if (key === skillKey) return;
  skillKey = key;
  $('skill').hidden = T < 1; $('btnSkill').hidden = T < 1;
  if (T < 1) return;
  const name = sk.tiers[T >= 3 ? 2 : 0].name;
  $('skill').textContent = cd ? name + ' ' + cd + 's' : '[F] ' + name;
  $('skill').classList.toggle('cd', cd > 0);
  $('btnSkill').textContent = cd ? cd + 's' : 'Skill';
  $('btnSkill').classList.toggle('wait', cd > 0);
}

function swapWeapon() {
  if (state !== 'play' || S.owned.length < 2) { if (state === 'play') toast('You only own one weapon. Buy more at the forge.'); return; }
  S.equipped = S.owned[(S.owned.indexOf(S.equipped) + 1) % S.owned.length];
  { const ms = mstat(); if (ms) ms.swapped = true; }
  save();
  P.swingT = -1;
  buildViewmodel();
  toast(WEAPONS.find((w) => w.id === S.equipped).name + ' (forge level ' + S.level + ')');
  drawSound();
}

// ---------------------------------------------------------------- loot: mods
const loot = [];
const slotCount = () => clamp(Math.floor(S.level / 5), 0, 4); // one trinket slot per five forge levels
function wornMods() {
  const list = [];
  if (!S || !S.mods) return list;
  for (let i = 0; i < slotCount(); i++) { const m = S.slots[i] && S.mods.find((x) => x.id === S.slots[i]); if (m) list.push(m); }
  return list;
}
function modStat(k) { let v = 0; for (const m of wornMods()) v += m.st[k] || 0; for (const p of wornGear()) v += p.st[k] || 0; return v; }
// ---- gear: one armour piece per body slot
function wornGear() {
  const list = [];
  if (!S || !S.gear) return list;
  for (const k in GEAR_SLOTS) { const p = S.worn[k] && S.gear.find((x) => x.id === S.worn[k]); if (p) list.push(p); }
  return list;
}
// What is worn, as { slot: rarity }: all the models need to dress a figure.
function gearLook() { const o = {}; if (S && S.gear) for (const p of wornGear()) o[p.slot] = p.r; return o; }
function cleanLook(o) { const out = {}; for (const k in GEAR_SLOTS) if (o && Number.isInteger(o[k]) && o[k] >= 0 && o[k] <= 2) out[k] = o[k]; return out; }
// Gear went on or came off: the first-person arms and the partner's view of you follow.
let vmDirty = false; // new bracers wait until your hands are free, so a swing or ability in progress is not cut short
function gearChanged(slot) { if (slot === 'arms') { if (state === 'play' && (P.seq || P.swingT >= 0 || P.draw > 0)) vmDirty = true; else buildViewmodel(); } if (NET.on) netEv('look', gearLook()); }
// A small turning figure of your own character in the Gear tab, drawn with the game's renderer into a side buffer and copied to a 2D canvas.
const PV = { W: 200, H: 300, scene: null, cam: null, rt: null, model: null, key: '', buf: null, t: 1, lut: null, col: new THREE.Color() };
function drawPreview(dt) {
  const cv = $('gearView');
  if (!cv) return;
  PV.t += dt;
  if (PV.t < 0.07 && PV.cv === cv) return; // about fourteen frames a second is plenty
  PV.t = 0; PV.cv = cv;
  if (!PV.scene) {
    PV.scene = new THREE.Scene();
    PV.scene.add(new THREE.HemisphereLight(0xe6edff, 0x4a4038, 2.2));
    const sun = new THREE.DirectionalLight(0xfff2e0, 3);
    sun.position.set(2.5, 3.5, 4);
    PV.scene.add(sun);
    PV.cam = new THREE.PerspectiveCamera(28, PV.W / PV.H, 0.1, 20);
    PV.cam.position.set(0, 1.08, 4.05);
    PV.cam.lookAt(0, 1.0, 0);
    PV.rt = new THREE.WebGLRenderTarget(PV.W, PV.H);
    PV.buf = new Uint8Array(PV.W * PV.H * 4);
    PV.lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) { const c = i / 255; PV.lut[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); } // the buffer is linear light; screens want sRGB
  }
  const key = S.legion + S.color + JSON.stringify(gearLook());
  if (PV.key !== key) {
    if (PV.model) { PV.scene.remove(PV.model.g); freeModel(PV.model.g); }
    PV.model = buildEnemy('raider', LEGIONS[S.legion].color, 'trooper', null, gearLook(), S.color);
    PV.scene.add(PV.model.g);
    PV.key = key;
  }
  PV.model.g.rotation.y = performance.now() * 0.0007;
  const r = gfx.renderer, old = r.getRenderTarget(), oa = r.getClearAlpha();
  r.getClearColor(PV.col);
  r.setRenderTarget(PV.rt);
  r.setClearColor(0x000000, 0);
  r.clear();
  r.render(PV.scene, PV.cam);
  r.readRenderTargetPixels(PV.rt, 0, 0, PV.W, PV.H, PV.buf);
  r.setRenderTarget(old);
  r.setClearColor(PV.col, oa);
  const c2 = cv.getContext('2d'), img = c2.createImageData(PV.W, PV.H), d = img.data, b = PV.buf, L = PV.lut;
  for (let y = 0; y < PV.H; y++) { // the buffer is bottom-up
    let si = (PV.H - 1 - y) * PV.W * 4, di = y * PV.W * 4;
    for (let x = 0; x < PV.W; x++, si += 4, di += 4) { d[di] = L[b[si]]; d[di + 1] = L[b[si + 1]]; d[di + 2] = L[b[si + 2]]; d[di + 3] = b[si + 3]; }
  }
  c2.putImageData(img, 0, 0);
}
const gearArmour = () => wornGear().reduce((n, p) => n + p.armour, 0);
const armourCut = () => 1 - ARMOUR_K / (ARMOUR_K + gearArmour()); // share of each blow the armour stops
// slot and rarity are rolled unless given (the forge names both when it crafts a piece).
function rollGear(minR = 0, slot = pickOf(Object.keys(GEAR_SLOTS)), rarity = -1) {
  const x = Math.random();
  let r = x < 0.04 ? 2 : x < 0.28 ? 1 : 0;
  if (minR >= 1) r = Math.random() < 0.2 ? 2 : 1;
  if (rarity >= 0) r = rarity;
  const d = GEAR_SLOTS[slot], st = {};
  const stat = (k) => { const q = MOD_STATS[k], v = (q.min + Math.random() * (q.max - q.min)) * RARITY[r].mul; st[k] = q.flat ? Math.round(v) : Math.round(v * 100) / 100; };
  if (r >= 1) stat(d.stat);
  if (r === 2) stat(pickOf(Object.keys(MOD_STATS).filter((k) => k !== d.stat)));
  S.modN = (S.modN || 0) + 1;
  return { id: S.modN, slot, r, name: pickOf(r === 2 ? GEAR_LEGEND : RARITY[r].adj) + ' ' + pickOf(d.nouns), armour: Math.round(d.armour * RARITY[r].mul * (0.85 + Math.random() * 0.3)), st };
}
const rollLoot = (minR) => (Math.random() < 0.45 ? rollGear(minR) : rollMod(minR)); // a drop is a trinket or a piece of gear
// ---- companion: one pet that follows you and fights. It cannot be hurt; enemies ignore it.
let PET = null;
function dropPet() { if (PET) { scene.remove(PET.g); PET = null; } }
function spawnPet() {
  dropPet();
  if (!S || !COMPANIONS[S.pet]) return;
  const m = buildCompanion(S.pet, LEGIONS[S.legion].color);
  m.g.position.set(P.pos.x + Math.cos(P.yaw) * 1.2, 0, P.pos.z - Math.sin(P.yaw) * 1.2);
  scene.add(m.g);
  PET = Object.assign(m, { cd: 1, gait: 0, face: P.yaw + Math.PI, vx: 0, vz: 0, tgt: null, bite: 0, seek: 0, grow: 0, hits: 0, sk1: 2, sk2: 4, pounce: false });
}
let bloomAt = 0;
// A bolt drawn between two points, shown to the partner as well.
function petBolt(ax, ay, az, bx, by, bz, col) {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), tr = mesh(new THREE.BoxGeometry(0.03, 0.03, 1), hdr(col, 5), 0, 0, 0, scene);
  tr.position.copy(A).lerp(B, 0.5); tr.lookAt(B); tr.scale.z = Math.min(40, A.distanceTo(B));
  tracers.push({ m: tr, life: 0.12 });
  sfx('bolt');
  if (NET.on) netEv('pfx', 1, r2(ax), r2(ay), r2(az), r2(bx), r2(by), r2(bz));
}
// A blast around a point: hurts and staggers what it reaches, shown to the partner as well.
function petBlast(x, z, r, dmg, time) {
  shockwave(x, z, r, dmg, time);
  if (NET.on) netEv('pfx', 4, r2(x), 0, r2(z), r2(x), r, r2(z));
}
function petUi() { const has = !!(S && S.pet); $('btnPet').hidden = !has; $('btnPet').classList.toggle('on', has && !!S.petOut); }
function togglePet() {
  if (state !== 'play') return;
  if (!S.pet) { toast('No companion yet. Craft one in the Armoury.'); return; }
  S.petOut = !S.petOut;
  if (S.petOut) { spawnPet(); sfx('boon'); burst(PET.g.position.x, 0.6, PET.g.position.z, LEGIONS[S.legion].color, 12); toast(COMPANIONS[S.pet].name + ' summoned.'); }
  else { if (PET) burst(PET.g.position.x, 0.6, PET.g.position.z, LEGIONS[S.legion].color, 8); dropPet(); sfx('ui'); toast(COMPANIONS[S.pet].name + ' sent away.'); }
  petUi();
  save();
}
function petAction(act, id) {
  const d = COMPANIONS[id];
  if (!d) return;
  if (act === 'craft') {
    if (S.pets.includes(id) || !canCraft(d)) return;
    S.bucks -= d.price;
    for (const k in d.mats) S.mats[k] -= d.mats[k];
    S.pets.push(id);
    S.pet = id; S.petOut = true;
    sfx('craft');
    toast(d.name + ' joins you. ' + (touchMode ? 'Tap Pet' : 'Press C') + ' to summon it or send it away.', 6000);
  } else if (act === 'equip' && S.pets.includes(id)) { S.pet = id; sfx('upgrade'); }
  else if (act === 'rest' && S.pet === id) { S.pet = null; S.petOut = false; sfx('ui'); }
  dropPet();
  petUi();
}
function petsHtml() {
  return Object.keys(COMPANIONS).map((id) => {
    const d = COMPANIONS[id], own = S.pets.includes(id), on = S.pet === id;
    const btn = on ? '<button class="btn small" data-pet="rest" data-id="' + id + '">Rest</button>'
      : own ? '<button class="btn small primary" data-pet="equip" data-id="' + id + '">Choose</button>'
      : '<button class="btn small primary" data-pet="craft" data-id="' + id + '"' + (canCraft(d) ? '' : ' disabled') + '>Craft</button>';
    return '<div class="wrow"><div><span class="mhead"><b>' + d.name + '</b><em>' + d.kind + '</em>' + (own ? '<em>Lv ' + petLv(id) + '</em>' : '') + (on ? '<em class="r2">With you</em>' : '') + '</span><small>' + d.text + '</small><ul class="mstats">' + d.skills.map((k) => '<li class="' + (own && petLv(id) >= k.lv ? '' : 'off') + '"><i>Lv ' + k.lv + '</i> <b>' + k.name + '</b> ' + k.text + '</li>').join('') + '</ul>' + (own ? '' : needHtml(d)) + '</div>' + btn + '</div>';
  }).join('');
}
function updatePet(dt, t) {
  const pt = PET;
  if (!pt) return;
  const d = COMPANIONS[pt.id], p = pt.g.position, col = LEGIONS[S.legion].color;
  pt.cd -= dt; pt.seek -= dt;
  pt.bite = Math.max(0, pt.bite - dt * 4);
  pt.grow = Math.min(1, pt.grow + dt * 4);
  pt.g.scale.setScalar(pt.grow);
  // Pick a fight near the player, and drop it if it strays too far.
  if (pt.tgt && (pt.tgt.dead || !enemies.includes(pt.tgt) || Math.hypot(pt.tgt.g.position.x - P.pos.x, pt.tgt.g.position.z - P.pos.z) > d.leash || (d.ranged && Math.hypot(pt.tgt.g.position.x - p.x, pt.tgt.g.position.z - p.z) > d.range))) pt.tgt = null; // gone from the field, too far from you, or out of its reach
  if (!pt.tgt && pt.seek <= 0) {
    pt.seek = 0.4;
    let bd = d.leash - 2;
    for (const e of enemies) { if (e.dead) continue; if (d.ranged && Math.hypot(e.g.position.x - p.x, e.g.position.z - p.z) > d.range - 0.5) continue; const q = Math.hypot(e.g.position.x - P.pos.x, e.g.position.z - P.pos.z); if (q < bd) { bd = q; pt.tgt = e; } }
  }
  const tg = pt.tgt;
  // Where it wants to stand: on its target if it fights up close, otherwise at its place beside you.
  let gx, gz, stop;
  if (tg && !d.ranged) { gx = tg.g.position.x; gz = tg.g.position.z; stop = d.range * 0.75; }
  else { gx = P.pos.x + Math.cos(P.yaw) * d.side + Math.sin(P.yaw) * d.back; gz = P.pos.z - Math.sin(P.yaw) * d.side + Math.cos(P.yaw) * d.back; stop = 0.35; }
  const far = Math.hypot(P.pos.x - p.x, P.pos.z - p.z);
  if (far > 30) { p.x = gx; p.z = gz; } // left far behind: it catches up at once
  const dx = gx - p.x, dz = gz - p.z, dist = Math.hypot(dx, dz) || 0.001;
  const want = dist > stop ? Math.min(d.speed * (far > 7 && !tg ? 1.7 : 1), (dist - stop) * 6) : 0, k = ease(8, dt);
  pt.vx = lerp(pt.vx, (dx / dist) * want, k); pt.vz = lerp(pt.vz, (dz / dist) * want, k);
  p.x += pt.vx * dt; p.z += pt.vz * dt;
  const sp = Math.hypot(pt.vx, pt.vz);
  const fx = tg ? tg.g.position.x - p.x : pt.vx, fz = tg ? tg.g.position.z - p.z : pt.vz;
  if (Math.hypot(fx, fz) > 0.25) { let df = Math.atan2(fx, fz) - pt.face; df = Math.atan2(Math.sin(df), Math.cos(df)); pt.face += df * ease(10, dt); }
  pt.g.rotation.y = pt.face;
  const lv = petLv(pt.id), base = d.dmg * (1 + 0.1 * (lv - 1)) * damageMul();
  pt.sk1 -= dt; pt.sk2 -= dt;
  if (tg && state === 'play') {
    const ex = tg.g.position.x, ez = tg.g.position.z, ed = Math.hypot(ex - p.x, ez - p.z) || 0.001;
    if (pt.id === 'hound') {
      if (lv >= 5 && pt.sk1 <= 0 && ed > 3 && ed < 10) { // Pounce: a leap onto the target, and the bite that follows lands twice as hard
        pt.sk1 = 6; pt.pounce = true; pt.cd = 0;
        burst(p.x, 0.6, p.z, col, 8);
        p.x = ex - ((ex - p.x) / ed) * 1.1; p.z = ez - ((ez - p.z) / ed) * 1.1;
        pt.vx = pt.vz = 0;
        sfx('dodge');
      }
      if (lv >= 15 && pt.sk2 <= 0 && ed < 4) { pt.sk2 = 20; pt.bite = 1; petBlast(p.x, p.z, 5, base * 1.5, 1.2); sfx('thud'); } // Howl
    } else if (pt.id === 'wisp' && lv >= 15 && pt.sk2 <= 0 && ed < d.range) { // Tempest: a bolt for every enemy in reach
      pt.sk2 = 18; pt.bite = 1;
      for (const e of enemies.slice()) {
        if (e.dead || Math.hypot(e.g.position.x - p.x, e.g.position.z - p.z) > 12) continue;
        const oy = e.type === 'drone' ? e.g.position.y : 1.1 * (e.scale || 1);
        petBolt(p.x, p.y, p.z, e.g.position.x, oy, e.g.position.z, col);
        burst(e.g.position.x, oy, e.g.position.z, col, 6);
        hurtEnemy(e, base * 1.5, 0, 0);
      }
    }
  }
  if (pt.id === 'moss' && lv >= 15 && state === 'play' && P.hp > 0 && P.hp < P.maxHp * 0.35 && performance.now() > bloomAt) { // Bloom: a burst of healing when you are badly hurt
    bloomAt = performance.now() + 45000;
    P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.3);
    burst(p.x, 0.8, p.z, 0x6dff9a, 12); burst(P.pos.x, 1, P.pos.z, 0x6dff9a, 12);
    if (NET.on) netEv('pfx', 2, r2(p.x), 0, r2(p.z), r2(P.pos.x), 1, r2(P.pos.z));
    sfx('heal');
    toast('Mossback blooms: health restored.');
    refreshHud();
  }
  // Strike.
  if (tg && pt.cd <= 0 && state === 'play') {
    const tx = tg.g.position.x, tz = tg.g.position.z, td = Math.hypot(tx - p.x, tz - p.z) || 0.001;
    if (td < d.range) {
      pt.cd = d.cd; pt.bite = 1;
      const ty = tg.type === 'drone' ? tg.g.position.y : 1.1 * (tg.scale || 1);
      if (d.ranged) {
        const A = new THREE.Vector3(p.x, p.y, p.z), B = new THREE.Vector3(tx, ty, tz), tr = mesh(new THREE.BoxGeometry(0.03, 0.03, 1), hdr(col, 5), 0, 0, 0, scene);
        tr.position.copy(A).lerp(B, 0.5); tr.lookAt(B); tr.scale.z = A.distanceTo(B);
        tracers.push({ m: tr, life: 0.1 });
        sfx('bolt');
      } else sfx(d.heal ? 'thud' : 'quick', { dir: 1 });
      burst(tx, ty, tz, col, 5);
      if (NET.on) netEv('pfx', d.ranged ? 1 : d.heal ? 3 : 0, r2(p.x), r2(p.y), r2(p.z), r2(tx), r2(ty), r2(tz));
      pt.hits++;
      let mul = pt.pounce ? 2 : 1;
      pt.pounce = false;
      if ((pt.id === 'hound' && lv >= 10 && pt.hits % 3 === 0) || (pt.id === 'wisp' && lv >= 10 && pt.hits % 4 === 0)) { mul *= pt.id === 'hound' ? 3 : 2.5; burst(tx, ty, tz, 0xffffff, 9); } // Savage / Overcharge
      if (pt.id === 'moss' && lv >= 5) petBlast(tx, tz, 3, base, 0.5); // Quake: the ram shakes everything near it
      else hurtEnemy(tg, base * mul, ((tx - p.x) / td) * 1.5, ((tz - p.z) / td) * 1.5);
      if (pt.id === 'wisp' && lv >= 5) { // Chain: the bolt jumps to one more enemy
        let o = null, bd = 6;
        for (const e of enemies) { if (e.dead || e === tg) continue; const q = Math.hypot(e.g.position.x - tx, e.g.position.z - tz); if (q < bd) { bd = q; o = e; } }
        if (o) { const oy = o.type === 'drone' ? o.g.position.y : 1.1 * (o.scale || 1); petBolt(tx, ty, tz, o.g.position.x, oy, o.g.position.z, col); hurtEnemy(o, base * 0.6, 0, 0); }
      }
    }
  }
  if (d.heal && state === 'play' && P.hp > 0 && P.hp < P.maxHp) {
    P.hp = Math.min(P.maxHp, P.hp + d.heal * (1 + 0.08 * (petLv(pt.id) - 1)) * dt);
    pt.healT = (pt.healT || 0) - dt;
    if (pt.healT <= 0) { pt.healT = 1.2; burst(p.x, 0.8, p.z, 0x6dff9a, 5); if (NET.on) netEv('pfx', 2, r2(p.x), 0, r2(p.z), r2(P.pos.x), 1, r2(P.pos.z)); } // mending motes
  }
  // Movement of its own: legs, bob, tail, the lunge of a bite.
  if (d.hover) p.y = lerp(p.y, d.hover + Math.sin(t * 2.4) * 0.12, ease(6, dt)); else p.y = 0;
  petAnim(pt, d, dt, t, sp, !!tg);
}
function petAnim(pt, d, dt, t, sp, tg) {
  const run = clamp(sp / d.speed, 0, 1);
  pt.gait += dt * (2 + sp * (d.heal ? 2.6 : 2.2));
  pt.legs.forEach((l, i) => { l.rotation.x = lerp(l.rotation.x, Math.sin(pt.gait + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.75 * run, ease(18, dt)); });
  if (d.hover) {
    pt.ring.rotation.y = t * 2.6; pt.ring.rotation.x = Math.sin(t * 1.3) * 0.4;
    pt.core.scale.setScalar(1 + Math.sin(t * 7) * 0.06 + pt.bite * 0.5);
  } else {
    pt.body.position.z = pt.bite * (d.heal ? 0.18 : 0.3);
    pt.body.rotation.x = -pt.bite * 0.12 + Math.sin(pt.gait * 2) * 0.03 * run;
    pt.head.rotation.x = -pt.bite * 0.45 + Math.sin(t * 1.7) * 0.06;
    pt.head.rotation.y = Math.sin(t * 0.8) * 0.25 * (1 - run);
    pt.tail.rotation.y = Math.sin(t * (tg ? 13 : 7)) * (d.heal ? 0.25 : 0.5);
  }
}
// The co-op partner's companion: a copy that follows what they send. It does nothing here; their game deals its blows.
let GPET = null;
function dropGpet() { if (GPET) { scene.remove(GPET.g); GPET = null; } }
function petSend() {
  if (PET) { const p = PET.g.position; link.send(['pet', PET.id, r2(p.x), r2(p.y), r2(p.z), r2(PET.face), PET.bite > 0.5 ? 1 : 0, PET.tgt ? 1 : 0], false); NET.petSent = true; }
  else if (NET.petSent) { NET.petSent = false; netEv('pet', 0); }
}
function onPet(m) {
  const id = String(m[1]);
  if (!Object.prototype.hasOwnProperty.call(COMPANIONS, id)) { dropGpet(); return; }
  if (!GPET || GPET.id !== id) {
    dropGpet();
    const mdl = buildCompanion(id, MATE ? MATE.legion : 0x9fe8ff);
    mdl.g.position.set(num(m[2]), num(m[3]), num(m[4]));
    scene.add(mdl.g);
    GPET = Object.assign(mdl, { gait: 0, face: num(m[5]), bite: 0, net: null, seen: 0 });
  }
  GPET.net = [num(m[2]), clamp(num(m[3]), 0, 4), num(m[4]), num(m[5]), m[6] ? 1 : 0, m[7] ? 1 : 0];
  GPET.seen = 0;
}
// The partner's companion struck or mended: show it here. kind 0 bite, 1 bolt, 2 mend, 3 ram.
function petFx(m) {
  const kind = num(m[1]), A = new THREE.Vector3(num(m[2]), num(m[3]), num(m[4])), B = new THREE.Vector3(num(m[5]), num(m[6]), num(m[7])), col = MATE ? MATE.legion : 0x9fe8ff;
  const near = Math.hypot(P.pos.x - B.x, P.pos.z - B.z) < 30;
  if (kind === 2) { burst(A.x, 0.8, A.z, 0x6dff9a, 5); burst(B.x, 1, B.z, 0x6dff9a, 4); return; }
  if (kind === 4) { const b = mesh(sphere(1, 24, 16), softGlow(col, 2.2, 1.6), A.x, 1.2, A.z, scene); b.scale.setScalar(0.3); blasts.push({ m: b, life: 0.4, r: clamp(B.y, 1, 8) }); if (near) sfx('thud'); return; }
  if (GPET) GPET.bite = 1;
  if (kind === 1) {
    const tr = mesh(new THREE.BoxGeometry(0.03, 0.03, 1), hdr(col, 5), 0, 0, 0, scene);
    tr.position.copy(A).lerp(B, 0.5); tr.lookAt(B); tr.scale.z = Math.min(40, A.distanceTo(B));
    tracers.push({ m: tr, life: 0.1 });
    if (near) sfx('bolt');
  } else if (near) sfx(kind === 3 ? 'thud' : 'quick', { dir: 1 });
  burst(B.x, B.y, B.z, col, 5);
}
function updateGpet(dt, t) {
  const pt = GPET;
  if (!pt) return;
  pt.seen += dt;
  if (pt.seen > 3 || !MATE) { dropGpet(); return; } // nothing heard for a while: it is gone
  const n = pt.net, p = pt.g.position, k = ease(12, dt), ox = p.x, oz = p.z;
  if (Math.hypot(n[0] - p.x, n[2] - p.z) > 9) { p.x = n[0]; p.z = n[2]; } else { p.x = lerp(p.x, n[0], k); p.z = lerp(p.z, n[2], k); }
  p.y = lerp(p.y, n[1], k);
  let df = n[3] - pt.face; df = Math.atan2(Math.sin(df), Math.cos(df));
  pt.face += df * k; pt.g.rotation.y = pt.face;
  pt.bite = n[4] ? 1 : Math.max(0, pt.bite - dt * 4);
  petAnim(pt, COMPANIONS[pt.id], dt, t, Math.min(12, Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 0.004)), !!n[5]);
}
// A quest reward sometimes comes with a piece of gear.
// Quests pay experience too: the main mission its full skybuck reward, side work 60% of it. Returns the text for the toast.
function questXp(r, mul = 0.6) { const n = Math.round(((r && r.bucks) || 0) * mul); if (n <= 0) return ''; gainXp(n); save(); return ', +' + n + ' XP'; }
function rewardGear(chance, minR = 0) { if (Math.random() < chance) setTimeout(() => { if (S) collectLoot(rollGear(minR)); }, 1400); }
// ---- better gear: a quiet offer to swap, and the option to break down what is plainly worse
// a is no better than b in any way: b has at least its armour, and at least as much of every bonus a carries.
const gearNoBetter = (a, b) => a.armour <= b.armour && Object.keys(a.st).every((k) => (b.st[k] || 0) >= a.st[k]);
const gearUpgrade = (a, b) => gearNoBetter(b, a) && !gearNoBetter(a, b); // a wins somewhere and loses nowhere
const wornIn = (slot) => (S.worn[slot] && S.gear.find((x) => x.id === S.worn[slot])) || null;
const gearWorse = (p) => { const w = wornIn(p.slot); return !!w && w !== p && !p.made && gearNoBetter(p, w); }; // a forged piece is never called worse: it was paid for
const tipSkip = new Set(); // offers the player let pass, this session
let tipId = 0, tipT = 0;
function gearTipPick() {
  let best = null, by = -1;
  for (const p of S.gear) {
    const w = wornIn(p.slot);
    if (!w || w === p || tipSkip.has(p.id) || !gearUpgrade(p, w)) continue;
    const d = p.armour - w.armour + p.r * 0.1;
    if (d > by) { by = d; best = p; }
  }
  return best;
}
// The offer under the wallet. It never stops the game: it waits twenty seconds, then steps aside (the Gear screen still marks the piece).
function gearTip() {
  const el = $('gearTip'), p = S && S.legion && S.gear ? gearTipPick() : null;
  if (!p) { el.hidden = true; tipId = 0; return; }
  if (tipId !== p.id) { tipId = p.id; tipT = 20; }
  const w = wornIn(p.slot), more = p.armour - w.armour;
  el.innerHTML = '<b>▲ Better ' + GEAR_SLOTS[p.slot].name.toLowerCase() + '</b> <span style="color:' + RARITY[p.r].css + '">' + esc(p.name) + '</span> ' + (more > 0 ? '+' + more + ' armour' : 'more bonus') + '<kbd>' + (touchMode ? 'Tap' : 'G') + '</kbd>';
  el.hidden = false;
}
function gearTipTake() {
  if (!tipId || !S || state !== 'play') return;
  const p = S.gear.find((x) => x.id === tipId);
  tipId = 0;
  if (p) { gearAction('equip', p.id); gain(p.name + ' · worn', RARITY[p.r].css, null, 3500); save(); refreshHud(); }
  gearTip();
}
$('gearTip').addEventListener('click', gearTipTake);
// Breaks down every piece that is no better than what is worn in its slot. Returns how many went.
function scrapWorse(slot) {
  let n = 0, last = '', kept = null;
  for (let i = S.gear.length - 1; i >= 0; i--) {
    const p = S.gear[i];
    if ((slot && p.slot !== slot) || !gearWorse(p)) continue;
    if (p.r >= 2) { kept = p; continue; } // a legendary is never broken down without being asked
    S.gear.splice(i, 1);
    last = p.name + ' scrapped · ' + give(RARITY[p.r].scrap);
    n++;
  }
  if (n) { gain(n === 1 ? last : n + ' worse pieces scrapped', '#9aa3b2', null, 4000); sfx('coin'); }
  if (kept) gain('Legendary kept: ' + kept.name, RARITY[2].css, 'kept', 5000);
  return n;
}
function craftGear(slot, r) {
  const rec = GEAR_RECIPES[r];
  if (!GEAR_SLOTS[slot] || !rec || !canCraft(rec)) return;
  if (S.gear.length >= BAG) { toast('Gear bag full (' + BAG + '). Scrap something first.'); return; }
  S.bucks -= rec.price;
  for (const k in rec.mats) S.mats[k] -= rec.mats[k];
  sfx('craft');
  const made = rollGear(0, slot, r);
  made.made = 1;
  collectLoot(made);
}
function gearAction(act, id) {
  if (act === 'scrapworse') { scrapWorse(); gearTip(); return; }
  const p = S.gear.find((x) => x.id === id);
  if (!p) return;
  const on = S.worn[p.slot] === id;
  if (act === 'equip') { S.worn[p.slot] = id; sfx('upgrade'); }
  else if (act === 'off' && on) { S.worn[p.slot] = null; sfx('ui'); }
  else if (act === 'scrap') {
    if (p.r && scrapArm !== id) { scrapArm = id; scrapWarn(p); return; }
    scrapArm = 0;
    if (on) S.worn[p.slot] = null;
    S.gear.splice(S.gear.indexOf(p), 1);
    toast(p.name + ' scrapped: ' + give(RARITY[p.r].scrap));
    sfx('coin');
  }
  if (act === 'equip' && S.autoScrap) scrapWorse(p.slot);
  applyMods();
  gearChanged(p.slot);
  gearTip();
}
function gearHtml() {
  const card = (p, slotTag) => {
    const stats = Object.keys(p.st).map((k) => { const q = MOD_STATS[k]; return '<li><i>+' + (q.flat ? p.st[k] : Math.round(p.st[k] * 100) + '%') + '</i> ' + q.label + '</li>'; }).join('');
    return '<span class="mhead"><b class="r' + p.r + '">' + p.name + '</b><em class="r' + p.r + '">' + RARITY[p.r].name + '</em>' + (slotTag ? '<em class="slot">' + GEAR_SLOTS[p.slot].name + '</em>' : '') + '</span><ul class="mstats"><li><i>+' + p.armour + '</i> armour</li>' + stats + '</ul>';
  };
  let h = '<div class="gearTop"><div class="pvWrap">' + (S.name ? '<small class="pvName">' + esc(S.name) + '</small>' : '') + '<canvas id="gearView" width="' + PV.W + '" height="' + PV.H + '"></canvas></div><div class="dmg col"><span>Armour</span><b>' + gearArmour() + '</b><span>stops ' + Math.round(armourCut() * 100) + '% of damage</span></div></div><div class="slots gear">';
  for (const k in GEAR_SLOTS) {
    const p = S.worn[k] && S.gear.find((x) => x.id === S.worn[k]);
    h += '<div class="' + (p ? 'full' : '') + '"><small class="slotname">' + GEAR_SLOTS[k].name + '</small>' + (p ? card(p) : '<span class="empty">Empty</span>') + '</div>';
  }
  { const c = S.pet && COMPANIONS[S.pet]; h += '<div class="' + (c ? 'full' : '') + '"><small class="slotname">Companion</small>' + (c ? '<span class="mhead"><b>' + c.name + '</b><em>Lv ' + petLv(S.pet) + '</em></span>' : '<span class="empty">Empty</span>') + '</div></div>'; }
  const nWorse = S.gear.filter((p) => gearWorse(p) && p.r < 2).length;
  h += '<div class="gearOpts"><label><input type="checkbox" id="autoScrap"' + (S.autoScrap ? ' checked' : '') + '>Auto-scrap worse gear</label>' + (nWorse ? '<button class="btn small" data-gear="scrapworse" data-id="0">Scrap worse (' + nWorse + ')</button>' : '') + '</div>';
  if (!S.gear.length) return h;
  const order = Object.keys(GEAR_SLOTS), list = S.gear.slice().sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot) || b.r - a.r || b.armour - a.armour);
  return h + list.map((p) => {
    const on = S.worn[p.slot] === p.id, w = wornIn(p.slot), tag = on || !w ? '' : gearUpgrade(p, w) ? '<em class="up">Upgrade</em>' : gearWorse(p) ? '<em class="dn">Worse</em>' : '';
    return '<div class="wrow"><div>' + card(p, true).replace('</span><ul', tag + '</span><ul') + '</div><span class="acts"><button class="btn small' + (on ? '' : ' primary') + '" data-gear="' + (on ? 'off' : 'equip') + '" data-id="' + p.id + '">' + (on ? 'Take off' : 'Wear') + '</button>' + scrapBtn('gear', p) + '</span></div>';
  }).join('');
}
function modPow(id) { let n = 0; for (const m of wornMods()) if (m.pow === id) n++; return n; }
const baseHp = () => 100 + 5 * (S.plv - 1) + modStat('hp');
function applyMods() {
  P.maxHp = baseHp() + 30 * (((M && M.boons.vigor) || NET.boons.vigor || 0) + (NET.charm === 'vigor' ? 1 : 0));
  P.hp = Math.min(P.hp, P.maxHp);
}
function modText(m) {
  const parts = Object.keys(m.st).map((k) => { const d = MOD_STATS[k]; return '+' + (d.flat ? m.st[k] : Math.round(m.st[k] * 100) + '%') + ' ' + d.label; });
  if (m.pow) parts.push(BOONS.find((b) => b.id === m.pow).text);
  return parts.join('. ') + (m.pow ? '' : '.');
}
// minR: 0 = any rarity, 1 = rare or better.
function rollMod(minR = 0) {
  const x = Math.random();
  let r = x < 0.04 ? 2 : x < 0.28 ? 1 : 0;
  if (minR >= 1) r = Math.random() < 0.2 ? 2 : 1;
  const keys = Object.keys(MOD_STATS).sort(() => Math.random() - 0.5).slice(0, r === 0 ? 1 : 2), st = {};
  for (const k of keys) {
    const d = MOD_STATS[k], v = (d.min + Math.random() * (d.max - d.min)) * RARITY[r].mul;
    st[k] = d.flat ? Math.round(v) : Math.round(v * 100) / 100;
  }
  const pow = r === 2 ? pickOf(Object.keys(MOD_POWERS)) : null;
  S.modN = (S.modN || 0) + 1;
  return { id: S.modN, r, name: pow ? MOD_POWERS[pow].name : pickOf(RARITY[r].adj) + ' ' + MOD_STATS[keys[0]].noun, st, pow };
}
// A mod lying in the world: a spinning gem under a beam of light in its rarity's colour.
function dropLoot(x, z, mod) {
  const col = RARITY[mod.r].color, g = new THREE.Group();
  const gem = mesh(mod.slot ? new THREE.BoxGeometry(0.26, 0.26, 0.26) : new THREE.OctahedronGeometry(0.2, 0), hdr(col, 3), 0, 0.9, 0, g); // gear is a plate, a trinket is a gem
  if (mod.slot) gem.rotation.set(0.6, 0, 0.6); else gem.scale.y = 1.5;
  mesh(sphere(0.5, 14, 10), softGlow(col, 0.8, 2), 0, 0.9, 0, g);
  mesh(new THREE.BoxGeometry(0.05, 5 + mod.r * 3, 0.05), hdr(col, 1.6 + mod.r), 0, 3 + mod.r * 1.5, 0, g);
  const rr = Math.hypot(x, z);
  if (rr > ISLAND_R - 2) { x *= (ISLAND_R - 2) / rr; z *= (ISLAND_R - 2) / rr; }
  g.position.set(x, 0, z);
  scene.add(g);
  loot.push({ g, gem, mod, life: 120 });
  if (NET.host) netEv('loot', r2(x + 1), r2(z), mod.r);
  sfx('drop', { r: mod.r });
  if (mod.r) gain(RARITY[mod.r].name + ' drop', RARITY[mod.r].css);
}
function rollDrop(e) {
  const strong = e.elite || (LIFE.bounty && LIFE.bounty.e === e);
  const chance = strong ? 1 : e.type === 'captain' ? 0.6 : e.type === 'nest' ? 0.3 : e.type === 'drone' ? 0.03 : e.role ? 0.12 : 0.08;
  if (Math.random() < chance) dropLoot(e.g.position.x, e.g.position.z, rollLoot(strong ? 1 : 0));
}
const BAG = 40; // how many trinkets the bag holds, and how many pieces of gear
function collectLoot(m) {
  if (m.slot) { // a piece of gear
    hintOnce('gear');
    if (S.gear.length >= BAG) { toast('Gear bag full (' + BAG + '). ' + m.name + ' scrapped for ' + give(RARITY[m.r].scrap) + '.', 5000); sfx('coin'); save(); refreshHud(); return; }
    S.gear.push(m);
    const cur = S.worn[m.slot] && S.gear.find((x) => x.id === S.worn[m.slot]), wear = !cur;
    if (wear) { S.worn[m.slot] = m.id; applyMods(); gearChanged(m.slot); }
    if (!wear && S.autoScrap && gearWorse(m) && m.r < 2) { // plainly worse than what is worn: it never takes a bag space
      S.gear.pop();
      gain(m.name + ' scrapped · ' + give(RARITY[m.r].scrap), '#9aa3b2', null, 4000);
      sfx('coin');
      save();
      refreshHud();
      return;
    }
    gain(m.name + ' +' + m.armour + (wear ? ' · worn' : ''), RARITY[m.r].css, null, 4500);
    sfx('pickup', { r: m.r });
    save();
    refreshHud();
    gearTip();
    return;
  }
  hintOnce('mod');
  const tag = RARITY[m.r].name + ' trinket: ' + m.name + '. ' + modText(m);
  if (S.mods.length >= BAG) { toast('Trinket bag full (' + BAG + '). ' + m.name + ' scrapped for ' + give(RARITY[m.r].scrap) + '.', 5000); sfx('coin'); save(); refreshHud(); return; }
  S.mods.push(m);
  let slot = -1;
  for (let i = 0; i < slotCount(); i++) if (!S.slots[i]) { slot = i; break; }
  if (slot >= 0) { S.slots[slot] = m.id; applyMods(); }
  gain('Trinket: ' + m.name + (slot >= 0 ? ' · equipped' : ''), RARITY[m.r].css, null, 4500);
  sfx('pickup', { r: m.r });
  save();
  refreshHud();
}
function updateLoot(dt, t) {
  for (let i = loot.length - 1; i >= 0; i--) {
    const l = loot[i], p = l.g.position, dx = P.pos.x - p.x, dz = P.pos.z - p.z, d = Math.hypot(dx, dz) || 0.01;
    l.life -= dt;
    l.gem.rotation.y = t * 2.5;
    l.gem.position.y = 0.9 + Math.sin(t * 3 + i) * 0.12;
    if (d < 4.5) { p.x += (dx / d) * 9 * dt; p.z += (dz / d) * 9 * dt; } // it comes to you once you are close
    if (d < 1.2) { scene.remove(l.g); loot.splice(i, 1); collectLoot(l.mod); }
    else if (l.life <= 0) { scene.remove(l.g); loot.splice(i, 1); }
  }
}
let scrapArm = 0;
// The first tap on Scrap only arms it. A legendary gets a plain warning and a red button before it can be lost.
function scrapWarn(p) {
  if (p.r >= 2) { toast('Warning: ' + p.name + ' is LEGENDARY and cannot be got back. Tap "Scrap legendary" to break it down for ' + rewardText(RARITY[p.r].scrap) + '.', 7000); sfx('fail'); }
  else toast('Tap Scrap again to break down ' + p.name + ' for ' + rewardText(RARITY[p.r].scrap) + '.', 5000);
}
const scrapBtn = (attr, p) => '<button class="btn small' + (scrapArm === p.id ? ' danger' : '') + '" data-' + attr + '="scrap" data-id="' + p.id + '">' + (scrapArm === p.id ? (p.r >= 2 ? 'Scrap legendary' : 'Confirm scrap') : 'Scrap') + '</button>';
function modAction(act, id) {
  const m = S.mods.find((x) => x.id === id);
  if (!m) return;
  const at = S.slots.indexOf(id);
  if (act === 'equip' && at < 0) {
    let slot = -1;
    for (let i = 0; i < slotCount(); i++) if (!S.slots[i]) { slot = i; break; }
    if (slot < 0) { toast(slotCount() ? 'Every slot is full. Take one off first.' : 'The first trinket slot opens at forge level 5.'); return; }
    S.slots[slot] = id;
    sfx('upgrade');
  } else if (act === 'off' && at >= 0) { S.slots[at] = null; sfx('ui'); }
  else if (act === 'scrap') {
    if (m.r && scrapArm !== id) { scrapArm = id; scrapWarn(m); return; } // rare and legendary need a second tap
    scrapArm = 0;
    if (at >= 0) S.slots[at] = null;
    S.mods.splice(S.mods.indexOf(m), 1);
    toast(m.name + ' scrapped: ' + give(RARITY[m.r].scrap));
    sfx('coin');
  }
  applyMods();
}
function modsHtml() {
  // One trinket: its name and rarity on the first line, then one line per stat, then its blessing if it has one.
  const card = (m) => {
    const stats = Object.keys(m.st).map((k) => { const d = MOD_STATS[k]; return '<li><i>+' + (d.flat ? m.st[k] : Math.round(m.st[k] * 100) + '%') + '</i> ' + d.label + '</li>'; }).join('');
    const pow = m.pow ? '<li class="pow">' + BOONS.find((b) => b.id === m.pow).text + '</li>' : '';
    return '<span class="mhead"><b class="r' + m.r + '">' + m.name + '</b><em class="r' + m.r + '">' + RARITY[m.r].name + '</em></span><ul class="mstats">' + stats + pow + '</ul>';
  };
  let h = '<div class="slots">';
  for (let i = slotCount(); i < 4; i++) S.slots[i] = null; // a trinket left in a slot that is not open yet goes back to the bag
  for (let i = 0; i < 4; i++) {
    const m = i < slotCount() && S.slots[i] && S.mods.find((x) => x.id === S.slots[i]);
    h += m ? '<div class="full">' + card(m) + '</div>' : i < slotCount() ? '<div><span class="empty">Empty</span></div>' : '<div class="locked"><span class="empty">Forge level ' + (i + 1) * 5 + '</span></div>';
  }
  h += '</div>';
  if (!S.mods.length) return h;
  const list = S.mods.slice().sort((a, b) => b.r - a.r || a.id - b.id);
  return h + list.map((m) => {
    const on = S.slots.includes(m.id);
    return '<div class="wrow"><div>' + card(m) + '</div><span class="acts"><button class="btn small' + (on ? '' : ' primary') + '" data-mod="' + (on ? 'off' : 'equip') + '" data-id="' + m.id + '">' + (on ? 'Take off' : 'Wear') + '</button>' + scrapBtn('mod', m) + '</span></div>';
  }).join('');
}

// ---------------------------------------------------------------- co-op: two players, one hosts
// The host's game runs the enemies and the mission. The guest sends where it is and what it hits, and is told what it sees.
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
const esc = (s) => String(s == null ? '' : s).slice(0, 160).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const netEv = (...a) => { if (NET.on) link.send(a, true); };
const byId = (id) => enemies.find((e) => e.id === id && !e.dead);
const pstate = () => [r2(P.pos.x), r2(P.pos.z), r2(P.yaw), r2(P.pitch), r2(clamp(P.hp / P.maxHp, 0, 1)), (P.swingT >= 0 || I.attack ? 1 : 0) | (P.blocking ? 2 : 0)];
const spawnInfo = (e) => ['sp', e.id, e.type === 'nest' ? 'nest' : e.role || e.type, e.arche, e.elite || 0, r2(e.scale), r2(e.g.position.x), r2(e.g.position.y), r2(e.g.position.z), e.state];
const mateLine = () => (MATE && MATE.net ? '<i>Friend ' + Math.round(num(MATE.net[4]) * 100) + '%</i>' : '');

// Your friend, as you see them: a soldier in their legion's colours with their blade colour overhead.
// A character name: short, no markup or control characters. Used for your own and for what a partner sends.
const cleanName = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>&]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
// The name that floats over a character's head.
function playerTag(text, color) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 96;
  const c = cv.getContext('2d');
  c.font = '700 54px "Exo 2", system-ui, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 9; c.strokeStyle = 'rgba(4, 8, 18, .85)'; c.lineJoin = 'round';
  c.strokeText(text, 256, 50, 492);
  c.fillStyle = '#' + new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55).getHexString();
  c.fillText(text, 256, 50, 492);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  sp.scale.set(1.7, 0.32, 1);
  return sp;
}
function setMateName(name) {
  if (!MATE) return;
  if (MATE.tag) { MATE.g.remove(MATE.tag); MATE.tag.material.map.dispose(); MATE.tag.material.dispose(); MATE.tag = null; }
  MATE.name = cleanName(name);
  if (!MATE.name) return;
  MATE.tag = playerTag(MATE.name, MATE.legion);
  MATE.tag.position.y = MATE.tagY;
  MATE.g.add(MATE.tag);
}
function setName(v) {
  const n = cleanName(v);
  if (!S || n === S.name) return;
  S.name = n;
  save();
  refreshHud();
  if (NET.on) netEv('name', n);
}
function makeMate(legionCol, bladeCol, look, name) {
  dropMate();
  const model = buildEnemy('raider', legionCol, 'trooper', null, cleanLook(look) || {}, bladeCol), g = model.g;
  g.rotation.order = 'YXZ';
  g.position.set(SPAWN.x + 1.5, 0, SPAWN.z);
  const gem = mesh(new THREE.OctahedronGeometry(0.13, 0), friendMat, 0, model.barY + 0.15, 0, g);
  gem.scale.y = 1.7;
  scene.add(g);
  MATE = { tagY: model.barY + 0.5, tag: null, name: '', g, gem, type: 'raider', arche: 'trooper', mats: model.mats, arm: model.arm, offArm: model.offArm, legs: model.legs, upper: model.upper, head: model.head, scale: model.scale, state: 'idle', gait: 0, phase: 1, dead: 0, face: 0, net: null, swT: 0, wasSw: 0, blade: bladeCol, legion: legionCol };
}
function dropMate() { if (MATE) { if (MATE.tag) { MATE.tag.material.map.dispose(); MATE.tag.material.dispose(); } scene.remove(MATE.g); MATE = null; } }
function updateMate(dt, t) {
  const m = MATE, n = m.net, p = m.g.position;
  m.gem.rotation.y = t * 2;
  if (!n) return;
  m.g.visible = Math.hypot(p.x - P.pos.x, p.z - P.pos.z) > 0.9; // standing on the same spot: do not fill the view with their armour
  const k = ease(12, dt), ox = p.x, oz = p.z, idt = 1 / Math.max(dt, 0.004);
  if (Math.hypot(n[0] - p.x, n[1] - p.z) > 9) { p.x = n[0]; p.z = n[1]; } // carried back to the dock, not sprinting there
  else { p.x = lerp(p.x, n[0], k); p.z = lerp(p.z, n[1], k); }
  let da = n[2] + Math.PI - m.face;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  m.face += da * k;
  m.g.rotation.y = m.face;
  const sw = n[5] & 1, bl = n[5] & 2;
  if (sw && m.swT <= -0.12) m.swT = 0.32;
  m.swT -= dt;
  let armX = -0.25 + Math.sin(t * 3) * 0.06, lean = 0, twist = 0, offUp = 0;
  if (m.swT > 0.16) { armX = -2.2; lean = -0.2; twist = -0.4; } else if (m.swT > 0) { armX = -0.35; lean = 0.4; twist = 0.5; } else if (bl) { armX = -1.5; offUp = 0.9; }
  const vx = Math.abs(p.x - ox) > 2 ? 0 : (p.x - ox) * idt, vz = Math.abs(p.z - oz) > 2 ? 0 : (p.z - oz) * idt;
  poseSoldier(m, dt, t, vx, vz, armX, 0, lean, twist, 0, -num(n[3]) * 0.5, offUp, 0, 0);
}

// ---- host side
function sendSnap() {
  const es = [], bs = [];
  for (const e of enemies) {
    if (e.dead || !e.id) continue;
    const p = e.g.position, r = [e.id, r2(p.x), r2(p.y), r2(p.z), r2(e.face || 0), e.state, r2(clamp(e.hp / e.maxHp, 0, 1))];
    if (e.state === 'aim' && e.aimAt) r.push(r2(e.aimAt.x), r2(e.aimAt.z));
    es.push(r);
  }
  for (const b of bolts) { if (!b.id) b.id = ++NET.nid; bs.push(b.id, r2(b.m.position.x), r2(b.m.position.y), r2(b.m.position.z)); }
  link.send(['s', pstate(), es, bs, anchor.g.visible ? 1 : 0], false);
}
// An enemy's blow, bolt or blast has reached your friend: their own game decides whether they dodged, parried or took it.
function hurtMate(dmg, x, z, e, heavy, ranged) { netEv('hurt', Math.round(dmg), r2(x), r2(z), e ? e.id : 0, heavy ? 1 : 0, ranged ? 1 : 0); }
const nearMate = (x, z, r) => !!MATE && NET.host && Math.hypot(MATE.g.position.x - x, MATE.g.position.z - z) < r;

// ---- guest side: enemies are puppets that follow the host
const POSE = { // armX, lean, twist, crouch, headPitch, offUp
  idle: [-0.1, 0, 0, 0, 0, 0], drop: [-2.4, 0, 0, 0.25, 0, 1.6], land: [-0.25, 0.3, 0, 0.5, 0, 0], chase: [-0.25, 0.15, 0, 0, 0, 0],
  aim: [-0.42, 0.08, 0, 0.25, 0, 0.9], fuse: [-2.4, 0.3, 0, 0.35, 0, 1.6], windup: [-2.2, -0.3, -0.45, 0, 0, 0.6], strike: [-0.35, 0.55, 0.5, 0, 0, -0.5],
  recover: [-0.1, 0.2, 0, 0, 0, 0], retreat: [-0.9, 0, 0, 0, 0, 0], dodge: [-0.25, 0.2, -0.5, 0.3, 0, 0], stagger: [-1.3, -0.5, 0, 0, -0.4, 1],
  crouch: [-2.6, 0.5, 0, 0.7, 0, 0], leap: [-2.8, 0.3, 0, 0.3, 0, 0], flee: [-0.25, 0.35, 0, 0, 0, 0],
};
function spawnPuppet(a) { // the fields of spawnInfo, after the tag
  const id = a[1];
  if (!id || NET.pup.has(id)) return;
  let e;
  if (a[2] === 'nest') e = spawnNest();
  else {
    if (!ENEMY[a[2]] && !ROLES[a[2]]) return;
    e = spawnEnemy(a[2], { pup: true, arche: ['scout', 'trooper', 'brute'].includes(a[3]) ? a[3] : 'trooper', elite: ['swift', 'juggernaut', 'storm'].includes(a[4]) ? a[4] : undefined, rival: NET.rival });
    if (e.type !== 'drone') { e.scale = clamp(num(a[5]) || 1, 0.6, 1.6); e.g.scale.setScalar(e.scale); }
  }
  e.id = id; e.pup = true; e.state = POSE[a[9]] || a[9] === 'charge' || a[9] === 'nest' ? a[9] : 'chase'; e.seenT = 0;
  e.g.position.set(num(a[6]), num(a[7]), num(a[8]));
  e.net = { x: num(a[6]), y: num(a[7]), z: num(a[8]), f: e.face || 0 };
  NET.pup.set(id, e);
}
function puppet(e, dt, t) {
  const n = e.net, p = e.g.position;
  const k = ease(14, dt), ox = p.x, oz = p.z, idt = 1 / Math.max(dt, 0.004);
  p.x = lerp(p.x, n.x, k); p.z = lerp(p.z, n.z, k);
  let df = n.f - e.face;
  df = Math.atan2(Math.sin(df), Math.cos(df));
  e.face += df * k;
  if (e.type === 'nest') { e.core.scale.setScalar(1 + Math.sin(t * 4) * 0.14); return; }
  if (e.type === 'drone') {
    p.y = lerp(p.y, n.y, k);
    e.cg = lerp(e.cg || 0, e.state === 'charge' ? 1 : 0, ease(e.state === 'charge' ? 4 : 12, dt)); // glows red before it fires
    if (!(e.flash > 0)) e.mats.forEach((m) => m.emissive.setRGB(e.cg * 0.9, e.cg * 0.12, 0));
    e.g.rotation.set(-0.4 * e.cg, e.face, 0);
    return;
  }
  if (e.state === 'leap' || e.state === 'drop') p.y = lerp(p.y, n.y, k);
  const ps = POSE[e.state] || POSE.chase;
  let lean = ps[1], twist = ps[2], headPitch = ps[4];
  e.g.rotation.y = e.face;
  if (e.shield) e.shield.rotation.y = lerp(e.shield.rotation.y, e.state === 'strike' || e.state === 'recover' || e.state === 'stagger' ? -1.5 : 0, Math.min(1, dt * 12));
  if (e.beam) {
    const on = e.state === 'aim' && n.ax !== undefined;
    e.beam.visible = on && Math.sin(t * 18) > -0.6;
    if (on) { e.beam.lookAt(n.ax, 1.3, n.az); e.beam.scale.z = Math.hypot(n.ax - p.x, n.az - p.z) / e.scale; }
  }
  if (e.state === 'fuse') { const on = Math.sin(t * 45) > 0 ? 1 : 0.35; e.mats.forEach((m) => m.emissive.setRGB(on, on * 0.3, 0)); }
  if (e.rec > 0) { e.rec -= dt * 4.5; const rk = Math.max(0, e.rec); lean -= 0.4 * rk; headPitch -= 0.35 * rk; twist += 0.35 * rk * e.recSide; }
  const dx = P.pos.x - p.x, dz = P.pos.z - p.z;
  let da = Math.atan2(dx, dz) - e.face;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  poseSoldier(e, dt, t, (p.x - ox) * idt, (p.z - oz) * idt, ps[0], 0, lean, twist, ps[3], headPitch, ps[5], da, Math.hypot(dx, dz));
}
function updatePuppets(dt, t) {
  voiceCd -= dt; swingEvent = false;
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) { animateDeath(e, dt, i); continue; }
    if (e.flash > 0) { e.flash -= dt; const v = e.flash > 0 ? 0.22 : 0; e.mats.forEach((m) => m.emissive.setScalar(v)); }
    e.seenT = (e.seenT || 0) + dt;
    if (e.seenT > 1.2 || !e.net) { if (e.seenT > 1.2) { NET.pup.delete(e.id); drop(e.g); enemies.splice(i, 1); } continue; } // the host no longer has it
    puppet(e, dt, t);
  }
  for (const b of NET.gb.values()) b.m.position.addScaledVector(b.v, dt);
}
function applySnap(m) {
  if (MATE && Array.isArray(m[1])) MATE.net = m[1].map(num);
  for (const r of Array.isArray(m[2]) ? m[2] : []) {
    const e = NET.pup.get(r[0]);
    if (!e || e.dead) continue;
    e.net = { x: num(r[1]), y: num(r[2]), z: num(r[3]), f: num(r[4]) };
    if (r.length > 8) { e.net.ax = num(r[7]); e.net.az = num(r[8]); }
    e.seenT = 0;
    const st = String(r[5]);
    if (st !== e.state) {
      const near = Math.hypot(P.pos.x - e.net.x, P.pos.z - e.net.z) < 24;
      if (e.state === 'fuse' || e.state === 'charge') e.mats.forEach((mm) => mm.emissive.setScalar(0));
      if (near && st === 'windup') { sfx('windup'); voice(e, 'attack'); }
      if (near && (st === 'charge' || st === 'aim')) sfx('charge');
      if (near && st === 'fuse') sfx('fuse');
      if (near && st === 'land' && e.state === 'leap') { sfx('slam'); burst(e.net.x, 0.2, e.net.z, 0xffd08a, 18); }
      e.state = st;
    }
    const hf = clamp(num(r[6]), 0, 1);
    e.hp = hf * e.maxHp;
    e.bar.scale.x = (e.type === 'nest' ? 1.6 : 0.9) * hf;
    if (hf < 0.995) e.bar.visible = true;
  }
  const bs = Array.isArray(m[3]) ? m[3] : [], now = performance.now(), live = new Set();
  for (let i = 0; i + 3 < bs.length && i < 400; i += 4) {
    const id = bs[i], x = num(bs[i + 1]), y = num(bs[i + 2]), z = num(bs[i + 3]);
    live.add(id);
    let b = NET.gb.get(id);
    if (!b) {
      const mm = mesh(boltGeo, boltMat, x, y, z, scene);
      mesh(boltGlowGeo, boltGlowMat, 0, 0, 0, mm);
      b = { m: mm, v: new THREE.Vector3(), lp: new THREE.Vector3(x, y, z), lt: now };
      NET.gb.set(id, b);
    } else {
      const gap = Math.max(0.02, (now - b.lt) / 1000);
      b.v.set((x - b.lp.x) / gap, (y - b.lp.y) / gap, (z - b.lp.z) / gap);
      b.lp.set(x, y, z); b.lt = now;
      b.m.position.lerp(b.lp, 0.6);
    }
  }
  for (const [id, b] of NET.gb) if (!live.has(id)) { scene.remove(b.m); NET.gb.delete(id); }
  anchor.g.visible = !!m[4];
}

// ---- shots and blasts your friend fires: looks only, they do no damage here
function ghostShot(a) {
  const col = MATE ? MATE.blade : S.color, kind = a[1] === 'shell' || a[1] === 'arrow' ? a[1] : 'orb';
  const m = mesh(sphere(kind === 'arrow' ? 0.06 : 0.13, 14, 10), hdr(col, 3.5), num(a[2]), num(a[3]), num(a[4]), scene);
  mesh(sphere(kind === 'arrow' ? 0.16 : 0.42, 16, 12), softGlow(col, 1.3, 2), 0, 0, 0, m);
  const v = new THREE.Vector3(num(a[5]), num(a[6]), num(a[7]));
  if (v.length() > 90) v.setLength(90);
  shots.push({ m, v, life: 3, seen: new Set(), kind: 'ghost', ghost: true, dmg: 0, aoe: clamp(num(a[8]), 0, 8), big: kind === 'shell', pierce: kind === 'arrow', grav: kind === 'arrow' ? 5 : 0 });
}
function ghostTracer(a) {
  const A = new THREE.Vector3(num(a[1]), num(a[2]), num(a[3])), B = new THREE.Vector3(num(a[4]), num(a[5]), num(a[6])), tw = a[7] ? 0.045 : 0.016;
  const tr = mesh(new THREE.BoxGeometry(tw, tw, 1), hdr(MATE ? MATE.blade : S.color, 5), 0, 0, 0, scene);
  tr.position.copy(A).lerp(B, 0.5);
  tr.lookAt(B);
  tr.scale.z = Math.min(80, A.distanceTo(B));
  tracers.push({ m: tr, life: 0.09 });
  if (Math.hypot(P.pos.x - A.x, P.pos.z - A.z) < 30) sfx('shot', { side: 0 });
}
function boomFx(pos, s) {
  const col = MATE ? MATE.blade : S.color, b = mesh(sphere(1, 24, 16), softGlow(col, 2.2, 1.6), pos.x, pos.y, pos.z, scene);
  b.scale.setScalar(0.3);
  blasts.push({ m: b, life: 0.4, r: s.aoe });
  burst(pos.x, pos.y, pos.z, col, 14);
  sfx('boom', { big: s.big });
}

// ---- messages from the other player. Everything in them is checked before it is used.
function onNet(m) {
  try {
    const tag = m[0];
    if (!NET.on) return;
    if (tag === 'look') { // the partner changed their gear: rebuild their figure where it stands
      if (!MATE) return;
      const o = MATE;
      makeMate(o.legion, o.blade, m[1]);
      setMateName(o.name);
      MATE.g.position.copy(o.g.position); MATE.face = o.face; MATE.net = o.net; MATE.state = o.state;
      return;
    }
    if (tag === 'hi') {
      makeMate(num(m[1]) || 0x596274, num(m[2]) || 0x9fe8ff, m[4]);
      setMateName(m[5]);
      if (NET.guest) NET.rival = num(m[3]) || undefined;
      else { // tell the newcomer what is already on the field
        if (VOY.zone !== 'home') { netEv('zone', VOY.zone); VOY.rods.forEach((st, i) => netEv('rod', i, st)); if (VOY.zone === 'vault') pylSend(); }
        for (const e of enemies) if (!e.dead && e.id) link.send(spawnInfo(e), true);
        if (VOY.boss && !VOY.boss.dead) netEv('boss', VOY.boss.id);
        if (LIFE.bounty && LIFE.bounty.e && !LIFE.bounty.e.dead) netEv('mark', LIFE.bounty.e.id);
        if (M && S.qState === 'active') netEv('mstart');

        NET.hudSent = null;
        renderBoons();
        refreshHud();
      }
    } else if (tag === 'p') { if (NET.host && MATE && Array.isArray(m[1])) MATE.net = m[1].map(num); }
    else if (tag === 'pet') onPet(m);
    else if (tag === 'name') setMateName(m[1]);
    else if (tag === 'pfx') petFx(m);
    else if (tag === 'tr') ghostTracer(m);
    else if (tag === 'shot') ghostShot(m);
    else if (NET.host) {
      const e = byId(m[1]);
      if (tag === 'hit' && e) { e.onMate = true; hurtEnemy(e, clamp(num(m[2]), 0, 6000), clamp(num(m[3]), -1, 1), clamp(num(m[4]), -1, 1)); }
      else if (tag === 'stag' && e) stagger(e, clamp(num(m[2]), 0, 1.5));
      else if (tag === 'open' && e) e.open = 1.8;
      else if (tag === 'bounty') { if (LIFE.bounty || LIFE.bountyCd > 0 || !startBounty()) netEv('toast', 'The scout has nothing marked right now. Try again in a while.'); }
      else if (tag === 'down') {
        NET.mateDownAt = performance.now();
        toast('Your friend was downed and is back at the dock.');
        if (M && S.qState === 'active' && performance.now() - NET.downAt < 8000) { netEv('toast', 'Both of you were downed. The mission starts over.'); failMission('Both of you were downed.'); }
      }
    } else { // guest
      if (tag === 's') applySnap(m);
      else if (tag === 'sp') spawnPuppet(m);
      else if (tag === 'kill') {
        const e = NET.pup.get(m[1]);
        if (!e || e.dead) return;
        NET.pup.delete(m[1]);
        e.dead = 0.001; e.bar.visible = false;
        if (e.beam) e.beam.visible = false;
        e.mats.forEach((mm) => mm.emissive.setScalar(0));
        e.dvx = (e.g.position.x - P.pos.x) * 0.4; e.dvz = (e.g.position.z - P.pos.z) * 0.4;
        if (m[2]) e.blown = true;
        else { if (e.type === 'raider' || e.type === 'captain') voice(e, 'death'); if (Math.hypot(P.pos.x - e.g.position.x, P.pos.z - e.g.position.z) < 26) sfx('kill', { drone: e.type === 'drone' }); }
      } else if (tag === 'pay') {
        const pay = clamp(Math.round(num(m[1])), 0, 5000), ion = clamp(Math.round(num(m[2])), 0, 3), vd = clamp(Math.round(num(m[3])), 0, 3), core = clamp(Math.round(num(m[4])), 0, 3);
        if (typeof m[5] === 'string') rollRelic(m[5]);
        gainXp(clamp(num(m[6]), 0, 2000));
        if (!pay && !ion && !vd && !core) { save(); return; }
        give({ bucks: pay, ion, void: vd, core }); gainPay({ bucks: pay, ion, void: vd, core });
        sfx('coin');
        if (boonN('leech')) P.hp = Math.min(P.maxHp, P.hp + 8 * boonN('leech'));
        save(); refreshHud();
      } else if (tag === 'hurt') hurtPlayer(clamp(num(m[1]), 0, 400), num(m[2]), num(m[3]), NET.pup.get(m[4]) || null, !!m[5], !!m[6]);
      else if (tag === 'loot') dropLoot(clamp(num(m[1]), -40, 40), clamp(num(m[2]), -40, 40), rollLoot(m[3] ? 1 : 0)); // your own roll: each player gets their own drop
      else if (tag === 'reward') { // a share of what the host was just paid
        const r = m[2] && typeof m[2] === 'object' ? m[2] : {};
        const got = give({ bucks: clamp(Math.round(num(r.bucks)), 0, 20000), ion: clamp(Math.round(num(r.ion)), 0, 20), void: clamp(Math.round(num(r.void)), 0, 20), core: clamp(Math.round(num(r.core)), 0, 20) });
        if (got) { toast(String(m[1] || 'Reward').slice(0, 40) + ': ' + got + questXp({ bucks: clamp(Math.round(num(r.bucks)), 0, 20000) }, m[3] === 1 ? 1 : 0.6), 5000); sfx('coin'); save(); refreshHud(); rewardGear(0.4); } // and your own roll for a piece of gear
      } else if (tag === 'mstart') { // the host began a mission: your own wager tally and charm start here
        NET.stat = { dmg: 0, parry: 0, counter: 0, maxCombo: 0, swapped: false, weapon: S.equipped };
        NET.charm = S.charm || null;
        combo = 0;
        applyMods();
        if (NET.charm === 'vigor') P.hp = P.maxHp;
      } else if (tag === 'evt') { // things you did together count for your own side quests
        if (m[1] === 'mission') { checkContract(); if (NET.charm) S.charm = null; NET.charm = null; NET.stat = null; applyMods(); save(); refreshHud(); }
        else if (m[1] === 'camp') { campProgress(); desEvent('camp'); }
        else if (m[1] === 'bounty') desEvent('bounty');
      } else if (tag === 'mark') { const e = NET.pup.get(m[1]); if (e) markBeam(e); }
      else if (tag === 'life') {
        const nm = String(m[1] || '').slice(0, 40);
        LIFE.bounty = nm ? { name: nm, t: clamp(num(m[2]), 0, 600), e: null } : null;
        LIFE.bountyCd = clamp(num(m[3]), 0, 600);
        const h = num(m[4]);
        let d = h - sky.hour;
        d -= Math.round(d / 24) * 24;
        if (h >= 0 && h < 24 && Math.abs(d) > 0.1) sky.hour = h; // same hour of day for both of you
      }
      else if (tag === 'blast') fireBlast(num(m[1]), num(m[2]), clamp(num(m[3]), 1, 8));
      else if (tag === 'hud') { NET.hud = [String(m[1] || ''), String(m[2] || '')]; refreshHud(); }
      else if (tag === 'pop') popup(String(m[1] || '').slice(0, 60));
      else if (tag === 'toast') toast(String(m[1] || '').slice(0, 160));
      else if (tag === 'zone') { if (NET.guest && ZONES[m[1]]) setZone(m[1]); }
      else if (tag === 'rod') { if (NET.guest && reef.rods[m[1]]) { VOY.rods[m[1]] = clamp(Math.round(num(m[2])), 0, 2); reef.setRod(m[1], VOY.rods[m[1]]); } }
      else if (tag === 'zap') { if (NET.guest && VOY.zone === 'reef') addMark(clamp(num(m[1]), -45, 45), clamp(num(m[2]), -45, 45), clamp(num(m[3]) || 2.8, 0, 6), clamp(num(m[4]) || 1.2, 0.2, 4), true); }
      else if (tag === 'boss') { const e = NET.pup.get(m[1]); if (NET.guest && e) { e.boss = true; e.scale = 1.45; e.g.scale.setScalar(1.45); VOY.boss = e; } }
      else if (tag === 'pyl') { if (NET.guest) { VOY.pyl = [1, 2, 3].map((i) => clamp(Math.round(num(m[i])), 0, 3)); vault.trace(VOY.pyl); if (m[4]) { vault.setOpen(true); dropDoor(); } } }
      else if (tag === 'zrod') { if (NET.guest && VOY.zone === 'reef' && ROD_POS[m[1]]) rodStrike(m[1]); }
      else if (tag === 'boons') {
        const b = {};
        if (m[1] && typeof m[1] === 'object') for (const x of BOONS) if (m[1][x.id]) b[x.id] = clamp(Math.round(num(m[1][x.id])), 0, 9);
        const grew = Object.keys(b).some((id) => b[id] > (NET.boons[id] || 0));
        NET.boons = b;
        applyMods();
        if (grew) { P.hp = Math.min(P.maxHp, P.hp + 25); sfx('boon'); toast('Your friend chose a blessing. You share it.'); }
        refreshHud();
      }
    }
  } catch (err) { console.error(err); }
}
function wipeField() { // everything hostile goes, the island's own included
  for (const e of enemies) drop(e.g);
  enemies.length = 0;
  clearEnemies();
  for (const b of NET.gb.values()) scene.remove(b.m);
  NET.gb.clear(); NET.pup.clear();
}
function coopStart(role) {
  Object.assign(NET, { on: true, host: role === 'host', guest: role !== 'host', boons: {}, hud: ['', ''], hudSent: null, sendT: 0, hudT: 0, downAt: -1e9, mateDownAt: -1e9, rival: undefined });
  netEv('hi', LEGIONS[S.legion].color, new THREE.Color(S.color).getHex(), LEGIONS[LEGIONS[S.legion].rival].color, gearLook(), S.name);
  if (NET.guest) {
    if (VOY.zone !== 'home') setZone('home'); // your own voyage waits: you join your friend where they are
    if (state === 'boon') enterPlay(); // your own mission ends here; its blessing screen must not be left open
    endMission();
    LIFE.camps.slice().forEach(removeCamp);
    LIFE.bounty = null;
    wipeField();
    allies.forEach((a) => { a.g.visible = false; });
    NET.stat = null; NET.charm = null;
    toast('Connected. You are on your friend\'s island: fight beside them.', 6000);
  } else toast('Your friend has joined. Enemies are tougher with two of you.', 6000);
  sfx('horn');
  refreshHud();
  coopUi(role === 'host' ? 'Your friend is here.' : 'Connected to your friend.');
}
function coopEnd(why) {
  if (NET.on) {
    const wasGuest = NET.guest;
    NET.on = NET.host = NET.guest = false;
    NET.boons = {}; NET.stat = null; NET.charm = null;
    if (wasGuest) { LIFE.bounty = null; LIFE.bountyCd = 0; }
    dropMate();
    dropGpet();
    if (wasGuest) {
      if (VOY.zone !== 'home') setZone('home');
      wipeField();
      anchor.g.visible = false;
      allies.forEach((a) => { a.g.visible = !a.dead || a.dead < 4; });
      applyMods();
      if (S.qState === 'active') startSpawns();
    }
    toast(why, 6000);
    refreshHud();
  }
  coopUi(why);
}
function netTick(dt, t) {
  NET.sendT -= dt;
  if (NET.sendT <= 0) { NET.sendT = 1 / 15; if (NET.host) sendSnap(); else link.send(['p', pstate()], false); petSend(); }
  if (MATE) updateMate(dt, t);
  updateGpet(dt, t);
  NET.hudT -= dt;
  if (NET.hudT <= 0) {
    NET.hudT = 1;
    if (NET.host) netEv('life', LIFE.bounty ? LIFE.bounty.name : '', LIFE.bounty ? Math.ceil(LIFE.bounty.t) : 0, Math.ceil(Math.max(0, LIFE.bountyCd || 0)), r2(sky.hour));
    refreshHud();
  }
}
// A player went down in co-op. Returns true when it was dealt with here (back to the dock, the fight goes on).
function coopDown() {
  const now = performance.now();
  if (NET.guest) { toast('You were downed. Back to the dock: your friend fights on.'); netEv('down'); return true; }
  NET.downAt = now;
  if (M && S.qState === 'active' && now - NET.mateDownAt < 8000) { netEv('toast', 'Both of you were downed. The mission starts over.'); return false; } // both down: the mission fails as usual
  toast('You were downed. Back to the dock: your friend fights on.');
  netEv('toast', 'Your friend was downed and is back at the dock.');
  return true;
}
function coopUi(text) {
  const live = !!(link && link.role);
  $('coopIdle').hidden = live; $('coopLive').hidden = !live;
  if (text !== undefined) $('coopStatus').textContent = text;
  if (live) $('coopRoom').textContent = link.role === 'host' ? 'Code ' + link.code : 'Room ' + link.code;
}
function getLink() {
  if (!link) link = createLink({ onStatus: (s) => coopUi(s), onOpen: coopStart, onClose: coopEnd, onMsg: onNet });
  return link;
}
$('btnHost').addEventListener('click', () => {
  if (!window.RTCPeerConnection) { coopUi('This browser cannot make a direct connection, so co-op is not available here.'); return; }
  getLink().host(); coopUi();
});
$('btnJoin').addEventListener('click', () => {
  if (!window.RTCPeerConnection) { coopUi('This browser cannot make a direct connection, so co-op is not available here.'); return; }
  getLink().join($('coopCode').value); coopUi();
});
$('coopCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('btnLeave').addEventListener('click', () => { if (link) link.close(); });

// ---------------------------------------------------------------- forge and armoury
let forgeTab = 'upgrade', armouryKind = 'weapons';
const tierOf = (lvl) => Math.floor(lvl / 5);
function openForge() { scrapArm = 0; forgeTab = 'upgrade'; setState('forge'); renderForge(); sfx('ui'); }
function closeForge() { scrapArm = 0; enterPlay(); }
$('btnForgeClose').addEventListener('click', closeForge);
$('tabUpgrade').addEventListener('click', () => { forgeTab = 'upgrade'; renderForge(); });
$('tabArmoury').addEventListener('click', () => { forgeTab = 'armoury'; renderForge(); });
$('tabMods').addEventListener('click', () => { forgeTab = 'mods'; renderForge(); });
$('tabGear').addEventListener('click', () => { forgeTab = 'gear'; renderForge(); });
function renderForge() {
  $('tabUpgrade').classList.toggle('on', forgeTab === 'upgrade');
  $('tabArmoury').classList.toggle('on', forgeTab === 'armoury');
  $('tabMods').classList.toggle('on', forgeTab === 'mods');
  $('tabGear').classList.toggle('on', forgeTab === 'gear');
  $('tabGear').textContent = 'Gear' + (S.gear.length ? ' (' + S.gear.length + '/' + BAG + ')' : '');
  $('tabMods').textContent = 'Trinkets' + (S.mods.length ? ' (' + S.mods.length + '/' + BAG + ')' : '');
  $('forgeWallet').innerHTML = `<b>${fmt(S.bucks)} skybucks</b>${matsHtml()}`;
  let h = '';
  if (forgeTab === 'upgrade') {
    const L = S.level;
    h += `<div class="lvl">Forge level ${L} <small>/ ${MAX_LEVEL}</small></div>
      <div class="bar"><div style="width:${(L / MAX_LEVEL) * 100}%"></div></div>
      <div class="dmg"><span>Damage</span><b>×${damageMul().toFixed(2)}</b></div>`;
    if (L >= MAX_LEVEL) {
      h += '<p><b>Fully forged.</b></p>';
    } else {
      const n = L + 1, cost = upgradeCost(n), need = upgradeNeed(n);
      const okB = S.bucks >= cost, okM = !need || S.mats[need.mat] >= need.count;
      h += `<div class="need${okB ? '' : ' short'}">Cost: ${fmt(cost)} skybucks</div>`;
      if (need) h += `<div class="need${okM ? '' : ' short'}">Needs: ${need.count} ${need.count > 1 ? MATS[need.mat].plural : MATS[need.mat].name} (you have ${S.mats[need.mat]})</div>`;
      if (n % 5 === 0) h += `<div class="need">Unlocks a new glow: <b>${GLOW_TIERS[n / 5].name}</b></div><div class="need">Unlocks for every weapon; on this one: <b>${SKILLS[S.equipped].tiers[n / 5 - 1].name}</b></div>`;
      h += `<p><button class="btn primary" data-act="upgrade"${okB && okM ? '' : ' disabled'}>Upgrade to level ${n}</button></p>`;
    }
    h += '<div class="tiers">' + GLOW_TIERS.slice(1).map((g) => `<div class="${L >= g.level ? 'got' : ''}">Level ${g.level}<br><b>${g.name}</b></div>`).join('') + '</div>';
    const SK = SKILLS[S.equipped], wn = WEAPONS.find((x) => x.id === S.equipped).name;
    h += '<h3 class="skh">' + wn + ': what the forge unlocks</h3><div class="skills">' + SK.tiers.map((s, i) => '<div class="' + (L >= (i + 1) * 5 ? 'got' : '') + '"><small>Level ' + (i + 1) * 5 + '</small><b>' + s.name + '</b><span>' + s.text + '</span></div>').join('') + '</div>';
  } else if (forgeTab === 'mods') {
    h += modsHtml();
  } else if (forgeTab === 'gear') {
    h += gearHtml();
  } else {
    h += '<div class="seg"><button class="' + (armouryKind === 'weapons' ? 'on' : '') + '" data-kind="weapons">Weapons</button><button class="' + (armouryKind === 'gear' ? 'on' : '') + '" data-kind="gear">Gear</button><button class="' + (armouryKind === 'pets' ? 'on' : '') + '" data-kind="pets">Companions</button></div>';
    if (armouryKind === 'pets') h += petsHtml();
    else if (armouryKind === 'gear') {
      h += Object.keys(GEAR_SLOTS).map((k) => {
        const d = GEAR_SLOTS[k];
        return '<div class="grow"><b>' + d.name + '</b><small>Rare and legendary add ' + MOD_STATS[d.stat].label + '.</small>' + GEAR_RECIPES.map((rec, r) =>
          '<div class="gline"><span class="mhead"><em class="r' + r + '">' + RARITY[r].name + '</em></span>' + needHtml(rec) + '<button class="btn small primary" data-craftgear="' + k + '" data-r="' + r + '"' + (canCraft(rec) ? '' : ' disabled') + '>Craft</button></div>').join('') + '</div>';
      }).join('');
    } else h += WEAPONS.map((w) => {
      let btn;
      if (!w.available) btn = '<small>Coming soon</small>';
      else if (S.equipped === w.id) btn = '<button class="btn small" disabled>Equipped</button>';
      else if (S.owned.includes(w.id)) btn = `<button class="btn small primary" data-equip="${w.id}">Equip</button>`;
      else btn = `<button class="btn small primary" data-buy="${w.id}"${canCraft(w) ? '' : ' disabled'}>Craft</button>`;
      const need = w.available && !S.owned.includes(w.id) ? needHtml(w) : '';
      return `<div class="wrow${w.available ? '' : ' soon'}"><div><b>${w.name}</b><small>${w.kind}${w.blurb ? '. ' + w.blurb : ''}</small>${need}</div>${btn}</div>`;
    }).join('');
  }
  $('forgeBody').innerHTML = h;
}
$('forgeBody').addEventListener('change', (e) => {
  if (e.target.id !== 'autoScrap') return;
  S.autoScrap = e.target.checked;
  if (S.autoScrap) scrapWorse(); // what is already in the bag goes by the same rule
  save();
  refreshHud();
  renderForge();
});
$('forgeBody').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.mod) modAction(b.dataset.mod, +b.dataset.id);
  else if (b.dataset.gear) gearAction(b.dataset.gear, +b.dataset.id);
  else if (b.dataset.kind) armouryKind = b.dataset.kind;
  else if (b.dataset.pet) petAction(b.dataset.pet, b.dataset.id);
  else if (b.dataset.craftgear) craftGear(b.dataset.craftgear, +b.dataset.r);
  else if (b.dataset.act === 'upgrade') {
    const n = S.level + 1, cost = upgradeCost(n), need = upgradeNeed(n);
    if (n > MAX_LEVEL || S.bucks < cost || (need && S.mats[need.mat] < need.count)) return;
    S.bucks -= cost;
    if (need) S.mats[need.mat] -= need.count;
    S.level = n;
    sfx('upgrade', { tier: tierOf(n) });
    if (n % 5 === 0) sfx('glow');
    if (n % 5 === 0) toast('Unlocked: ' + SKILLS[S.equipped].tiers[n / 5 - 1].name + ', and a new glow: ' + GLOW_TIERS[n / 5].name, 6000);
  } else if (b.dataset.buy) {
    if (!craft(WEAPONS.find((x) => x.id === b.dataset.buy))) return;
  } else if (b.dataset.equip) {
    if (!S.owned.includes(b.dataset.equip)) return;
    if (S.equipped !== b.dataset.equip) { const ms = mstat(); if (ms) ms.swapped = true; } // changing weapon at the forge is still a swap
    S.equipped = b.dataset.equip;
    buildViewmodel();
    drawn = false;
  }
  save();
  refreshHud();
  renderForge();
});

// ---------------------------------------------------------------- main loop
function updatePlayer(dt) {
  const k = I.keys;
  let mx = I.jx + (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  let mz = -I.jy + (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  if (touchMode && oneHand) {
    // One thumb: with a target you circle it, without one the stick steers.
    // Comfort: a dead zone so small sideways drift does not turn you, a gentle top turn speed, and the turn eases in and out.
    if (!oneHandAssist(dt)) {
      const jt = Math.abs(I.jx) < 0.3 ? 0 : (I.jx - Math.sign(I.jx) * 0.3) / 0.7;
      P.turnV = lerp(P.turnV || 0, jt * 1.7, Math.min(1, dt * 5));
      P.yaw -= P.turnV * dt;
      if (jt) { mx -= I.jx; if (Math.abs(jt) > 0.4 && mz < 0.35 && mz > -0.35) mz = 0.35; } // a sideways push still walks you round the turn
    } else { P.turnV = 0; mx *= 0.55; } // circling a target swings the view, so circle slowly
  }
  const m = Math.hypot(mx, mz);
  if (m > 1) { mx /= m; mz /= m; }
  P.mx = mx; P.mz = mz;
  const wst = wstat(), was = P.blocking;
  P.blocking = I.block && !!wst.guard && P.swingT < 0;
  // A parry needs the guard raised fresh: it must have been down for a moment first.
  if (P.blocking && !was) P.guardT = P.guardDown > 0.25 ? 0 : 9;
  if (P.blocking) { P.guardT += dt; P.guardDown = 0; } else P.guardDown += dt;
  P.iframe -= dt; P.dodgeCd -= dt; P.counter -= dt; P.rushT -= dt;
  if (P.skillCd > 0) { P.skillCd -= dt; if (P.skillCd <= 0) sfx('skillReady'); }
  if (P.seq) {
    P.seq.t -= dt;
    while (P.seq && P.seq.t <= 0) { const q = P.seq; q.fn(q.i++); if (P.seq === q) { if (q.i >= q.n) P.seq = null; else q.t += q.every || 0.01; } }
  }
  comboT -= dt;
  if (comboT <= 0) combo = 0;
  const speed = (P.blocking && !wst.wide ? 3 : wst.shell ? 5 : 6) * (1 + 0.2 * boonN('tail') + modStat('speed'));
  let mvx = 0, mvz = 0; // how far to move this frame, all causes together
  if (P.dashT > 0) { const dk = 0.4 + 1.2 * clamp(P.dashT / 0.2, 0, 1); P.dashT -= dt; mvx += P.dvx * dk * dt; mvz += P.dvz * dk * dt; } // bursts out, eases off
  const sin = Math.sin(P.yaw), cos = Math.cos(P.yaw);
  // Weight: you build up to speed and coast to a stop instead of starting and stopping dead.
  const acc = ease(m > 0.05 ? 12 : 10, dt), kd = Math.exp(-7 * dt);
  P.vx = lerp(P.vx || 0, (-sin * mz + cos * mx) * speed, acc);
  P.vz = lerp(P.vz || 0, (-cos * mz - sin * mx) * speed, acc);
  P.kx = (P.kx || 0) * kd; P.kz = (P.kz || 0) * kd; // shoves: being hit, stepping into a swing
  mvx += (P.vx + P.kx) * dt; mvz += (P.vz + P.kz) * dt;
  // Moved in short steps, each checked against rocks and walls. A dash used to cover over a pace a frame: it could land
  // deep inside a rock and be thrown out the far side, or be passed from rock to rock, which felt like teleporting.
  const hit = (x, z) => { for (const o of obstacles) if (Math.hypot(x - o.x, z - o.z) < o.r + 0.44) return true; return anchor.g.visible && Math.hypot(x - ANCHOR_POS.x, z - ANCHOR_POS.z) < 1.39; };
  const steps = Math.max(1, Math.min(24, Math.ceil(Math.hypot(mvx, mvz) / 0.22)));
  for (let st = 0; st < steps; st++) {
    const px = P.pos.x, pz = P.pos.z, wasFree = !hit(px, pz);
    P.pos.x += mvx / steps; P.pos.z += mvz / steps;
    for (let pass = 0; pass < 2; pass++) {
      for (const o of obstacles) {
        const dx = P.pos.x - o.x, dz = P.pos.z - o.z, d = Math.hypot(dx, dz) || 0.01, min = o.r + 0.45;
        if (d < min) { P.pos.x = o.x + (dx / d) * min; P.pos.z = o.z + (dz / d) * min; }
      }
      if (anchor.g.visible) { const ax = P.pos.x - ANCHOR_POS.x, az = P.pos.z - ANCHOR_POS.z, ad = Math.hypot(ax, az) || 0.01; if (ad < 1.4) { P.pos.x = ANCHOR_POS.x + (ax / ad) * 1.4; P.pos.z = ANCHOR_POS.z + (az / ad) * 1.4; } }
    }
    // Wedged where two rocks meet, or shoved further than one step explains: stay where you stood.
    if (wasFree && (hit(P.pos.x, P.pos.z) || Math.hypot(P.pos.x - px, P.pos.z - pz) > 0.6)) { P.pos.x = px; P.pos.z = pz; P.dashT = 0; break; }
  }
  const sp = Math.hypot(P.vx, P.vz), mv = Math.min(1, sp / 6);
  P.bob += mv * dt * 9;
  P.stepAcc = (P.stepAcc || 0) + sp * dt;
  if (P.stepAcc > 2.3) { P.stepAcc = 0; sfx('step'); }
  P.moving = mv;
  const rr = Math.hypot(P.pos.x, P.pos.z);
  if (rr > ISLAND_R - 0.8) { P.pos.x *= (ISLAND_R - 0.8) / rr; P.pos.z *= (ISLAND_R - 0.8) / rr; }

  P.cd -= dt;
  if (I.attack) tryAttack();
  if (wst.bow) { // hold to draw, let go to loose; a held full draw looses itself
    if (I.attack && P.cd <= 0) {
      if (!P.draw) sfx('bowPull');
      P.draw = Math.min(1, P.draw + dt / (perk('bow', 2) ? 0.55 : 0.85));
      if (P.draw >= 1) P.full += dt;
    }
    if (P.draw > 0 && (!I.attack || P.full > 0.15)) {
      if (P.draw > 0.18) {
        launch('arrow', P.draw);
        if (P.draw >= 1 && perk('bow', 4)) { launch('arrow', 1, { off: 0.07, mul: 0.6, quiet: true }); launch('arrow', 1, { off: -0.07, mul: 0.6, quiet: true }); } // Split Shot
      }
      P.draw = 0; P.full = 0; P.cd = 0.3;
    }
  }
  if (P.swingT >= 0) {
    P.bite = (P.bite || 0) - dt;
    P.swingT += (dt / (P.swingDur || 0.36)) * (P.bite > 0 ? 0.3 : 1); // the blade drags for an instant when it bites
    if (!P.hitDone && P.swingT > 0.42) { P.hitDone = true; meleeHit(); }
    if (P.swingT >= 1) P.swingT = -1;
  }
  P.sinceHurt += dt;
  if (P.sinceHurt > 5 && P.hp < P.maxHp) { P.hp = Math.min(P.maxHp, P.hp + 6 * dt); const pc = Math.round((P.hp / P.maxHp) * 100); if (pc !== P.hpPc) { P.hpPc = pc; $('hpFill').style.width = pc + '%'; } }

  // Interaction prompt.
  const n = nearest(), label = n === 'ship' ? shipLabel() : n === 'rod' ? 'Raise the storm rod' : n === 'dais' ? 'Call the storm echo' : n === 'pylon' ? 'Turn the mirror' : n === 'venn' ? 'Talk to Marshal Venn' : n === 'forge' ? 'Use the forge' : NPCS[n] ? 'Talk to ' + NPCS[n].name : '';
  const pk = (n || '') + (touchMode ? 1 : 0);
  if (pk !== P.promptK) { // only touch the page when the prompt changes
    P.promptK = pk;
    $('prompt').hidden = !n || touchMode;
    if (n) $('prompt').textContent = '[E] ' + label;
    $('btnUse').hidden = !n;
    if (n) $('btnUse').textContent = n === 'forge' ? 'Forge' : n === 'ship' ? 'Ship' : n === 'rod' || n === 'dais' ? 'Use' : n === 'pylon' ? 'Turn' : 'Talk';
  }
}

let last = performance.now(), hurtFade = 0, humYaw = 0, humPitch = 0, humMotion = 0, skyTick = 0, timeScale = 1;
// Camera feel: small sprung kicks, a touch of shake, a lean into strafes, and the weapon trailing the view a little.
// All of it is cosmetic and much gentler in one-hand play.
const CAM = { p: 0, pv: 0, r: 0, rv: 0, trauma: 0, lean: 0, swayX: 0, swayY: 0, yaw: 0, pitch: 0 };
const comfort = () => (touchMode && oneHand ? 0.35 : 1);
function camKick(pitch, roll = 0) { const c = comfort(); CAM.pv += pitch * c; CAM.rv += roll * c; }
function camShake(a) { CAM.trauma = Math.min(1, CAM.trauma + a * comfort()); }
function updateCam(dt) {
  CAM.pv += (-170 * CAM.p - 20 * CAM.pv) * dt; CAM.p += CAM.pv * dt;
  CAM.rv += (-170 * CAM.r - 20 * CAM.rv) * dt; CAM.r += CAM.rv * dt;
  CAM.trauma = Math.max(0, CAM.trauma - dt * 1.8);
  const play = state === 'play', lat = (P.vx || 0) * Math.cos(P.yaw) - (P.vz || 0) * Math.sin(P.yaw);
  CAM.lean = lerp(CAM.lean, play && !(touchMode && oneHand) ? -lat * 0.0035 : 0, ease(8, dt));
  const inv = 1 / Math.max(dt, 0.004);
  CAM.swayY = lerp(CAM.swayY, play ? clamp((P.yaw - CAM.yaw) * inv * 0.012, -0.07, 0.07) : 0, ease(10, dt));
  CAM.swayX = lerp(CAM.swayX, play ? clamp((P.pitch - CAM.pitch) * inv * 0.012, -0.05, 0.05) : 0, ease(10, dt));
  CAM.yaw = P.yaw; CAM.pitch = P.pitch;
}
function blackout() {
  const f = $('fade');
  f.style.transition = 'none'; f.style.opacity = 1;
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = ''; f.style.opacity = 0; }));
}
function step(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05), t = now / 1000;
  last = now;
  // With a friend linked the world cannot stop for a menu: it runs on behind the forge, the pause screen and the rest.
  if (state === 'play' || (NET.on && state !== 'title' && state !== 'create' && state !== 'legion')) {
    timeScale = lerp(timeScale, slowT > 0 ? 0.3 : 1, ease(slowT > 0 ? 30 : 7, dt)); // a parry slows the world for a moment, then it eases back
    const gdt = dt * timeScale;
    slowT -= dt;
    if (state === 'play') updatePlayer(dt);
    updateEnemies(gdt, t);
    updateShots(gdt);
    if (state !== 'boon' && !boonPending) updateMission(gdt);
    updateLife(gdt, t);
    updateLoot(dt, t);
    updatePet(gdt, t);
    if (vmDirty && !P.seq && P.swingT < 0 && !(P.draw > 0)) { vmDirty = false; buildViewmodel(); }
    if (NET.on) netTick(dt, t);
    if (combo !== comboLast) { comboLast = combo; $('combo').hidden = combo < 2; $('combo').textContent = 'x' + combo + ' combo'; }
    $('cross').classList.toggle('hot', P.counter > 0);
    skillHud();
    updateVoyage(gdt, t);
    if (anchor.g.visible) { anchor.crystal.rotation.y = t * 0.8; anchor.ring.rotation.set(Math.PI / 2 + Math.sin(t) * 0.4, t * 0.6, 0); }
  }
  P.block = lerp(P.block, P.blocking && state === 'play' ? 1 : 0, Math.min(1, dt * 14));
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.life -= dt;
    if (tr.life <= 0) { scene.remove(tr.m); tr.m.geometry.dispose(); tracers.splice(i, 1); }
  }
  hurtFade = parseFloat($('hurt').style.opacity || 0);
  if (hurtFade > 0) $('hurt').style.opacity = Math.max(0, hurtFade - dt * 2.5);

  for (let i = sparksFx.length - 1; i >= 0; i--) {
    const f = sparksFx[i];
    f.life -= dt; f.v.y -= 14 * dt;
    f.m.position.addScaledVector(f.v, dt);
    f.m.scale.setScalar(Math.max(0.05, f.life * 3));
    if (f.life <= 0) { scene.remove(f.m); sparksFx.splice(i, 1); }
  }
  W.update(t, dt);
  war.update(t);
  sky.update(dt, t, camera.position, state === 'pause' || state === 'forge' || state === 'dialogue');
  if (audio.ctx) sky.attachAudio(audio.ctx);
  {
    // The blade hums louder and higher the faster it moves: turning, walking or swinging.
    const turn = Math.abs(P.yaw - humYaw) + Math.abs(P.pitch - humPitch);
    humYaw = P.yaw; humPitch = P.pitch;
    const swing = P.swingT >= 0 ? Math.sin(Math.min(1, P.swingT) * Math.PI) : 0;
    humMotion = lerp(humMotion, clamp(turn / Math.max(dt, 0.001) * 0.12 + swing * 0.9, 0, 1), Math.min(1, dt * 12));
    audio.blade(state === 'play' && drawn && VM && !!wstat().melee, humMotion, P.block, S ? tierOf(S.level) : 0);
  }
  skyTick -= dt;
  if (skyTick <= 0) { skyTick = 0.5; $('skyTag').textContent = sky.label; gfx.tidyLamps(); if (tipId && state === 'play' && (tipT -= 0.5) <= 0) { tipSkip.add(tipId); gearTip(); } }

  if (state === 'title') {
    // Slow orbit of the dock behind the title card.
    const a = t * 0.08;
    camera.position.set(Math.cos(a) * 30, 9, Math.sin(a) * 30);
    camera.rotation.set(-0.12, Math.PI / 2 - a, 0);
  } else {
    camera.position.set(P.pos.x, 1.65 + (state === 'play' ? Math.sin(P.bob * 2) * (touchMode && oneHand ? 0.012 : 0.035) * (P.moving || 0) : 0), P.pos.z);
    updateCam(dt);
    const sh = CAM.trauma * CAM.trauma;
    camera.rotation.set(P.pitch + CAM.p + sh * 0.018 * Math.sin(t * 53), P.yaw + sh * 0.018 * Math.sin(t * 41 + 2), CAM.r + CAM.lean + sh * 0.014 * Math.sin(t * 47 + 4));
  }
  if (VM) {
    VM.root.visible = state !== 'title';
    VM.root.position.y = (state === 'create' ? 0.1 : 0) - CAM.p * 0.3;
    VM.root.rotation.set(-CAM.swayX, -CAM.swayY, CAM.swayY * 0.5); // the weapon trails the view as you turn
    VM.squeeze = clamp(Math.tan(camera.fov * Math.PI / 360) * camera.aspect / 0.85, 0.45, 1); // how much of the usual width this screen shows
    const mv = state === 'play' ? (P.moving || 0) : 0;
    VM.animate(dt, t, Math.cos(P.bob) * 0.007 * mv, Math.sin(P.bob * 2) * 0.006 * mv + Math.sin(t * 1.6) * 0.004);
    VM.glow(S ? tierOf(S.level) : 0, t);
  }
  if (state === 'forge' && forgeTab === 'gear') drawPreview(dt);
  gfx.render();
}
// One bad frame must never stop the game: report it and carry on.
// Drawing more often than needed only makes heat: phones are held to 60 pictures a second (many screens ask
// for 120), battery saver to 30, and anything behind a menu to 30.
let lastDraw = 0;
function frameCap() {
  const base = !coarse ? 0 : gfx.level === 0 ? 30 : 60;
  return state === 'play' ? base : 30;
}
// A computer that cannot keep up gets the next lighter graphics level, once, and keeps it for next time.
// Measured on the browser's own frame clock while playing, never while the tab is hidden or unfocused.
let perfLast = 0, perfSum = 0, perfN = 0, perfHold = 6000, perfBad = 0;
function perfWatch(now) {
  const d = now - perfLast;
  perfLast = now;
  if (!gfxAuto || (gfx.level === 0 && gfx.scale < 1) || state !== 'play' || document.hidden || !document.hasFocus() || now < perfHold || d > 1000) { perfSum = perfN = 0; return; }
  perfSum += d;
  if (++perfN < 100) return;
  const avg = perfSum / perfN;
  perfSum = perfN = 0;
  // High gives way below 37 pictures a second. Light gives way only below 25, because battery saver itself draws 30.
  // One slow stretch can be a passing hitch, so it takes two in a row.
  if (avg < (gfx.level === 2 ? 27 : 40)) { perfBad = 0; return; }
  if (++perfBad < 2) return;
  perfBad = 0;
  if (gfx.level === 0) { gfx.setScale(0.75); try { localStorage.setItem(GFX_AUTO + '-s', '1'); } catch (e) { /* ignore */ } return; }
  gfx.setQuality(gfx.level - 1);
  perfHold = now + 6000; // the change itself costs a moment: do not judge the new level by it
  try { localStorage.setItem(GFX_AUTO, ['saver', 'low', 'high'][gfx.level]); } catch (e) { /* ignore */ }
  gfxLabel();
  gain($('btnGfx').textContent, '#9fd8ff', 'gfx', 4500);
}
function frame(now) {
  requestAnimationFrame(frame);
  perfWatch(now);
  const cap = frameCap();
  if (cap && now - lastDraw < 1000 / cap - 2) return;
  lastDraw = now;
  try { step(now); } catch (err) { console.error(err); }
}

// ---------------------------------------------------------------- the voyage: the skyship, and the islands beyond the dock
// Every island sits where the dock sits: sailing puts one island's scenery away and brings the other's out, so
// everything that knows the island is forty paces across keeps working.
const ship = buildShip(), reef = buildReef(), vault = buildVault();
vault.g.visible = false;
scene.add(vault.g);
scene.add(ship.g);
reef.g.visible = false;
scene.add(reef.g);
const shipMark = new THREE.Group();
shipMark.position.set(SHIP_POS.x, 0, SHIP_POS.z);
{
  const gem = mesh(new THREE.OctahedronGeometry(0.3, 0), hdr(0x7fd4ff, 2.6), 0, 4.2, 0, shipMark);
  gem.scale.y = 1.6;
  const bm = mesh(new THREE.CylinderGeometry(0.35, 0.9, 60, 16, 1, true), softGlow(0x7fd4ff, 0.55, 1.4), 0, 34, 0, shipMark);
  bm.material.side = THREE.DoubleSide; bm.material.fog = false;
}
shipMark.visible = false;
scene.add(shipMark);
// Lit when the ship is the next step: something to repair, somewhere new to sail, or the way home from a finished island.
function shipBeacon() {
  const ch = S && S.legion ? voyCh() : 0;
  shipMark.visible = !NET.guest && (VOY.zone === 'home' ? ch >= 1 && ch <= 3 && S.qState !== 'active' : VOY.phase === 'done');
}
{ // the mooring is kept clear of the home island's rocks
  for (const o of homeObjs.slice()) if (o.isMesh && Math.hypot(o.position.x - SHIP_POS.x, o.position.z - SHIP_POS.z) < 5 && Math.hypot(o.position.x, o.position.z) > 20) { scene.remove(o); homeObjs.splice(homeObjs.indexOf(o), 1); }
  for (let i = obstacles.length - 1; i >= 0; i--) if (Math.hypot(obstacles[i].x - SHIP_POS.x, obstacles[i].z - SHIP_POS.z) < 5.5) obstacles.splice(i, 1);
}
// The voyage's line in the quest list: [title, what to do next].
function voyHud() {
  if (!S || !S.legion) return null;
  const ch = voyCh();
  if (NET.guest) return VOY.zone === 'home' ? null : [NET.hud[0] || ZONES[VOY.zone].name, NET.hud[1] || ''];
  if (!ch) return null;
  if (ch === 1) return ['First Sail', 'Repair the skyship · ' + SHIP_COST.ion + ' Ion, ' + SHIP_COST.bucks + ' skybucks'];
  if (VOY.zone === 'reef') {
    if (VOY.phase === 'done') return ['Stormbreak Reef', 'Return to the ship'];
    if (VOY.phase === 'boss') return ['The Storm Shard', 'Defeat the Tempest Warden'];
    if (VOY.wave) return ['The Storm Shard', 'Hold the rod · ' + (VOY.wave.queue.length + enemies.filter((e) => !e.dead).length) + ' left'];
    return ['The Storm Shard', 'Raise the storm rods ' + VOY.rods.filter((x) => x === 2).length + '/3'];
  }
  if (VOY.zone === 'vault') {
    if (VOY.phase === 'done') return ['The Hollow Vault', 'Return to the ship'];
    if (VOY.phase === 'boss') return ['What the Vault Remembers', !VOY.boss ? 'The vault opens' : vault.lit ? 'Fight the Keeper on the lit seal' : 'Relight the seal'];
    return ['What the Vault Remembers', 'Carry the light to the door'];
  }
  if (ch === 2) return ['The Storm Shard', 'Sail to Stormbreak Reef'];
  if (ch === 3) return ['What the Vault Remembers', 'Sail to the Hollow Vault'];
  return ['The Sundered Sky', 'Chart incomplete'];
}
const shipLabel = () => (NET.guest ? 'The skyship' : voyCh() === 1 ? 'Repair the skyship' : voyCh() >= 2 ? 'Board the skyship' : 'Look at the skyship');
function useShip() {
  const ch = voyCh();
  if (NET.guest) { toast('Your friend steers the ship.'); return; }
  if (!ch) { toast('A grounded skyship. Marshal Venn may have plans for it.'); return; }
  if (ch === 1) {
    if (S.bucks < SHIP_COST.bucks || S.mats.ion < SHIP_COST.ion) { toast('Repairs need ' + SHIP_COST.ion + ' Ion Shards and ' + SHIP_COST.bucks + ' skybucks.'); return; }
    S.bucks -= SHIP_COST.bucks; S.mats.ion -= SHIP_COST.ion; S.voy.ch = 2;
    ship.setFit(true);
    sfx('craft'); sfx('upgrade');
    popup('Skyship repaired');
    save(); refreshHud();
    return;
  }
  openMap();
}
function openMap() {
  setState('npc');
  $('npcName').textContent = 'Sky map';
  $('npcWallet').textContent = ''; $('npcText').textContent = '';
  let h = '';
  const ch = voyCh();
  for (const id in ZONES) {
    const z = ZONES[id], here = id === VOY.zone, open = id !== 'vault' || ch >= 3;
    h += '<div class="wrow' + (open ? '' : ' soon') + '"><div><b>' + z.name + '</b><small>' + (here ? 'You are here' : open ? z.note : 'Chart incomplete') + '</small></div><div class="acts"><button class="btn small" data-sail="' + id + '"' + (here || !open ? ' disabled' : '') + '>Set sail</button></div></div>';
  }
  $('npcBody').innerHTML = h;
}
$('npcBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sail]');
  if (!b || b.disabled || NET.guest) return;
  if (M && S.qState === 'active') { $('npcText').textContent = 'Finish Venn\'s orders first.'; return; }
  sail(b.dataset.sail);
});
function sail(id) {
  if (!ZONES[id] || (id === 'vault' && voyCh() < 3) || id === VOY.zone) return;
  sfx('horn');
  setZone(id);
  if (NET.host) netEv('zone', id);
  enterPlay();
  popup(ZONES[id].name);
}
// Put one island away and bring the other out. Runs on both sides of a co-op game.
function setZone(id) {
  if (id === VOY.zone) return;
  blackout();
  const leaving = VOY.zone;
  VOY.zone = id;
  // whatever was fighting here stays here
  if (NET.guest) wipeField();
  else if (leaving === 'home') { // the dock's own camps and stragglers wait for you
    VOY.parked = enemies.filter((e) => e.amb && !e.dead);
    for (const e of enemies) scene.remove(e.g);
    enemies.length = 0; clearEnemies();
  } else {
    for (const e of enemies) scene.remove(e.g);
    enemies.length = 0; clearEnemies();
    if (id === 'home') { // only the dock gets its stragglers back
      for (const e of VOY.parked) { enemies.push(e); scene.add(e.g); if (NET.host) link.send(spawnInfo(e), true); }
      VOY.parked = [];
    }
  }
  for (const l of loot) scene.remove(l.g);
  loot.length = 0;
  const home = id === 'home';
  for (const o of homeObjs) { if (home) o.visible = o.userData.hv !== false; else { o.userData.hv = o.visible; o.visible = false; } }
  for (const k in NPCS) NPCS[k].g.visible = home;
  allies.forEach((a) => { a.g.visible = home && !NET.guest && !a.dead; });
  LIFE.camps.forEach((c) => { c.g.visible = home; });
  anchor.g.visible = false;
  reef.g.visible = id === 'reef'; vault.g.visible = id === 'vault';
  // the ground underfoot changes with the island
  if (leaving === 'home') VOY.homeObs = obstacles.splice(0, obstacles.length);
  else obstacles.length = 0;
  obstacles.push(...(home ? VOY.homeObs : id === 'vault' ? vault.obstacles : reef.obstacles));
  // each island has its own sky; yours comes back when you sail home
  if (VOY.weather === null) { VOY.weather = sky.weatherMode; VOY.time = sky.timeMode; }
  if (home) { sky.weatherMode = VOY.weather; sky.timeMode = VOY.time; VOY.weather = VOY.time = null; }
  else if (id === 'vault') { sky.weatherMode = 'mist'; sky.timeMode = 20.5; }
  else { sky.weatherMode = S.voy && S.voy.reefDone ? 'windy' : 'rain'; sky.timeMode = VOY.time; }
  P.pos.copy(LANDING); P.yaw = 0; P.pitch = 0; P.vx = P.vz = P.kx = P.kz = 0;
  if (PET) PET.g.position.set(P.pos.x + 1.2, PET.g.position.y, P.pos.z + 0.6);
  VOY.boss = null; VOY.wave = null;
  if (id === 'reef') reefEnter();
  if (id === 'vault') vaultEnter();
  $('bossBar').hidden = true;
  refreshHud();
}
// ---- Stormbreak Reef: lightning walks the island; raise three rods to tame it, then face what guards the shard.
const WAVES = [['raider', 'raider', 'drone', 'raider', 'raider'], ['raider', 'drone', 'raider', 'marksman', 'raider', 'drone', 'raider'], ['raider', 'bulwark', 'drone', 'raider', 'mender', 'raider', 'drone', 'raider']];
function reefEnter() {
  const done = !!(S.voy && S.voy.reefDone);
  Object.assign(VOY, { phase: done ? 'done' : 'rods', wave: null, zapT: 4, boss: null, bossT: 0, callT: 5, sum: 0 });
  VOY.rods = done ? [2, 2, 2] : [0, 0, 0];
  VOY.rods.forEach((st, i) => reef.setRod(i, st));
  for (const k of VOY.marks) reef.unmark(k.k);
  VOY.marks.length = 0; reef.clearMarks();
  reef.freeShard(done);
  questHpMul = 1 + 0.05 * ((S.plv || 1) - 1);
  if (!done && !NET.guest) hintOnce('reef');
}
function voyNear() {
  if (NET.guest) return null;
  if (VOY.zone === 'vault') { for (let i = 0; i < 3; i++) if (Math.hypot(P.pos.x - PYLON_POS[i].x, P.pos.z - PYLON_POS[i].z) < 3.2) { VOY.nearPyl = i; return 'pylon'; } return null; }
  if (VOY.zone !== 'reef') return null;
  if (VOY.phase === 'rods' && !VOY.wave) for (let i = 0; i < 3; i++) if (VOY.rods[i] === 0 && Math.hypot(P.pos.x - ROD_POS[i].x, P.pos.z - ROD_POS[i].z) < 3.4) { VOY.nearRod = i; return 'rod'; }
  if (VOY.phase === 'done' && Math.hypot(P.pos.x, P.pos.z) < 5) return 'dais';
  return null;
}
function voyUse(n) {
  if (n === 'pylon') { turnPylon(VOY.nearPyl); return; }
  if (n === 'rod') {
    const i = VOY.nearRod;
    VOY.rods[i] = 1; reef.setRod(i, 1); netEv('rod', i, 1);
    VOY.wave = { i, queue: WAVES[VOY.rods.filter((x) => x === 2).length].slice(), t: 1.2 };
    sfx('horn'); popup('Hold the rod');
  } else if (n === 'dais') { VOY.phase = 'boss'; VOY.bossT = 1.5; sky.weatherMode = 'rain'; sfx('horn'); }
  refreshHud();
}
function addMark(x, z, rad, delay, fromNet) {
  VOY.marks.push({ x, z, r: rad, t: delay, k: reef.mark(x, z, rad) });
  if (NET.host && !fromNet) netEv('zap', r2(x), r2(z), rad, delay);
}
function rodStrike(i) { // a raised rod drinks the bolt: light and noise, no harm
  reef.strike(ROD_POS[i].x, ROD_POS[i].z, 6.1);
  if (Math.random() < 0.6) sfx('thunder');
}
function landStrike(k) {
  reef.strike(k.x, k.z);
  reef.unmark(k.k);
  const dp = Math.hypot(P.pos.x - k.x, P.pos.z - k.z);
  sfx('thunder');
  burst(k.x, 0.4, k.z, 0xd8ccff, 10);
  if (dp < 16) camShake(dp < 6 ? 0.6 : 0.25);
  if (dp < k.r && state === 'play') hurtPlayer(Math.max(16, P.maxHp * 0.2), k.x, k.z, null, true);
  if (!NET.guest) { // the storm does not take sides: lure it onto them
    arcing = true;
    for (const e of enemies.slice()) if (!e.dead && !e.boss && Math.hypot(e.g.position.x - k.x, e.g.position.z - k.z) < k.r + 0.4) hurtEnemy(e, 110 * (1 + 0.04 * ((S.plv || 1) - 1)), 0, 0);
    arcing = false;
  }
}
const rodNear = (x, z) => { for (let i = 0; i < 3; i++) if (VOY.rods[i] === 2 && Math.hypot(x - ROD_POS[i].x, z - ROD_POS[i].z) < 7) return i; return -1; };
function stormAt(x, z, rad, delay) { // a bolt aimed here: a raised rod nearby takes it instead
  const i = rodNear(x, z);
  if (i >= 0) { rodStrike(i); if (NET.host) netEv('zrod', i); } else addMark(x, z, rad, delay);
}
function spawnWarden() {
  const e = spawnEnemy('captain', { elite: 'storm', at: { x: 0, z: 0 } });
  e.boss = true; e.noFlinch = true; e.name = 'Tempest Warden';
  e.hp = e.maxHp = 2300 * (1 + 0.07 * ((S.plv || 1) - 1)) * (NET.host ? 1.5 : 1);
  e.scale *= 1.45; e.g.scale.setScalar(e.scale);
  e.def.r *= 1.3; e.def.bucks = 400; e.def.dmg *= 1.25;
  netEv('boss', e.id);
  VOY.boss = e; VOY.sum = 0; VOY.callT = 4;
  popup('The Tempest Warden');
  sfx('horn');
}
function updateVoyage(dt, t) {
  ship.update(t);
  if (VOY.zone === 'vault') { updateVault(dt, t); return; }
  if (VOY.zone !== 'reef') return;
  reef.update(t, dt);
  for (let i = VOY.marks.length - 1; i >= 0; i--) { const k = VOY.marks[i]; k.t -= dt; if (k.t <= 0) { VOY.marks.splice(i, 1); landStrike(k); } }
  const b = VOY.boss;
  if (b && !b.dead) { $('bossBar').hidden = false; $('bossName').textContent = 'Tempest Warden'; $('bossFill').style.width = clamp((b.hp / b.maxHp) * 100, 0, 100) + '%'; }
  else if (!$('bossBar').hidden) $('bossBar').hidden = true;
  if (NET.guest || state === 'boon') return;
  hudT -= dt;
  if (hudT <= 0) { hudT = 0.3; refreshHud(); }
  if (VOY.phase === 'done') return;
  // the storm hunts whoever is on the island
  VOY.zapT -= dt;
  if (VOY.zapT <= 0) {
    VOY.zapT = (VOY.phase === 'boss' ? 2.6 : VOY.wave ? 2.3 : 4.2) * (0.7 + Math.random() * 0.6);
    const who = MATE && Math.random() < 0.5 ? MATE.g.position : P.pos, a = Math.random() * 6.283, d = Math.random() * 2.6;
    stormAt(who.x + Math.cos(a) * d, who.z + Math.sin(a) * d, 2.8, 1.3);
    if (Math.random() < 0.5) { const a2 = Math.random() * 6.283, d2 = 6 + Math.random() * 22; stormAt(Math.cos(a2) * d2, Math.sin(a2) * d2, 2.8, 1.3); } // and strays
  }
  const w = VOY.wave;
  if (w) {
    w.t -= dt;
    const live = enemies.filter((e) => !e.dead).length;
    if (w.queue.length && w.t <= 0 && live < 5) { w.t = 1.3; const e = spawnEnemy(w.queue.shift(), w.i === 2 && Math.random() < 0.25 ? { elite: 'storm' } : {}); e.hate = 99; }
    if (!w.queue.length && !live) {
      VOY.wave = null; VOY.rods[w.i] = 2; reef.setRod(w.i, 2); netEv('rod', w.i, 2);
      sfx('upgrade'); popup('Rod raised');
      P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.3);
      if (VOY.rods.every((x) => x === 2)) { VOY.phase = 'boss'; VOY.bossT = 3; }
      refreshHud();
    }
  }
  if (VOY.phase === 'boss' && !b) { VOY.bossT -= dt; if (VOY.bossT <= 0) spawnWarden(); }
  if (b && !b.dead) {
    VOY.callT -= dt;
    if (VOY.callT <= 0) { // the Warden calls the sky down around its target
      VOY.callT = 6.5;
      const who = MATE && Math.random() < 0.5 ? MATE.g.position : P.pos, a = Math.random() * 6.283;
      sfx('windup');
      addMark(who.x, who.z, 3, 1.1);
      for (let i = 0; i < 3; i++) addMark(who.x + Math.cos(a + i * 2.09) * 4.6, who.z + Math.sin(a + i * 2.09) * 4.6, 2.6, 1.5 + i * 0.25);
    }
    const f = b.hp / b.maxHp;
    if ((f < 0.66 && VOY.sum < 1) || (f < 0.33 && VOY.sum < 2)) { VOY.sum++; for (let i = 0; i < 3; i++) spawnEnemy('drone', { at: b.g.position }); popup('Storm wisps'); }
  }
}
function wardenDown() {
  if (VOY.zone !== 'reef' || VOY.phase === 'done' || NET.guest) return;
  const first = !S.voy.reefDone;
  VOY.phase = 'done'; VOY.boss = null;
  for (const k of VOY.marks) reef.unmark(k.k);
  VOY.marks.length = 0;
  for (const e of enemies.slice()) if (!e.dead) { arcing = true; hurtEnemy(e, 1e6, 0, 0, true); arcing = false; }
  reef.freeShard(true);
  sky.weatherMode = 'windy';
  sfx('relic');
  const r = first ? { bucks: 1500, void: 3, core: 2 } : { bucks: 500, void: 1 };
  if (first) {
    S.voy.reefDone = true; S.voy.storm = true; if (S.voy.ch < 3) S.voy.ch = 3;
    popup('Storm Shard recovered');
    toast('Storm relic: your blows arc to a second enemy.', 8000);
    toast('A chart fragment was in the cage. It names the Hollow Vault.', 8000);
  } else popup('Storm echo beaten');
  toast('Reward: ' + give(r) + questXp(r, first ? 1 : 0.6), 6000);
  rewardGear(first ? 1 : 0.6, first ? 2 : 1);
  netEv('reward', first ? 'The Storm Shard' : 'Storm echo', r, first ? 1 : 0);
  save(); refreshHud();
}
function voyDowned() {
  toast('You were downed. Back to the landing.');
  clearEnemies();
  if (VOY.zone === 'vault') VOY.woke = [0, 0, 0];
  if (VOY.boss && !VOY.boss.dead) { enemies.push(VOY.boss); scene.add(VOY.boss.g); VOY.boss.hp = VOY.boss.maxHp; VOY.sum = 0; }
  if (VOY.wave) { VOY.rods[VOY.wave.i] = 0; reef.setRod(VOY.wave.i, 0); netEv('rod', VOY.wave.i, 0); VOY.wave = null; }
}
// ---- The Hollow Vault: carry the light round three mirrors to open the door, then fight what comes out of it
// on the lit seal, the only place its stone gives way.
const STONE = 0xb9b2a2;
const pylSend = () => netEv('pyl', VOY.pyl[0], VOY.pyl[1], VOY.pyl[2], VOY.phase === 'puzzle' ? 0 : 1);
function dropDoor() { for (const o of vault.doorOb) { const i = obstacles.indexOf(o); if (i >= 0) obstacles.splice(i, 1); } }
function vaultEnter() {
  const done = !!(S.voy && S.voy.vaultDone);
  Object.assign(VOY, { phase: done ? 'done' : 'puzzle', boss: null, bossT: 0, knockT: 12, woke: [0, 0, 0] });
  VOY.pyl = done ? PYLON_GOAL.slice() : [3, 1, 2];
  vault.trace(VOY.pyl);
  vault.setOpen(false);
  if (done) { vault.setOpen(true); dropDoor(); }
  questHpMul = 1 + 0.05 * ((S.plv || 1) - 1);
  if (!done && !NET.guest) hintOnce('vault');
}
function turnPylon(i) {
  VOY.pyl[i] = (VOY.pyl[i] + 1) % 4;
  sfx('craft');
  const lit = vault.trace(VOY.pyl);
  if (!VOY.woke[i] && VOY.phase === 'puzzle') { // each mirror has its guards
    VOY.woke[i] = 1;
    for (let k = 0; k < 2; k++) { const a = Math.random() * 6.283, e = spawnEnemy(k ? 'raider' : 'bulwark', { arche: 'brute', rival: STONE, at: { x: PYLON_POS[i].x + Math.cos(a) * 4, z: PYLON_POS[i].z + Math.sin(a) * 4 } }); e.hate = 99; }
    popup('Sentinels wake');
  }
  if (lit && VOY.phase === 'puzzle') { VOY.phase = 'boss'; VOY.bossT = 3; vault.setOpen(true); dropDoor(); sfx('relic'); popup('The vault opens'); }
  else if (lit) sfx('upgrade');
  pylSend();
  refreshHud();
}
function spawnKeeper() {
  const e = spawnEnemy('captain', { elite: 'juggernaut', rival: STONE, at: { x: 0, z: -23 } });
  e.boss = true; e.keeper = true; e.noFlinch = true; e.name = 'Vault Keeper';
  e.hp = e.maxHp = 2000 * (1 + 0.07 * ((S.plv || 1) - 1)) * (NET.host ? 1.5 : 1);
  e.scale *= 1.5; e.g.scale.setScalar(e.scale);
  e.def.r *= 1.3; e.def.bucks = 500; e.def.dmg *= 1.3; e.def.speed *= 0.85;
  e.hate = 99;
  netEv('boss', e.id);
  VOY.boss = e; VOY.knockT = 12;
  popup('The Vault Keeper');
  sfx('horn');
}
function updateVault(dt, t) {
  vault.update(t, dt);
  const b = VOY.boss;
  if (b && !b.dead) { $('bossBar').hidden = false; $('bossName').textContent = 'Vault Keeper'; $('bossFill').style.width = clamp((b.hp / b.maxHp) * 100, 0, 100) + '%'; }
  else if (!$('bossBar').hidden) $('bossBar').hidden = true;
  if (NET.guest || state === 'boon') return;
  hudT -= dt;
  if (hudT <= 0) { hudT = 0.3; refreshHud(); }
  if (VOY.phase !== 'boss') return;
  if (!b) { VOY.bossT -= dt; if (VOY.bossT <= 0) spawnKeeper(); return; }
  if (b.dead) return;
  VOY.knockT -= dt;
  if (VOY.knockT <= 0) {
    if (!vault.lit) { VOY.knockT = 4; return; } // it waits for the light to come back before breaking it again
    VOY.knockT = 14;
    const i = Math.floor(Math.random() * 3);
    VOY.pyl[i] = (VOY.pyl[i] + 1 + Math.floor(Math.random() * 3)) % 4;
    vault.trace(VOY.pyl);
    pylSend();
    burst(PYLON_POS[i].x, 2.2, PYLON_POS[i].z, 0xffe3a0, 10);
    sfx('fail'); popup('The light breaks');
  }
}
function keeperDown() {
  if (VOY.zone !== 'vault' || VOY.phase === 'done' || NET.guest) return;
  const first = !S.voy.vaultDone;
  VOY.phase = 'done'; VOY.boss = null;
  for (const e of enemies.slice()) if (!e.dead) { arcing = true; hurtEnemy(e, 1e6, 0, 0, true); arcing = false; }
  VOY.pyl = PYLON_GOAL.slice(); vault.trace(VOY.pyl); pylSend();
  sfx('relic');
  const r = first ? { bucks: 2000, void: 3, core: 3 } : { bucks: 500, void: 1 };
  if (first) {
    S.voy.vaultDone = true; if (S.voy.ch < 4) S.voy.ch = 4;
    popup('The vault is open');
    const k = Object.keys(RELICS).find((x) => { const w = WEAPONS.find((q) => q.relic === x); return w && !S.owned.includes(w.id) && !(S.relics[x] > 0); });
    if (k) { S.relics[k] = 1; toast('From the vault: ' + RELICS[k].name + '. The forge can now craft the ' + WEAPONS.find((q) => q.relic === k).name + '.', 9000); }
    setTimeout(() => { if (state === 'play' && VOY.zone === 'vault') dialogue(VAULT_RECORD.concat(VAULT_CREED[S.legion] || []), null, 'The Vault Record'); }, 2600);
  }
  toast('Reward: ' + give(r) + questXp(r, first ? 1 : 0.6), 6000);
  rewardGear(first ? 1 : 0.6, first ? 2 : 1);
  netEv('reward', 'The Hollow Vault', r, first ? 1 : 0);
  save(); refreshHud();
}
const VAULT_RECORD = [
  'One record, cut into the stone on the night of the Sundering.',
  'The Heart was not attacked. Its own Wardens opened it, to share its strength between the islands before it failed on its own.',
  'They could not agree how. It broke in their hands while they argued.',
];
const VAULT_CREED = {
  aegis: ['One guard could have held it. That is what the Concord takes from this.'],
  drift: ['They tried to share it and were stopped. The Drift was right to trust no single keeper.'],
  ashen: ['Even its keepers knew it could not last. The Vow was right: it has to be made anew.'],
};
function stormArc(e, dmg) { // the Storm relic
  let best = null, bd = 6.5;
  for (const o of enemies) { if (o === e || o.dead) continue; const dd = Math.hypot(o.g.position.x - e.g.position.x, o.g.position.z - e.g.position.z); if (dd < bd) { bd = dd; best = o; } }
  if (!best) return;
  petBolt(e.g.position.x, e.type === 'drone' ? e.g.position.y : 1.2, e.g.position.z, best.g.position.x, best.type === 'drone' ? best.g.position.y : 1.2, best.g.position.z, 0xb9a6ff);
  arcing = true; hurtEnemy(best, dmg * 0.35, 0, 0); arcing = false;
}

// ---------------------------------------------------------------- boot
if (touchMode) document.body.classList.add('touch');
setState('title');
ship.setFit(!!S && voyCh() >= 2);
if (TEST) window.__game = { gfx, vault, turnPylon, keeperDown, VOY, reef, ship, setZone, useShip, voyUse, addMark, wardenDown, camera, get S() { return S; }, get PET() { return PET; }, get GPET() { return GPET; }, updateGpet, togglePet, petAction, setTouch: setTouchMode, LIFE, allies, NPCS, openNpc, startBounty, talkDeserter, get M() { return M; }, get combo() { return combo; }, dodge, pickBoon, startMission, obstacles, step, CAM, cloud, NET, get MATE() { return MATE; }, get link() { return link; }, onNet, coopStart, coopEnd, loot, dropLoot, rollMod, rollGear, modStat, useSkill, spawnEnemy, perk, hurtEnemy, sky, audio, P, I, enemies, setState, enterPlay, buildViewmodel, save, refreshHud, interact, openForge, startSpawns };
requestAnimationFrame(frame);
