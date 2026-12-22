// Entrada de teclado y táctil. El volante es progresivo en la física; aquí
// solo se leen las intenciones (acelerar, frenar, girar, derrapar, mirar atrás).
const KEYMAP = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  lookBack: ['KeyC'],
};

export class GameInput {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, throttle: false, brake: false, handbrake: false, lookBack: false };
    this.onKey = null; // callback para acciones sueltas (pausa, mute, reset)
    this.enabled = false;
    this._bound = false;
    this._onDown = (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        this.keys.add(e.code);
        if (this.onKey) this.onKey(e.code);
      }
    };
    this._onUp = (e) => {
      this.keys.delete(e.code);
    };
    this._onBlur = () => {
      this.keys.clear();
      for (const k of Object.keys(this.touch)) this.touch[k] = false;
    };
  }

  attach() {
    if (this._bound) return;
    window.addEventListener('keydown', this._onDown, { passive: false });
    window.addEventListener('keyup', this._onUp);
    window.addEventListener('blur', this._onBlur);
    this._bound = true;
  }

  detach() {
    if (!this._bound) return;
    window.removeEventListener('keydown', this._onDown);
    window.removeEventListener('keyup', this._onUp);
    window.removeEventListener('blur', this._onBlur);
    this._bound = false;
  }

  /** Enlaza los botones táctiles de la interfaz. */
  bindTouch(root) {
    const bind = (sel, key) => {
      const el = root.querySelector(sel);
      if (!el) return;
      const set = (v) => (e) => {
        e.preventDefault();
        this.touch[key] = v;
        el.classList.toggle('pressed', v);
        if (v && key === 'lookBack') this.touch.lookBack = true;
      };
      el.addEventListener('pointerdown', set(true));
      el.addEventListener('pointerup', set(false));
      el.addEventListener('pointercancel', set(false));
      el.addEventListener('pointerleave', set(false));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    bind('#tc-left', 'left');
    bind('#tc-right', 'right');
    bind('#tc-throttle', 'throttle');
    bind('#tc-brake', 'brake');
    bind('#tc-handbrake', 'handbrake');
    bind('#tc-look', 'lookBack');
  }

  _has(action) {
    for (const code of KEYMAP[action]) if (this.keys.has(code)) return true;
    return false;
  }

  /** Estado de controles para la física. */
  read() {
    if (!this.enabled) return { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    const left = this._has('left') || this.touch.left;
    const right = this._has('right') || this.touch.right;
    const throttle = this._has('throttle') || this.touch.throttle ? 1 : 0;
    const brake = this._has('brake') || this.touch.brake ? 1 : 0;
    const handbrake = this._has('handbrake') || this.touch.handbrake ? 1 : 0;
    let steer = 0;
    if (left && !right) steer = -1;
    else if (right && !left) steer = 1;
    return { throttle, brake, steer, handbrake };
  }

  lookBack() {
    return this.enabled && (this._has('lookBack') || this.touch.lookBack);
  }
}
