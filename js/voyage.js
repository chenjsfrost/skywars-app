// The voyage: the skyship moored at the dock, and the islands it sails to. Scenery only; the rules live in main.js.
import { THREE, rng, SURF, surfMat, std, metal, cloth, hdr, softGlow, mesh, rbox, sphere, capsule, cyl, limb, shadows } from './gfx.js?v=67f21fe8';
import { islandBody, ISLAND_R } from './world.js?v=67f21fe8';

export const SHIP_POS = new THREE.Vector3(0, 0, 37.5); // where you stand to board, on any island
export const LANDING = new THREE.Vector3(0, 0, 33); // where you step off
export const ROD_POS = [{ x: -21, z: 6 }, { x: 21, z: 4 }, { x: 0, z: -24 }];
export const ZONES = {
  home: { name: 'Cinder Dock', note: 'Home' },
  reef: { name: 'Stormbreak Reef', note: 'Storm · lightning' },
  vault: { name: 'The Hollow Vault', note: 'Ruin · mirrors and light' },
};

// ---------------------------------------------------------------- the skyship
export function buildShip() {
  const g = new THREE.Group(), hullG = new THREE.Group();
  g.position.set(SHIP_POS.x, 0, SHIP_POS.z + 7.6);
  g.add(hullG);
  const wood = std(0x5b4130, { roughness: 0.85 }), dark = std(0x2f2420, { roughness: 0.9 }), iron = metal(0x596070, 0.5), sailM = cloth(0xd9d0ba, 2, 2, { side: THREE.DoubleSide });
  const hull = mesh(capsule(1.9, 7.4, 16), wood, 0, -0.3, 0, hullG);
  hull.rotation.z = Math.PI / 2; hull.scale.set(0.62, 1, 0.86);
  mesh(rbox(10.4, 0.16, 3.1, 0.06), dark, 0, 0.62, 0, hullG); // deck
  for (const sd of [-1, 1]) { // rails
    limb([-5, 1.25, sd * 1.5], [5, 1.25, sd * 1.5], 0.045, iron, hullG);
    for (let i = -5; i <= 5; i += 2) limb([i, 0.7, sd * 1.5], [i, 1.25, sd * 1.5], 0.035, iron, hullG);
  }
  mesh(rbox(1.6, 0.14, 1.2, 0.04), dark, -4.3, 1.1, 0, hullG); // helm deck
  limb([-4.3, 1.1, 0], [-4.3, 1.95, 0], 0.05, iron, hullG);
  const wheel = mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 20), iron, -4.3, 2.0, 0, hullG);
  wheel.rotation.y = Math.PI / 2;
  mesh(cyl(0.11, 0.15, 6.4, 12), dark, 0.6, 3.8, 0, hullG); // mast
  limb([0.6, 6.4, -1.9], [0.6, 6.4, 1.9], 0.05, dark, hullG);
  limb([0.6, 2.4, -1.6], [0.6, 2.4, 1.6], 0.05, dark, hullG);
  const sail = mesh(new THREE.PlaneGeometry(3.6, 3.9, 6, 8), sailM, 0.64, 4.4, 0, hullG);
  sail.rotation.y = Math.PI / 2;
  const fins = [];
  for (const sd of [-1, 1]) { // steering fins
    const f = mesh(rbox(3.2, 0.06, 1.5, 0.02), sailM, 1.2, 0.1, sd * 2.4, hullG);
    f.rotation.x = sd * 0.5;
    fins.push(f);
  }
  // The lift crystal slung under the keel: what keeps her in the air.
  const cradle = new THREE.Group();
  cradle.position.set(0, -1.75, 0);
  hullG.add(cradle);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.78; limb([Math.cos(a) * 0.9, 0.7, Math.sin(a) * 0.6], [Math.cos(a) * 0.3, -0.5, Math.sin(a) * 0.3], 0.04, iron, cradle); }
  const dull = std(0x3a4654, { roughness: 0.4, flatShading: true }), lit = hdr(0x8fdcff, 2.2);
  const crystal = mesh(new THREE.OctahedronGeometry(0.42, 0), dull, 0, 0, 0, cradle);
  crystal.scale.y = 1.7;
  const halo = mesh(sphere(1.1), softGlow(0x6fcfff, 0.7, 2.2), 0, 0, 0, cradle);
  const lamp = mesh(sphere(0.09), hdr(0xffc56a, 2.4), 4.9, 1.75, 0, hullG);
  limb([4.9, 0.7, 0], [4.9, 1.7, 0], 0.03, iron, hullG);
  const light = new THREE.PointLight(0x8fd8ff, 0, 14);
  light.position.set(0, 0.5, -2);
  g.add(light);
  // Gangplank from the island's rim to the deck.
  const plank = mesh(rbox(1.3, 0.08, 6.4, 0.03), dark, 0, 0.36, -4.6, g);
  plank.rotation.x = -0.05;
  shadows(g, true, false);
  let fit = true;
  return {
    g,
    setFit(on) { fit = on; crystal.material = on ? lit : dull; halo.visible = on; sail.visible = on; lamp.visible = on; light.intensity = on ? 9 : 0; },
    update(t) {
      hullG.position.y = fit ? Math.sin(t * 0.7) * 0.12 : -0.75;
      hullG.rotation.x = fit ? Math.sin(t * 0.5) * 0.02 : 0.13;
      hullG.rotation.z = fit ? Math.sin(t * 0.37) * 0.015 : -0.05;
      if (fit) { crystal.rotation.y = t * 0.8; fins[0].rotation.x = 0.5 + Math.sin(t * 0.9) * 0.08; fins[1].rotation.x = -0.5 - Math.sin(t * 0.9) * 0.08; }
    },
  };
}

// ---------------------------------------------------------------- Stormbreak Reef
export function buildReef() {
  const r = rng(31), g = new THREE.Group(), obstacles = [];
  const basalt = surfMat(SURF.rock, 12, 12, { color: 0x4d5666, roughness: 0.6 }), cliff = surfMat(SURF.rock, 10, 3, { color: 0x3d4452 });
  const top = mesh(new THREE.CircleGeometry(ISLAND_R + 1.5, 72), basalt, 0, 0, 0, g);
  top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
  const body = islandBody(ISLAND_R, 60, cliff, 5);
  body.position.y = -0.02;
  g.add(body);
  const clear = (x, z, pad) => Math.hypot(x, z) > 11 + pad && !(Math.abs(x) < 4.5 + pad && z > 24) && !ROD_POS.some((p) => Math.hypot(x - p.x, z - p.z) < 8 + pad);

  // Black spires, split by a thousand strikes.
  const spireM = std(0x171a21, { roughness: 0.65, metalness: 0.15, flatShading: true });
  for (let i = 0; i < 54; i++) {
    const a = r() * 6.283, d = 13 + r() * 26, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.5 + r() * r() * 2.4;
    if (!clear(x, z, s)) continue;
    const h = 1.6 + s * (1.5 + r() * 2.4);
    const c = mesh(new THREE.ConeGeometry(s * 0.75, h, 5 + Math.floor(r() * 3)), spireM, x, h * 0.46, z, g);
    c.rotation.set((r() - 0.5) * 0.35, r() * 6, (r() - 0.5) * 0.35);
    c.castShadow = true;
    if (r() < 0.5) { const c2 = mesh(new THREE.ConeGeometry(s * 0.4, h * 0.6, 5), spireM, x + (r() - 0.5) * s * 1.6, h * 0.28, z + (r() - 0.5) * s * 1.6, g); c2.rotation.set((r() - 0.5) * 0.6, r() * 6, (r() - 0.5) * 0.6); }
    if (s > 0.8) obstacles.push({ x, z, r: s * 0.72 });
  }
  // Storm glass: where lightning has fused the rock.
  const glass = new THREE.MeshStandardMaterial({ color: 0xb9a8ff, emissive: 0x6a48ff, emissiveIntensity: 1.5, roughness: 0.15, flatShading: true });
  let lights = 0;
  for (let i = 0; i < 16; i++) {
    const a = r() * 6.283, d = 14 + r() * 23, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!clear(x, z, 1) || obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 1)) continue;
    for (let j = 0; j < 4; j++) {
      const h = 0.5 + r() * 1.5;
      const c = mesh(new THREE.ConeGeometry(0.13 + r() * 0.14, h, 5), glass, x + (r() - 0.5) * 0.8, h * 0.42, z + (r() - 0.5) * 0.8, g);
      c.rotation.set((r() - 0.5) * 0.8, r() * 6, (r() - 0.5) * 0.8);
    }
    if (lights < 4) { lights++; const l = new THREE.PointLight(0x8a6cff, 5, 9); l.position.set(x, 1, z); g.add(l); }
    obstacles.push({ x, z, r: 0.7 });
  }
  // The ribs of a ship that did not make it.
  {
    const wreck = new THREE.Group(), old = std(0x2b2622, { roughness: 0.95 });
    wreck.position.set(-27, 0, -15); wreck.rotation.y = 0.7;
    limb([-5, 0.25, 0], [5, 0.25, 0], 0.22, old, wreck);
    for (let i = -4; i <= 4; i += 1.6) for (const sd of [-1, 1]) {
      limb([i, 0.25, 0], [i, 1.1, sd * 1.5], 0.1, old, wreck);
      limb([i, 1.1, sd * 1.5], [i + 0.2, 2.6 - Math.abs(i) * 0.2, sd * 1.9], 0.085, old, wreck);
    }
    shadows(wreck, true, false);
    g.add(wreck);
    obstacles.push({ x: -27, z: -15, r: 2.6 }, { x: -24.3, z: -12.7, r: 2 }, { x: -29.7, z: -17.3, r: 2 });
  }
  // The dais at the heart of the reef, and the shard caged above it.
  const stone = surfMat(SURF.stone, 3, 3, { color: 0x6a7080 });
  const dais = mesh(cyl(5.2, 5.6, 0.24, 48), stone, 0, 0.12, 0, g);
  dais.receiveShadow = true;
  const inlay = mesh(new THREE.RingGeometry(3.6, 3.8, 64), hdr(0xa58cff, 1.5), 0, 0.25, 0, g);
  inlay.rotation.x = -Math.PI / 2;
  const cage = new THREE.Group();
  cage.position.set(0, 7, 0);
  g.add(cage);
  const bars = new THREE.Group(), iron = metal(0x3c404c, 0.5);
  cage.add(bars);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; limb([Math.cos(a) * 1.5, -2, Math.sin(a) * 1.5], [Math.cos(a) * 1.5, 2, Math.sin(a) * 1.5], 0.06, iron, bars); limb([Math.cos(a) * 1.5, 2, Math.sin(a) * 1.5], [0, 2.9, 0], 0.05, iron, bars); limb([Math.cos(a) * 1.5, -2, Math.sin(a) * 1.5], [0, -2.9, 0], 0.05, iron, bars); }
  const shard = mesh(new THREE.OctahedronGeometry(0.8, 0), hdr(0xcbbcff, 2.2), 0, 0, 0, cage);
  shard.scale.y = 1.9;
  mesh(sphere(2.1), softGlow(0x9a7bff, 0.7, 2.2), 0, 0, 0, shard).scale.y = 1 / 1.9;
  const cl = new THREE.PointLight(0xa890ff, 30, 34);
  cl.position.set(0, 6, 0);
  g.add(cl);

  // Storm rods: lowered until someone raises them.
  const brass = metal(0xb08a4a, 0.4), rods = ROD_POS.map((p) => {
    const rg = new THREE.Group();
    rg.position.set(p.x, 0, p.z);
    mesh(cyl(0.9, 1.1, 0.3, 20), stone, 0, 0.15, 0, rg);
    const pole = new THREE.Group();
    rg.add(pole);
    mesh(cyl(0.07, 0.11, 6, 12), brass, 0, 3, 0, pole);
    for (let i = 0; i < 4; i++) mesh(new THREE.TorusGeometry(0.26 - i * 0.03, 0.03, 8, 20), brass, 0, 1.4 + i * 1.15, 0, pole).rotation.x = Math.PI / 2;
    const off = std(0x4a4f5c, { roughness: 0.4 }), on = hdr(0xfff0b0, 2.6);
    const orb = mesh(sphere(0.2, 14, 10), off, 0, 6.1, 0, pole);
    const halo = mesh(sphere(0.6), softGlow(0xffe08a, 0.9, 2), 0, 6.1, 0, pole);
    const ring = mesh(new THREE.RingGeometry(6.85, 7, 72), hdr(0xffe08a, 1.2, { transparent: true, opacity: 0.55, depthWrite: false }), 0, 0.06, 0, rg);
    ring.rotation.x = -Math.PI / 2;
    const light = new THREE.PointLight(0xffd98a, 0, 16);
    light.position.set(0, 4, 0);
    rg.add(light);
    shadows(pole, true, false);
    g.add(rg);
    obstacles.push({ x: p.x, z: p.z, r: 1 });
    return { g: rg, pole, orb, halo, ring, light, off, on, st: 0, k: 0 };
  });

  // Where the next strike will land, and the strike itself. Both are pooled.
  const markM = hdr(0xffe9a0, 1.5, { transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  const fillM = new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.16, depthWrite: false });
  const marks = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Group();
    mesh(new THREE.RingGeometry(0.9, 1, 40), markM, 0, 0, 0, m).rotation.x = -Math.PI / 2;
    const fill = mesh(new THREE.CircleGeometry(1, 32), fillM, 0, -0.005, 0, m);
    fill.rotation.x = -Math.PI / 2;
    m.visible = false;
    g.add(m);
    marks.push({ m, fill, on: false });
  }
  const boltM = hdr(0xeeeaff, 5), sheathM = softGlow(0xa58cff, 0.8, 1.6), bolts = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Group(), segs = [];
    for (let k = 0; k < 6; k++) segs.push(mesh(cyl(0.07, 0.07, 1, 6), boltM, 0, 0, 0, b));
    const sheath = mesh(cyl(0.5, 0.5, 46, 10), sheathM, 0, 23, 0, b);
    const l = new THREE.PointLight(0xd0c4ff, 0, 34);
    l.position.y = 2.5;
    b.add(l);
    b.visible = false;
    g.add(b);
    bolts.push({ b, segs, sheath, l, life: 0 });
  }
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  return {
    g, obstacles, rods, dais,
    // st: 0 lowered, 1 rising (being defended), 2 raised
    setRod(i, st) { const rd = rods[i]; rd.st = st; rd.orb.material = st === 2 ? rd.on : rd.off; },
    freeShard(free) { bars.visible = !free; },
    mark(x, z, rad) {
      const k = marks.find((q) => !q.on) || marks[0];
      k.on = true; k.m.visible = true; k.m.position.set(x, 0.07, z); k.m.scale.setScalar(rad);
      return k;
    },
    unmark(k) { k.on = false; k.m.visible = false; },
    clearMarks() { for (const k of marks) { k.on = false; k.m.visible = false; } },
    strike(x, z, topY = 0) {
      const o = bolts.find((q) => q.life <= 0) || bolts[0];
      o.life = 0.26; o.b.visible = true; o.b.position.set(x, 0, z);
      let px = 0, py = topY, pz = 0;
      for (const s of o.segs) { // a fresh jagged path every time
        const ny = py + (46 - topY) / o.segs.length, nx = (Math.random() - 0.5) * 3.4, nz = (Math.random() - 0.5) * 3.4;
        dir.set(nx - px, ny - py, nz - pz);
        const len = dir.length();
        s.position.set((px + nx) / 2, (py + ny) / 2, (pz + nz) / 2);
        s.scale.set(1, len, 1);
        s.quaternion.setFromUnitVectors(up, dir.normalize());
        px = nx; py = ny; pz = nz;
      }
      o.l.position.y = topY + 2.5;
    },
    update(t, dt) {
      for (const rd of rods) {
        rd.k += ((rd.st ? 1 : 0) - rd.k) * Math.min(1, dt * (rd.st === 1 ? 0.5 : 3));
        rd.pole.scale.y = 0.22 + 0.78 * rd.k;
        rd.halo.visible = rd.st === 2; rd.ring.visible = rd.st === 2;
        rd.light.intensity = rd.st === 2 ? 10 + Math.sin(t * 5) * 1.5 : rd.st === 1 ? 3 + Math.sin(t * 14) * 3 : 0;
        if (rd.st === 2) rd.ring.material.opacity = 0.45 + Math.sin(t * 2) * 0.12;
      }
      markM.opacity = 0.55 + Math.sin(t * 22) * 0.3;
      for (const o of bolts) {
        if (o.life <= 0) continue;
        o.life -= dt;
        const k = Math.max(0, o.life / 0.26);
        o.l.intensity = 260 * k; o.sheath.scale.x = o.sheath.scale.z = 0.3 + k;
        if (o.life <= 0) { o.b.visible = false; o.l.intensity = 0; }
      }
      shard.rotation.y = t * 0.6; bars.rotation.y = -t * 0.15;
      cage.position.y = 7 + Math.sin(t * 0.8) * 0.3;
      cl.intensity = 26 + Math.sin(t * 3.1) * 5;
    },
  };
}

// ---------------------------------------------------------------- The Hollow Vault
// A beam of light leaves the brazier, and three mirror pylons must carry it round to the lens over the vault door.
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // which way a pylon throws the light: north, east, south, west
export const PYLON_POS = [{ x: -18, z: -6 }, { x: 16, z: -6 }, { x: 16, z: -22 }];
export const PYLON_GOAL = [1, 0, 3];
export const BEAM_SRC = { x: -18, z: 14 }, LENS_POS = { x: 0, z: -22 }, WELL_R = 7;
export function buildVault() {
  const r = rng(77), g = new THREE.Group(), obstacles = [];
  const floor = surfMat(SURF.stone, 14, 14, { color: 0x8d8573, roughness: 0.85 }), cliff = surfMat(SURF.rock, 10, 3, { color: 0x6f6657 }), block = surfMat(SURF.stone, 2, 2, { color: 0x9a917c });
  const top = mesh(new THREE.CircleGeometry(ISLAND_R + 1.5, 72), floor, 0, 0, 0, g);
  top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
  const body = islandBody(ISLAND_R, 60, cliff, 9);
  body.position.y = -0.02;
  g.add(body);
  const H = 2.2; // the height the light travels at
  const nearLine = (x, z, ax, az, bx, bz, pad) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - ax - dx * t, z - az - dz * t) < pad; };
  const lanes = [[BEAM_SRC, PYLON_POS[0]], [PYLON_POS[0], PYLON_POS[1]], [PYLON_POS[1], PYLON_POS[2]], [PYLON_POS[2], LENS_POS]];
  const clear = (x, z, pad) => Math.hypot(x, z) > WELL_R + 2 + pad && !(Math.abs(x) < 4.5 + pad && z > 24) && !(Math.abs(x) < 6 + pad && z < -20) && !lanes.some((l) => nearLine(x, z, l[0].x, l[0].z, l[1].x, l[1].z, 2.6 + pad));
  // Fallen walls and drums of old columns.
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.283, d = 12 + r() * 26, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!clear(x, z, 1.2)) continue;
    if (r() < 0.5) {
      const w = 2 + r() * 3.5, h = 1 + r() * 3.2, wall = mesh(rbox(w, h, 0.8, 0.06), block, x, h / 2, z, g);
      wall.rotation.y = r() * 3.14; wall.rotation.z = (r() - 0.5) * 0.08;
      wall.castShadow = wall.receiveShadow = true;
      const c = Math.cos(wall.rotation.y), s = Math.sin(wall.rotation.y);
      for (let k = -1; k <= 1; k++) obstacles.push({ x: x + c * k * w * 0.33, z: z - s * k * w * 0.33, r: 0.75 });
    } else {
      const rad = 0.5 + r() * 0.5, h = 0.8 + r() * 4, col = mesh(cyl(rad, rad * 1.08, h, 14), block, x, h / 2, z, g);
      col.castShadow = col.receiveShadow = true;
      obstacles.push({ x, z, r: rad + 0.25 });
    }
  }
  // Braziers that never went out.
  for (const p of [[-9, 22], [9, 22], [-26, 4], [27, 8], [-8, -14], [9, -13]]) {
    mesh(cyl(0.28, 0.2, 1.1, 10), block, p[0], 0.55, p[1], g);
    mesh(sphere(0.22, 10, 8), hdr(0xffb45a, 2.4), p[0], 1.25, p[1], g);
    const l = new THREE.PointLight(0xffa24a, 9, 15);
    l.position.set(p[0], 1.8, p[1]);
    g.add(l);
    obstacles.push({ x: p[0], z: p[1], r: 0.5 });
  }
  // The source of the beam.
  mesh(cyl(0.7, 0.9, H - 0.4, 12), block, BEAM_SRC.x, (H - 0.4) / 2, BEAM_SRC.z, g).castShadow = true;
  mesh(sphere(0.42, 16, 12), hdr(0xfff0b8, 3), BEAM_SRC.x, H, BEAM_SRC.z, g);
  mesh(sphere(1.1), softGlow(0xffd98a, 0.8, 2), BEAM_SRC.x, H, BEAM_SRC.z, g);
  obstacles.push({ x: BEAM_SRC.x, z: BEAM_SRC.z, r: 1.1 });
  // The vault door, set into a mound at the north end.
  const doorG = new THREE.Group();
  doorG.position.set(0, 0, -27.5);
  g.add(doorG);
  for (const sd of [-1, 1]) { mesh(rbox(1.6, 8, 2.2, 0.1), block, sd * 4.2, 4, 0, doorG).castShadow = true; obstacles.push({ x: sd * 4.2, z: -27.5, r: 1.3 }); }
  mesh(rbox(10.4, 1.5, 2.4, 0.1), block, 0, 8.6, 0, doorG);
  const slab = mesh(rbox(6.8, 7.8, 0.7, 0.08), surfMat(SURF.stone, 2, 2, { color: 0x5d5a55 }), 0, 3.9, 0, doorG);
  const seal = mesh(new THREE.RingGeometry(1.2, 1.45, 40), hdr(0xffd98a, 0.4), 0, 4.2, 0.37, doorG);
  const doorOb = [{ x: -2, z: -27.5, r: 1.5 }, { x: 0, z: -27.5, r: 1.5 }, { x: 2, z: -27.5, r: 1.5 }];
  obstacles.push(...doorOb);
  mesh(cyl(0.3, 0.42, H - 0.3, 10), block, LENS_POS.x, (H - 0.3) / 2, LENS_POS.z, g);
  const lensOff = std(0x5a5e66, { roughness: 0.3, flatShading: true }), lensOn = hdr(0xfff0b8, 3);
  const lens = mesh(new THREE.OctahedronGeometry(0.4, 0), lensOff, LENS_POS.x, H, LENS_POS.z, g);
  obstacles.push({ x: LENS_POS.x, z: LENS_POS.z, r: 0.7 });
  // The seal in the middle of the floor: where the gathered light falls.
  const ringM = hdr(0xffd98a, 0.5, { transparent: true, opacity: 0.6, depthWrite: false });
  const well = mesh(new THREE.RingGeometry(WELL_R - 0.18, WELL_R, 72), ringM, 0, 0.05, 0, g);
  well.rotation.x = -Math.PI / 2;
  const poolM = new THREE.MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0, depthWrite: false });
  const pool = mesh(new THREE.CircleGeometry(WELL_R, 48), poolM, 0, 0.04, 0, g);
  pool.rotation.x = -Math.PI / 2;
  const shaft = mesh(new THREE.CylinderGeometry(WELL_R * 0.92, WELL_R, 16, 32, 1, true), softGlow(0xffe3a0, 0.35, 1.4), 0, 8, 0, g);
  shaft.material.side = THREE.DoubleSide; shaft.visible = false;
  const wl = new THREE.PointLight(0xffe0a0, 0, 26);
  wl.position.set(0, 5, 0);
  g.add(wl);
  // Mirror pylons.
  const brass = metal(0xb89a5a, 0.35), pylons = PYLON_POS.map((p) => {
    const pg = new THREE.Group();
    pg.position.set(p.x, 0, p.z);
    mesh(cyl(0.75, 0.95, 0.4, 16), block, 0, 0.2, 0, pg);
    mesh(cyl(0.09, 0.12, H - 0.4, 10), brass, 0, (H + 0.4) / 2 - 0.2, 0, pg);
    const head = new THREE.Group();
    head.position.y = H;
    pg.add(head);
    const off = std(0x7d8088, { roughness: 0.2, metalness: 0.9 }), on = hdr(0xfff0b8, 2.2);
    const plate = mesh(rbox(0.95, 0.95, 0.07, 0.02), off, 0, 0, 0, head);
    plate.rotation.y = Math.PI / 4;
    const tip = mesh(new THREE.ConeGeometry(0.13, 0.5, 4), brass, 0, 0.75, -0.55, head); // points the way the light will go
    tip.rotation.x = -Math.PI / 2;
    limb([0, 0.55, 0], [0, 0.75, -0.3], 0.03, brass, head);
    shadows(pg, true, false);
    g.add(pg);
    obstacles.push({ x: p.x, z: p.z, r: 1 });
    return { g: pg, head, plate, off, on, dir: 0, yaw: 0 };
  });
  const beamM = hdr(0xfff0b8, 2.6), sheathM = softGlow(0xffd98a, 0.55, 1.5), beams = [];
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    mesh(cyl(0.05, 0.05, 1, 8), beamM, 0, 0, 0, b);
    mesh(cyl(0.2, 0.2, 1, 10), sheathM, 0, 0, 0, b);
    b.visible = false;
    g.add(b);
    beams.push(b);
  }
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  function beam(i, ax, az, bx, bz) {
    const b = beams[i];
    b.visible = true;
    dir.set(bx - ax, 0, bz - az);
    const len = dir.length();
    b.position.set((ax + bx) / 2, H, (az + bz) / 2);
    b.scale.set(1, len, 1);
    b.quaternion.setFromUnitVectors(up, dir.normalize());
  }
  let lit = false, open = 0;
  return {
    g, obstacles, pylons, doorOb,
    get lit() { return lit; },
    // Lay the light out from the pylons' facings. Returns true when it reaches the lens.
    trace(dirs) {
      pylons.forEach((p, i) => { p.dir = dirs[i]; });
      beam(0, BEAM_SRC.x, BEAM_SRC.z, PYLON_POS[0].x, PYLON_POS[0].z);
      let carried = true;
      for (let i = 0; i < 3; i++) {
        const p = PYLON_POS[i], d = DIRS[dirs[i]], right = dirs[i] === PYLON_GOAL[i], next = i < 2 ? PYLON_POS[i + 1] : LENS_POS;
        pylons[i].plate.material = carried ? pylons[i].on : pylons[i].off;
        if (!carried) { beams[i + 1].visible = false; continue; }
        if (right) beam(i + 1, p.x, p.z, next.x, next.z); else beam(i + 1, p.x, p.z, p.x + d[0] * 7, p.z + d[1] * 7); // a stray beam dies in the dust
        carried = right;
      }
      lit = carried;
      lens.material = lit ? lensOn : lensOff;
      shaft.visible = lit;
      return lit;
    },
    setOpen(on) { open = on ? Math.max(open, 0.001) : 0; if (!on) slab.position.y = 3.9; },
    update(t, dt) {
      for (const p of pylons) { const want = -p.dir * Math.PI / 2; let d = want - p.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; p.yaw += d * Math.min(1, dt * 8); p.head.rotation.y = p.yaw; }
      poolM.opacity += ((lit ? 0.2 + Math.sin(t * 2.2) * 0.04 : 0) - poolM.opacity) * Math.min(1, dt * 5);
      wl.intensity += ((lit ? 26 : 0) - wl.intensity) * Math.min(1, dt * 5);
      ringM.opacity = lit ? 0.9 : 0.45;
      lens.rotation.y = t * (lit ? 2 : 0.3);
      if (open > 0 && open < 1) { open = Math.min(1, open + dt * 0.35); slab.position.y = 3.9 - open * 7.6; }
      seal.material.color.setRGB(1, 0.85, 0.54).multiplyScalar(lit ? 2.4 : 0.4);
    },
  };
}
