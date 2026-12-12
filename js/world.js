// Cinder Dock: the island, sky, props, Marshal Venn and the forge.
import {
  THREE, rng, fbm, SURF, surfMat, std, metal, cloth, hdr, softGlow, mesh, rbox, sphere, capsule, cyl, lathe, shadows, limb,
  cloudTexture, makeSky, radialTexture,
} from './gfx.js?v=67f21fe8';

export const ISLAND_R = 40;
export const SPAWN = new THREE.Vector3(0, 0, 7);
export const VENN_POS = new THREE.Vector3(3.2, 0, -5);
export const FORGE_POS = new THREE.Vector3(-4, 0, -5);

// A floating island body: lathe profile roughened with noise.
export function islandBody(R, depth, mat, seed) {
  const pts = [[R + 1.4, 0], [R + 1.7, -depth * 0.02], [R + 0.6, -depth * 0.06], [R * 0.86, -depth * 0.2], [R * 0.62, -depth * 0.42], [R * 0.4, -depth * 0.66], [R * 0.18, -depth * 0.88], [0.4, -depth]];
  const geo = lathe(pts, 72), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = Math.min(1, -y / (depth * 0.25));
    const s = 22 / R;
    const n = fbm(x * 0.09 * s + 40 + seed, z * 0.09 * s + 40 + y * 0.07 * s, 0, seed, 4) - 0.5;
    const k = 1 + n * 0.55 * d;
    p.setXYZ(i, x * k, y + n * depth * 0.05 * d, z * k);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

function boulder(r, s, mat) {
  const geo = sphere(s, 14, 10), p = geo.attributes.position, o = r() * 100;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.72 + fbm(x / s * 1.3 + o, z / s * 1.3 + y / s * 1.7 + o, 0, 2, 3) * 0.62;
    p.setXYZ(i, x * k, y * k * 0.75, z * k);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

function column(r, h, broken, stone) {
  const g = new THREE.Group();
  mesh(rbox(2, 0.35, 2, 0.06), stone, 0, 0.17, 0, g);
  mesh(cyl(0.86, 0.92, 0.26, 24), stone, 0, 0.48, 0, g);
  const shaft = mesh(cyl(0.6, 0.7, h, 24), stone, 0, 0.6 + h / 2, 0, g);
  // Fluting: shallow grooves cut by scaling alternate vertex columns inward.
  const p = shaft.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 - 0.035 * (0.5 + 0.5 * Math.cos(a * 12)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  shaft.geometry.computeVertexNormals();
  for (const y of [0.25, 0.5, 0.75]) mesh(new THREE.TorusGeometry(0.66 - y * 0.05, 0.035, 8, 24), stone, 0, 0.6 + h * y, 0, g).rotation.x = Math.PI / 2;
  if (broken) {
    const top = mesh(cyl(0.5, 0.6, 0.5, 20), stone, 0.05, 0.6 + h + 0.12, 0, g);
    top.rotation.set(0.25 * (r() - 0.5), 0, 0.3 * (r() - 0.5));
    const drum = mesh(cyl(0.6, 0.6, 1.1, 20), stone, 1.5 + r(), 0.55, r() * 1.5 - 0.7, g);
    drum.rotation.set(Math.PI / 2, 0, r() * 3);
  } else {
    mesh(cyl(0.9, 0.62, 0.3, 24), stone, 0, 0.6 + h + 0.15, 0, g);
    mesh(rbox(1.9, 0.3, 1.9, 0.05), stone, 0, 0.6 + h + 0.45, 0, g);
  }
  return g;
}

function makeVenn(trim) {
  const g = new THREE.Group();
  const robe = cloth(0x2b3550, 4, 4), skin = std(0xc8946e, { roughness: 0.65 }), dark = std(0x1c2130, { roughness: 0.8 }), steel = metal(0x9aa2b2);
  mesh(lathe([[0.02, 0], [0.56, 0], [0.5, 0.12], [0.37, 0.7], [0.3, 1.02], [0.33, 1.22], [0.3, 1.42], [0.14, 1.56], [0.02, 1.58]], 28), robe, 0, 0, 0, g);
  mesh(new THREE.TorusGeometry(0.315, 0.045, 10, 28), trim, 0, 1.04, 0, g).rotation.x = Math.PI / 2; // sash
  mesh(lathe([[0.02, 0], [0.5, 0], [0.44, 0.35], [0.36, 0.8], [0.3, 1.15], [0.02, 1.3]], 20), cloth(0x1d2438, 4, 4, { side: THREE.DoubleSide }), 0, 0.3, -0.1, g).scale.set(1, 1, 0.55); // cloak
  for (const s of [-1, 1]) {
    mesh(sphere(0.17, 18, 12), trim, s * 0.33, 1.5, 0, g).scale.set(1.1, 0.8, 1.1); // pauldron
    mesh(new THREE.TorusGeometry(0.15, 0.02, 8, 20), steel, s * 0.33, 1.46, 0, g).rotation.x = Math.PI / 2;
  }
  limb([-0.34, 1.45, 0], [-0.4, 1.05, 0.08], 0.075, robe, g);
  limb([-0.4, 1.05, 0.08], [-0.3, 0.92, 0.3], 0.065, robe, g);
  mesh(sphere(0.062), skin, -0.29, 0.9, 0.33, g);
  limb([0.34, 1.45, 0], [0.46, 1.12, 0.12], 0.075, robe, g);
  limb([0.46, 1.12, 0.12], [0.5, 1.2, 0.36], 0.065, robe, g);
  mesh(sphere(0.065), skin, 0.5, 1.21, 0.38, g);
  // Head.
  mesh(cyl(0.07, 0.085, 0.14, 12), skin, 0, 1.6, 0, g);
  const head = mesh(sphere(0.165, 24, 18), skin, 0, 1.78, 0, g);
  head.scale.set(0.92, 1.08, 1);
  mesh(sphere(0.045, 10, 8), skin, 0, 1.76, 0.165, g).scale.set(0.7, 1.1, 0.9); // nose
  for (const s of [-1, 1]) {
    mesh(sphere(0.02, 10, 8), std(0x101318, { roughness: 0.2 }), s * 0.062, 1.81, 0.142, g);
    mesh(rbox(0.07, 0.016, 0.03), std(0xd8d8d8), s * 0.064, 1.848, 0.142, g).rotation.z = -s * 0.2; // brow
    mesh(sphere(0.03, 8, 8), skin, s * 0.158, 1.78, 0, g).scale.set(0.5, 1, 0.8); // ear
  }
  const beard = mesh(new THREE.ConeGeometry(0.11, 0.26, 16), std(0xdcdcdc, { roughness: 1 }), 0, 1.62, 0.09, g);
  beard.rotation.x = Math.PI + 0.25; beard.scale.z = 0.7;
  mesh(new THREE.SphereGeometry(0.175, 24, 14, 0, Math.PI * 2, 0, 1.75), std(0xd0d0d0, { roughness: 1 }), 0, 1.795, -0.025, g).rotation.x = -0.45; // hair
  // Officer's cap.
  mesh(cyl(0.2, 0.17, 0.1, 24), dark, 0, 1.94, -0.01, g);
  mesh(cyl(0.215, 0.215, 0.025, 24), dark, 0, 1.995, -0.01, g);
  mesh(new THREE.TorusGeometry(0.172, 0.014, 8, 24), trim, 0, 1.9, -0.01, g).rotation.x = Math.PI / 2;
  mesh(rbox(0.2, 0.015, 0.12), dark, 0, 1.895, 0.15, g).rotation.x = 0.25;
  mesh(new THREE.OctahedronGeometry(0.03, 0), hdr(0xbfefff, 2), 0, 1.945, 0.185, g);
  // Staff of office.
  mesh(cyl(0.022, 0.026, 2.2, 10), steel, 0.5, 1.1, 0.38, g);
  mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 20), steel, 0.5, 2.26, 0.38, g);
  const gem = mesh(new THREE.OctahedronGeometry(0.075, 0), hdr(0x9fe4ff, 2.6), 0.5, 2.26, 0.38, g);
  gem.scale.y = 1.6;
  mesh(sphere(0.16), softGlow(0x7fd4ff, 0.9, 2.5), 0, 0, 0, gem);
  return { g, gem };
}

export function buildWorld(scene) {
  const r = rng(7);
  const W = { obstacles: [{ x: VENN_POS.x, z: VENN_POS.z, r: 0.9 }, { x: FORGE_POS.x, z: FORGE_POS.z, r: 1.6 }], legionMats: [], spinners: [], flags: [], wetMats: [], wind: 0.25, windU: { time: { value: 0 }, wind: { value: 0.25 } } };

  // Island.
  const grass = surfMat(SURF.grass, 16, 16), rock = surfMat(SURF.rock, 10, 3), stone = surfMat(SURF.stone, 2, 2);
  const top = mesh(new THREE.CircleGeometry(ISLAND_R + 1.5, 96), grass, 0, 0, 0, scene);
  top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
  const body = islandBody(ISLAND_R, 60, rock, 1);
  body.position.y = -0.02;
  scene.add(body);
  const dockMat = surfMat(SURF.tiles, 2.5, 2.5, { roughness: 0.8 });
  W.wetMats.push({ m: grass, dry: 0.9, wet: 0.5 }, { m: dockMat, dry: 0.8, wet: 0.16 }, { m: stone, dry: 0.9, wet: 0.45 });
  const dock = mesh(new THREE.CircleGeometry(9, 64), dockMat, 0, 0.03, 0, scene);
  dock.rotation.x = -Math.PI / 2; dock.receiveShadow = true;
  const rim = mesh(new THREE.TorusGeometry(9, 0.22, 10, 72), stone, 0, 0.02, 0, scene);
  rim.rotation.x = Math.PI / 2; rim.receiveShadow = true;
  const inlay = mesh(new THREE.RingGeometry(2.6, 2.78, 64), hdr(0x7fd4ff, 1.4), 0, 0.045, 0, scene);
  inlay.rotation.x = -Math.PI / 2;

  // Ruined columns.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + r() * 0.3, d = 15 + r() * 4, broken = r() < 0.45, h = broken ? 1.5 + r() * 2.5 : 4.5 + r() * 2;
    const c = column(r, h, broken, stone);
    c.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    c.rotation.y = r() * 6;
    scene.add(shadows(c, true, true));
    W.obstacles.push({ x: c.position.x, z: c.position.z, r: 1.3 });
  }
  // Boulders.
  const brock = surfMat(SURF.rock, 2, 2);
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2, d = 22 + r() * 17, s = 0.5 + r() * 1.5;
    const b = boulder(r, s, brock);
    b.position.set(Math.cos(a) * d, s * 0.25, Math.sin(a) * d);
    b.rotation.y = r() * 6;
    b.castShadow = b.receiveShadow = true;
    scene.add(b);
    if (s > 0.9) W.obstacles.push({ x: b.position.x, z: b.position.z, r: s * 0.95 });
  }
  // Shard crystals growing out of the ground.
  const crystal = new THREE.MeshStandardMaterial({ color: 0x8fdcff, emissive: 0x2a9dff, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.1, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = 20 + r() * 17, cx = Math.cos(a) * d, cz = Math.sin(a) * d;
    for (let j = 0; j < 4; j++) {
      const h = 0.7 + r() * 1.8;
      const c = mesh(new THREE.ConeGeometry(0.16 + r() * 0.16, h, 6), crystal, cx + (r() - 0.5) * 0.8, h * 0.42, cz + (r() - 0.5) * 0.8, scene);
      c.rotation.set((r() - 0.5) * 0.7, r() * 6, (r() - 0.5) * 0.7);
      c.castShadow = true;
    }
    if (i < 3) { const l = new THREE.PointLight(0x55bbff, 4, 7); l.position.set(cx, 1, cz); scene.add(l); }
    W.obstacles.push({ x: cx, z: cz, r: 0.7 });
  }
  // Grass tufts.
  {
    const geo = new THREE.BufferGeometry();
    const v = [], c = [], lo = new THREE.Color(0x4f7a34), hi = new THREE.Color(0xb9dc6a);
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI, dx = Math.cos(a) * 0.035, dz = Math.sin(a) * 0.035, lean = (b - 1) * 0.1;
      v.push(-dx, 0, -dz, dx, 0, dz, lean, 0.3, lean * 0.5);
      c.push(lo.r, lo.g, lo.b, lo.r, lo.g, lo.b, hi.r, hi.g, hi.b);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const gm = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    gm.onBeforeCompile = (sh) => { // blades lean and shiver with the wind
      sh.uniforms.uTime = W.windU.time; sh.uniforms.uWind = W.windU.wind;
      sh.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27; float sw = (sin(uTime * (1.6 + uWind * 2.6) + ph) * 0.5 + 0.45 * uWind) * uWind * 0.24 * (position.y / 0.3); transformed.x += sw; transformed.z += sw * 0.4;');
    };
    W.grassMat = gm;
    const N = 16000, inst = new THREE.InstancedMesh(geo, gm, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = r() * Math.PI * 2, d = 9.6 + Math.sqrt(r()) * (ISLAND_R - 9), s = 0.35 + r() * 0.6;
      m.compose(ps.set(Math.cos(a) * d, 0, Math.sin(a) * d), q.setFromAxisAngle(up, r() * 6.28), sc.set(s, s * (0.7 + r() * 0.8), s));
      inst.setMatrixAt(i, m);
    }
    scene.add(inst);
  }

  // The island's shard of the Heart, floating overhead.
  const shard = new THREE.Group();
  shard.position.set(0, 17, 0);
  const core = mesh(new THREE.OctahedronGeometry(2, 0), new THREE.MeshStandardMaterial({ color: 0xbfefff, emissive: 0x58c4ff, emissiveIntensity: 2.2, roughness: 0.1, flatShading: true }), 0, 0, 0, shard);
  core.scale.y = 1.9;
  mesh(sphere(3.6, 24, 16), softGlow(0x6fcfff, 0.7, 2.2), 0, 0, 0, shard).scale.y = 1.6;
  const orbit = new THREE.Group();
  shard.add(orbit);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const f = mesh(new THREE.OctahedronGeometry(0.22 + r() * 0.2, 0), hdr(0xa8e6ff, 1.8), Math.cos(a) * 4.2, (r() - 0.5) * 3, Math.sin(a) * 4.2, orbit);
    f.scale.y = 2;
  }
  scene.add(shard);
  W.spinners.push({ o: core, spin: 0.3 }, { o: orbit, spin: -0.5 }, { o: shard, bob: 0.6, y: 17 });
  const beam = mesh(cyl(0.25, 1.6, 15.5, 24), softGlow(0x7fd4ff, 0.5, 1.5), 0, 7.8, 0, scene);
  beam.material.side = THREE.DoubleSide;
  const sl = new THREE.PointLight(0x8fd8ff, 60, 45);
  sl.position.set(0, 13, 0);
  scene.add(sl);

  // Far islands.
  const farGrass = surfMat(SURF.grass, 4, 4), farRock = surfMat(SURF.rock, 5, 2);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + r(), d = 120 + r() * 170, s = 9 + r() * 18, y = -12 + r() * 55;
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * d, y, Math.sin(a) * d);
    g.add(islandBody(s, s * 1.9, farRock, i + 2));
    mesh(new THREE.CircleGeometry(s + 1.5, 40), farGrass, 0, 0.02, 0, g).rotation.x = -Math.PI / 2;
    const fs = mesh(new THREE.OctahedronGeometry(s * 0.1, 0), hdr(0xa8e6ff, 2, { fog: false }), 0, s * 0.8, 0, g);
    fs.scale.y = 1.9;
    for (let k = 0; k < 3; k++) { const c = mesh(cyl(s * 0.03, s * 0.035, s * (0.2 + r() * 0.2), 10), stone, (r() - 0.5) * s, s * 0.12, (r() - 0.5) * s, g); c.rotation.z = (r() - 0.5) * 0.2; }
    scene.add(g);
    W.spinners.push({ o: g, bob: 1.5, y, phase: i });
  }

  // Marshal Venn.
  const trim = metal(0x888888, 0.45);
  W.legionMats.push(trim);
  const venn = makeVenn(trim);
  venn.g.position.copy(VENN_POS);
  venn.g.rotation.y = Math.atan2(SPAWN.x - VENN_POS.x, SPAWN.z - VENN_POS.z);
  scene.add(shadows(venn.g, true, false));
  W.vennMarker = mesh(new THREE.OctahedronGeometry(0.16, 0), hdr(0xffd35a, 2.4), VENN_POS.x, 2.75, VENN_POS.z, scene);
  W.vennMarker.scale.y = 1.6;
  mesh(sphere(0.34), softGlow(0xffc23a, 0.8, 2.5), 0, 0, 0, W.vennMarker);
  W.spinners.push({ o: W.vennMarker, spin: 2, bob: 0.1, y: 2.75 });

  // The forge.
  const forge = new THREE.Group();
  forge.position.copy(FORGE_POS);
  const iron = metal(0x555a66, 0.55), fstone = surfMat(SURF.stone, 3, 1);
  mesh(lathe([[0.02, 0], [1.55, 0], [1.5, 0.18], [1.2, 0.3], [1.15, 0.75], [1.3, 0.9], [1.0, 0.9], [0.9, 0.7], [0.02, 0.7]], 32), fstone, 0, 0, 0, forge);
  const coals = mesh(new THREE.CircleGeometry(0.95, 32), hdr(0xff7a1a, 2.6), 0, 0.74, 0, forge);
  coals.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 9; i++) mesh(new THREE.DodecahedronGeometry(0.1 + r() * 0.1, 0), std(0x1a1512, { roughness: 1 }), (r() - 0.5) * 1.3, 0.78, (r() - 0.5) * 1.3, forge);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5, x = Math.cos(a) * 1.35, z = Math.sin(a) * 1.35;
    limb([x, 0.2, z], [x * 0.92, 2.1, z * 0.92], 0.07, iron, forge);
    limb([x * 0.92, 2.1, z * 0.92], [x * 0.45, 2.75, z * 0.45], 0.06, iron, forge);
    mesh(sphere(0.08), hdr(0xffb04a, 2.4), x * 0.45, 2.75, z * 0.45, forge);
  }
  const orb = mesh(new THREE.IcosahedronGeometry(0.3, 1), hdr(0xffd28a, 3), 0, 1.9, 0, forge);
  mesh(sphere(0.75), softGlow(0xff8a2a, 1.1, 2), 0, 0, 0, orb);
  W.spinners.push({ o: orb, spin: 1.2, bob: 0.1, y: 1.9 });
  // Anvil beside it.
  const anvil = new THREE.Group();
  anvil.position.set(1.9, 0, 0.9); anvil.rotation.y = 0.5;
  mesh(rbox(0.5, 0.5, 0.4, 0.05), fstone, 0, 0.25, 0, anvil);
  mesh(rbox(0.3, 0.2, 0.25, 0.03), iron, 0, 0.6, 0, anvil);
  mesh(rbox(0.85, 0.16, 0.34, 0.04), iron, 0, 0.78, 0, anvil);
  const horn = mesh(new THREE.ConeGeometry(0.08, 0.35, 12), iron, 0.58, 0.79, 0, anvil);
  horn.rotation.z = -Math.PI / 2;
  forge.add(anvil);
  const fl = new THREE.PointLight(0xff8a3a, 14, 12);
  fl.position.set(0, 1.9, 0);
  forge.add(fl);
  scene.add(shadows(forge, true, true));
  W.forgeLight = fl;

  // Legion banners around the dock.
  const flag = cloth(0x888888, 2, 4, { side: THREE.DoubleSide });
  W.legionMats.push(flag);
  const pole = metal(0x4a4f5a, 0.5);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = Math.cos(a) * 9.6, z = Math.sin(a) * 9.6;
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = -a + Math.PI / 2;
    mesh(cyl(0.05, 0.07, 5.4, 12), pole, 0, 2.7, 0, g);
    mesh(cyl(0.22, 0.28, 0.25, 16), pole, 0, 0.12, 0, g);
    mesh(sphere(0.09), hdr(0xbfefff, 2), 0, 5.45, 0, g);
    limb([0, 5.1, 0], [1.05, 5.1, 0], 0.025, pole, g);
    const f = mesh(new THREE.PlaneGeometry(1, 2.6, 8, 14), flag, 0.55, 3.75, 0, g);
    f.castShadow = true;
    W.flags.push({ f, base: f.geometry.attributes.position.array.slice(), phase: i * 1.7 });
    scene.add(shadows(g, true, false));
    W.obstacles.push({ x, z, r: 0.35 });
  }

  W.update = (t, dt) => {
    for (const s of W.spinners) {
      if (s.spin) s.o.rotation.y += s.spin * dt;
      if (s.bob) s.o.position.y = s.y + Math.sin(t * 0.8 + (s.phase || 0)) * s.bob;
    }
    for (const fl of W.flags) {
      const p = fl.f.geometry.attributes.position, b = fl.base;
      for (let i = 0; i < p.count; i++) {
        const y = b[i * 3 + 1], k = (1.3 - y) / 2.6; // 0 at the top bar, 1 at the free end
        p.setZ(i, Math.sin(t * (1.4 + W.wind * 3) + y * 2.4 + b[i * 3] * 2 + fl.phase) * (0.06 + W.wind * 0.3) * k + W.wind * 0.35 * k * k);
      }
      p.needsUpdate = true;
      fl.f.geometry.computeVertexNormals();
    }
    W.forgeLight.intensity = 14 + Math.sin(t * 9) * 2 + Math.sin(t * 23) * 1.5;
    venn.gem.rotation.y = t;
  };
  return W;
}
