// Generador de circuitos "Asfalto".
//
// Idea: un polígono estrellado de 7–10 vértices (siempre simple y cerrado) se
// convierte en un trazado real de rectas y arcos tangentes (como un circuito
// de verdad): cada vértice se redondea con un arco de radio elegido según el
// tipo de curva. Después se valida de forma exhaustiva (radios mínimos,
// rectas, longitud, tiempo estimado, separación entre trazados) y, si algo
// falla, se reintenta de forma determinista con la misma semilla.
//
// Todo el resultado depende SOLO de la semilla: todos los jugadores obtienen
// exactamente el mismo circuito.
import { Rng, hashString } from './rng.js';
import { LANDSCAPES } from '../core/format.js';

export const TRACK_SPEC = {
  halfWidth: 6.5, // calzada de 13 m: caben dos coches y sobra para adelantar
  sampleStep: 2.0, // separación entre puntos de la línea central (m)
  minCornerRadius: 15.2, // radio mínimo real permitido (m)
  minCornerAngleDeg: 13,
  maxCornerAngleDeg: 152,
  minStraight: 12.5,
  maxStraight: 320,
  minMainStraight: 112, // recta principal mínima (parrilla + línea de meta)
  minLength: 1350,
  maxLength: 2500,
  wallMargin: 1.3, // distancia del muro al borde de la calzada (m)
  minTrackSeparation: 2 * 6.5 + 2 * 1.3 + 4, // dos zonas de muro no deben tocarse
  minLapTime: 34, // s (vuelta de referencia ideal)
  maxLapTime: 68, // s -> 3 vueltas holgadas por debajo de 5 minutos
  maxAttempts: 500,
  gridRows: 4,
  gridLateral: 2.9,
  gridBack: 10, // distancia de la pole a la línea de meta (m)
  gridRowGap: 9,
  startLineBeforeT1: 30, // la línea de meta se sitúa 30 m antes de la primera curva
  // Coche de referencia para estimar el tiempo de vuelta
  refLateralAccel: 9.0,
  refAccel: 5.4,
  refBrake: 9.0,
  refTopSpeed: 47,
};

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export function wrapS(s, L) {
  return ((s % L) + L) % L;
}

/** Diferencia firmada más corta entre dos posiciones normalizadas. */
export function wrapDelta(ds, L) {
  let d = ((ds % L) + L) % L;
  if (d > L / 2) d -= L;
  return d;
}

/**
 * Perfil de velocidad de referencia (vuelta ideal) a partir de la curvatura.
 * Pasada hacia delante (aceleración) y hacia atrás (frenada).
 */
export function speedProfile(kappa, ds, spec = TRACK_SPEC) {
  const N = kappa.length;
  const v = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const k = Math.abs(kappa[i]);
    const vLat = k > 1e-5 ? Math.sqrt(spec.refLateralAccel / k) : spec.refTopSpeed;
    v[i] = Math.min(spec.refTopSpeed, vLat);
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const a = v[i];
      const b = v[(i + 1) % N];
      const limit = Math.sqrt(a * a + 2 * spec.refAccel * ds);
      if (b > limit) v[(i + 1) % N] = limit;
    }
    for (let i = N - 1; i >= 0; i--) {
      const a = v[i];
      const b = v[(i + 1) % N];
      const limit = Math.sqrt(b * b + 2 * spec.refBrake * ds);
      if (a > limit) v[i] = limit;
    }
  }
  return v;
}

function nLeft(ux, uz) {
  return [-uz, ux];
}

const NAME_A = ['Bahía', 'Costa', 'Puerto', 'Cumbre', 'Valle', 'Sierra', 'Ribera', 'Cráter', 'Pinar', 'Faro', 'Duna', 'Cañón', 'Cumbre', 'Marea', 'Ceniza', 'Aurora'];
const NAME_B = ['de Neón', 'Roja', 'Nocturna', 'de Cristal', 'Salvaje', 'de Asfalto', 'Eléctrica', 'del Alba', 'Helada', 'Salada', 'de Fuego', 'Plateada', 'Perdida', 'de Medianoche'];

function rejectName(seed, rng) {
  const a = NAME_A[rng.int(0, NAME_A.length - 1)];
  const b = NAME_B[rng.int(0, NAME_B.length - 1)];
  return `Circuito ${a} ${b}`;
}

/**
 * Genera un circuito válido a partir de una semilla.
 * @param {string} seed
 * @param {{ landscape?: string }} [opts]
 */
export function generateTrack(seed, opts = {}) {
  const seedKey = String(seed ?? 'asfalto');
  const rng = new Rng(`${seedKey}:track:v4`);
  const spec = TRACK_SPEC;
  const rejects = {};
  const reject = (why) => {
    rejects[why] = (rejects[why] || 0) + 1;
  };

  for (let attempt = 1; attempt <= spec.maxAttempts; attempt++) {
    // --- 1. Polígono estrellado: vértices ordenados por ángulo ------------
    const n = rng.int(7, 10);
    let gaps = null;
    for (let t = 0; t < 40; t++) {
      const raw = [];
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const w = rng.float(0.62, 1.55);
        raw.push(w);
        sum += w;
      }
      const g = raw.map((w) => (w / sum) * TAU);
      if (g.every((a) => a >= 20 * DEG && a <= 80 * DEG)) {
        gaps = g;
        break;
      }
    }
    if (!gaps) {
      reject('gaps');
      continue;
    }
    const baseR = rng.float(190, 250);
    const stretchX = rng.float(0.94, 1.22);
    const stretchZ = rng.float(0.9, 1.06);
    const a0 = rng.float(0, TAU);
    const pts = [];
    let ang = a0;
    for (let i = 0; i < n; i++) {
      const style = rng.next();
      const factor = style < 0.34 ? rng.float(0.54, 0.7) : style < 0.8 ? rng.float(0.78, 1.05) : rng.float(1.07, 1.3);
      const r = baseR * factor;
      pts.push({ x: Math.cos(ang) * r * stretchX, z: Math.sin(ang) * r * stretchZ });
      ang += gaps[i];
    }

    // --- 2. Aristas y giros de cada vértice -------------------------------
    const edges = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      edges.push({ dx, dz, len, h: Math.atan2(dz, dx), ux: dx / len, uz: dz / len });
    }
    const turns = new Float64Array(n);
    let ok = true;
    let sumTurn = 0;
    for (let i = 0; i < n; i++) {
      const eIn = edges[(i - 1 + n) % n];
      const eOut = edges[i];
      const cross = eIn.ux * eOut.uz - eIn.uz * eOut.ux;
      const dot = eIn.ux * eOut.ux + eIn.uz * eOut.uz;
      const d = Math.atan2(cross, dot);
      turns[i] = d;
      sumTurn += d;
      const deg = Math.abs(d) / DEG;
      if (deg < spec.minCornerAngleDeg || deg > spec.maxCornerAngleDeg) {
        ok = false;
        break;
      }
    }
    if (!ok || Math.abs(Math.abs(sumTurn) - TAU) > 1e-3) {
      reject('angle');
      continue;
    }

    // --- 3. Radios de cada curva según su ángulo --------------------------
    const radii = new Float64Array(n);
    const tans = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const deg = Math.abs(turns[i]) / DEG;
      let r;
      if (deg > 100) r = rng.float(15.6, 26); // horquilla
      else if (deg > 66) r = rng.float(19, 42); // curva media
      else if (deg > 42) r = rng.float(28, 72); // curva rápida
      else r = rng.float(42, 118); // curva de alta velocidad
      radii[i] = r;
      tans[i] = r * Math.tan((deg * DEG) / 2);
    }
    // Ajuste iterativo para que las curvas quepan en sus aristas.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const limit = edges[i].len - spec.minStraight;
        const need = tans[i] + tans[j];
        if (need > limit && need > 0) {
          const s = Math.max(0.05, limit / need);
          radii[i] *= s;
          radii[j] *= s;
          tans[i] = radii[i] * Math.tan((Math.abs(turns[i]) / DEG) * DEG / 2);
          tans[j] = radii[j] * Math.tan((Math.abs(turns[j]) / DEG) * DEG / 2);
        }
      }
    }
    const straights = new Float64Array(n);
    let badRad = false;
    let badStraight = false;
    let mainIdx = 0;
    for (let i = 0; i < n; i++) {
      if (radii[i] < 15.3) badRad = true;
    }
    for (let i = 0; i < n; i++) {
      straights[i] = edges[i].len - tans[i] - tans[(i + 1) % n];
      if (straights[i] < spec.minStraight) badStraight = true;
      if (straights[i] > straights[mainIdx]) mainIdx = i;
    }
    if (badRad) {
      reject('radius');
      continue;
    }
    if (badStraight) {
      reject('shortStraight');
      continue;
    }
    const mainLen = straights[mainIdx];
    if (mainLen < spec.minMainStraight) {
      reject('mainStraight');
      continue;
    }
    if (mainLen > spec.maxStraight) {
      reject('longStraight');
      continue;
    }

    // --- 4. Trazado denso: recta principal + arcos + rectas ---------------
    // s = 0 en el inicio de la recta principal (salida de la curva mainIdx).
    const dense = [];
    let totalLen = 0;
    const cornersOut = [];
    const pushPt = (x, z) => {
      if (dense.length) {
        const last = dense[dense.length - 1];
        const d = Math.hypot(x - last.x, z - last.z);
        if (d < 1e-7) return;
        totalLen += d;
      }
      dense.push({ x, z, s: totalLen });
    };
    // Punto de salida de la curva mainIdx
    {
      const e = edges[mainIdx];
      const p = pts[mainIdx];
      pushPt(p.x + e.ux * tans[mainIdx], p.z + e.uz * tans[mainIdx]);
    }
    for (let k = 1; k <= n; k++) {
      const i = (mainIdx + k) % n;
      const L = straights[(mainIdx + k - 1) % n];
      const p = pts[i];
      // Recta: de la salida anterior a la entrada de la curva i
      const entryX = p.x - edges[(i - 1 + n) % n].ux * tans[i];
      const entryZ = p.z - edges[(i - 1 + n) % n].uz * tans[i];
      const steps = Math.max(1, Math.ceil(L / 1.0));
      const sx = dense[dense.length - 1].x;
      const sz = dense[dense.length - 1].z;
      const straightS0 = totalLen;
      for (let q = 1; q <= steps; q++) {
        const f = q / steps;
        pushPt(sx + (entryX - sx) * f, sz + (entryZ - sz) * f);
      }
      const straightLenActual = totalLen - straightS0;
      // Arco de la curva i
      const uIn = edges[(i - 1 + n) % n];
      const uOut = edges[i];
      const delta = turns[i];
      const sign = Math.sign(delta);
      const nl = nLeft(uIn.ux, uIn.uz);
      const cx = entryX + nl[0] * radii[i] * sign;
      const cz = entryZ + nl[1] * radii[i] * sign;
      const aStart = Math.atan2(entryZ - cz, entryX - cx);
      const arcLen = Math.abs(delta) * radii[i];
      const arcSteps = Math.max(2, Math.ceil(arcLen / 0.75));
      const arcS0 = totalLen;
      for (let q = 1; q <= arcSteps; q++) {
        const a = aStart + (delta * q) / arcSteps;
        pushPt(cx + Math.cos(a) * radii[i], cz + Math.sin(a) * radii[i]);
      }
      const endX = cx + Math.cos(aStart + delta) * radii[i];
      const endZ = cz + Math.sin(aStart + delta) * radii[i];
      // Corregir el último punto para que el cierre sea exacto
      const lastP = dense[dense.length - 1];
      lastP.x = endX;
      lastP.z = endZ;
      // ápex: punto medio del arco
      const aMid = aStart + delta / 2;
      cornersOut.push({
        index: i,
        dir: sign,
        angleDeg: Math.abs(delta) / DEG,
        radius: radii[i],
        sStart: arcS0,
        sEnd: totalLen,
        sApex: arcS0 + arcLen / 2,
        apexX: cx + Math.cos(aMid) * radii[i],
        apexZ: cz + Math.sin(aMid) * radii[i],
        straightBefore: straightLenActual,
      });
    }
    // Cierre: el último punto debe coincidir con el primero
    {
      const first = dense[0];
      const last = dense[dense.length - 1];
      const gap = Math.hypot(first.x - last.x, first.z - last.z);
      if (gap > 0.08) {
        reject('closure');
        continue;
      }
      // No duplicamos el último punto: el cierre es el primero.
      dense.pop();
      // Recalcular longitudes acumuladas reales de la polilínea cerrada
      let acc = 0;
      for (let i = 0; i < dense.length; i++) {
        dense[i].s = acc;
        const b = dense[(i + 1) % dense.length];
        acc += Math.hypot(b.x - dense[i].x, b.z - dense[i].z);
      }
      totalLen = acc;
    }

    if (totalLen < spec.minLength) {
      reject('tooShort');
      continue;
    }
    if (totalLen > spec.maxLength) {
      reject('tooLong');
      continue;
    }

    // --- 5. Remuestreo uniforme por longitud de arco ----------------------
    const N = Math.round(totalLen / spec.sampleStep);
    const ds = totalLen / N;
    const xs = new Float64Array(N);
    const zs = new Float64Array(N);
    {
      let seg = 0;
      for (let j = 0; j < N; j++) {
        const target = j * ds;
        while (seg < dense.length - 1 && dense[seg + 1].s <= target) seg++;
        const a = dense[seg];
        const b = dense[(seg + 1) % dense.length];
        const bS = seg + 1 < dense.length ? b.s : totalLen;
        const f = bS > a.s ? (target - a.s) / (bS - a.s) : 0;
        xs[j] = a.x + (b.x - a.x) * f;
        zs[j] = a.z + (b.z - a.z) * f;
      }
    }
    const tx = new Float64Array(N);
    const tz = new Float64Array(N);
    const nx = new Float64Array(N);
    const nz = new Float64Array(N);
    const kappa = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      const a = (j - 1 + N) % N;
      const b = (j + 1) % N;
      let dx = xs[b] - xs[a];
      let dz = zs[b] - zs[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      tx[j] = dx;
      tz[j] = dz;
      nx[j] = -dz;
      nz[j] = dx;
      // Curvatura de Menger con vecinos a ±4 m
      const i0 = (j - 2 + N) % N;
      const i2 = (j + 2) % N;
      const ax = xs[j] - xs[i0];
      const az = zs[j] - zs[i0];
      const bx = xs[i2] - xs[j];
      const bz = zs[i2] - zs[j];
      const lax = Math.hypot(ax, az);
      const lbx = Math.hypot(bx, bz);
      const lcx = Math.hypot(xs[i2] - xs[i0], zs[i2] - zs[i0]);
      const cross = ax * bz - az * bx;
      kappa[j] = lcx > 1e-6 ? (2 * cross) / (lax * lbx * lcx) : 0;
    }

    // --- 6. Validación geométrica -----------------------------------------
    // 6a. Radio mínimo: ninguna curvatura supera 1 / minCornerRadius.
    let maxK = 0;
    for (let j = 0; j < N; j++) maxK = Math.max(maxK, Math.abs(kappa[j]));
    if (maxK > 1 / spec.minCornerRadius + 1e-4) {
      reject('minRadius');
      continue;
    }
    // 6b. Sin cruces ni pasos estrechos: separación mínima entre zonas no contiguas.
    const sep = spec.minTrackSeparation;
    const minSepSamples = Math.ceil(60 / ds); // 60 m de recorrido
    const cell = 24;
    const grid = new Map();
    const keyOf = (cx, cz) => cx * 73856093 + cz * 19349663;
    let closePass = false;
    for (let j = 0; j < N && !closePass; j++) {
      const cx = Math.floor(xs[j] / cell);
      const cz = Math.floor(zs[j] / cell);
      for (let ox = -1; ox <= 1 && !closePass; ox++) {
        for (let oz = -1; oz <= 1 && !closePass; oz++) {
          const bucket = grid.get(keyOf(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let q = 0; q < bucket.length; q++) {
            const o = bucket[q];
            let sepIdx = Math.abs(o - j);
            sepIdx = Math.min(sepIdx, N - sepIdx);
            if (sepIdx < minSepSamples) continue;
            const ddx = xs[o] - xs[j];
            const ddz = zs[o] - zs[j];
            if (ddx * ddx + ddz * ddz < sep * sep) {
              closePass = true;
              break;
            }
          }
        }
      }
      const k = keyOf(cx, cz);
      let bucket = grid.get(k);
      if (!bucket) grid.set(k, (bucket = []));
      bucket.push(j);
    }
    if (closePass) {
      reject('crossing');
      continue;
    }

    // 6c. Tiempo de vuelta estimado (perfil de velocidad).
    const profile = speedProfile(kappa, ds, spec);
    let lapTime = 0;
    for (let j = 0; j < N; j++) lapTime += ds / profile[j];
    if (lapTime < spec.minLapTime) {
      reject('tooFast');
      continue;
    }
    if (lapTime > spec.maxLapTime) {
      reject('tooSlow');
      continue;
    }

    // --- 7. Línea de meta, parrilla y datos derivados ---------------------
    // La recta principal empieza en s = 0 y mide mainLen.
    const startS = wrapS(mainLen - spec.startLineBeforeT1, totalLen);
    const gridLateral = spec.gridLateral;
    const slots = [];
    for (let row = 0; row < spec.gridRows; row++) {
      for (let side = 0; side < 2; side++) {
        const back = spec.gridBack + row * spec.gridRowGap;
        const s = wrapS(startS - back, totalLen);
        const lateral = (row % 2 === 0 ? -1 : 1) * gridLateral * (side === 0 ? 1 : -1);
        slots.push({ s, lateral, row });
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let j = 0; j < N; j++) {
      if (xs[j] < minX) minX = xs[j];
      if (xs[j] > maxX) maxX = xs[j];
      if (zs[j] < minZ) minZ = zs[j];
      if (zs[j] > maxZ) maxZ = zs[j];
    }
    const vmax = profile.reduce((a, b) => Math.max(a, b), 0);

    return {
      seed: seedKey,
      version: 4,
      landscape: opts.landscape || null,
      name: rejectName(seedKey, rng),
      attempt,
      attempts: attempt,
      length: totalLen,
      N,
      ds,
      halfWidth: spec.halfWidth,
      wallMargin: spec.wallMargin,
      wallOffset: spec.halfWidth + spec.wallMargin,
      x: xs,
      z: zs,
      tx,
      tz,
      nx,
      nz,
      kappa,
      corners: cornersOut,
      startS,
      mainStraightLen: mainLen,
      mainStraightIndex: mainIdx,
      gridSlots: slots,
      bounds: {
        minX,
        maxX,
        minZ,
        maxZ,
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        width: maxX - minX,
        depth: maxZ - minZ,
      },
      estLapTime: lapTime,
      refTopSpeed: vmax,
      stats: {
        corners: n,
        minRadius: 1 / maxK,
        maxStraight: mainLen,
        estLapTime: lapTime,
        estRaceTime: lapTime * 3,
      },
    };
  }
  throw new Error(`No se pudo generar un circuito válido para la semilla "${seedKey}" (${JSON.stringify(rejects)})`);
}

/**
 * Localiza un punto (x, z) sobre el circuito.
 * Devuelve s, offset lateral (positivo hacia la izquierda), índice y marco local.
 */
export function locate(track, x, z, hint = -1) {
  const { x: xs, z: zs, N } = track;
  let best = -1;
  let bestD = Infinity;
  if (hint >= 0) {
    for (let k = -16; k <= 16; k++) {
      const i = (hint + k + N) % N;
      const dx = xs[i] - x;
      const dz = zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const accept = (track.halfWidth + 9) ** 2;
    if (bestD > accept) best = -1;
  }
  if (best < 0) {
    bestD = Infinity;
    // Búsqueda global con salto grueso y refinado
    for (let i = 0; i < N; i += 2) {
      const dx = xs[i] - x;
      const dz = zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    for (let k = -2; k <= 2; k++) {
      const i = (best + k + N) % N;
      const dx = xs[i] - x;
      const dz = zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  const i = best;
  const dx = x - xs[i];
  const dz = z - zs[i];
  const along = dx * track.tx[i] + dz * track.tz[i];
  const lateral = dx * track.nx[i] + dz * track.nz[i];
  const s = wrapS(i * track.ds + along, track.length);
  return { index: i, s, lateral, dist2: bestD };
}

/** Marco (posición, tangente, normal, curvatura) en una distancia s. */
export function frameAt(track, s) {
  const f = wrapS(s, track.length) / track.ds;
  const i0 = Math.floor(f) % track.N;
  const i1 = (i0 + 1) % track.N;
  const t = f - Math.floor(f);
  const tx = track.tx[i0] + (track.tx[i1] - track.tx[i0]) * t;
  const tz = track.tz[i0] + (track.tz[i1] - track.tz[i0]) * t;
  const tl = Math.hypot(tx, tz) || 1;
  const ntx = tx / tl;
  const ntz = tz / tl;
  return {
    x: track.x[i0] + (track.x[i1] - track.x[i0]) * t,
    z: track.z[i0] + (track.z[i1] - track.z[i0]) * t,
    tx: ntx,
    tz: ntz,
    nx: -ntz,
    nz: ntx,
    kappa: track.kappa[i0] + (track.kappa[i1] - track.kappa[i0]) * t,
    heading: Math.atan2(ntz, ntx),
    index: i0,
  };
}

/** Punto del mundo a partir de (s, offset lateral). */
export function pointAt(track, s, lateral = 0) {
  const fr = frameAt(track, s);
  return { x: fr.x + fr.nx * lateral, z: fr.z + fr.nz * lateral, heading: fr.heading, tx: fr.tx, tz: fr.tz, nx: fr.nx, nz: fr.nz, kappa: fr.kappa };
}

/** Semilla de circuito legible a partir de un hash. */
export function seedFromString(input) {
  const words = ['FUEGO', 'NOCHE', 'TURBO', 'RACHA', 'SENDA', 'VÉRTIGO', 'LÍNEA', 'PULSO', 'ÓRBITA', 'BRASA'];
  const h = hashString(input);
  return `${words[h % words.length]}-${((h >>> 8) % 9000) + 1000}`;
}

export function themeForTrack(track, LANDSCAPE_IDS) {
  void LANDSCAPE_IDS;
  if (track.landscape && LANDSCAPES[track.landscape]) return track.landscape;
  const h = hashString(`${track.seed}:theme`);
  return LANDSCAPE_IDS[h % LANDSCAPE_IDS.length];
}
