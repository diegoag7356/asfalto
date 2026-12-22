// Aplicación Asfalto: máquina de estados (portada → crear/unirse → vestíbulo →
// carrera → podio), integración con el render, la física, el audio y la sala
// online de Supabase Realtime.
import { GameRenderer } from './game/renderer.js';
import { GameAudio } from './game/audio.js';
import { GameInput } from './game/input.js';
import { RaceSim } from './game/race.js';
import { BotDriver } from './game/ai.js';
import { generateTrack, pointAt } from './track/generator.js';
import { Rng } from './track/rng.js';
import {
  LANDSCAPES,
  LANDSCAPE_IDS,
  RANDOM_LANDSCAPE,
  LAPS,
  MAX_GRID,
  RACE_TIME_CAP,
  CAR_COLORS,
  makeRoomCode,
  makeRoomSeed,
  normalizeRoomCode,
  isValidRoomCode,
  resolveLandscape,
  sanitizeName,
  pickFreeColor,
  buildGrid,
  formatTime,
  formatShortTime,
  estimatedRaceSeconds,
} from './core/format.js';
import { RoomClient, hasOnlineConfig } from './net/room.js';
import { makePlayerId } from './net/client.js';
import { QUALITY_PRESETS, defaultQuality, THEME_VISUALS } from './game/themes.js';
import { $, el, prepareMap, drawLobbyMap, drawMinimap } from './ui/helpers.js';

const QUALITY_CYCLE = ['low', 'medium', 'high'];
const QUALITY_LABEL = { low: 'Baja', medium: 'Media', high: 'Alta' };
const SCREENS = ['home', 'create', 'lobby', 'race', 'results'];

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento */
  }
  return null;
}

export class App {
  constructor() {
    this.me = {
      id: makePlayerId(),
      name: store('asfalto.name') || '',
      color: store('asfalto.color') || CAR_COLORS[0].hex,
    };
    const savedQ = store('asfalto.quality');
    this.qualityManual = !!QUALITY_PRESETS[savedQ];
    this.quality = QUALITY_PRESETS[savedQ] ? savedQ : defaultQuality();
    this._perf = null;
    this.isTouch = typeof window !== 'undefined' && (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0);
    this.state = 'boot';
    this.thumbs = {};
    this.attract = null;
    this.room = null;
    this.mode = null;
    this.lobby = null;
    this.sim = null;
    this.race = null;
    this.paused = false;
    this.createChoice = RANDOM_LANDSCAPE;
    this.createBotFill = true;
    this.trackCache = new Map();
    this.rng = new Rng(`asfalto-${Date.now()}-${Math.floor(Math.random() * 1e9)}`);
    this.raceSeq = 0;
    this.last = 0;
    this.time = 0;
    this.map = null;
    this.modalKind = null;
    this.debugAuto = null;
    this.camView = 'chase'; // 'chase' (persecución) | 'car' (desde dentro del coche)
    this.lastHeartbeat = 0;
    this.toastTimer = null;
    this.raceToastTimer = null;
    this.attractTimer = null;
    this._frame = this.frame.bind(this);
  }

  // ============================================================ arranque
  init() {
    if (this.isTouch) document.body.classList.add('is-touch');
    this.renderer = new GameRenderer($('#canvas-mount'), { quality: this.quality });
    this.audio = new GameAudio();
    this.input = new GameInput();
    this.input.attach();
    this.input.bindTouch($('#touch-controls'));
    this.input.onKey = (code) => this.onKey(code);

    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.renderer.resize(), 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'race' && this.race && this.race.mode === 'solo' && !this.paused) this.openPause();
    });
    window.addEventListener('pagehide', () => {
      if (this.room) this.room.leave();
    });

    this.bindUi();
    this.renderSwatches();
    this.updateQualityLabel();
    this.updateMuteUi();
    const camBtnInit = $('#btn-cam');
    if (camBtnInit) camBtnInit.classList.toggle('active', this.camView === 'car');
    this.checkOnline();
    this.buildCreateGrid();
    this.setAttract('neon', LANDSCAPES.neon.previewSeed, true);

    // Enlace directo con código de sala: ?sala=ABCDE
    try {
      const code = normalizeRoomCode(new URLSearchParams(location.search).get('sala') || '');
      if (code) {
        $('#input-code').value = code;
        if (isValidRoomCode(code)) this.homeMessage(`Te han invitado a la sala ${code}. Escribe tu nombre y pulsa «Entrar».`, 'info');
      }
    } catch {
      /* sin URL */
    }

    this.state = 'home';
    this.showScreen('home');
    requestAnimationFrame(this._frame);
    // Miniaturas reales generadas por el juego (tras el primer pintado)
    setTimeout(() => this.generateThumbs(), 700);
  }

  // ============================================================ UI básica
  showScreen(name) {
    for (const s of SCREENS) {
      const node = $(`#screen-${s}`);
      if (node) node.classList.toggle('hidden', s !== name);
    }
    document.body.dataset.screen = name;
  }

  showToast(text, ms = 2100) {
    const root = $('#toast-root');
    const node = el('div', 'toast', text);
    root.appendChild(node);
    while (root.children.length > 3) root.removeChild(root.firstChild);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transition = 'opacity .3s';
      setTimeout(() => node.remove(), 320);
    }, ms);
  }

  homeMessage(text, kind = 'error') {
    const err = $('#join-error');
    err.textContent = text;
    err.style.color = kind === 'info' ? '#ffe08a' : '#ff8a7f';
  }

  showRaceToast(text, ms = 1900) {
    const node = $('#race-toast');
    node.textContent = text;
    node.classList.remove('hidden');
    node.style.animation = 'none';
    void node.offsetWidth;
    node.style.animation = '';
    clearTimeout(this.raceToastTimer);
    this.raceToastTimer = setTimeout(() => node.classList.add('hidden'), ms);
  }

  showConnecting(text) {
    $('#connecting-text').textContent = text;
    $('#connecting').classList.remove('hidden');
  }

  hideConnecting() {
    $('#connecting').classList.add('hidden');
  }

  showModal(kind, html) {
    this.modalKind = kind;
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal ${kind === 'landscape' ? 'wide' : ''}">${html}</div>`;
    root.classList.remove('hidden');
  }

  closeModal() {
    const root = $('#modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
    this.modalKind = null;
  }

  updateQualityLabel() {
    $('#btn-quality').textContent = `Calidad: ${QUALITY_LABEL[this.quality] || 'Media'}`;
  }

  updateMuteUi() {
    const label = this.audio.muted ? 'SONIDO: NO' : 'SONIDO: SÍ';
    const a = $('#btn-mute-home');
    const b = $('#btn-mute');
    if (a) a.textContent = label;
    if (b) b.textContent = this.audio.muted ? 'NO' : 'SÍ';
  }

  toggleMute() {
    this.audio.ensure();
    this.audio.toggleMute();
    this.updateMuteUi();
  }

  renderSwatches() {
    const wrap = $('#color-swatches');
    wrap.innerHTML = '';
    for (const c of CAR_COLORS) {
      const b = el('button', 'swatch' + (c.hex === this.me.color ? ' selected' : ''));
      b.type = 'button';
      b.style.background = c.hex;
      b.title = c.name;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', c.hex === this.me.color ? 'true' : 'false');
      b.setAttribute('aria-label', `Coche ${c.name}`);
      b.addEventListener('click', () => {
        this.me.color = c.hex;
        store('asfalto.color', c.hex);
        this.renderSwatches();
        if (this.room) {
          this.room.updatePresence({ color: c.hex });
          if (this.lobby) this.renderPlayers();
        }
      });
      wrap.appendChild(b);
    }
  }

  readMe() {
    const raw = $('#input-name').value;
    this.me.name = sanitizeName(raw, 'Piloto');
    store('asfalto.name', this.me.name);
    return this.me;
  }

  checkOnline() {
    const pill = $('#online-pill');
    if (hasOnlineConfig) {
      pill.textContent = 'Online listo';
      pill.classList.remove('off', 'warn');
    } else {
      pill.textContent = 'Online no disponible · solo local';
      pill.classList.add('off');
    }
  }

  bindUi() {
    const nameInput = $('#input-name');
    nameInput.value = this.me.name;
    nameInput.addEventListener('input', () => {
      this.me.name = sanitizeName(nameInput.value, 'Piloto');
      store('asfalto.name', this.me.name);
    });
    const codeInput = $('#input-code');
    codeInput.addEventListener('input', () => {
      const pos = codeInput.selectionStart;
      codeInput.value = normalizeRoomCode(codeInput.value);
      try {
        codeInput.setSelectionRange(pos, pos);
      } catch {
        /* nada */
      }
      $('#join-error').textContent = '';
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.joinRoomFromInput();
    });

    $('#btn-quality').addEventListener('click', () => {
      const idx = QUALITY_CYCLE.indexOf(this.quality);
      const next = QUALITY_CYCLE[(idx + 1) % QUALITY_CYCLE.length];
      this.quality = next;
      this.qualityManual = true;
      this._perf = { done: true };
      store('asfalto.quality', next);
      this.updateQualityLabel();
      this.renderer.setQuality(next);
      if (this.attract) this.setAttract(this.attract.landscape, this.attract.seed, true);
      this.showToast(`Calidad gráfica: ${QUALITY_LABEL[next]}`);
    });
    $('#btn-mute-home').addEventListener('click', () => this.toggleMute());
    $('#btn-mute').addEventListener('click', () => this.toggleMute());

    $('#btn-quick').addEventListener('click', () => {
      this.audio.ensure();
      this.readMe();
      this.startSolo(RANDOM_LANDSCAPE);
    });
    $('#btn-create').addEventListener('click', () => {
      this.readMe();
      if (!hasOnlineConfig) {
        this.homeMessage('El juego online no está configurado ahora mismo. Puedes jugar en modo rápido contra bots.');
        return;
      }
      this.state = 'create';
      this.showScreen('create');
      this.applyChoicePreview();
    });
    $('#btn-join').addEventListener('click', () => this.joinRoomFromInput());
    document.querySelectorAll('[data-back="home"]').forEach((b) =>
      b.addEventListener('click', () => {
        this.state = 'home';
        this.showScreen('home');
        this.setAttract('neon', LANDSCAPES.neon.previewSeed);
      }),
    );

    const botToggle = $('#create-botfill');
    botToggle.addEventListener('change', () => {
      this.createBotFill = botToggle.checked;
    });
    $('#btn-create-confirm').addEventListener('click', () => this.createRoom());

    // Vestíbulo
    $('#btn-copy-code').addEventListener('click', async () => {
      const code = this.room?.code || '';
      const ok = await this.copyText(code);
      this.showToast(ok ? `Código ${code} copiado` : `Copia el código a mano: ${code}`);
    });
    $('#btn-copy-link').addEventListener('click', async () => {
      const code = this.room?.code || '';
      const url = `${location.origin}${location.pathname}?sala=${code}`;
      const ok = await this.copyText(url);
      this.showToast(ok ? 'Enlace copiado. Pásalo por el chat de clase 😉' : `Copia este enlace: ${url}`, 2800);
    });
    $('#btn-leave-lobby').addEventListener('click', () => this.leaveToHome());
    $('#btn-change-landscape').addEventListener('click', () => this.openLandscapeModal());
    $('#btn-lobby-bots').addEventListener('click', () => {
      if (!this.room?.isHost || !this.lobby) return;
      this.lobby = { ...this.lobby, botFill: !this.lobby.botFill, rev: (this.lobby.rev || 0) + 1 };
      this.room.broadcastLobby(this.lobby);
      this.updateLobbyUI();
    });
    $('#btn-start').addEventListener('click', () => {
      if (this.room?.isHost) this.hostStartRace();
    });

    // Carrera
    $('#btn-pause').addEventListener('click', () => this.openPause());
    $('#btn-look').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.touch.lookBack = true;
      $('#btn-look').classList.add('active');
    });
    const endLook = () => {
      this.input.touch.lookBack = false;
      $('#btn-look').classList.remove('active');
    };
    $('#btn-look').addEventListener('pointerup', endLook);
    $('#btn-look').addEventListener('pointercancel', endLook);
    $('#btn-look').addEventListener('pointerleave', endLook);
    $('#btn-cam').addEventListener('click', () => this.toggleCamView());

    // Resultados
    $('#btn-rematch').addEventListener('click', () => this.onRematch());
    $('#btn-results-lobby').addEventListener('click', () => this.onBackToLobby());
    $('#btn-results-menu').addEventListener('click', () => this.leaveToHome());

    // Modal: clic fuera para cerrar (solo modales no bloqueantes)
    $('#modal-root').addEventListener('click', (e) => {
      if (e.target !== e.currentTarget) return;
      if (this.modalKind === 'pause-online') return;
      this.closeModal();
    });
  }

  /** Alterna entre cámara de persecución y vista desde dentro del coche (tecla V o botón CÁM). */
  toggleCamView() {
    this.camView = this.camView === 'car' ? 'chase' : 'car';
    const btn = $('#btn-cam');
    if (btn) btn.classList.toggle('active', this.camView === 'car');
  }

  async copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* probar fallback */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  onKey(code) {
    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (this.state === 'race') {
      if (code === 'Escape' || code === 'KeyP') {
        if (this.modalKind) this.resumeFromPause();
        else this.openPause();
      } else if (code === 'KeyR' && !this.paused && this.sim) {
        this.sim.unstuckLocal();
      } else if (code === 'KeyV' && this.sim) {
        this.toggleCamView();
      }
    } else if (code === 'Escape' && this.modalKind) {
      this.closeModal();
    }
  }

  // ============================================================ circuito y escena de fondo
  getTrack(seed, landscape) {
    const key = `${seed}:${landscape}`;
    if (this.trackCache.has(key)) return this.trackCache.get(key);
    const track = generateTrack(seed, { landscape });
    if (this.trackCache.size > 24) this.trackCache.clear();
    this.trackCache.set(key, track);
    return track;
  }

  setAttract(landscape, seed, force = false) {
    const theme = LANDSCAPES[landscape] ? landscape : 'costa';
    const key = `${theme}:${seed}`;
    if (!force && this.attract && this.attract.key === key) return;
    const track = this.getTrack(seed, theme);
    this.renderer.loadWorld({ track, landscape: theme, seed });
    this.attract = {
      key,
      theme,
      seed,
      track,
      s: Math.max(30, track.startS - 120),
      racers: [
        { id: 'hero', color: CAR_COLORS[0].hex, isBot: false, simulated: true, x: 0, z: 0, heading: 0, speed: 21, steer: 0, brake: 0, throttle: 0.4 },
        { id: 'hero2', color: CAR_COLORS[1].hex, isBot: true, simulated: true, x: 0, z: 0, heading: 0, speed: 21, steer: 0, brake: 0.2, throttle: 0.3 },
      ],
    };
  }

  attractFrame(dt, time) {
    const a = this.attract;
    if (!a) {
      this.renderer.render(dt, time, {});
      return;
    }
    a.s = (a.s + 21 * dt) % a.track.length;
    const place = (racer, s, lat) => {
      const p = pointAt(a.track, s, lat);
      racer.x = p.x;
      racer.z = p.z;
      racer.heading = p.heading;
      racer.steer = Math.max(-0.35, Math.min(0.35, -p.kappa * 5.5));
    };
    place(a.racers[0], a.s, -1.2);
    place(a.racers[1], a.s - 12.5, 1.3);
    this.renderer.syncCars(a.racers, { localId: 'hero', dt });
    this.renderer.render(dt, time, {
      mode: 'chase',
      local: { x: a.racers[0].x, z: a.racers[0].z, heading: a.racers[0].heading, speed: a.racers[0].speed + 4 },
    });
  }

  // ============================================================ miniaturas
  async generateThumbs() {
    for (const id of LANDSCAPE_IDS) {
      await new Promise((r) => setTimeout(r, 40));
      try {
        const url = this.renderer.renderThemeThumbnail(id);
        if (url) {
          this.thumbs[id] = url;
          this.applyThumb(id, url);
        }
      } catch (e) {
        console.warn('[thumbs]', id, e);
      }
    }
    this.refreshLobbyThumb();
  }

  applyThumb(id, url) {
    document.querySelectorAll(`img[data-thumb="${id}"]`).forEach((img) => {
      img.src = url;
      img.classList.add('loaded');
      const wrap = img.closest('.land-thumb');
      if (wrap) {
        const imgs = [...wrap.querySelectorAll('img')];
        if (imgs.every((i) => i.classList.contains('loaded'))) {
          const loading = wrap.querySelector('.land-thumb-loading');
          if (loading) loading.remove();
        }
      }
    });
  }

  applyAllThumbs() {
    for (const id of Object.keys(this.thumbs)) this.applyThumb(id, this.thumbs[id]);
  }

  // ============================================================ crear sala
  landscapeCardHtml(choice) {
    const sel = choice === this.createChoice;
    if (choice === RANDOM_LANDSCAPE) {
      return `<button class="land-card${sel ? ' selected' : ''}" type="button" role="radio" aria-checked="${sel}" data-choice="random">
        <div class="land-thumb"><span class="land-badge">SORPRESA</span>
          <div class="land-thumb-loading">Generando miniaturas…</div>
          <div class="land-collage">${LANDSCAPE_IDS.map((id) => `<img data-thumb="${id}" alt="">`).join('')}</div>
        </div>
        <div class="land-info"><div class="land-name">Aleatorio</div><div class="land-tag">La sala decide el paisaje con su semilla. Cada sala, un circuito nuevo.</div></div>
      </button>`;
    }
    const m = LANDSCAPES[choice];
    return `<button class="land-card${sel ? ' selected' : ''}" type="button" role="radio" aria-checked="${sel}" data-choice="${choice}">
      <div class="land-thumb"><div class="land-thumb-loading">Generando miniatura…</div><img data-thumb="${choice}" alt="Miniatura del paisaje ${m.name}"></div>
      <div class="land-info"><div class="land-name">${m.name}</div><div class="land-tag">${m.blurb}</div></div>
    </button>`;
  }

  buildCreateGrid() {
    const grid = $('#create-grid');
    grid.innerHTML = [RANDOM_LANDSCAPE, ...LANDSCAPE_IDS].map((c) => this.landscapeCardHtml(c)).join('');
    grid.querySelectorAll('.land-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.createChoice = card.dataset.choice;
        grid.querySelectorAll('.land-card').forEach((c) => {
          const on = c === card;
          c.classList.toggle('selected', on);
          c.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        this.applyChoicePreview();
      });
    });
    this.applyAllThumbs();
  }

  applyChoicePreview() {
    const c = this.createChoice;
    if (c === RANDOM_LANDSCAPE) this.setAttract('neon', LANDSCAPES.neon.previewSeed);
    else this.setAttract(c, LANDSCAPES[c].previewSeed);
  }

  async createRoom() {
    this.readMe();
    if (!hasOnlineConfig) {
      this.homeMessage('El juego online no está disponible ahora mismo.');
      return;
    }
    this.showConnecting('Creando sala…');
    const code = makeRoomCode(this.rng);
    const seed = makeRoomSeed(this.rng);
    const landscape = resolveLandscape(this.createChoice, seed);
    const lobby = {
      seed,
      landscapeChoice: this.createChoice,
      landscape,
      botFill: this.createBotFill,
      status: 'lobby',
      rev: 1,
      hostId: this.me.id,
    };
    const room = new RoomClient({ code, me: { id: this.me.id, name: this.me.name, color: this.me.color }, asHost: true });
    this.wireRoom(room);
    try {
      await room.connect();
    } catch (e) {
      this.hideConnecting();
      room.leave();
      this.showToast('No se pudo conectar con el servidor online. Inténtalo otra vez.', 3200);
      return;
    }
    this.room = room;
    this.mode = 'host';
    this.lobby = lobby;
    this.lastHeartbeat = 0;
    room.broadcastLobby(lobby);
    this.hideConnecting();
    this.setRoomUrl(code);
    this.enterLobby();
  }

  setRoomUrl(code) {
    try {
      const url = code ? `${location.pathname}?sala=${code}` : location.pathname;
      history.replaceState(null, '', url);
    } catch {
      /* nada */
    }
  }

  async joinRoomFromInput() {
    this.readMe();
    const code = normalizeRoomCode($('#input-code').value);
    $('#input-code').value = code;
    if (!isValidRoomCode(code)) {
      this.homeMessage('El código debe tener 5 caracteres (letras y números, sin O, I, 0 ni 1).');
      return;
    }
    if (!hasOnlineConfig) {
      this.homeMessage('El juego online no está disponible ahora mismo.');
      return;
    }
    if (this.room) await this.room.leave();
    this.showConnecting(`Buscando la sala ${code}…`);
    const room = new RoomClient({ code, me: { id: this.me.id, name: this.me.name, color: this.me.color }, asHost: false });
    this.wireRoom(room);
    try {
      await room.connect();
    } catch (e) {
      this.hideConnecting();
      room.leave();
      this.homeMessage('No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.');
      return;
    }
    // Dar un instante para que llegue la presencia de los demás
    await new Promise((r) => setTimeout(r, 450));
    if (room.others().length === 0) {
      this.hideConnecting();
      room.leave();
      this.homeMessage(`No hay ninguna sala abierta con el código ${code}. Pide el código correcto a tu amigo.`);
      return;
    }
    this.hideConnecting();
    this.room = room;
    this.mode = 'guest';
    this.setRoomUrl(code);
    this.enterLobby();
  }

  // ============================================================ sala online
  wireRoom(room) {
    room.on('players', (players) => {
      if (this.room !== room) return;
      if (this.state === 'lobby') this.renderPlayers();
      if (this.state === 'race' && this.sim && this.mode === 'host') {
        const present = new Set(players.map((p) => p.id));
        for (const r of [...this.sim.racers]) {
          if (!r.isBot && r.id !== this.me.id && !present.has(r.id)) this.sim.removeRacer(r.id);
        }
      }
    });
    room.on('host', (nowHost) => {
      if (this.room !== room) return;
      if (nowHost && this.state === 'lobby') {
        const base = this.lobby || room.lobby || { seed: makeRoomSeed(this.rng), landscapeChoice: RANDOM_LANDSCAPE, botFill: true };
        const status = base.status === 'racing' ? 'lobby' : base.status || 'lobby';
        this.lobby = { ...base, hostId: this.me.id, landscape: resolveLandscape(base.landscapeChoice, base.seed), status, rev: (base.rev || 0) + 1 };
        room.broadcastLobby(this.lobby);
        this.updateLobbyUI();
        this.showToast('Ahora eres el anfitrión de la sala');
      }
    });
    room.on('lobby', (lobby) => {
      if (this.room !== room) return;
      this.lobby = lobby;
      if (this.state === 'lobby') this.updateLobbyUI();
      else if (this.state === 'results' && lobby.status === 'lobby') this.enterLobby();
    });
    room.on('start', (payload) => {
      if (this.room !== room) return;
      if (this.state === 'race' && this.race && payload.raceId === this.race.raceId) return;
      this.beginRace({ mode: 'guest', ...payload });
    });
    room.on('st', (st) => {
      if (this.room !== room || this.state !== 'race' || !this.sim || !this.race) return;
      if (st.i === this.me.id || !this.sim.byId.has(st.i)) return;
      this.sim.applyRemoteState(st.i, st);
      this.renderer.pushRemoteSample(st.i, st.x, st.z, st.h, st.sp || 0);
    });
    room.on('bots', (payload) => {
      if (this.room !== room || this.state !== 'race' || !this.sim || !this.race) return;
      if (this.mode !== 'guest' || payload.r !== this.race.raceId) return;
      for (const b of payload.b) {
        if (!this.sim.byId.has(b.i)) continue;
        this.sim.applyBotState(b.i, b);
        this.renderer.pushRemoteSample(b.i, b.x, b.z, b.h, b.sp || 0);
      }
    });
    room.on('results', (payload) => {
      if (this.room !== room || !this.race || payload.r !== this.race.raceId) return;
      if (this.state === 'results') return;
      if (this.race.mode !== 'guest') return;
      this.showResults(payload.order, true, payload.rt);
    });
    room.on('status', (s) => {
      if (s === 'reconnecting') this.showToast('Conexión inestable: reconectando…', 2400);
    });
  }

  enterLobby() {
    this.state = 'lobby';
    this.paused = false;
    this.input.enabled = false;
    this.sim = null;
    this.race = null;
    this.closeModal();
    this.showScreen('lobby');
    if (!this.lobby && this.room) this.lobby = this.room.lobby || null;
    if (!this.lobby && this.room) {
      // Sala antigua sin configuración: pedir al anfitrión (o crear por defecto si lo soy)
      const seed = makeRoomSeed(this.rng);
      this.lobby = { seed, landscapeChoice: RANDOM_LANDSCAPE, landscape: resolveLandscape(RANDOM_LANDSCAPE, seed), botFill: true, status: 'lobby', rev: 1, hostId: this.room.hostId };
      if (this.room.isHost) this.room.broadcastLobby(this.lobby);
    }
    this.updateLobbyUI();
  }

  refreshLobbyThumb() {
    const img = $('#lobby-thumb');
    if (!img || !this.lobby) return;
    const land = resolveLandscape(this.lobby.landscapeChoice, this.lobby.seed);
    if (this.thumbs[land]) {
      if (img.src !== this.thumbs[land]) img.src = this.thumbs[land];
    } else {
      img.removeAttribute('src');
    }
    img.alt = `Paisaje: ${LANDSCAPES[land].name}`;
  }

  updateLobbyUI() {
    const lobby = this.lobby;
    if (!lobby) return;
    const room = this.room;
    const isHost = !!room?.isHost;
    const screen = $('#screen-lobby');
    screen.classList.toggle('is-host', isHost);
    screen.classList.toggle('is-guest', !isHost);
    $('#lobby-code').textContent = room?.code || '·····';
    $('#lobby-mode-pill').textContent = `SALA ONLINE · ${lobby.status === 'racing' ? 'CARRERA EN CURSO' : 'ESPERANDO'} `;
    const land = resolveLandscape(lobby.landscapeChoice, lobby.seed);
    const meta = LANDSCAPES[land];
    const track = this.getTrack(lobby.seed, land);
    $('#lobby-land-name').textContent = `${meta.name.toUpperCase()}${lobby.landscapeChoice === RANDOM_LANDSCAPE ? ' · ALEATORIO' : ''}`;
    $('#lobby-track-name').textContent = track.name;
    $('#lobby-stat-len').textContent = `${Math.round(track.length)} m`;
    $('#lobby-stat-corners').textContent = `${track.corners.length} curvas`;
    $('#lobby-stat-grip').textContent = `Agarre ${Math.round(meta.grip * 100)}%`;
    const est = estimatedRaceSeconds(track);
    $('#lobby-stat-race').textContent = `3 vueltas ≈ ${Math.floor(est / 60)}:${String(Math.floor(est % 60)).padStart(2, '0')} · tope 5:00`;
    const gripNote = meta.wet > 0.6 ? 'Asfalto mojado: menos agarre y más derrape.' : meta.wet > 0.2 ? 'Asfalto húmedo: agarre algo reducido.' : 'Asfalto seco: máximo agarre.';
    $('#lobby-seed-note').textContent = `Semilla del circuito ${lobby.seed} · ${gripNote} Recta principal ${Math.round(track.mainStraightLen)} m.`;
    drawLobbyMap($('#lobby-map'), track);
    this.refreshLobbyThumb();
    this.renderPlayers();
    const racing = lobby.status === 'racing';
    const hint = $('#lobby-hint');
    if (isHost) {
      $('#btn-lobby-bots').textContent = `Bots: ${lobby.botFill ? 'sí' : 'no'}`;
      $('#btn-start').disabled = racing;
      $('#btn-change-landscape').disabled = racing;
      hint.textContent = racing
        ? 'Hay una carrera en curso. Cuando termine podrás lanzar la revancha.'
        : 'Elige paisaje o deja que lo elija la semilla. Cuando estén todos, pulsa EMPEZAR CARRERA: cuenta atrás de 3,6 s y 3 vueltas.';
    } else {
      hint.textContent = racing
        ? 'Hay una carrera en curso. Espera a que termine para entrar en la siguiente.'
        : 'En cuanto el anfitrión pulse empezar, entrarás en la parrilla automáticamente. Puedes cambiar tu color arriba en la portada antes de entrar.';
    }
    this.setAttract(land, lobby.seed);
  }

  renderPlayers() {
    const list = $('#lobby-players');
    if (!list || !this.lobby) return;
    const room = this.room;
    const players = room?.players?.length ? room.players : [{ id: this.me.id, name: this.me.name, color: this.me.color, joinedAt: 1 }];
    const grid = buildGrid({ players, botFill: this.lobby.botFill, seed: this.lobby.seed });
    const hostId = room?.hostId || this.lobby.hostId;
    list.innerHTML = '';
    for (const p of grid) {
      const li = el('li', 'player-row' + (p.isBot ? ' is-bot' : ''));
      li.style.setProperty('--c', p.color);
      li.appendChild(el('span', 'p-name', p.name));
      if (p.isBot) li.appendChild(el('span', 'p-tag bot', 'BOT'));
      else if (p.id === hostId) li.appendChild(el('span', 'p-tag host', 'ANFITRIÓN'));
      if (p.id === this.me.id) li.appendChild(el('span', 'p-tag you', 'TÚ'));
      else if (!p.isBot && p.id !== hostId) li.appendChild(el('span', 'p-tag', 'LISTO'));
      list.appendChild(li);
    }
    const humans = players.length;
    $('#lobby-count').textContent = `${humans}/${MAX_GRID}`;
  }

  openLandscapeModal() {
    if (!this.room?.isHost || !this.lobby) return;
    const current = this.lobby.landscapeChoice;
    const cards = [RANDOM_LANDSCAPE, ...LANDSCAPE_IDS]
      .map((c) => {
        const sel = c === current ? ' selected' : '';
        if (c === RANDOM_LANDSCAPE) {
          return `<button class="land-card${sel}" type="button" data-pick="random"><div class="land-thumb"><span class="land-badge">SORPRESA</span><div class="land-thumb-loading">…</div><div class="land-collage">${LANDSCAPE_IDS.map((id) => `<img data-thumb="${id}" alt="">`).join('')}</div></div><div class="land-info"><div class="land-name">Aleatorio</div><div class="land-tag">Lo decide la semilla de la sala.</div></div></button>`;
        }
        const m = LANDSCAPES[c];
        return `<button class="land-card${sel}" type="button" data-pick="${c}"><div class="land-thumb"><div class="land-thumb-loading">…</div><img data-thumb="${c}" alt=""></div><div class="land-info"><div class="land-name">${m.name}</div><div class="land-tag">${m.tag}</div></div></button>`;
      })
      .join('');
    this.showModal(
      'landscape',
      `<div class="eyebrow">ANFITRIÓN</div><h3>Cambiar paisaje de la sala</h3><p>El trazado no cambia (misma semilla). Cambia el aspecto, el agarre y la decoración.</p>
       <div class="land-grid" id="modal-land-grid" style="grid-template-columns:repeat(5,1fr)">${cards}</div>
       <div class="modal-actions"><button class="btn-outline" type="button" id="modal-close">Cerrar</button></div>`,
    );
    this.applyAllThumbs();
    $('#modal-close', $('#modal-root')).addEventListener('click', () => this.closeModal());
    $('#modal-land-grid', $('#modal-root'))
      .querySelectorAll('.land-card')
      .forEach((card) => {
        card.addEventListener('click', () => {
          const pick = card.dataset.pick;
          const landscape = resolveLandscape(pick, this.lobby.seed);
          this.lobby = { ...this.lobby, landscapeChoice: pick, landscape, rev: (this.lobby.rev || 0) + 1 };
          this.room.broadcastLobby(this.lobby);
          this.closeModal();
          this.updateLobbyUI();
          this.showToast(`Paisaje: ${LANDSCAPES[landscape].name}`);
        });
      });
  }

  // ============================================================ salida de carrera
  hostStartRace() {
    if (!this.room?.isHost || !this.lobby) return;
    if (this.lobby.status === 'racing') return;
    this.audio.ensure();
    const seed = this.lobby.seed;
    const landscape = resolveLandscape(this.lobby.landscapeChoice, seed);
    const humans = this.room.players?.length ? this.room.players : [{ id: this.me.id, name: this.me.name, color: this.me.color, joinedAt: 1 }];
    const grid = buildGrid({ players: humans, botFill: this.lobby.botFill, seed });
    const raceId = `r${++this.raceSeq}-${Date.now().toString(36)}`;
    const startAt = Date.now() + 4900;
    const payload = { raceId, startAt, seed, landscape, grid, laps: LAPS };
    this.room.broadcastStart(payload);
    this.lobby = { ...this.lobby, status: 'racing', landscape, rev: (this.lobby.rev || 0) + 1 };
    this.room.broadcastLobby(this.lobby);
    this.beginRace({ mode: 'host', ...payload });
  }

  hostRematch() {
    if (!this.room?.isHost || !this.lobby) return;
    const seed = makeRoomSeed(this.rng);
    const landscape = resolveLandscape(this.lobby.landscapeChoice, seed);
    this.lobby = { ...this.lobby, seed, landscape };
    this.hostStartRace();
  }

  startSolo(choice) {
    const seed = makeRoomSeed(this.rng);
    const landscape = resolveLandscape(choice, seed);
    const grid = buildGrid({ players: [{ id: this.me.id, name: this.me.name, color: this.me.color, joinedAt: 1 }], botFill: true, seed });
    this.mode = 'solo';
    this.room = null;
    this.beginRace({ mode: 'solo', raceId: `solo-${++this.raceSeq}`, startAt: Date.now() + 3900, seed, landscape, grid, laps: LAPS });
  }

  beginRace({ mode, raceId, startAt, seed, landscape, grid, laps }) {
    this.closeModal();
    this.audio.ensure();
    const theme = LANDSCAPES[landscape] ? landscape : 'costa';
    const track = this.getTrack(seed, theme);
    this.renderer.loadWorld({ track, landscape: theme, seed });
    const startIn = mode === 'solo' ? 3.9 : Math.max(1.4, (startAt - Date.now()) / 1000);
    this.track = track;
    this.sim = new RaceSim({ track, grid, landscape: theme, localId: this.me.id, simBots: mode !== 'guest', startIn, laps: laps || LAPS });
    this.race = {
      mode,
      raceId,
      seed,
      landscape: theme,
      grid,
      track,
      startAt: Date.now() + startIn * 1000,
      startIn,
      sendAcc: 0,
      fxAcc: 0,
      lastCountShown: null,
      goShown: false,
      goShownAt: 0,
      localFinishedAt: 0,
      allHumansFinishedAt: 0,
      timeUpAt: 0,
      resultsSent: false,
      shownResult: false,
      jinglePlayed: false,
    };
    this.paused = false;
    this.debugAuto = null;
    this.input.enabled = true;
    this.input.touch.lookBack = false;
    this._perf = null; // medir fps de nuevo en esta carrera
    this.state = 'race';
    this.showScreen('race');
    // Minimapa
    this.minimapCanvas = $('#minimap');
    this.map = prepareMap(track, this.minimapCanvas, 12);
    $('#hud-pos-total').textContent = this.sim.racers.length;
    $('#hud-laps').textContent = this.sim.laps;
    $('#hud-trackname').textContent = `${track.name} · ${LANDSCAPES[theme].name}`;
    $('#race-wait').classList.add('hidden');
    $('#wrongway').classList.add('hidden');
    $('#race-toast').classList.add('hidden');
    const cd = $('#countdown');
    cd.classList.add('hidden');
    cd.classList.remove('go');
    this.raceShownAt = performance.now();
    this.updateHud();
  }

  // ============================================================ pausa
  openPause() {
    if (this.state !== 'race' || this.modalKind) return;
    if (this.race?.mode === 'solo') {
      this.paused = true;
      this.input.enabled = false;
      this.audio.silence();
      const q = `<div class="eyebrow">CARRERA EN PAUSA</div><h3>PAUSA</h3><p>El cronómetro está detenido. Respira y vuelve a la pista.</p>
        <div class="modal-actions">
          <button class="cta-primary" type="button" id="pause-resume"><span class="cta-main">CONTINUAR</span></button>
          <button class="btn-outline" type="button" id="pause-restart">Reiniciar carrera</button>
          <button class="btn-outline" type="button" id="pause-exit">Salir al menú</button>
        </div>`;
      this.showModal('pause-solo', q);
      $('#pause-resume', $('#modal-root')).addEventListener('click', () => this.resumeFromPause());
      $('#pause-restart', $('#modal-root')).addEventListener('click', () => {
        const r = this.race;
        this.closeModal();
        this.paused = false;
        this.beginRace({ mode: 'solo', raceId: r.raceId, startAt: Date.now(), seed: r.seed, landscape: r.landscape, grid: r.grid, laps: LAPS });
      });
      $('#pause-exit', $('#modal-root')).addEventListener('click', () => this.leaveToHome());
    } else {
      const q = `<div class="eyebrow">CARRERA ONLINE</div><h3>EN CARRERA</h3><p>En una carrera online no se puede pausar: tus rivales siguen corriendo. Si sales, tu coche desaparece de la pista.</p>
        <div class="modal-actions">
          <button class="cta-primary" type="button" id="pause-resume"><span class="cta-main">SEGUIR CORRIENDO</span></button>
          <button class="btn-outline" type="button" id="pause-exit">Salir de la carrera</button>
        </div>`;
      this.showModal('pause-online', q);
      this.input.enabled = false;
      $('#pause-resume', $('#modal-root')).addEventListener('click', () => this.resumeFromPause());
      $('#pause-exit', $('#modal-root')).addEventListener('click', () => this.leaveToHome());
    }
  }

  resumeFromPause() {
    const kind = this.modalKind;
    this.closeModal();
    if (kind === 'pause-solo') {
      this.paused = false;
      this.input.enabled = true;
      this.raceShownAt = performance.now() - 0; // sin efecto en la simulación
      this.last = performance.now();
    } else if (kind === 'pause-online') {
      this.input.enabled = true;
    }
  }

  // ============================================================ bucle principal
  frame(now) {
    requestAnimationFrame(this._frame);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time = now / 1000;
    try {
      if (this.state === 'race' && this.sim) this.raceFrame(dt, now);
      else if (this.state === 'results' && this.sim) {
        this.renderer.syncCars(this.sim.racers, { localId: this.me.id, dt });
        const l = this.sim.local;
        this.renderer.render(dt, this.time, { mode: 'orbit', local: l ? { x: l.x, z: l.z, heading: l.heading, speed: 0 } : null });
      } else {
        if (this.state === 'lobby' && this.room?.isHost && this.lobby && this.lobby.status === 'lobby' && now - this.lastHeartbeat > 1700) {
          this.lastHeartbeat = now;
          this.room.broadcastLobby(this.lobby);
        }
        this.attractFrame(dt, this.time);
      }
    } catch (e) {
      console.error('[frame]', e);
    }
  }

  // Si el dispositivo no aguanta MEDIA/ALTA, baja solo a BAJA (salvo que el usuario la haya elegido)
  _trackPerf(now) {
    if (this.qualityManual || this.quality === 'low') return;
    if (!this._perf) this._perf = { start: now, last: now, acc: 0, n: 0, done: false };
    const p = this._perf;
    if (p.done) return;
    const step = (now - p.last) / 1000;
    p.last = now;
    if (now - p.start < 700) return; // calentamiento (shaders, texturas)
    if (step > 0 && step < 0.5) {
      p.acc += step;
      p.n++;
    }
    if (p.acc >= 1.8 || p.n >= 90) {
      const fps = p.n / Math.max(0.001, p.acc);
      p.acc = 0;
      p.n = 0;
      if (fps < 26) {
        p.done = true;
        this.quality = 'low';
        this.updateQualityLabel();
        this.renderer.setQuality('low');
        this.showToast('Calidad gráfica: Baja (automático)');
      } else if (now - p.start > 7000) {
        p.done = true; // va bien, no hace falta seguir midiendo
      }
    }
  }

  raceFrame(dt, now) {
    const sim = this.sim;
    const race = this.race;
    if (!sim || !race) return;
    if (!this.paused) {
      this._trackPerf(now);
      const inp = this.debugAuto ? this.debugAuto(sim) : this.input.read();
      sim.setLocalInput(inp);
      sim.advance(dt);
      for (const ev of sim.drainEvents()) this.onSimEvent(ev);
      // Envío de estado por red (8,3 Hz)
      if (this.room && this.room.channel) {
        race.sendAcc += dt;
        if (race.sendAcc >= 0.12) {
          race.sendAcc = 0;
          const pkt = sim.localStatePacket();
          if (pkt) this.room.sendState(pkt);
          if (race.mode === 'host') {
            const bots = sim.botsPacket();
            if (bots.length) this.room.sendBots({ r: race.raceId, b: bots });
          }
        }
      }
      this.updateFxAndAudio(dt);
      this.updateRaceEnd(now);
      if (this.state !== 'race') return;
    } else {
      this.audio.silence();
    }
    this.renderer.syncCars(sim.racers, { localId: this.me.id, dt });
    const local = sim.local;
    const car = local.car;
    const camMode = sim.state === 'countdown' || local.finished ? 'orbit' : this.input.lookBack() ? 'lookback' : this.camView === 'car' ? 'car' : 'chase';
    this.renderer.render(dt, this.time, {
      mode: camMode,
      local: {
        x: local.x,
        z: local.z,
        heading: local.heading,
        speed: local.speed,
        ax: car ? car.axBody : 0,
        lat: car ? local.speed * car.yawRate : 0,
      },
    });
    this.updateCountdownUi();
    this.updateHud();
  }

  updateCountdownUi() {
    const sim = this.sim;
    const race = this.race;
    if (!sim || !race) return;
    const cd = $('#countdown');
    if (sim.state === 'countdown') {
      if (sim.countdown <= 3.05) {
        const n = Math.max(1, Math.ceil(sim.countdown));
        if (race.lastCountShown !== n) {
          race.lastCountShown = n;
          cd.textContent = String(n);
          cd.classList.remove('hidden', 'go');
          cd.style.animation = 'none';
          void cd.offsetWidth;
          cd.style.animation = '';
          this.audio.countdownBeep(false);
        }
        this.renderer.world?.setStartLights(4 - n, false);
      } else {
        this.renderer.world?.setStartLights(0, false);
      }
    } else if (!race.goShown) {
      race.goShown = true;
      race.goShownAt = performance.now();
      cd.textContent = '¡YA!';
      cd.classList.remove('hidden', 'go');
      cd.classList.add('go');
      cd.style.animation = 'none';
      void cd.offsetWidth;
      cd.style.animation = '';
      this.renderer.world?.setStartLights(0, true);
      setTimeout(() => {
        if (this.race === race) this.renderer.world?.setStartLights(0, false);
      }, 4000);
    }
    if (race.goShown && race.goShownAt && performance.now() - race.goShownAt > 950) cd.classList.add('hidden');
  }

  updateFxAndAudio(dt) {
    const local = this.sim.local;
    if (!local || !local.car) return;
    const car = local.car;
    const active = this.sim.state === 'racing' && !local.finished && !this.paused;
    this.audio.update({
      speed: Math.abs(car.forwardSpeed),
      throttle: local.throttle,
      slide: local.slide,
      wheelspin: local.wheelspin,
      scrape: local.scrape,
      active,
    });
    if (!active) return;
    const race = this.race;
    race.fxAcc += dt;
    if (race.fxAcc < 0.05) return;
    race.fxAcc = 0;
    if (local.slide > 0.36 && local.speed > 6) {
      const fx = Math.cos(local.heading);
      const fz = Math.sin(local.heading);
      this.renderer.spawnDriftSmoke(local.x - fx * 1.35, local.z - fz * 1.35, '#aeb6c4');
    }
    if (local.scrape > 0.32) {
      this.renderer._spawnFx('spark', local.x, 0.55, local.z, { life: 0.28, size: 0.4 });
    }
  }

  onSimEvent(ev) {
    const race = this.race;
    const me = this.me.id;
    switch (ev.type) {
      case 'go':
        this.audio.countdownBeep(true);
        break;
      case 'finish':
        if (ev.id === me) this.onLocalFinish(ev);
        break;
      case 'finalLap':
        if (ev.id === me) this.showRaceToast('¡ÚLTIMA VUELTA!', 2200);
        break;
      case 'lap':
        if (ev.id === me) this.showRaceToast(`VUELTA ${Math.min(LAPS - 1, ev.lap + 1)} DE ${LAPS} COMPLETADA · ${formatShortTime(ev.time)}`, 2100);
        break;
      case 'wall':
        if (ev.id === me) {
          this.renderer.spawnSparks(ev.x, 0.7, ev.z);
          this.camShake = 0.25;
        }
        break;
      case 'bump': {
        if ((ev.a === me || ev.b === me) && this.sim.local) {
          this.renderer.spawnSparks(this.sim.local.x, 0.6, this.sim.local.z);
        }
        break;
      }
      case 'reset':
        if (ev.id === me) this.showRaceToast(ev.manual ? 'COCHE RECOLOCADO EN PISTA' : 'SIN MOVIMIENTO · COCHE RECOLOCADO', 1800);
        break;
      case 'timeup':
        this.showRaceToast('¡BANDERA A CUADROS! TOPE DE 5:00', 2400);
        break;
      default:
        break;
    }
    void race;
  }

  onLocalFinish(ev) {
    const race = this.race;
    if (!race) return;
    race.localFinishedAt = performance.now();
    this.showRaceToast(`¡META! ${ev.rank}.º PUESTO · ${formatTime(ev.time)}`, 2800);
    if (!race.jinglePlayed) {
      race.jinglePlayed = true;
      this.audio.jingle();
    }
    if (this.room) {
      this.room.sendFinish({ i: this.me.id, r: race.raceId, ft: ev.time, bl: ev.best });
      if (this.mode === 'guest') {
        const humans = this.sim.racers.filter((r) => !r.isBot);
        if (humans.every((r) => r.finished) && !race.allHumansFinishedAt) race.allHumansFinishedAt = performance.now();
      }
    }
  }

  updateRaceEnd(now) {
    const sim = this.sim;
    const race = this.race;
    if (!sim || !race || race.shownResult) return;
    const humans = sim.racers.filter((r) => !r.isBot);
    const allHumansFinished = humans.length > 0 && humans.every((r) => r.finished);
    if (allHumansFinished && !race.allHumansFinishedAt) race.allHumansFinishedAt = now;

    if (race.mode === 'solo') {
      if (sim.state === 'timeup') {
        this.showResults(sim.results(), false);
        return;
      }
      const allDone = sim.racers.every((r) => r.finished);
      if (race.localFinishedAt && (allDone || now - race.localFinishedAt > 3200)) this.showResults(sim.results(), false);
    } else if (race.mode === 'host') {
      if (race.resultsSent) return;
      let shouldEnd = false;
      if (sim.state === 'timeup') shouldEnd = true;
      else if (allHumansFinished) shouldEnd = true;
      else if (race.localFinishedAt && now - race.localFinishedAt > 16000) shouldEnd = true;
      if (shouldEnd) this.hostSendResults();
    } else {
      if (race.allHumansFinishedAt && now - race.allHumansFinishedAt > 2600) this.showResults(sim.results(), false);
      else if (race.localFinishedAt && now - race.localFinishedAt > 24000) this.showResults(sim.results(), false);
      else if (sim.state === 'timeup') {
        if (!race.timeUpAt) race.timeUpAt = now;
        if (now - race.timeUpAt > 2500) this.showResults(sim.results(), false);
      }
    }
  }

  hostSendResults() {
    const race = this.race;
    if (!race || race.resultsSent) return;
    race.resultsSent = true;
    const order = this.sim.results().map((r) => ({ ...r }));
    if (this.room) {
      this.room.sendResults({ r: race.raceId, order, rt: +Math.min(this.sim.raceClock, RACE_TIME_CAP).toFixed(2) });
      if (this.lobby) {
        this.lobby = { ...this.lobby, status: 'results', rev: (this.lobby.rev || 0) + 1 };
        this.room.broadcastLobby(this.lobby);
      }
    }
    this.showResults(order, true);
  }

  // ============================================================ HUD
  updateHud() {
    const sim = this.sim;
    if (!sim || !sim.local) return;
    const local = sim.local;
    const idx = sim.standings.indexOf(local);
    $('#hud-pos').textContent = idx >= 0 ? idx + 1 : '–';
    $('#hud-lap').textContent = local.finished ? sim.laps : Math.min(sim.laps, local.lapsCompleted + 1);
    $('#hud-time').textContent = formatTime(Math.min(sim.raceClock, sim.timeCap));
    $('#hud-best').textContent = local.bestLap != null ? formatShortTime(local.bestLap) : '—';
    $('#hud-last').textContent = local.lastLap != null ? formatShortTime(local.lastLap) : '—';
    const kmh = Math.round(local.kmh || 0);
    $('#hud-speed').textContent = kmh;
    const sp = Math.abs(local.car ? local.car.forwardSpeed : local.speed || 0);
    const frac = Math.max(0, Math.min(1, sp / 48));
    $('#speed-arc').style.strokeDashoffset = String(235.62 * (1 - frac));
    $('#hud-gear').textContent = kmh < 2 ? 'N' : String(Math.min(6, 1 + Math.floor(kmh / 28)));
    const drifting = (local.slide || 0) > 0.42 && sim.state === 'racing' && !local.finished;
    $('#hud-drift').classList.toggle('show', drifting);
    $('#wrongway').classList.toggle('hidden', !(local.wrongWay && sim.state === 'racing' && !local.finished));
    if (this.map && this.minimapCanvas) drawMinimap(this.minimapCanvas, this.map, sim.track, sim.racers, this.me.id);

    const wait = $('#race-wait');
    if (local.finished && this.race && !this.race.shownResult) {
      const rank = idx + 1;
      let sub;
      if (this.race.mode === 'solo') sub = 'Esperando a que cruce la meta el resto de la parrilla…';
      else {
        const left = sim.racers.filter((r) => !r.finished && !r.isBot).length;
        sub = left > 0 ? `Esperando a ${left} piloto${left === 1 ? '' : 's'} más…` : 'Cerrando la clasificación…';
      }
      const title = `¡META! ${rank}.º PUESTO · ${formatTime(local.finishTime)}`;
      const titleEl = wait.querySelector('.rw-title');
      const subEl = wait.querySelector('.rw-sub');
      if (wait.classList.contains('hidden') || !titleEl) {
        wait.innerHTML = '';
        wait.appendChild(el('div', 'rw-title', title));
        wait.appendChild(el('div', 'rw-sub', sub));
      } else {
        if (titleEl.textContent !== title) titleEl.textContent = title;
        if (subEl.textContent !== sub) subEl.textContent = sub;
      }
      wait.classList.remove('hidden');
    } else if (!wait.classList.contains('hidden')) {
      wait.classList.add('hidden');
    }
  }

  // ============================================================ resultados / podio
  showResults(order, fromHost, raceTimeOverride) {
    const race = this.race;
    if (!race || race.shownResult) return;
    race.shownResult = true;
    this.state = 'results';
    this.paused = false;
    this.input.enabled = false;
    this.closeModal();
    this.audio.silence();
    if (!race.jinglePlayed) {
      race.jinglePlayed = true;
      this.audio.jingle();
    }
    const list = order && order.length ? order : [{ rank: 1, id: this.me.id, name: this.me.name, color: this.me.color, isBot: false, finished: true, finishTime: 0, bestLap: null }];
    const localRank = list.findIndex((o) => o.id === this.me.id) + 1;
    const meta = LANDSCAPES[race.landscape] || LANDSCAPES.costa;
    this.showScreen('results');
    $('#results-eyebrow').textContent = `${meta.name} · ${race.track.name} · ${LAPS} VUELTAS`;
    $('#results-title').textContent = localRank === 1 ? '¡VICTORIA!' : localRank > 0 && localRank <= 3 ? `¡PODIO! ${localRank}.º` : localRank > 3 ? `HAS QUEDADO ${localRank}.º` : 'CLASIFICACIÓN FINAL';
    const finishers = list.filter((o) => o.finished).length;
    // Tiempo oficial de carrera (el que anuncia el anfitrión si somos invitados)
    const raceTime = Number.isFinite(raceTimeOverride) ? Math.min(raceTimeOverride, RACE_TIME_CAP) : Math.min(this.sim.raceClock, RACE_TIME_CAP);
    $('#results-sub').textContent = `${finishers} de ${list.length} coches cruzaron la meta · tiempo de carrera ${formatTime(raceTime)}`;

    // Podio
    const podium = $('#podium');
    podium.innerHTML = '';
    const cols = [1, 0, 2].filter((i) => list[i]);
    for (const i of cols) {
      const o = list[i];
      const col = el('div', `podium-col podium-${i + 1}`);
      col.style.setProperty('--c', o.color);
      const driver = el('div', 'podium-driver');
      driver.appendChild(el('i', 'podium-dot'));
      driver.appendChild(el('span', null, `${o.name}${o.id === this.me.id ? ' · TÚ' : ''}${o.isBot ? ' · BOT' : ''}`));
      col.appendChild(driver);
      col.appendChild(el('div', 'podium-time', o.finished ? formatTime(o.finishTime) : 'Sin terminar'));
      col.appendChild(el('div', 'podium-best', o.bestLap != null ? `Mejor vuelta ${formatShortTime(o.bestLap)}` : 'Sin vuelta rápida'));
      col.appendChild(el('div', 'podium-step', String(i + 1)));
      podium.appendChild(col);
    }

    // Tabla completa
    const table = $('#results-table');
    table.innerHTML = '';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of ['Pos', 'Piloto', 'Tiempo total', 'Mejor vuelta', 'Vueltas']) hr.appendChild(el('th', null, h));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    list.forEach((o, i) => {
      const tr = document.createElement('tr');
      if (o.id === this.me.id) tr.className = 'me';
      tr.appendChild(el('td', 'r-pos', String(i + 1)));
      const drv = el('td');
      const d = el('div', 'r-driver');
      d.style.setProperty('--c', o.color);
      d.appendChild(el('i'));
      d.appendChild(el('span', null, o.name));
      if (o.id === this.me.id) d.appendChild(el('em', null, 'TÚ'));
      if (o.isBot) d.appendChild(el('em', null, 'BOT'));
      drv.appendChild(d);
      tr.appendChild(drv);
      tr.appendChild(el('td', null, o.finished ? formatTime(o.finishTime) : `Sin terminar${o.laps ? ` · ${o.laps} v` : ''}`));
      tr.appendChild(el('td', null, o.bestLap != null ? formatShortTime(o.bestLap) : '—'));
      tr.appendChild(el('td', null, o.finished ? String(LAPS) : `${Math.min(LAPS - 1, o.laps || 0)}/${LAPS}`));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    // Botones según modo
    const rematch = $('#btn-rematch');
    const lobbyBtn = $('#btn-results-lobby');
    const canRematch = race.mode === 'solo' || (race.mode === 'host' && this.room?.isHost);
    rematch.classList.toggle('hidden', !canRematch);
    lobbyBtn.classList.toggle('hidden', race.mode === 'solo');
    lobbyBtn.textContent = race.mode === 'guest' ? 'Volver a la sala' : 'Volver a la sala';
  }

  onRematch() {
    if (!this.race) return;
    if (this.race.mode === 'solo') {
      this.startSolo(this.race.landscape);
    } else if (this.race.mode === 'host' && this.room?.isHost) {
      this.hostRematch();
    }
  }

  onBackToLobby() {
    if (!this.room) {
      this.leaveToHome();
      return;
    }
    if (this.race?.mode === 'host' && this.room.isHost && this.lobby) {
      this.lobby = { ...this.lobby, status: 'lobby', rev: (this.lobby.rev || 0) + 1 };
      this.room.broadcastLobby(this.lobby);
    }
    this.enterLobby();
  }

  leaveToHome() {
    if (this.room) {
      this.room.leave();
      this.room = null;
    }
    this.lobby = null;
    this.sim = null;
    this.race = null;
    this.mode = null;
    this.paused = false;
    this.state = 'home';
    this.input.enabled = false;
    this.input.touch.lookBack = false;
    this.debugAuto = null;
    this.audio.silence();
    this.closeModal();
    this.hideConnecting();
    this.setRoomUrl('');
    this.showScreen('home');
    this.setAttract('neon', LANDSCAPES.neon.previewSeed);
  }
}

export { BotDriver };
