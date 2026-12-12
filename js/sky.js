// Time of day and weather: sky, sun and moon, clouds, fog, rain, snow, wind, sandstorm, mist.
import { THREE, rng, cloudTexture, radialTexture, lerp, clamp, vnoise } from './gfx.js?v=67f21fe8';

const NIGHT = { top: 0x030716, hor: 0x0d1a38, low: 0x070d20, sun: 0x8fa8ff, si: 0.55, hemi: 0.24, fog: 0x0b1530, cloud: 0x26365c, stars: 1, env: 0.2 };
const DAY = { top: 0x1d58c4, hor: 0xa9d4f5, low: 0xf7dfc0, sun: 0xfff1d6, si: 3.2, hemi: 0.5, fog: 0xb4d6f3, cloud: 0xffffff, stars: 0, env: 0.75 };
const KEYS = [
  Object.assign({ h: 0 }, NIGHT), Object.assign({ h: 4.6 }, NIGHT),
  { h: 6.1, top: 0x35579f, hor: 0xffa66b, low: 0xffcf9c, sun: 0xffa868, si: 1.7, hemi: 0.3, fog: 0xe6b08e, cloud: 0xffc09a, stars: 0.12, env: 0.4 },
  Object.assign({ h: 8.2 }, DAY), Object.assign({ h: 16 }, DAY),
  { h: 18.3, top: 0x27367f, hor: 0xff7443, low: 0xff9d68, sun: 0xff7e42, si: 1.7, hemi: 0.28, fog: 0xd48f78, cloud: 0xff9478, stars: 0.1, env: 0.38 },
  Object.assign({ h: 20 }, NIGHT), Object.assign({ h: 24 }, NIGHT),
];
for (const k of KEYS) for (const f of ['top', 'hor', 'low', 'sun', 'fog', 'cloud']) k[f] = new THREE.Color(k[f]);

export const WEATHERS = {
  clear: { label: 'Clear', over: 0, fogNear: 90, fogFar: 420, wind: 0.25 },
  windy: { label: 'Windy', over: 0.15, fogNear: 80, fogFar: 380, wind: 1.1, leaves: 1 },
  rain: { label: 'Rain', over: 0.85, fogNear: 30, fogFar: 230, wind: 0.55, rain: 1, wet: 1, tint: 0x6f7f90 },
  snow: { label: 'Snow', over: 0.7, fogNear: 26, fogFar: 190, wind: 0.35, snow: 1, tint: 0xdfe6ee },
  sand: { label: 'Sandstorm', over: 0.6, fogNear: 10, fogFar: 95, wind: 1.4, sand: 1, tint: 0xd9a04e },
  mist: { label: 'Mist', over: 0.45, fogNear: 10, fogFar: 110, wind: 0.1, tint: 0xc8d2dc },
};
export const TIME_PRESETS = [['auto', 'Auto'], [6.1, 'Sunrise'], [12, 'Midday'], [18.3, 'Sunset'], [0, 'Night']];
const NUM = ['over', 'fogNear', 'fogFar', 'wind', 'leaves', 'rain', 'wet', 'snow', 'sand'];

export function timeName(h) {
  if (h < 5 || h >= 20) return 'Night';
  if (h < 7.5) return 'Sunrise';
  if (h < 11) return 'Morning';
  if (h < 15) return 'Midday';
  if (h < 17.5) return 'Afternoon';
  return 'Sunset';
}

function particles(scene, { n, lines, size, color, opacity, box, init }) {
  const per = lines ? 2 : 1, pos = new Float32Array(n * per * 3), P = [];
  for (let i = 0; i < n; i++) P.push(Object.assign({ x: (Math.random() * 2 - 1) * box[0], y: Math.random() * box[1], z: (Math.random() * 2 - 1) * box[0], s: Math.random() }, init ? init(i) : null));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = lines
    ? new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    : new THREE.PointsMaterial({ color, map: radialTexture(), size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true });
  const obj = lines ? new THREE.LineSegments(geo, mat) : new THREE.Points(geo, mat);
  obj.frustumCulled = false; obj.visible = false;
  scene.add(obj);
  return {
    mat, baseOpacity: opacity,
    // vel(p, out) fills out[0..2]; streak = seconds of trail for lines
    update(dt, cam, amount, vel, streak) {
      obj.visible = amount > 0.02;
      if (!obj.visible) return;
      const count = Math.floor(n * clamp(amount, 0, 1)), v = [0, 0, 0], bx = box[0], by = box[1];
      for (let i = 0; i < count; i++) {
        const p = P[i];
        vel(p, v);
        p.x += v[0] * dt; p.y += v[1] * dt; p.z += v[2] * dt;
        if (p.x - cam.x > bx) p.x -= 2 * bx; else if (p.x - cam.x < -bx) p.x += 2 * bx;
        if (p.z - cam.z > bx) p.z -= 2 * bx; else if (p.z - cam.z < -bx) p.z += 2 * bx;
        if (p.y < cam.y - 3) p.y += by; else if (p.y > cam.y - 3 + by) p.y -= by;
        const o = i * per * 3;
        pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z;
        if (lines) { pos[o + 3] = p.x - v[0] * streak; pos[o + 4] = p.y - v[1] * streak; pos[o + 5] = p.z - v[2] * streak; }
      }
      geo.setDrawRange(0, count * per);
      geo.attributes.position.needsUpdate = true;
    },
  };
}

export function createSky(scene, renderer, W) {
  // ---- sky dome
  const U = {
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uLow: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uSunCol: { value: new THREE.Color() },
    uHaze: { value: new THREE.Color() }, uHazeAmt: { value: 0 }, uSunVis: { value: 1 }, uStars: { value: 0 }, uOver: { value: 0 }, uTime: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 20), new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uLow; uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uSunCol;
      uniform vec3 uHaze; uniform float uHazeAmt; uniform float uSunVis; uniform float uStars; uniform float uOver; uniform float uTime; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = d.y > 0.0 ? mix(uHor, uTop, pow(d.y, 0.55)) : mix(uHor, uLow, min(1.0, -d.y * 3.0));
        float lum = dot(c, vec3(0.3, 0.6, 0.1));
        c = mix(c, vec3(lum) * vec3(0.92, 0.96, 1.0), uOver);
        float clearSky = 1.0 - uOver;
        vec3 p = d * 190.0; vec3 cell = floor(p);
        float st = step(0.9965, hash(cell)) * smoothstep(0.42, 0.05, length(fract(p) - 0.5));
        float tw = 0.7 + 0.3 * sin(uTime * 3.0 + hash(cell + 3.0) * 40.0);
        c += vec3(0.85, 0.9, 1.0) * st * tw * (0.6 + 1.6 * hash(cell + 7.0)) * uStars * clearSky * smoothstep(-0.05, 0.25, d.y);
        float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(s, 6.0) * 0.22 + pow(s, 60.0) * 0.5) * uSunVis + vec3(1.0, 0.95, 0.85) * pow(s, 1500.0) * 12.0 * uSunVis * clearSky;
        float m = max(dot(d, uMoon), 0.0);
        c += vec3(0.8, 0.86, 1.0) * (smoothstep(0.9990, 0.9993, m) * 1.8 + pow(m, 120.0) * 0.12) * uStars * clearSky;
        c = mix(c, uHaze, uHazeAmt * (1.0 - 0.35 * smoothstep(0.2, 1.0, d.y)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));

  // Reflections: baked once from the daytime sky, then dimmed with the light.
  {
    U.uTop.value.copy(DAY.top); U.uHor.value.copy(DAY.hor); U.uLow.value.copy(DAY.low); U.uSunCol.value.copy(DAY.sun);
    U.uSun.value.set(0.55, 0.62, 0.35).normalize(); U.uSunVis.value = 0.15;
    const env = new THREE.Scene();
    env.add(dome);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.02).texture;
    pm.dispose();
    scene.add(dome);
  }

  scene.fog = new THREE.Fog(0xb4d6f3, 90, 420);
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x6a7a58, 0.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 10, far: 220 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun);

  // ---- clouds
  const r = rng(21);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 48), new THREE.MeshBasicMaterial({ color: 0xeaf2fb }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -95;
  scene.add(floor);
  const cloudMats = [1, 2, 3, 4, 5, 6].map((i) => new THREE.SpriteMaterial({ map: cloudTexture(i), color: 0xffffff, transparent: true, opacity: i > 3 ? 0.95 : 0.75, depthWrite: false }));
  const clouds = new THREE.Group();
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2, low = i < 60, d = low ? 70 + r() * 330 : 150 + r() * 260, w = 70 + r() * 130;
    const s = new THREE.Sprite(cloudMats[i % 6]);
    s.scale.set(w, w * 0.5, 1);
    s.position.set(Math.cos(a) * d, low ? -40 - r() * 40 : 20 + r() * 90, Math.sin(a) * d);
    clouds.add(s);
  }
  scene.add(clouds);

  // ---- snow cover (patchy white layer that builds up and melts)
  const snowTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d'), im = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const v = clamp((vnoise(x / 9, y / 9, 14, 4) * 0.7 + vnoise(x / 3, y / 3, 42, 9) * 0.3) * 1.8 - 0.25, 0, 1) * 255, i = (y * 128 + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5);
    return t;
  })();
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.85, transparent: true, opacity: 0, alphaMap: snowTex, depthWrite: false });
  const snowCover = new THREE.Mesh(new THREE.CircleGeometry(41.4, 64), snowMat);
  snowCover.rotation.x = -Math.PI / 2; snowCover.position.y = 0.06; snowCover.receiveShadow = true; snowCover.visible = false;
  scene.add(snowCover);

  // ---- falling and blowing things
  const rain = particles(scene, { n: 1600, lines: true, color: 0xbfd4ea, opacity: 0.5, box: [14, 16] });
  const snow = particles(scene, { n: 1500, size: 0.11, color: 0xffffff, opacity: 0.95, box: [14, 14] });
  const sand = particles(scene, { n: 2200, size: 0.13, color: 0xe2bd80, opacity: 0.85, box: [10, 7] });
  const leaves = particles(scene, { n: 140, size: 0.16, color: 0x9fb85a, opacity: 0.95, box: [16, 7] });

  const cur = { over: 0, fogNear: 90, fogFar: 420, wind: 0.25, leaves: 0, rain: 0, wet: 0, snow: 0, sand: 0, tintAmt: 0 };
  const tint = new THREE.Color(0xffffff), tmp = new THREE.Color(), fogC = new THREE.Color(), windDir = new THREE.Vector3(1, 0, 0.4).normalize();
  const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3();
  let snowDepth = 0, flash = 0, nextBolt = 6, autoTimer = 50, autoWeather = 'clear', audio = null;

  const S = {
    hour: 8.5, timeMode: 'auto', weatherMode: 'auto', windU: W.windU,
    get weather() { return S.weatherMode === 'auto' ? autoWeather : S.weatherMode; },
    get label() { return timeName(S.hour) + ' · ' + WEATHERS[S.weather].label; },
    onThunder: null,
    attachAudio(ctx) {
      if (audio || !ctx) return;
      const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const loop = (type, freq, q) => {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(f).connect(g).connect(ctx.destination); src.start();
        return { g, f };
      };
      audio = { ctx, rain: loop('highpass', 1800, 0.3), wind: loop('bandpass', 420, 0.8) };
    },
    update(dt, t, cam, paused) {
      // -- clock
      if (S.timeMode === 'auto') { if (!paused) S.hour = (S.hour + dt * 24 / 600) % 24; } // a full day every 10 minutes
      else { let d = S.timeMode - S.hour; if (d > 12) d -= 24; if (d < -12) d += 24; S.hour = (S.hour + d * Math.min(1, dt * 1.2) + 24) % 24; }
      if (S.weatherMode === 'auto' && !paused) {
        autoTimer -= dt;
        if (autoTimer <= 0) {
          autoTimer = 70 + Math.random() * 60;
          const pool = ['clear', 'clear', 'clear', 'windy', 'rain', 'snow', 'sand', 'mist'].filter((w) => w !== autoWeather);
          autoWeather = pool[Math.floor(Math.random() * pool.length)];
        }
      }
      // -- blend weather
      const w = WEATHERS[S.weather], k = Math.min(1, dt / 4);
      for (const f of NUM) cur[f] = lerp(cur[f], w[f] || 0, k);
      cur.tintAmt = lerp(cur.tintAmt, w.tint ? 1 : 0, k);
      if (w.tint) tint.lerp(tmp.setHex(w.tint), k);
      snowDepth = clamp(snowDepth + (cur.snow > 0.5 ? dt / 25 : -dt / 18), 0, 1);

      // -- blend time of day
      let i = 0;
      while (i < KEYS.length - 2 && S.hour >= KEYS[i + 1].h) i++;
      const A = KEYS[i], B = KEYS[i + 1], f = clamp((S.hour - A.h) / (B.h - A.h), 0, 1), L = (n) => lerp(A[n], B[n], f);
      U.uTop.value.copy(A.top).lerp(B.top, f); U.uHor.value.copy(A.hor).lerp(B.hor, f); U.uLow.value.copy(A.low).lerp(B.low, f);
      U.uSunCol.value.copy(A.sun).lerp(B.sun, f);
      const stars = L('stars'), over = cur.over;
      U.uStars.value = stars; U.uOver.value = over; U.uTime.value = t;
      const a = ((S.hour - 6) / 12) * Math.PI;
      sunDir.set(Math.cos(a), Math.sin(a) * 0.9, 0.35).normalize();
      moonDir.copy(sunDir).multiplyScalar(-1);
      U.uSun.value.copy(sunDir); U.uMoon.value.copy(moonDir);
      const up = sunDir.y > 0, edge = clamp(Math.abs(sunDir.y) / 0.12, 0, 1);
      U.uSunVis.value = (up ? 1 : 0) * (1 - over * 0.9);
      sun.position.copy(up ? sunDir : moonDir).multiplyScalar(110);
      sun.color.copy(U.uSunCol.value);
      sun.intensity = L('si') * edge * (1 - over * 0.78) + flash * 6;
      hemi.intensity = L('hemi') * (1 + over * 0.5) + flash * 2.5;
      scene.environmentIntensity = L('env') * (1 - over * 0.35);
      const dark = 1 - over * 0.45 * (1 - stars);
      fogC.copy(A.fog).lerp(B.fog, f);
      if (cur.tintAmt > 0.01) fogC.lerp(tmp.copy(tint).multiplyScalar(lerp(1, 0.16, stars)), cur.tintAmt * 0.85);
      scene.fog.color.copy(fogC);
      scene.fog.near = cur.fogNear; scene.fog.far = cur.fogFar;
      U.uHaze.value.copy(fogC); U.uHazeAmt.value = clamp(1.15 - cur.fogFar / 150, 0, 0.96); // thick weather swallows the sky too
      tmp.copy(A.cloud).lerp(B.cloud, f).multiplyScalar(dark);
      cloudMats.forEach((m) => m.color.copy(tmp));
      floor.material.color.copy(tmp).multiplyScalar(0.92);
      clouds.rotation.y += dt * 0.004 * (0.5 + cur.wind * 3);
      windDir.set(Math.cos(t * 0.03), 0, Math.sin(t * 0.03));

      // -- ground response
      // Grass tufts are unlit, so they are dimmed and tinted by hand to follow the light.
      const day = clamp(L('si') * edge * (1 - over * 0.55) / 3.2, 0, 1);
      W.grassMat.color.copy(U.uSunCol.value).lerp(tmp.setRGB(1, 1, 1), 0.5).multiplyScalar(0.1 + 0.9 * day + flash);
      for (const m of W.wetMats) m.m.roughness = lerp(m.dry, m.wet, cur.wet);
      snowCover.visible = snowDepth > 0.01;
      snowMat.opacity = snowDepth * 0.95;
      S.windU.time.value = t; S.windU.wind.value = cur.wind;
      W.wind = cur.wind;

      // -- particles
      const wx = windDir.x * cur.wind, wz = windDir.z * cur.wind;
      rain.update(dt, cam, cur.rain, (p, v) => { v[0] = wx * 6; v[1] = -22 - p.s * 6; v[2] = wz * 6; }, 0.028);
      snow.update(dt, cam, cur.snow, (p, v) => { v[0] = wx * 5 + Math.sin(t * 1.3 + p.s * 40) * 0.6; v[1] = -1.3 - p.s * 0.9; v[2] = wz * 5 + Math.cos(t * 1.1 + p.s * 30) * 0.6; });
      sand.update(dt, cam, cur.sand, (p, v) => { v[0] = wx * (9 + p.s * 6); v[1] = Math.sin(t * 3 + p.s * 50) * 0.9; v[2] = wz * (9 + p.s * 6); });
      leaves.update(dt, cam, cur.leaves, (p, v) => { v[0] = wx * (6 + p.s * 4); v[1] = Math.sin(t * 2.2 + p.s * 60) * 1.6 - 0.2; v[2] = wz * (6 + p.s * 4) + Math.cos(t * 1.7 + p.s * 20); });
      const pl = lerp(1, 0.35, stars); // particles catch less light at night
      rain.mat.opacity = rain.baseOpacity * pl; snow.mat.opacity = snow.baseOpacity * lerp(1, 0.6, stars); sand.mat.opacity = sand.baseOpacity * pl; leaves.mat.opacity = leaves.baseOpacity * pl;

      // -- lightning
      flash = Math.max(0, flash - dt * 4);
      if (cur.rain > 0.7 && !paused) {
        nextBolt -= dt;
        if (nextBolt <= 0) { nextBolt = 7 + Math.random() * 14; flash = 1; if (S.onThunder) S.onThunder(); }
      }
      if (audio) {
        const now = audio.ctx.currentTime;
        audio.rain.g.gain.setTargetAtTime(paused ? 0 : cur.rain * 0.09, now, 0.3);
        audio.wind.g.gain.setTargetAtTime(paused ? 0 : clamp(cur.wind - 0.35, 0, 1) * 0.1 + cur.sand * 0.05, now, 0.3);
        audio.wind.f.frequency.setTargetAtTime(380 + Math.sin(t * 0.7) * 140 + cur.wind * 120, now, 0.4);
      }
    },
  };
  return S;
}
