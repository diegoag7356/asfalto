// Modelo de coche procedural (hacia +Z local) con materiales PBR.
import * as THREE from 'three';
import { glowTexture, streakTexture, shadowTexture } from './textures.js';

let G = null;
function geoms() {
  if (G) return G;
  const body = sideProfile(
    [
      [-2.12, 0.2],
      [-2.14, 0.62],
      [-2.05, 0.8],
      [-1.5, 0.84],
      [-0.95, 0.86],
      [-0.6, 1.08],
      [-0.08, 1.14],
      [0.46, 1.1],
      [0.98, 0.85],
      [1.62, 0.74],
      [2.06, 0.58],
      [2.14, 0.38],
      [2.08, 0.2],
      [1.3, 0.15],
      [-1.25, 0.15],
    ],
    1.72,
    0.06,
  );
  const canopy = sideProfile(
    [
      [-0.98, 0.86],
      [-0.62, 1.1],
      [-0.1, 1.2],
      [0.46, 1.14],
      [1.0, 0.84],
    ],
    1.42,
    0.04,
  );
  const tire = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 20);
  tire.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.215, 0.215, 0.3, 12);
  rim.rotateZ(Math.PI / 2);
  const under = new THREE.PlaneGeometry(3.6, 6.2);
  under.rotateX(-Math.PI / 2);
  const pool = new THREE.PlaneGeometry(5.2, 13);
  pool.rotateX(-Math.PI / 2);
  const shadow = new THREE.PlaneGeometry(3.4, 6.5);
  shadow.rotateX(-Math.PI / 2);
  const mirrorGeo = new THREE.BoxGeometry(0.22, 0.09, 0.16);
  const scoopGeo = new THREE.BoxGeometry(0.5, 0.1, 0.62);
  const endplateGeo = new THREE.BoxGeometry(0.045, 0.17, 0.4);
  const grilleGeo = new THREE.BoxGeometry(1.05, 0.11, 0.05);
  const diffGeo = new THREE.BoxGeometry(1.5, 0.08, 0.26);
  G = { body, canopy, tire, rim, under, pool, shadow, mirrorGeo, scoopGeo, endplateGeo, grilleGeo, diffGeo };
  return G;
}

function sideProfile(points, width, bevel) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // X del perfil -> +Z (adelante), Z de extrusión -> X (ancho)
  geo.rotateY(-Math.PI / 2);
  geo.translate((width - bevel * 2) / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

const matCache = new Map();
function paint(color) {
  const key = `paint-${color}`;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, metalness: 0.72, roughness: 0.26, envMapIntensity: 1.25 }));
  }
  return matCache.get(key);
}
const glassMat = () => {
  if (!matCache.has('glass')) {
    matCache.set('glass', new THREE.MeshStandardMaterial({ color: '#070b12', metalness: 0.92, roughness: 0.06, envMapIntensity: 1.8 }));
  }
  return matCache.get('glass');
};
const carbonMat = () => {
  if (!matCache.has('carbon')) {
    matCache.set('carbon', new THREE.MeshStandardMaterial({ color: '#0b0c10', metalness: 0.5, roughness: 0.42 }));
  }
  return matCache.get('carbon');
};
const tireMat = () => {
  if (!matCache.has('tire')) {
    matCache.set('tire', new THREE.MeshStandardMaterial({ color: '#0a0a0c', metalness: 0.05, roughness: 0.92 }));
  }
  return matCache.get('tire');
};
const rimMat = () => {
  if (!matCache.has('rim')) {
    matCache.set('rim', new THREE.MeshStandardMaterial({ color: '#c9ced8', metalness: 0.95, roughness: 0.22, envMapIntensity: 1.4 }));
  }
  return matCache.get('rim');
};
const shadowMat = () => {
  if (!matCache.has('shadow')) {
    matCache.set('shadow', new THREE.MeshBasicMaterial({ map: shadowTexture(), color: '#000000', transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }));
  }
  return matCache.get('shadow');
};

function additive(map, color, opacity = 1) {
  return new THREE.SpriteMaterial({
    map,
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

/**
 * Crea la malla de un coche.
 * @param {string} colorHex
 * @param {{ quality?: string, isLocal?: boolean }} opts
 */
export function createCarMesh(colorHex, { quality = 'medium', isLocal = false } = {}) {
  const g = geoms();
  const root = new THREE.Group();
  const body = new THREE.Group(); // recibe balanceo y cabeceo
  root.add(body);
  const col = new THREE.Color(colorHex);

  // Sombra blanda pegada al suelo (siempre; en BAJA no hay sombras dinámicas)
  const shadow = new THREE.Mesh(g.shadow, shadowMat());
  shadow.position.y = 0.04;
  shadow.renderOrder = 1;
  root.add(shadow);

  const chassis = new THREE.Mesh(g.body, paint(colorHex));
  chassis.castShadow = quality !== 'low';
  body.add(chassis);

  const canopy = new THREE.Mesh(g.canopy, glassMat());
  body.add(canopy);

  // Retrovisores, toma de aire del techo, rejilla y difusor: más silueta
  for (const sx of [-0.94, 0.94]) {
    const mirror = new THREE.Mesh(g.mirrorGeo, carbonMat());
    mirror.position.set(sx, 0.9, 0.62);
    body.add(mirror);
  }
  const scoop = new THREE.Mesh(g.scoopGeo, carbonMat());
  scoop.position.set(0, 1.17, -0.35);
  body.add(scoop);
  const grille = new THREE.Mesh(g.grilleGeo, carbonMat());
  grille.position.set(0, 0.5, 2.12);
  body.add(grille);
  const diff = new THREE.Mesh(g.diffGeo, carbonMat());
  diff.position.set(0, 0.24, -2.1);
  body.add(diff);

  // Alerón y splitter
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.055, 0.36), carbonMat());
  wing.position.set(0, 1.04, -1.96);
  wing.castShadow = quality !== 'low';
  body.add(wing);
  for (const sx of [-0.6, 0.6]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.12), carbonMat());
    post.position.set(sx, 0.93, -1.9);
    body.add(post);
  }
  for (const sx of [-0.84, 0.84]) {
    const ep = new THREE.Mesh(g.endplateGeo, carbonMat());
    ep.position.set(sx, 1.04, -1.96);
    body.add(ep);
  }
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.06, 0.34), carbonMat());
  splitter.position.set(0, 0.16, 2.0);
  body.add(splitter);
  // Faldones laterales
  for (const sx of [-0.9, 0.9]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 2.1), carbonMat());
    skirt.position.set(sx, 0.2, -0.05);
    body.add(skirt);
  }

  // Faros y pilotos
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6e0').multiplyScalar(3.2), toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1a1a').multiplyScalar(1.6), toneMapped: false });
  for (const sx of [-0.54, 0.54]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.09, 0.07), headMat);
    hl.position.set(sx, 0.62, 2.1);
    body.add(hl);
    const sp = new THREE.Sprite(additive(glowTexture(), '#fff1cf', 0.82));
    sp.scale.set(1.65, 1.65, 1);
    sp.position.set(sx, 0.62, 2.2);
    body.add(sp);
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.075, 0.05), tailMat);
  tail.position.set(0, 0.74, -2.16);
  body.add(tail);
  const tailGlowMat = additive(glowTexture(), '#ff2020', 0.55);
  const tailGlow = new THREE.Sprite(tailGlowMat);
  tailGlow.scale.set(2.4, 1.0, 1);
  tailGlow.position.set(0, 0.76, -2.3);
  body.add(tailGlow);

  // Ruedas
  const wheels = [];
  const wheelPos = [
    [-0.84, 0.35, 1.36, true],
    [0.84, 0.35, 1.36, true],
    [-0.84, 0.35, -1.34, false],
    [0.84, 0.35, -1.34, false],
  ];
  for (const [x, y, z, front] of wheelPos) {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    const tire = new THREE.Mesh(g.tire, tireMat());
    tire.castShadow = quality !== 'low';
    const rim = new THREE.Mesh(g.rim, rimMat());
    wg.add(tire, rim);
    body.add(wg);
    wheels.push({ group: wg, spin: tire, rim, front, side: Math.sign(x) });
  }

  // Neón bajo el coche
  let underglow = null;
  if (quality !== 'low') {
    // OJO: va sobre un Mesh, así que necesita MeshBasicMaterial (no SpriteMaterial)
    const mat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: col.clone().lerp(new THREE.Color('#ffffff'), 0.15),
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    underglow = new THREE.Mesh(g.under, mat);
    underglow.position.y = 0.06;
    underglow.renderOrder = 2;
    root.add(underglow);
  }

  // Chorro de luz de los faros sobre el asfalto (coche local; también en BAJA)
  let pool = null;
  if (isLocal) {
    const mat = new THREE.MeshBasicMaterial({
      map: streakTexture(),
      color: '#fff2d8',
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    pool = new THREE.Mesh(g.pool, mat);
    pool.position.set(0, 0.055, 7.4);
    pool.rotation.y = Math.PI; // el degradado nace junto al coche
    pool.renderOrder = 2;
    root.add(pool);
  }

  return {
    root,
    body,
    wheels,
    tailMat,
    headMat,
    underglow,
    pool,
    color: col,
    brake: 0,
    roll: 0,
    pitch: 0,
  };
}

/**
 * Actualiza la pose visual a partir del estado físico.
 * @param {object} mesh
 * @param {{x:number,z:number,heading:number,steer:number,speed:number,slide?:number,brake?:number,throttle?:number}} st
 * @param {number} dt
 */
export function updateCarMesh(mesh, st, dt) {
  mesh.root.position.set(st.x, 0, st.z);
  mesh.root.rotation.y = Math.PI / 2 - st.heading;
  const speed = st.speed ?? 0;
  // Balanceo de la carrocería (inercia visual): se inclina hacia fuera en curva
  const targetRoll = THREE.MathUtils.clamp(st.steer * Math.min(speed, 40) * 0.008, -0.09, 0.09);
  const targetPitch = THREE.MathUtils.clamp((st.brake ?? 0) * 0.035 - (st.throttle ?? 0) * 0.022 * Math.min(1, speed / 12), -0.03, 0.05);
  mesh.roll += (targetRoll - mesh.roll) * Math.min(1, dt * 7);
  mesh.pitch += (targetPitch - mesh.pitch) * Math.min(1, dt * 7);
  mesh.body.rotation.z = mesh.roll;
  mesh.body.rotation.x = mesh.pitch;
  mesh.body.position.y = Math.sin(st.x * 0.35 + st.z * 0.5) * 0.006;
  // Ruedas: giro y dirección
  for (const w of mesh.wheels) {
    w.spin.rotation.x += (speed / 0.35) * dt * (st.spinDir ?? 1);
    w.rim.rotation.x = w.spin.rotation.x;
    if (w.front) w.group.rotation.y = THREE.MathUtils.clamp(st.steer ?? 0, -0.55, 0.55);
  }
  // Luz de freno
  const braking = st.brake ?? 0;
  mesh.brake += (braking - mesh.brake) * Math.min(1, dt * 14);
  mesh.tailMat.color.set('#ff1a1a').multiplyScalar(1.4 + mesh.brake * 5.5);
  if (mesh.underglow) mesh.underglow.material.opacity = 0.68 + Math.sin(performance.now() * 0.006 + mesh.root.position.x) * 0.08;
  if (mesh.pool) mesh.pool.material.opacity = 0.44 + (st.brake ?? 0) * 0.0;
}
