// Sala online sobre un canal de Supabase Realtime:
//  - Presence: quién está en la sala (nombre, color, orden de llegada).
//  - Broadcast: configuración del anfitrión, salida de carrera y estados.
// El anfitrión es el jugador que lleva más tiempo en la sala (el creador).
import { getSupabase, hasOnlineConfig } from './client.js';

export function playersFromPresence(state) {
  const out = [];
  for (const key of Object.keys(state || {})) {
    const metas = state[key];
    if (!metas || !metas.length) continue;
    const m = metas[metas.length - 1];
    if (!m || !m.id) continue;
    out.push({ id: m.id, name: m.name, color: m.color, isHost: !!m.isHost, joinedAt: m.joinedAt || 0, ready: !!m.ready });
  }
  out.sort((a, b) => a.joinedAt - b.joinedAt || String(a.id).localeCompare(String(b.id)));
  return out;
}

/** Anfitrión = jugador más antiguo de la sala. */
export function hostIdFromPlayers(players) {
  if (!players || !players.length) return null;
  return players[0].id;
}

export class RoomClient {
  constructor({ code, me, asHost = false }) {
    this.code = code;
    this.me = { ...me, isHost: !!asHost, joinedAt: Date.now() };
    this.channel = null;
    this.status = 'idle';
    this.players = [];
    this.hostId = null;
    this.isHost = false;
    this.lobby = null;
    this.handlers = new Map();
    this.firstSync = false;
    this.leaveTimer = null;
    this._onSync = this._onSync.bind(this);
  }

  on(evt, fn) {
    if (!this.handlers.has(evt)) this.handlers.set(evt, []);
    this.handlers.get(evt).push(fn);
    return this;
  }

  emit(evt, data) {
    const list = this.handlers.get(evt);
    if (!list) return;
    for (const fn of list) {
      try {
        fn(data);
      } catch (e) {
        console.error('[room] handler', evt, e);
      }
    }
  }

  static channelName(code) {
    return `asfalto:room:${code}`;
  }

  /**
   * Entra al canal. Devuelve una promesa que resuelve cuando la suscripción
   * está activa y la presencia se ha difundido.
   */
  connect() {
    const supabase = getSupabase();
    if (!supabase) return Promise.reject(new Error('online-no-config'));
    const ch = supabase.channel(RoomClient.channelName(this.code), {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: this.me.id },
      },
    });
    this.channel = ch;
    ch.on('presence', { event: 'sync' }, this._onSync);
    ch.on('presence', { event: 'join' }, () => this._onSync());
    ch.on('presence', { event: 'leave' }, () => this._onSync());
    ch.on('broadcast', { event: 'lobby' }, ({ payload }) => {
      if (!payload) return;
      this.lobby = payload;
      this.emit('lobby', payload);
    });
    ch.on('broadcast', { event: 'start' }, ({ payload }) => {
      if (payload) this.emit('start', payload);
    });
    ch.on('broadcast', { event: 'st' }, ({ payload }) => {
      if (payload && payload.i) this.emit('st', payload);
    });
    ch.on('broadcast', { event: 'bots' }, ({ payload }) => {
      if (payload && payload.b) this.emit('bots', payload);
    });
    ch.on('broadcast', { event: 'fin' }, ({ payload }) => {
      if (payload) this.emit('fin', payload);
    });
    ch.on('broadcast', { event: 'results' }, ({ payload }) => {
      if (payload) this.emit('results', payload);
    });
    ch.on('broadcast', { event: 'bye' }, ({ payload }) => {
      if (payload) this.emit('bye', payload);
    });

    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.emit('status', 'timeout');
          reject(new Error('timeout'));
        }
      }, 9000);
      ch.subscribe(async (status) => {
        this.status = status;
        if (status === 'SUBSCRIBED') {
          try {
            await ch.track({
              id: this.me.id,
              name: this.me.name,
              color: this.me.color,
              joinedAt: this.me.joinedAt,
              isHost: this.me.isHost,
              ready: false,
            });
          } catch (e) {
            console.warn('[room] track', e);
          }
          this.emit('status', 'connected');
          // Esperar al primer sync de presencia (o 1,4 s como mucho)
          const started = Date.now();
          const wait = () => {
            if (this.firstSync || Date.now() - started > 1400) {
              if (!settled) {
                settled = true;
                clearTimeout(timeout);
                resolve();
              }
            } else setTimeout(wait, 60);
          };
          wait();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.emit('status', 'reconnecting');
          if (!settled && Date.now() - this.me.joinedAt > 6000) {
            settled = true;
            clearTimeout(timeout);
            reject(new Error(status));
          }
        } else if (status === 'CLOSED') {
          this.emit('status', 'closed');
        }
      });
    });
  }

  _onSync() {
    const ch = this.channel;
    if (!ch) return;
    this.firstSync = true;
    const players = playersFromPresence(ch.presenceState());
    const prevHost = this.hostId;
    this.players = players;
    this.hostId = hostIdFromPlayers(players);
    const nowHost = this.hostId === this.me.id;
    const hostChanged = prevHost !== this.hostId;
    this.isHost = nowHost;
    if (hostChanged || nowHost) {
      ch.track({
        id: this.me.id,
        name: this.me.name,
        color: this.me.color,
        joinedAt: this.me.joinedAt,
        isHost: nowHost,
        ready: this.me.ready || false,
      }).catch(() => {});
    }
    this.emit('players', players);
    if (hostChanged) this.emit('host', nowHost);
  }

  /** Número de jugadores humanos distintos de mí. */
  others() {
    return this.players.filter((p) => p.id !== this.me.id);
  }

  async send(event, payload) {
    if (!this.channel) return 'no-channel';
    try {
      return await this.channel.send({ type: 'broadcast', event, payload });
    } catch (e) {
      return 'error';
    }
  }

  broadcastLobby(lobby) {
    this.lobby = lobby;
    return this.send('lobby', lobby);
  }

  broadcastStart(payload) {
    return this.send('start', payload);
  }

  sendState(payload) {
    return this.send('st', payload);
  }

  sendBots(payload) {
    return this.send('bots', payload);
  }

  sendFinish(payload) {
    return this.send('fin', payload);
  }

  sendResults(payload) {
    return this.send('results', payload);
  }

  /** Actualiza el estado de presencia (p. ej. listo). */
  updatePresence(patch) {
    Object.assign(this.me, patch);
    if (!this.channel) return;
    this.channel
      .track({
        id: this.me.id,
        name: this.me.name,
        color: this.me.color,
        joinedAt: this.me.joinedAt,
        isHost: this.isHost,
        ready: !!this.me.ready,
      })
      .catch(() => {});
  }

  async leave() {
    const ch = this.channel;
    this.channel = null;
    if (!ch) return;
    try {
      await ch.untrack();
    } catch {
      /* ignorar */
    }
    try {
      await ch.unsubscribe();
    } catch {
      /* ignorar */
    }
  }
}

export { hasOnlineConfig };
