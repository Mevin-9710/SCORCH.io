// SCORCH.io Continuous FFA Room Manager
// Runs authoritative 60 Hz SimWorld, 20 Hz viewport-culled snapshots, and dynamic bot backfill

import { INITIAL_TUNING, VALID_SKIN_IDS } from '../shared/constants.js';
import {
  MSG_TYPE,
  parseClientMessage,
  encodePlayerForSnapshot,
  encodePickupForSnapshot,
  round2,
} from '../shared/protocol.js';
import { SimWorld } from '../shared/simWorld.js';
import { BotBrain } from './botBrain.js';

export class RoomManager {
  constructor(options = {}) {
    this.world = new SimWorld(options);
    this.botBrain = new BotBrain();
    this.clients = new Map(); // clientId -> { ws, playerId, spectatePos, lastSkin }
    this.nextClientSeq = 1;
    this.nextBotSeq = 1;

    this.simTimer = null;
    this.lastStepMs = Date.now();
    this.accumSec = 0;
    this.snapshotTickAccum = 0;
    this.pendingEventsForBroadcast = [];

    this._ensureBotPopulation();
  }

  start() {
    if (this.simTimer) return;
    this.lastStepMs = Date.now();
    // 60 Hz fixed-timestep simulation loop with clamped catchup
    this.simTimer = setInterval(() => {
      const now = Date.now();
      const rawDt = Math.min(0.05, (now - this.lastStepMs) / 1000);
      this.lastStepMs = now;
      this.accumSec += rawDt;

      const fixedDt = this.world.tuning.DT;
      let steps = 0;
      while (this.accumSec >= fixedDt && steps < 4) {
        this.accumSec -= fixedDt;
        this._stepOnce(fixedDt);
        steps++;
      }
    }, 1000 / 60);
  }

  stop() {
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    for (const client of this.clients.values()) {
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore close errors
      }
    }
    this.clients.clear();
  }

  getStats() {
    let humans = 0;
    let bots = 0;
    for (const p of this.world.players.values()) {
      if (!p.alive) continue;
      if (p.isBot) bots++;
      else humans++;
    }
    return {
      clients: this.clients.size,
      humans,
      bots,
      pickups: this.world.pickups.length,
      peakPickups: this.world.peakPickups,
      tick: this.world.tick,
    };
  }

  handleConnection(ws) {
    const clientId = `c_${this.nextClientSeq++}`;
    const client = {
      id: clientId,
      ws,
      playerId: null,
      skinId: 'vermilion',
      spectateX: this.world.tuning.ARENA_WIDTH * 0.5,
      spectateY: this.world.tuning.ARENA_HEIGHT * 0.5,
      joinedAt: Date.now(),
    };
    this.clients.set(clientId, client);

    this._send(ws, {
      t: MSG_TYPE.WELCOME,
      clientId,
      arena: {
        w: this.world.tuning.ARENA_WIDTH,
        h: this.world.tuning.ARENA_HEIGHT,
      },
      tuning: {
        shieldSec: this.world.tuning.SHIELD_SEC,
        reviveRatio: this.world.tuning.REVIVE_RATIO,
        maxZoomOut: this.world.tuning.MAX_ZOOM_OUT,
        pickupCap: this.world.tuning.PICKUP_CAP,
        leaderPingSec: this.world.tuning.LEADER_PING_SEC,
      },
    });

    ws.on('message', (raw) => {
      const msg = parseClientMessage(raw.toString());
      if (!msg) return;
      this._handleClientMessage(client, msg);
    });

    ws.on('close', () => {
      this._handleDisconnect(client);
    });

    ws.on('error', () => {
      this._handleDisconnect(client);
    });
  }

  _handleClientMessage(client, msg) {
    switch (msg.t) {
      case MSG_TYPE.PING:
        this._send(client.ws, { t: MSG_TYPE.PONG, ts: msg.ts, st: round2(this.world.time) });
        break;

      case MSG_TYPE.SKIN_SELECT:
        if (VALID_SKIN_IDS.has(msg.skinId)) {
          client.skinId = msg.skinId;
          if (client.playerId) {
            this.world.setPlayerSkin(client.playerId, msg.skinId);
          }
        }
        break;

      case MSG_TYPE.JOIN: {
        // Remove previous player if re-joining for a fresh run
        if (client.playerId) {
          this.world.removePlayer(client.playerId);
        }
        const skinId = VALID_SKIN_IDS.has(msg.skinId) ? msg.skinId : client.skinId;
        client.skinId = skinId;
        const player = this.world.spawnPlayer({
          name: msg.name || 'Wanderer',
          skinId,
          isBot: false,
        });
        client.playerId = player.id;
        client.spectateX = player.x;
        client.spectateY = player.y;

        this._send(client.ws, {
          t: MSG_TYPE.WELCOME,
          clientId: client.id,
          playerId: player.id,
          runToken: player.runToken,
          arena: {
            w: this.world.tuning.ARENA_WIDTH,
            h: this.world.tuning.ARENA_HEIGHT,
          },
        });

        // Cleanly despawn an excess bot when real humans join
        this._ensureBotPopulation();
        break;
      }

      case MSG_TYPE.INPUT:
        if (client.playerId) {
          this.world.setPlayerInput(client.playerId, msg.a, msg.b);
        }
        break;

      case MSG_TYPE.REVIVE_REQUEST: {
        if (!client.playerId) return;
        const res = this.world.revivePlayer(client.playerId, msg.runToken);
        if (res.ok) {
          this._send(client.ws, {
            t: MSG_TYPE.REVIVED,
            playerId: client.playerId,
            tailLength: res.tailLength,
          });
        }
        break;
      }
    }
  }

  _handleDisconnect(client) {
    if (!this.clients.has(client.id)) return;
    this.clients.delete(client.id);
    if (client.playerId) {
      this.world.removePlayer(client.playerId);
      client.playerId = null;
    }
    this._ensureBotPopulation();
  }

  _stepOnce(dt) {
    // 1. Run bot brains through the exact same { targetAngle, boost } pipeline as humans
    for (const p of this.world.players.values()) {
      if (!p.alive || !p.isBot) continue;
      const cmd = this.botBrain.think(this.world, p);
      this.world.setPlayerInput(p.id, cmd.targetAngle, cmd.boost);
    }

    // 2. Step authoritative simulation
    this.world.step(dt);

    // 3. Process drained events (deaths, VFX/audio events)
    const tickEvents = this.world.drainEvents();
    for (let i = 0; i < tickEvents.length; i++) {
      const ev = tickEvents[i];
      if (ev.type === 'player_death') {
        const p = this.world.players.get(ev.playerId);
        if (p && p.isBot) {
          // Clean up dead bot and respawn replacement later via _ensureBotPopulation
          this.botBrain.removeBot(p.id);
          this.world.removePlayer(p.id);
        } else {
          // Notify owning human client with immutable end-of-run summary + revive eligibility
          for (const client of this.clients.values()) {
            if (client.playerId === ev.playerId) {
              client.spectateX = ev.x;
              client.spectateY = ev.y;
              this._send(client.ws, {
                t: MSG_TYPE.DEATH,
                cause: ev.cause,
                lastDeathLength: ev.lastDeathLength,
                reviveAvailable: ev.reviveAvailable,
                reviveLength: ev.reviveLength,
                runToken: ev.runToken,
                summary: ev.summary,
              });
              break;
            }
          }
        }
      }
      this.pendingEventsForBroadcast.push(ev);
    }

    // Maintain bot backfill every ~0.5s
    if (this.world.tick % 30 === 0) {
      this._ensureBotPopulation();
    }

    // 4. Broadcast 20 Hz viewport-culled snapshots (every 3 simulation ticks at 60 Hz)
    this.snapshotTickAccum++;
    const ticksPerSnapshot = Math.max(
      1,
      Math.round(this.world.tuning.TICK_RATE / this.world.tuning.SNAPSHOT_RATE)
    );
    if (this.snapshotTickAccum >= ticksPerSnapshot) {
      this.snapshotTickAccum = 0;
      this._broadcastSnapshots();
      this.pendingEventsForBroadcast = [];
    }
  }

  _ensureBotPopulation() {
    const target = this.world.tuning.TARGET_POPULATION;
    const aliveBots = [];
    let aliveHumans = 0;

    for (const p of this.world.players.values()) {
      if (!p.alive) continue;
      if (p.isBot) aliveBots.push(p);
      else aliveHumans++;
    }

    const total = aliveHumans + aliveBots.length;

    // Backfill bots if below target population
    if (total < target) {
      const needed = target - total;
      for (let i = 0; i < needed; i++) {
        const idx = this.nextBotSeq++;
        this.world.spawnPlayer({
          id: `bot_${idx}`,
          name: this.botBrain.pickName(),
          skinId: this.botBrain.pickSkin(idx),
          isBot: true,
          archetype: this.botBrain.pickArchetype(idx),
        });
      }
    } else if (total > target && aliveBots.length > 0) {
      // Despawn excess bots cleanly (prefer bots farthest from human players & shortest)
      let excess = total - target;
      aliveBots.sort((a, b) => a.tailLength - b.tailLength);
      for (let i = 0; i < aliveBots.length && excess > 0; i++) {
        const b = aliveBots[i];
        this.botBrain.removeBot(b.id);
        this.world.removePlayer(b.id);
        excess--;
      }
    }
  }

  _broadcastSnapshots() {
    if (this.clients.size === 0) return;

    const leaderboardFull = this.world.getLeaderboard();
    const top8 = leaderboardFull.slice(0, 8).map((r) => ({
      rk: r.rank,
      id: r.id,
      n: r.name,
      l: r.length,
      sk: r.skinId,
      bt: r.isBot ? 1 : 0,
    }));

    const leader = this.world.leaderId
      ? this.world.players.get(this.world.leaderId)
      : null;

    for (const client of this.clients.values()) {
      if (client.ws.readyState !== 1) continue;

      const self = client.playerId ? this.world.players.get(client.playerId) : null;
      let camX = client.spectateX;
      let camY = client.spectateY;
      let viewLen = 5;

      if (self && self.alive) {
        camX = self.x;
        camY = self.y;
        viewLen = self.tailLength;
        client.spectateX = self.x;
        client.spectateY = self.y;
      } else if (leader && leader.alive) {
        // Smoothly orbit/follow live action during lobby or after death
        client.spectateX += (leader.x - client.spectateX) * 0.08;
        client.spectateY += (leader.y - client.spectateY) * 0.08;
        camX = client.spectateX;
        camY = client.spectateY;
        viewLen = Math.min(14, leader.tailLength);
      }

      const view = this.world.getViewportRect(camX, camY, viewLen, 190);

      // Cull entities to this client's viewport
      const visPlayers = [];
      for (const p of this.world.players.values()) {
        if (!p.alive) continue;
        let inView =
          p.id === client.playerId ||
          (p.x >= view.minX &&
            p.x <= view.maxX &&
            p.y >= view.minY &&
            p.y <= view.maxY);

        if (!inView && p.segments.length > 0) {
          for (let i = 0; i < p.segments.length; i += 2) {
            const s = p.segments[i];
            if (
              s.x >= view.minX &&
              s.x <= view.maxX &&
              s.y >= view.minY &&
              s.y <= view.maxY
            ) {
              inView = true;
              break;
            }
          }
        }
        if (inView) {
          visPlayers.push(encodePlayerForSnapshot(p));
        }
      }

      // Cull pickups to this client's viewport
      const visPickups = [];
      for (let i = 0; i < this.world.pickups.length; i++) {
        const pk = this.world.pickups[i];
        if (!pk.revealed) continue;
        if (
          pk.x >= view.minX &&
          pk.x <= view.maxX &&
          pk.y >= view.minY &&
          pk.y <= view.maxY
        ) {
          visPickups.push(encodePickupForSnapshot(pk));
        }
      }

      // Cull transient VFX/audio events to viewport (or involving this player)
      const visEvents = [];
      for (let i = 0; i < this.pendingEventsForBroadcast.length; i++) {
        const ev = this.pendingEventsForBroadcast[i];
        const involvesMe =
          ev.playerId === client.playerId ||
          ev.attackerId === client.playerId ||
          ev.victimId === client.playerId ||
          ev.winnerId === client.playerId ||
          ev.loserId === client.playerId;
        const inBox =
          typeof ev.x === 'number' &&
          ev.x >= view.minX &&
          ev.x <= view.maxX &&
          ev.y >= view.minY &&
          ev.y <= view.maxY;
        if (involvesMe || inBox) {
          visEvents.push(ev);
        }
      }

      // Find player's own rank row if outside top 8
      let myRow = null;
      if (self && self.alive) {
        const found = leaderboardFull.find((r) => r.id === self.id);
        if (found) {
          myRow = {
            rk: found.rank,
            id: found.id,
            n: found.name,
            l: found.length,
            sk: found.skinId,
            bt: 0,
          };
        }
      }

      const leaderDir = this.world.getCoarseLeaderDirection(
        camX,
        camY,
        self && self.alive ? self.id : null,
        viewLen
      );

      this._send(client.ws, {
        t: MSG_TYPE.SNAPSHOT,
        st: round2(this.world.time),
        me: self && self.alive ? self.id : null,
        cx: Math.round(camX),
        cy: Math.round(camY),
        pl: visPlayers,
        pk: visPickups,
        lb: top8,
        mr: myRow,
        ld: leaderDir !== null ? round2(leaderDir) : null,
        ev: visEvents,
        tp: this.world.pickups.length,
        pp: this.world.peakPickups,
        tot: leaderboardFull.length,
      });
    }
  }

  _send(ws, payload) {
    if (ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore transient socket errors
    }
  }
}
