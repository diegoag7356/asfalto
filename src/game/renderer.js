// Motor de render: escena, cámara, bloom, sombras, coches, partículas y
// generación de miniaturas de paisajes usando el propio juego.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { THEME_VISUALS, QUALITY_PRESETS, defaultQuality } from './themes.js';
import { buildWorld, skyMaterial } from './world.js';
import { createCarMesh, updateCarMesh } from './carmesh.js';
import { generateTrack, frameAt, pointAt } from '../track/generator.js';
import { LANDSCAPES, CAR_COLORS } from '../core/format.js';
import { glowTexture } from './textures.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

export class GameRenderer {
  /**
   * @param {HTMLElement} mount contenedor donde se crea el canvas
   * @param {{ quality?: string }} [opts]
   */
  constructor(mount, { quality = defaultQuality() } = {}) {
    this.mount = mount;
    this.quality = QUALITY_PRESETS[quality] ? quality : 'medium';
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.15, 2600);
    this.camPos = new THREE.Vector3(0, 8, 14);
    this.camLook = new THREE.Vector3(0, 1, 0);
    this.camInit = false;
    this.lastMode = '';
    this.camRoll = 0; // balanceo suave de cámara (curva)
    this.camTilt = 0; // cabeceo suave de cámara (acelerar / frenar)
    this.cockpitOn = false;
    this.track = null;
    this.landscape = 'costa';
    this.seed = 'asfalto';
    this.envCache = new Map();
    this.carMeshes = new Map();
    this.remoteBuffers = new Map();
    this.smokes = [];
    this.composer = null;
    this.bloomPass = null;
    this.world = null;
    this.sunDir = new THREE.Vector3(0.4, 0.6, 0.3);
    this._initRenderer();
  }

  _initRenderer() {
    const q = QUALITY_PRESETS[this.quality];
    // Al reconstruir (cambio de calidad con/sin antialias) quita luces y FX antiguos
    if (this.hemi) this.scene.remove(this.hemi);
    if (this.sun) {
      this.scene.remove(this.sun);
      this.scene.remove(this.sun.target);
    }
    if (this.fxGroup) this.scene.remove(this.fxGroup);
    this.smokes = [];
    if (this.renderer) {
      this.renderer.dispose();
      if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    this.mount.appendChild(canvas);
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance', stencil: false });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = q.shadows;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = r;

    // Luces
    this.hemi = new THREE.HemisphereLight('#8fb4ff', '#101018', 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    const sc = this.sun.shadow.camera;
    sc.left = -46;
    sc.right = 46;
    sc.top = 46;
    sc.bottom = -46;
    sc.near = 1;
    sc.far = 260;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Partículas (humo y chispas) fuera del grupo del mundo
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    this._initComposer();
    this.resize();
  }

  _initComposer() {
    const q = QUALITY_PRESETS[this.quality];
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.bloomPass = null;
    if (!q.bloom) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(2, size.x), Math.max(2, size.y), { type: THREE.HalfFloatType, samples: q.antialias ? 4 : 0 });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(2, size.x), Math.max(2, size.y)), 0.65, 0.55, 0.78);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.bloomPass = bloom;
    this._applyBloom();
  }

  _applyBloom() {
    const th = THEME_VISUALS[this.landscape] || THEME_VISUALS.costa;
    if (this.bloomPass) {
      this.bloomPass.strength = th.bloom.strength;
      this.bloomPass.radius = th.bloom.radius;
      this.bloomPass.threshold = th.bloom.threshold;
    }
  }

  _createEnv(renderer, themeId) {
    const th = THEME_VISUALS[themeId] || THEME_VISUALS.costa;
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 12), skyMaterial(th));
    envScene.add(sky);
    const cols = [th.sky.glow, ...th.accents];
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(cols[i % cols.length]).multiplyScalar(2.4), side: THREE.DoubleSide });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(34, 8 + (i % 3) * 6), mat);
      const a = (i / 9) * Math.PI * 2;
      panel.position.set(Math.cos(a) * 60, 6 + (i % 2) * 14, Math.sin(a) * 60);
      panel.lookAt(0, 7, 0);
      envScene.add(panel);
    }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(78, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.ground.color).multiplyScalar(1.4) }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -6;
    envScene.add(floor);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.03, 0.5, 300);
    pmrem.dispose();
    envScene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    return rt.texture;
  }

  _makeEnvironment(themeId) {
    return this._createEnv(this.renderer, themeId);
  }

  _disposeWorld() {
    if (!this.world) return;
    this.scene.remove(this.world.group);
    this.world.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.world = null;
  }

  /** Carga un circuito con su paisaje. */
  loadWorld({ track, landscape, seed }) {
    this.track = track;
    this.landscape = THEME_VISUALS[landscape] ? landscape : 'costa';
    this.seed = seed;
    this._disposeWorld();
    // Coches fuera (se recrean al sincronizar)
    for (const m of this.carMeshes.values()) this.scene.remove(m.root);
    this.carMeshes.clear();
    this.remoteBuffers.clear();

    const th = THEME_VISUALS[this.landscape];
    const q = QUALITY_PRESETS[this.quality];

    if (!this.envCache.has(this.landscape)) this.envCache.set(this.landscape, this._makeEnvironment(this.landscape));
    this.scene.environment = this.envCache.get(this.landscape);
    this.scene.background = new THREE.Color(th.fog.color);
    this.scene.fog = new THREE.Fog(th.fog.color, th.fog.near * 0.85, th.fog.far);

    this.renderer.toneMappingExposure = th.exposure;
    this.hemi.color.set(th.hemi.sky);
    this.hemi.groundColor.set(th.hemi.ground);
    this.hemi.intensity = th.hemi.intensity;
    this.sun.color.set(th.sun.color);
    this.sun.intensity = th.sun.intensity;
    this.sunDir.set(...th.sun.dir).normalize();
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    this._applyBloom();

    this.world = buildWorld({ track, landscape: this.landscape, seed, quality: this.quality });
    this.scene.add(this.world.group);
    this.camInit = false;
  }

  /** Cambia la calidad de render (reconstruye renderer, composer y mundo). */
  setQuality(quality) {
    if (!QUALITY_PRESETS[quality] || quality === this.quality) return;
    const prevAA = QUALITY_PRESETS[this.quality].antialias;
    this.quality = quality;
    const nextAA = QUALITY_PRESETS[quality].antialias;
    if (prevAA !== nextAA) {
      this._disposeWorld();
      for (const m of this.carMeshes.values()) this.scene.remove(m.root);
      this.carMeshes.clear();
      this._initRenderer();
    } else {
      this.renderer.shadowMap.enabled = QUALITY_PRESETS[quality].shadows;
      this._initComposer();
      this.resize();
    }
    this.envCache.clear();
    if (this.track) this.loadWorld({ track: this.track, landscape: this.landscape, seed: this.seed });
  }

  resize() {
    const w = Math.max(2, this.mount.clientWidth || window.innerWidth || 1280);
    const h = Math.max(2, this.mount.clientHeight || window.innerHeight || 720);
    const q = QUALITY_PRESETS[this.quality];
    const pr = Math.min(window.devicePixelRatio || 1, q.pixelRatio, q.maxPixelRatio);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
  }

  /** Guarda una muestra de posición remota para interpolar. */
  pushRemoteSample(id, x, z, h, speed, now = performance.now()) {
    let buf = this.remoteBuffers.get(id);
    if (!buf) {
      buf = { a: null, b: null };
      this.remoteBuffers.set(id, buf);
    }
    const sample = { t: now, x, z, h, speed };
    if (!buf.b) {
      buf.a = sample;
      buf.b = sample;
    } else {
      // Interpolar heading correctamente (ángulo más corto)
      buf.a = buf.b;
      buf.b = sample;
    }
  }

  _remotePose(id, now) {
    const buf = this.remoteBuffers.get(id);
    if (!buf || !buf.b) return null;
    const delay = 120;
    const rt = now - delay;
    const a = buf.a;
    const b = buf.b;
    if (!a || b.t <= a.t) return b;
    if (rt >= b.t) {
      // extrapolar suavemente usando la última velocidad
      const dtE = Math.min(0.2, (rt - b.t) / 1000);
      return { x: b.x + Math.cos(b.h) * (b.speed || 0) * dtE, z: b.z + Math.sin(b.h) * (b.speed || 0) * dtE, h: b.h, speed: b.speed };
    }
    const f = Math.max(0, Math.min(1, (rt - a.t) / Math.max(1, b.t - a.t)));
    let dh = b.h - a.h;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, h: a.h + dh * f, speed: a.speed + ((b.speed || 0) - (a.speed || 0)) * f };
  }

  /**
   * Sincroniza las mallas de los coches con el estado de la carrera.
   * @param {Array} racers
   * @param {{ localId: string, dt: number }} opts
   */
  syncCars(racers, { localId, dt }) {
    const now = performance.now();
    const seen = new Set();
    for (const r of racers) {
      seen.add(r.id);
      let mesh = this.carMeshes.get(r.id);
      if (!mesh) {
        mesh = createCarMesh(r.color, { quality: this.quality, isLocal: r.id === localId });
        if (this.cockpitOn && mesh.cockpit) mesh.cockpit.visible = true;
        this.carMeshes.set(r.id, mesh);
        this.scene.add(mesh.root);
      }
      let pose;
      if (r.simulated || r.id === localId) {
        pose = { x: r.x, z: r.z, h: r.heading, speed: r.speed };
      } else {
        pose = this._remotePose(r.id, now) || { x: r.x, z: r.z, h: r.heading, speed: 0 };
        // suavizar hacia la pose interpolada
        const cur = mesh.root.position;
        if (this.track) {
          pose.x = cur.x + (pose.x - cur.x) * 0.85;
          pose.z = cur.z + (pose.z - cur.z) * 0.85;
        }
      }
      const fwd = r.car && Number.isFinite(r.car.forwardSpeed) ? r.car.forwardSpeed : pose.speed;
      updateCarMesh(mesh, {
        x: pose.x,
        z: pose.z,
        heading: pose.h,
        speed: pose.speed,
        forwardSpeed: fwd,
        steer: r.steer || 0,
        brake: r.brake || 0,
        throttle: r.throttle || 0,
      }, dt);
    }
    for (const [id, mesh] of this.carMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(mesh.root);
        this.carMeshes.delete(id);
      }
    }
  }

  // ---------- partículas ---------------------------------------------------

  _spawnFx(kind, x, y, z, opts = {}) {
    if (QUALITY_PRESETS[this.quality].id === 'low') return;
    let fx = this.smokes.find((s) => s.life <= 0);
    if (!fx) {
      if (this.smokes.length >= 26) return;
      const mat = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: kind === 'spark' ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false });
      const sprite = new THREE.Sprite(mat);
      this.fxGroup.add(sprite);
      fx = { sprite, life: 0, maxLife: 1 };
      this.smokes.push(fx);
    }
    const isSpark = kind === 'spark';
    fx.kind = kind;
    fx.life = fx.maxLife = opts.life ?? (isSpark ? 0.35 : 0.8);
    fx.vx = opts.vx ?? (Math.random() - 0.5) * 1.6;
    fx.vy = opts.vy ?? (isSpark ? 1.5 + Math.random() * 2.2 : 0.7 + Math.random() * 0.5);
    fx.vz = opts.vz ?? (Math.random() - 0.5) * 1.6;
    fx.size0 = opts.size ?? (isSpark ? 0.5 : 1.4);
    fx.size1 = isSpark ? fx.size0 * 0.3 : fx.size0 * 3.0;
    fx.sprite.material.color.set(opts.color ?? (isSpark ? '#ffb347' : '#aab2c0'));
    fx.sprite.material.blending = isSpark ? THREE.AdditiveBlending : THREE.NormalBlending;
    fx.sprite.position.set(x, y, z);
    fx.sprite.visible = true;
  }

  spawnDriftSmoke(x, z, color) {
    this._spawnFx('smoke', x + (Math.random() - 0.5) * 0.6, 0.35, z + (Math.random() - 0.5) * 0.6, { life: 0.75, size: 1.2, color: color || '#9aa3b2' });
  }

  spawnSparks(x, y, z) {
    for (let i = 0; i < 4; i++) this._spawnFx('spark', x, y, z, { life: 0.3 + Math.random() * 0.25, size: 0.45 });
  }

  _updateFx(dt) {
    for (const fx of this.smokes) {
      if (fx.life <= 0) continue;
      fx.life -= dt;
      if (fx.life <= 0) {
        fx.sprite.visible = false;
        continue;
      }
      const t = 1 - fx.life / fx.maxLife;
      fx.sprite.position.x += fx.vx * dt;
      fx.sprite.position.y += fx.vy * dt;
      fx.sprite.position.z += fx.vz * dt;
      fx.vy *= 1 - dt * 0.8;
      const s = fx.size0 + (fx.size1 - fx.size0) * t;
      fx.sprite.scale.set(s, s, 1);
      fx.sprite.material.opacity = (fx.kind === 'spark' ? 0.9 : 0.34) * (1 - t);
    }
  }

  // ---------- cámara y render ---------------------------------------------

  _updateCamera(dt, time, mode, car) {
    const cam = this.camera;
    if (!car) {
      this.camPos.set(0, 18, 26);
      this.camLook.set(0, 0, 0);
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      return;
    }
    const fx = Math.cos(car.heading);
    const fz = Math.sin(car.heading);
    const speed = Math.abs(car.speed || 0);
    const aspect = cam.aspect || 1.6;
    const narrow = Math.max(0, Math.min(1, (1.05 - aspect) / 0.55));
    let desiredPos;
    let lookAt;
    let fov;
    const modeKey = mode;
    if (mode === 'orbit') {
      const ang = time * 0.32 + 2.2;
      desiredPos = V3(car.x + Math.cos(ang) * 9.4, 2.7 + Math.sin(time * 0.45) * 0.25, car.z + Math.sin(ang) * 9.4);
      lookAt = V3(car.x, 0.7, car.z);
      fov = 48;
    } else if (mode === 'lookback') {
      desiredPos = V3(car.x + fx * 9.4, 3.0, car.z + fz * 9.4);
      lookAt = V3(car.x - fx * 12, 1.0, car.z - fz * 12);
      fov = 64;
    } else if (mode === 'car') {
      // Vista de coche: ojos del piloto (asiento derecho), con el salpicadero y el morro delante.
      // El FOV abre con la velocidad para dar sensación de rapidez.
      // El piloto va sentado a la derecha: el volante queda a la izquierda del centro.
      // En vertical (móvil) el ojo se retrasa un poco para que el volante no tape el velocímetro.
      const side = 0.3 - narrow * 0.08;
      const eyeZ = 0.12 - narrow * 0.24;
      desiredPos = V3(car.x - fz * side + fx * eyeZ, 1.18, car.z + fx * side + fz * eyeZ);
      lookAt = V3(car.x - fz * side + fx * 26, 0.94, car.z + fx * side + fz * 26);
      fov = (64 + Math.min(speed, 49) * 0.24) * (1 + narrow * 0.16);
    } else {
      // Cámara trasera: más alta y mirando más lejos para ver circuito por delante.
      // En vertical (móvil) se aleja y abre el campo para que entre la curva.
      const dist = 7.2 + speed * 0.036 + narrow * 1.6;
      const height = 4.25 + speed * 0.014 + narrow * 0.9;
      const ahead = 6.4 + speed * 0.15 + narrow * 0.8;
      desiredPos = V3(car.x - fx * dist, height, car.z - fz * dist);
      lookAt = V3(car.x + fx * ahead, 0.78, car.z + fz * ahead);
      fov = (60 + Math.min(speed, 49) * 0.28) * (1 + narrow * 0.28);
    }
    const cut = modeKey === 'car' || this.lastMode === 'car';
    const snap = !this.camInit || cut || (modeKey === 'orbit' && this.lastMode !== 'orbit') || (modeKey !== 'orbit' && this.lastMode === 'orbit');
    if (snap) {
      this.camPos.copy(desiredPos);
      this.camLook.copy(lookAt);
      this.camInit = true;
    } else {
      const kPos = 1 - Math.exp(-dt * (mode === 'lookback' ? 12 : 5.2));
      const kLook = 1 - Math.exp(-dt * 8.5);
      this.camPos.lerp(desiredPos, kPos);
      this.camLook.lerp(lookAt, kLook);
    }
    if (mode !== 'car') this.camPos.y = Math.max(this.camPos.y, 1.5);
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    // Inmersión: cabeceo suave al acelerar/frenar y balanceo al tomar curva
    const inCar = mode === 'car';
    const chaseOrCar = inCar || mode === 'chase';
    const ax = chaseOrCar ? Math.max(-12, Math.min(8, car.ax || 0)) : 0;
    const lat = chaseOrCar ? Math.max(-14, Math.min(14, car.lat || 0)) : 0;
    const tPitch = Math.max(-0.022, Math.min(0.028, ax * (inCar ? 0.0024 : 0.0028)));
    const tRoll = Math.max(-0.034, Math.min(0.034, lat * (inCar ? 0.002 : 0.0017)));
    const kT = snap ? 1 : 1 - Math.exp(-dt * 3.6);
    this.camTilt += (tPitch - this.camTilt) * kT;
    this.camRoll += (tRoll - this.camRoll) * kT;
    if (Math.abs(this.camTilt) > 1e-4) cam.rotateX(this.camTilt);
    if (Math.abs(this.camRoll) > 1e-4) cam.rotateZ(this.camRoll);
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 4.5);
    cam.updateProjectionMatrix();
    this.lastMode = modeKey;
  }

  /**
   * Dibuja un frame.
   * @param {number} dt
   * @param {number} time
   * @param {{ mode?: 'chase'|'lookback'|'orbit', local?: {x:number,z:number,heading:number,speed:number} }} opts
   */
  _setCockpit(on) {
    if (this.cockpitOn === on) return;
    this.cockpitOn = on;
    for (const m of this.carMeshes.values()) {
      if (m.cockpit) m.cockpit.visible = on;
    }
  }

  render(dt, time, opts = {}) {
    const mode = opts.mode || 'chase';
    const local = opts.local;
    this._setCockpit(mode === 'car');
    this._updateCamera(dt, time, mode, local);
    if (this.world) this.world.update(dt, time, this.camera);
    this._updateFx(dt);
    if (this.world && local) {
      // La sombra direccional sigue al coche local
      this.sun.position.set(local.x + this.sunDir.x * 95, Math.max(20, this.sunDir.y * 95), local.z + this.sunDir.z * 95);
      this.sun.target.position.set(local.x, 0, local.z);
      this.sun.target.updateMatrixWorld();
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  // ---------- miniaturas de paisaje (generadas con el juego) ---------------

  /**
   * Renderiza una miniatura real del paisaje con un circuito de muestra.
   * @param {string} themeId
   * @returns {string} dataURL JPEG
   */
  renderThemeThumbnail(themeId, width = 640, height = 360) {
    const meta = LANDSCAPES[themeId];
    const th = THEME_VISUALS[themeId];
    if (!meta || !th) return '';
    const track = generateTrack(meta.previewSeed, { landscape: themeId });
    const tmp = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(56, width / height, 0.2, 2600);
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = th.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const world = buildWorld({ track, landscape: themeId, seed: meta.previewSeed, quality: 'high' });
    tmp.add(world.group);
    tmp.background = new THREE.Color(th.fog.color);
    tmp.fog = new THREE.Fog(th.fog.color, th.fog.near * 0.8, th.fog.far);
    const env = this._createEnv(renderer, themeId);
    tmp.environment = env;
    const hemi = new THREE.HemisphereLight(th.hemi.sky, th.hemi.ground, th.hemi.intensity);
    tmp.add(hemi);
    const sun = new THREE.DirectionalLight(th.sun.color, th.sun.intensity);
    const sd = new THREE.Vector3(...th.sun.dir).normalize();
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -30;
    sc.right = 30;
    sc.top = 30;
    sc.bottom = -30;
    sc.near = 1;
    sc.far = 200;
    tmp.add(sun);
    tmp.add(sun.target);

    // Punto de cámara: una curva de radio medio, con dos coches en acción
    const cands = track.corners.filter((c) => c.radius > 24 && c.radius < 85);
    const corner = cands.length ? cands[Math.floor(cands.length / 2)] : track.corners[0];
    const sCam = corner.sApex - Math.min(46, corner.radius * 1.15 + 12);
    const camP = pointAt(track, sCam, corner.dir * 1.6);
    cam.position.set(camP.x, 4.0, camP.z);
    const lookS = corner.sApex + 6;
    const lookP = pointAt(track, lookS, corner.dir * 0.4);
    cam.lookAt(lookP.x, 1.05, lookP.z);

    const heroes = [
      { s: corner.sApex - 10, lat: corner.dir * 0.9, color: CAR_COLORS[0].hex, steer: corner.dir * 0.22 },
      { s: corner.sApex - 2.2, lat: -corner.dir * 0.9, color: CAR_COLORS[1].hex, steer: corner.dir * 0.26 },
    ];
    for (const h of heroes) {
      const mesh = createCarMesh(h.color, { quality: 'high', isLocal: true });
      const p = pointAt(track, h.s, h.lat);
      updateCarMesh(mesh, { x: p.x, z: p.z, heading: p.heading, speed: 22, steer: h.steer, brake: 0.15, throttle: 0.4 }, 0.016);
      mesh.pool.visible = false;
      tmp.add(mesh.root);
    }
    sun.position.set(camP.x + sd.x * 80, Math.max(25, sd.y * 80), camP.z + sd.z * 80);
    sun.target.position.set(camP.x, 0, camP.z);

    let composer = null;
    let rt = null;
    let url = '';
    try {
      world.update(0, 1.5, cam);
      world.sky.position.copy(cam.position);

      // Composición con bloom
      rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, rt);
      composer.addPass(new RenderPass(tmp, cam));
      const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), th.bloom.strength * 0.9, th.bloom.radius, th.bloom.threshold);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      composer.render(0.016);
      composer.render(0.016);
      url = canvas.toDataURL('image/jpeg', 0.86);
    } finally {
      // Limpieza garantizada (también si algo falla)
      if (composer) composer.dispose();
      if (rt) rt.dispose();
      tmp.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      tmp.environment = null;
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    }
    return url;
  }
}

export { frameAt };
