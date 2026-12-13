// SCORCH.io Deterministic Authoritative Simulation Engine
// Pure JS module (NO DOM / Canvas dependencies)

import {
  INITIAL_TUNING,
  VALID_SKIN_IDS,
  computeOrbRadius,
  computeZoomForLength,
  normalizeAngle,
  clamp,
} from './constants.js';

export class SimWorld {
  constructor(options = {}) {
    this.tuning = { ...INITIAL_TUNING, ...(options.tuning || {}) };
    this.rng = options.rng || Math.random;
    this.time = 0;
    this.tick = 0;

    this.nextPlayerSeq = 1;
    this.nextPickupId = 1;
    this.nextRunTokenSeq = 1;

    this.players = new Map(); // id -> PlayerState
    this.pickups = []; // Array<PickupState>
    this.recentHazards = []; // { x, y, expiresAt } for safe spawn avoidance
    this.events = []; // Per-tick transient events drained by server/client
    this.ambientSpawnAccum = 0;

    // Leader tracking
    this.leaderId = null;
    this.lastLeaderPingTime = 0;
    this.coarseLeaderPos = null; // Updated every LEADER_PING_SEC

    // Telemetry / diagnostics
    this.peakPickups = 0;
    this.totalAmbientEvicted = 0;
    this.totalStaleLootEvicted = 0;

    if (options.seedFuel !== false) {
      this._seedInitialFuel();
    }
  }

  _rand() {
    return this.rng();
  }

  _seedInitialFuel() {
    for (let i = 0; i < this.tuning.AMBIENT_FUEL_TARGET; i++) {
      this._spawnAmbientFuel();
    }
    this.peakPickups = Math.max(this.peakPickups, this.pickups.length);
  }

  _spawnAmbientFuel() {
    const pad = 90;
    const x = pad + this._rand() * (this.tuning.ARENA_WIDTH - pad * 2);
    const y = pad + this._rand() * (this.tuning.ARENA_HEIGHT - pad * 2);
    this.pickups.push({
      id: this.nextPickupId++,
      kind: 'fuel',
      x,
      y,
      value: 1,
      skinId: '',
      createdAt: this.time,
      revealAt: this.time,
      revealed: true,
      variant: Math.floor(this._rand() * 3),
    });
  }

  /**
   * Safe Spawn Placement Algorithm:
   * Generate candidate points inset safely from scroll border, reject points
   * too close to active heads/tails/combat/loot explosions, pick max min-clearance.
   */
  findSafeSpawn(candidateCount = 28) {
    const inset = this.tuning.SPAWN_BORDER_INSET;
    const w = this.tuning.ARENA_WIDTH;
    const h = this.tuning.ARENA_HEIGHT;
    const minClearTarget = this.tuning.MIN_SAFE_CLEARANCE;

    let bestAcceptable = null;
    let bestAcceptableDist = -1;
    let fallbackBest = null;
    let fallbackBestDist = -1;

    for (let c = 0; c < candidateCount; c++) {
      const cx = inset + this._rand() * (w - inset * 2);
      const cy = inset + this._rand() * (h - inset * 2);
      const clearance = this._computeClearance(cx, cy);

      if (clearance > fallbackBestDist) {
        fallbackBestDist = clearance;
        fallbackBest = { x: cx, y: cy };
      }
      if (clearance >= minClearTarget && clearance > bestAcceptableDist) {
        bestAcceptableDist = clearance;
        bestAcceptable = { x: cx, y: cy };
      }
    }

    const chosen = bestAcceptable || fallbackBest || { x: w * 0.5, y: h * 0.5 };
    // Face generally toward arena center so spawns never face directly into a border
    const toCenter = Math.atan2(h * 0.5 - chosen.y, w * 0.5 - chosen.x);
    const angle = normalizeAngle(toCenter + (this._rand() - 0.5) * 1.1);
    return { x: chosen.x, y: chosen.y, angle };
  }

  _computeClearance(x, y) {
    let minDist = Infinity;

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const hd = Math.hypot(x - p.x, y - p.y);
      if (hd < minDist) minDist = hd;
      // Check tail segments (step by 2 for speed when very long)
      const step = p.segments.length > 24 ? 2 : 1;
      for (let i = 0; i < p.segments.length; i += step) {
        const s = p.segments[i];
        const sd = Math.hypot(x - s.x, y - s.y);
        if (sd < minDist) minDist = sd;
      }
    }

    for (let i = 0; i < this.recentHazards.length; i++) {
      const hz = this.recentHazards[i];
      const d = Math.hypot(x - hz.x, y - hz.y);
      if (d < minDist) minDist = d;
    }

    // Also avoid active unrevealed / fresh loot explosions
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (pk.kind === 'loot' && this.time - pk.createdAt < 4.0) {
        const d = Math.hypot(x - pk.x, y - pk.y);
        if (d < minDist) minDist = d;
      }
    }

    return minDist;
  }

  _buildInitialTrailAndSegments(x, y, angle, length) {
    const trail = [];
    const totalDist =
      this.tuning.NECK_OFFSET +
      Math.max(1, length + 2) * this.tuning.SEGMENT_SPACING +
      40;
    const step = 4;
    const backX = -Math.cos(angle);
    const backY = -Math.sin(angle);
    const count = Math.ceil(totalDist / step);
    for (let i = 0; i <= count; i++) {
      trail.push({
        x: x + backX * i * step,
        y: y + backY * i * step,
      });
    }
    const segments = this._sampleSegmentsFromTrail(trail, length);
    return { trail, segments };
  }

  _sampleSegmentsFromTrail(trail, length) {
    const segments = [];
    if (length <= 0 || trail.length === 0) return segments;

    let targetDist = this.tuning.NECK_OFFSET;
    let accum = 0;
    let ti = 0;

    for (let s = 0; s < length; s++) {
      while (ti < trail.length - 1) {
        const a = trail[ti];
        const b = trail[ti + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (accum + segLen >= targetDist && segLen > 1e-6) {
          const t = (targetDist - accum) / segLen;
          segments.push({
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
          });
          break;
        }
        accum += segLen;
        ti++;
      }
      if (segments.length <= s) {
        const last = trail[trail.length - 1];
        segments.push({ x: last.x, y: last.y });
      }
      targetDist += this.tuning.SEGMENT_SPACING;
    }

    return segments;
  }

  spawnPlayer(options = {}) {
    const id = options.id || `p_${this.nextPlayerSeq++}`;
    const isBot = Boolean(options.isBot);
    const archetype = options.archetype || null;
    const skinId = VALID_SKIN_IDS.has(options.skinId) ? options.skinId : 'vermilion';
    const name = options.name || (isBot ? `Ember ${this.nextPlayerSeq}` : 'Wanderer');
    const spawn = options.position
      ? {
          x: options.position.x,
          y: options.position.y,
          angle: options.position.angle ?? 0,
        }
      : this.findSafeSpawn();

    const startLen =
      typeof options.tailLength === 'number'
        ? Math.max(0, Math.floor(options.tailLength))
        : this.tuning.START_LENGTH;

    const { trail, segments } = this._buildInitialTrailAndSegments(
      spawn.x,
      spawn.y,
      spawn.angle,
      startLen
    );

    const runToken = `run_${this.nextRunTokenSeq++}_${Math.floor(this._rand() * 1e6)}`;

    const player = {
      id,
      name,
      skinId,
      isBot,
      archetype,
      alive: true,
      x: spawn.x,
      y: spawn.y,
      angle: spawn.angle,
      vx: 0,
      vy: 0,
      input: {
        targetAngle: spawn.angle,
        boost: false,
      },
      isBoosting: false,
      boostBurnAccum: 0,
      tailLength: startLen,
      trail,
      segments,
      shieldTimer:
        typeof options.shieldTimer === 'number'
          ? options.shieldTimer
          : this.tuning.SHIELD_SEC,
      biteCooldowns: new Map(), // victimId -> seconds remaining
      bounceCooldowns: new Map(), // victimId -> seconds remaining
      cutFlashTimer: 0,
      isLeader: false,

      // Run & Revive tracking (server-authoritative)
      runToken,
      reviveUsed: false,
      lastDeathLength: 0,
      deathCause: null,
      runStartTime: this.time,
      peakLength: startLen,
      bitesLanded: 0,
      kills: 0,
      bestRank: 99,
      timeToFirstBite: null,
      boostTimeSec: 0,
      totalSeveredOrbs: 0,
      joinTick: this.tick,
    };

    this.players.set(id, player);
    this._recomputeLeader();
    return player;
  }

  removePlayer(id) {
    this.players.delete(id);
    if (this.leaderId === id) {
      this._recomputeLeader();
    }
  }

  setPlayerInput(id, targetAngle, boost) {
    const p = this.players.get(id);
    if (!p || !p.alive) return;
    if (Number.isFinite(targetAngle)) {
      p.input.targetAngle = normalizeAngle(targetAngle);
    }
    p.input.boost = Boolean(boost);
  }

  setPlayerSkin(id, skinId) {
    const p = this.players.get(id);
    if (!p || !VALID_SKIN_IDS.has(skinId)) return;
    p.skinId = skinId;
  }

  /**
   * Rewarded Revive (1 per run, server-authoritative):
   * L_revive = Math.max(3, Math.floor(REVIVE_RATIO * L_death))
   * where L_death is tail length AFTER fatal damage was applied, immediately before elimination.
   */
  revivePlayer(id, runToken) {
    const p = this.players.get(id);
    if (!p || p.alive) return { ok: false, reason: 'not_dead' };
    if (p.reviveUsed) return { ok: false, reason: 'revive_already_used' };
    if (runToken && runToken !== p.runToken) {
      return { ok: false, reason: 'invalid_run_token' };
    }

    p.reviveUsed = true;
    const reviveLen = Math.max(
      this.tuning.START_LENGTH,
      Math.floor(this.tuning.REVIVE_RATIO * p.lastDeathLength)
    );
    const spawn = this.findSafeSpawn();
    const { trail, segments } = this._buildInitialTrailAndSegments(
      spawn.x,
      spawn.y,
      spawn.angle,
      reviveLen
    );

    p.alive = true;
    p.x = spawn.x;
    p.y = spawn.y;
    p.angle = spawn.angle;
    p.vx = 0;
    p.vy = 0;
    p.input.targetAngle = spawn.angle;
    p.input.boost = false;
    p.isBoosting = false;
    p.boostBurnAccum = 0;
    p.tailLength = reviveLen;
    p.trail = trail;
    p.segments = segments;
    p.shieldTimer = this.tuning.SHIELD_SEC;
    p.biteCooldowns.clear();
    p.bounceCooldowns.clear();
    p.cutFlashTimer = 0;
    p.deathCause = null;
    p.peakLength = Math.max(p.peakLength, reviveLen);

    this._recomputeLeader();
    this.events.push({
      type: 'revive',
      playerId: p.id,
      x: p.x,
      y: p.y,
      tailLength: reviveLen,
    });
    return { ok: true, tailLength: reviveLen, player: p };
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  step(dt = this.tuning.DT) {
    this.time += dt;
    this.tick += 1;

    // 1. Clean expired recent hazards
    for (let i = this.recentHazards.length - 1; i >= 0; i--) {
      if (this.recentHazards[i].expiresAt <= this.time) {
        this.recentHazards.splice(i, 1);
      }
    }

    // 2. Activate staggered severed loot orbs as their domino reveal timestamp arrives
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (!pk.revealed && this.time >= pk.revealAt) {
        pk.revealed = true;
        this.events.push({
          type: 'loot_reveal',
          pickupId: pk.id,
          x: pk.x,
          y: pk.y,
          skinId: pk.skinId,
          chainIndex: pk.chainIndex || 0,
          chainTotal: pk.chainTotal || 1,
        });
      }
    }

    // 3. Advance alive players: timers, steering, boost burn, movement, trail/spine
    const aliveList = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      aliveList.push(p);

      // Tick cooldowns
      if (p.cutFlashTimer > 0) {
        p.cutFlashTimer = Math.max(0, p.cutFlashTimer - dt);
      }
      for (const [vid, rem] of p.biteCooldowns.entries()) {
        const next = rem - dt;
        if (next <= 0) p.biteCooldowns.delete(vid);
        else p.biteCooldowns.set(vid, next);
      }
      for (const [vid, rem] of p.bounceCooldowns.entries()) {
        const next = rem - dt;
        if (next <= 0) p.bounceCooldowns.delete(vid);
        else p.bounceCooldowns.set(vid, next);
      }

      // Flare Boost: unavailable at 0 orbs; activating Flare Boost cancels shield immediately
      const wantsBoost = p.input.boost && p.tailLength >= 1;
      if (wantsBoost && p.shieldTimer > 0) {
        p.shieldTimer = 0;
      } else if (p.shieldTimer > 0) {
        p.shieldTimer = Math.max(0, p.shieldTimer - dt);
      }

      p.isBoosting = wantsBoost;
      if (p.isBoosting) {
        p.boostTimeSec += dt;
        p.boostBurnAccum += dt;
        while (p.boostBurnAccum >= this.tuning.BOOST_BURN_SEC && p.tailLength >= 1) {
          p.boostBurnAccum -= this.tuning.BOOST_BURN_SEC;
          const tip =
            p.segments.length > 0
              ? p.segments[p.segments.length - 1]
              : { x: p.x, y: p.y };
          p.tailLength -= 1;
          p.segments.length = p.tailLength;
          this.events.push({
            type: 'boost_burn',
            playerId: p.id,
            x: tip.x,
            y: tip.y,
            skinId: p.skinId,
            remaining: p.tailLength,
          });
          if (p.tailLength === 0) {
            p.isBoosting = false;
            p.boostBurnAccum = 0;
            break;
          }
        }
      } else {
        p.boostBurnAccum = Math.max(0, p.boostBurnAccum - dt * 0.5);
      }

      // Constant turn rate regardless of tail length
      const diff = normalizeAngle(p.input.targetAngle - p.angle);
      const maxTurn = this.tuning.TURN_RATE * dt;
      if (Math.abs(diff) <= maxTurn) {
        p.angle = p.input.targetAngle;
      } else {
        p.angle = normalizeAngle(p.angle + Math.sign(diff) * maxTurn);
      }

      // Advance head + damped knockback impulse
      const speed = p.isBoosting ? this.tuning.BOOST_SPEED : this.tuning.BASE_SPEED;
      p.x += (Math.cos(p.angle) * speed + p.vx) * dt;
      p.y += (Math.sin(p.angle) * speed + p.vy) * dt;

      const damp = Math.exp(-this.tuning.KNOCKBACK_DAMPING * dt);
      p.vx *= damp;
      p.vy *= damp;
      if (Math.abs(p.vx) < 1) p.vx = 0;
      if (Math.abs(p.vy) < 1) p.vy = 0;

      // Record head into trail polyline & trim excess history
      const headNode = p.trail[0];
      if (!headNode || Math.hypot(p.x - headNode.x, p.y - headNode.y) >= 3.5) {
        p.trail.unshift({ x: p.x, y: p.y });
      } else {
        headNode.x = p.x;
        headNode.y = p.y;
      }

      const neededTrailDist =
        this.tuning.NECK_OFFSET +
        (p.tailLength + 3) * this.tuning.SEGMENT_SPACING +
        80;
      let distSum = 0;
      let trimIdx = p.trail.length;
      for (let i = 0; i < p.trail.length - 1; i++) {
        distSum += Math.hypot(
          p.trail[i + 1].x - p.trail[i].x,
          p.trail[i + 1].y - p.trail[i].y
        );
        if (distSum > neededTrailDist) {
          trimIdx = i + 2;
          break;
        }
      }
      if (trimIdx < p.trail.length) {
        p.trail.length = trimIdx;
      }

      p.segments = this._sampleSegmentsFromTrail(p.trail, p.tailLength);
    }

    // 4. Outer Scroll Border check (instant elimination)
    for (let i = 0; i < aliveList.length; i++) {
      const p = aliveList[i];
      if (!p.alive) continue;
      const r = this.tuning.HEAD_RADIUS;
      if (
        p.x < r ||
        p.x > this.tuning.ARENA_WIDTH - r ||
        p.y < r ||
        p.y > this.tuning.ARENA_HEIGHT - r
      ) {
        this._eliminatePlayer(p, 'border', null);
      }
    }

    // 5. Head-to-Head collisions (unshielded pairs only; shielded players phase through)
    for (let i = 0; i < aliveList.length; i++) {
      const a = aliveList[i];
      if (!a.alive || a.shieldTimer > 0) continue;
      for (let j = i + 1; j < aliveList.length; j++) {
        const b = aliveList[j];
        if (!b.alive || b.shieldTimer > 0) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const hitDist = this.tuning.HEAD_RADIUS * 2 - 2;
        if (dist < hitDist) {
          this._resolveHeadClash(a, b, dx, dy, dist);
        }
      }
    }

    // 6. Head-to-Enemy-Tail biting (unshielded only; passing through enemy tail NEVER kills attacker)
    for (let i = 0; i < aliveList.length; i++) {
      const attacker = aliveList[i];
      if (!attacker.alive || attacker.shieldTimer > 0) continue;

      for (let j = 0; j < aliveList.length; j++) {
        if (i === j) continue;
        const victim = aliveList[j];
        if (!victim.alive || victim.shieldTimer > 0) continue;
        if (victim.segments.length === 0) continue;
        if (attacker.biteCooldowns.has(victim.id)) continue;

        // Find the closest overlapping segment for precise cut geometry
        let hitSegIdx = -1;
        let hitBestDist = Infinity;
        for (let s = 0; s < victim.segments.length; s++) {
          const seg = victim.segments[s];
          const orbR = computeOrbRadius(s, victim.tailLength);
          const dist = Math.hypot(attacker.x - seg.x, attacker.y - seg.y);
          if (dist < this.tuning.HEAD_RADIUS + orbR - 2 && dist < hitBestDist) {
            hitBestDist = dist;
            hitSegIdx = s;
          }
        }

        if (hitSegIdx !== -1) {
          this._resolveTailBite(attacker, victim, hitSegIdx);
        }
      }
    }

    // 7. Pickup collection (ONLY pickups where revealed === true!)
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (!pk.revealed) continue;
      const pkR =
        pk.kind === 'fuel'
          ? this.tuning.FUEL_RADIUS
          : this.tuning.ORB_RADIUS_NECK * 0.85;
      const collectDist = this.tuning.HEAD_RADIUS + pkR + 7;

      let collector = null;
      let bestDist = collectDist;
      for (let j = 0; j < aliveList.length; j++) {
        const p = aliveList[j];
        if (!p.alive) continue;
        const d = Math.hypot(p.x - pk.x, p.y - pk.y);
        if (d < bestDist) {
          bestDist = d;
          collector = p;
        }
      }

      if (collector) {
        collector.tailLength += pk.value; // Strict 1:1 length rule
        if (collector.tailLength > collector.peakLength) {
          collector.peakLength = collector.tailLength;
        }
        collector.segments = this._sampleSegmentsFromTrail(
          collector.trail,
          collector.tailLength
        );
        this.events.push({
          type: 'pickup_collect',
          playerId: collector.id,
          kind: pk.kind,
          x: pk.x,
          y: pk.y,
          newLength: collector.tailLength,
        });
        this.pickups.splice(i, 1);
      }
    }

    // 8. Enforce Pickup Budget (250) & Eviction Order, and Ambient Fuel Spawning
    this._maintainPickups(dt);

    // 9. Recompute #1 Leader & coarse 4.5s leader ping
    this._recomputeLeader();
    if (
      this.time - this.lastLeaderPingTime >= this.tuning.LEADER_PING_SEC ||
      this.coarseLeaderPos === null
    ) {
      this.lastLeaderPingTime = this.time;
      const leader = this.leaderId ? this.players.get(this.leaderId) : null;
      if (leader && leader.alive) {
        this.coarseLeaderPos = { id: leader.id, x: leader.x, y: leader.y };
      } else {
        this.coarseLeaderPos = null;
      }
    }
  }

  _resolveHeadClash(a, b, dx, dy, dist) {
    const lenA = a.tailLength;
    const lenB = b.tailLength;
    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;

    this.recentHazards.push({ x: midX, y: midY, expiresAt: this.time + 3.0 });

    if (lenA > lenB) {
      a.kills += 1;
      const cause = lenB === 0 ? 'exposed_core' : 'head_to_head';
      this.events.push({
        type: 'head_clash',
        kind: 'kill',
        winnerId: a.id,
        loserId: b.id,
        x: midX,
        y: midY,
        loserSkin: b.skinId,
      });
      this._eliminatePlayer(b, cause, a.id);
    } else if (lenB > lenA) {
      b.kills += 1;
      const cause = lenA === 0 ? 'exposed_core' : 'head_to_head';
      this.events.push({
        type: 'head_clash',
        kind: 'kill',
        winnerId: b.id,
        loserId: a.id,
        x: midX,
        y: midY,
        loserSkin: a.skinId,
      });
      this._eliminatePlayer(a, cause, b.id);
    } else if (lenA === 0 && lenB === 0) {
      // 0 == 0 -> Mutual elimination
      this.events.push({
        type: 'head_clash',
        kind: 'mutual',
        playerA: a.id,
        playerB: b.id,
        x: midX,
        y: midY,
      });
      this._eliminatePlayer(a, 'exposed_core', b.id);
      this._eliminatePlayer(b, 'exposed_core', a.id);
    } else {
      // A == B > 0 -> Elastic recoil bounce / standoff, both survive & separate cleanly
      const nx = dist > 1e-4 ? dx / dist : Math.cos(a.angle);
      const ny = dist > 1e-4 ? dy / dist : Math.sin(a.angle);
      const overlap = Math.max(0, this.tuning.HEAD_RADIUS * 2 - dist) * 0.55 + 4;

      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const imp = this.tuning.HEAD_BOUNCE_IMPULSE;
      a.vx = -nx * imp;
      a.vy = -ny * imp;
      b.vx = nx * imp;
      b.vy = ny * imp;

      // Deflect headings slightly away so they separate cleanly
      a.angle = Math.atan2(-ny, -nx);
      b.angle = Math.atan2(ny, nx);

      this.events.push({
        type: 'head_clash',
        kind: 'bounce',
        playerA: a.id,
        playerB: b.id,
        x: midX,
        y: midY,
      });
    }
  }

  _resolveTailBite(attacker, victim, segIdx) {
    const seg = victim.segments[segIdx];

    // If Attacker has 0 tail embers -> cannot bite; harmless bounce off
    if (attacker.tailLength === 0) {
      if (attacker.bounceCooldowns.has(victim.id)) return;
      attacker.bounceCooldowns.set(victim.id, this.tuning.BOUNCE_COOLDOWN_SEC);

      const dx = attacker.x - seg.x;
      const dy = attacker.y - seg.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      const push = this.tuning.HEAD_RADIUS + this.tuning.ORB_RADIUS_NECK - dist + 8;
      if (push > 0) {
        attacker.x += nx * push;
        attacker.y += ny * push;
      }
      attacker.vx = nx * this.tuning.DENIED_BOUNCE_IMPULSE;
      attacker.vy = ny * this.tuning.DENIED_BOUNCE_IMPULSE;

      this.events.push({
        type: 'bite_denied',
        attackerId: attacker.id,
        victimId: victim.id,
        x: seg.x,
        y: seg.y,
      });
      return;
    }

    // Attacker has >= 1 tail ember:
    // 1. Transaction Cost: Attacker immediately consumes 1 ember from own tail tip (vaporized, NOT dropped)
    const attackerTip =
      attacker.segments.length > 0
        ? { ...attacker.segments[attacker.segments.length - 1] }
        : { x: attacker.x, y: attacker.y };
    attacker.tailLength -= 1;
    attacker.segments.length = attacker.tailLength;

    // 2. Cut Geometry: detach segments k..N (0-based segIdx..N-1), leaving 1..k-1 (0..segIdx-1)
    // Biting segment 1 (segIdx === 0) strips victim to 0 (Exposed Core), NOT an instant kill!
    const detached = victim.segments.slice(segIdx);
    victim.tailLength = segIdx;
    victim.segments.length = segIdx;

    // 3. Double-Bite Prevention: 0.4s bite cooldown per target + victim tip flash
    attacker.biteCooldowns.set(victim.id, this.tuning.BITE_COOLDOWN_SEC);
    victim.cutFlashTimer = this.tuning.BITE_COOLDOWN_SEC;

    // 4. Staggered Severed-Tail Explosion along original tail path + slight perpendicular scatter
    this._spawnStaggeredLoot(detached, victim.skinId);

    // 5. Metrics & VFX event
    attacker.bitesLanded += 1;
    attacker.totalSeveredOrbs += detached.length;
    if (attacker.timeToFirstBite === null) {
      attacker.timeToFirstBite = this.time - attacker.runStartTime;
    }

    this.recentHazards.push({ x: seg.x, y: seg.y, expiresAt: this.time + 3.5 });

    this.events.push({
      type: 'bite_slash',
      attackerId: attacker.id,
      victimId: victim.id,
      x: seg.x,
      y: seg.y,
      angle: attacker.angle,
      vaporizeX: attackerTip.x,
      vaporizeY: attackerTip.y,
      attackerSkin: attacker.skinId,
      victimSkin: victim.skinId,
      severedCount: detached.length,
      victimRemaining: victim.tailLength,
      attackerRemaining: attacker.tailLength,
    });
  }

  _spawnStaggeredLoot(detachedSegments, skinId) {
    const count = detachedSegments.length;
    if (count === 0) return;

    // Dynamic domino step delay: stepDelayMs = Math.min(40, 800 / severedCount)
    const stepDelaySec = Math.min(40, 800 / count) / 1000;
    const pad = 42;

    for (let i = 0; i < count; i++) {
      const seg = detachedSegments[i];
      // Compute tangent for perpendicular scatter so orbs remain visually separable
      const prev = i > 0 ? detachedSegments[i - 1] : seg;
      const next = i < count - 1 ? detachedSegments[i + 1] : seg;
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const tLen = Math.hypot(tx, ty);
      let px = 0;
      let py = 1;
      if (tLen > 1e-4) {
        px = -ty / tLen;
        py = tx / tLen;
      }
      // Alternate perpendicular sides slightly so sequential orbs separate cleanly
      const side = i % 2 === 0 ? 1 : -1;
      const scatter = side * (6 + this._rand() * 10);
      const jitterX = (this._rand() - 0.5) * 6;
      const jitterY = (this._rand() - 0.5) * 6;

      const lx = clamp(seg.x + px * scatter + jitterX, pad, this.tuning.ARENA_WIDTH - pad);
      const ly = clamp(seg.y + py * scatter + jitterY, pad, this.tuning.ARENA_HEIGHT - pad);

      const revealAt = this.time + (i + 1) * stepDelaySec;

      this.pickups.push({
        id: this.nextPickupId++,
        kind: 'loot',
        x: lx,
        y: ly,
        value: 1,
        skinId,
        createdAt: this.time,
        revealAt,
        revealed: false,
        chainIndex: i,
        chainTotal: count,
      });
    }

    this.peakPickups = Math.max(this.peakPickups, this.pickups.length);
  }

  _eliminatePlayer(player, cause, killerId) {
    if (!player.alive) return;

    // Save L_death AFTER fatal damage immediately before elimination
    player.lastDeathLength = player.tailLength;
    player.deathCause = cause;
    player.alive = false;
    player.isBoosting = false;

    const remainingSegments = player.segments.slice();
    player.segments = [];

    if (remainingSegments.length > 0) {
      this._spawnStaggeredLoot(remainingSegments, player.skinId);
    }

    this.recentHazards.push({
      x: player.x,
      y: player.y,
      expiresAt: this.time + 3.5,
    });

    const reviveLength = Math.max(
      this.tuning.START_LENGTH,
      Math.floor(this.tuning.REVIVE_RATIO * player.lastDeathLength)
    );

    this.events.push({
      type: 'player_death',
      playerId: player.id,
      killerId,
      cause,
      x: player.x,
      y: player.y,
      skinId: player.skinId,
      lastDeathLength: player.lastDeathLength,
      reviveAvailable: !player.reviveUsed,
      reviveLength,
      runToken: player.runToken,
      summary: {
        peakLength: player.peakLength,
        bitesLanded: player.bitesLanded,
        bestRank: player.bestRank === 99 ? this.getLeaderboard().length + 1 : player.bestRank,
        cause,
        runDuration: this.time - player.runStartTime,
        timeToFirstBite: player.timeToFirstBite,
        avgSeveredSize:
          player.bitesLanded > 0
            ? player.totalSeveredOrbs / player.bitesLanded
            : 0,
        boostUsagePct:
          this.time - player.runStartTime > 0
            ? (player.boostTimeSec / (this.time - player.runStartTime)) * 100
            : 0,
        reviveUsed: player.reviveUsed,
      },
    });
  }

  /**
   * Pickup Budget (250) & Strict Eviction Order:
   * 1. Evict oldest ambient fuel stones first.
   * 2. Evict oldest stale combat loot second.
   * 3. NEVER immediately delete freshly severed combat loot — allow brief burst overage
   *    and pause ambient fuel spawning until total pickups drop below 250.
   */
  _maintainPickups(dt) {
    const cap = this.tuning.PICKUP_CAP;

    if (this.pickups.length > cap) {
      // Pass 1: evict oldest ambient fuel stones first
      for (let i = 0; i < this.pickups.length && this.pickups.length > cap; ) {
        if (this.pickups[i].kind === 'fuel') {
          this.pickups.splice(i, 1);
          this.totalAmbientEvicted += 1;
        } else {
          i++;
        }
      }

      // Pass 2: evict oldest non-fresh combat loot (strictly older than FRESH_LOOT_PROTECT_SEC)
      if (this.pickups.length > cap) {
        const protectCutoff = this.time - this.tuning.FRESH_LOOT_PROTECT_SEC;
        for (let i = 0; i < this.pickups.length && this.pickups.length > cap; ) {
          const pk = this.pickups[i];
          if (pk.kind === 'loot' && pk.createdAt < protectCutoff) {
            this.pickups.splice(i, 1);
            this.totalStaleLootEvicted += 1;
          } else {
            i++;
          }
        }
      }
      // Pass 3: Freshly severed loot (createdAt >= protectCutoff) is NEVER immediately deleted
    }

    // Ambient fuel spawning: paused whenever total pickups >= PICKUP_CAP
    if (this.pickups.length < cap) {
      let ambientCount = 0;
      for (let i = 0; i < this.pickups.length; i++) {
        if (this.pickups[i].kind === 'fuel') ambientCount++;
      }
      if (ambientCount < this.tuning.AMBIENT_FUEL_TARGET) {
        this.ambientSpawnAccum += dt * this.tuning.AMBIENT_SPAWN_PER_SEC;
        while (
          this.ambientSpawnAccum >= 1 &&
          this.pickups.length < cap &&
          ambientCount < this.tuning.AMBIENT_FUEL_TARGET
        ) {
          this.ambientSpawnAccum -= 1;
          this._spawnAmbientFuel();
          ambientCount++;
        }
      }
    } else {
      this.ambientSpawnAccum = 0;
    }

    if (this.pickups.length > this.peakPickups) {
      this.peakPickups = this.pickups.length;
    }
  }

  _recomputeLeader() {
    const alive = [];
    for (const p of this.players.values()) {
      p.isLeader = false;
      if (p.alive) alive.push(p);
    }
    if (alive.length === 0) {
      this.leaderId = null;
      return;
    }
    alive.sort((a, b) => {
      if (b.tailLength !== a.tailLength) return b.tailLength - a.tailLength;
      return a.joinTick - b.joinTick;
    });
    alive[0].isLeader = true;
    this.leaderId = alive[0].id;

    // Update best rank for each alive player
    for (let i = 0; i < alive.length; i++) {
      const rank = i + 1;
      if (rank < alive[i].bestRank) {
        alive[i].bestRank = rank;
      }
    }
  }

  getLeaderboard() {
    const alive = [];
    for (const p of this.players.values()) {
      if (p.alive) alive.push(p);
    }
    alive.sort((a, b) => {
      if (b.tailLength !== a.tailLength) return b.tailLength - a.tailLength;
      return a.joinTick - b.joinTick;
    });
    return alive.map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      name: p.name,
      length: p.tailLength,
      skinId: p.skinId,
      isBot: p.isBot,
    }));
  }

  /**
   * Computes human-equivalent viewport rectangle for a given anchor point & tailLength.
   * Used both for snapshot culling and strict bot fog-of-war.
   */
  getViewportRect(x, y, tailLength, margin = 120) {
    const zoom = computeZoomForLength(tailLength);
    const halfW = this.tuning.VIEWPORT_HALF_W * zoom + margin;
    const halfH = this.tuning.VIEWPORT_HALF_H * zoom + margin;
    return {
      minX: x - halfW,
      maxX: x + halfW,
      minY: y - halfH,
      maxY: y + halfH,
      halfW,
      halfH,
      zoom,
    };
  }

  /**
   * Coarse #1 Leader Direction:
   * Returns null immediately if #1 is inside the viewer's viewport (or if viewer IS #1).
   * Otherwise returns the coarse direction angle (no distance/coordinates!) based on
   * the 4.5s scheduled coarseLeaderPos update.
   */
  getCoarseLeaderDirection(viewerX, viewerY, viewerId, viewerLength) {
    if (!this.leaderId || this.leaderId === viewerId) return null;
    const leader = this.players.get(this.leaderId);
    if (!leader || !leader.alive) return null;

    // Disappear IMMEDIATELY when #1 enters the player's viewport
    const view = this.getViewportRect(viewerX, viewerY, viewerLength, -40);
    if (
      leader.x >= view.minX &&
      leader.x <= view.maxX &&
      leader.y >= view.minY &&
      leader.y <= view.maxY
    ) {
      return null;
    }

    // Reappear using the coarse scheduled position (direction only, quantized to 16 sectors / 22.5 deg)
    const pos = this.coarseLeaderPos;
    if (!pos) return null;
    const rawAngle = Math.atan2(pos.y - viewerY, pos.x - viewerX);
    const sector = (Math.PI * 2) / 24;
    return Math.round(rawAngle / sector) * sector;
  }
}
