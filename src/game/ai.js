// Piloto automático: usa el mismo coche físico que el jugador. Traza la
// trazada con "pure pursuit" hacia el interior de la próxima curva y calcula
// una velocidad objetivo con el perfil de curvatura del circuito.
import { frameAt, pointAt, wrapS, wrapDelta } from '../track/generator.js';
import { GRAVITY, CAR_SPEC } from '../physics/car.js';

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/** Perfil de velocidad al que aspirar un piloto con su nivel de habilidad. */
export function driverSpeedProfile(track, grip, skill = 1) {
  const N = track.N;
  const ds = track.ds;
  const v = new Float64Array(N);
  const aLat = grip * GRAVITY * 0.86 * skill;
  const aAcc = 4.3 * (0.9 + 0.1 * skill);
  const aBrake = 7.6 * skill;
  const vTop = 46.5 * (0.92 + 0.08 * skill);
  for (let i = 0; i < N; i++) {
    const k = Math.abs(track.kappa[i]);
    v[i] = k > 1e-4 ? Math.min(vTop, Math.sqrt(aLat / k)) : vTop;
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const a = v[i];
      const b = v[(i + 1) % N];
      const limit = Math.sqrt(a * a + 2 * aAcc * ds);
      if (b > limit) v[(i + 1) % N] = limit;
    }
    for (let i = N - 1; i >= 0; i--) {
      const a = v[i];
      const b = v[(i + 1) % N];
      const limit = Math.sqrt(b * b + 2 * aBrake * ds);
      if (a > limit) v[i] = limit;
    }
  }
  return v;
}

export class BotDriver {
  /**
   * @param {object} track
   * @param {number} grip agarre del paisaje
   * @param {number} skill 0.87–0.99
   * @param {number} seed  semilla para pequeños rasgos de estilo
   */
  constructor(track, grip, skill = 0.93, seed = 1) {
    this.track = track;
    this.grip = grip;
    this.skill = skill;
    this.profile = driverSpeedProfile(track, grip, skill);
    this.lineGain = 190 + ((seed * 37) % 90);
    this.maxLine = 2.1 + ((seed * 13) % 10) / 10;
    this.stuckTime = 0;
    this.reverseTime = 0;
  }

  _profileAt(s) {
    const N = this.track.N;
    const i = Math.floor(wrapS(s, this.track.length) / this.track.ds) % N;
    return this.profile[i];
  }

  /**
   * Devuelve las entradas de control para un coche.
   * @param {import('../physics/car.js').CarPhysics} car
   * @param {object} racer  racer de RaceSim (s, lateral, speed…)
   * @param {Array} others  lista de racers para adelantar/esquivar
   * @param {number} pace   1 = ritmo normal, <1 = coche terminado (enfría)
   */
  control(car, racer, others, pace = 1) {
    const track = this.track;
    const L = track.length;
    const speed = Math.max(0, car.forwardSpeed);
    const steerMax = CAR_SPEC.maxSteerAngle / (1 + Math.abs(car.forwardSpeed) * CAR_SPEC.steerSpeedFactor);

    // --- Objetivo de trazada -------------------------------------------------
    const ld = clamp(7 + speed * 0.4, 8, 23);
    const sTarget = racer.s + ld;
    const frAhead = frameAt(track, racer.s + ld * 0.85);
    let lateralTarget = clamp(frAhead.kappa * this.lineGain, -this.maxLine, this.maxLine);

    // --- Esquivar / adelantar coches cercanos --------------------------------
    let brakeForCar = 0;
    if (others && others.length) {
      for (const o of others) {
        if (o === racer) continue;
        const dsAhead = wrapDelta(o.s - racer.s, L);
        if (dsAhead > 0.5 && dsAhead < 16) {
          const dl = o.lateral - lateralTarget;
          if (Math.abs(dl) < 2.3) {
            // Buscar hueco por el lado contrario al rival
            const preferred = o.lateral > 0 ? -2.9 : 2.9;
            const room = track.halfWidth - 1.4;
            const alt = clamp(preferred, -room, room);
            lateralTarget = alt;
          }
          if (dsAhead < 5.5 && Math.abs(o.lateral - racer.lateral) < 1.9) {
            brakeForCar = Math.max(brakeForCar, 0.5);
          }
        }
      }
    }
    lateralTarget = clamp(lateralTarget, -(track.halfWidth - 1.5), track.halfWidth - 1.5);
    const target = pointAt(track, sTarget, lateralTarget);

    // --- Dirección: pure pursuit ---------------------------------------------
    const cosH = Math.cos(car.heading);
    const sinH = Math.sin(car.heading);
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const dist = Math.hypot(dx, dz) || 1;
    const fwd = dx * cosH + dz * sinH;
    const left = -dx * sinH + dz * cosH;
    const alpha = Math.atan2(left, fwd);
    let deltaDes = Math.atan2(2 * CAR_SPEC.wheelBase * Math.sin(alpha), Math.max(dist, 1));
    // Ganancia extra en curvas lentas para compensar el retardo del volante
    deltaDes *= 1 + 0.25 * clamp(1 - speed / 20, 0, 1);
    const steer = clamp(deltaDes / steerMax, -1, 1);

    // --- Velocidad objetivo --------------------------------------------------
    const vNow = this._profileAt(racer.s + 1 + speed * 0.22) * pace;
    const vNext = this._profileAt(racer.s + 4 + speed * 0.42) * pace;
    const vAllowed = Math.min(vNow, vNext);

    let throttle = 0;
    let brake = 0;
    if (speed > vAllowed + 0.35) {
      brake = clamp((speed - vAllowed) / 2.2, 0, 1);
      throttle = 0;
    } else {
      throttle = clamp((vAllowed - speed) * 1.4 + 0.3, 0, 1);
      // Control de tracción: si patina, aligera el gas
      if (car.wheelspin > 0.25) throttle *= 0.6;
      // Si derrapa de más, levanta el pie para recuperar agarre
      if (Math.abs(car.slipRear) > 0.22) throttle *= 0.55;
    }
    if (brakeForCar > 0 && brake < brakeForCar) {
      brake = brakeForCar;
      throttle = 0;
    }

    // --- Recuperación si se queda atascado -----------------------------------
    if (speed < 0.9 && this.reverseTime <= 0) this.stuckTime += 1 / 60;
    else if (this.reverseTime <= 0) this.stuckTime = 0;
    let reverse = false;
    if (this.stuckTime > 1.2) {
      this.reverseTime = 0.9;
      this.stuckTime = 0;
    }
    if (this.reverseTime > 0) {
      this.reverseTime -= 1 / 60;
      reverse = true;
      // Retroceder con el volante girado al lado contrario del muro
      return { throttle: 0, brake: 0.85, steer: clamp(-racer.lateral * 0.5, -1, 1), handbrake: 0 };
    }
    void reverse;
    return { throttle, brake, steer, handbrake: 0 };
  }
}
