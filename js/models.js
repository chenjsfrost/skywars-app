// First-person hands and weapons, and enemy models.
import { bake, THREE, std, metal, cloth, leather, plate, hdr, softGlow, mesh, rbox, sphere, capsule, cyl, lathe, limb, shadows, radialTexture, lerp } from './gfx.js?v=67f21fe8';

const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const DEG = Math.PI / 180;

// The energy part of a weapon: a hot core plus the upgrade glow tiers (levels 5/10/15/20).
// Built along local +Y, `len` long, centred on the parent's origin. `wid` is the core radius.
export function makeEnergy(parent, len, wid, color) {
  const g = new THREE.Group();
  parent.add(g);
  const tinted = [];
  const coreMat = hdr(0xffffff, 1);
  const core = mesh(capsule(wid, len, 12), coreMat, 0, 0, 0, g);
  core.scale.set(1.2, 1, 0.5); // a flat edge rather than a round beam
  const shell = (k, op, pow) => { const m = softGlow(color, op, pow); tinted.push(m); const s = mesh(capsule(wid * k, len, 14), m, 0, 0, 0, g); s.scale.set(1.1, 1, 0.75); return s; };
  const glow0 = shell(2.6, 0.9, 1.6), aura = shell(5, 0, 2.6), corona = shell(9, 0, 3.2);
  const streak = mesh(capsule(wid * 1.25, len * 0.07, 8), hdr(0xffffff, 1.6), 0, 0, 0, g);
  streak.scale.set(1.2, 1, 0.55);
  const N = 40, sp = new Float32Array(N * 3), seeds = [];
  for (let i = 0; i < N; i++) seeds.push([Math.random() * 6.28, Math.random(), 0.5 + Math.random()]);
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const smat = new THREE.PointsMaterial({ color, map: radialTexture(), size: Math.max(0.03, wid * 1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  tinted.push(smat);
  const sparks = new THREE.Points(sgeo, smat);
  sparks.frustumCulled = false;
  g.add(sparks);
  const fmat = new THREE.SpriteMaterial({ map: radialTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  tinted.push(fmat);
  [-0.5, 0.5].forEach((s) => { const f = new THREE.Sprite(fmat); f.position.y = s * len; f.scale.setScalar(Math.max(0.12, wid * 12)); g.add(f); });
  const rings = [-1, 1].map((s) => {
    const m = softGlow(color, 0, 1); tinted.push(m);
    const r = mesh(new THREE.TorusGeometry(wid * 4.5, wid * 0.4, 8, 32), m, 0, s * len * 0.4, 0, g);
    r.rotation.x = Math.PI / 2;
    return r;
  });
  const light = new THREE.PointLight(color, 0, 3);
  g.add(light);
  tinted.push(light);
  const white = new THREE.Color(0xffffff), tmp = new THREE.Color();
  const api = {
    setColor(hex) {
      const c = new THREE.Color(hex);
      tinted.forEach((m) => m.color.copy(c));
      coreMat.color.copy(tmp.copy(c).lerp(white, 0.3)).multiplyScalar(1.12);
    },
    update(tier, t) {
      core.scale.x = 1.2 + Math.sin(t * 47) * 0.07 + Math.sin(t * 113) * 0.04; // the "arc" crackle
      glow0.material.setOpacity(0.42 + Math.sin(t * 31) * 0.04 + (tier >= 1 ? 0.12 + Math.sin(t * 5) * 0.07 : 0));
      streak.visible = tier >= 1;
      streak.position.y = (((t * 0.8) % 1) - 0.5) * len * 0.96;
      aura.material.setOpacity(tier >= 2 ? 0.16 + Math.sin(t * 3.2) * 0.07 : 0);
      aura.scale.x = 1.1 + (tier >= 2 ? Math.sin(t * 3.2) * 0.15 : 0);
      smat.opacity = tier >= 3 ? 1 : 0;
      if (tier >= 3) {
        for (let i = 0; i < N; i++) {
          const s = seeds[i], k = (s[1] + t * 0.3 * s[2]) % 1, a = s[0] + t * 1.4 * s[2], rad = wid * (3 + 4 * Math.sin(k * Math.PI));
          sp[i * 3] = Math.cos(a) * rad; sp[i * 3 + 1] = (k - 0.5) * len * 1.15; sp[i * 3 + 2] = Math.sin(a) * rad;
        }
        sgeo.attributes.position.needsUpdate = true;
      }
      const on4 = tier >= 4;
      corona.material.setOpacity(on4 ? 0.08 + Math.sin(t * 2) * 0.03 : 0);
      fmat.opacity = on4 ? 0.26 + Math.sin(t * 4) * 0.08 : 0;
      light.intensity = on4 ? 0.4 : tier >= 2 ? 0.2 : 0.08;
      rings.forEach((r, i) => {
        r.material.setOpacity(on4 ? 0.9 : 0);
        r.position.y = (i ? 1 : -1) * len * (0.26 + 0.16 * Math.sin(t * 1.7 + i * 2));
        r.rotation.z = t * (i ? 2 : -2);
        r.rotation.x = Math.PI / 2 + Math.sin(t * 1.3 + i) * 0.35;
      });
    },
  };
  api.setColor(color);
  return api;
}

// A gloved, jointed hand gripping something that runs along its local Y axis. side: 1 right, -1 left.
let BRACER = null; // rarity of the arms gear worn, or null
function makeHand(parent, root, sleeveColor, side) {
  const hand = new THREE.Group();
  parent.add(hand);
  const h = new THREE.Group(); // mirrored for the left hand
  h.scale.x = side;
  hand.add(h);
  const glove = leather(0x5a606e), pad = leather(0x343843), armour = plate(sleeveColor, 0.4), steel = metal(0x8f95a1, 0.35);
  const Rc = 0.033, at = (deg, rad, y) => [rad * Math.cos(deg * DEG), y, rad * Math.sin(deg * DEG)];
  // Four fingers, each three phalanges curling round the grip from the knuckle.
  const LEN = [0.94, 1.04, 0.98, 0.8], RAD = [0.0112, 0.0116, 0.011, 0.0098];
  for (let i = 0; i < 4; i++) {
    const y = (1.5 - i) * 0.0228, r = RAD[i], l = LEN[i];
    const mcp = at(38, Rc + 0.013, y), pip = at(-42 * l, Rc + 0.004, y * 0.97), dip = at(-42 * l - 62, Rc, y * 0.94), tip = at(-42 * l - 62 - 50 * l, Rc - 0.002, y * 0.92);
    limb(mcp, pip, r, glove, h);
    limb(pip, dip, r * 0.94, glove, h);
    limb(dip, tip, r * 0.87, glove, h);
    mesh(sphere(r * 1.2, 12, 10), glove, ...mcp, h);
    mesh(sphere(r * 1.07, 10, 8), pad, ...pip, h);
    mesh(sphere(r * 1.0, 10, 8), pad, ...dip, h);
    const kp = mesh(rbox(0.011, 0.019, 0.022, 0.004), armour, ...at(34, Rc + 0.026, y), h); // knuckle plate
    kp.rotation.y = -34 * DEG;
    const fp = mesh(rbox(0.006, 0.017, 0.028, 0.0025), steel, ...at(2, Rc + 0.019, y), h); // finger plate
    fp.rotation.y = 4 * DEG;
  }
  // Thumb wraps the near side.
  const t0 = [0.036, 0.04, 0.074], t1 = at(74, 0.037, 0.053), t2 = at(120, 0.035, 0.057), t3 = at(160, 0.033, 0.054);
  limb(t0, t1, 0.0135, glove, h); limb(t1, t2, 0.0122, glove, h); limb(t2, t3, 0.0108, glove, h);
  mesh(sphere(0.0135, 10, 8), pad, ...t1, h); mesh(sphere(0.012, 10, 8), pad, ...t2, h);
  // Back of the hand, palm heel, armour and cuff.
  const back = mesh(rbox(0.032, 0.096, 0.1, 0.014), glove, 0.047, -0.003, 0.074, h);
  back.rotation.y = 0.18;
  mesh(sphere(0.03, 14, 10), pad, 0.022, -0.012, 0.055, h).scale.set(0.9, 1.3, 1.2);
  const bp = mesh(rbox(0.008, 0.07, 0.066, 0.004), armour, 0.066, -0.003, 0.08, h);
  bp.rotation.y = 0.18;
  const bl = mesh(rbox(0.003, 0.05, 0.006, 0.001), hdr(sleeveColor, 2), 0.0705, -0.003, 0.08, h);
  bl.rotation.y = 0.18;
  for (const z of [0.05, 0.108]) { const st = mesh(rbox(0.036, 0.1, 0.008, 0.003), pad, 0.048, -0.003, z, h); st.rotation.y = 0.18; } // straps
  const wristP = [0.054, -0.01, 0.122];
  const wrist = new THREE.Object3D();
  wrist.position.set(...wristP);
  h.add(wrist);

  // Forearm lives in camera space and always runs from the wrist to a fixed shoulder point.
  const fore = new THREE.Group();
  root.add(fore);
  const g1 = cyl(0.064, 0.04, 0.68, 22); g1.rotateX(Math.PI / 2); g1.translate(0, 0, 0.34);
  mesh(g1, cloth(sleeveColor, 2, 6), 0, 0, 0, fore);
  const g2 = cyl(0.052, 0.045, 0.06, 22); g2.rotateX(Math.PI / 2);
  mesh(g2, pad, 0, 0, 0.012, fore); // glove cuff
  const g3 = cyl(0.058, 0.047, 0.2, 22); g3.rotateX(Math.PI / 2);
  mesh(g3, plate(BRACER == null ? new THREE.Color(sleeveColor).multiplyScalar(0.75) : GEARC[BRACER], BRACER == null ? 0.42 : 0.33), 0, 0, 0.16, fore); // bracer
  if (BRACER != null) { const g4 = new THREE.CylinderGeometry(0.066, 0.06, 0.2, 22, 1, true, Math.PI * 0.5, Math.PI); g4.rotateX(Math.PI / 2); const v = mesh(g4, plate(GEARC[BRACER], 0.33), 0, 0, 0.37, fore); v.material.side = THREE.DoubleSide; } // a vambrace plate over the forearm
  for (const [z, r] of [[0.062, 0.0485], [0.258, 0.059]]) mesh(new THREE.TorusGeometry(r, 0.0055, 8, 26), steel, 0, 0, z, fore);
  mesh(new THREE.TorusGeometry(0.054, 0.0035, 8, 26), hdr(sleeveColor, 2), 0, 0, 0.16, fore);
  for (const a of [0.6, 2.2, 3.9, 5.4]) mesh(sphere(0.006, 8, 6), steel, Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.22, fore); // rivets
  bake(h); bake(fore); // a hand is some sixty small pieces that never move against each other
  return { hand, wrist, fore, shoulder: new THREE.Vector3(side * 0.36, -0.7, 0.12) };
}

// A flat side-profile (x forward, y up) extruded to `width` with bevelled edges; forward becomes -Z.
function profile(pts, width, bevel = 0.003) {
  const sh = new THREE.Shape();
  pts.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
  const d = width - bevel * 2;
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 });
  g.translate(0, 0, -d / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------- the other weapon types
// A short one-hand energy blade built on pivot, gripped at its origin.
function oneHandBlade(pivot, ctx, len) {
  const { steel, gripM, brass, color, energies } = ctx;
  mesh(lathe([[0.001, -0.12], [0.016, -0.12], [0.024, -0.108], [0.024, -0.095], [0.018, -0.088], [0.018, 0.075], [0.024, 0.08], [0.024, 0.092], [0.02, 0.098], [0.028, 0.108], [0.03, 0.12], [0.012, 0.124], [0.001, 0.118]], 24), steel, 0, 0, 0, pivot);
  mesh(cyl(0.0195, 0.0195, 0.15, 20), gripM, 0, -0.008, 0, pivot);
  for (let i = 0; i < 5; i++) mesh(new THREE.TorusGeometry(0.0197, 0.002, 6, 20), gripM, 0, -0.07 + i * 0.03, 0, pivot).rotation.x = Math.PI / 2;
  mesh(new THREE.TorusGeometry(0.0205, 0.0028, 8, 22), brass, 0, 0.078, 0, pivot).rotation.x = Math.PI / 2;
  mesh(rbox(0.1, 0.018, 0.04, 0.007), steel, 0, 0.1, 0, pivot);
  mesh(rbox(0.07, 0.006, 0.044, 0.002), hdr(color, 1.8), 0, 0.1, 0, pivot);
  mesh(sphere(0.009, 10, 8), hdr(color, 1.6), 0, -0.122, 0, pivot);
  const holder = new THREE.Group();
  holder.position.y = 0.14 + len / 2;
  pivot.add(holder);
  energies.push(makeEnergy(holder, len, 0.013, color));
}
// Pose a one-hand blade through a slash. sw: 0..1 through the swing, or -1 at rest. d: +1 slashes right-to-left.
function slash(pivot, b, sw, d) {
  let wind = 0, bump = 0;
  if (sw >= 0) { wind = ss(0, 0.22, sw) - 2 * ss(0.22, 0.55, sw) + ss(0.6, 1, sw); bump = ss(0.2, 0.4, sw) * (1 - ss(0.6, 1, sw)); }
  pivot.position.set(b[0] + d * wind * 0.2, b[1] + bump * 0.05, b[2] - bump * 0.18);
  pivot.rotation.set(b[3] - bump * 1.0, 0, b[4] - d * wind * 1.2);
}
const mix5 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
// Stretch a unit-length Y cylinder between two points.
const Y_AXIS = new THREE.Vector3(0, 1, 0), segD = new THREE.Vector3();
function setSeg(m, a, b) {
  segD.copy(b).sub(a);
  const len = segD.length();
  m.position.copy(a).addScaledVector(segD, 0.5);
  m.scale.y = len;
  m.quaternion.setFromUnitVectors(Y_AXIS, segD.normalize());
}

const EXTRA = {
  // One-hand blade and a round energy shield.
  shield(ctx) {
    const { root, P, color, sleeve, steel, dark, brass, arms } = ctx;
    const sword = new THREE.Group();
    root.add(sword);
    oneHandBlade(sword, ctx, 0.62);
    arms.push(makeHand(sword, root, sleeve, 1));
    const sh = new THREE.Group();
    root.add(sh);
    mesh(new THREE.TorusGeometry(0.215, 0.015, 10, 44), steel, 0, 0, 0, sh);
    mesh(new THREE.TorusGeometry(0.2, 0.006, 8, 44), hdr(color, 2.2), 0, 0, -0.004, sh);
    for (const r of [0.14, 0.075]) mesh(new THREE.TorusGeometry(r, 0.0035, 6, 36), hdr(color, 1.5), 0, 0, -0.004, sh);
    const disc = mesh(new THREE.CircleGeometry(0.2, 44), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.9), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, 0, 0, sh);
    mesh(sphere(0.045, 18, 12), steel, 0, 0, -0.012, sh).scale.z = 0.5;
    mesh(sphere(0.016, 10, 8), hdr(color, 2.5), 0, 0, -0.036, sh);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; limb([Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0], [Math.cos(a) * 0.205, Math.sin(a) * 0.205, 0], 0.0045, dark, sh); mesh(sphere(0.008, 8, 6), brass, Math.cos(a) * 0.215, Math.sin(a) * 0.215, -0.012, sh); }
    mesh(cyl(0.014, 0.014, 0.15, 12), dark, 0, 0, 0.055, sh); // handle
    for (const y of [-0.07, 0.07]) limb([0, y, 0.055], [0, y * 1.5, 0], 0.008, dark, sh);
    const a = makeHand(sh, root, sleeve, -1);
    a.hand.position.set(0, 0, 0.055);
    arms.push(a);
    const SW = [0.25, -0.3, -0.52, -0.35, -0.12], SWB = [0.3, -0.34, -0.5, -0.5, -0.5];
    return { pose(dt, t, bx, by) {
      const b = P.block;
      const base = mix5(SW, SWB, b); base[0] += bx; base[1] += by;
      slash(sword, base, P.swingT, P.swingDir);
      sh.position.set(lerp(-0.27, -0.05, b) - bx, lerp(-0.2, -0.08, b) + by, lerp(-0.5, -0.4, b));
      sh.rotation.set(lerp(0.05, 0, b), lerp(0.55, 0.08, b), lerp(-0.12, 0, b));
      disc.material.opacity = 0.16 + b * 0.16 + Math.sin(t * 5) * 0.03;
    } };
  },
  // A short blade in each hand; swings alternate.
  fangs(ctx) {
    const { root, P, sleeve, arms } = ctx;
    const R = new THREE.Group(), L = new THREE.Group();
    root.add(R, L);
    oneHandBlade(R, ctx, 0.5); oneHandBlade(L, ctx, 0.5);
    arms.push(makeHand(R, root, sleeve, 1), makeHand(L, root, sleeve, -1));
    const RB = [0.25, -0.3, -0.5, -0.5, -0.3], LB = [-0.25, -0.3, -0.5, -0.5, 0.3], RX = [0.1, -0.2, -0.44, -0.25, 0.8], LX = [-0.1, -0.2, -0.47, -0.25, -0.8];
    return { pose(dt, t, bx, by) {
      const b = P.block, r = mix5(RB, RX, b), l = mix5(LB, LX, b);
      r[0] += bx; r[1] += by; l[0] -= bx; l[1] += by;
      slash(R, r, P.swingDir > 0 ? P.swingT : -1, 1);
      slash(L, l, P.swingDir > 0 ? -1 : P.swingT, -1);
    } };
  },
  // A two-handed staff with a storm crystal in its head.
  staff(ctx) {
    const { root, P, st, color, sleeve, steel, dark, brass, energies, arms } = ctx;
    const pivot = new THREE.Group();
    root.add(pivot);
    mesh(cyl(0.013, 0.016, 1.1, 14), dark, 0, 0.02, 0, pivot);
    for (const y of [-0.5, -0.2, 0.33, 0.52]) mesh(new THREE.TorusGeometry(0.0165, 0.0035, 6, 18), brass, 0, y, 0, pivot).rotation.x = Math.PI / 2;
    mesh(cyl(0.017, 0.017, 0.2, 14), ctx.gripM, 0, -0.08, 0, pivot); mesh(cyl(0.017, 0.017, 0.16, 14), ctx.gripM, 0, 0.22, 0, pivot);
    mesh(sphere(0.02, 10, 8), brass, 0, -0.54, 0, pivot);
    const head = new THREE.Group();
    head.position.y = 0.66;
    pivot.add(head);
    for (let i = 0; i < 3; i++) { // claws cradling the crystal
      const a = (i / 3) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      limb([c * 0.014, -0.09, s * 0.014], [c * 0.07, -0.03, s * 0.07], 0.0065, steel, head);
      limb([c * 0.07, -0.03, s * 0.07], [c * 0.075, 0.05, s * 0.075], 0.0055, steel, head);
      limb([c * 0.075, 0.05, s * 0.075], [c * 0.04, 0.11, s * 0.04], 0.0045, steel, head);
    }
    const gem = mesh(new THREE.OctahedronGeometry(0.036, 0), hdr(color, 2.4), 0, 0.02, 0, head);
    const holder = new THREE.Group();
    holder.position.y = 0.02;
    head.add(holder);
    energies.push(makeEnergy(holder, 0.1, 0.02, color));
    const orbit = new THREE.Group();
    head.add(orbit);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; mesh(new THREE.OctahedronGeometry(0.012, 0), hdr(color, 3), Math.cos(a) * 0.11, 0.02, Math.sin(a) * 0.11, orbit).scale.y = 1.8; }
    const ring = mesh(new THREE.TorusGeometry(0.11, 0.003, 6, 40), hdr(color, 2), 0, 0.02, 0, head);
    const muzzle = new THREE.Object3D();
    muzzle.position.y = 0.05;
    head.add(muzzle);
    const ward = mesh(sphere(0.55, 28, 20), softGlow(color, 0, 2.4), 0, -0.05, -0.8, root); // guard raises a ward
    for (const [side, y] of [[1, -0.08], [-1, 0.22]]) { const a = makeHand(pivot, root, sleeve, side); a.hand.position.y = y; a.hand.rotation.y = side * 0.25; arms.push(a); }
    return { muzzle, pose(dt, t, bx, by) {
      const b = P.block, k = st.kick;
      pivot.position.set(lerp(0.2, 0.02, b) + bx, lerp(-0.4, -0.2, b) + by, lerp(-0.56, -0.5, b) - k * 0.1);
      pivot.rotation.set(lerp(-0.25, -0.1, b) - k * 0.5, 0, lerp(-0.2, 1.32, b));
      orbit.rotation.y = t * (2.5 + k * 14);
      ring.rotation.set(Math.PI / 2 + Math.sin(t * 1.4) * 0.5, t * 0.9, 0);
      gem.rotation.y = -t * 1.3;
      const gs = 1 + k * 0.5;
      gem.scale.set(gs, gs * 1.7, gs);
      ward.material.setOpacity(b * (0.5 + Math.sin(t * 6) * 0.08));
      ward.visible = b > 0.02;
    } };
  },
  // A recurve bow with an energy string and arrow.
  bow(ctx) {
    const { root, P, st, color, sleeve, steel, dark, brass, energies, arms } = ctx;
    const bow = new THREE.Group();
    root.add(bow);
    for (const s of [1, -1]) {
      const pts = [[0, 0.05, -0.02], [0, 0.2, -0.065], [0, 0.34, -0.01], [0, 0.44, 0.1]].map((p) => new THREE.Vector3(p[0], p[1] * s, p[2]));
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0105, 10), steel, 0, 0, 0, bow).scale.x = 1.5;
      mesh(sphere(0.012, 10, 8), hdr(color, 2.6), 0, 0.44 * s, 0.1, bow);
      mesh(new THREE.TorusGeometry(0.014, 0.004, 6, 16), brass, 0, 0.2 * s, -0.065, bow).rotation.x = Math.PI / 2;
      mesh(rbox(0.012, 0.09, 0.005, 0.002), hdr(color, 1.6), 0, 0.27 * s, -0.047, bow).rotation.x = -0.5 * s;
    }
    mesh(rbox(0.034, 0.17, 0.045, 0.012), dark, 0, 0, -0.012, bow); // riser
    mesh(cyl(0.0185, 0.0185, 0.1, 14), ctx.gripM, 0, 0, -0.005, bow);
    mesh(new THREE.TorusGeometry(0.018, 0.0025, 6, 20), brass, 0.03, 0.065, -0.03, bow); // sight ring
    mesh(sphere(0.003, 6, 6), hdr(color, 3), 0.03, 0.065, -0.03, bow);
    const smat = hdr(color, 2.6), sgeo = cyl(0.0022, 0.0022, 1, 6);
    const s1 = mesh(sgeo, smat, 0, 0, 0, bow), s2 = mesh(sgeo, smat, 0, 0, 0, bow);
    const nock = new THREE.Group();
    bow.add(nock);
    const arrow = new THREE.Group(); // runs forward from the nock
    nock.add(arrow);
    const holder = new THREE.Group();
    holder.rotation.x = -Math.PI / 2;
    holder.position.set(0.022, 0, -0.31);
    arrow.add(holder);
    energies.push(makeEnergy(holder, 0.62, 0.0048, color));
    mesh(new THREE.ConeGeometry(0.012, 0.05, 8), hdr(color, 3), 0.022, 0, -0.64, arrow).rotation.x = -Math.PI / 2;
    const grip = makeHand(bow, root, sleeve, -1);
    grip.hand.position.set(0, 0, -0.005);
    const pull = makeHand(nock, root, sleeve, 1);
    pull.hand.position.set(0.03, 0, 0.02);
    pull.hand.rotation.y = 0.5;
    arms.push(grip, pull);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.022, 0, -0.35);
    bow.add(muzzle);
    const top = new THREE.Vector3(0, 0.44, 0.1), bot = new THREE.Vector3(0, -0.44, 0.1);
    return { muzzle, pose(dt, t, bx, by) {
      const d = P.draw || 0, k = st.kick;
      bow.position.set(-0.03 + bx, -0.15 + by, -0.74 - d * 0.04 + k * 0.03);
      bow.rotation.set(-k * 0.1, 0, 0.5);
      nock.position.set(0, 0, 0.1 + d * 0.2 - k * 0.04);
      setSeg(s1, top, nock.position); setSeg(s2, bot, nock.position);
      arrow.visible = k < 0.5; // the arrow is gone for a moment after loosing
    } };
  },
  // A shoulder-braced heavy gun.
  cannon(ctx) {
    const { root, st, color, sleeve, steel, dark, brass, energies, arms } = ctx;
    const g = new THREE.Group();
    root.add(g);
    const tube = (r1, r2, len, mat, y, z) => { const m = mesh(cyl(r1, r2, len, 22), mat, 0, y, z, g); m.rotation.x = Math.PI / 2; return m; };
    tube(0.044, 0.048, 0.52, steel, 0, -0.36);
    tube(0.06, 0.056, 0.09, dark, 0, -0.63); // muzzle brake
    mesh(new THREE.CircleGeometry(0.036, 20), hdr(color, 2.2), 0, 0, 0.586, g).rotation.y = Math.PI;
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; limb([Math.cos(a) * 0.055, Math.sin(a) * 0.055, -0.6], [Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.74], 0.008, steel, g); }
    const coils = [];
    for (let i = 0; i < 5; i++) coils.push(mesh(new THREE.TorusGeometry(0.054, 0.007, 8, 26), hdr(color, 1.4), 0, 0, -0.24 - i * 0.065, g));
    mesh(rbox(0.14, 0.14, 0.34, 0.03), dark, 0, 0, -0.03, g); // shroud
    for (const x of [-0.071, 0.071]) for (let i = 0; i < 4; i++) mesh(rbox(0.004, 0.07, 0.02, 0.001), hdr(color, 1.6), x, 0, -0.14 + i * 0.045, g); // vents
    mesh(rbox(0.12, 0.15, 0.22, 0.03), steel, 0, -0.005, 0.2, g); // receiver
    mesh(rbox(0.085, 0.11, 0.18, 0.03), dark, 0, -0.02, 0.38, g); // stock
    mesh(rbox(0.1, 0.13, 0.03, 0.012), ctx.gripM, 0, -0.02, 0.48, g);
    tube(0.024, 0.024, 0.2, dark, 0.105, 0); // scope
    tube(0.028, 0.024, 0.03, steel, 0.105, -0.11);
    mesh(new THREE.CircleGeometry(0.02, 16), hdr(color, 0.5), 0, 0.105, 0.101, g);
    for (const z of [-0.06, 0.07]) mesh(rbox(0.02, 0.03, 0.02, 0.005), steel, 0, 0.082, z, g);
    for (const s of [-1, 1]) for (const z of [-0.12, 0.12]) mesh(sphere(0.007, 8, 6), brass, s * 0.071, 0.05, z, g); // bolts
    const cell = new THREE.Group();
    cell.position.set(0, 0.079, -0.36);
    cell.rotation.x = Math.PI / 2;
    g.add(cell);
    energies.push(makeEnergy(cell, 0.3, 0.007, color));
    const rear = mesh(rbox(0.036, 0.11, 0.046, 0.012), ctx.gripM, 0, -0.125, 0.19, g);
    rear.rotation.x = -0.3;
    mesh(cyl(0.017, 0.017, 0.11, 12), ctx.gripM, 0, -0.12, -0.14, g); // fore grip
    const rh = makeHand(g, root, sleeve, 1);
    rh.hand.position.set(0, -0.125, 0.19); rh.hand.rotation.x = -0.3;
    const lh = makeHand(g, root, sleeve, -1);
    lh.hand.position.set(0, -0.12, -0.14);
    arms.push(rh, lh);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0, -0.7);
    g.add(muzzle);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture(), color: new THREE.Color(color).multiplyScalar(4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.set(0, 0, -0.75); flash.scale.setScalar(0.6);
    g.add(flash);
    return { muzzle, pose(dt, t, bx, by) {
      const k = st.kick;
      g.position.set(0.17 + bx, -0.2 + by + k * 0.02, -0.68 + k * 0.16);
      g.rotation.set(k * 0.22, 0.07, 0.03 + k * 0.05);
      flash.material.opacity = k > 0.7 ? 1 : 0;
      coils.forEach((c, i) => c.scale.setScalar(1 + Math.max(0, Math.sin(t * 5 - i * 0.9)) * 0.06 + k * 0.25));
    } };
  },
};

// P is the live player state (swingT, swingDir, block, draw).
export function buildViewmodel(camera, P, { weapon, color, sleeve, bracer }) {
  BRACER = bracer == null ? null : bracer;
  const root = new THREE.Group();
  camera.add(root);
  const steel = plate(0xa9afbb, 0.3), dark = plate(0x2b2f37, 0.48), gripM = leather(0x16181c), brass = metal(0xb8935a, 0.35);
  const energies = [], arms = [];
  let pose, guns = null;

  const st = { kick: 0 }; // 1 at the moment of firing, decays to 0
  let sq = 1;
  let muzzle = null;
  const X = EXTRA[weapon] && EXTRA[weapon]({ root, P, st, color, sleeve, steel, dark, gripM, brass, energies, arms });
  if (X) { pose = X.pose; muzzle = X.muzzle || null; }
  else if (weapon === 'pistols') {
    guns = [1, -1].map((side) => {
      const g = new THREE.Group();
      root.add(g);
      mesh(profile([[-0.065, -0.125], [-0.025, -0.133], [0.012, -0.032], [0.165, -0.032], [0.172, -0.002], [-0.05, -0.002], [-0.062, -0.02], [-0.042, -0.04]], 0.027), dark, 0, 0, 0, g); // frame and grip
      mesh(profile([[-0.058, 0], [0.176, 0], [0.18, 0.012], [0.176, 0.036], [-0.05, 0.036], [-0.06, 0.024]], 0.031), steel, 0, 0, 0, g); // slide
      const barrel = mesh(cyl(0.0085, 0.0085, 0.03, 16), dark, 0, 0.019, -0.19, g);
      barrel.rotation.x = Math.PI / 2;
      const ring = mesh(new THREE.TorusGeometry(0.0095, 0.0022, 8, 18), hdr(color, 2.5), 0, 0.019, -0.205, g);
      mesh(rbox(0.02, 0.007, 0.008, 0.002), dark, 0, 0.039, 0.045, g); // rear sight
      mesh(rbox(0.004, 0.007, 0.007, 0.0015), dark, 0, 0.039, -0.168, g); // front sight
      mesh(sphere(0.0018, 6, 6), hdr(color, 3), 0, 0.0435, -0.168, g);
      for (let i = 0; i < 6; i++) mesh(rbox(0.0325, 0.024, 0.0022, 0.0008), dark, 0, 0.019, 0.018 + i * 0.0058, g); // slide serrations
      for (const x of [-0.0158, 0.0158]) {
        mesh(rbox(0.002, 0.011, 0.075, 0.0008), hdr(color, 1.8), x, 0.02, -0.075, g); // energy window
        const gp = mesh(rbox(0.004, 0.078, 0.032, 0.0015), gripM, x * 0.9, -0.086, 0.034, g); // grip panel
        gp.rotation.x = -0.306;
        mesh(cyl(0.003, 0.003, 0.0015, 8), brass, x * 1.02, -0.06, 0.026, g).rotation.z = Math.PI / 2; // screw
      }
      const tg = mesh(new THREE.TorusGeometry(0.021, 0.0035, 6, 18, Math.PI), dark, 0, -0.033, -0.034, g);
      tg.rotation.set(0, Math.PI / 2, Math.PI);
      const trig = mesh(rbox(0.006, 0.022, 0.007, 0.002), steel, 0, -0.044, -0.03, g);
      trig.rotation.x = 0.25;
      const mag = mesh(rbox(0.029, 0.009, 0.048, 0.003), steel, 0, -0.134, 0.046, g);
      mag.rotation.x = -0.2;
      mesh(rbox(0.014, 0.012, 0.05, 0.003), dark, 0, -0.038, -0.1, g); // rail block
      const holder = new THREE.Group();
      holder.position.set(0, 0.041, -0.06);
      holder.rotation.x = Math.PI / 2;
      g.add(holder);
      energies.push(makeEnergy(holder, 0.12, 0.004, color));
      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, 0.019, -0.21);
      g.add(muzzle);
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture(), color: new THREE.Color(color).multiplyScalar(3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      flash.position.set(0, 0.019, -0.23); flash.scale.setScalar(0.2);
      g.add(flash);
      const arm = makeHand(g, root, sleeve, side);
      arm.hand.position.set(0, -0.082, 0.03);
      arm.hand.rotation.x = -0.306;
      arms.push(arm);
      return { g, side, muzzle, flash, ring, recoil: 0 };
    });
    pose = (dt, t, bobX, bobY) => {
      guns.forEach((gun) => {
        gun.recoil = Math.max(0, gun.recoil - dt * 7);
        gun.g.position.set(gun.side * 0.23 + bobX, -0.17 + bobY + gun.recoil * 0.012, -0.5 + gun.recoil * 0.07);
        gun.g.rotation.set(gun.recoil * 0.4, gun.side * 0.07, 0);
        gun.flash.material.opacity = gun.recoil > 0.55 ? 1 : 0;
      });
    };
  } else {
    const pivot = new THREE.Group();
    root.add(pivot);
    // Machined hilt, turned on a lathe: pommel, grip core, collars, emitter shroud.
    mesh(lathe([[0.001, -0.19], [0.017, -0.19], [0.027, -0.176], [0.028, -0.158], [0.021, -0.148], [0.0195, -0.138], [0.0195, 0.128], [0.026, 0.134], [0.026, 0.148], [0.0215, 0.154], [0.0215, 0.17], [0.031, 0.18], [0.034, 0.196], [0.03, 0.204], [0.014, 0.206], [0.012, 0.19], [0.001, 0.19]], 28), steel, 0, 0, 0, pivot);
    mesh(cyl(0.0212, 0.0212, 0.25, 24), gripM, 0, -0.005, 0, pivot); // leather wrap
    for (let i = 0; i < 9; i++) mesh(new THREE.TorusGeometry(0.0214, 0.0022, 6, 22), gripM, 0, -0.118 + i * 0.0285, 0, pivot).rotation.x = Math.PI / 2;
    for (const y of [-0.142, 0.128]) mesh(new THREE.TorusGeometry(0.0225, 0.003, 8, 24), brass, 0, y, 0, pivot).rotation.x = Math.PI / 2;
    mesh(sphere(0.012, 12, 10), hdr(color, 1.6), 0, -0.192, 0, pivot).scale.y = 0.5; // pommel light
    const stud = mesh(cyl(0.006, 0.006, 0.008, 12), brass, 0, 0.141, 0.026, pivot);
    stud.rotation.x = Math.PI / 2;
    mesh(sphere(0.0032, 8, 6), hdr(color, 3), 0, 0.141, 0.031, pivot);
    mesh(rbox(0.14, 0.022, 0.046, 0.009), steel, 0, 0.172, 0, pivot); // crossguard
    mesh(rbox(0.1, 0.007, 0.05, 0.003), hdr(color, 1.8), 0, 0.172, 0, pivot);
    for (const s of [-1, 1]) {
      mesh(sphere(0.013, 12, 10), brass, s * 0.072, 0.172, 0, pivot);
      limb([s * 0.052, 0.18, 0], [s * 0.058, 0.262, 0], 0.0062, steel, pivot); // emitter prongs
      limb([s * 0.058, 0.262, 0], [s * 0.034, 0.33, 0], 0.0052, steel, pivot);
      mesh(sphere(0.0075, 8, 8), hdr(color, 2.5), s * 0.034, 0.335, 0, pivot);
      mesh(new THREE.TorusGeometry(0.0075, 0.002, 6, 14), brass, s * 0.057, 0.25, 0, pivot).rotation.x = Math.PI / 2;
    }
    const holder = new THREE.Group();
    holder.position.y = 0.2 + 0.45;
    pivot.add(holder);
    energies.push(makeEnergy(holder, 0.86, 0.015, color));
    for (const [side, y] of [[1, 0.065], [-1, -0.062]]) {
      const arm = makeHand(pivot, root, sleeve, side);
      arm.hand.position.set(0, y, 0);
      arm.hand.rotation.y = side * 0.25;
      arms.push(arm);
    }
    pose = (dt, t, bobX, bobY) => {
      const sw = P.swingT, d = P.swingDir, b = P.block;
      let wind = 0, bump = 0;
      if (sw >= 0) { wind = ss(0, 0.22, sw) - 2 * ss(0.22, 0.55, sw) + ss(0.6, 1, sw); bump = ss(0.2, 0.4, sw) * (1 - ss(0.6, 1, sw)); }
      pivot.position.set(lerp(0.2 + d * wind * 0.22, 0.02, b) + bobX, lerp(-0.3 + bump * 0.06, -0.2, b) + bobY, lerp(-0.55 - bump * 0.18, -0.48, b));
      pivot.rotation.set(lerp(-0.3 - bump * 1.05, -0.12, b), 0, lerp(0.22 - d * wind * 1.25, 1.3, b));
    };
  }

  const wv = new THREE.Vector3(), hd = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  return {
    root, weapon, guns, st, muzzle,
    animate(dt, t, bobX, bobY) {
      st.kick = Math.max(0, st.kick - dt * 4.5);
      for (const c of root.children) c.position.x /= sq; // undo last frame's squeeze on anything the pose does not move
      pose(dt, t, bobX, bobY);
      sq = this.squeeze || 1; // on a narrow screen both hands are drawn in toward the middle so the weapons stay in view
      for (const c of root.children) c.position.x *= sq;
      root.updateMatrixWorld(true);
      for (const a of arms) {
        root.worldToLocal(a.wrist.getWorldPosition(wv));
        a.fore.position.copy(wv);
        a.fore.quaternion.setFromUnitVectors(Z, hd.copy(a.shoulder).sub(wv).normalize());
      }
    },
    setColor: (hex) => energies.forEach((e) => e.setColor(hex)),
    glow: (tier, t) => energies.forEach((e) => e.update(tier, t)),
  };
}

// ---------------------------------------------------------------- enemies
const SKIN = [0xe0b08c, 0xc68f69, 0x9a6a48, 0x6e4a32];
const SUITS = [0x3b424e, 0x4a4136, 0x35474a, 0x453c52, 0x50503f, 0x5a4638, 0x2c3038];

function buildDrone(out) {
  const g = out.g, S = (m) => { out.mats.push(m); return m; };
  const kind = pick([0, 1, 2]), eyeC = pick([0xff4a2a, 0xff8a1a, 0xff2a7a]);
  const shellM = S(plate(pick([0xb9bec9, 0x8f97a6, 0xc7b99a, 0x6f7785]), 0.32)), darkM = S(plate(0x343841, 0.45));
  const eye = (x, y, z, r) => {
    mesh(new THREE.TorusGeometry(r * 1.3, r * 0.28, 10, 24), darkM, x, y, z, g);
    mesh(sphere(r, 16, 12), hdr(eyeC, 3), x, y, z - r * 0.25, g);
    mesh(sphere(r * 2), softGlow(eyeC, 0.9, 2), x, y, z, g);
  };
  const thruster = (x, y, z, r) => { mesh(cyl(r, r * 0.65, r * 0.8, 16), darkM, x, y, z, g); mesh(sphere(r * 1.2), softGlow(0x7fd4ff, 1.2, 2), x, y - r, z, g).scale.y = 1.6; };
  if (kind === 0) { // orb
    mesh(sphere(0.4, 28, 20), shellM, 0, 0, 0, g);
    for (const [r, t] of [[0.5, 0.045], [0.405, 0.012]]) mesh(new THREE.TorusGeometry(r, t, 10, 36), darkM, 0, 0, 0, g).rotation.x = Math.PI / 2;
    mesh(new THREE.TorusGeometry(0.405, 0.01, 8, 36), darkM, 0, 0, 0, g);
    eye(0, 0, 0.36, 0.13);
    for (const s of [-1, 1]) {
      const fin = mesh(rbox(0.3, 0.03, 0.22, 0.012), darkM, s * 0.62, 0, -0.05, g);
      fin.rotation.z = s * 0.3;
      mesh(sphere(0.035, 8, 8), hdr(0x7fd4ff, 2.5), s * 0.76, -0.04, -0.05, g);
    }
    limb([0.1, 0.36, -0.1], [0.16, 0.7, -0.16], 0.008, darkM, g);
    mesh(sphere(0.02, 8, 6), hdr(eyeC, 3), 0.16, 0.71, -0.16, g);
    thruster(0, -0.42, 0, 0.16);
  } else if (kind === 1) { // tri-wing dart
    const body = mesh(capsule(0.2, 0.55, 18), shellM, 0, 0, 0, g);
    body.rotation.x = Math.PI / 2; body.scale.set(1, 1, 0.8);
    eye(0, 0, 0.46, 0.1);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2, wing = new THREE.Group();
      wing.rotation.z = a;
      const w = mesh(rbox(0.6, 0.025, 0.34, 0.01), darkM, 0.45, 0, -0.18, wing);
      w.rotation.y = 0.5;
      mesh(sphere(0.03, 8, 8), hdr(0x7fd4ff, 2.5), 0.74, 0, -0.34, wing);
      g.add(wing);
    }
    for (const s of [-1, 1]) { const e = mesh(cyl(0.07, 0.09, 0.3, 14), darkM, s * 0.16, -0.1, -0.42, g); e.rotation.x = Math.PI / 2; mesh(sphere(0.1), softGlow(0x7fd4ff, 1.3, 2), s * 0.16, -0.1, -0.6, g); }
  } else { // saucer
    mesh(lathe([[0.001, 0.2], [0.2, 0.19], [0.3, 0.1], [0.62, 0.02], [0.66, -0.02], [0.4, -0.1], [0.22, -0.2], [0.001, -0.22]], 36), shellM, 0, 0, 0, g);
    mesh(sphere(0.2, 20, 14), S(std(0x10141c, { roughness: 0.1, metalness: 0.6 })), 0, 0.14, 0, g).scale.y = 0.7;
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; mesh(sphere(0.03, 8, 6), hdr(i % 2 ? eyeC : 0x7fd4ff, 2.6), Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6, g); }
    eye(0, -0.12, 0.3, 0.1);
    thruster(0, -0.26, 0, 0.14);
  }
  out.barY = 0.9; out.kind = kind;
}

// Plate colours for the player's own gear, by rarity: steel, storm-blue, gold.
const GEARC = [0x9aa1ad, 0x5f86b8, 0xd0a648];
// look (optional): the player's worn gear as { slot: rarity }. It fixes the build and dresses each body part to match, piece by piece.
function buildSoldier(type, rival, arche, out, role, look, blade) {
  const g = out.g, S = (m) => { out.mats.push(m); return m; };
  const cap = type === 'captain';
  const lv = (slot) => (look[slot] == null ? 0 : look[slot] + 1); // 0 nothing worn, 1 common, 2 rare, 3 legendary
  const b = look ? 1 : cap ? 1.15 : arche === 'brute' ? 1.22 : arche === 'scout' ? 0.9 : 0.95 + Math.random() * 0.11; // shoulder and hip width
  const k = look ? 1 : b * (arche === 'brute' ? 1.06 : arche === 'scout' ? 0.94 : 0.92 + Math.random() * 0.15); // how thick the limbs are
  const armour = cap || arche === 'brute' ? 2 : arche === 'scout' ? 0 : pick([1, 1, 2]);
  const helmet = look ? [5, 4, 0, 1][lv('head')] : cap ? 1 : pick(arche === 'scout' ? [2, 3, 4, 5, 5] : arche === 'brute' ? [0, 1, 6, 6] : [0, 0, 1, 2, 3, 4, 5, 6]);
  const weapon = look ? 'arc' : role === 'marksman' ? 'rifle' : role === 'mender' ? 'wand' : role === 'burner' ? 'torch' : role === 'bulwark' ? 'mace' : cap ? 'glaive' : arche === 'brute' ? pick(['mace', 'glaive']) : pick(['sword', 'sword', 'glaive', 'mace']);
  const rc = new THREE.Color(rival), darkPlate = !cap && Math.random() < 0.4;
  const armC = darkPlate ? new THREE.Color(pick([0x343841, 0x3d3a35, 0x2b3540])) : rc.clone().offsetHSL(0, -0.1, (Math.random() - 0.5) * 0.16);
  const suit = S(cloth(pick(SUITS), 4, 4)), arm = S(plate(armC, 0.42)), trim = S(metal(cap ? 0xd8b25a : pick([0x8a909c, 0x6f7480, 0xa39a86]), 0.35)), boot = S(leather(0x1a1c21));
  const skin = S(std(pick(SKIN), { roughness: 0.6 }));
  arm.side = THREE.DoubleSide; // plates are open shells, seen from both sides
  const pm = (slot) => { if (!look || look[slot] == null) return arm; const m = S(plate(GEARC[look[slot]], 0.36)); m.side = THREE.DoubleSide; return m; };
  const mHead = pm('head'), mSh = pm('shoulders'), mBody = pm('body'), mArms = pm('arms'), mLegs = pm('legs'), mFeet = pm('feet');
  const aLegs = look ? Math.min(2, lv('legs')) : armour, aBody = look ? Math.min(2, lv('body')) : armour, aArms = look ? lv('arms') : armour, aFeet = look ? lv('feet') : 0;
  // Limbs and plates are turned profiles [radius, height], flattened front to back or cut to an arc, so nothing is a plain ball or box.
  const turned = (pts, mat, parent, sx = 1, sz = 1, seg = 12) => { const m = mesh(lathe(pts, seg), mat, 0, 0, 0, parent); m.scale.set(sx, 1, sz); return m; };
  const shell = (pts, mat, parent, arc, sx = 1, sz = 1, turn = 0, seg = 10) => {
    const m = mesh(new THREE.LatheGeometry(pts.map((q) => new THREE.Vector2(q[0], q[1])), seg, turn - arc / 2, arc), mat, 0, 0, 0, parent);
    m.scale.set(sx, 1, sz);
    return m;
  };

  // Legs: hip, knee and ankle joints. Thigh and calf swell and taper like muscle; the boot has a heel, an arch and a toe.
  const legs = [-1, 1].map((sd) => {
    const hip = new THREE.Group();
    hip.position.set(sd * 0.115 * b, 0.93, 0);
    g.add(hip);
    turned([[0.001, -0.45], [0.058, -0.44], [0.066, -0.36], [0.086, -0.2], [0.098, -0.07], [0.09, 0.03], [0.001, 0.06]], suit, hip, k, k * 1.08);
    if (aLegs > 1) shell([[0.07, -0.37], [0.093, -0.2], [0.106, -0.06], [0.1, 0]], mLegs, hip, 3.3, k, k * 1.1, sd * 0.5); // cuisse
    else if (aLegs) shell([[0.075, -0.3], [0.095, -0.17], [0.104, -0.07]], mLegs, hip, 2.2, k, k * 1.1, sd * 0.7);
    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0.01);
    hip.add(knee);
    turned([[0.001, -0.42], [0.04, -0.41], [0.046, -0.3], [0.068, -0.15], [0.064, -0.05], [0.058, 0.03], [0.001, 0.05]], suit, knee, k, k * 1.12).position.z = -0.012; // the calf sits to the back
    if (aLegs) {
      shell([[0.052, -0.31], [0.072, -0.16], [0.07, -0.05], [0.066, 0]], mLegs, knee, 3.4, k, k * 1.15); // greave
      shell([[0.03, -0.07], [0.066, -0.03], [0.07, 0.02], [0.05, 0.065], [0.02, 0.08]], mLegs, knee, 2.4, k, k * 1.25).position.z = 0.012; // knee cop
    }
    const ankle = new THREE.Group();
    ankle.position.set(0, -0.415, 0);
    knee.add(ankle);
    turned([[0.052, -0.02], [0.056, 0.06], [0.062, 0.17], [0.07, 0.2]], boot, ankle, k, k * 1.1); // boot shaft
    mesh(profile([[0.085, -0.085], [-0.2, -0.085], [-0.215, -0.06], [-0.19, -0.03], [-0.09, 0.005], [0.07, 0.005], [0.092, -0.04]], 0.115 * k, 0.012), boot, 0, 0, 0, ankle);
    mesh(profile([[0.09, -0.1], [-0.215, -0.1], [-0.215, -0.085], [0.09, -0.085]], 0.122 * k, 0.003), trim, 0, 0, 0, ankle); // sole
    if (aFeet) { // plated boots
      shell([[0.058, -0.015], [0.062, 0.07], [0.07, 0.195]], mFeet, ankle, 3.2, k, k * 1.18);
      mesh(profile([[-0.11, -0.08], [-0.218, -0.08], [-0.2, -0.028], [-0.12, 0]], 0.125 * k, 0.006), mFeet, 0, 0, 0, ankle);
    }
    return { hip, knee, ankle };
  });
  // Hips. Light troops wear a short coat hem, heavy ones a skirt of plates.
  turned([[0.001, 0.76], [0.1, 0.78], [0.168, 0.88], [0.172, 0.97], [0.15, 1.0]], suit, g, b, 0.7);
  if (aBody > 1) { turned([[0.196, 0.83], [0.184, 0.9]], mBody, g, b, 0.86, 14); turned([[0.186, 0.89], [0.174, 0.97]], mBody, g, b, 0.8, 14); }
  else if (!look && Math.random() < 0.55) turned([[0.205, 0.77], [0.188, 0.88], [0.172, 0.98]], S(cloth(pick([0x2a2d35, 0x3a3128, 0x2b3328, 0x33282a]), 3, 2, { side: THREE.DoubleSide })), g, b, 0.93, 14);

  // Everything above the belt hangs off a waist joint (up), and the head off a neck joint (hg).
  const up = new THREE.Group();
  up.position.set(0, 0.95, 0);
  g.add(up);
  const u = new THREE.Group();
  u.position.set(0, -0.95, 0);
  up.add(u);
  // Torso: narrow at the waist, widest across the chest, sloping in to the neck.
  const tz = 0.64 + (k / b - 1) * 0.5;
  turned([[0.001, 0.88], [0.15, 0.9], [0.152, 1.0], [0.158, 1.1], [0.182, 1.24], [0.212, 1.37], [0.215, 1.45], [0.17, 1.53], [0.075, 1.585], [0.06, 1.62]], suit, u, b * 1.08, tz, 18);
  const belt = mesh(new THREE.TorusGeometry(0.162 * b, 0.026, 8, 24), boot, 0, 1.0, 0, u);
  belt.rotation.x = Math.PI / 2; belt.scale.set(1.06, tz + 0.08, 1);
  mesh(rbox(0.06, 0.05, 0.025, 0.008), trim, 0, 1.0, 0.17 * (tz + 0.1), u);
  for (const sd of [-1, 1]) if (Math.random() < 0.6) mesh(rbox(0.065, 0.085, 0.045, 0.014), boot, sd * 0.14 * b, 0.955, 0.09, u); // pouches
  const cz = tz * 1.14;
  if (aBody === 0) {
    const strap = mesh(new THREE.TorusGeometry(0.25 * b, 0.02, 6, 24), boot, 0, 1.3, 0, u);
    strap.rotation.set(Math.PI / 2 - 0.2, 0.75, 0); strap.scale.set(1, tz + 0.04, 1);
    turned([[0.085, 1.56], [0.078, 1.61], [0.092, 1.655]], suit, u, 1, 0.95); // collar
    if (!look && Math.random() < 0.5) turned([[0.2, 1.4], [0.215, 1.47], [0.15, 1.56], [0.09, 1.6]], S(cloth(pick([rival, 0x3a3128, 0x2a2d35]), 3, 2)), u, b * 1.1, cz + 0.02, 14); // mantle over the shoulders
  } else {
    turned([[0.165, 1.12], [0.172, 1.16], [0.195, 1.25], [0.228, 1.37], [0.23, 1.46], [0.18, 1.545], [0.1, 1.59]], mBody, u, b * 1.1, cz, 14); // cuirass
    turned([[0.169, 1.1], [0.176, 1.13]], trim, u, b * 1.1, cz, 14);
    mesh(profile([[-0.005, 1.14], [-0.03, 1.3], [-0.022, 1.5], [0, 1.52], [0, 1.14]], 0.02, 0.004), mBody, 0, 0, 0.228 * cz, u); // keel down the breastplate
    if (aBody > 1) {
      for (let i = 0; i < 2; i++) turned([[0.16 + i * 0.004, 0.99 + i * 0.062], [0.17 + i * 0.004, 1.055 + i * 0.062]], mBody, u, b * 1.1, cz, 14); // belly lames
      turned([[0.12, 1.55], [0.086, 1.6], [0.09, 1.655], [0.108, 1.68]], mBody, u, 1, 0.92, 12); // gorget
    }
  }
  mesh(rbox(0.09, 0.03, 0.02, 0.008), hdr(rival, 2.2), 0.085 * b, 1.42, (aBody ? 0.222 : 0.2) * cz, u); // unit light
  // Shoulders: overlapping curved plates rather than a ball.
  const shX = 0.232 * b + 0.055;
  const lame = (sd, r, x, y, tilt) => { const m = mesh(new THREE.SphereGeometry(r, 12, 5, 0, Math.PI * 2, 0, 1.25), mSh, sd * x, y, 0, u); m.scale.set(1.05, 0.72, 1.25); m.rotation.z = -sd * tilt; };
  const pstyle = look ? lv('shoulders') : armour === 0 ? 0 : armour > 1 ? pick([2, 3]) : pick([1, 1, 2]), oneSided = !look && armour === 1 && Math.random() < 0.3;
  for (const sd of [-1, 1]) {
    if (!pstyle || (oneSided && sd < 0)) continue;
    lame(sd, 0.105 * k + 0.02, shX + 0.005, 1.5, 0.45);
    if (pstyle >= 2) { lame(sd, 0.112 * k + 0.02, shX + 0.045, 1.44, 0.85); mesh(new THREE.TorusGeometry(0.112 * k + 0.02, 0.008, 5, 18), trim, sd * (shX + 0.005), 1.515, 0, u).rotation.set(Math.PI / 2, -sd * 0.45, 0); }
    if (pstyle === 3) mesh(profile([[-0.1, 0], [0.1, 0], [0.075, 0.12], [-0.075, 0.12]], 0.014, 0.004), mSh, sd * (shX - 0.045), 1.56, 0, u).rotation.z = -sd * 0.3; // upright guard by the neck
  }
  // Arms: a shoulder pivot and an elbow pivot, so they can bend.
  const mkArm = (sd) => {
    const a = new THREE.Group();
    a.position.set(sd * shX, 1.47, 0);
    u.add(a);
    turned([[0.001, -0.32], [0.046, -0.31], [0.052, -0.24], [0.064, -0.13], [0.072, -0.03], [0.068, 0.03], [0.042, 0.066], [0.001, 0.076]], suit, a, k, k * 1.08, 10); // the shoulder muscle is part of the arm's own shape
    const el = new THREE.Group();
    el.position.set(0, -0.29, 0);
    el.rotation.x = -0.3;
    a.add(el);
    turned([[0.001, -0.28], [0.034, -0.27], [0.038, -0.2], [0.054, -0.08], [0.05, 0], [0.001, 0.03]], suit, el, k, k * 1.05, 10);
    if (aArms) {
      shell([[0.044, -0.24], [0.06, -0.09], [0.058, -0.02]], mArms, el, 4.2, k, k * 1.1, Math.PI); // vambrace
      shell([[0.03, -0.05], [0.06, -0.01], [0.062, 0.03], [0.04, 0.06]], mArms, el, 2.2, k, k * 1.2, Math.PI); // elbow cop
    }
    turned([[0.04, -0.275], [0.047, -0.2]], boot, el, k, k * 1.1, 10); // glove cuff
    mesh(rbox(0.058, 0.08, 0.075, 0.024), boot, 0, -0.315, 0.012, el); // closed fist
    mesh(capsule(0.014, 0.035, 6), boot, -sd * 0.03, -0.3, 0.035, el).rotation.x = 0.9; // thumb
    a.userData.elbow = el;
    return a;
  };
  const offArm = mkArm(-1), swordArm = mkArm(1);
  const grip = new THREE.Group(); // the weapon sits in the sword hand
  grip.position.set(0, -0.315, 0.02);
  swordArm.userData.elbow.add(grip);
  if (role === 'bulwark') { // tower shield on a pivot at the off shoulder, so it can swing aside when the guard drops
    const sg = new THREE.Group();
    sg.position.set(-(shX + 0.02), 1.2, 0.06);
    u.add(sg);
    mesh(rbox(0.68, 1.14, 0.06, 0.03), arm, 0.27, 0, 0.36, sg);
    for (const sy of [-1, 1]) mesh(rbox(0.72, 0.07, 0.075, 0.02), trim, 0.27, sy * 0.5, 0.36, sg);
    mesh(rbox(0.07, 0.82, 0.02, 0.008), hdr(rival, 2.2), 0.27, 0, 0.4, sg);
    mesh(sphere(0.09, 14, 10), trim, 0.27, 0, 0.4, sg).scale.z = 0.5;
    out.shield = sg;
  }
  if (!look && Math.random() < 0.3 && !cap && !role) { // buckler strapped to the off forearm
    const fo = offArm.userData.elbow, sh = mesh(cyl(0.2, 0.2, 0.03, 18), arm, -0.085, -0.15, 0, fo);
    sh.rotation.z = Math.PI / 2;
    mesh(sphere(0.06, 12, 8), trim, -0.105, -0.15, 0, fo).scale.x = 0.5;
  }
  // Weapon in the sword hand, pointing forward (+Z).
  const hx = 0, hy = 0, hz = 0.03;
  const edge = (len, z, r = 0.016) => {
    const m = mesh(capsule(r, len, 10), hdr(rc.clone().lerp(new THREE.Color(0xffffff), 0.5), 1.7), hx, hy, z, grip);
    m.rotation.x = Math.PI / 2; m.scale.set(1.2, 1, 0.5);
    const gl = mesh(capsule(r * 3.2, len, 12), softGlow(rival, 0.6, 1.8), hx, hy, z, grip);
    gl.rotation.x = Math.PI / 2;
  };
  const haft = (len, z, r = 0.018) => { mesh(cyl(r, r, len, 12), trim, hx, hy, z, grip).rotation.x = Math.PI / 2; };
  if (weapon === 'arc') { // a player's arc blade: short hilt, crossguard, a flat edge of light in their own colour
    const bc = new THREE.Color(blade == null ? rival : blade);
    haft(0.26, hz - 0.02, 0.021);
    mesh(sphere(0.026, 10, 8), trim, hx, hy, hz - 0.16, grip);
    mesh(rbox(0.15, 0.03, 0.035, 0.01), trim, hx, hy, hz + 0.12, grip);
    const e = mesh(capsule(0.017, 0.84, 10), hdr(bc.clone().lerp(new THREE.Color(0xffffff), 0.35), 1.25), hx, hy, hz + 0.58, grip);
    e.rotation.x = Math.PI / 2; e.scale.set(1.3, 1, 0.5);
    mesh(capsule(0.05, 0.84, 12), softGlow(bc, 0.45, 1.8), hx, hy, hz + 0.58, grip).rotation.x = Math.PI / 2;
  } else if (weapon === 'sword') {
    haft(0.24, hz);
    mesh(rbox(0.12, 0.03, 0.03, 0.01), trim, hx, hy, hz + 0.13, grip);
    edge(0.92, hz + 0.63);
  } else if (weapon === 'glaive') {
    haft(1.7, hz + 0.25, 0.02);
    mesh(cyl(0.035, 0.022, 0.08, 12), trim, hx, hy, hz + 1.08, grip).rotation.x = Math.PI / 2;
    edge(0.5, hz + 1.38, 0.024);
    mesh(sphere(0.035, 10, 8), trim, hx, hy, hz - 0.6, grip);
  } else if (weapon === 'rifle') { // marksman's long gun
    haft(1.15, hz + 0.5, 0.02);
    mesh(rbox(0.05, 0.1, 0.44, 0.015), boot, hx, hy - 0.02, hz + 0.1, grip);
    mesh(cyl(0.024, 0.024, 0.24, 10), trim, hx, hy + 0.065, hz + 0.3, grip).rotation.x = Math.PI / 2;
    mesh(sphere(0.03, 10, 8), hdr(0xff3030, 4), hx, hy, hz + 1.09, grip);
  } else if (weapon === 'wand') { // mender's rod
    haft(1.3, hz + 0.3, 0.018);
    mesh(sphere(0.085, 14, 10), hdr(0x6dff9a, 3), hx, hy, hz + 1.0, grip);
    mesh(sphere(0.26), softGlow(0x6dff9a, 0.7, 2), hx, hy, hz + 1.0, grip);
  } else if (weapon === 'torch') { // burner's igniter
    haft(0.4, hz + 0.15, 0.02);
    mesh(sphere(0.06, 10, 8), hdr(0xff8a2a, 4), hx, hy, hz + 0.4, grip);
  } else {
    haft(0.75, hz + 0.28, 0.022);
    mesh(new THREE.IcosahedronGeometry(0.1, 0), hdr(rc.clone().lerp(new THREE.Color(0xffffff), 0.2), 1.15), hx, hy, hz + 0.72, grip);
    mesh(new THREE.IcosahedronGeometry(0.125, 0), new THREE.MeshStandardMaterial({ color: 0x4b505c, metalness: 0.85, roughness: 0.4, wireframe: true }), hx, hy, hz + 0.72, grip);
    mesh(sphere(0.2), softGlow(rival, 0.35, 2.2), hx, hy, hz + 0.72, grip);
  }
  // Head: a skull shape (narrow jaw, wider crown), then one of seven kinds of headgear.
  const bare = helmet >= 3 && helmet <= 5;
  mesh(cyl(0.05, 0.06, 0.1, 10), bare ? skin : suit, 0, 1.63, 0, u);
  const hg = new THREE.Group();
  hg.position.set(0, 1.62, 0);
  u.add(hg);
  const hyy = 0.18;
  const SKULL = [[0.001, -0.155], [0.045, -0.15], [0.078, -0.11], [0.094, -0.04], [0.104, 0.04], [0.098, 0.1], [0.07, 0.15], [0.03, 0.172], [0.001, 0.176]];
  const at = (m) => { m.position.y += hyy; return m; };
  const skull = (mat, kk = 1, sz = 1.12) => at(turned(SKULL.map((q) => [q[0] * kk, q[1] * kk]), mat, hg, 0.96, sz, 16));
  const helm = (pts, mat, sx = 1, sz = 1.12) => at(turned(pts, mat, hg, sx, sz, 16));
  const dark = S(std(0x0c0e12, { roughness: 0.3 }));
  const hairM = S(std(pick([0x1c1612, 0x3a2a1c, 0x6b4a2a, 0x8a8478, 0xa5562a]), { roughness: 0.9 }));
  const glow = (w, h, x, y, z, rz = 0) => { const m = mesh(rbox(w, h, 0.02, 0.006), hdr(rival, 3), x, hyy + y, z, hg); m.rotation.z = rz; return m; };
  const face = () => {
    skull(skin);
    mesh(new THREE.ConeGeometry(0.02, 0.055, 4), skin, 0, hyy - 0.035, 0.11, hg).rotation.x = -0.45; // nose
    mesh(rbox(0.13, 0.016, 0.03, 0.006), hairM, 0, hyy + 0.014, 0.102, hg); // brow
    mesh(rbox(0.045, 0.008, 0.012, 0.003), S(std(0x3a2a22, { roughness: 0.8 })), 0, hyy - 0.09, 0.098, hg); // mouth
    for (const sd of [-1, 1]) {
      mesh(sphere(0.012, 8, 6), dark, sd * 0.036, hyy - 0.006, 0.105, hg); // eyes
      mesh(rbox(0.015, 0.045, 0.03, 0.006), skin, sd * 0.1, hyy - 0.02, 0, hg); // ears
    }
  };
  const comb = () => mesh(profile([[0.13, 0.06], [-0.1, 0.13], [-0.06, 0.215], [0.03, 0.225], [0.12, 0.16]], 0.018, 0.004), trim, 0, hyy, 0, hg); // a fin over the crown
  if (helmet === 0) { // sallet: flared tail, raised chin guard, a lit slit between them
    helm([[0.15, -0.1], [0.132, -0.04], [0.122, 0.03], [0.112, 0.09], [0.08, 0.16], [0.035, 0.192], [0.001, 0.198]], mHead);
    skull(dark, 0.98);
    at(shell([[0.08, -0.16], [0.108, -0.1], [0.124, -0.04]], mHead, hg, 2.7, 1, 1.15));
    glow(0.17, 0.022, 0, -0.005, 0.138);
    comb();
  } else if (helmet === 1) { // great helm: flat-topped, a T-shaped visor
    helm([[0.118, -0.16], [0.124, -0.06], [0.127, 0.06], [0.118, 0.13], [0.08, 0.175], [0.001, 0.19]], mHead, 1, 1.1);
    helm([[0.129, 0.035], [0.129, 0.06]], trim, 1.01, 1.11);
    glow(0.17, 0.024, 0, 0.012, 0.137);
    glow(0.026, 0.13, 0, -0.06, 0.135);
    if (cap) {
      for (let i = 0; i < 7; i++) { const f = mesh(rbox(0.02, 0.2 + Math.sin((i / 6) * Math.PI) * 0.16, 0.05, 0.008), hdr(rival, 1.5), 0, hyy + 0.25, -0.16 + i * 0.055, hg); f.rotation.x = -0.25 + i * 0.07; } // plume
    } else comb();
  } else if (helmet === 2) { // hood, cowl and respirator
    skull(suit, 1.16, 1.15);
    helm([[0.19, -0.22], [0.14, -0.17], [0.105, -0.1]], suit, 1.1, 0.9);
    mesh(sphere(0.1, 14, 10), dark, 0, hyy - 0.02, 0.06, hg).scale.set(0.95, 1.1, 0.9);
    mesh(cyl(0.045, 0.06, 0.08, 12), trim, 0, hyy - 0.09, 0.16, hg).rotation.x = Math.PI / 2;
    for (const sd of [-1, 1]) {
      mesh(cyl(0.032, 0.032, 0.065, 10), trim, sd * 0.085, hyy - 0.11, 0.115, hg).rotation.set(Math.PI / 2, 0, sd * 0.6);
      mesh(sphere(0.034, 12, 8), hdr(rival, 3), sd * 0.055, hyy + 0.02, 0.138, hg).scale.z = 0.4;
      mesh(new THREE.TorusGeometry(0.037, 0.007, 6, 14), trim, sd * 0.055, hyy + 0.02, 0.143, hg);
    }
  } else if (helmet === 3) { // open face under a skullcap, with goggles
    face();
    const capM = mesh(new THREE.SphereGeometry(0.122, 16, 8, 0, Math.PI * 2, 0, 1.35), mHead, 0, hyy + 0.03, -0.005, hg);
    capM.scale.set(0.98, 1.1, 1.14); capM.rotation.x = -0.15;
    mesh(rbox(0.2, 0.045, 0.05, 0.018), dark, 0, hyy + 0.002, 0.095, hg);
    for (const sd of [-1, 1]) mesh(sphere(0.026, 12, 8), hdr(rival, 1.8), sd * 0.047, hyy + 0.002, 0.118, hg).scale.z = 0.4;
    for (const sd of [-1, 1]) limb([sd * 0.1, hyy - 0.01, 0.03], [0, hyy - 0.15, 0.085], 0.008, boot, hg); // chin strap
  } else if (helmet === 4) { // brimmed war hat over a cloth coif
    face();
    mesh(new THREE.SphereGeometry(0.116, 14, 10, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9), S(cloth(pick([0x4a4438, 0x2a2d35, 0x5a3a2a]), 2, 2, { side: THREE.DoubleSide })), 0, hyy - 0.01, 0, hg).scale.set(1, 1.3, 1.16);
    helm([[0.2, 0.05], [0.205, 0.058], [0.13, 0.085], [0.11, 0.13], [0.07, 0.175], [0.001, 0.192]], mHead, 1, 1.08);
  } else if (helmet === 5) { // bare-headed: hair, a headband or a scarf over the mouth
    face();
    const hair = pick([0, 1, 1, 2]);
    if (hair) { const h = mesh(new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, 1.5), hairM, 0, hyy + 0.015, -0.012, hg); h.scale.set(0.98, 1.05, 1.15); h.rotation.x = -0.35; }
    if (hair === 2) mesh(sphere(0.04, 10, 8), hairM, 0, hyy + 0.15, -0.09, hg);
    const rag = cloth(rival, 2, 1, { side: THREE.DoubleSide });
    if (Math.random() < 0.5) at(turned([[0.104, 0.03], [0.105, 0.07]], rag, hg, 0.97, 1.13, 14));
    if (Math.random() < 0.45) at(shell([[0.075, -0.16], [0.1, -0.07], [0.108, -0.025]], rag, hg, 2.9, 1, 1.18));
  } else { // horned helm with slanted eye slits
    helm([[0.122, -0.15], [0.13, -0.05], [0.128, 0.05], [0.112, 0.12], [0.07, 0.172], [0.001, 0.195]], mHead, 1.02, 1.1);
    for (const sd of [-1, 1]) {
      glow(0.07, 0.02, sd * 0.045, 0.0, 0.14, sd * 0.35);
      mesh(new THREE.ConeGeometry(0.032, 0.16, 8), trim, sd * 0.16, hyy + 0.1, 0, hg).rotation.z = -sd * 1.05;
      mesh(new THREE.ConeGeometry(0.02, 0.14, 8), trim, sd * 0.235, hyy + 0.195, 0, hg).rotation.z = -sd * 0.25;
    }
    mesh(rbox(0.02, 0.11, 0.02, 0.006), mHead, 0, hyy - 0.07, 0.136, hg); // nasal bar
  }
  // Extras.
  if (role === 'burner') { // powder keg strapped across the back
    const keg = mesh(cyl(0.17, 0.17, 0.44, 16), S(plate(0x2b2622, 0.6)), 0, 1.3, -0.3, u);
    keg.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) mesh(new THREE.TorusGeometry(0.172, 0.014, 6, 20), hdr(0xff8a2a, 2.5), s * 0.13, 1.3, -0.3, u).rotation.y = Math.PI / 2;
    mesh(sphere(0.035, 8, 6), hdr(0xffc04a, 4), 0, 1.5, -0.3, u);
    mesh(sphere(0.3), softGlow(0xff7a2a, 0.5, 2), 0, 1.34, -0.3, u);
  } else if (role === 'mender') { // field pack with two glowing canisters
    mesh(rbox(0.3, 0.36, 0.14, 0.04), S(plate(0x3a3e47, 0.5)), 0, 1.33, -0.25, u);
    for (const s of [-1, 1]) mesh(cyl(0.05, 0.05, 0.3, 12), hdr(0x6dff9a, 2.5), s * 0.2, 1.36, -0.26, u);
    mesh(sphere(0.34), softGlow(0x6dff9a, 0.45, 2), 0, 1.4, -0.28, u);
  } else if (look) { // the player wears only what they have equipped
  } else if (cap || Math.random() < 0.3) {
    const cape = mesh(new THREE.PlaneGeometry(0.62 * b, cap ? 1.25 : 0.95, 4, 6), cloth(cap ? rival : pick([rival, 0x2a2d35, 0x3a3128]), 2, 3, { side: THREE.DoubleSide }), 0, cap ? 0.95 : 1.1, -0.21, u);
    cape.rotation.x = 0.14;
  } else if (Math.random() < 0.55) {
    mesh(rbox(0.26, 0.32, 0.13, 0.04), S(plate(0x3a3e47, 0.5)), 0, 1.33, -0.24, u); // pack
    mesh(rbox(0.2, 0.1, 0.1, 0.03), boot, 0, 1.12, -0.23, u);
    limb([0.1, 1.45, -0.25], [0.13, 1.98, -0.29], 0.007, trim, u);
    mesh(sphere(0.018, 8, 6), hdr(rival, 3), 0.13, 1.99, -0.29, u);
  }
  if (cap) { // standard on the back
    limb([-0.12, 1.3, -0.2], [-0.16, 2.55, -0.28], 0.014, trim, u);
    mesh(new THREE.PlaneGeometry(0.34, 0.55), cloth(rival, 1, 2, { side: THREE.DoubleSide }), -0.33, 2.24, -0.28, u);
  }
  swordArm.rotation.x = -0.25;
  out.arm = swordArm; out.offArm = offArm; out.legs = legs; out.upper = up; out.head = hg;
  out.scale = look ? 1 : cap ? 1.38 : arche === 'brute' ? 1.13 : arche === 'scout' ? 0.93 : 0.98 + Math.random() * 0.06;
  g.scale.setScalar(out.scale);
  out.barY = 2.32;
}

// arche (soldiers only): 'scout' | 'trooper' | 'brute'. role (optional): 'bulwark' | 'marksman' | 'mender' | 'burner' adds that role's gear.
// Everything else about the look is rolled at random.
export function buildEnemy(type, rival, arche, role, look, blade) {
  const out = { g: new THREE.Group(), mats: [], scale: 1 };
  if (type === 'drone') buildDrone(out); else buildSoldier(type, rival, arche, out, role, look, blade);
  bake(out.g);
  shadows(out.g, true, false);
  return out;
}

// A companion. Faces +Z. Returns the joints the game animates: legs (swing), head, tail, ring (spins), core (pulses).
export function buildCompanion(id, color) {
  const g = new THREE.Group(), out = { g, id, legs: [], head: null, tail: null, ring: null, core: null, body: null };
  const along = (pts, mat, parent, sx = 1, sy = 1, seg = 14) => { const m = mesh(lathe(pts, seg), mat, 0, 0, 0, parent); m.rotation.x = Math.PI / 2; m.scale.set(sx, 1, sy); return m; }; // a turned shape lying nose-forward
  const leg = (parent, x, y, z, len, r, mat, pawM) => {
    const l = new THREE.Group();
    l.position.set(x, y, z);
    parent.add(l);
    mesh(lathe([[0.001, -len], [r * 0.55, -len + 0.01], [r * 0.5, -len * 0.6], [r * 0.95, -len * 0.2], [r, 0.02], [0.001, 0.05]], 10), mat, 0, 0, 0, l);
    mesh(rbox(r * 1.5, r * 0.8, r * 2.2, r * 0.3), pawM, 0, -len + r * 0.3, r * 0.5, l);
    out.legs.push(l);
    return l;
  };
  if (id === 'hound') { // lean, deep-chested, long-muzzled
    const fur = std(0x8a8f9c, { roughness: 0.85 }), dark = std(0x33373f, { roughness: 0.7 }), plateM = plate(color, 0.4);
    const body = new THREE.Group();
    body.position.y = 0.56;
    g.add(body);
    along([[0.001, -0.44], [0.07, -0.42], [0.105, -0.25], [0.12, 0], [0.155, 0.22], [0.13, 0.38], [0.06, 0.46], [0.001, 0.47]], fur, body, 0.82, 1);
    const back = mesh(new THREE.LatheGeometry([[0.13, -0.22], [0.142, 0], [0.17, 0.22], [0.15, 0.34]].map((q) => new THREE.Vector2(q[0], q[1])), 10, -1.1, 2.2), plateM, 0, 0, 0, body); // armour along the spine
    back.rotation.set(Math.PI / 2, 0, 0); back.rotation.z = Math.PI; back.scale.set(0.82, 1, 1); plateM.side = THREE.DoubleSide;
    const head = new THREE.Group();
    head.position.set(0, 0.12, 0.44);
    body.add(head);
    along([[0.001, -0.1], [0.075, -0.08], [0.092, 0.02], [0.07, 0.1], [0.042, 0.2], [0.03, 0.27], [0.001, 0.28]], fur, head, 0.9, 0.95, 12).rotation.x = Math.PI / 2 + 0.15;
    mesh(sphere(0.022, 8, 6), dark, 0, -0.035, 0.285, head); // nose
    for (const sd of [-1, 1]) {
      const ear = mesh(new THREE.ConeGeometry(0.03, 0.11, 5), fur, sd * 0.055, 0.1, -0.02, head);
      ear.rotation.set(-0.35, 0, -sd * 0.25);
      mesh(sphere(0.014, 8, 6), hdr(color, 3.2), sd * 0.045, 0.035, 0.09, head);
    }
    mesh(new THREE.TorusGeometry(0.095, 0.014, 6, 18), hdr(color, 2), 0, 0.06, 0.36, body).rotation.x = 0.3; // collar
    for (const [x, z] of [[-0.1, 0.27], [0.1, 0.27], [-0.09, -0.3], [0.09, -0.3]]) leg(body, x, -0.03, z, 0.5, 0.045, fur, dark);
    const tail = new THREE.Group();
    tail.position.set(0, 0.06, -0.42);
    body.add(tail);
    const tm = mesh(new THREE.ConeGeometry(0.03, 0.4, 8), fur, 0, 0.1, -0.16, tail);
    tm.rotation.x = -1.0;
    mesh(sphere(0.022, 8, 6), hdr(color, 2.6), 0, 0.21, -0.33, tail);
    out.head = head; out.tail = tail; out.body = body;
  } else if (id === 'wisp') { // a knot of storm light with shards turning about it
    const core = mesh(sphere(0.11, 18, 12), hdr(color, 3.2), 0, 0, 0, g);
    mesh(sphere(0.3, 16, 12), softGlow(color, 0.95, 2), 0, 0, 0, g);
    const ring = new THREE.Group();
    g.add(ring);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2, sh = mesh(new THREE.OctahedronGeometry(0.05, 0), hdr(0xffffff, 2.2), Math.cos(a) * 0.24, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.24, ring);
      sh.scale.y = 2;
    }
    mesh(new THREE.TorusGeometry(0.24, 0.006, 6, 32), hdr(color, 1.6), 0, 0, 0, ring).rotation.x = Math.PI / 2;
    for (let i = 1; i <= 3; i++) mesh(sphere(0.09 - i * 0.02, 10, 8), softGlow(color, 0.7 - i * 0.15, 2), 0, -0.03 * i, -0.14 * i, g); // trailing motes
    out.core = core; out.ring = ring;
  } else { // mossback: a low, domed stone shell on four stout legs, crystals growing from its back
    const stone = plate(0x66705a, 0.75), hide = std(0x4a5544, { roughness: 0.9 }), dark = std(0x2c3329, { roughness: 0.8 }), cry = hdr(0x6dff9a, 1.7);
    const body = new THREE.Group();
    body.position.y = 0.3;
    g.add(body);
    const shellM = mesh(lathe([[0.42, 0.02], [0.44, 0.1], [0.38, 0.24], [0.26, 0.36], [0.12, 0.43], [0.001, 0.45]], 9), stone, 0, 0, 0, body); // few sides: a faceted, plated dome
    shellM.scale.set(0.9, 1, 1.15);
    mesh(lathe([[0.001, -0.08], [0.3, -0.06], [0.42, 0.02]], 9), hide, 0, 0, 0, body).scale.set(0.9, 1, 1.15);
    mesh(new THREE.TorusGeometry(0.43, 0.02, 6, 9), hdr(color, 1.4), 0, 0.06, 0, body).rotation.x = Math.PI / 2;
    body.children[body.children.length - 1].scale.set(0.9, 1.15, 1);
    for (const [x, y, z, s2] of [[0, 0.44, 0, 0.13], [0.16, 0.36, -0.12, 0.09], [-0.14, 0.38, 0.1, 0.08], [0.05, 0.37, 0.22, 0.07]]) { const c = mesh(new THREE.OctahedronGeometry(s2, 0), cry, x, y + s2, z, body); c.scale.y = 1.8; c.rotation.set(x * 2, y, z * 2); }
    mesh(sphere(0.42, 12, 10), softGlow(0x6dff9a, 0.14, 2.4), 0, 0.5, 0, body);
    const head = new THREE.Group();
    head.position.set(0, 0.04, 0.46);
    body.add(head);
    along([[0.001, -0.12], [0.07, -0.1], [0.095, 0.02], [0.085, 0.12], [0.05, 0.19], [0.001, 0.2]], hide, head, 1, 0.8, 10);
    for (const sd of [-1, 1]) mesh(sphere(0.016, 8, 6), hdr(0x6dff9a, 3), sd * 0.06, 0.035, 0.1, head);
    for (const [x, z] of [[-0.27, 0.27], [0.27, 0.27], [-0.27, -0.27], [0.27, -0.27]]) leg(body, x, 0.02, z, 0.3, 0.075, hide, dark);
    const tail = new THREE.Group();
    tail.position.set(0, 0.02, -0.5);
    body.add(tail);
    mesh(new THREE.ConeGeometry(0.05, 0.2, 6), hide, 0, 0, -0.08, tail).rotation.x = -Math.PI / 2;
    out.head = head; out.tail = tail; out.body = body;
    body.scale.setScalar(0.8);
    body.position.y = 0.24;
  }
  shadows(g, true, false);
  return out;
}

// A drone nest: a ribbed pod with glowing hatches. Static, destructible.
export function buildNest(rival) {
  const g = new THREE.Group(), mats = [];
  const shell = plate(0x3a3540, 0.5), rib = plate(0x5c5763, 0.4);
  mats.push(shell, rib);
  mesh(lathe([[0.001, 0], [1.0, 0], [1.15, 0.25], [0.95, 0.8], [0.6, 1.35], [0.3, 1.6], [0.001, 1.65]], 22), shell, 0, 0, 0, g);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    limb([c * 1.05, 0.1, s * 1.05], [c * 1.5, 1.2, s * 1.5], 0.07, rib, g);
    limb([c * 1.5, 1.2, s * 1.5], [c * 0.9, 2.0, s * 0.9], 0.05, rib, g);
    mesh(sphere(0.07, 8, 6), hdr(rival, 3), c * 0.9, 2.02, s * 0.9, g);
    const b = a + Math.PI / 6;
    mesh(sphere(0.17, 12, 8), hdr(0xff6a2a, 2.4), Math.cos(b) * 0.88, 0.72, Math.sin(b) * 0.88, g).scale.y = 1.4;
  }
  const core = mesh(sphere(0.3, 16, 12), hdr(0xff6a2a, 3), 0, 1.78, 0, g);
  mesh(sphere(0.75), softGlow(0xff4a2a, 0.8, 2), 0, 1.78, 0, g);
  return { g, mats, scale: 1, barY: 2.5, core };
}
// The shard anchor the player defends.
export function buildAnchor(color) {
  const g = new THREE.Group(), stone = plate(0x8a909c, 0.4), brass = metal(0xb8935a, 0.35);
  mesh(lathe([[0.001, 0], [0.95, 0], [1.0, 0.14], [0.55, 0.32], [0.3, 1.0], [0.38, 1.1], [0.22, 1.22], [0.001, 1.22]], 26), stone, 0, 0, 0, g);
  for (const y of [0.34, 1.08]) mesh(new THREE.TorusGeometry(y < 1 ? 0.55 : 0.36, 0.035, 8, 30), brass, 0, y, 0, g).rotation.x = Math.PI / 2;
  const crystal = mesh(new THREE.OctahedronGeometry(0.3, 0), hdr(color, 1.5), 0, 1.95, 0, g);
  crystal.scale.y = 1.9;
  const ring = mesh(new THREE.TorusGeometry(0.62, 0.02, 8, 40), hdr(color, 2), 0, 1.95, 0, g);
  const glow = mesh(sphere(1.1), softGlow(color, 0.22, 2), 0, 1.95, 0, g);
  return { g, crystal, ring, glow };
}
