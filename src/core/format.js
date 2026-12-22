// Formato de carrera y de sala (lógica pura, sin red ni render).
import { hashString } from '../track/rng.js';

export const LAPS = 3;
export const RACE_TIME_CAP = 300; // segundos: ninguna carrera dura más de 5 minutos
export const MAX_GRID = 8;
export const MIN_HUMANS = 1;
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const LANDSCAPES = {
  costa: {
    id: 'costa',
    name: 'Costa nocturna',
    tag: 'Noche junto al mar',
    blurb: 'Paseo marítimo, palmeras y luna sobre el agua.',
    grip: 0.9,
    wet: 0.55,
    accent: '#3fd8ff',
    accent2: '#ff5a8a',
    previewSeed: 'COSTA-2026',
  },
  neon: {
    id: 'neon',
    name: 'Neón bajo la lluvia',
    tag: 'Ciudad, lluvia y neón',
    blurb: 'Rascacielos, rótulos luminosos y asfalto empapado.',
    grip: 0.84,
    wet: 0.95,
    accent: '#ff3df2',
    accent2: '#2de2ff',
    previewSeed: 'NEON-2026',
  },
  desierto: {
    id: 'desierto',
    name: 'Atardecer en el desierto',
    tag: 'Sol, dunas y roca roja',
    blurb: 'Mesas de roca, cactus y un sol enorme en el horizonte.',
    grip: 0.95,
    wet: 0.0,
    accent: '#ff8a3d',
    accent2: '#ffd166',
    previewSeed: 'DESIERTO-2026',
  },
  montana: {
    id: 'montana',
    name: 'Monte al anochecer',
    tag: 'Pinos, niebla y cumbres',
    blurb: 'Bosque de pinos, cumbres nevadas y aire frío.',
    grip: 0.91,
    wet: 0.25,
    accent: '#7ee0c3',
    accent2: '#ff9e7a',
    previewSeed: 'MONTANA-2026',
  },
};
export const LANDSCAPE_IDS = Object.keys(LANDSCAPES);
export const RANDOM_LANDSCAPE = 'random';

export const BOT_NAMES = ['Rayo', 'Nitro', 'Kira', 'Chispa', 'Trueno', 'Vega', 'Óxido', 'Luna', 'Turbo', 'Brasa'];

export const CAR_COLORS = [
  { name: 'Rojo', hex: '#ff3b30' },
  { name: 'Cian', hex: '#26d7f5' },
  { name: 'Lima', hex: '#a8e82b' },
  { name: 'Naranja', hex: '#ff9f1c' },
  { name: 'Rosa', hex: '#ff5aa8' },
  { name: 'Azul', hex: '#4d7dff' },
  { name: 'Blanco', hex: '#eef1f5' },
  { name: 'Amarillo', hex: '#ffd60a' },
];

/** Código de sala de 5 caracteres sin letras/números ambiguos. */
export function makeRoomCode(rng) {
  let out = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(rng.next() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

/** Normaliza lo que escribe el usuario: mayúsculas, sin espacios ni guiones. */
export function normalizeRoomCode(raw) {
  const clean = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .slice(0, ROOM_CODE_LENGTH);
  return clean;
}

export function isValidRoomCode(code) {
  const c = String(code ?? '');
  if (c.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of c) if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/** Semilla de circuito de 6 caracteres para una sala. */
export function makeRoomSeed(rng) {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(rng.next() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

/** Resuelve el paisaje efectivo de la sala (aleatorio = depende de la semilla). */
export function resolveLandscape(choice, seed) {
  if (LANDSCAPES[choice]) return choice;
  const h = hashString(`${seed}:landscape`);
  return LANDSCAPE_IDS[h % LANDSCAPE_IDS.length];
}

export function sanitizeName(raw, fallback = 'Piloto') {
  const n = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
  return n || fallback;
}

export function pickFreeColor(usedHexes = []) {
  const used = new Set(usedHexes);
  const free = CAR_COLORS.find((c) => !used.has(c.hex));
  return (free || CAR_COLORS[0]).hex;
}

export function colorByHex(hex) {
  return CAR_COLORS.find((c) => c.hex === hex) || { name: 'Rojo', hex };
}

/**
 * Construye la parrilla de salida: humanos por orden de llegada y bots
 * rellenando hasta 8 coches si `botFill` está activo (siempre en modo solo).
 * @param {{ players: Array<{id:string,name:string,color:string,joinedAt:number}>, botFill: boolean, seed?: string }} opts
 */
export function buildGrid({ players, botFill, seed = '' }) {
  const humans = [...(players || [])].sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || String(a.id).localeCompare(String(b.id)));
  const grid = [];
  const usedColors = new Set();
  for (const p of humans) {
    if (grid.length >= MAX_GRID) break;
    const color = p.color || pickFreeColor([...usedColors]);
    usedColors.add(color);
    grid.push({ slot: grid.length, id: p.id, name: sanitizeName(p.name), color, isBot: false, botIndex: -1 });
  }
  const fill = botFill || humans.length === 0;
  if (fill) {
    let bi = 0;
    while (grid.length < MAX_GRID) {
      const slot = grid.length;
      const h = hashString(`${seed}:bot:${bi}:${slot}`);
      const skill = 0.87 + ((h % 1000) / 1000) * 0.12; // 0.87 – 0.99
      let color = pickFreeColor([...usedColors]);
      if (usedColors.has(color)) color = CAR_COLORS[slot % CAR_COLORS.length].hex;
      usedColors.add(color);
      grid.push({
        slot,
        id: `bot-${slot}`,
        name: BOT_NAMES[(bi + (seed ? hashString(seed) % 3 : 0)) % BOT_NAMES.length],
        color,
        isBot: true,
        botIndex: bi,
        skill,
      });
      bi++;
    }
  }
  return grid;
}

/** Progreso de carrera en metros (vueltas completadas + distancia desde meta). */
export function racerProgress(racer, trackLength) {
  if (typeof racer.progress === 'number') return racer.progress;
  return (racer.lapsCompleted || 0) * trackLength + (racer.lapDist || 0);
}

/**
 * Clasificación: primero los que han terminado (por tiempo total), después
 * el resto por progreso. Empate -> orden de parrilla.
 */
export function computeStandings(racers, trackLength) {
  return [...racers].sort((a, b) => {
    const af = a.finished ? 0 : 1;
    const bf = b.finished ? 0 : 1;
    if (af !== bf) return af - bf;
    if (a.finished && b.finished) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity) || a.slot - b.slot;
    return racerProgress(b, trackLength) - racerProgress(a, trackLength) || a.slot - b.slot;
  });
}

export function formatTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '—:——.———';
  // Redondeo a milisegundos enteros (evita 58.9 -> "58.899" por coma flotante)
  const totalMs = Math.floor(Math.max(0, sec) * 1000 + 1e-6);
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function formatShortTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const totalMs = Math.floor(Math.max(0, sec) * 1000 + 1e-6);
  const m = Math.floor(totalMs / 60000);
  const s = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}` : `${s}.${String(ms).padStart(3, '0')}`;
}

/** Texto de posición: 1.º, 2.º… */
export function ordinal(n) {
  return `${n}.º`;
}

/** Tiempo máximo estimado de una carrera de 3 vueltas (siempre ≤ 300 s). */
export function estimatedRaceSeconds(track) {
  return Math.min(RACE_TIME_CAP, track.estLapTime * LAPS);
}
