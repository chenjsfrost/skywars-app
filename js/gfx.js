// Rendering pipeline and shared look: bloom, shadows, procedural textures, materials.
import * as THREE from 'three';
import { EffectComposer } from './vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from './vendor/jsm/geometries/RoundedBoxGeometry.js';

export { THREE };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- noise
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// Value noise that tiles every `period` units (period 0 = no tiling).
export function vnoise(x, y, period = 0, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = period ? (a) => ((a % period) + period) % period : (a) => a;
  const a = hash2(w(xi), w(yi), seed), b = hash2(w(xi + 1), w(yi), seed), c = hash2(w(xi), w(yi + 1), seed), d = hash2(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, period = 0, seed = 0, oct = 4) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f, period * f, seed + o * 17); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}

// ---------------------------------------------------------------- procedural surfaces (colour + normal map)
// height(u, v) -> 0..1 tiles over the unit square; colour blends a -> b by height.
export function makeSurface({ size = 256, height, a, b, bump = 2, grain = 0.06, seed = 1 }) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = height(x / size, y / size);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cc = mk(), nc = mk(), cg = cc.getContext('2d'), ng = nc.getContext('2d');
  const ci = cg.createImageData(size, size), ni = ng.createImageData(size, size);
  const A = new THREE.Color(a), B = new THREE.Color(b);
  // Work in sRGB bytes so the canvas reads as the colours given.
  const as = [A.r, A.g, A.b].map((v) => Math.pow(v, 1 / 2.2)), bs = [B.r, B.g, B.b].map((v) => Math.pow(v, 1 / 2.2));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, h = H[i], g = (hash2(x, y, seed) - 0.5) * grain;
    for (let k = 0; k < 3; k++) ci.data[i * 4 + k] = clamp(lerp(as[k], bs[k], h) + g, 0, 1) * 255;
    ci.data[i * 4 + 3] = 255;
    const hx = H[y * size + ((x + 1) % size)] - H[y * size + ((x + size - 1) % size)];
    const hy = H[((y + 1) % size) * size + x] - H[((y + size - 1) % size) * size + x];
    const nx = -hx * bump * size / 64, ny = -hy * bump * size / 64, l = Math.hypot(nx, ny, 1);
    ni.data[i * 4] = (nx / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[i * 4 + 3] = 255;
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(cc), normalMap = new THREE.CanvasTexture(nc);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, normalMap };
}
// A material from a surface with its own repeat.
export function surfMat(surf, rx, ry, opts = {}) {
  const map = surf.map.clone(), normalMap = surf.normalMap.clone();
  map.repeat.set(rx, ry); normalMap.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial(Object.assign({ map, normalMap, roughness: 0.9, metalness: 0 }, opts));
}

export const SURF = {};
export function buildSurfaces() {
  SURF.grass = makeSurface({ seed: 3, a: 0x41672f, b: 0x8fb04e, bump: 1.2, grain: 0.1, height: (u, v) => fbm(u * 8, v * 8, 8, 3, 5) });
  SURF.rock = makeSurface({ seed: 5, a: 0x4a423c, b: 0xa79a8a, bump: 4, grain: 0.05, height: (u, v) => { const n = fbm(u * 6, v * 6, 6, 5, 5); return Math.abs(n - 0.5) * 1.6 + fbm(u * 16, v * 16, 16, 9, 2) * 0.2; } });
  SURF.stone = makeSurface({ seed: 7, a: 0x77726a, b: 0xc9c2b4, bump: 2, grain: 0.05, height: (u, v) => fbm(u * 8, v * 8, 8, 7, 4) });
  SURF.tiles = makeSurface({ seed: 11, a: 0x5e5a55, b: 0xbdb5a6, bump: 3, grain: 0.05, height: (u, v) => {
    const t = 8, fu = (u * t) % 1, fv = (v * t) % 1, edge = Math.min(fu, 1 - fu, fv, 1 - fv);
    const tile = hash2(Math.floor(u * t), Math.floor(v * t), 11) * 0.25;
    return 0.3 + clamp(edge * 30, 0, 1) * (0.3 + tile + fbm(u * 16, v * 16, 16, 11, 3) * 0.25);
  } });
  SURF.metal = makeSurface({ seed: 13, a: 0xa4a9b3, b: 0xd5d9e0, bump: 0.25, grain: 0.03, height: (u, v) => fbm(u * 2, v * 48, 2, 13, 3) });
  SURF.leather = makeSurface({ seed: 23, a: 0x9a9a9a, b: 0xffffff, bump: 1.6, grain: 0.05, height: (u, v) => { const n = fbm(u * 28, v * 28, 28, 23, 2); return Math.pow(Math.abs(n - 0.5) * 2, 0.6); } });
  SURF.plate = makeSurface({ seed: 29, a: 0xa8adb6, b: 0xffffff, bump: 0.5, grain: 0.03, height: (u, v) => { const scratch = Math.pow(vnoise(u * 3, v * 90, 3, 29), 6) + Math.pow(vnoise(u * 70, v * 4, 4, 31), 7); return clamp(0.75 - scratch * 0.9 + (fbm(u * 6, v * 6, 6, 33, 3) - 0.5) * 0.4, 0, 1); } });
  SURF.cloth = makeSurface({ seed: 17, a: 0xececec, b: 0xffffff, bump: 0.6, grain: 0.04, height: (u, v) => 0.5 + 0.25 * Math.sin(u * Math.PI * 2 * 40) + 0.25 * Math.sin(v * Math.PI * 2 * 40) });
}

// ---------------------------------------------------------------- materials and geometry helpers
export const std = (color, opts) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0 }, opts));
export const metal = (color, rough = 0.38) => surfMat(SURF.metal, 1, 1, { color, roughness: rough, metalness: 0.85 });
export const leather = (color, rough = 0.6) => surfMat(SURF.leather, 2, 2, { color, roughness: rough });
export const plate = (color, rough = 0.4) => surfMat(SURF.plate, 1, 1, { color, roughness: rough, metalness: 0.88 });
export const cloth = (color, rx = 3, ry = 3, opts) => { const m = surfMat(SURF.cloth, rx, ry, Object.assign({ color, roughness: 0.95 }, opts)); m.userData.fabric = true; return m; };
// Brighter than white, so the bloom pass picks it up.
export function hdr(color, k = 2.5, opts) {
  return new THREE.MeshBasicMaterial(Object.assign({ color: new THREE.Color(color).multiplyScalar(k) }, opts));
}
// Soft glow shell: bright where the surface faces you, fading to nothing at the silhouette.
export function softGlow(color, opacity = 1, power = 2) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uPower: { value: power } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; uniform float uPower; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(max(dot(normalize(vN), normalize(vV)), 0.0), uPower); gl_FragColor = vec4(uColor * f * uOpacity, 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  m.color = m.uniforms.uColor.value;
  m.setOpacity = (v) => { m.uniforms.uOpacity.value = v; };
  return m;
}
export function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
}
export const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r === undefined ? Math.min(w, h, d) * 0.3 : r);
export const sphere = (r, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
export const capsule = (r, len, seg = 14) => new THREE.CapsuleGeometry(r, len, 6, seg);
export const cyl = (rt, rb, h, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const lathe = (pts, seg = 32) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg);
export function shadows(obj, cast = true, receive = false) {
  obj.traverse((o) => { if (o.isMesh && !o.material.transparent && !o.isInstancedMesh && !o.userData.noShadow) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
// Fuse sibling pieces that share a material into one mesh. A soldier is built from about seventy small parts, and every
// part is a separate order to the graphics card (two with shadows): fused, the same figure costs a third as many.
// Only plain leaf meshes under the same joint are fused, so every joint still moves as before.
const fusable = (c) => c.isMesh && !c.isInstancedMesh && !c.isSkinnedMesh && !c.children.length && c.visible && !Array.isArray(c.material) && !c.renderOrder && !c.userData.keep
  && c.geometry.attributes.position && c.geometry.attributes.normal && !c.geometry.morphAttributes.position;
const fuseKey = (c) => c.material.uuid + (c.castShadow ? 'c' : '') + (c.receiveShadow ? 'r' : '');
// p: where the fused mesh goes. lists: groups of meshes to fuse. matOf(c): the piece's placement measured from p.
function fuse(p, lists, matOf) {
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  {
    for (const list of lists) {
      if (list.length < 2) continue;
      let nv = 0, ni = 0;
      for (const c of list) { const ge = c.geometry; nv += ge.attributes.position.count; ni += ge.index ? ge.index.count : ge.attributes.position.count; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const c of list) {
        const ge = c.geometry, P = ge.attributes.position, N = ge.attributes.normal, U = ge.attributes.uv, n = P.count;
        const M = matOf(c);
        nm.getNormalMatrix(M);
        const flip = M.determinant() < 0; // a mirrored piece needs its triangles turned back to face out
        for (let i = 0; i < n; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(M); pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
          if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
        }
        const m = ge.index ? ge.index.count : n;
        for (let i = 0; i + 2 < m; i += 3) {
          const a = ge.index ? ge.index.getX(i) : i, b = ge.index ? ge.index.getX(i + 1) : i + 1, d = ge.index ? ge.index.getX(i + 2) : i + 2;
          idx[io + i] = vo + a; idx[io + i + 1] = vo + (flip ? d : b); idx[io + i + 2] = vo + (flip ? b : d);
        }
        vo += n; io += m;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const one = new THREE.Mesh(geo, list[0].material);
      one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow;
      for (const c of list) c.parent.remove(c);
      p.add(one);
    }
  }
}
export function bake(root, shallow) { // shallow: only root's own pieces, leaving whatever hangs below it alone
  const parents = [];
  if (shallow) parents.push(root); else root.traverse((o) => { if (o.children.length > 1) parents.push(o); });
  for (const p of parents) {
    const by = new Map();
    for (const c of p.children) {
      if (!fusable(c)) continue;
      const k = fuseKey(c);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(c);
    }
    fuse(p, by.values(), (c) => { c.updateMatrix(); return c.matrix; });
  }
  return root;
}
// For scenery that never moves inside itself: every piece of one material, however deeply nested, becomes one mesh.
export function bakeDeep(root) {
  const by = new Map(), inv = new THREE.Matrix4(), M = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  inv.copy(root.matrixWorld).invert();
  root.traverse((c) => {
    if (c === root || !fusable(c)) return;
    const k = fuseKey(c);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(c);
  });
  fuse(root, [...by.values()], (c) => M.multiplyMatrices(inv, c.matrixWorld));
  return root;
}
// A capsule limb running from point a to point b.
export function limb(a, b, r, mat, parent) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const m = mesh(capsule(r, len), mat, 0, 0, 0, parent);
  m.position.copy(A).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

let _radial = null;
export function radialTexture() {
  if (_radial) return _radial;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.5)'); gr.addColorStop(0.6, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _radial = new THREE.CanvasTexture(cv);
  return _radial;
}
export function cloudTexture(seed) {
  const r = rng(seed), cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 50 + r() * 156, y = 52 + r() * 30 - Math.abs(x - 128) * 0.05, rad = 18 + r() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,.5)'); gr.addColorStop(0.5, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- sky
export function makeSky(sunDir) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(0x1d58c4) }, uHorizon: { value: new THREE.Color(0xa9d4f5) }, uLow: { value: new THREE.Color(0xf7dfc0) },
      uSun: { value: sunDir.clone().normalize() }, uSunPower: { value: 1 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uLow; uniform vec3 uSun; uniform float uSunPower; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = d.y > 0.0 ? mix(uHorizon, uTop, pow(d.y, 0.55)) : mix(uHorizon, uLow, min(1.0, -d.y * 3.0));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 6.0) * 0.25 + pow(s, 60.0) * 0.5) + vec3(1.0, 0.95, 0.85) * pow(s, 1500.0) * 12.0 * uSunPower;
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(800, 32, 20), mat);
}

// ---------------------------------------------------------------- renderer + post-processing
export function createRenderer(canvas, scene, camera) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let composer = null, bloom = null, high = true, level = 2; // level: 2 high, 1 light (phones), 0 battery saver
  // What each level draws: pixels per screen point (at most), edge-smoothing samples, glow size (0 none), shadows.
  const LEVELS = [{ ratio: 1, samples: 0, bloom: 0, shadows: false }, { ratio: 1.25, samples: 0, bloom: 0.5, shadows: false }, { ratio: 2, samples: 4, bloom: 1, shadows: true }];
  let tune = null, lamps = true, scale = 1;

  function build() {
    const w = window.innerWidth, h = window.innerHeight;
    // Most of a phone's heat is pixels: the lighter settings draw fewer of them, smooth fewer edges and glow at half size.
    const L = Object.assign({}, LEVELS[level], tune), ratio = Math.min(window.devicePixelRatio || 1, L.ratio) * scale;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = L.shadows;
    if (composer) composer.dispose();
    composer = null; bloom = null;
    camera.aspect = w / h;
    camera.fov = w < h ? 100 : 80; // a wide view; portrait phones need a much taller one to keep the sides visible
    camera.updateProjectionMatrix();
    lamps = L.shadows;
    const rt = new THREE.WebGLRenderTarget(w * ratio, h * ratio, { type: THREE.HalfFloatType, samples: L.samples });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    if (L.bloom) {
      bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.45, 0.4, 1.0);
      composer.addPass(bloom);
      if (L.bloom < 1) bloom.setSize(w * ratio * L.bloom, h * ratio * L.bloom);
    }
    composer.addPass(new OutputPass());
  }
  return {
    renderer,
    get high() { return high; },
    get level() { return level; },
    setQuality(n) { level = n === true ? 2 : n === false ? 1 : n; high = level === 2; build(); scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); },
    setTune(o) { tune = o; build(); scene.traverse((m) => { if (m.material) m.material.needsUpdate = true; }); },
    resize: build,
    render() { composer.render(); },
    // A last resort for a screen that is still too much on battery saver: draw fewer pixels and let the browser stretch them.
    get scale() { return scale; },
    setScale(s) { scale = s; build(); },
    // Small lamps (forge, braziers, blade glow) each add work to every lit surface on screen. Below High they are left
    // out: the glowing shapes stay, only the light they cast goes. Called now and then, since lamps come and go.
    tidyLamps() { scene.traverse((o) => { if (o.isPointLight) o.layers.set(lamps ? 0 : 1); }); },
  };
}
