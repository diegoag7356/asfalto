// Utilidades de interfaz: mapas 2D del circuito (vestíbulo y minimapa).

export function $(sel, root = document) {
  return root.querySelector(sel);
}

export function $$(sel, root = document) {
  return [...root.querySelectorAll(sel)];
}

/** Crea un elemento DOM con clase y texto (sin innerHTML para datos de usuario). */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Prepara la proyección del circuito al canvas (escala uniforme, centrado).
 */
export function prepareMap(track, canvas, padding = 14) {
  const w = canvas.width;
  const h = canvas.height;
  const b = track.bounds;
  const scale = Math.min((w - padding * 2) / Math.max(1, b.width), (h - padding * 2) / Math.max(1, b.depth));
  const ox = w / 2 - b.cx * scale;
  const oz = h / 2 - b.cz * scale;
  const path = new Path2D();
  for (let i = 0; i <= track.N; i += 2) {
    const j = i % track.N;
    const X = track.x[j] * scale + ox;
    const Y = track.z[j] * scale + oz;
    if (i === 0) path.moveTo(X, Y);
    else path.lineTo(X, Y);
  }
  path.closePath();
  return { scale, ox, oz, path, toPx: (x, z) => [x * scale + ox, z * scale + oz] };
}

/** Mapa grande del vestíbulo: trazado, curvas, recta principal y meta. */
export function drawLobbyMap(canvas, track) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const map = prepareMap(track, canvas, 34);
  const { path, toPx, scale } = map;

  // Rejilla de fondo sutil
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 40; x < w; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 40; y < h; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();

  // Sombra / halo del trazado
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 20;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgba(120,200,255,0.16)';
  ctx.lineWidth = 14;
  ctx.stroke(path);
  ctx.strokeStyle = '#e8edf5';
  ctx.lineWidth = 5;
  ctx.stroke(path);
  ctx.restore();

  // Ápex de cada curva
  for (const c of track.corners) {
    const [px, py] = toPx(c.apexX, c.apexZ);
    ctx.beginPath();
    ctx.fillStyle = c.dir > 0 ? '#ffd23f' : '#3fd8ff';
    ctx.arc(px, py, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Recta principal resaltada
  {
    ctx.beginPath();
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * Math.max(0, track.mainStraightLen - 6);
      const a = pointOnTrack(track, s);
      const [px, py] = toPx(a.x, a.z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(255,59,47,0.85)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Línea de meta
  {
    const p = pointOnTrack(track, track.startS);
    const [px, py] = toPx(p.x, p.z);
    const nx = p.nx;
    const nz = p.nz;
    const half = track.halfWidth * scale;
    ctx.beginPath();
    ctx.moveTo(px - nx * half, py - nz * half);
    ctx.lineTo(px + nx * half, py + nz * half);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.stroke();
    // Banderín de salida
    const dirX = p.tx;
    const dirZ = p.tz;
    const [ax, ay] = toPx(p.x + p.nx * (track.halfWidth + 16) + dirX * 10, p.z + p.nz * (track.halfWidth + 16) + dirZ * 10);
    drawArrow(ctx, ax, ay, Math.atan2(dirZ, dirX), 12, '#ff3b2f');
    ctx.font = '700 15px "Bebas Neue", "Arial Narrow", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.textAlign = 'center';
    ctx.fillText('SALIDA / META', ax, ay - 14);
  }

  // Norte / escalímetro
  ctx.font = '600 12px Inter, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.textAlign = 'left';
  ctx.fillText('TRAZADO GENERADO POR SEMILLA · VISTA SUPERIOR', 18, h - 16);
}

function pointOnTrack(track, s) {
  // Interpolación simple sobre las muestras (s en metros, desde el inicio de la recta)
  const f = (((s / track.length) % 1) + 1) % 1;
  const idx = Math.floor(f * track.N) % track.N;
  return {
    x: track.x[idx],
    z: track.z[idx],
    nx: track.nx[idx],
    nz: track.nz[idx],
    tx: track.tx[idx],
    tz: track.tz[idx],
  };
}

function drawArrow(ctx, x, y, angle, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.6, size * 0.62);
  ctx.lineTo(-size * 0.25, 0);
  ctx.lineTo(-size * 0.6, -size * 0.62);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** Minimapa de carrera con todos los coches. */
export function drawMinimap(canvas, map, track, racers, localId) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 9;
  ctx.stroke(map.path);
  ctx.strokeStyle = 'rgba(232,237,245,0.92)';
  ctx.lineWidth = 3;
  ctx.stroke(map.path);
  // Recta de meta
  {
    const idx = Math.floor((track.startS / track.length) % 1 * track.N) % track.N;
    const [px, py] = map.toPx(track.x[idx], track.z[idx]);
    const nx = track.nx[idx] * 6;
    const nz = track.nz[idx] * 6;
    ctx.beginPath();
    ctx.moveTo(px - nx, py - nz);
    ctx.lineTo(px + nx, py + nz);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }
  // Coches
  for (const r of racers) {
    if (r.id === localId) continue;
    const [px, py] = map.toPx(r.x, r.z);
    ctx.beginPath();
    ctx.fillStyle = r.color;
    ctx.globalAlpha = r.finished ? 0.55 : 0.95;
    ctx.arc(px, py, r.isBot ? 4.2 : 5.2, 0, Math.PI * 2);
    ctx.fill();
    if (!r.isBot) {
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  const local = racers.find((r) => r.id === localId);
  if (local) {
    const [px, py] = map.toPx(local.x, local.z);
    ctx.beginPath();
    ctx.fillStyle = '#ffffff';
    ctx.arc(px, py, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = local.color;
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    // Rumbo
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(local.heading) * 11, py + Math.sin(local.heading) * 11);
    ctx.lineTo(px + Math.cos(local.heading + 2.5) * 7, py + Math.sin(local.heading + 2.5) * 7);
    ctx.lineTo(px + Math.cos(local.heading - 2.5) * 7, py + Math.sin(local.heading - 2.5) * 7);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.restore();
}
