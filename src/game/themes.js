// Paleta y configuración visual de cada paisaje.
export const THEME_VISUALS = {
  costa: {
    id: 'costa',
    sky: {
      top: '#040b1d',
      horizon: '#2f6a9c',
      glow: '#9fe4ff',
      glowDir: [0.45, 0.1, 0.55],
      ground: '#040912',
      stars: 1.0,
      sunSize: 0.035,
      sunColor: '#f4f8ff',
      clouds: 0.5,
      cloudColor: '#7aa9cf',
    },
    fog: { color: '#1d3f63', near: 95, far: 640 },
    exposure: 1.14,
    hemi: { sky: '#7f9bff', ground: '#0b1524', intensity: 0.95 },
    sun: { color: '#c7dcff', intensity: 1.9, dir: [0.45, 0.62, 0.3] },
    road: { color: '#1a202c', roughness: 0.34, metalness: 0.3, env: 1.3 },
    shoulder: { color: '#2b3340', roughness: 0.95 },
    ground: { color: '#1b3a2c', roughness: 0.95, metalness: 0.02 },
    accents: ['#3fd8ff', '#ff5a8a', '#ffe08a', '#7c6bff'],
    wall: { color: '#1b2637', stripe: '#3fd8ff', rust: '#7a4630', style: 'panel' },
    lamp: { color: '#ffe2ad', glow: 2.6, every: 36, height: 7.2 },
    bloom: { strength: 0.62, radius: 0.55, threshold: 0.78 },
    rain: false,
    reflections: 1.0,
    groundType: 'coast',
  },
  neon: {
    id: 'neon',
    sky: {
      top: '#05040f',
      horizon: '#4a1f78',
      glow: '#ff39ad',
      glowDir: [-0.45, 0.04, 0.65],
      ground: '#06050d',
      stars: 0.12,
      sunSize: 0.0,
      sunColor: '#ff7ad9',
      clouds: 0.82,
      cloudColor: '#8a4ab0',
    },
    fog: { color: '#2a1248', near: 75, far: 560 },
    exposure: 1.18,
    hemi: { sky: '#7b66ff', ground: '#140b22', intensity: 0.9 },
    sun: { color: '#ff62c8', intensity: 1.25, dir: [-0.35, 0.55, 0.42] },
    road: { color: '#1a1c28', roughness: 0.26, metalness: 0.42, env: 1.5 },
    shoulder: { color: '#242232', roughness: 0.55 },
    ground: { color: '#262430', roughness: 0.62, metalness: 0.15 },
    accents: ['#ff2fa0', '#22e6ff', '#ffd23f', '#9a6bff', '#ff6b3d'],
    wall: { color: '#15141f', stripe: '#ff2fa0', rust: '#6a3346', style: 'neon' },
    lamp: { color: '#bfe9ff', glow: 2.8, every: 32, height: 7.8 },
    bloom: { strength: 0.85, radius: 0.62, threshold: 0.7 },
    rain: true,
    reflections: 1.35,
    groundType: 'city',
  },
  desierto: {
    id: 'desierto',
    sky: {
      top: '#2a1b5c',
      horizon: '#ff9a52',
      glow: '#ffd98a',
      glowDir: [-0.3, 0.05, 0.8],
      ground: '#3a1a22',
      stars: 0.15,
      sunSize: 0.085,
      sunColor: '#fff1c4',
      clouds: 0.28,
      cloudColor: '#ffcf9a',
    },
    fog: { color: '#e6905c', near: 130, far: 760 },
    exposure: 1.02,
    hemi: { sky: '#ffb27a', ground: '#3c1e22', intensity: 0.85 },
    sun: { color: '#ffb46b', intensity: 2.9, dir: [-0.62, 0.34, 0.5] },
    road: { color: '#3d3b42', roughness: 0.78, metalness: 0.05, env: 0.5 },
    shoulder: { color: '#8a6547', roughness: 1.0 },
    ground: { color: '#cf8a55', roughness: 1.0, metalness: 0.0 },
    accents: ['#ffd166', '#ff7a3d', '#ffe9c4', '#3d2a2a'],
    wall: { color: '#d4c8b4', stripe: '#d1492e', rust: '#8f4a2c', style: 'stripes' },
    lamp: { color: '#ffd9a0', glow: 2.2, every: 58, height: 6.8 },
    bloom: { strength: 0.5, radius: 0.5, threshold: 0.82 },
    rain: false,
    reflections: 0.25,
    groundType: 'desert',
  },
  montana: {
    id: 'montana',
    sky: {
      top: '#0a1a33',
      horizon: '#6b8fae',
      glow: '#ffab85',
      glowDir: [-0.6, 0.06, -0.35],
      ground: '#08101a',
      stars: 0.7,
      sunSize: 0.03,
      sunColor: '#ffd2b0',
      clouds: 0.42,
      cloudColor: '#a9c0d6',
    },
    fog: { color: '#4a6a86', near: 85, far: 620 },
    exposure: 1.1,
    hemi: { sky: '#a9c9ec', ground: '#101b26', intensity: 0.9 },
    sun: { color: '#ffb48a', intensity: 2.0, dir: [-0.55, 0.45, -0.35] },
    road: { color: '#1f242c', roughness: 0.48, metalness: 0.22, env: 1.0 },
    shoulder: { color: '#333a3d', roughness: 0.95 },
    ground: { color: '#243d32', roughness: 1.0, metalness: 0.0 },
    accents: ['#7ee0c3', '#ff9e7a', '#d8ecff', '#ffd166'],
    wall: { color: '#454b52', stripe: '#e9edf2', rust: '#7d5236', style: 'stripes' },
    lamp: { color: '#ffd9a8', glow: 2.4, every: 44, height: 6.6 },
    bloom: { strength: 0.55, radius: 0.55, threshold: 0.8 },
    rain: false,
    reflections: 0.55,
    groundType: 'mountain',
  },
};

export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: 'Baja',
    pixelRatio: 1,
    maxPixelRatio: 1,
    shadows: false,
    shadowSize: 512,
    bloom: false,
    antialias: false,
    props: 0.4,
    lamps: 0.5,
    rain: false,
    reflections: 0.35,
    smoke: false,
    headlight: true,
    extra: 0,
  },
  medium: {
    id: 'medium',
    label: 'Media',
    pixelRatio: 1.25,
    maxPixelRatio: 1.5,
    shadows: true,
    shadowSize: 1024,
    bloom: true,
    antialias: true,
    props: 0.75,
    lamps: 0.8,
    rain: true,
    reflections: 1,
    smoke: true,
    headlight: true,
    extra: 1,
  },
  high: {
    id: 'high',
    label: 'Alta',
    pixelRatio: 2,
    maxPixelRatio: 2,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    antialias: true,
    props: 1.1,
    lamps: 1.0,
    rain: true,
    reflections: 1.25,
    smoke: true,
    headlight: true,
    extra: 2,
  },
};

/**
 * Calidad por defecto: en móvil MEDIA si el hardware aguanta; BAJA solo si no.
 * En escritorio MEDIA (ventanas pequeñas, BAJA).
 */
export function defaultQuality() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'medium';
  const ua = navigator.userAgent || '';
  const touch = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  if (!touch) return small ? 'low' : 'medium';
  // Ahorro de datos o hardware antiguo: BAJA directamente
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn && conn.saveData) return 'low';
  if (/Android\s+[0-6]\./i.test(ua) || /iPhone OS ([0-9])_/i.test(ua)) return 'low';
  const cores = Number(navigator.hardwareConcurrency) || 0;
  const mem = Number(navigator.deviceMemory) || 0; // 0 = el navegador no lo dice
  const dpr = window.devicePixelRatio || 1;
  const weak = (cores > 0 && cores <= 4 && mem > 0 && mem <= 3) || dpr > 3.5;
  const capable = cores >= 6 && (mem >= 4 || mem === 0);
  if (capable && !weak) return 'medium';
  if (cores >= 4 && (mem >= 4 || mem === 0) && !weak) return 'medium';
  return 'low';
}
