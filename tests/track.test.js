import { describe, it, expect } from 'vitest';
import { generateTrack, TRACK_SPEC, locate, frameAt, wrapS, wrapDelta } from '../src/track/generator.js';
import { LANDSCAPES, LANDSCAPE_IDS } from '../src/core/format.js';

function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}

/**
 * Comprueba de forma independiente que un circuito cumple todas las reglas.
 * Acumula los mínimos/máximos en bucles y hace los expect al final (rápido).
 */
function validateTrack(t) {
  expect(t.N).toBeGreaterThan(500);
  expect(t.x.length).toBe(t.N);
  expect(t.length).toBeGreaterThanOrEqual(TRACK_SPEC.minLength);
  expect(t.length).toBeLessThanOrEqual(TRACK_SPEC.maxLength);

  // Longitud y cierre del bucle
  let sum = 0;
  let minSeg = Infinity;
  let maxSeg = 0;
  for (let i = 0; i < t.N; i++) {
    const j = (i + 1) % t.N;
    const d = dist(t.x[i], t.z[i], t.x[j], t.z[j]);
    minSeg = Math.min(minSeg, d);
    maxSeg = Math.max(maxSeg, d);
    sum += d;
  }
  expect(minSeg).toBeGreaterThan(1.2);
  expect(maxSeg).toBeLessThan(2.8);
  expect(Math.abs(sum - t.length)).toBeLessThan(0.5);

  // Curvatura: radio mínimo controlado
  let maxK = 0;
  for (let i = 0; i < t.N; i++) maxK = Math.max(maxK, Math.abs(t.kappa[i]));
  expect(1 / maxK).toBeGreaterThanOrEqual(TRACK_SPEC.minCornerRadius - 0.05);
  expect(t.stats.minRadius).toBeGreaterThanOrEqual(TRACK_SPEC.minCornerRadius - 0.05);

  // Curvas con sentido: ángulo acotado y radios finitos
  expect(t.corners.length).toBeGreaterThanOrEqual(7);
  expect(t.corners.length).toBeLessThanOrEqual(10);
  let totalTurn = 0;
  for (const c of t.corners) {
    expect(c.angleDeg).toBeGreaterThanOrEqual(TRACK_SPEC.minCornerAngleDeg - 0.01);
    expect(c.angleDeg).toBeLessThanOrEqual(TRACK_SPEC.maxCornerAngleDeg + 0.01);
    expect(c.radius).toBeGreaterThanOrEqual(15.2);
    expect(1 / c.radius).toBeLessThanOrEqual(1 / TRACK_SPEC.minCornerRadius + 0.02);
    totalTurn += c.dir * c.angleDeg;
  }
  expect(Math.abs(Math.abs(totalTurn) - 360)).toBeLessThan(0.5);

  // Rectas: ni infinitas ni inexistentes
  let maxStraight = 0;
  for (const c of t.corners) {
    expect(c.straightBefore).toBeGreaterThanOrEqual(TRACK_SPEC.minStraight - 0.5);
    expect(c.straightBefore).toBeLessThanOrEqual(TRACK_SPEC.maxStraight + 1);
    maxStraight = Math.max(maxStraight, c.straightBefore);
  }
  expect(t.mainStraightLen).toBeCloseTo(maxStraight, 1);
  expect(t.mainStraightLen).toBeGreaterThanOrEqual(TRACK_SPEC.minMainStraight);
  expect(t.mainStraightLen).toBeLessThanOrEqual(TRACK_SPEC.maxStraight + 1);

  // Sin cruces ni pasos estrechos: separación mínima entre zonas no contiguas
  const minSepSamples = Math.ceil(55 / t.ds);
  let minSep = Infinity;
  const xs = t.x;
  const zs = t.z;
  const N = t.N;
  for (let i = 0; i < N; i++) {
    const xi = xs[i];
    const zi = zs[i];
    for (let j = i + minSepSamples; j < N; j++) {
      if (N - (j - i) < minSepSamples) continue;
      const dx = xs[j] - xi;
      const dz = zs[j] - zi;
      const d2 = dx * dx + dz * dz;
      if (d2 < minSep) minSep = d2;
    }
  }
  expect(Math.sqrt(minSep)).toBeGreaterThanOrEqual(TRACK_SPEC.minTrackSeparation - 0.01);

  // Curvatura suave: sin cambios bruscos de radio entre muestras contiguas
  let maxKJump = 0;
  for (let i = 0; i < N; i++) {
    maxKJump = Math.max(maxKJump, Math.abs(t.kappa[(i + 1) % N] - t.kappa[i]));
  }
  expect(maxKJump).toBeLessThan(0.04);

  // Tiempo estimado: 3 vueltas siempre por debajo de 5 minutos
  expect(t.estLapTime).toBeGreaterThanOrEqual(TRACK_SPEC.minLapTime);
  expect(t.estLapTime).toBeLessThanOrEqual(TRACK_SPEC.maxLapTime);
  expect(t.estLapTime * 3).toBeLessThan(300);
  expect(t.estLapTime * 3 * 1.3).toBeLessThan(300); // incluso un piloto lento

  // Parrilla: 8 coches dentro de la calzada y antes de la línea de meta
  expect(t.gridSlots.length).toBe(8);
  for (const slot of t.gridSlots) {
    expect(Math.abs(slot.lateral)).toBeLessThan(t.halfWidth - 1.5);
    const back = wrapS(t.startS - slot.s, t.length);
    expect(back).toBeGreaterThan(5);
    expect(back).toBeLessThan(t.mainStraightLen - 10);
  }
  // Anchura suficiente para adelantar (dos coches de 1,9 m + margen)
  expect(t.halfWidth * 2).toBeGreaterThanOrEqual(11);
  expect(t.seed).toBeTruthy();
  return true;
}

describe('generador de circuitos por semilla', () => {
  it('es determinista: misma semilla -> mismo circuito exacto', () => {
    const a = generateTrack('SALA-XYZ');
    const b = generateTrack('SALA-XYZ');
    expect(a.name).toBe(b.name);
    expect(a.length).toBe(b.length);
    expect(a.attempts).toBe(b.attempts);
    expect(a.startS).toBe(b.startS);
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(Array.from(a.z)).toEqual(Array.from(b.z));
    expect(Array.from(a.kappa)).toEqual(Array.from(b.kappa));
    const c = generateTrack('SALA-XYW');
    expect(c.name === a.name && c.length === a.length && c.startS === a.startS).toBe(false);
  });

  it('genera 80 circuitos válidos seguidos (sin fallos ni reintentos infinitos)', () => {
    let maxAttempts = 0;
    for (let i = 0; i < 80; i++) {
      const t = generateTrack(`STRESS-${i}`);
      validateTrack(t);
      maxAttempts = Math.max(maxAttempts, t.attempts);
    }
    expect(maxAttempts).toBeLessThan(TRACK_SPEC.maxAttempts);
  });

  it('los cuatro paisajes tienen semilla de miniatura con circuito válido', () => {
    for (const id of LANDSCAPE_IDS) {
      const t = generateTrack(LANDSCAPES[id].previewSeed, { landscape: id });
      validateTrack(t);
      expect(t.landscape).toBe(id);
    }
  });

  it('semillas de sala de 6 caracteres producen circuitos distintos y válidos', () => {
    const seeds = ['AB2CD3', 'ZZZZZZ', 'A1B2C3', 'QWERTY', '7XK9PM'];
    const names = new Set();
    for (const s of seeds) {
      const t = generateTrack(s);
      validateTrack(t);
      names.add(`${t.name}-${Math.round(t.length)}`);
    }
    expect(names.size).toBeGreaterThanOrEqual(4);
  });

  it('locate() y frameAt() son coherentes con la línea central', () => {
    const t = generateTrack('LOCATE-1');
    for (let k = 0; k < 40; k++) {
      const s = (k / 40) * t.length;
      const fr = frameAt(t, s);
      const x = fr.x + fr.nx * 3.2;
      const z = fr.z + fr.nz * 3.2;
      const loc = locate(t, x, z, -1);
      expect(Math.abs(loc.lateral - 3.2)).toBeLessThan(0.05);
      const ds = Math.abs(wrapDelta(loc.s - s, t.length));
      expect(ds).toBeLessThan(0.2);
      // el hint local también encuentra la proyección
      const fr2 = frameAt(t, wrapS(s + 0.3, t.length));
      const loc2 = locate(t, fr2.x, fr2.z, fr2.index);
      expect(Math.abs(loc2.lateral)).toBeLessThan(0.02);
    }
  });
});
