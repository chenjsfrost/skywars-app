// Sixty years of siege: barricades, craters, wrecks, a watchtower, the legion's garrison, and the props for camps and NPCs.
import { THREE, rng, SURF, surfMat, std, metal, cloth, hdr, softGlow, mesh, rbox, sphere, cyl, limb, shadows, radialTexture, bakeDeep } from './gfx.js?v=67f21fe8';

const polar = (deg, r) => ({ x: Math.cos((deg * Math.PI) / 180) * r, z: Math.sin((deg * Math.PI) / 180) * r });
let woodM = null, ironM = null;
const wood = () => woodM || (woodM = std(0x5b4733, { roughness: 0.95 }));
const iron = () => ironM || (ironM = metal(0x4a4f5a, 0.55));

export function tent(color, s = 1) {
  const g = new THREE.Group(), mat = cloth(color, 2, 2, { side: THREE.DoubleSide });
  const body = mesh(new THREE.ConeGeometry(1.5 * s, 1.7 * s, 4, 1, true), mat, 0, 0.85 * s, 0, g);
  body.rotation.y = Math.PI / 4; body.scale.set(1, 1, 1.35);
  mesh(cyl(0.04, 0.04, 1.9 * s, 8), wood(), 0, 0.95 * s, 0, g);
  return { g, mat };
}
export function campfire() {
  const g = new THREE.Group(), stone = std(0x55534f, { roughness: 1 });
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; mesh(new THREE.DodecahedronGeometry(0.14, 0), stone, Math.cos(a) * 0.5, 0.08, Math.sin(a) * 0.5, g); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; limb([Math.cos(a) * 0.4, 0.06, Math.sin(a) * 0.4], [-Math.cos(a) * 0.15, 0.3, -Math.sin(a) * 0.15], 0.055, wood(), g); }
  const flame = new THREE.Group();
  g.add(flame);
  mesh(new THREE.ConeGeometry(0.2, 0.6, 8), hdr(0xff8a2a, 3), 0, 0.42, 0, flame);
  mesh(new THREE.ConeGeometry(0.11, 0.4, 8), hdr(0xffd98a, 3.5), 0.05, 0.36, 0.04, flame);
  mesh(sphere(0.6), softGlow(0xff7a2a, 0.7, 2), 0, 0.45, 0, flame);
  return { g, flame };
}
function crate(s, parent, x, z, ry = 0, y = 0) {
  const c = mesh(rbox(s, s, s, 0.03), wood(), x, y + s / 2, z, parent);
  c.rotation.y = ry;
  mesh(rbox(s * 1.02, s * 0.12, s * 1.02, 0.01), iron(), x, y + s * 0.5, z, parent).rotation.y = ry;
  return c;
}
function barrel(parent, x, z) {
  mesh(cyl(0.3, 0.27, 0.8, 14), wood(), x, 0.4, z, parent);
  for (const y of [0.15, 0.65]) mesh(new THREE.TorusGeometry(0.3, 0.02, 6, 16), iron(), x, y, z, parent).rotation.x = Math.PI / 2;
}
function barricade() {
  const g = new THREE.Group();
  limb([-1.3, 0.72, 0], [1.3, 0.72, 0], 0.09, wood(), g);
  for (let i = 0; i < 4; i++) {
    const x = -0.95 + i * 0.63;
    limb([x, 0, -0.6], [x + 0.08, 1.3, 0.55], 0.06, wood(), g);
    limb([x, 0, 0.6], [x - 0.08, 1.3, -0.55], 0.06, wood(), g);
  }
  for (let i = 0; i < 3; i++) mesh(rbox(0.75, 0.24, 0.4, 0.1), cloth(0x6b6252, 1, 1), -0.8 + i * 0.8, 0.12, 0.75, g); // sandbags
  return g;
}
// A weapon left standing in the ground. helm: a helmet hung on it, as a grave marker.
function plantedBlade(r, helm, glow) {
  const g = new THREE.Group(), dead = std(0x7d828c, { roughness: 0.45, metalness: 0.7 });
  mesh(cyl(0.022, 0.022, 0.3, 8), iron(), 0, 0.95, 0, g);
  mesh(rbox(0.3, 0.045, 0.06, 0.01), iron(), 0, 0.8, 0, g);
  mesh(sphere(0.035, 8, 6), iron(), 0, 1.11, 0, g);
  mesh(rbox(0.09, 0.8, 0.016, 0.004), glow ? hdr(glow, 0.9) : dead, 0, 0.4, 0, g);
  if (helm) mesh(new THREE.PlaneGeometry(0.09, 0.42), helm, 0.07, 0.6, 0.02, g).rotation.z = 0.25; // a legion ribbon tied to the hilt
  g.rotation.set((r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5);
  return g;
}

export function buildWarDecor(scene, W) {
  const r = rng(11), rivalMats = [], smokes = [], flames = [], obs = W.obstacles;
  const add = (g, x, z, ry = 0, rad = 0) => { g.position.set(x, 0, z); g.rotation.y = ry; scene.add(shadows(bakeDeep(g), true, true)); if (rad) obs.push({ x, z, r: rad }); return g; };
  const scorchM = new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false });
  const scorch = (x, z, s, y = 0.045) => { const m = mesh(new THREE.CircleGeometry(s, 20), scorchM, x, y, z, scene); m.rotation.x = -Math.PI / 2; };
  const rockM = surfMat(SURF.rock, 1, 1);
  const free = (x, z, pad) => Math.hypot(x, z) > 11 && !obs.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + pad);
  const spot = (minR, maxR, pad) => { for (let i = 0; i < 30; i++) { const a = r() * 6.283, d = minR + r() * (maxR - minR), x = Math.cos(a) * d, z = Math.sin(a) * d; if (free(x, z, pad)) return { x, z }; } return polar(r() * 360, maxR); };

  // Barricade ring around the dock, with gaps to the south, at the garrison and for the trader.
  for (const deg of [15, 45, 165, 225, 255, 285, 345]) { const p = polar(deg, 11.6); add(barricade(), p.x, p.z, -((deg * Math.PI) / 180) + Math.PI / 2, 1.15); }

  // Watchtower.
  {
    const g = new THREE.Group(), p = polar(135, 12.6), flag = cloth(0x888888, 1, 2, { side: THREE.DoubleSide });
    W.legionMats.push(flag);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { limb([x * 1.1, 0, z * 1.1], [x * 0.85, 3.4, z * 0.85], 0.08, wood(), g); limb([x * 0.85, 3.4, z * 0.85], [x * 0.85, 4.6, z * 0.85], 0.05, wood(), g); }
    limb([-1.05, 0.9, -1.05], [0.95, 2.6, -0.95], 0.045, wood(), g); limb([1.05, 0.9, 1.05], [-0.95, 2.6, 0.95], 0.045, wood(), g);
    mesh(rbox(2.1, 0.12, 2.1, 0.03), wood(), 0, 3.4, 0, g);
    for (const s of [-1, 1]) { mesh(rbox(2.1, 0.08, 0.08, 0.02), wood(), 0, 4.1, s * 0.95, g); mesh(rbox(0.08, 0.08, 2.1, 0.02), wood(), s * 0.95, 4.1, 0, g); }
    const roof = mesh(new THREE.ConeGeometry(1.75, 0.9, 4), wood(), 0, 5.05, 0, g);
    roof.rotation.y = Math.PI / 4;
    for (let i = 0; i < 7; i++) mesh(rbox(0.5, 0.04, 0.06, 0.01), wood(), 1.2, 0.4 + i * 0.45, 0, g); // ladder rungs
    limb([0.95, 0, -0.25], [0.95, 3.4, -0.25], 0.03, wood(), g); limb([0.95, 0, 0.25], [0.95, 3.4, 0.25], 0.03, wood(), g);
    mesh(new THREE.PlaneGeometry(0.5, 1.1), flag, -0.6, 5.2, 0.9, g);
    mesh(sphere(0.09), hdr(0xffc878, 2.5), 0, 4.45, 0, g); // lantern
    add(g, p.x, p.z, 0.4, 1.6);
  }

  // The legion's garrison: tents, a cook fire, bedrolls, spears.
  const garrison = polar(195, 13.2);
  {
    const g = new THREE.Group();
    for (const [x, z, ry] of [[-1.6, -1.8, 0.4], [-2.0, 1.6, -0.3]]) { const t = tent(0x888888, 0.95); W.legionMats.push(t.mat); t.g.position.set(x, 0, z); t.g.rotation.y = ry; g.add(t.g); obs.push({ x: garrison.x + x, z: garrison.z + z, r: 1.25 }); }
    const f = campfire();
    f.g.position.set(0.6, 0, 0); g.add(f.g); flames.push(f.flame);
    for (let i = 0; i < 3; i++) mesh(rbox(0.5, 0.14, 1.5, 0.07), cloth(0x4a4438, 1, 2), 1.9 + i * 0.1, 0.07, -1.4 + i * 1.2, g).rotation.y = 0.3 * (i - 1);
    for (let i = 0; i < 4; i++) limb([-0.2 + i * 0.16, 0, 2.6], [-0.1 + i * 0.1, 2.1, 2.9], 0.02, iron(), g); // spear rack
    limb([-0.4, 1.5, 2.86], [0.5, 1.5, 2.86], 0.03, wood(), g);
    crate(0.55, g, 2.6, 2.2, 0.3); crate(0.45, g, 2.5, 2.9, 0.8); barrel(g, 3.1, 1.5);
    add(g, garrison.x, garrison.z, 0);
  }

  // A forward post out on the grass, where the line is actually held.
  const forward = polar(205, 25);
  {
    const g = new THREE.Group(), flag = cloth(0x888888, 1, 2, { side: THREE.DoubleSide });
    W.legionMats.push(flag);
    for (const [x, z, ry] of [[-2.2, 1.2, 0.5], [-2.2, -1.6, -0.5]]) { const b = barricade(); b.position.set(x, 0, z); b.rotation.y = Math.PI / 2 + ry; g.add(b); obs.push({ x: forward.x + x, z: forward.z + z, r: 1.1 }); }
    mesh(cyl(0.04, 0.05, 3.6, 8), iron(), 0.6, 1.8, 0, g);
    mesh(new THREE.PlaneGeometry(0.7, 1.5), flag, 0.98, 2.8, 0, g);
    crate(0.5, g, 1.2, 1.3, 0.2); barrel(g, 1.3, -1.2);
    add(g, forward.x, forward.z, (205 * Math.PI) / 180 + Math.PI);
    scorch(forward.x - 3, forward.z + 1, 2.2); scorch(forward.x + 2, forward.z - 3, 1.6);
  }

  // Memorial row: blades in the ground with helmets on them.
  { const p = polar(75, 12.4), ribbon = cloth(0x888888, 1, 1, { side: THREE.DoubleSide }); W.legionMats.push(ribbon); for (let i = 0; i < 6; i++) { const b = plantedBlade(r, ribbon, 0); b.rotation.set((r() - 0.5) * 0.12, r() * 6, (r() - 0.5) * 0.12); add(b, p.x - 2.2 + i * 0.85, p.z + (i % 2) * 0.5); } }

  // Craters and scorch marks.
  for (let i = 0; i < 11; i++) {
    const s = 1.1 + r() * 1.8, p = spot(12, 37, s);
    scorch(p.x, p.z, s * 1.5);
    for (let k = 0; k < 6; k++) { const a = r() * 6.283, m = mesh(new THREE.DodecahedronGeometry(0.12 + r() * 0.2, 0), rockM, p.x + Math.cos(a) * s * 0.8, 0.05, p.z + Math.sin(a) * s * 0.8, scene); m.rotation.set(r() * 3, r() * 3, 0); m.castShadow = true; }
    if (i < 3) smokes.push(p);
  }
  for (let i = 0; i < 5; i++) { const a = r() * 6.283, d = 2 + r() * 6; scorch(Math.cos(a) * d, Math.sin(a) * d, 0.5 + r() * 0.6, 0.052); } // bolt burns on the dock

  // Weapons left where their owners fell.
  for (let i = 0; i < 16; i++) { const p = spot(12, 38, 0.6); add(plantedBlade(r, false, r() < 0.3 ? (r() < 0.5 ? 0xff5a3a : 0x6fd0ff) : 0), p.x, p.z); }

  // Shot-down drones.
  const hull = std(0x3b3f48, { roughness: 0.6, metalness: 0.7 });
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(), p = spot(13, 37, 1);
    mesh(sphere(0.42, 16, 12), hull, 0, 0.12, 0, g).scale.set(1, 0.8, 1);
    const ring = mesh(new THREE.TorusGeometry(0.5, 0.045, 8, 20), hull, 0.1, 0.2, 0, g);
    ring.rotation.set(1.1, 0.3, 0);
    mesh(rbox(0.5, 0.03, 0.22, 0.01), hull, 0.5, 0.1, 0.3, g).rotation.set(0.2, 0.6, 0.5);
    mesh(sphere(0.07, 8, 6), std(0x15171c, { roughness: 0.3 }), 0, 0.2, 0.36, g);
    g.rotation.z = (r() - 0.5) * 0.6;
    add(g, p.x, p.z, r() * 6);
    scorch(p.x, p.z, 1.3);
    if (i === 0) smokes.push(p);
  }

  // Torn rival banners lying where they were cut down.
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group(), p = spot(14, 36, 1.2), m = cloth(0x888888, 1, 2, { side: THREE.DoubleSide });
    rivalMats.push(m);
    limb([-1.4, 0.06, 0], [1.2, 0.22, 0.2], 0.04, iron(), g);
    const f = mesh(new THREE.PlaneGeometry(0.9, 1.6, 3, 3), m, 0.5, 0.07, 0.75, g);
    f.rotation.set(-Math.PI / 2 + 0.05, 0, 0.3);
    add(g, p.x, p.z, r() * 6);
  }

  // Smoke still rising from the worst of it.
  const puffs = [];
  for (const s of smokes) for (let i = 0; i < 5; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture(), color: 0x15151a, transparent: true, opacity: 0, depthWrite: false }));
    scene.add(sp);
    puffs.push({ sp, x: s.x, z: s.z, o: i / 5 });
  }

  return {
    rivalMats, flames, garrison, forward,
    update(t) {
      for (const p of puffs) {
        const k = (t * 0.1 + p.o) % 1;
        p.sp.position.set(p.x + k * W.wind * 7, 0.4 + k * 8, p.z + k * W.wind * 3);
        p.sp.scale.setScalar(1.2 + k * 4);
        p.sp.material.opacity = Math.sin(k * Math.PI) * 0.4;
      }
      for (let i = 0; i < flames.length; i++) { const f = flames[i]; if (f.visible) f.scale.set(1 + Math.sin(t * 11 + i) * 0.12, 1 + Math.sin(t * 17 + i * 2) * 0.2, 1 + Math.cos(t * 13 + i) * 0.12); }
    },
  };
}

// A rival camp: tent, fire, supplies and their banner.
export function buildCamp(rival) {
  const g = new THREE.Group(), t = tent(rival, 1), f = campfire();
  t.g.position.set(2.3, 0, -0.6); t.g.rotation.y = 0.5; g.add(t.g);
  g.add(f.g);
  crate(0.55, g, -1.9, 1.3, 0.4); crate(0.45, g, -2.4, 0.7, 1.0); crate(0.4, g, -1.95, 1.25, 0.2, 0.55); barrel(g, -1.4, -1.8);
  mesh(cyl(0.04, 0.05, 3.4, 8), iron(), 0.4, 1.7, -2.3, g);
  const banner = mesh(new THREE.PlaneGeometry(0.7, 1.5), cloth(rival, 1, 2, { side: THREE.DoubleSide }), 0.78, 2.6, -2.3, g);
  const b = barricade();
  b.position.set(-0.3, 0, 2.9); g.add(b);
  shadows(bakeDeep(g), true, true);
  return { g, flame: f.flame, banner, tentOff: { x: 2.3, z: -0.6 } };
}

// Props that stand beside each NPC.
export function buildNpcProps(kind) {
  const g = new THREE.Group();
  if (kind === 'qm') { // supply stack, ledger table, weapon rack
    crate(0.7, g, -1.2, -0.4, 0.2); crate(0.6, g, -1.25, 0.45, 0.5); crate(0.5, g, -1.2, -0.3, 0.9, 0.7); barrel(g, -0.5, -1.1);
    mesh(rbox(1.1, 0.06, 0.6, 0.02), wood(), 0.9, 0.85, 0.2, g);
    for (const [x, z] of [[0.45, 0], [1.35, 0], [0.45, 0.4], [1.35, 0.4]]) mesh(cyl(0.03, 0.03, 0.85, 6), wood(), x, 0.42, z, g);
    mesh(rbox(0.3, 0.03, 0.22, 0.005), std(0xd8cfb8), 0.8, 0.9, 0.2, g);
    mesh(sphere(0.05), hdr(0xffc878, 2.2), 1.25, 0.95, 0.2, g);
  } else if (kind === 'scout') { // signal brazier and a spyglass on a tripod
    for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283; limb([1 + Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35], [1, 1.3, 0], 0.025, wood(), g); }
    const tube = mesh(cyl(0.045, 0.06, 0.6, 10), metal(0xb8935a, 0.35), 1, 1.38, 0.1, g);
    tube.rotation.x = Math.PI / 2 - 0.2;
    mesh(cyl(0.3, 0.2, 0.25, 12), iron(), -1, 0.95, 0, g);
    mesh(cyl(0.04, 0.06, 0.85, 8), iron(), -1, 0.42, 0, g);
    mesh(sphere(0.2, 10, 8), hdr(0x7fd4ff, 2.4), -1, 1.12, 0, g);
    mesh(sphere(0.5), softGlow(0x6fcfff, 0.6, 2), -1, 1.12, 0, g);
  } else if (kind === 'trader') { // a hand cart under an awning
    mesh(rbox(1.9, 0.12, 1.1, 0.03), wood(), 1.5, 0.7, 0, g);
    for (const s of [-1, 1]) { const w = mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 20), wood(), 1.5, 0.42, s * 0.62, g); for (let k = 0; k < 4; k++) limb([1.5 + Math.cos(k * 0.785) * 0.4, 0.42 + Math.sin(k * 0.785) * 0.4, s * 0.62], [1.5 - Math.cos(k * 0.785) * 0.4, 0.42 - Math.sin(k * 0.785) * 0.4, s * 0.62], 0.02, wood(), g); w.castShadow = true; }
    limb([0.55, 0.7, -0.45], [-0.3, 0.9, -0.45], 0.035, wood(), g); limb([0.55, 0.7, 0.45], [-0.3, 0.9, 0.45], 0.035, wood(), g);
    for (const [x, z] of [[0.65, -0.5], [2.35, -0.5], [0.65, 0.5], [2.35, 0.5]]) mesh(cyl(0.03, 0.03, 1.5, 6), wood(), x, 1.5, z, g);
    const aw = mesh(rbox(2.0, 0.05, 1.3, 0.02), cloth(0xb5722f, 2, 1), 1.5, 2.28, 0, g);
    aw.rotation.z = 0.08;
    crate(0.4, g, 1.0, -0.2, 0.3, 0.76); crate(0.35, g, 1.9, 0.2, 0.7, 0.76);
    for (let i = 0; i < 4; i++) mesh(new THREE.OctahedronGeometry(0.08, 0), hdr([0x7fd4ff, 0xb48cff, 0xffd35a, 0x7fffd0][i], 2.2), 1.2 + i * 0.22, 0.86, 0.35, g).scale.y = 1.5;
    mesh(sphere(0.08), hdr(0xffc878, 2.6), 0.7, 2.05, 0.5, g); // lantern
  } else { // deserter: a small fire, a bedroll, a pack
    const f = campfire();
    f.g.position.set(1.1, 0, 0.3); f.g.scale.setScalar(0.7); g.add(f.g);
    g.userData.flame = f.flame;
    mesh(rbox(0.5, 0.14, 1.5, 0.07), cloth(0x4a4438, 1, 2), -0.9, 0.07, 0.4, g).rotation.y = 0.5;
    mesh(rbox(0.4, 0.35, 0.3, 0.1), cloth(0x3a3128, 1, 1), -0.2, 0.18, -0.8, g);
  }
  return shadows(bakeDeep(g), true, true);
}
