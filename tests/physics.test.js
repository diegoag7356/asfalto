import { describe, it, expect } from 'vitest';
import { CarPhysics, CAR_SPEC } from '../src/physics/car.js';
import { Rng } from '../src/track/rng.js';
import { generateTrack } from '../src/track/generator.js';
import { RaceSim, COUNTDOWN_SECONDS } from '../src/game/race.js';
import { BotDriver } from '../src/game/ai.js';
import { buildGrid, LAPS, RACE_TIME_CAP } from '../src/core/format.js';

const DT = 1 / 120;

function drive(car, seconds, input, grip = 0.92) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) car.step(DT, typeof input === 'function' ? input(i) : input, grip);
  return car;
}

describe('física del coche', () => {
  it('acelera con inercia: 0–100 km/h en un tiempo creíble y velocidad punta acotada', () => {
    const car = new CarPhysics({});
    let t100 = null;
    let t = 0;
    for (let i = 0; i < 120 * 45; i++) {
      car.step(DT, { throttle: 1 }, 0.92);
      t += DT;
      if (t100 == null && car.kmh >= 100) t100 = t;
      expect(Number.isFinite(car.x + car.z + car.vx + car.vz)).toBe(true);
    }
    expect(t100).toBeGreaterThan(3.5);
    expect(t100).toBeLessThan(7.5);
    expect(car.kmh).toBeGreaterThan(155);
    expect(car.kmh).toBeLessThan(185);
    expect(car.yawRate).toBeLessThan(0.05); // recta: no gira solo
  });

  it('no gira instantáneo: la dirección tarda en actuar y el coche mantiene inercia lateral', () => {
    const car = new CarPhysics({});
    car.teleport(0, 0, 0, 28);
    car.step(DT, { throttle: 0.3, steer: 1 }, 0.92);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.12); // un solo paso no cambia de rumbo
    drive(car, 0.12, { throttle: 0.3, steer: 1 });
    // El volante va progresivamente: el ángulo aún no es el máximo
    const maxSteerAtSpeed = CAR_SPEC.maxSteerAngle / (1 + 28 * CAR_SPEC.steerSpeedFactor);
    expect(Math.abs(car.steer)).toBeLessThan(maxSteerAtSpeed * 0.6);
  });

  it('frena con fuerza y se detiene sin oscilar', () => {
    const car = new CarPhysics({});
    car.teleport(0, 0, 0, 40);
    const x0 = car.x;
    let t = 0;
    while (car.forwardSpeed > 0.2 && t < 12) {
      car.step(DT, { brake: 1 }, 0.92);
      t += DT;
    }
    const dist = car.x - x0;
    expect(t).toBeGreaterThan(3.2);
    expect(t).toBeLessThan(6.5);
    expect(dist).toBeGreaterThan(60);
    expect(dist).toBeLessThan(120);
    // Al soltar el freno el coche queda parado, sin oscilar
    drive(car, 1, {});
    expect(Math.abs(car.forwardSpeed)).toBeLessThan(0.3);
    // Mantener el freno desde parado engrana la marcha atrás (lenta y acotada)
    const rev = new CarPhysics({});
    drive(rev, 2.5, { brake: 1 });
    expect(rev.forwardSpeed).toBeLessThan(-1.5);
    expect(rev.forwardSpeed).toBeGreaterThan(-12);
    expect(rev.x).toBeLessThan(-1);
  });

  it('en curva lenta y a ritmo normal es estable (no hace trompos solos)', () => {
    for (const [v0, steer] of [
      [13, 0.5],
      [17, 0.4],
      [20, 0.2],
    ]) {
      const car = new CarPhysics({});
      car.teleport(0, 0, 0, v0);
      drive(car, 2.5, { throttle: 0.3, steer }, 0.92);
      expect(Math.abs(car.yawRate)).toBeLessThan(2.2);
      expect(Math.abs(car.slipRear)).toBeLessThan(0.25);
      expect(car.speed).toBeGreaterThan(v0 * 0.55);
      expect(Math.abs(car._v)).toBeLessThan(5); // sin deslizarse de lado
    }
  });

  it('entrar pasado pierde agarre: a exceso de velocidad derrapa o trompea', () => {
    const sane = new CarPhysics({});
    sane.teleport(0, 0, 0, 18);
    drive(sane, 1.6, { throttle: 0.25, steer: 0.55 }, 0.92);
    const fast = new CarPhysics({});
    fast.teleport(0, 0, 0, 36);
    drive(fast, 1.6, { throttle: 0.25, steer: 0.55 }, 0.92);
    const slipSane = Math.abs(sane.slipFront) + Math.abs(sane.slipRear);
    const slipFast = Math.abs(fast.slipFront) + Math.abs(fast.slipRear);
    expect(slipFast).toBeGreaterThan(slipSane * 1.8);
    expect(Math.abs(fast.slipRear)).toBeGreaterThan(0.25);
  });

  it('el freno de mano rompe el agarre trasero y provoca derrape', () => {
    const normal = new CarPhysics({});
    normal.teleport(0, 0, 0, 24);
    drive(normal, 1.0, { steer: 0.7, throttle: 0 }, 0.92);
    const drift = new CarPhysics({});
    drift.teleport(0, 0, 0, 24);
    drive(drift, 0.5, { steer: 0.7, throttle: 0, handbrake: 1 }, 0.92);
    drive(drift, 0.5, { steer: 0.7, throttle: 0 }, 0.92);
    expect(Math.abs(drift.slipRear)).toBeGreaterThan(Math.abs(normal.slipRear));
    expect(Math.abs(drift.heading)).toBeGreaterThan(Math.abs(normal.heading));
    expect(Math.abs(drift.lateralSpeed)).toBeGreaterThan(Math.abs(normal.lateralSpeed));
  });

  it('menos agarre (lluvia): frena más tarde y la curva se abre (subviraje)', () => {
    const brakeDist = (grip) => {
      const car = new CarPhysics({});
      car.teleport(0, 0, 0, 40);
      let t = 0;
      while (car.forwardSpeed > 0.5 && t < 15) {
        car.step(DT, { brake: 1 }, grip);
        t += DT;
      }
      return { d: car.x, t };
    };
    const dryB = brakeDist(0.98);
    const wetB = brakeDist(0.82);
    expect(wetB.d).toBeGreaterThan(dryB.d + 8); // ~16 m más de frenada
    expect(wetB.t).toBeGreaterThan(dryB.t + 0.4);

    // Misma entrada de volante: con menos agarre el coche gira menos (línea más ancha)
    const corner = (grip) => {
      const car = new CarPhysics({});
      car.teleport(0, 0, 0, 24);
      let maxLat = 0;
      for (let i = 0; i < 120 * 1.2; i++) {
        car.step(DT, { steer: 0.45, throttle: 0.2 }, grip);
        maxLat = Math.max(maxLat, Math.abs(car.lateralSpeed));
      }
      return { heading: Math.abs(car.heading), maxLat };
    };
    const dryC = corner(0.98);
    const wetC = corner(0.82);
    expect(wetC.heading).toBeLessThan(dryC.heading * 0.92);
    expect(wetC.maxLat).toBeLessThan(dryC.maxLat);
  });

  it('resiste 60 s de entradas aleatorias sin NaN ni velocidades imposibles', () => {
    const rng = new Rng('fuzz-fisica');
    const car = new CarPhysics({});
    let input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    let maxSpeed = 0;
    for (let i = 0; i < 120 * 60; i++) {
      if (i % 35 === 0) {
        input = { throttle: rng.float(0, 1), brake: rng.chance(0.22) ? rng.float(0, 1) : 0, steer: rng.float(-1, 1), handbrake: rng.chance(0.06) ? 1 : 0 };
      }
      car.step(DT, input, rng.chance(0.02) ? 0.82 : 0.92);
      maxSpeed = Math.max(maxSpeed, car.speed);
      expect(Number.isFinite(car.x + car.z + car.vx + car.vz + car.yawRate)).toBe(true);
    }
    expect(maxSpeed).toBeLessThan(62);
  });
});

describe('carrera completa (formato, vueltas y bots)', () => {
  function runBotRace(seed, localBotSkill = 0.95, landscape = 'costa') {
    const track = generateTrack(seed, { landscape });
    const grid = buildGrid({ players: [{ id: 'me', name: 'Yo', color: '#ff3b30', joinedAt: 1 }], botFill: true, seed });
    const sim = new RaceSim({ track, grid, landscape, localId: 'me', simBots: true });
    const driver = new BotDriver(track, sim.grip, localBotSkill, 5);
    const dt = 1 / 60;
    let t = 0;
    const events = [];
    while (t < RACE_TIME_CAP + 12) {
      sim.setLocalInput(driver.control(sim.local.car, sim.local, sim.racers));
      sim.advance(dt);
      t += dt;
      for (const e of sim.drainEvents()) events.push(e);
      if (sim.racers.every((r) => r.finished)) break;
      if (sim.state === 'timeup') break;
    }
    return { track, sim, events, t };
  }

  it('siempre 3 vueltas: los 8 coches terminan y la carrera dura menos de 5 minutos', () => {
    for (const seed of ['CARRERA-A', 'CARRERA-B', 'CARRERA-C']) {
      const { sim, events, t, track } = runBotRace(seed);
      expect(LAPS).toBe(3);
      expect(sim.state).not.toBe('timeup');
      expect(t).toBeLessThan(RACE_TIME_CAP);
      const finishers = sim.racers.filter((r) => r.finished);
      expect(finishers.length).toBe(8);
      for (const r of finishers) {
        expect(r.lapsCompleted).toBe(3);
        expect(r.crossings).toBe(4); // 1 cruce inicial + 3 vueltas
        expect(r.finishTime).toBeLessThan(RACE_TIME_CAP);
        expect(r.bestLap).toBeGreaterThan(20);
        expect(r.bestLap).toBeLessThan(110);
      }
      // 8 eventos de meta y clasificación ordenada por tiempo
      expect(events.filter((e) => e.type === 'finish').length).toBe(8);
      const order = sim.results();
      for (let i = 1; i < order.length; i++) {
        expect(order[i].finishTime).toBeGreaterThanOrEqual(order[i - 1].finishTime - 1e-6);
      }
      // Los coches no se salen de la pista
      for (const r of sim.racers) {
        expect(Math.abs(r.lateral)).toBeLessThanOrEqual(track.halfWidth + 0.05);
      }
    }
  });

  it('el tope de 5 minutos corta la carrera aunque nadie termine', () => {
    const track = generateTrack('TOPE-5MIN', { landscape: 'costa' });
    const grid = buildGrid({ players: [{ id: 'me', name: 'Yo', color: '#ff3b30', joinedAt: 1 }], botFill: false, seed: 'TOPE-5MIN' });
    const sim = new RaceSim({ track, grid, landscape: 'costa', localId: 'me', simBots: true, startIn: 0.05 });
    const dt = 1 / 60;
    let t = 0;
    let timeup = false;
    while (t < 320) {
      sim.setLocalInput({ throttle: 0, brake: 1, steer: 0 }); // el jugador no se mueve
      sim.advance(dt);
      t += dt;
      for (const e of sim.drainEvents()) if (e.type === 'timeup') timeup = true;
      if (sim.state === 'timeup') break;
    }
    expect(timeup).toBe(true);
    expect(sim.raceClock).toBe(RACE_TIME_CAP);
    expect(t).toBeLessThan(RACE_TIME_CAP + COUNTDOWN_SECONDS + 2);
    // El jugador parado no ha terminado y queda último
    expect(sim.local.finished).toBe(false);
    expect(sim.results().at(-1).id).toBe('me');
  });

  it('cuenta atrás: los coches no se mueven hasta la salida', () => {
    const track = generateTrack('SALIDA-1', { landscape: 'montana' });
    const grid = buildGrid({ players: [{ id: 'me', name: 'Yo', color: '#ff3b30', joinedAt: 1 }], botFill: true, seed: 'SALIDA-1' });
    const sim = new RaceSim({ track, grid, landscape: 'montana', localId: 'me', simBots: true, startIn: 3.6 });
    const start = sim.racers.map((r) => ({ x: r.x, z: r.z }));
    for (let i = 0; i < 60; i++) {
      sim.setLocalInput({ throttle: 1, brake: 0, steer: 0 });
      sim.advance(1 / 60);
    }
    expect(sim.state).toBe('countdown');
    sim.racers.forEach((r, i) => {
      expect(Math.hypot(r.x - start[i].x, r.z - start[i].z)).toBeLessThan(0.05);
    });
    let went = false;
    for (let i = 0; i < 60 * 5; i++) {
      sim.setLocalInput({ throttle: 1, brake: 0, steer: 0 });
      sim.advance(1 / 60);
      for (const e of sim.drainEvents()) if (e.type === 'go') went = true;
      if (went) break;
    }
    expect(went).toBe(true);
    expect(sim.state).toBe('racing');
  });

  it('los muros contienen al coche y le hacen perder velocidad', () => {
    const track = generateTrack('MURO-1', { landscape: 'neon' });
    const grid = buildGrid({ players: [{ id: 'me', name: 'Yo', color: '#ff3b30', joinedAt: 1 }], botFill: false, seed: 'MURO-1' });
    const sim = new RaceSim({ track, grid, landscape: 'neon', localId: 'me', simBots: false, startIn: 0.01 });
    sim.advance(0.05);
    sim.local.car.teleport(sim.local.x, sim.local.z, sim.local.heading, 30);
    // Girar fuerte hacia el muro
    let hit = false;
    for (let i = 0; i < 60 * 6; i++) {
      sim.setLocalInput({ throttle: 0.6, brake: 0, steer: i < 60 ? 1 : 0 });
      sim.advance(1 / 60);
      for (const e of sim.drainEvents()) if (e.type === 'wall') hit = true;
      expect(Math.abs(sim.local.lateral)).toBeLessThanOrEqual(track.halfWidth - 1.0);
    }
    expect(hit).toBe(true);
    expect(Number.isFinite(sim.local.x + sim.local.z)).toBe(true);
  });

  it('los estados remotos actualizan la clasificación (formato online)', () => {
    const track = generateTrack('ONLINE-1', { landscape: 'costa' });
    const grid = buildGrid({
      players: [
        { id: 'me', name: 'Yo', color: '#ff3b30', joinedAt: 1 },
        { id: 'amigo', name: 'Amigo', color: '#26d7f5', joinedAt: 2 },
      ],
      botFill: true,
      seed: 'ONLINE-1',
    });
    // Anfitrión: simula bots y su coche; el amigo es fantasma
    const host = new RaceSim({ track, grid, landscape: 'costa', localId: 'me', simBots: true, startIn: 0.01 });
    host.advance(0.05);
    expect(host.byId.get('amigo').ghost).toBe(true);
    const L = track.length;
    // El amigo va primero: 1 vuelta completa y media
    host.applyRemoteState('amigo', { i: 'amigo', x: 0, z: 0, h: 0, sp: 30, s: (track.startS + 1.5 * L) % L, ld: 0.5 * L, cp: 2, fin: 0 });
    host.advance(1 / 60);
    expect(host.byId.get('amigo').lapsCompleted).toBe(1);
    expect(host.standings[0].id).toBe('amigo');
    // Termina
    host.applyRemoteState('amigo', { i: 'amigo', x: 0, z: 0, h: 0, sp: 30, s: track.startS + 5, ld: 5, cp: 4, fin: 1, ft: 120.5, bl: 39.2 });
    host.advance(1 / 60);
    expect(host.byId.get('amigo').finished).toBe(true);
    expect(host.byId.get('amigo').finishTime).toBe(120.5);
    expect(host.standings[0].id).toBe('amigo');
    // Si se va el amigo, desaparece de la carrera
    host.removeRacer('amigo');
    expect(host.byId.has('amigo')).toBe(false);
    expect(host.racers.some((r) => r.id === 'amigo')).toBe(false);
    expect(host.racers.length).toBe(7);
  });
});
