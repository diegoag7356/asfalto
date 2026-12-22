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

/** Asfalto: grano grueso, parches, huellas de rueda y grietas. */
export function asphaltTexture() {
  return memo('asphalt', () => {
    const S = 512;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = new Rng('asfalto-tex');
    g.fillStyle = '#b0b0b4';
    g.fillRect(0, 0, S, S);
    // parches grandes de tono distinto (tramos reparados / desgaste)
    for (let i = 0; i < 26; i++) {
      const v = rng.next() < 0.5 ? 70 : 210;
      g.fillStyle = `rgba(${v},${v},${v + 3},${0.05 + rng.next() * 0.07})`;
      g.beginPath();
      g.ellipse(rng.next() * S, rng.next() * S, 30 + rng.next() * 90, 18 + rng.next() * 60, rng.next() * 3, 0, Math.PI * 2);
      g.fill();
    }
    // huellas de rueda más claras y pulidas (a lo largo de la pista)
    for (const cx of [0.3, 0.7]) {
      const grd = g.createLinearGradient((cx - 0.075) * S, 0, (cx + 0.075) * S, 0);
      grd.addColorStop(0, 'rgba(225,225,230,0)');
      grd.addColorStop(0.5, 'rgba(225,225,230,0.2)');
      grd.addColorStop(1, 'rgba(225,225,230,0)');
      g.fillStyle = grd;
      g.fillRect((cx - 0.075) * S, 0, 0.15 * S, S);
    }
    // grano de árido: miles de piedrecitas oscuras y claras
    for (let i = 0; i < 30000; i++) {
      const dark = rng.next() < 0.55;
      const v = dark ? 60 + Math.floor(rng.next() * 70) : 165 + Math.floor(rng.next() * 80);
      g.fillStyle = `rgba(${v},${v},${v + 4},${0.22 + rng.next() * 0.4})`;
      const s = rng.next() < 0.82 ? 1 : 2 + (rng.next() < 0.15 ? 1 : 0);
      g.fillRect(Math.floor(rng.next() * S), Math.floor(rng.next() * S), s, s);
    }
    // grietas finas y juntas de alquitrán
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(26,26,30,${0.28 + rng.next() * 0.3})`;
      g.lineWidth = 0.8 + rng.next() * 1.6;
      g.beginPath();
      let x = rng.next() * S;
      let y = rng.next() * S;
      g.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += rng.float(-22, 22);
        y += rng.float(8, 42);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      g.strokeStyle = `rgba(40,40,46,${0.18 + rng.next() * 0.16})`;
      g.lineWidth = 2 + rng.next() * 3;
      g.beginPath();
      const y = rng.next() * S;
      g.moveTo(0, y);
      g.bezierCurveTo(S * 0.3, y + rng.float(-8, 8), S * 0.7, y + rng.float(-8, 8), S, y + rng.float(-6, 6));
      g.stroke();
    }
    // vetas suaves longitudinales
    for (let i = 0; i < 18; i++) {
      g.strokeStyle = `rgba(70,70,76,${0.05 + rng.next() * 0.08})`;
      g.lineWidth = 1 + rng.next() * 3;
      g.beginPath();
      const x = rng.next() * S;
      g.moveTo(x, 0);
      g.bezierCurveTo(x + rng.float(-16, 16), S * 0.35, x + rng.float(-16, 16), S * 0.7, x + rng.float(-10, 10), S);
      g.stroke();
    }
    return tex(c);
  });
}

/** Mapa de aspereza del asfalto: manchas pulidas (oscuras) y zonas rugosas (claras). */
export function asphaltRoughTexture() {
  return memo('asphalt-rough', () => {
    const S = 256;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = new Rng('asfalto-rough');
    g.fillStyle = 'rgb(190,190,190)';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 34; i++) {
      const v = rng.next() < 0.58 ? 70 + Math.floor(rng.next() * 60) : 220 + Math.floor(rng.next() * 30);
      g.fillStyle = `rgba(${v},${v},${v},${0.16 + rng.next() * 0.22})`;
      g.beginPath();
      g.ellipse(rng.next() * S, rng.next() * S, 16 + rng.next() * 46, 10 + rng.next() * 30, rng.next() * 3, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 5000; i++) {
      const v = 120 + Math.floor(rng.next() * 120);
      g.fillStyle = `rgba(${v},${v},${v},0.22)`;
      g.fillRect(Math.floor(rng.next() * S), Math.floor(rng.next() * S), 1, 1);
    }
    return tex(c, { srgb: false });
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

/** Muro / valla: paneles con juntas, rayas del tema, óxido, tornillos y brillo. */
export function wallTexture(theme) {
  return memo(`wall-${theme.id}`, () => {
    const W = 512;
    const H = 128;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    const rng = new Rng(`wall-${theme.id}`);
    const base = new THREE.Color(theme.wall.color);
    const rust = theme.wall.rust || '#7a4630';
    g.fillStyle = theme.wall.color;
    g.fillRect(0, 0, W, H);
    // degradado vertical: luz arriba, suciedad abajo
    const vg = g.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, `rgba(255,255,255,${0.16 + base.r * 0.1})`);
    vg.addColorStop(0.35, 'rgba(255,255,255,0.03)');
    vg.addColorStop(1, 'rgba(0,0,0,0.42)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
    // franja pintada del tema
    const stripes = theme.wall.style === 'neon' ? 4 : 4;
    for (let i = 0; i < stripes; i++) {
      const x = (i / stripes) * W;
      const w = (W / stripes) * (theme.wall.style === 'neon' ? 0.2 : 0.46);
      g.fillStyle = theme.wall.style === 'neon' ? theme.accents[i % theme.accents.length] : theme.wall.stripe;
      g.globalAlpha = theme.wall.style === 'stripes' ? 0.92 : 0.82;
      g.save();
      g.translate(x + w / 2, H / 2);
      g.transform(1, 0, -0.4, 1, 0, 0);
      g.fillRect(-w / 2, -H, w, H * 2);
      g.restore();
    }
    g.globalAlpha = 1;
    // juntas de panel cada 64 px y remaches
    for (let x = 0; x <= W; x += 64) {
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(x - 1, 0, 2.5, H);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fillRect(x + 2, 0, 1.2, H);
      for (const y of [12, 42, 84, 114]) {
        g.fillStyle = 'rgba(12,12,16,0.75)';
        g.beginPath();
        g.arc(x + 8, y, 2.6, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.beginPath();
        g.arc(x + 7.2, y - 0.8, 1.1, 0, Math.PI * 2);
        g.fill();
      }
    }
    // óxido: chorretones desde arriba y manchas abajo
    g.save();
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 22; i++) {
      const x = rng.next() * W;
      const len = 22 + rng.next() * 86;
      const w = 2 + rng.next() * 6;
      const gr = g.createLinearGradient(0, 4, 0, len);
      gr.addColorStop(0, rust);
      gr.addColorStop(0.5, 'rgba(120,62,32,0.28)');
      gr.addColorStop(1, 'rgba(120,62,32,0)');
      g.fillStyle = gr;
      g.globalAlpha = 0.3 + rng.next() * 0.4;
      g.fillRect(x, 3, w, len);
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rust;
      g.globalAlpha = 0.12 + rng.next() * 0.24;
      g.beginPath();
      g.ellipse(rng.next() * W, H - rng.next() * 22, 4 + rng.next() * 14, 2 + rng.next() * 5, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    // arañazos y desconchones
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = rng.next() < 0.5 ? 'rgba(255,255,255,0.16)' : `rgba(0,0,0,${0.14 + rng.next() * 0.2})`;
      g.lineWidth = 0.6 + rng.next() * 1.2;
      g.beginPath();
      const x = rng.next() * W;
      const y = rng.next() * H;
      g.moveTo(x, y);
      g.lineTo(x + rng.float(-16, 16), y + rng.float(-5, 5));
      g.stroke();
    }
    // brillo superior y sombra de anclaje
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fillRect(0, 0, W, 4);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(0, H - 6, W, 6);
    return tex(c);
  });
}

/** Chapa de los rails metálicos: brillo, franjas del tema y algo de óxido. */
export function railTexture(theme) {
  return memo(`rail-${theme.id}`, () => {
    const W = 256;
    const H = 32;
    const c = canvas(W, H);
    const g = c.getContext('2d');
    const rng = new Rng(`rail-${theme.id}`);
    const hg = g.createLinearGradient(0, 0, 0, H);
    hg.addColorStop(0, '#f2f5fa');
    hg.addColorStop(0.28, '#b9c0cc');
    hg.addColorStop(0.55, '#7d8593');
    hg.addColorStop(0.8, '#aab1bd');
    hg.addColorStop(1, '#4d5460');
    g.fillStyle = hg;
    g.fillRect(0, 0, W, H);
    if (theme.wall.style === 'neon') {
      for (let x = 0; x < W; x += 64) {
        g.fillStyle = theme.accents[(x / 64) % theme.accents.length];
        g.globalAlpha = 0.75;
        g.fillRect(x, 9, 38, 7);
      }
    } else {
      for (let x = 0; x < W; x += 64) {
        g.fillStyle = theme.wall.stripe;
        g.globalAlpha = 0.8;
        g.fillRect(x, 10, 26, 12);
      }
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 22; i++) {
      g.fillStyle = theme.wall.rust || '#7a4630';
      g.globalAlpha = 0.14 + rng.next() * 0.25;
      g.beginPath();
      g.ellipse(rng.next() * W, rng.next() * H, 3 + rng.next() * 9, 1.5 + rng.next() * 3, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(0, 2, W, 2);
    return tex(c);
  });
}

/** Terreno: hierba, arena, cemento o gravilla según el paisaje. */
export function groundTexture(kind = 'grass') {
  return memo(`ground-${kind}`, () => {
    const S = 256;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const rng = new Rng(`ground-${kind}`);
    if (kind === 'desert') {
      g.fillStyle = '#e8c89c';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 26; i++) {
        const v = rng.next() < 0.5 ? 200 : 255;
        g.fillStyle = `rgba(${v},${Math.floor(v * 0.86)},${Math.floor(v * 0.66)},${0.1 + rng.next() * 0.16})`;
        g.beginPath();
        g.ellipse(rng.next() * S, rng.next() * S, 18 + rng.next() * 50, 8 + rng.next() * 22, rng.float(-0.4, 0.4), 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 16; i++) {
        g.strokeStyle = `rgba(150,108,70,${0.16 + rng.next() * 0.16})`;
        g.lineWidth = 1.4 + rng.next() * 2;
        g.beginPath();
        const y = rng.next() * S;
        g.moveTo(-4, y);
        g.bezierCurveTo(S * 0.3, y + rng.float(-10, 10), S * 0.7, y + rng.float(-10, 10), S + 4, y + rng.float(-6, 6));
        g.stroke();
      }
      for (let i = 0; i < 5200; i++) {
        const v = 150 + Math.floor(rng.next() * 105);
        g.fillStyle = `rgba(${v},${Math.floor(v * 0.85)},${Math.floor(v * 0.62)},${0.18 + rng.next() * 0.25})`;
        g.fillRect(Math.floor(rng.next() * S), Math.floor(rng.next() * S), 1 + (rng.next() < 0.2 ? 1 : 0), 1);
      }
    } else if (kind === 'city') {
      g.fillStyle = '#bfc3cb';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 24; i++) {
        const v = rng.next() < 0.55 ? 70 : 230;
        g.fillStyle = `rgba(${v},${v},${v + 4},${0.06 + rng.next() * 0.12})`;
        g.beginPath();
        g.ellipse(rng.next() * S, rng.next() * S, 20 + rng.next() * 60, 12 + rng.next() * 34, rng.next() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = 'rgba(40,42,50,0.34)';
      g.lineWidth = 2;
      for (let k = 0; k <= S; k += 64) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k, S);
        g.moveTo(0, k);
        g.lineTo(S, k);
        g.stroke();
      }
      for (let i = 0; i < 6000; i++) {
        const v = 110 + Math.floor(rng.next() * 120);
        g.fillStyle = `rgba(${v},${v},${v + 3},${0.14 + rng.next() * 0.22})`;
        g.fillRect(Math.floor(rng.next() * S), Math.floor(rng.next() * S), 1 + (rng.next() < 0.2 ? 1 : 0), 1);
      }
    } else if (kind === 'gravel') {
      g.fillStyle = '#b5b0a6';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 9000; i++) {
        const v = rng.next() < 0.5 ? 70 + Math.floor(rng.next() * 60) : 170 + Math.floor(rng.next() * 70);
        g.fillStyle = `rgba(${v},${v - 4},${v - 10},${0.3 + rng.next() * 0.4})`;
        g.beginPath();
        g.arc(rng.next() * S, rng.next() * S, 0.8 + rng.next() * 1.9, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      // hierba
      g.fillStyle = '#c2cfb4';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 30; i++) {
        const v = rng.next() < 0.5 ? 140 : 236;
        g.fillStyle = `rgba(${Math.floor(v * 0.86)},${v},${Math.floor(v * 0.72)},${0.1 + rng.next() * 0.18})`;
        g.beginPath();
        g.ellipse(rng.next() * S, rng.next() * S, 16 + rng.next() * 50, 10 + rng.next() * 30, rng.next() * 3, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 14000; i++) {
        const v = 105 + Math.floor(rng.next() * 130);
        g.fillStyle = `rgba(${Math.floor(v * 0.8)},${v},${Math.floor(v * 0.66)},${0.22 + rng.next() * 0.35})`;
        const x = rng.next() * S;
        const y = rng.next() * S;
        g.fillRect(x, y, 1, 2 + (rng.next() < 0.3 ? 2 : 0));
      }
    }
    const t = tex(c);
    if (kind !== 'gravel') t.repeat.set(46, 46);
    return t;
  });
}

/** Mancha blanda oscura para la sombra pegada bajo el coche. */
export function shadowTexture() {
  return memo('shadow-blob', () => {
    const S = 128;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0, 'rgba(0,0,0,0.92)');
    grd.addColorStop(0.45, 'rgba(0,0,0,0.8)');
    grd.addColorStop(0.72, 'rgba(0,0,0,0.38)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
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

/** Cara de la llanta: radios y buje para que se vea girar la rueda. */
export function wheelFaceTexture() {
  return memo('wheel-face', () => {
    const S = 128;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const cx = S / 2;
    const cy = S / 2;
    g.fillStyle = '#121419';
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#1c1f26';
    g.beginPath();
    g.arc(cx, cy, 62, 0, Math.PI * 2);
    g.fill();
    // radio exterior
    g.strokeStyle = '#c9ced8';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(cx, cy, 55, 0, Math.PI * 2);
    g.stroke();
    // 5 radios
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.strokeStyle = i === 0 ? '#e8edf5' : '#aeb6c4';
      g.lineWidth = 9;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 13, cy + Math.sin(a) * 13);
      g.lineTo(cx + Math.cos(a) * 50, cy + Math.sin(a) * 50);
      g.stroke();
    }
    // buje y una marca para distinguir el giro
    g.fillStyle = '#d7dde8';
    g.beginPath();
    g.arc(cx, cy, 13, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ff5a3c';
    g.beginPath();
    g.arc(cx + 36, cy, 5, 0, Math.PI * 2);
    g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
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
