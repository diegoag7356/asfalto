// Núcleo de la carrera: estado, física a paso fijo, vueltas, posiciones,
// muros, choques y final. No depende del render ni de la red (se puede probar
// en Node), de modo que local, bots y online comparten exactamente las reglas.
import { CarPhysics, CAR_SPEC } from '../physics/car.js';
import { locate, frameAt, wrapDelta, wrapS } from '../track/generator.js';
import { LAPS, RACE_TIME_CAP, computeStandings } from '../core/format.js';
import { LANDSCAPES } from '../core/format.js';
import { BotDriver } from './ai.js';

export const FIXED_DT = 1 / 120;
export const COUNTDOWN_SECONDS = 3.6;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export class RaceSim {
  /**
   * @param {object} opts
   * @param {object} opts.track
   * @param {Array} opts.grid lista de buildGrid(): {slot,id,name,color,isBot,skill}
   * @param {string} opts.landscape id de paisaje
   * @param {string} opts.localId id del jugador local
   * @param {boolean} [opts.simBots] simular bots en este cliente
   * @param {number} [opts.startIn] segundos hasta la salida (cuenta atrás)
   * @param {number} [opts.laps]
   */
  constructor({ track, grid, landscape = 'costa', localId, simBots = true, startIn = COUNTDOWN_SECONDS, laps = LAPS }) {
    this.track = track;
    this.landscape = landscape;
    this.grip = (LANDSCAPES[landscape] || LANDSCAPES.costa).grip;
    this.localId = localId;
    this.laps = laps;
    this.timeCap = RACE_TIME_CAP;
    this.state = 'countdown'; // countdown | racing | timeup
    this.countdown = startIn;
    this.raceClock = 0;
    this.acc = 0;
    this.events = [];
    this.racers = [];
    this.byId = new Map();
    this.ghosts = new Map(); // coches remotos (no simulados): id -> {x,z,heading,vx,vz}

    for (const g of grid) {
      const isLocal = g.id === localId;
      const simulated = isLocal || (g.isBot && simBots) || (!g.isBot && g.id === localId);
      const slot = track.gridSlots[g.slot % track.gridSlots.length];
      const fr = frameAt(track, slot.s);
      const x = fr.x + fr.nx * slot.lateral;
      const z = fr.z + fr.nz * slot.lateral;
      const heading = fr.heading;
      const racer = {
        id: g.id,
        slot: g.slot,
        name: g.name,
        color: g.color,
        isBot: !!g.isBot,
        isLocal,
        simulated: simulated && (isLocal || g.isBot),
        skill: g.skill ?? 0.93,
        car: null,
        bot: null,
        x,
        z,
        heading,
        speed: 0,
        vx: 0,
        vz: 0,
        kmh: 0,
        steer: 0,
        slide: 0,
        wheelspin: 0,
        slipRear: 0,
        throttle: 0,
        brake: 0,
        s: slot.s,
        lateral: slot.lateral,
        hint: -1,
        lapDist: 0,
        crossings: 0,
        lapsCompleted: 0,
        lapStart: 0,
        lastLap: null,
        bestLap: null,
        finished: false,
        finishTime: null,
        progress: 0,
        stuckTime: 0,
        wrongWayTime: 0,
        wrongWay: false,
        scrape: 0,
        finishRank: null,
      };
      if (racer.simulated) {
        racer.car = new CarPhysics({ x, z, heading });
        if (racer.isBot) {
          racer.bot = new BotDriver(track, this.grip, racer.skill, g.botIndex ?? g.slot);
        }
      } else {
        // Humano remoto: lo mueve la red; aquí solo guardamos su estado
        racer.ghost = true;
      }
      racer.lapDist = wrapS(racer.s - track.startS, track.length);
      racer.progress = racer.lapDist - track.length;
      this.racers.push(racer);
      this.byId.set(racer.id, racer);
      if (!racer.simulated) this.ghosts.set(racer.id, racer);
    }
    this.local = this.byId.get(localId) || null;
    this.standings = computeStandings(this.racers, track.length);
    this.finishCount = 0;
  }

  emit(type, data) {
    this.events.push({ type, ...data });
  }

  drainEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  setLocalInput(input) {
    this._input = input;
  }

  /** Estado remoto de un humano (paquete de red). */
  applyRemoteState(id, st) {
    const r = this.byId.get(id);
    if (!r || !r.ghost) return;
    r.x = st.x;
    r.z = st.z;
    r.heading = st.h;
    r.speed = st.sp ?? r.speed;
    r.s = st.s ?? r.s;
    r.lapDist = st.ld ?? r.lapDist;
    r.crossings = st.cp ?? r.crossings;
    r.lapsCompleted = Math.max(0, r.crossings - 1);
    r.lastLap = st.ll ?? r.lastLap;
    r.bestLap = st.bl ?? r.bestLap;
    r.finished = !!st.fin;
    r.finishTime = st.ft ?? null;
    if (st.st != null) r.steer = st.st * CAR_SPEC.maxSteerAngle;
    if (st.br != null) r.brake = st.br;
    r.lateral = 0;
    if (!r.finished) {
      r.progress = r.lapsCompleted * this.track.length + r.lapDist;
    } else {
      r.progress = (this.laps + 1) * this.track.length;
    }
    if (r.finished && r.finishRank == null) {
      r.finishRank = ++this.finishCount;
    }
  }

  /** Estado remoto de un bot (lo simula el anfitrión). */
  applyBotState(id, st) {
    const r = this.byId.get(id);
    if (!r || !r.isBot || r.simulated) return;
    r.x = st.x;
    r.z = st.z;
    r.heading = st.h;
    r.speed = st.sp ?? r.speed;
    r.s = st.s ?? r.s;
    r.lapDist = st.ld ?? r.lapDist;
    r.crossings = st.cp ?? r.crossings;
    r.lapsCompleted = Math.max(0, r.crossings - 1);
    r.lastLap = st.ll ?? r.lastLap;
    r.bestLap = st.bl ?? r.bestLap;
    r.finished = !!st.fin;
    r.finishTime = st.ft ?? null;
    r.steer = st.st ?? 0;
    r.brake = st.br ?? 0;
    if (!r.finished) r.progress = r.lapsCompleted * this.track.length + r.lapDist;
    else r.progress = (this.laps + 1) * this.track.length;
    if (r.finished && r.finishRank == null) r.finishRank = ++this.finishCount;
  }

  /**
   * Avanza la simulación dtReal segundos (tiempo real del frame).
   * @param {number} dtReal
   * @returns {boolean} true si la carrera sigue activa
   */
  advance(dtReal) {
    const dt = clamp(dtReal, 0, 0.1);
    if (this.state === 'countdown') {
      this.countdown -= dt;
      if (this.countdown > 0) return true;
      // Empieza la carrera: arrastramos el pequeño resto para no perder tiempo
      const carry = -this.countdown;
      this.countdown = 0;
      this.state = 'racing';
      this.raceClock = carry;
      this.emit('go');
      this.acc += carry;
    } else if (this.state === 'racing') {
      this.raceClock += dt;
      if (this.raceClock >= this.timeCap) {
        this.raceClock = this.timeCap;
        this.state = 'timeup';
        this.emit('timeup');
      }
    }
    if (this.state !== 'racing' && this.state !== 'timeup') return true;

    this.acc += dt;
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 24) {
      this.acc -= FIXED_DT;
      steps++;
      this._fixedStep(FIXED_DT);
      if (this.state === 'timeup') break;
    }
    if (steps >= 24) this.acc = 0;
    this.standings = computeStandings(this.racers, this.track.length);
    return this.state === 'racing';
  }

  _fixedStep(dt) {
    const track = this.track;
    const L = track.length;
    const racing = this.state === 'racing';
    const sims = this.racers.filter((r) => r.simulated && r.car);

    // 1. Entradas y física
    for (const r of sims) {
      let input;
      if (!racing) {
        // Durante la cuenta atrás: freno a fondo
        input = { throttle: 0, brake: 1, steer: 0, handbrake: 1 };
      } else if (r.finished) {
        // Tras la meta: piloto automático suave dando una vuelta de enfriamiento
        if (!r.cruiseBot) r.cruiseBot = new BotDriver(track, this.grip, 0.8, r.slot + 3);
        input = r.cruiseBot.control(r.car, r, this.racers, 0.42);
      } else if (r.isLocal) {
        input = this._input || {};
      } else if (r.bot) {
        input = r.bot.control(r.car, r, this.racers, 1);
      } else {
        input = {};
      }
      if (input.reset) {
        this.resetRacer(r);
        input = { ...input, reset: false };
      }
      r.throttle = input.throttle ?? 0;
      r.brake = input.brake ?? 0;
      r.car.step(dt, input, this.grip);
      r.x = r.car.x;
      r.z = r.car.z;
      r.heading = r.car.heading;
      r.speed = r.car.speed;
      r.vx = r.car.vx;
      r.vz = r.car.vz;
      r.kmh = r.car.kmh;
      r.steer = r.car.steer;
      r.slide = r.car.slide;
      r.wheelspin = r.car.wheelspin;
      r.slipRear = r.car.slipRear;
    }

    // 2. Colocación en pista, muros y vueltas
    for (const r of sims) {
      this._placeOnTrack(r);
      if (racing) this._resolveWalls(r);
      if (racing) this._lapLogic(r, dt);
      if (racing && !r.finished) this._stuckLogic(r, dt);
    }

    // 3. Choques coche-coche entre simulados
    if (racing) {
      for (let i = 0; i < sims.length; i++) {
        for (let j = i + 1; j < sims.length; j++) {
          this._collide(sims[i], sims[j], dt, 1);
        }
      }
      // 4. Choques con coches fantasma (remotos)
      for (const r of sims) {
        for (const g of this.ghosts.values()) {
          this._collideGhost(r, g);
        }
      }
    }
  }

  _placeOnTrack(r) {
    const loc = locate(this.track, r.x, r.z, r.hint);
    r.hint = loc.index;
    r.s = loc.s;
    r.lateral = loc.lateral;
  }

  _resolveWalls(r) {
    const track = this.track;
    const limit = track.halfWidth - 1.02;
    if (Math.abs(r.lateral) <= limit) {
      r.scrape *= 0.9;
      return;
    }
    const side = Math.sign(r.lateral);
    const fr = frameAt(track, r.s);
    const nx = fr.nx * side;
    const nz = fr.nz * side;
    const pen = Math.abs(r.lateral) - limit;
    const car = r.car;
    car.x -= nx * pen;
    car.z -= nz * pen;
    r.x = car.x;
    r.z = car.z;
    r.lateral = side * limit; // telemetría coherente con la posición corregida
    const vOut = car.vx * nx + car.vz * nz;
    if (vOut > 0) {
      // Rebote pequeño + pérdida de velocidad por el roce con el muro
      car.vx -= nx * vOut * 1.2;
      car.vz -= nz * vOut * 1.2;
      const scrub = clamp(0.02 + vOut * 0.035, 0.02, 0.32);
      car.vx *= 1 - scrub;
      car.vz *= 1 - scrub;
      car.yawRate *= 0.5;
      r.scrape = clamp(0.35 + vOut * 0.08, 0, 1);
      if (vOut > 2.5) this.emit('wall', { id: r.id, impact: vOut, x: r.x, z: r.z });
    }
  }

  _collide(a, b, dt, restitution) {
    void dt;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const minDist = CAR_SPEC.colliderRadius * 2;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist || d2 < 1e-6) return;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    const overlap = minDist - d;
    a.car.x -= nx * overlap * 0.5;
    a.car.z -= nz * overlap * 0.5;
    b.car.x += nx * overlap * 0.5;
    b.car.z += nz * overlap * 0.5;
    a.x = a.car.x;
    a.z = a.car.z;
    b.x = b.car.x;
    b.z = b.car.z;
    const rvx = b.car.vx - a.car.vx;
    const rvz = b.car.vz - a.car.vz;
    const vN = rvx * nx + rvz * nz;
    if (vN < 0) {
      const j = (-(1 + restitution) * vN) / 2;
      a.car.vx -= nx * j;
      a.car.vz -= nz * j;
      b.car.vx += nx * j;
      b.car.vz += nz * j;
      // Pequeño giro por golpe lateral
      const side = a.heading - Math.atan2(nz, nx);
      const bump = Math.sin(side) * Math.abs(vN) * 0.012;
      a.car.yawRate += bump;
      b.car.yawRate -= bump;
      if (Math.abs(vN) > 2) {
        this.emit('bump', { a: a.id, b: b.id, impact: Math.abs(vN) });
      }
    }
  }

  _collideGhost(r, g) {
    const dx = r.x - g.x;
    const dz = r.z - g.z;
    const minDist = CAR_SPEC.colliderRadius * 2.05;
    const d2 = dx * dx + dz * dz;
    if (d2 >= minDist * minDist || d2 < 1e-6) return;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    const overlap = minDist - d;
    r.car.x += nx * overlap;
    r.car.z += nz * overlap;
    const vOut = r.car.vx * nx + r.car.vz * nz;
    if (vOut < 0) {
      r.car.vx -= nx * vOut * 1.1;
      r.car.vz -= nz * vOut * 1.1;
    }
  }

  _lapLogic(r, dt) {
    const track = this.track;
    const L = track.length;
    const lapDist = wrapS(r.s - track.startS, L);
    const before = r.lapDist;
    r.lapDist = lapDist;
    if (r.finished) return;
    const diff = lapDist - before;
    if (diff < -L / 2) {
      // Cruce de meta hacia delante
      r.crossings += 1;
      if (r.crossings >= 2) {
        const lt = this.raceClock - r.lapStart;
        r.lastLap = lt;
        r.bestLap = r.bestLap == null ? lt : Math.min(r.bestLap, lt);
        r.lapStart = this.raceClock;
        r.lapsCompleted = r.crossings - 1;
        if (r.lapsCompleted >= this.laps) {
          r.lapsCompleted = this.laps;
          r.finished = true;
          r.finishTime = this.raceClock;
          if (r.finishRank == null) r.finishRank = ++this.finishCount;
          this.emit('finish', { id: r.id, time: r.finishTime, best: r.bestLap, rank: r.finishRank });
        } else if (r.lapsCompleted === this.laps - 1) {
          this.emit('finalLap', { id: r.id });
        } else {
          this.emit('lap', { id: r.id, lap: r.lapsCompleted, time: lt });
        }
      }
    } else if (diff > L / 2) {
      // Cruzar hacia atrás: se deshace el último cruce
      if (r.crossings > 0) {
        r.crossings -= 1;
        r.lapsCompleted = Math.max(0, r.lapsCompleted - (r.crossings >= 1 ? 1 : 0));
      }
    }
    r.progress = r.lapsCompleted * L + lapDist - (r.crossings === 0 ? L : 0);
    if (r.finished) r.progress = this.laps * L + lapDist;

    // Sentido contrario
    const fr = frameAt(track, r.s);
    const cosH = Math.cos(r.heading);
    const sinH = Math.sin(r.heading);
    const along = cosH * fr.tx + sinH * fr.tz;
    if (along < -0.35 && r.speed > 3) r.wrongWayTime += dt;
    else r.wrongWayTime = Math.max(0, r.wrongWayTime - dt * 2);
    r.wrongWay = r.wrongWayTime > 1.2;
  }

  _stuckLogic(r, dt) {
    if (r.speed < 1.1) r.stuckTime += dt;
    else r.stuckTime = 0;
    if (r.stuckTime > 2.4) {
      this.resetRacer(r, 5);
      this.emit('reset', { id: r.id });
    }
  }

  /** Recoloca un coche en la línea central, mirando hacia delante. */
  resetRacer(r, speed = 0) {
    const fr = frameAt(this.track, r.s);
    // Desplazar un poco hacia atrás para no reaparecer dentro de otro coche
    const s = wrapS(r.s, this.track.length);
    const p = frameAt(this.track, s - 2);
    if (r.car) {
      r.car.teleport(p.x, p.z, p.heading, speed);
      r.x = p.x;
      r.z = p.z;
      r.heading = p.heading;
      r.stuckTime = 0;
      r.hint = -1;
    }
    void fr;
  }

  /** Recoloca al jugador al lado contrario del muro si está encallado. */
  unstuckLocal() {
    if (this.local && this.local.simulated) {
      this.resetRacer(this.local, 0);
      this.emit('reset', { id: this.local.id, manual: true });
    }
  }

  /** Quita un coche remoto (p. ej. un jugador que se ha desconectado). */
  removeRacer(id) {
    const r = this.byId.get(id);
    if (!r || id === this.localId) return;
    this.racers = this.racers.filter((x) => x.id !== id);
    this.byId.delete(id);
    this.ghosts.delete(id);
    this.standings = computeStandings(this.racers, this.track.length);
  }

  /** Datos del estado local para el paquete de red. */
  localStatePacket() {
    const r = this.local;
    if (!r) return null;
    return {
      st: +(r.steer / CAR_SPEC.maxSteerAngle).toFixed(2),
      br: +r.brake.toFixed(2),
      i: r.id,
      x: +r.x.toFixed(2),
      z: +r.z.toFixed(2),
      h: +r.heading.toFixed(3),
      sp: +r.speed.toFixed(1),
      s: +r.s.toFixed(1),
      ld: +r.lapDist.toFixed(1),
      cp: r.crossings,
      fin: r.finished ? 1 : 0,
      ft: r.finishTime == null ? null : +r.finishTime.toFixed(2),
      bl: r.bestLap == null ? null : +r.bestLap.toFixed(2),
      ll: r.lastLap == null ? null : +r.lastLap.toFixed(2),
    };
  }

  /** Paquete con el estado de todos los bots simulados (lo envía el anfitrión). */
  botsPacket() {
    const bots = [];
    for (const r of this.racers) {
      if (!r.isBot || !r.simulated) continue;
      bots.push({
        i: r.id,
        x: +r.x.toFixed(2),
        z: +r.z.toFixed(2),
        h: +r.heading.toFixed(3),
        sp: +r.speed.toFixed(1),
        s: +r.s.toFixed(1),
        ld: +r.lapDist.toFixed(1),
        cp: r.crossings,
        fin: r.finished ? 1 : 0,
        ft: r.finishTime == null ? null: +r.finishTime.toFixed(2),
        bl: r.bestLap == null ? null : +r.bestLap.toFixed(2),
        ll: r.lastLap == null ? null : +r.lastLap.toFixed(2),
        st: +(r.steer / CAR_SPEC.maxSteerAngle).toFixed(2),
        br: +r.brake.toFixed(2),
      });
    }
    return bots;
  }

  /** Clasificación final (lista de objetos simples). */
  results() {
    const order = computeStandings(this.racers, this.track.length);
    return order.map((r, idx) => ({
      rank: idx + 1,
      id: r.id,
      name: r.name,
      color: r.color,
      isBot: r.isBot,
      slot: r.slot,
      finished: r.finished,
      finishTime: r.finishTime,
      bestLap: r.bestLap,
      lastLap: r.lastLap,
      laps: r.isBot || r.simulated ? r.lapsCompleted : r.lapsCompleted,
      progress: r.progress,
    }));
  }

  leader() {
    return this.standings[0] || null;
  }
}
