// Construye todo el mundo 3D de un circuito: cielo, terreno, asfalto, pianos,
// muros, pórtico de salida, farolas, vallas, edificios, montañas, árboles y
// lluvia. Todo se deriva de la semilla del circuito y del paisaje elegido.
import * as THREE from 'three';
import { Rng } from '../track/rng.js';
import { frameAt, pointAt } from '../track/generator.js';
import { THEME_VISUALS, QUALITY_PRESETS } from './themes.js';
import * as T from './textures.js';

export function skyMaterial(th) {
  const s = th.sky;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(s.top) },
      uHorizon: { value: new THREE.Color(s.horizon) },
      uGlow: { value: new THREE.Color(s.glow) },
      uGround: { value: new THREE.Color(s.ground) },
      uSun: { value: new THREE.Color(s.sunColor) },
      uGlowDir: { value: new THREE.Vector3(...s.glowDir).normalize() },
      uStars: { value: s.stars },
      uSunSize: { value: s.sunSize },
      uTime: { value: 0 },
      uFog: { value: new THREE.Color(th.fog.color) },
      uCloudAmt: { value: s.clouds ?? 0.4 },
      uCloudCol: { value: new THREE.Color(s.cloudColor ?? '#9fb4cc') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz - cameraPosition;
        vec4 p = projectionMatrix * viewMatrix * wp;
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uGlow, uGround, uSun, uGlowDir, uFog, uCloudCol;
      uniform float uStars, uSunSize, uTime, uCloudAmt;
      varying vec3 vDir;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float a = 0.55;
        float s = 0.0;
        for (int i = 0; i < 3; i++) {
          s += a * vnoise(p);
          p = p * 2.07 + vec2(13.0, 7.0);
          a *= 0.5;
        }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.46));
        vec3 gd = normalize(uGlowDir);
        float sd = max(dot(d, gd), 0.0);
        // banda de luz extra pegada al horizonte
        float band = 1.0 - smoothstep(0.0, 0.2, abs(h));
        col += uGlow * band * 0.16;
        col += uGlow * pow(sd, 3.0) * band * 0.42;
        // neblina del horizonte = color del fog (empalma con el terreno)
        float haze = (1.0 - smoothstep(-0.015, 0.13, h)) * 0.9;
        col = mix(col, uFog + uGlow * 0.08 * smoothstep(0.9, 0.0, abs(h - 0.03)), haze);
        col += uGlow * pow(sd, 20.0) * 0.55;
        // nubes procedurales
        float cloud = 0.0;
        if (uCloudAmt > 0.01 && h > 0.012) {
          vec2 cp = d.xz / (h + 0.24);
          float n = fbm(cp * 2.3 + vec2(uTime * 0.004, 0.0));
          float n2 = fbm(cp * 5.1 + vec2(3.7, uTime * 0.007));
          cloud = smoothstep(0.5, 0.86, n * 0.74 + n2 * 0.26) * uCloudAmt * smoothstep(0.012, 0.14, h);
          vec3 ccol = mix(uCloudCol, uGlow, pow(sd, 2.0) * 0.55);
          ccol = mix(ccol, uFog, 0.35);
          col = mix(col, ccol, cloud * 0.88);
        }
        // disco solar / lunar
        float ang = acos(clamp(sd, -1.0, 1.0));
        float disc = 1.0 - smoothstep(uSunSize * 0.82, uSunSize, ang);
        col = mix(col, uSun * 2.6, disc * step(0.001, uSunSize));
        col += uSun * (1.0 - smoothstep(0.0, uSunSize * 3.2, ang)) * 0.45 * step(0.001, uSunSize);
        // estrellas (se tapan con las nubes)
        if (uStars > 0.01 && h > 0.02) {
          vec3 sp = d * 260.0;
          vec3 ip = floor(sp);
          float r = hash(ip);
          float tw = 0.65 + 0.35 * sin(uTime * 1.7 + r * 50.0);
          float star = step(0.9968, r) * tw;
          col += vec3(0.75, 0.85, 1.0) * star * uStars * smoothstep(0.02, 0.25, h) * 1.6 * (1.0 - cloud * 0.85);
        }
        col = mix(col, uGround, smoothstep(0.0, -0.14, h));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function distToTrack(track, x, z) {
  let best = Infinity;
  let bi = 0;
  for (let i = 0; i < track.N; i += 3) {
    const dx = track.x[i] - x;
    const dz = track.z[i] - z;
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      bi = i;
    }
  }
  return { d: Math.sqrt(best), index: bi };
}

function scatter(track, rng, n, { minD, maxD = 900, margin = 40, avoid = null }) {
  const b = track.bounds;
  const out = [];
  for (let k = 0; k < n * 14 && out.length < n; k++) {
    const x = rng.float(b.minX - margin, b.maxX + margin);
    const z = rng.float(b.minZ - margin, b.maxZ + margin);
    const { d } = distToTrack(track, x, z);
    if (d < minD || d > maxD) continue;
    if (avoid && avoid(x, z, d)) continue;
    out.push({ x, z, d });
  }
  return out;
}

function addInstanced(parent, geo, mat, items, { shadow = false } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  items.forEach((it, i) => {
    dummy.position.set(it.x, it.y ?? 0, it.z);
    dummy.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
    dummy.scale.set(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color) mesh.setColorAt(i, col.set(it.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = shadow;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

// ---------- geometría de la pista ------------------------------------------

function ribbonFull(track, latA, latB, y, vScale = 7) {
  const N = track.N;
  const pos = new Float32Array((N + 1) * 6);
  const nor = new Float32Array((N + 1) * 6);
  const uv = new Float32Array((N + 1) * 4);
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const j = i % N;
    const nx = track.nx[j];
    const nz = track.nz[j];
    const x = track.x[j];
    const z = track.z[j];
    const o = i * 6;
    pos[o] = x + nx * latA;
    pos[o + 1] = y;
    pos[o + 2] = z + nz * latA;
    pos[o + 3] = x + nx * latB;
    pos[o + 4] = y;
    pos[o + 5] = z + nz * latB;
    nor[o + 1] = 1;
    nor[o + 4] = 1;
    const uo = i * 4;
    const v = (i * track.ds) / vScale;
    uv[uo] = 0;
    uv[uo + 1] = v;
    uv[uo + 2] = 1;
    uv[uo + 3] = v;
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Cinta vertical (muros): de y0 a y1 en el offset lateral dado. */
function wallRibbon(track, lat, y0, y1, vScale = 9) {
  const N = track.N;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const j = i % N;
    const x = track.x[j] + track.nx[j] * lat;
    const z = track.z[j] + track.nz[j] * lat;
    pos.push(x, y0, z, x, y1, z);
    const u = (i * track.ds) / vScale;
    uv.push(u, 0, u, 1);
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Cinta entre dos distancias s (con forma en el mundo). */
function sRibbon(track, sA, sB, latA, latB, y, { vScale = 4, coords = null } = {}) {
  const step = 2.0;
  const n = Math.max(1, Math.ceil((sB - sA) / step));
  const pos = [];
  const uv = [];
  const col = [];
  const idx = [];
  for (let k = 0; k <= n; k++) {
    const s = sA + ((sB - sA) * k) / n;
    const fr = frameAt(track, s);
    pos.push(fr.x + fr.nx * latA, y, fr.z + fr.nz * latA, fr.x + fr.nx * latB, y, fr.z + fr.nz * latB);
    uv.push(0, (s - sA) / vScale, 1, (s - sA) / vScale);
    if (coords) {
      const c = coords(k);
      col.push(c[0], c[1], c[2], c[0], c[1], c[2]);
    }
    if (k < n) {
      const a = k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (coords) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return geo;
}

function flatMatrix(track, s, lateral, y, latFlip = 1) {
  const p = pointAt(track, s, lateral);
  const X = new THREE.Vector3(p.tx, 0, p.tz);
  const Y = new THREE.Vector3(p.nx * latFlip, 0, p.nz * latFlip);
  const Z = new THREE.Vector3().crossVectors(X, Y);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z);
  m.setPosition(p.x, y, p.z);
  return m;
}

// ---------- piezas del mundo ------------------------------------------------

function addRoad(group, track, th, q, rng) {
  const hw = track.halfWidth;
  // Arcén de gravilla / arena entre la calzada y la valla
  const shMat = new THREE.MeshStandardMaterial({
    color: th.shoulder?.color || '#3a3f45',
    map: T.groundTexture('gravel'),
    roughness: th.shoulder?.roughness ?? 0.95,
    metalness: 0.02,
  });
  for (const side of [-1, 1]) {
    const a = side * (hw - 0.02);
    const b = side * (hw + track.wallMargin + 0.12);
    const sh = new THREE.Mesh(ribbonFull(track, Math.min(a, b), Math.max(a, b), 0.012, 5), shMat);
    sh.receiveShadow = true;
    group.add(sh);
  }
  // Asfalto con textura de grano y mapa de aspereza (manchas pulidas / rugosas)
  const roadMat = new THREE.MeshStandardMaterial({
    color: th.road.color,
    map: T.asphaltTexture(),
    roughnessMap: T.asphaltRoughTexture(),
    roughness: 1.0,
    metalness: th.road.metalness,
    envMapIntensity: th.road.env,
  });
  T.asphaltTexture().repeat.set(1, 1);
  const road = new THREE.Mesh(ribbonFull(track, -hw, hw, 0.02, 7), roadMat);
  road.receiveShadow = true;
  group.add(road);

  // Marcas discontinuas del centro
  const dashMat = new THREE.MeshBasicMaterial({ color: '#d6dde8', side: THREE.DoubleSide });
  group.add(new THREE.Mesh(dashedCenterLine(track), dashMat));

  // Líneas de borde (banda blanca)
  const lineMat = new THREE.MeshStandardMaterial({
    color: '#e6ecf4',
    roughness: 0.42,
    metalness: 0.1,
    emissive: '#a9bdd6',
    emissiveIntensity: 0.38,
  });
  for (const side of [-1, 1]) {
    const a = side * (hw - 0.34);
    const b = side * (hw - 0.08);
    const line = new THREE.Mesh(ribbonFull(track, Math.min(a, b), Math.max(a, b), 0.035, 4), lineMat);
    line.receiveShadow = true;
    group.add(line);
  }

  // Pianos en las curvas (rojo/blanco)
  const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 });
  const red = [0.82, 0.09, 0.07];
  const white = [0.9, 0.9, 0.88];
  for (const c of track.corners) {
    for (const side of [-1, 1]) {
      const sA = c.sStart - 2.5;
      const sB = c.sEnd + 2.5;
      const latIn = side * hw;
      const latOut = side * (hw + 0.95);
      const geo = sRibbon(track, sA, sB, Math.min(latIn, latOut), Math.max(latIn, latOut), 0.06, {
        coords: (k) => (k % 2 === 0 ? red : white),
      });
      const m = new THREE.Mesh(geo, kerbMat);
      m.receiveShadow = true;
      group.add(m);
    }
  }

  // Valla de borde: zócalo con óxido, doble rail metálico y postes
  addBarrier(group, track, th, q, rng);

  // Línea de meta a cuadros
  const finishMat = new THREE.MeshBasicMaterial({ map: T.checkerTexture(14, 2), toneMapped: true, side: THREE.DoubleSide });
  const finish = new THREE.Mesh(sRibbon(track, track.startS - 1.1, track.startS + 1.1, -hw + 0.2, hw - 0.2, 0.04), finishMat);
  group.add(finish);
  // Marcas de parrilla
  const gridMat = new THREE.MeshBasicMaterial({ color: '#cfd8e6', toneMapped: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  for (const slot of track.gridSlots) {
    const p = pointAt(track, slot.s + 1.4, slot.lateral);
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.22), gridMat);
    mark.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    mark.position.set(p.x, 0.04, p.z);
    mark.rotation.y = Math.PI / 2 - p.heading;
    group.add(mark);
  }
  void q;
}

/** Línea central discontinua: una sola malla con todos los tramos. */
function dashedCenterLine(track, { dash = 3.2, gap = 4.8, width = 0.2, y = 0.036 } = {}) {
  const L = track.length;
  const pos = [];
  const idx = [];
  let v = 0;
  const period = dash + gap;
  for (let s = 3; s + dash < L - 3; s += period) {
    const a = pointAt(track, s, 0);
    const b = pointAt(track, s + dash, 0);
    const hw2 = width / 2;
    pos.push(
      a.x - a.nx * hw2, y, a.z - a.nz * hw2,
      a.x + a.nx * hw2, y, a.z + a.nz * hw2,
      b.x - b.nx * hw2, y, b.z - b.nz * hw2,
      b.x + b.nx * hw2, y, b.z + b.nz * hw2,
    );
    idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    v += 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return geo;
}

/** Valla perimetral: zócalo texturizado (óxido, rayas, remaches), doble rail y postes. */
function addBarrier(group, track, th, q, rng) {
  const wallLat = track.halfWidth + track.wallMargin;
  const wallMat = new THREE.MeshStandardMaterial({
    map: T.wallTexture(th),
    roughness: 0.52,
    metalness: 0.34,
    side: THREE.DoubleSide,
    emissive: th.wall.style === 'neon' ? th.wall.stripe : '#000000',
    emissiveIntensity: th.wall.style === 'neon' ? 0.16 : 0,
  });
  const railMat = new THREE.MeshStandardMaterial({
    map: T.railTexture(th),
    roughness: 0.32,
    metalness: 0.74,
    envMapIntensity: 1.2,
    side: THREE.DoubleSide,
  });
  const capMat = new THREE.MeshStandardMaterial({ color: '#1c1f26', roughness: 0.4, metalness: 0.5 });
  for (const side of [-1, 1]) {
    const lat = side * wallLat;
    // zócalo (hormigón / panel con publicidad)
    const plinth = new THREE.Mesh(wallRibbon(track, lat, 0, 0.62, 8.5), wallMat);
    plinth.receiveShadow = true;
    group.add(plinth);
    // doble rail metálico
    for (const [y0, y1] of [[0.68, 0.82], [0.93, 1.1]]) {
      const rail = new THREE.Mesh(wallRibbon(track, lat, y0, y1, 9), railMat);
      rail.receiveShadow = true;
      group.add(rail);
    }
    // remate superior
    const cap = new THREE.Mesh(ribbonFull(track, lat - 0.13, lat + 0.13, 1.12, 4), capMat);
    group.add(cap);
    // línea LED en los temas de neón / costa
    if (th.wall.style === 'neon' || th.id === 'costa') {
      const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(th.wall.stripe).multiplyScalar(2.2), toneMapped: false });
      const led = new THREE.Mesh(ribbonFull(track, lat - 0.07, lat + 0.07, 1.15, 4), ledMat);
      group.add(led);
      // segunda cinta de luz en el zócalo
      const led2 = new THREE.Mesh(ribbonFull(track, lat - side * 0.06 - 0.025, lat - side * 0.06 + 0.025, 0.2, 4), ledMat);
      group.add(led2);
    }
  }
  // Postes (una sola malla instanciada; densidad según calidad)
  const step = q.id === 'low' ? 6.5 : q.id === 'medium' ? 5 : 4;
  const L = track.length;
  const n = Math.max(2, Math.floor(L / step));
  const postMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, metalness: 0.55 });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 1.16, 0.2), postMat, n * 2);
  const dummy = new THREE.Object3D();
  const steel = new THREE.Color('#3a3f48');
  const rust = new THREE.Color(th.wall.rust || '#7a4630');
  const tmpCol = new THREE.Color();
  let pi = 0;
  for (let k = 0; k < n; k++) {
    const s = (k / n) * L;
    for (const side of [-1, 1]) {
      const p = pointAt(track, s, side * (wallLat + 0.05));
      dummy.position.set(p.x, 0.6, p.z);
      dummy.rotation.set(0, Math.PI / 2 - p.heading, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(pi, dummy.matrix);
      if (rng.next() < 0.34) tmpCol.copy(steel).lerp(rust, 0.35 + rng.next() * 0.5);
      else tmpCol.copy(steel);
      posts.setColorAt(pi, tmpCol);
      pi++;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
  posts.frustumCulled = false;
  posts.castShadow = false;
  group.add(posts);
}

function addGantry(group, track, th) {
  const hw = track.halfWidth;
  const p = pointAt(track, track.startS, 0);
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = Math.PI / 2 - p.heading;
  const span = hw + 2.7;
  const metal = new THREE.MeshStandardMaterial({ color: '#20242c', roughness: 0.45, metalness: 0.6 });
  const accent = th.accents[0];
  for (const sx of [-span, span]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 8.2, 0.55), metal);
    pillar.position.set(sx, 4.1, 0);
    g.add(pillar);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.8, 2.0, 0.7), metal);
  beam.position.set(0, 8.0, 0);
  g.add(beam);
  // Pancarta por delante y por detrás
  const tex = T.gantryTexture('ASFALTO', accent);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(span * 2 - 1.2, 1.72), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.15, 1.15, 1.15) }));
  front.position.set(0, 8.0, -0.37);
  front.rotation.y = Math.PI;
  g.add(front);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(span * 2 - 1.2, 1.72), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.15, 1.15, 1.15) }));
  back.position.set(0, 8.0, 0.37);
  g.add(back);
  // Luces de salida
  const lights = [];
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: '#1b1010', toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), mat);
    bulb.position.set((i - 2) * 1.15, 6.62, -0.42);
    g.add(bulb);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.72, 0.3), metal);
    housing.position.set((i - 2) * 1.15, 6.62, -0.3);
    g.add(housing);
    lights.push(mat);
  }
  // Faldón con el nombre del circuito
  const sub = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 0.7), new THREE.MeshBasicMaterial({ map: T.bannerTexture(track.name.toUpperCase().slice(0, 22), accent), color: new THREE.Color(1.1, 1.1, 1.1) }));
  sub.position.set(0, 6.55, -0.36);
  sub.rotation.y = Math.PI;
  g.add(sub);
  group.add(g);
  return {
    setLights(redCount, green) {
      for (let i = 0; i < 5; i++) {
        if (green) lights[i].color.set('#2dff6a').multiplyScalar(3.2);
        else if (i < redCount) lights[i].color.set('#ff2020').multiplyScalar(3.4);
        else lights[i].color.set('#1b1010');
      }
    },
  };
}

function addLamps(group, track, th, q, mats) {
  const hw = track.halfWidth;
  const step = th.lamp.every / Math.max(0.45, q.lamps);
  const h = th.lamp.height;
  const items = [];
  const glows = [];
  const L = track.length;
  const n = Math.floor(L / step);
  for (let k = 0; k < n; k++) {
    const s = (k + 0.35) * (L / n);
    const side = k % 2 === 0 ? 1 : -1;
    const fr = frameAt(track, s);
    const lat = side * (hw + 2.75);
    const bx = fr.x + fr.nx * lat;
    const bz = fr.z + fr.nz * lat;
    const X = new THREE.Vector3(-side * fr.nx, 0, -side * fr.nz);
    const Y = new THREE.Vector3(0, 1, 0);
    const Z = new THREE.Vector3().crossVectors(X, Y);
    const base = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(bx, 0, bz);
    items.push({ base, s, side, hx: bx + X.x * 2.05, hy: h - 0.16, hz: bz + X.z * 2.05 });
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: '#1a1e26', roughness: 0.5, metalness: 0.55 });
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(th.lamp.color).multiplyScalar(th.lamp.glow), toneMapped: false });
  const dummy = new THREE.Object3D();
  void dummy;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.13, h, 6), poleMat, items.length);
  const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 0.08, 0.08), poleMat, items.length);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.66, 0.11, 0.3), headMat, items.length);
  items.forEach((it, i) => {
    poles.setMatrixAt(i, it.base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0)));
    arms.setMatrixAt(i, it.base.clone().multiply(new THREE.Matrix4().makeTranslation(1.1, h - 0.06, 0)));
    heads.setMatrixAt(i, it.base.clone().multiply(new THREE.Matrix4().makeTranslation(2.05, h - 0.15, 0)));
  });
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  poles.frustumCulled = false;
  arms.frustumCulled = false;
  heads.frustumCulled = false;
  group.add(poles, arms, heads);
  poles.castShadow = false;

  // Halos de las farolas (baratos: siempre, también en BAJA)
  if (q.lamps > 0 && items.length) {
    const glowMap = T.glowTexture();
    const haloMat = new THREE.SpriteMaterial({
      map: glowMap,
      color: new THREE.Color(th.lamp.color).multiplyScalar(1.3),
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    for (const it of items) {
      const sp = new THREE.Sprite(haloMat);
      sp.position.set(it.hx, it.hy, it.hz);
      sp.scale.set(4.6, 4.6, 1);
      group.add(sp);
      glows.push(sp);
    }
    // Manchas de luz de las farolas sobre el asfalto (una malla instanciada)
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowMap,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 8), poolMat, items.length);
    const lcol = new THREE.Color(th.lamp.color);
    items.forEach((it, i) => {
      const lat = it.side * (hw - 1.0);
      pools.setMatrixAt(i, flatMatrix(track, it.s, lat, 0.052, it.side));
      pools.setColorAt(i, lcol.clone().multiplyScalar(0.8));
    });
    pools.instanceMatrix.needsUpdate = true;
    if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
    pools.frustumCulled = false;
    pools.renderOrder = 1;
    group.add(pools);

    // Reflejos alargados sobre el asfalto (solo MEDIA / ALTA)
    if (q.reflections >= 0.5) {
      const refl = th.reflections * q.reflections;
      const reflMat = new THREE.MeshBasicMaterial({
        map: T.streakTexture(),
        transparent: true,
        opacity: Math.min(0.85, 0.26 + refl * 0.42),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        toneMapped: false,
      });
      const streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, 10.5), reflMat, items.length);
      items.forEach((it, i) => {
        const latCenter = it.side * (hw + 0.2 - 4.6);
        streaks.setMatrixAt(i, flatMatrix(track, it.s, latCenter, 0.045, it.side));
        streaks.setColorAt(i, lcol.clone());
      });
      streaks.instanceMatrix.needsUpdate = true;
      if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
      streaks.frustumCulled = false;
      streaks.renderOrder = 1;
      group.add(streaks);
    }
  }
  void mats;
}

function addBillboards(group, track, th, rng, q) {
  const hw = track.halfWidth;
  const texts = ['ASFALTO', 'TURBO', 'VÉRTIGO', 'NITRO', 'RACHA', 'PULSO', 'ÓRBITA', 'MAREJADA', 'BRASA', 'CENIT'];
  const count = Math.round(14 * q.props);
  const geo = new THREE.PlaneGeometry(6.8, 1.7);
  const postMat = new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.5, metalness: 0.5 });
  const postGeo = new THREE.BoxGeometry(0.12, 1.6, 0.12);
  const L = track.length;
  for (let k = 0; k < count; k++) {
    const s = ((k + 0.5) / count) * L + rng.float(-12, 12);
    const dStart = Math.min(Math.abs(s - track.startS), L - Math.abs(s - track.startS));
    if (dStart < 22) continue;
    const side = k % 2 === 0 ? 1 : -1;
    const fr = frameAt(track, s);
    const lat = side * (hw + track.wallMargin + 2.9);
    const x = fr.x + fr.nx * lat;
    const z = fr.z + fr.nz * lat;
    const text = texts[(k + Math.floor(rng.next() * texts.length)) % texts.length];
    const accent = th.accents[k % th.accents.length];
    const mat = new THREE.MeshBasicMaterial({ map: T.bannerTexture(text, accent), color: new THREE.Color(1.05, 1.05, 1.05) });
    const board = new THREE.Mesh(geo, mat);
    board.position.set(x, 2.35, z);
    const tp = pointAt(track, s - 26, 0);
    board.lookAt(tp.x, 2.35, tp.z);
    group.add(board);
    for (const off of [-2.2, 2.2]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(x + fr.tx * off, 0.8, z + fr.tz * off);
      group.add(post);
    }
  }
  void hw;
}

function addGrandstand(group, track, th, sCenter, length, side) {
  const hw = track.halfWidth;
  const p = pointAt(track, sCenter, 0);
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = Math.PI / 2 - p.heading; // +Z local = hacia delante en pista
  const latCenter = side * (hw + track.wallMargin + 5.4 + 3.7);
  const lx = -latCenter; // +X local = derecha = -lateral
  const bodyMat = new THREE.MeshStandardMaterial({ color: th.id === 'desierto' ? '#7a4a33' : '#1b1f29', roughness: 0.7, metalness: 0.2 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(7.4, 6.8, length), bodyMat);
  base.position.set(lx, 3.4, 0);
  g.add(base);
  const roofMat = new THREE.MeshStandardMaterial({ color: '#232833', roughness: 0.5, metalness: 0.4 });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.28, length + 1.4), roofMat);
  roof.position.set(lx - side * 0.5, 7.5, 0);
  g.add(roof);
  const edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(th.accents[0]).multiplyScalar(2.0), toneMapped: false });
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, length + 1.4), edgeMat);
  edge.position.set(lx - side * 3.9, 7.5, 0);
  g.add(edge);
  // Graderío iluminado mirando a la pista
  const front = new THREE.Mesh(new THREE.PlaneGeometry(length - 0.8, 5.9), new THREE.MeshBasicMaterial({ map: T.crowdTexture(th.id), color: new THREE.Color(th.id === 'desierto' ? 0.95 : 1.2, th.id === 'desierto' ? 0.9 : 1.2, th.id === 'desierto' ? 0.85 : 1.2) }));
  front.position.set(lx + side * 3.72, 3.35, 0);
  front.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
  g.add(front);
  group.add(g);
}

// ---------- decoración por paisaje -----------------------------------------

function addMountains(group, track, th, rng, q) {
  const b = track.bounds;
  const cx = b.cx;
  const cz = b.cz;
  const R = Math.max(b.width, b.depth) * 0.5;
  const peakMat = new THREE.MeshStandardMaterial({ color: '#3d5068', roughness: 0.95, metalness: 0.0, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: '#e6eef8', roughness: 0.85, metalness: 0.0, emissive: '#5a6f95', emissiveIntensity: 0.25, flatShading: true });
  const count = Math.round(16 * Math.min(1.2, q.props + 0.2));
  if (th.id === 'montana') {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + rng.float(-0.12, 0.12);
      const dist = R + rng.float(270, 420);
      const H = rng.float(150, 330);
      const rad = rng.float(95, 175);
      const x = cx + Math.cos(ang) * dist;
      const z = cz + Math.sin(ang) * dist;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(rad, H, 7, 1), peakMat);
      peak.position.set(x, H / 2 - 1, z);
      peak.rotation.y = rng.float(0, 3);
      group.add(peak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.38, H * 0.34, 7, 1), snowMat);
      cap.position.set(x, H - H * 0.17 + 0.6, z);
      cap.rotation.y = peak.rotation.y;
      group.add(cap);
    }
    // colinas medias cubiertas de bosque
    const hillMat = new THREE.MeshStandardMaterial({ color: '#1b3038', roughness: 1, flatShading: true });
    for (let i = 0; i < 10; i++) {
      const ang = rng.float(0, Math.PI * 2);
      const dist = R + rng.float(120, 240);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(rng.float(70, 120), 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
      hill.position.set(cx + Math.cos(ang) * dist, -6, cz + Math.sin(ang) * dist);
      hill.scale.y = rng.float(0.35, 0.6);
      group.add(hill);
    }
  } else if (th.id === 'desierto') {
    const mesaMat = new THREE.MeshStandardMaterial({ color: '#9a4630', roughness: 1, flatShading: true });
    const mesaTop = new THREE.MeshStandardMaterial({ color: '#b65a3c', roughness: 1, flatShading: true });
    const farMat = new THREE.MeshStandardMaterial({ color: '#7c4a63', roughness: 1, flatShading: true });
    // mesas cercanas
    for (let i = 0; i < 12; i++) {
      const ang = rng.float(0, Math.PI * 2);
      const dist = R + rng.float(70, 230);
      const x = cx + Math.cos(ang) * dist;
      const z = cz + Math.sin(ang) * dist;
      const d = distToTrack(track, x, z).d;
      if (d < 70) continue;
      const rad = rng.float(22, 48);
      const H = rng.float(26, 62);
      const mesa = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.72, rad, H, 7, 1), mesaMat);
      mesa.position.set(x, H / 2 - 0.5, z);
      mesa.rotation.y = rng.float(0, 3);
      group.add(mesa);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.5, rad * 0.72, H * 0.22, 7, 1), mesaTop);
      top.position.set(x, H + H * 0.11 - 0.6, z);
      top.rotation.y = mesa.rotation.y;
      group.add(top);
    }
    // sierra lejana
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + rng.float(-0.1, 0.1);
      const dist = R + rng.float(380, 520);
      const H = rng.float(80, 170);
      const rad = rng.float(110, 190);
      const m = new THREE.Mesh(new THREE.ConeGeometry(rad, H, 6, 1), farMat);
      m.position.set(cx + Math.cos(ang) * dist, H / 2 - 2, cz + Math.sin(ang) * dist);
      m.rotation.y = rng.float(0, 2);
      group.add(m);
    }
  } else if (th.id === 'costa') {
    const isleMat = new THREE.MeshStandardMaterial({ color: '#122740', roughness: 1, flatShading: true });
    for (let i = 0; i < 7; i++) {
      const ang = rng.float(0, Math.PI * 2);
      const dist = R + rng.float(330, 500);
      const H = rng.float(26, 66);
      const rad = rng.float(70, 140);
      const m = new THREE.Mesh(new THREE.ConeGeometry(rad, H, 7, 1), isleMat);
      m.position.set(cx + Math.cos(ang) * dist, H / 2 - 2, cz + Math.sin(ang) * dist);
      m.scale.y = 0.75;
      group.add(m);
    }
  }
}

function addPines(group, track, rng, q) {
  const pts = scatter(track, rng, Math.round(190 * q.props), { minD: track.wallOffset + 4.2, margin: 55 });
  const trunks = [];
  const cones = [[], [], []];
  const greens = ['#173a2c', '#1f4634', '#14322a', '#23503c'];
  for (const p of pts) {
    const s = rng.float(0.8, 1.6);
    const c = greens[Math.floor(rng.next() * greens.length)];
    trunks.push({ x: p.x, y: 0.8 * s, z: p.z, sx: s, sy: s, sz: s, color: '#2a2018' });
    cones[0].push({ x: p.x, y: 2.9 * s, z: p.z, s, color: c });
    cones[1].push({ x: p.x, y: 4.75 * s, z: p.z, s, color: c });
    cones[2].push({ x: p.x, y: 6.4 * s, z: p.z, s, color: c });
  }
  addInstanced(group, new THREE.CylinderGeometry(0.16, 0.24, 1.6, 5), new THREE.MeshStandardMaterial({ roughness: 0.9 }), trunks);
  const coneGeo = new THREE.ConeGeometry(1.65, 3.0, 7);
  const coneMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  addInstanced(group, coneGeo, coneMat, cones[0]);
  addInstanced(group, new THREE.ConeGeometry(1.28, 2.7, 7), coneMat, cones[1]);
  addInstanced(group, new THREE.ConeGeometry(0.9, 2.4, 7), coneMat, cones[2]);
}

function addPalms(group, track, rng, q) {
  const b = track.bounds;
  const pts = [];
  // Palmeras concentradas cerca del paseo marítimo
  for (let k = 0; k < 900 && pts.length < Math.round(52 * q.props); k++) {
    const x = rng.float(b.minX - 30, b.maxX + 30);
    const z = rng.float(b.minZ - 30, b.maxZ + 30);
    const { d } = distToTrack(track, x, z);
    if (d < track.wallOffset + 3.6 || d > 26) continue;
    pts.push({ x, z });
  }
  const trunks = [];
  const frondsA = [];
  const frondsB = [];
  for (const p of pts) {
    const s = rng.float(0.85, 1.35);
    const lean = rng.float(-0.12, 0.12);
    trunks.push({ x: p.x, y: 2.9 * s, z: p.z, rz: lean, rx: rng.float(-0.08, 0.08), sx: s, sy: s, sz: s });
    const crown = 6.0 * s;
    for (let j = 0; j < 2; j++) {
      frondsA.push({ x: p.x + (j === 0 ? 1.3 : -1.3) * s, y: crown, z: p.z, ry: 0, rz: j === 0 ? -1.05 : 1.05, rx: 0.12, s: 1.5 * s });
      frondsB.push({ x: p.x, y: crown, z: p.z + (j === 0 ? 1.3 : -1.3) * s, ry: Math.PI / 2, rz: j === 0 ? -1.05 : 1.05, rx: 0.12, s: 1.5 * s });
    }
  }
  addInstanced(group, new THREE.CylinderGeometry(0.12, 0.2, 5.8, 6), new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.9 }), trunks);
  const frondMat = new THREE.MeshStandardMaterial({
    map: T.palmFrondTexture(),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.85,
    color: '#4f8a5a',
    emissive: '#0c2416',
    emissiveIntensity: 0.5,
  });
  const plane = new THREE.PlaneGeometry(2.6, 3.2);
  addInstanced(group, plane, frondMat, frondsA);
  addInstanced(group, plane, frondMat, frondsB);
}

function addDesertProps(group, track, th, rng, q) {
  const b = track.bounds;
  // Cactus
  const cacti = scatter(track, rng, Math.round(64 * q.props), { minD: track.wallOffset + 4, maxD: 110, margin: 30 });
  const bodies = [];
  const arms = [];
  const arm2 = [];
  for (const p of cacti) {
    const s = rng.float(0.7, 1.4);
    const ry = rng.float(0, 3);
    bodies.push({ x: p.x, y: 1.7 * s, z: p.z, s, ry, color: '#3f6b45' });
    arms.push({ x: p.x + Math.cos(ry) * 0.5 * s, y: 1.45 * s, z: p.z - Math.sin(ry) * 0.5 * s, s: 0.62 * s, ry });
    arm2.push({ x: p.x - Math.cos(ry) * 0.55 * s, y: 1.95 * s, z: p.z + Math.sin(ry) * 0.55 * s, s: 0.55 * s, ry });
  }
  const cactusMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  addInstanced(group, new THREE.CylinderGeometry(0.26, 0.32, 3.4, 7), cactusMat, bodies);
  addInstanced(group, new THREE.CylinderGeometry(0.17, 0.2, 1.7, 6), cactusMat, arms);
  addInstanced(group, new THREE.CylinderGeometry(0.15, 0.18, 1.5, 6), cactusMat, arm2);

  // Rocas y arbustos
  const rocks = scatter(track, rng, Math.round(70 * q.props), { minD: track.wallOffset + 3.5, maxD: 140, margin: 30 });
  const rockItems = rocks.map((p) => {
    const s = rng.float(0.4, 1.5);
    return { x: p.x, y: 0.25 * s, z: p.z, s: [s * rng.float(0.8, 1.6), s * rng.float(0.5, 0.9), s * rng.float(0.8, 1.5)], ry: rng.float(0, 3), rx: rng.float(-0.3, 0.3), color: rng.pick(['#8a4a36', '#a0583f', '#6e3a2e', '#b06a4a']) };
  });
  addInstanced(group, new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), rockItems);
  const bushes = scatter(track, rng, Math.round(90 * q.props), { minD: track.wallOffset + 2.5, maxD: 130, margin: 30 });
  const bushItems = bushes.map((p) => ({ x: p.x, y: 0.35, z: p.z, s: [1, 0.6, 1], sx: rng.float(0.8, 1.6), sy: rng.float(0.5, 1.0), sz: rng.float(0.8, 1.6), ry: rng.float(0, 3), color: rng.pick(['#6d7a3d', '#8a7d45', '#55643a', '#9b8552']) }));
  addInstanced(group, new THREE.ConeGeometry(0.75, 1.1, 6), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), bushItems);

  // Cartel de motel cerca de la recta principal
  const side = -1;
  const s = track.startS - 34;
  const lat = side * (track.halfWidth + track.wallMargin + 7.5);
  const p = pointAt(track, s, lat);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 6.6), new THREE.MeshBasicMaterial({ map: T.dinerSignTexture('MOTEL\nASFALTO', '#ffb347'), color: new THREE.Color(1.3, 1.3, 1.3), side: THREE.DoubleSide }));
  sign.position.set(p.x, 7.4, p.z);
  const tp = pointAt(track, s - 30, 0);
  sign.lookAt(tp.x, 7.4, tp.z);
  group.add(sign);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 6.2, 6), new THREE.MeshStandardMaterial({ color: '#2a1f1c', roughness: 0.7 }));
  pole.position.set(p.x, 3.1, p.z);
  group.add(pole);
  const shack = new THREE.Mesh(new THREE.BoxGeometry(11, 4.2, 7), new THREE.MeshStandardMaterial({ color: '#8a5640', roughness: 0.9 }));
  const sp = pointAt(track, s + 9, lat + side * 7.5);
  shack.position.set(sp.x, 2.1, sp.z);
  shack.rotation.y = Math.PI / 2 - sp.heading;
  group.add(shack);
  const shackRoof = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 8), new THREE.MeshStandardMaterial({ color: '#5c3a2c', roughness: 0.9 }));
  shackRoof.position.set(sp.x, 4.3, sp.z);
  shackRoof.rotation.y = shack.rotation.y;
  group.add(shackRoof);
  void b;
  void th;
}

function addCity(group, track, th, rng, q, { count, lowMax, highMax, signChance, words }) {
  const b = track.bounds;
  const placed = [];
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const palettes =
    th.id === 'costa'
      ? [
          ['#ffd28a', '#ffe9c4', '#ffb86b', '#9ad8ff'],
          ['#ffffff', '#ffe7b0', '#bfe6ff', '#ffc46b'],
          ['#ffe9c4', '#ffb86b', '#7fd8ff'],
        ]
      : [
          ['#ff3fa4', '#27e6ff', '#ffd23f', '#ff8a3d', '#b48cff', '#ffffff'],
          ['#27e6ff', '#ff3fa4', '#ffffff', '#ffd23f'],
          ['#ffffff', '#9a6bff', '#27e6ff', '#ff6b3d'],
        ];
  const sideMats = palettes.map((pal, i) => {
    const tex = T.windowsTexture(`asfalto-${th.id}-${i}`, pal, th.id === 'costa' ? 0.42 : 0.5);
    tex.repeat.set(2, 4);
    return new THREE.MeshStandardMaterial({
      color: '#0d0f18',
      roughness: 0.5,
      metalness: 0.35,
      emissive: '#ffffff',
      emissiveMap: tex,
      emissiveIntensity: th.id === 'costa' ? 1.25 : 1.7,
      envMapIntensity: 0.7,
    });
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#0a0c12', roughness: 0.8, metalness: 0.2 });
  const mats = sideMats.map((m) => [m, m, roofMat, roofMat, m, m]);
  const stripMats = th.accents.map((a) => new THREE.MeshBasicMaterial({ color: new THREE.Color(a).multiplyScalar(2.0), toneMapped: false }));
  const target = Math.round(count * q.props);
  let k = 0;
  for (let attempt = 0; attempt < target * 12 && placed.length < target; attempt++) {
    const x = rng.float(b.minX - 95, b.maxX + 95);
    const z = rng.float(b.minZ - 95, b.maxZ + 95);
    const { d, index } = distToTrack(track, x, z);
    const w = rng.float(14, 26);
    const dp = rng.float(13, 24);
    const r = Math.hypot(w, dp) / 2;
    if (d < track.wallOffset + 6 + r + (d < 60 ? 6 : 0)) continue;
    let overlap = false;
    for (const pl of placed) {
      if (Math.hypot(pl.x - x, pl.z - z) < pl.r + r + 3) {
        overlap = true;
        break;
      }
    }
    if (overlap) continue;
    const tall = d > 62 && rng.chance(0.72);
    const h = tall ? rng.float(lowMax * 0.7, highMax) : rng.float(7, lowMax);
    const mesh = new THREE.Mesh(boxGeo, mats[k % mats.length]);
    mesh.position.set(x, h / 2 - 0.1, z);
    mesh.scale.set(w, h, dp);
    mesh.rotation.y = rng.chance(0.55) ? Math.round(rng.float(0, 1)) * (Math.PI / 2) : rng.float(-0.25, 0.25);
    mesh.castShadow = false;
    group.add(mesh);
    // Detalle de neón en la fachada / azotea
    if (rng.chance(0.55) && k < stripMats.length * 30) {
      const accentIdx = k % stripMats.length;
      const band = new THREE.Mesh(boxGeo, stripMats[accentIdx]);
      const bandH = rng.chance(0.5) ? 0.5 : 0.22;
      band.position.set(x, h * rng.float(0.72, 0.95), z);
      band.scale.set(w + 0.25, bandH, dp + 0.25);
      group.add(band);
    }
    // Rótulo luminoso mirando hacia la pista
    if (d < 128 && rng.chance(signChance)) {
      const tx = track.x[index];
      const tz = track.z[index];
      const dir = new THREE.Vector3(tx - x, 0, tz - z).normalize();
      const accent = th.accents[k % th.accents.length];
      const word = words[k % words.length];
      const vertical = h > 24 && rng.chance(0.55);
      const sw = vertical ? 2.6 : 8.2;
      const sh = vertical ? 9.0 : 2.55;
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(sw, sh),
        new THREE.MeshBasicMaterial({ map: T.neonSignTexture(word, accent, { vertical, bg: 'rgba(5,5,12,0.86)' }), color: new THREE.Color(1.55, 1.55, 1.55), side: THREE.DoubleSide, toneMapped: false }),
      );
      const distFace = (Math.abs(dir.x) * w + Math.abs(dir.z) * dp) / 2 + 0.25;
      sign.position.set(x + dir.x * distFace, Math.min(h - 1.6, vertical ? h - 5.2 : 5.6), z + dir.z * distFace);
      sign.lookAt(sign.position.x + dir.x, sign.position.y, sign.position.z + dir.z);
      group.add(sign);
    }
    placed.push({ x, z, r });
    k++;
  }
}

// ---------- lluvia ----------------------------------------------------------

function addRain(th, q) {
  if (!(th.rain && q.rain)) return null;
  const count = q.id === 'high' ? 1100 : 700;
  const pos = new Float32Array(count * 2 * 3);
  const seed = new Float32Array(count * 2 * 3);
  const end = new Float32Array(count * 2);
  const rng = new Rng('lluvia-asfalto');
  for (let i = 0; i < count; i++) {
    const x = rng.float(-26, 26);
    const y = rng.float(0, 24);
    const z = rng.float(-26, 26);
    for (let v = 0; v < 2; v++) {
      const o = (i * 2 + v) * 3;
      pos[o] = x;
      pos[o + 1] = y;
      pos[o + 2] = z;
      seed[o] = x;
      seed[o + 1] = y;
      seed[o + 2] = z;
      end[i * 2 + v] = v;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color('#b7c8ff') },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform vec3 uCam;
      varying float vAlpha;
      void main() {
        float y = mod(aSeed.y - uTime * 21.0, 24.0);
        vec3 p = vec3(aSeed.x, y, aSeed.z);
        p.x += uCam.x + y * 0.06 * 0.0 + (24.0 - y) * 0.035;
        p.z += uCam.z;
        p.y += -0.5;
        p += vec3(0.0, 0.75, 0.0) * aEnd;
        p.x -= 0.09 * aEnd;
        vAlpha = 0.5 * (1.0 - aEnd * 0.55);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(uColor, vAlpha);
      }
    `,
  });
  const mesh = new THREE.LineSegments(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

// ---------- construcción principal -----------------------------------------

export function buildWorld({ track, landscape, seed, quality = 'medium' }) {
  const th = THEME_VISUALS[landscape] || THEME_VISUALS.costa;
  const q = QUALITY_PRESETS[quality] || QUALITY_PRESETS.medium;
  const rng = new Rng(`${seed}:${landscape}:world:v7`);
  const group = new THREE.Group();
  const hw = track.halfWidth;
  const b = track.bounds;

  // Cielo
  const skyMat = skyMaterial(th);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  group.add(sky);

  // Terreno base con textura de hierba / arena / cemento
  const groundMat = new THREE.MeshStandardMaterial({
    color: th.ground.color,
    map: T.groundTexture(th.groundType === 'desert' ? 'desert' : th.groundType === 'city' ? 'city' : 'grass'),
    roughness: th.ground.roughness,
    metalness: th.ground.metalness,
    envMapIntensity: 0.38,
  });
  let water = null;
  if (th.groundType === 'coast') {
    // Isla con el circuito dentro y mar alrededor
    const landR = Math.max(b.width, b.depth) * 0.5 + 135;
    const land = new THREE.Mesh(new THREE.CircleGeometry(landR, 72), groundMat);
    land.rotation.x = -Math.PI / 2;
    land.position.set(b.cx, -0.04, b.cz);
    land.receiveShadow = true;
    group.add(land);
    // Playa
    const beach = new THREE.Mesh(new THREE.RingGeometry(landR - 16, landR, 72), new THREE.MeshStandardMaterial({ color: '#b09a78', map: T.groundTexture('desert'), roughness: 0.95 }));
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(b.cx, -0.03, b.cz);
    group.add(beach);
    const seaMat = new THREE.MeshStandardMaterial({ color: '#0a2238', roughness: 0.12, metalness: 0.85, envMapIntensity: 1.9 });
    water = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), seaMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(b.cx, -0.5, b.cz);
    group.add(water);
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(b.cx, -0.04, b.cz);
    ground.receiveShadow = true;
    group.add(ground);
  }

  addRoad(group, track, th, q, rng);

  // Gran pórtico de salida (luces)
  const gantry = addGantry(group, track, th);
  gantry.setLights(0, false);

  // Gradas junto a la recta principal
  const mainMid = Math.max(70, track.mainStraightLen * 0.5);
  addGrandstand(group, track, th, Math.min(track.mainStraightLen - 46, mainMid - 26), Math.min(42, track.mainStraightLen * 0.34), 1);
  if (q.props > 0.6 && track.mainStraightLen > 150) {
    addGrandstand(group, track, th, mainMid + 34, Math.min(38, track.mainStraightLen * 0.3), -1);
  }

  addLamps(group, track, th, q);
  addBillboards(group, track, th, rng, q);
  addMountains(group, track, th, rng, q);

  // Decoración específica
  if (th.id === 'montana') {
    addPines(group, track, rng, q);
  } else if (th.id === 'costa') {
    addPalms(group, track, rng, q);
    addCity(group, track, th, rng, q, {
      count: 26,
      lowMax: 16,
      highMax: 46,
      signChance: 0.3,
      words: ['HOTEL', 'CLUB', 'MAR', 'SOL', 'BAR', 'SURF'],
    });
  } else if (th.id === 'desierto') {
    addDesertProps(group, track, th, rng, q);
  } else if (th.id === 'neon') {
    addCity(group, track, th, rng, q, {
      count: 56,
      lowMax: 17,
      highMax: 78,
      signChance: 0.62,
      words: ['ASFALTO', 'NEÓN', 'TURBO', '24H', 'RACE', 'MOTEL', 'CLUB', 'NITRO', 'RADIO', 'KARAOKE'],
    });
  }

  // Lluvia
  const rain = addRain(th, q);
  if (rain) group.add(rain);

  return {
    group,
    theme: th,
    sky,
    skyMat,
    water,
    rain,
    gantry,
    setStartLights(red, green) {
      gantry.setLights(red, green);
    },
    update(dt, time, camera) {
      skyMat.uniforms.uTime.value = time;
      sky.position.copy(camera.position);
      if (rain) {
        rain.material.uniforms.uTime.value = time;
        rain.material.uniforms.uCam.value.copy(camera.position);
      }
      if (water) {
        // leve respiración del nivel del mar
        water.position.y = -0.5 + Math.sin(time * 0.6) * 0.03;
      }
    },
  };
}
