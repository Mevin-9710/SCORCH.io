// SCORCH.io Authoritative Network Client + Snapshot Interpolator + ?offline=1 Local Sim Mode

import { INITIAL_TUNING, normalizeAngle } from '../../shared/constants.js';
import {
  MSG_TYPE,
  encodePlayerForSnapshot,
  encodePickupForSnapshot,
  round2,
} from '../../shared/protocol.js';
import { SimWorld } from '../../shared/simWorld.js';
import { BotBrain } from '../../server/botBrain.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  const diff = normalizeAngle(b - a);
  return normalizeAngle(a + diff * t);
}

export class NetClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.ws = null;
    this.connected = false;
    this.offlineMode = this._detectOfflineFlag();

    this.arena = {
      w: INITIAL_TUNING.ARENA_WIDTH,
      h: INITIAL_TUNING.ARENA_HEIGHT,
    };
    this.playerId = null;
    this.runToken = '';
    this.rttMs = 0;

    // Interpolation buffers (20 Hz snapshots -> smooth 60 FPS render state)
    this.prevSnap = null;
    this.currSnap = null;
    this.snapReceivedAt = 0;
    this.snapIntervalMs = 1000 / INITIAL_TUNING.SNAPSHOT_RATE;

    // Input send throttling
    this.lastInputSendAt = 0;
    this.lastSentBoost = false;
    this.lastSentAngle = 0;

    // Timers & fallback tracking
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.handshakeTimer = null;
    this.destroyed = false;
    this.everOpened = false;
    this.wsFailCount = 0;
    this.pendingJoin = null;

    // Offline local SimWorld + BotBrain (when ?offline=1)
    this.offlineWorld = null;
    this.offlineBrain = null;
    this.offlineTimer = null;
    this.offlineNextBotSeq = 1;
    this.offlinePendingEvents = [];
    this.offlineSpectate = { x: this.arena.w * 0.5, y: this.arena.h * 0.5 };
  }

  _detectOfflineFlag() {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('offline') === '1';
  }

  _hasExplicitWsUrl() {
    if (typeof window !== 'undefined' && window.SCORCH_WS_URL) return true;
    const envUrl =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_WS_URL
        : '';
    return Boolean(envUrl);
  }

  _resolveWsUrl() {
    if (typeof window !== 'undefined' && window.SCORCH_WS_URL) {
      return window.SCORCH_WS_URL;
    }
    const envUrl =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_WS_URL
        : '';
    if (envUrl) return envUrl;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  _fallbackToOfflineSimulation() {
    if (this.destroyed || this.offlineMode) return;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.offlineMode = true;
    this._startOfflineSimulation();
  }

  connect() {
    if (this.offlineMode) {
      this._startOfflineSimulation();
      return;
    }
    this._openSocket();
  }

  destroy() {
    this.destroyed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
    if (this.offlineTimer) clearInterval(this.offlineTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  _openSocket() {
    if (this.destroyed) return;
    const url = this._resolveWsUrl();
    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      if (!this.everOpened && !this._hasExplicitWsUrl()) {
        if (this.handshakeTimer) clearTimeout(this.handshakeTimer);
        this.handshakeTimer = setTimeout(() => {
          if (!this.everOpened && !this.destroyed && !this.offlineMode) {
            this._fallbackToOfflineSimulation();
          }
        }, 2500);
      }

      ws.addEventListener('open', () => {
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.connected = true;
        this.everOpened = true;
        this.wsFailCount = 0;
        this.callbacks.onConnectionChange?.(true);
        this._startPingLoop();
        if (this.pendingJoin) {
          const { name, skinId } = this.pendingJoin;
          this.pendingJoin = null;
          this.sendJoin(name, skinId);
        }
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          this._handleServerMessage(msg);
        } catch {
          // ignore malformed frames
        }
      });

      ws.addEventListener('close', () => {
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.connected = false;
        this.callbacks.onConnectionChange?.(false);
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.destroyed || this.offlineMode) return;

        // If no WebSocket backend exists (e.g., static Vercel deployment without VITE_WS_URL),
        // seamlessly fall back to the local SimWorld + BotBrain arena instead of looping forever.
        if (!this.everOpened) {
          this.wsFailCount += 1;
          const maxQuickRetries = this._hasExplicitWsUrl() ? 3 : 1;
          if (this.wsFailCount >= maxQuickRetries) {
            this._fallbackToOfflineSimulation();
            return;
          }
          this.reconnectTimer = setTimeout(() => this._openSocket(), 300);
          return;
        }

        this.reconnectTimer = setTimeout(() => this._openSocket(), 1500);
      });

      ws.addEventListener('error', () => {
        // close event will handle reconnect cleanly
      });
    } catch {
      if (!this.destroyed) {
        this.reconnectTimer = setTimeout(() => this._openSocket(), 2000);
      }
    }
  }

  _startPingLoop() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    const sendPing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ t: MSG_TYPE.PING, ts: performance.now() }));
      }
    };
    sendPing();
    this.pingTimer = setInterval(sendPing, 2000);
  }

  _handleServerMessage(msg) {
    switch (msg.t) {
      case MSG_TYPE.WELCOME:
        if (msg.arena) this.arena = msg.arena;
        if (msg.playerId) this.playerId = msg.playerId;
        if (msg.runToken) this.runToken = msg.runToken;
        this.callbacks.onWelcome?.(msg);
        break;

      case MSG_TYPE.PONG:
        if (typeof msg.ts === 'number') {
          this.rttMs = Math.max(0, performance.now() - msg.ts);
        }
        break;

      case MSG_TYPE.SNAPSHOT:
        this._ingestSnapshot(msg);
        break;

      case MSG_TYPE.DEATH:
        this.callbacks.onDeath?.(msg);
        break;

      case MSG_TYPE.REVIVED:
        this.callbacks.onRevived?.(msg);
        break;
    }
  }

  _ingestSnapshot(snap) {
    const now = performance.now();
    if (this.currSnap) {
      const delta = now - this.snapReceivedAt;
      if (delta > 15 && delta < 160) {
        this.snapIntervalMs = this.snapIntervalMs * 0.8 + delta * 0.2;
      }
      this.prevSnap = this.currSnap;
    } else {
      this.prevSnap = snap;
    }

    // Index players by id for fast O(1) interpolation lookup
    snap._playerMap = new Map();
    if (Array.isArray(snap.pl)) {
      for (let i = 0; i < snap.pl.length; i++) {
        snap._playerMap.set(snap.pl[i].id, snap.pl[i]);
      }
    }

    this.currSnap = snap;
    this.snapReceivedAt = now;
    this.callbacks.onSnapshot?.(snap, this.rttMs);
  }

  sendJoin(name, skinId) {
    if (this.offlineMode) {
      if (!this.offlineWorld) {
        this.pendingJoin = { name, skinId };
        return;
      }
      this.pendingJoin = null;
      if (this.playerId) this.offlineWorld.removePlayer(this.playerId);
      const p = this.offlineWorld.spawnPlayer({
        name: name || 'Wanderer',
        skinId,
        isBot: false,
      });
      this.playerId = p.id;
      this.runToken = p.runToken;
      this.callbacks.onWelcome?.({
        playerId: p.id,
        runToken: p.runToken,
        arena: this.arena,
      });
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.pendingJoin = { name, skinId };
      return;
    }
    this.pendingJoin = null;
    this._sendRaw({ t: MSG_TYPE.JOIN, name, skinId });
  }

  sendSkinSelect(skinId) {
    if (this.offlineMode) {
      if (this.offlineWorld && this.playerId) {
        this.offlineWorld.setPlayerSkin(this.playerId, skinId);
      }
      return;
    }
    this._sendRaw({ t: MSG_TYPE.SKIN_SELECT, skinId });
  }

  sendReviveRequest() {
    if (this.offlineMode) {
      if (!this.offlineWorld || !this.playerId) return;
      const res = this.offlineWorld.revivePlayer(this.playerId, this.runToken);
      if (res.ok) {
        this.callbacks.onRevived?.({
          playerId: this.playerId,
          tailLength: res.tailLength,
        });
      }
      return;
    }
    this._sendRaw({ t: MSG_TYPE.REVIVE_REQUEST, runToken: this.runToken });
  }

  sendInput(targetAngle, boost) {
    if (this.offlineMode) {
      if (this.offlineWorld && this.playerId) {
        this.offlineWorld.setPlayerInput(this.playerId, targetAngle, boost);
      }
      return;
    }
    const now = performance.now();
    const angleChanged = Math.abs(normalizeAngle(targetAngle - this.lastSentAngle)) > 0.015;
    const boostChanged = Boolean(boost) !== this.lastSentBoost;
    if (!boostChanged && !angleChanged && now - this.lastInputSendAt < 85) return;
    if (!boostChanged && now - this.lastInputSendAt < 30) return;

    this.lastInputSendAt = now;
    this.lastSentAngle = targetAngle;
    this.lastSentBoost = Boolean(boost);
    this._sendRaw({
      t: MSG_TYPE.INPUT,
      a: round2(targetAngle),
      b: Boolean(boost),
    });
  }

  _sendRaw(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(obj));
      } catch {
        // ignore transient send errors
      }
    }
  }

  /**
   * Produces smoothly interpolated world state at 60 FPS from the latest two 20 Hz snapshots.
   */
  getInterpolatedState() {
    const curr = this.currSnap;
    if (!curr) return null;
    const prev = this.prevSnap || curr;

    const elapsed = performance.now() - this.snapReceivedAt;
    const alpha = Math.max(0, Math.min(1.15, elapsed / Math.max(20, this.snapIntervalMs)));
    const clampedAlpha = Math.min(1, alpha);

    const prevMap = prev._playerMap || new Map();
    const players = new Array(curr.pl.length);

    for (let i = 0; i < curr.pl.length; i++) {
      const cp = curr.pl[i];
      const pp = prevMap.get(cp.id);
      if (!pp) {
        players[i] = cp;
        continue;
      }

      // Snap smoothly if player respawned far away
      const jumpDist = Math.hypot(cp.x - pp.x, cp.y - pp.y);
      if (jumpDist > 260) {
        players[i] = cp;
        continue;
      }

      const x = lerp(pp.x, cp.x, alpha);
      const y = lerp(pp.y, cp.y, alpha);
      const a = lerpAngle(pp.a, cp.a, clampedAlpha);

      const segs = new Array(cp.s.length);
      for (let k = 0; k < cp.s.length; k += 2) {
        if (k + 1 < pp.s.length) {
          segs[k] = lerp(pp.s[k], cp.s[k], clampedAlpha);
          segs[k + 1] = lerp(pp.s[k + 1], cp.s[k + 1], clampedAlpha);
        } else {
          segs[k] = cp.s[k];
          segs[k + 1] = cp.s[k + 1];
        }
      }

      players[i] = {
        ...cp,
        x,
        y,
        a,
        s: segs,
      };
    }

    const camX =
      Math.hypot(curr.cx - prev.cx, curr.cy - prev.cy) > 300
        ? curr.cx
        : lerp(prev.cx, curr.cx, clampedAlpha);
    const camY =
      Math.hypot(curr.cx - prev.cx, curr.cy - prev.cy) > 300
        ? curr.cy
        : lerp(prev.cy, curr.cy, clampedAlpha);

    return {
      time: curr.st,
      me: curr.me,
      camX,
      camY,
      players,
      pickups: curr.pk,
      leaderboard: curr.lb,
      myRow: curr.mr,
      leaderDir: curr.ld,
      totalPickups: curr.tp,
      peakPickups: curr.pp,
      totalPlayers: curr.tot,
    };
  }

  // ?offline=1 local simulation runner (identical SimWorld + BotBrain rules)
  _startOfflineSimulation() {
    this.offlineWorld = new SimWorld();
    this.offlineBrain = new BotBrain();
    this.connected = true;
    this.callbacks.onConnectionChange?.(true);
    this._ensureOfflineBots();
    if (this.pendingJoin) {
      const { name, skinId } = this.pendingJoin;
      this.pendingJoin = null;
      this.sendJoin(name, skinId);
    }
    this._emitOfflineSnapshot();

    let tickCount = 0;
    this.offlineTimer = setInterval(() => {
      const world = this.offlineWorld;
      for (const p of world.players.values()) {
        if (!p.alive || !p.isBot) continue;
        const cmd = this.offlineBrain.think(world, p);
        world.setPlayerInput(p.id, cmd.targetAngle, cmd.boost);
      }
      world.step(world.tuning.DT);
      const evs = world.drainEvents();
      for (const ev of evs) {
        if (ev.type === 'player_death') {
          const dead = world.players.get(ev.playerId);
          if (dead && dead.isBot) {
            this.offlineBrain.removeBot(dead.id);
            world.removePlayer(dead.id);
          } else if (ev.playerId === this.playerId) {
            this.offlineSpectate = { x: ev.x, y: ev.y };
            this.callbacks.onDeath?.({
              cause: ev.cause,
              lastDeathLength: ev.lastDeathLength,
              reviveAvailable: ev.reviveAvailable,
              reviveLength: ev.reviveLength,
              runToken: ev.runToken,
              summary: ev.summary,
            });
          }
        }
        this.offlinePendingEvents.push(ev);
      }

      tickCount++;
      if (tickCount % 30 === 0) this._ensureOfflineBots();
      if (tickCount % 3 === 0) {
        this._emitOfflineSnapshot();
        this.offlinePendingEvents = [];
      }
    }, 1000 / 60);
  }

  _ensureOfflineBots() {
    const world = this.offlineWorld;
    let alive = 0;
    for (const p of world.players.values()) {
      if (p.alive) alive++;
    }
    while (alive < world.tuning.TARGET_POPULATION) {
      const idx = this.offlineNextBotSeq++;
      world.spawnPlayer({
        id: `bot_${idx}`,
        name: this.offlineBrain.pickName(),
        skinId: this.offlineBrain.pickSkin(idx),
        isBot: true,
        archetype: this.offlineBrain.pickArchetype(idx),
      });
      alive++;
    }
  }

  _emitOfflineSnapshot() {
    const world = this.offlineWorld;
    const self = this.playerId ? world.players.get(this.playerId) : null;
    const leader = world.leaderId ? world.players.get(world.leaderId) : null;

    let camX = this.offlineSpectate.x;
    let camY = this.offlineSpectate.y;
    let viewLen = 5;

    if (self && self.alive) {
      camX = self.x;
      camY = self.y;
      viewLen = self.tailLength;
      this.offlineSpectate = { x: self.x, y: self.y };
    } else if (leader && leader.alive) {
      this.offlineSpectate.x += (leader.x - this.offlineSpectate.x) * 0.08;
      this.offlineSpectate.y += (leader.y - this.offlineSpectate.y) * 0.08;
      camX = this.offlineSpectate.x;
      camY = this.offlineSpectate.y;
      viewLen = Math.min(14, leader.tailLength);
    }

    const view = world.getViewportRect(camX, camY, viewLen, 190);
    const pl = [];
    for (const p of world.players.values()) {
      if (!p.alive) continue;
      pl.push(encodePlayerForSnapshot(p));
    }
    const pk = [];
    for (const item of world.pickups) {
      if (!item.revealed) continue;
      if (
        item.x >= view.minX &&
        item.x <= view.maxX &&
        item.y >= view.minY &&
        item.y <= view.maxY
      ) {
        pk.push(encodePickupForSnapshot(item));
      }
    }

    const lbFull = world.getLeaderboard();
    const lb = lbFull.slice(0, 8).map((r) => ({
      rk: r.rank,
      id: r.id,
      n: r.name,
      l: r.length,
      sk: r.skinId,
      bt: r.isBot ? 1 : 0,
    }));
    const myEntry = self && self.alive ? lbFull.find((r) => r.id === self.id) : null;
    const mr = myEntry
      ? {
          rk: myEntry.rank,
          id: myEntry.id,
          n: myEntry.name,
          l: myEntry.length,
          sk: myEntry.skinId,
          bt: 0,
        }
      : null;

    const ld = world.getCoarseLeaderDirection(
      camX,
      camY,
      self && self.alive ? self.id : null,
      viewLen
    );

    this._ingestSnapshot({
      t: MSG_TYPE.SNAPSHOT,
      st: round2(world.time),
      me: self && self.alive ? self.id : null,
      cx: Math.round(camX),
      cy: Math.round(camY),
      pl,
      pk,
      lb,
      mr,
      ld: ld !== null ? round2(ld) : null,
      ev: this.offlinePendingEvents,
      tp: world.pickups.length,
      pp: world.peakPickups,
      tot: lbFull.length,
    });
  }
}
