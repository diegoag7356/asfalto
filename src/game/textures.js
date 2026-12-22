// Texturas procedurales dibujadas en canvas: nada de imágenes externas.
import * as THREE from 'three';
import { Rng } from '../track/rng.js';

const cache = new Map();
function memo(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Asfalto: ruido gris con grano fino y alguna junta. */
export function asphaltTexture() {
  return memo('asphalt', () => {
    const c = canvas(256, 256);
    const g = c.getContext('2d');
    const rng = new Rng('asfalto-tex');
    g.fillStyle = '#9a9a9e';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 110 + Math.floor(rng.next() * 90);
      g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + rng.next() * 0.35})`;
      const s = rng.next() < 0.85 ? 1 : 2;
      g.fillRect(Math.floor(rng.next() * 256), Math.floor(rng.next() * 256), s, s);
    }
    // vetas suaves
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = `rgba(60,60,66,${0.05 + rng.next() * 0.08})`;
      g.lineWidth = 1 + rng.next() * 2;
      g.beginPath();
      const x = rng.next() * 256;
      g.moveTo(x, 0);
      g.bezierCurveTo(x + rng.next() * 30 - 15, 90, x + rng.next() * 30 - 15, 170, x + rng.next() * 20 - 10, 256);
      g.stroke();
    }
    const t = tex(c);
    return t;
  });
}

/** Bandera a cuadros (línea de meta y pancarta). */
export function checkerTexture(cols = 10, rows = 2) {
  return memo(`checker-${cols}-${rows}`, () => {
    const c = canvas(256, 64);
    const g = c.getContext('2d');
    const cw = 256 / cols;
    const ch = 64 / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        g.fillStyle = (x + y) % 2 === 0 ? '#f4f4f4' : '#111114';
        g.fillRect(x * cw, y * ch, cw + 1, ch + 1);
      }
    }
    return tex(c);
  });
}

/** Muro de protección con rayas del tema. */
export function wallTexture(theme) {
  return memo(`wall-${theme.id}`, () => {
    const c = canvas(512, 64);
    const g = c.getContext('2d');
    const rng = new Rng(`wall-${theme.id}`);
    g.fillStyle = theme.wall.color;
    g.fillRect(0, 0, 512, 64);
    const stripes = theme.wall.style === 'neon' ? 3 : 6;
    for (let i = 0; i < stripes; i++) {
      const x = (i / stripes) * 512;
      const w = (512 / stripes) * (theme.wall.style === 'neon' ? 0.22 : 0.5);
      g.fillStyle = theme.wall.style === 'neon' ? theme.accents[i % theme.accents.length] : theme.wall.stripe;
      g.globalAlpha = theme.wall.style === 'stripes' ? 0.92 : 0.85;
      g.save();
      g.translate(x + w / 2, 32);
      g.transform(1, 0, -0.35, 1, 0, 0);
      g.fillRect(-w / 2, -40, w, 80);
      g.restore();
    }
    g.globalAlpha = 1;
    // Suciedad y remaches
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(0,0,0,${0.04 + rng.next() * 0.1})`;
      g.fillRect(rng.next() * 512, rng.next() * 64, 2 + rng.next() * 14, 1 + rng.next() * 2);
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, 512, 5);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(0, 8, 512, 2);
    return tex(c);
  });
}

/** Ventanas iluminadas para edificios (mapa emisivo). */
export function windowsTexture(seed, palette, density = 0.55) {
  return memo(`win-${seed}-${palette.join('')}-${density}`, () => {
    const c = canvas(64, 128);
    const g = c.getContext('2d');
    const rng = new Rng(`win-${seed}`);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 64, 128);
    const cols = 8;
    const rows = 22;
    for (let y = 0; y < rows; y++) {
      const floorOn = rng.next() < 0.82;
      for (let x = 0; x < cols; x++) {
        if (!floorOn || rng.next() > density) continue;
        const col = palette[Math.floor(rng.next() * palette.length)];
        g.fillStyle = col;
        g.globalAlpha = 0.55 + rng.next() * 0.45;
        g.fillRect(x * 8 + 1.5, y * (128 / rows) + 1.2, 5, 128 / rows - 2.4);
      }
    }
    g.globalAlpha = 1;
    const t = tex(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** Halo radial blando. */
export function glowTexture() {
  return memo('glow', () => {
    const c = canvas(128, 128);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Reflejo alargado sobre asfalto mojado (degradado vertical). */
export function streakTexture() {
  return memo('streak', () => {
    const c = canvas(64, 256);
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.18, 'rgba(255,255,255,0.45)');
    grd.addColorStop(0.55, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 256);
    // borde horizontal suave
    const img = g.getImageData(0, 0, 64, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        const fx = 1 - Math.pow(Math.abs(x - 31.5) / 32, 1.6);
        img.data[i + 3] = Math.round(img.data[i + 3] * fx);
      }
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Rótulo de neón con texto. */
export function neonSignTexture(text, color, { vertical = false, bg = 'rgba(4,4,10,0.82)' } = {}) {
  return memo(`neon-${text}-${color}-${vertical}-${bg}`, () => {
    const w = vertical ? 192 : 512;
    const h = vertical ? 512 : 160;
    const c = canvas(w, h);
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color;
    g.lineWidth = 5;
    g.shadowColor = color;
    g.shadowBlur = 22;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (vertical) {
      const chars = [...text];
      const fontSize = Math.min(96, Math.floor((h - 60) / chars.length));
      g.font = `${fontSize}px "Bebas Neue", "Arial Narrow", Impact, sans-serif`;
      chars.forEach((ch, i) => {
        const y = 34 + (i + 0.5) * ((h - 68) / chars.length);
        g.shadowColor = color;
        g.shadowBlur = 26;
        g.fillStyle = color;
        g.fillText(ch, w / 2, y);
        g.shadowBlur = 6;
        g.fillStyle = '#fff';
        g.fillText(ch, w / 2, y);
      });
    } else {
      g.font = `110px "Bebas Neue", "Arial Narrow", Impact, sans-serif`;
      g.shadowColor = color;
      g.shadowBlur = 30;
      g.fillStyle = color;
      g.fillText(text, w / 2, h / 2 + 6);
      g.shadowBlur = 6;
      g.fillStyle = '#ffffff';
      g.globalAlpha = 0.92;
      g.fillText(text, w / 2, h / 2 + 6);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Valla publicitaria junto a la pista. */
export function bannerTexture(text, accent, dark = '#0d0f16') {
  return memo(`banner-${text}-${accent}-${dark}`, () => {
    const c = canvas(512, 128);
    const g = c.getContext('2d');
    g.fillStyle = dark;
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = accent;
    g.fillRect(0, 0, 18, 128);
    g.fillRect(494, 0, 18, 128);
    g.beginPath();
    g.moveTo(26, 0);
    g.lineTo(80, 0);
    g.lineTo(54, 128);
    g.lineTo(0, 128);
    g.closePath();
    g.globalAlpha = 0.85;
    g.fill();
    g.globalAlpha = 1;
    g.font = '94px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f2f4f8';
    g.fillText(text, 290, 70);
    g.font = '22px "Bebas Neue", "Arial Narrow", sans-serif';
    g.fillStyle = accent;
    g.fillText('CIRCUITO · ASFALTO', 290, 116);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Banner grande de la pancarta de salida. */
export function gantryTexture(title, accent) {
  return memo(`gantry-${title}-${accent}`, () => {
    const c = canvas(1024, 192);
    const g = c.getContext('2d');
    g.fillStyle = '#0b0d14';
    g.fillRect(0, 0, 1024, 192);
    for (let i = 0; i < 32; i++) {
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 === 0 ? '#e9ecf2' : '#0b0d14';
        g.fillRect(i * 10, j * 11, 10, 11);
        g.fillRect(i * 10, 192 - 22 + j * 11, 10, 11);
      }
    }
    g.fillStyle = accent;
    g.fillRect(0, 22, 14, 148);
    g.fillRect(1010, 22, 14, 148);
    g.font = '138px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(title.toUpperCase(), 512, 100);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Hoja de palmera (silueta con alfa). */
export function palmFrondTexture() {
  return memo('palm-frond', () => {
    const c = canvas(128, 256);
    const g = c.getContext('2d');
    g.clearRect(0, 0, 128, 256);
    g.translate(64, 250);
    // raquis
    g.strokeStyle = '#1f3a2a';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(6, -120, 0, -238);
    g.stroke();
    // foliolos
    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      const y = -t * 236;
      const len = 54 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08));
      const bend = 26 * t;
      for (const side of [-1, 1]) {
        g.strokeStyle = side < 0 ? '#2f5a3a' : '#24492f';
        g.lineWidth = 4.2;
        g.beginPath();
        g.moveTo(2 + bend * 0.15, y);
        g.quadraticCurveTo(2 + side * len * 0.6, y + 10, 2 + side * len + bend * 0.3, y + 34 + bend * 0.5);
        g.stroke();
      }
    }
    const t = tex(c, { repeat: false });
    return t;
  });
}

/** Letrero clásico (motel, gasolinera) para el desierto. */
export function dinerSignTexture(text, color) {
  return memo(`diner-${text}-${color}`, () => {
    const c = canvas(256, 320);
    const g = c.getContext('2d');
    g.fillStyle = '#1a0f14';
    g.fillRect(0, 0, 256, 320);
    g.strokeStyle = color;
    g.lineWidth = 8;
    g.shadowColor = color;
    g.shadowBlur = 18;
    g.strokeRect(12, 12, 232, 296);
    g.font = '92px "Bebas Neue", "Arial Narrow", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const parts = text.split('\n');
    parts.forEach((p, i) => {
      const y = 160 + (i - (parts.length - 1) / 2) * 96;
      g.fillStyle = color;
      g.fillText(p, 128, y);
      g.shadowBlur = 4;
      g.fillStyle = '#fff6e0';
      g.fillText(p, 128, y);
      g.shadowBlur = 18;
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Graderío: filas de aficionados de colores. */
export function crowdTexture(themeId = 'generic') {
  return memo(`crowd-${themeId}`, () => {
    const c = canvas(256, 128);
    const g = c.getContext('2d');
    const rng = new Rng(`crowd-${themeId}`);
    g.fillStyle = '#0b0d14';
    g.fillRect(0, 0, 256, 128);
    const palette = ['#ffd166', '#ff5a8a', '#3fd8ff', '#a8e82b', '#ff9f1c', '#e8ecf5', '#b48cff', '#ff3b30'];
    for (let row = 0; row < 10; row++) {
      const y = 8 + row * 12;
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(0, y + 8, 256, 2);
      for (let x = 3; x < 256; x += 6) {
        if (rng.next() < 0.16) continue;
        g.fillStyle = palette[Math.floor(rng.next() * palette.length)];
        g.globalAlpha = 0.45 + rng.next() * 0.5;
        g.fillRect(x + rng.float(-1, 1), y - rng.next() * 3, 4, 6);
      }
    }
    g.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Textura de agua del mar (para el shader). */
export function waterTexture() {
  return memo('water', () => {
    const c = canvas(256, 256);
    const g = c.getContext('2d');
    const rng = new Rng('agua');
    g.fillStyle = '#0a2540';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 500; i++) {
      const y = rng.next() * 256;
      const x = rng.next() * 256;
      const w = 8 + rng.next() * 46;
      g.strokeStyle = `rgba(120,200,255,${0.04 + rng.next() * 0.14})`;
      g.lineWidth = 1 + rng.next() * 1.5;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + w / 2, y - 2 - rng.next() * 3, x + w, y);
      g.stroke();
    }
    const t = tex(c);
    return t;
  });
}
