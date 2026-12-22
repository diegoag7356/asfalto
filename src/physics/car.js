// Física del coche: modelo de bicicleta con transferencia de carga, círculo de
// fricción, deriva y motor. Nada de giros instantáneos: el coche tiene inercia,
// se apoya en el agarre de los neumáticos y desliza si se entra pasado.
//
// Convención: mundo (x, z), heading h con forward = (cos h, sin h) y lateral
// izquierda = (-sin h, cos h). Velocidad en mundo (vx, vz).

export const CAR_SPEC = {
  mass: 1180,
  cgToFront: 1.28, // b
  cgToRear: 1.34, // c
  wheelBase: 2.62,
  cgHeight: 0.5,
  yawInertia: 1180 * 1.28 * 1.34, // Izz = m·b·c
  maxEngineForce: 12600,
  powerFalloffSpeed: 60, // la fuerza de motor cae con la velocidad (m/s)
  maxBrakeForce: 14200,
  brakeBiasFront: 0.62,
  reverseForce: 4300,
  maxReverseSpeed: 11,
  engineBrake: 420,
  dragCoeff: 0.41, // N/(m/s)^2
  rollResist: 0.017 * 1180 * 9.81,
  cornerStiffFront: 88000, // eje delantero con más agarre: entra mejor en curva
  cornerStiffRear: 102000, // eje trasero aún más firme: estabilidad y recuperación
  frontGripBias: 0.98, // equilibrio casi neutro, sin subviraje acusado
  maxSteerAngle: 0.55, // rad (31.5°)
  steerSpeedFactor: 0.024, // dirección progresiva: el ángulo máximo baja con la velocidad
  steerRate: 4.5, // entrada de volante progresiva pero más directa
  steerReturnRate: 8.0, // vuelve al centro rápido al soltar (y para contravolantear)
  handbrakeForce: 7000,
  handbrakeRearGrip: 0.52,
  // Asistencia de estabilidad: amortigua el giro cuando el coche se va de atrás.
  // Solo se desactiva al usar el freno de mano o a mucha velocidad con volante a tope.
  yawDamping: 3000,
  yawDampingSlide: 20000,
  assistFrom: 0.08, // deslizamiento trasero donde empieza a reforzarse la asistencia
  assistSpan: 0.35,
  assistPower: 2, // rampa suave al principio y fuerte en derrapes grandes
  handbrakeAssistCut: 0.94, // con freno de mano la asistencia casi desaparece
  fastLockAssistCut: 0.45, // a mucha velocidad + volante a tope se recorta algo
  highSpeedRearGrip: 0.16, // el trasero pierde algo de agarre a mucha velocidad
  highSpeedRearFrom: 24,
  highSpeedDrift: { from: 28, span: 12, lockFrom: 0.7, rearGripLoss: 0.14 },
  rearPeakSlip: 0.14, // a partir de aquí el eje trasero pierde agarre poco a poco (entrar pasado)
  rearPeakLoss: 0.3,
  minSpeedForForces: 1.4,
  length: 4.4,
  width: 1.9,
  colliderRadius: 1.45,
  maxForwardSpeed: 48.5,
};

export const GRAVITY = 9.81;

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function approach(cur, target, maxDelta) {
  if (cur < target) return Math.min(target, cur + maxDelta);
  if (cur > target) return Math.max(target, cur - maxDelta);
  return cur;
}

export class CarPhysics {
  constructor({ x = 0, z = 0, heading = 0, spec = CAR_SPEC } = {}) {
    this.spec = spec;
    this.reset({ x, z, heading });
  }

  reset({ x = 0, z = 0, heading = 0, speed = 0 }) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = Math.cos(heading) * speed;
    this.vz = Math.sin(heading) * speed;
    this.yawRate = 0;
    this.steer = 0; // ángulo de dirección actual (rad)
    this.steerInput = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this.axBody = 0;
    this.prevU = speed;
    // Telemetría
    this.slipFront = 0;
    this.slipRear = 0;
    this.slide = 0;
    this.wheelspin = 0;
    this.rearSaturated = 0;
    this.limitGrip = 0;
    this._u = speed;
    this._v = 0;
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  /** Velocidad hacia delante en el marco del coche (m/s). */
  get forwardSpeed() {
    return this.vx * Math.cos(this.heading) + this.vz * Math.sin(this.heading);
  }

  get lateralSpeed() {
    return -this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
  }

  get kmh() {
    return Math.abs(this.forwardSpeed) * 3.6;
  }

  /**
   * Avanza la física un paso dt (segundos).
   * @param {{throttle?:number, brake?:number, steer?:number, handbrake?:number}} input
   * @param {number} grip  agarre de la superficie (1 = seco ideal)
   */
  step(dt, input = {}, grip = 0.92) {
    const s = this.spec;
    const m = s.mass;
    const g = GRAVITY;
    const b = s.cgToFront;
    const c = s.cgToRear;
    const L = s.wheelBase;

    // --- Entradas suavizadas (volante progresivo, no instantáneo) ---------
    const steerTarget = clamp(input.steer ?? 0, -1, 1);
    const throttleTarget = clamp(input.throttle ?? 0, 0, 1);
    const brakeTarget = clamp(input.brake ?? 0, 0, 1);
    const handTarget = input.handbrake ? 1 : 0;
    this.steerInput = approach(this.steerInput, steerTarget, (steerTarget === 0 || Math.sign(steerTarget) !== Math.sign(this.steerInput) ? s.steerReturnRate : s.steerRate) * dt);
    this.throttle = approach(this.throttle, throttleTarget, 7 * dt);
    this.brake = approach(this.brake, brakeTarget, 9 * dt);
    this.handbrake = approach(this.handbrake, handTarget, 10 * dt);

    // --- Velocidad en el marco del coche -----------------------------------
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);
    let u = this.vx * cosH + this.vz * sinH;
    let v = -this.vx * sinH + this.vz * cosH;
    let omega = this.yawRate;

    // Ángulo de dirección: máximo depende de la velocidad
    const steerMax = s.maxSteerAngle / (1 + Math.abs(u) * s.steerSpeedFactor);
    const delta = this.steerInput * steerMax;
    this.steer = delta;

    // --- Cargas por eje con transferencia longitudinal ---------------------
    const axRef = clamp(this.axBody, -14, 8);
    const staticFront = (m * g * c) / L;
    const staticRear = (m * g * b) / L;
    const transfer = (m * axRef * s.cgHeight) / L;
    const Fzf = Math.max(300, staticFront - transfer);
    const Fzr = Math.max(300, staticRear + transfer);

    const mu = grip; // coeficiente de agarre efectivo
    // Derrape fuerte solo con freno de mano o a mucha velocidad con volante a tope
    const fastLock =
      clamp((Math.abs(u) - s.highSpeedDrift.from) / s.highSpeedDrift.span, 0, 1) *
      clamp((Math.abs(this.steerInput) - s.highSpeedDrift.lockFrom) / (1 - s.highSpeedDrift.lockFrom), 0, 1);
    const speedGrip = s.highSpeedRearGrip * clamp((Math.abs(u) - s.highSpeedRearFrom) / 20, 0, 1);
    const rearScale = (1 - (1 - s.handbrakeRearGrip) * this.handbrake - s.highSpeedDrift.rearGripLoss * fastLock) * (1 - speedGrip);
    const muF = mu * s.frontGripBias * Fzf;
    const muR = mu * rearScale * Fzr;

    // --- Fuerzas longitudinales --------------------------------------------
    // Motor: tracción trasera con caída de potencia a alta velocidad
    let drive = 0;
    const reversing = brakeTarget > 0.05 && u < 0.8;
    if (reversing) {
      drive = -this.brake * s.reverseForce * clamp(1 + u / s.maxReverseSpeed, 0, 1);
    } else if (this.throttle > 0) {
      // Curva de par: llena abajo, cae de forma suave según sube la velocidad
      const x = clamp(Math.max(u, 0) / s.maxForwardSpeed, 0, 1);
      const torqueCurve = clamp(1.05 - 0.45 * x - 0.6 * x * x, 0, 1.05);
      drive = this.throttle * s.maxEngineForce * torqueCurve * clamp((s.maxForwardSpeed - u) / 2.5, 0, 1);
    }
    // Frenos (reparto delante/detrás)
    let brakeTotal = 0;
    if (!reversing && this.brake > 0) {
      const fade = clamp(Math.abs(u) / 0.7, 0, 1);
      brakeTotal = this.brake * s.maxBrakeForce * fade;
    }
    const hb = this.handbrake * s.handbrakeForce * clamp(Math.abs(u) / 0.8, 0, 1);
    const dirU = Math.abs(u) > 1e-4 ? -Math.sign(u) : 0;
    let Fxf = brakeTotal * s.brakeBiasFront * dirU;
    let Fxr = drive + brakeTotal * (1 - s.brakeBiasFront) * dirU + hb * dirU;

    // Límite de tracción: si el motor pide más de lo que agarra, patina
    const tractionLimitR = 0.95 * muR;
    let wheelspin = 0;
    if (Math.abs(Fxr) > tractionLimitR) {
      wheelspin = clamp((Math.abs(Fxr) - tractionLimitR) / (tractionLimitR + 1), 0, 1);
      Fxr = Math.sign(Fxr) * tractionLimitR;
    }
    // Los frenos no pueden superar el agarre del eje
    Fxf = clamp(Fxf, -0.96 * muF, 0.96 * muF);
    Fxr = clamp(Fxr, -tractionLimitR, tractionLimitR);

    // Capacidad lateral restante (círculo de fricción)
    const capF = Math.sqrt(Math.max(muF * muF - Fxf * Fxf, 0)) + 1e-3;
    // El motor resta algo de agarre lateral al eje trasero (círculo de fricción
    // suavizado): antes restaba demasiado y el coche se iba de atrás con solo acelerar.
    const capR = Math.sqrt(Math.max(muR * muR - (Fxr * 0.32) * (Fxr * 0.32), 0.08 * muR * muR)) + 1e-3;

    // --- Ángulos de deslizamiento y fuerzas laterales ----------------------
    const lowSpeed = clamp(Math.abs(u) / s.minSpeedForForces, 0, 1);
    const uSafe = Math.max(Math.abs(u), 0.9);
    const alphaF = Math.atan2(v + b * omega, uSafe) - delta;
    const alphaR = Math.atan2(v - c * omega, uSafe);
    // Saturación suave (tanh): lineal con poco deslizamiento, tope al límite
    let Fyf = -capF * Math.tanh((s.cornerStiffFront * alphaF) / capF);
    let Fyr = -capR * Math.tanh((s.cornerStiffRear * alphaR) / capR);
    // Pasado el pico de deslizamiento el trasero pierde agarre poco a poco: así entrar
    // muy pasado desliza, pero la asistencia de giro permite recogerlo sin trompear.
    Fyr *= 1 - s.rearPeakLoss * clamp((Math.abs(alphaR) - s.rearPeakSlip) / 0.34, 0, 1);
    Fyf *= lowSpeed;
    Fyr *= lowSpeed;

    // --- Fuerzas en el marco del coche ------------------------------------
    const cosD = Math.cos(delta);
    const sinD = Math.sin(delta);
    const drag = s.dragCoeff * u * Math.abs(u);
    let Fx = Fxr + Fxf * cosD - Fyf * sinD - drag - s.rollResist * clamp(u * 4, -1, 1);
    if (this.throttle < 0.03 && !reversing && brakeTotal === 0 && Math.abs(u) > 0.3) {
      Fx -= s.engineBrake * Math.sign(u);
    }
    const Fy = Fxf * -sinD + Fyf * cosD + Fyr;
    // Par alrededor del centro de gravedad (positivo = gira a la izquierda)
    let torque = b * (Fyf * cosD - Fxf * sinD) - c * Fyr;
    // Asistencia de estabilidad: amortigua el giro cuando el coche se va de atrás.
    // Así vuelve solo al soltar el volante y se puede contravolantear. Con freno de mano
    // casi no actúa (derrape fuerte); a mucha velocidad y volante a tope se recorta algo.
    const slideAmt = Math.pow(clamp((Math.abs(alphaR) - s.assistFrom) / s.assistSpan, 0, 1), s.assistPower);
    const kYaw = (s.yawDamping + s.yawDampingSlide * slideAmt) * (1 - s.handbrakeAssistCut * this.handbrake) * (1 - s.fastLockAssistCut * fastLock);
    torque -= kYaw * omega;

    // --- Integración en el marco del coche --------------------------------
    const axBody = Fx / m + v * omega;
    const ayBody = Fy / m - u * omega;
    u += axBody * dt;
    v += ayBody * dt;
    omega += (torque / s.yawInertia) * dt;

    // Retención a baja velocidad: evita arrastres raros al estar casi parado
    if (Math.abs(u) < 0.12 && throttleTarget === 0 && (reversing || brakeTarget > 0)) {
      u = approach(u, 0, 2.5 * dt);
      v = approach(v, 0, 3.0 * dt);
      omega = approach(omega, 0, 2.5 * dt);
    }
    if (Math.abs(u) < 0.04 && throttleTarget === 0 && brakeTarget === 0) {
      u = 0;
      v *= Math.max(0, 1 - 8 * dt);
      omega *= Math.max(0, 1 - 8 * dt);
    }

    // --- Integración en el mundo ------------------------------------------
    this.heading += omega * dt;
    // Normalizar heading para evitar crecimiento infinito
    if (this.heading > Math.PI) this.heading -= Math.PI * 2;
    else if (this.heading < -Math.PI) this.heading += Math.PI * 2;
    const cosH2 = Math.cos(this.heading);
    const sinH2 = Math.sin(this.heading);
    this.vx = u * cosH2 - v * sinH2;
    this.vz = u * sinH2 + v * cosH2;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.yawRate = omega;
    this.axBody = lerpClamped(this.axBody, axBody, 0.2);

    // --- Telemetría --------------------------------------------------------
    this._u = u;
    this._v = v;
    this._Fyf = Fyf;
    this._Fyr = Fyr;
    this._torque = torque;
    this._capF = capF;
    this._capR = capR;
    this._Fxr = Fxr;
    this.slipFront = alphaF;
    this.slipRear = alphaR;
    this.wheelspin = wheelspin;
    this.limitGrip = Math.max(Math.hypot(axBody, ayBody) / (mu * g), 0);
    const rearUsage = Math.min(1, Math.hypot(Fyr, Fxr) / Math.max(muR, 1));
    const slideNow = clamp((Math.abs(alphaR) - 0.06) / 0.28, 0, 1) * clamp(Math.abs(u) / 6, 0, 1);
    this.slide = slideNow;
    this.rearSaturated = clamp((Math.hypot(Fyr, Fxr) / Math.max(mu * Fzr, 1) - 0.82) / 0.18, 0, 1) * (rearUsage > 0.5 ? 1 : 0);
  }

  /** Aplica un impulso (colisiones) en coordenadas de mundo. */
  applyImpulse(ix, iz, yawImpulse = 0) {
    this.vx += ix;
    this.vz += iz;
    this.yawRate += yawImpulse;
  }

  /** Coloca el coche en una posición y velocidad dadas (recolocación, red). */
  teleport(x, z, heading, forwardSpeed = 0) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    this.vx = c * forwardSpeed;
    this.vz = s * forwardSpeed;
    this.yawRate = 0;
    this.steerInput = 0;
    this.steer = 0;
    this.axBody = 0;
    this._u = forwardSpeed;
    this._v = 0;
  }
}

function lerpClamped(prev, next, k) {
  const out = prev + (next - prev) * k;
  return clamp(out, -20, 20);
}
