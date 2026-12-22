import { describe, it, expect } from 'vitest';
import { Rng } from '../src/track/rng.js';
import {
  LAPS,
  RACE_TIME_CAP,
  MAX_GRID,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  LANDSCAPES,
  LANDSCAPE_IDS,
  RANDOM_LANDSCAPE,
  makeRoomCode,
  makeRoomSeed,
  normalizeRoomCode,
  isValidRoomCode,
  resolveLandscape,
  sanitizeName,
  pickFreeColor,
  buildGrid,
  computeStandings,
  racerProgress,
  formatTime,
  formatShortTime,
  estimatedRaceSeconds,
  CAR_COLORS,
} from '../src/core/format.js';
import { playersFromPresence, hostIdFromPlayers } from '../src/net/room.js';
import { generateTrack } from '../src/track/generator.js';

describe('formato de sala', () => {
  it('códigos de 5 caracteres sin letras ambiguas y válidos', () => {
    const rng = new Rng('codigos');
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const c = makeRoomCode(rng);
      expect(c).toHaveLength(ROOM_CODE_LENGTH);
      expect(isValidRoomCode(c)).toBe(true);
      expect(c).not.toMatch(/[O0I1]/);
      for (const ch of c) expect(ROOM_CODE_ALPHABET).toContain(ch);
      seen.add(c);
    }
    expect(seen.size).toBeGreaterThan(195); // prácticamente sin colisiones
  });

  it('normaliza lo que escribe el usuario y rechaza códigos inválidos', () => {
    expect(normalizeRoomCode(' ab-cd9 ')).toBe('ABCD9');
    expect(normalizeRoomCode('ab cd e')).toBe('ABCDE');
    expect(normalizeRoomCode('a!b@c#d$e%f')).toBe('ABCDE');
    expect(isValidRoomCode('ABCDE')).toBe(true);
    expect(isValidRoomCode('ABCD')).toBe(false);
    expect(isValidRoomCode('ABCDEF')).toBe(false);
    expect(isValidRoomCode('ABC0E')).toBe(false); // 0 no está en el alfabeto
    expect(isValidRoomCode('ABC1E')).toBe(false);
    expect(isValidRoomCode('abcde')).toBe(false);
    expect(isValidRoomCode('')).toBe(false);
    expect(isValidRoomCode(null)).toBe(false);
  });

  it('semillas de 6 caracteres deterministas y únicas', () => {
    const rng = new Rng('semillas');
    const set = new Set();
    for (let i = 0; i < 100; i++) {
      const s = makeRoomSeed(rng);
      expect(s).toHaveLength(6);
      for (const ch of s) expect(ROOM_CODE_ALPHABET).toContain(ch);
      set.add(s);
    }
    expect(set.size).toBeGreaterThan(95);
  });

  it('paisaje aleatorio se resuelve de forma determinista con la semilla', () => {
    for (const seed of ['ABC234', 'ZZZZZZ', 'Q7W8E9', 'NEON-2026', 'DESIERTO-2026']) {
      const a = resolveLandscape(RANDOM_LANDSCAPE, seed);
      const b = resolveLandscape(RANDOM_LANDSCAPE, seed);
      expect(a).toBe(b);
      expect(LANDSCAPE_IDS).toContain(a);
    }
    expect(resolveLandscape('neon', 'ABC234')).toBe('neon');
    expect(resolveLandscape('desierto', 'ABC234')).toBe('desierto');
    // Basura -> aleatorio determinista
    expect(LANDSCAPE_IDS).toContain(resolveLandscape('no-existe', 'ABC234'));
    const dist = new Set();
    for (let i = 0; i < 80; i++) dist.add(resolveLandscape(RANDOM_LANDSCAPE, `SEED-${i}`));
    expect(dist.size).toBeGreaterThanOrEqual(3);
  });

  it('los 4 paisajes existen con metadatos, agarre y semilla de miniatura', () => {
    expect(LANDSCAPE_IDS).toHaveLength(4);
    for (const id of LANDSCAPE_IDS) {
      const m = LANDSCAPES[id];
      expect(m.name.length).toBeGreaterThan(3);
      expect(m.grip).toBeGreaterThan(0.75);
      expect(m.grip).toBeLessThanOrEqual(1);
      expect(m.previewSeed).toBeTruthy();
      expect(m.accent).toMatch(/^#/);
    }
    expect(LANDSCAPES.neon.wet).toBeGreaterThan(LANDSCAPES.desierto.wet);
  });

  it('nombres saneados y colores libres', () => {
    expect(sanitizeName('  Diego   García  ')).toBe('Diego García');
    expect(sanitizeName('')).toBe('Piloto');
    expect(sanitizeName('1234567890123456')).toHaveLength(12);
    expect(sanitizeName(null, 'X')).toBe('X');
    const c1 = pickFreeColor([]);
    expect(CAR_COLORS.some((c) => c.hex === c1)).toBe(true);
    const c2 = pickFreeColor([c1]);
    expect(c2).not.toBe(c1);
    const all = CAR_COLORS.map((c) => c.hex);
    expect(pickFreeColor(all)).toBe(CAR_COLORS[0].hex);
  });
});

describe('parrilla y clasificación', () => {
  const players = [
    { id: 'c', name: 'Carla', color: '#ff3b30', joinedAt: 300 },
    { id: 'a', name: 'Ana', color: '#26d7f5', joinedAt: 100 },
    { id: 'b', name: 'Beto', color: '#a8e82b', joinedAt: 200 },
  ];

  it('ordena humanos por llegada y rellena con bots hasta 8', () => {
    const grid = buildGrid({ players, botFill: true, seed: 'PARRILLA1' });
    expect(grid).toHaveLength(MAX_GRID);
    expect(grid.slice(0, 3).map((g) => g.id)).toEqual(['a', 'b', 'c']);
    expect(grid.slice(0, 3).every((g) => !g.isBot)).toBe(true);
    expect(grid.slice(3).every((g) => g.isBot)).toBe(true);
    // Colores únicos
    expect(new Set(grid.map((g) => g.color)).size).toBe(MAX_GRID);
    // Habilidad de bots en rango
    for (const b of grid.slice(3)) {
      expect(b.skill).toBeGreaterThanOrEqual(0.87);
      expect(b.skill).toBeLessThanOrEqual(0.99);
    }
    // Hueco de parrilla válido
    grid.forEach((g, i) => expect(g.slot).toBe(i));
  });

  it('sin relleno de bots solo entran humanos (1–8)', () => {
    const grid = buildGrid({ players, botFill: false, seed: 'PARRILLA2' });
    expect(grid).toHaveLength(3);
    expect(grid.every((g) => !g.isBot)).toBe(true);
    // Nunca más de 8 aunque lleguen 12
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: CAR_COLORS[i % 8].hex, joinedAt: i }));
    const g2 = buildGrid({ players: many, botFill: true, seed: 'X' });
    expect(g2).toHaveLength(MAX_GRID);
    // Sin humanos: se llena con bots (modo práctico)
    const g3 = buildGrid({ players: [], botFill: false, seed: 'SOLO' });
    expect(g3).toHaveLength(MAX_GRID);
    expect(g3.every((g) => g.isBot)).toBe(true);
  });

  it('los bots son deterministas por semilla', () => {
    const a = buildGrid({ players, botFill: true, seed: 'MISMA' });
    const b = buildGrid({ players, botFill: true, seed: 'MISMA' });
    expect(a).toEqual(b);
    const c = buildGrid({ players, botFill: true, seed: 'OTRA' });
    expect(c.slice(3).map((x) => x.skill)).not.toEqual(a.slice(3).map((x) => x.skill));
  });

  it('clasificación: terminados por tiempo y resto por progreso', () => {
    const L = 1500;
    const racers = [
      { id: 'a', slot: 0, finished: false, lapsCompleted: 2, lapDist: 400, progress: 3400 },
      { id: 'b', slot: 1, finished: true, finishTime: 190.2 },
      { id: 'c', slot: 2, finished: false, lapsCompleted: 1, lapDist: 900, progress: 2400 },
      { id: 'd', slot: 3, finished: true, finishTime: 184.7 },
      { id: 'e', slot: 4, finished: false, lapsCompleted: 2, lapDist: 400, progress: 3400 },
    ];
    const order = computeStandings(racers, L);
    expect(order.map((r) => r.id)).toEqual(['d', 'b', 'a', 'e', 'c']);
    expect(racerProgress({ lapsCompleted: 2, lapDist: 100 }, L)).toBe(3100);
    expect(racerProgress({ progress: 1234 }, L)).toBe(1234);
  });

  it('tiempos con formato mm:ss.mmm', () => {
    expect(formatTime(0)).toBe('0:00.000');
    expect(formatTime(83.4567)).toBe('1:23.456');
    expect(formatTime(300)).toBe('5:00.000');
    expect(formatTime(null)).toBe('—:——.———');
    expect(formatShortTime(58.9)).toBe('58.900');
    expect(formatShortTime(62.05)).toBe('1:02.050');
    expect(formatShortTime(undefined)).toBe('—');
  });

  it('la estimación de carrera nunca supera 5 minutos', () => {
    expect(LAPS).toBe(3);
    expect(RACE_TIME_CAP).toBe(300);
    expect(estimatedRaceSeconds({ estLapTime: 120 })).toBe(300);
    expect(estimatedRaceSeconds({ estLapTime: 50 })).toBe(150);
    for (let i = 0; i < 15; i++) {
      const t = generateTrack(`EST-${i}`);
      expect(estimatedRaceSeconds(t)).toBeLessThanOrEqual(300);
      expect(estimatedRaceSeconds(t)).toBeLessThan(240);
    }
  });
});

describe('presencia y anfitrión', () => {
  it('extrae jugadores de la presencia y elige anfitrión al más antiguo', () => {
    const state = {
      key1: [{ id: 'b', name: 'Beto', color: '#a8e82b', joinedAt: 200 }],
      key2: [{ id: 'a', name: 'Ana', color: '#26d7f5', joinedAt: 100 }, { id: 'a', name: 'Ana', color: '#26d7f5', joinedAt: 100, ready: true }],
      key3: [{ id: 'c', name: 'Carla', color: '#ff3b30', joinedAt: 300 }],
      vacio: [],
    };
    const players = playersFromPresence(state);
    expect(players.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(players[0].ready).toBe(true);
    expect(hostIdFromPlayers(players)).toBe('a');
    expect(hostIdFromPlayers([])).toBeNull();
    expect(hostIdFromPlayers(playersFromPresence({}))).toBeNull();
  });

  it('si se va el anfitrión, el siguiente más antiguo toma el relevo', () => {
    const before = playersFromPresence({
      a: [{ id: 'a', name: 'Ana', joinedAt: 100 }],
      b: [{ id: 'b', name: 'Beto', joinedAt: 200 }],
      c: [{ id: 'c', name: 'Carla', joinedAt: 300 }],
    });
    expect(hostIdFromPlayers(before)).toBe('a');
    const after = playersFromPresence({
      b: [{ id: 'b', name: 'Beto', joinedAt: 200 }],
      c: [{ id: 'c', name: 'Carla', joinedAt: 300 }],
    });
    expect(hostIdFromPlayers(after)).toBe('b');
  });
});
