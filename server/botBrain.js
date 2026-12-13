// SCORCH.io 5 Bot Archetypes with Strict Human-Equivalent Viewport Fog-of-War
// Pure JS module — uses the exact same { targetAngle, boost } input interface as humans.

import { normalizeAngle, SKINS } from '../shared/constants.js';

export const BOT_ARCHETYPES = Object.freeze([
  'forager',
  'flank_biter',
  'head_hunter',
  'vulture',
  'survivor',
]);

const BOT_CALLSIGNS = [
  'Ash-Bot',
  'Cinder-Bot',
  'Sumi-Bot',
  'Soot-Bot',
  'Koji-Bot',
  'Pyre-Bot',
  'Kiln-Bot',
  'Flint-Bot',
  'Singe-Bot',
  'Wick-Bot',
  'Tinder-Bot',
  'Hearth-Bot',
  'Char-Bot',
  'Ember-Bot',
  'Brush-Bot',
  'Scroll-Bot',
  'Spark-Bot',
  'Coal-Bot',
];

const CORE_SKIN_IDS = SKINS.filter((s) => !s.rewarded).map((s) => s.id);

export class BotBrain {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.memory = new Map(); // botId -> { nextThinkAt, wanderAngle, lastTargetAngle, lastBoost }
    this.nameCursor = 0;
  }

  pickArchetype(index) {
    return BOT_ARCHETYPES[index % BOT_ARCHETYPES.length];
  }

  pickName() {
    const base = BOT_CALLSIGNS[this.nameCursor % BOT_CALLSIGNS.length];
    const cycle = Math.floor(this.nameCursor / BOT_CALLSIGNS.length);
    this.nameCursor++;
    return cycle === 0 ? base : `${base} ${cycle + 1}`;
  }

  pickSkin(index) {
    return CORE_SKIN_IDS[index % CORE_SKIN_IDS.length];
  }

  removeBot(id) {
    this.memory.delete(id);
  }

  /**
   * Computes { targetAngle, boost } for a single bot inspecting ONLY entities/pickups
   * inside its own human-equivalent viewport rectangle (zero cross-map omniscience).
   */
  think(world, bot) {
    let mem = this.memory.get(bot.id);
    if (!mem) {
      mem = {
        nextThinkAt: 0,
        wanderAngle: bot.angle,
        lastTargetAngle: bot.angle,
        lastBoost: false,
      };
      this.memory.set(bot.id, mem);
    }

    // Human-like reaction cadence (85–145ms)
    if (world.time < mem.nextThinkAt) {
      return { targetAngle: mem.lastTargetAngle, boost: mem.lastBoost };
    }
    mem.nextThinkAt = world.time + 0.085 + this.rng() * 0.06;

    // 1. Strict Human-Equivalent Viewport Fog-of-War Filter
    const view = world.getViewportRect(bot.x, bot.y, bot.tailLength, 0);
    const visiblePlayers = [];
    for (const other of world.players.values()) {
      if (!other.alive || other.id === bot.id) continue;
      let inView =
        other.x >= view.minX &&
        other.x <= view.maxX &&
        other.y >= view.minY &&
        other.y <= view.maxY;
      if (!inView && other.segments.length > 0) {
        for (let i = 0; i < other.segments.length; i += 2) {
          const s = other.segments[i];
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
      if (inView) visiblePlayers.push(other);
    }

    const visiblePickups = [];
    for (let i = 0; i < world.pickups.length; i++) {
      const pk = world.pickups[i];
      if (!pk.revealed) continue;
      if (
        pk.x >= view.minX &&
        pk.x <= view.maxX &&
        pk.y >= view.minY &&
        pk.y <= view.maxY
      ) {
        visiblePickups.push(pk);
      }
    }

    // 2. Border avoidance (highest survival priority for all archetypes)
    const borderVec = this._computeBorderRepulsion(world, bot);
    if (borderVec.urgent) {
      const targetAngle = Math.atan2(borderVec.y, borderVec.x);
      mem.lastTargetAngle = targetAngle;
      mem.lastBoost = false;
      return { targetAngle, boost: false };
    }

    // 3. Evaluate immediate head-on threat from strictly longer unshielded rivals
    const danger = this._findImmediateHeadThreat(bot, visiblePlayers);

    // 4. Archetype-specific tactical decision
    let decision;
    switch (bot.archetype) {
      case 'flank_biter':
        decision = this._decideFlankBiter(bot, visiblePlayers, visiblePickups, danger, mem);
        break;
      case 'head_hunter':
        decision = this._decideHeadHunter(bot, visiblePlayers, visiblePickups, danger, mem);
        break;
      case 'vulture':
        decision = this._decideVulture(bot, visiblePlayers, visiblePickups, danger, mem);
        break;
      case 'survivor':
        decision = this._decideSurvivor(bot, visiblePlayers, visiblePickups, danger, mem);
        break;
      case 'forager':
      default:
        decision = this._decideForager(bot, visiblePlayers, visiblePickups, danger, mem);
        break;
    }

    // Blend gentle border steering so bots never drift into walls
    let finalAngle = decision.targetAngle;
    if (borderVec.strength > 0) {
      const bx = Math.cos(finalAngle) + borderVec.x * borderVec.strength * 2.2;
      const by = Math.sin(finalAngle) + borderVec.y * borderVec.strength * 2.2;
      finalAngle = Math.atan2(by, bx);
    }

    // Never boost at 0 orbs or waste shield recklessly unless escaping
    let boost = Boolean(decision.boost) && bot.tailLength >= 2;
    if (bot.shieldTimer > 0.4 && !danger) {
      boost = false;
    }

    mem.lastTargetAngle = normalizeAngle(finalAngle);
    mem.lastBoost = boost;
    return { targetAngle: mem.lastTargetAngle, boost };
  }

  _computeBorderRepulsion(world, bot) {
    const w = world.tuning.ARENA_WIDTH;
    const h = world.tuning.ARENA_HEIGHT;
    const hardMargin = 190;
    const softMargin = 380;

    let rx = 0;
    let ry = 0;
    let urgent = false;

    if (bot.x < softMargin) {
      rx += (softMargin - bot.x) / softMargin;
      if (bot.x < hardMargin) urgent = true;
    } else if (bot.x > w - softMargin) {
      rx -= (bot.x - (w - softMargin)) / softMargin;
      if (bot.x > w - hardMargin) urgent = true;
    }

    if (bot.y < softMargin) {
      ry += (softMargin - bot.y) / softMargin;
      if (bot.y < hardMargin) urgent = true;
    } else if (bot.y > h - softMargin) {
      ry -= (bot.y - (h - softMargin)) / softMargin;
      if (bot.y > h - hardMargin) urgent = true;
    }

    const strength = Math.hypot(rx, ry);
    return { x: rx, y: ry, strength, urgent };
  }

  _findImmediateHeadThreat(bot, visiblePlayers) {
    let closestThreat = null;
    let closestDist = Infinity;

    for (const e of visiblePlayers) {
      if (e.shieldTimer > 0) continue;
      // Strictly longer head OR 0 vs 0 mutual kill danger
      const isLethal =
        e.tailLength > bot.tailLength ||
        (bot.tailLength === 0 && e.tailLength === 0);
      if (!isLethal) continue;

      const d = Math.hypot(e.x - bot.x, e.y - bot.y);
      if (d < 290 && d < closestDist) {
        closestDist = d;
        closestThreat = { enemy: e, dist: d };
      }
    }
    return closestThreat;
  }

  _bestPickup(bot, visiblePickups, preferLootWeight = 1.6, danger = null) {
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < visiblePickups.length; i++) {
      const pk = visiblePickups[i];
      const d = Math.hypot(pk.x - bot.x, pk.y - bot.y);
      let score = (pk.kind === 'loot' ? preferLootWeight : 1.0) / (d + 55);
      if (danger) {
        const dFromEnemy = Math.hypot(pk.x - danger.enemy.x, pk.y - danger.enemy.y);
        if (dFromEnemy < 200) score *= 0.25;
      }
      if (score > bestScore) {
        bestScore = score;
        best = { pk, dist: d };
      }
    }
    return best;
  }

  _wander(mem) {
    mem.wanderAngle = normalizeAngle(mem.wanderAngle + (this.rng() - 0.5) * 0.45);
    return { targetAngle: mem.wanderAngle, boost: false };
  }

  // 1. FORAGER: Prioritizes safe ambient fuel stones; avoids risky fights
  _decideForager(bot, visiblePlayers, visiblePickups, danger, mem) {
    if (danger && danger.dist < 260) {
      const flee = Math.atan2(bot.y - danger.enemy.y, bot.x - danger.enemy.x);
      return { targetAngle: flee, boost: danger.dist < 140 && bot.tailLength >= 3 };
    }
    const pick = this._bestPickup(bot, visiblePickups, 1.15, danger);
    if (pick) {
      return {
        targetAngle: Math.atan2(pick.pk.y - bot.y, pick.pk.x - bot.x),
        boost: false,
      };
    }
    return this._wander(mem);
  }

  // 2. FLANK-BITER: Positions diagonally to slice exposed mid/neck tail sections when holding >= 2 embers
  _decideFlankBiter(bot, visiblePlayers, visiblePickups, danger, mem) {
    if (danger && danger.dist < 150) {
      const flee = Math.atan2(bot.y - danger.enemy.y, bot.x - danger.enemy.x);
      return { targetAngle: flee, boost: bot.tailLength >= 3 };
    }

    if (bot.tailLength >= 2) {
      let bestTarget = null;
      let bestScore = -Infinity;

      for (const e of visiblePlayers) {
        if (e.shieldTimer > 0 || e.segments.length < 2) continue;
        if (bot.biteCooldowns.has(e.id)) continue;
        // Aim for segment 1..3 (neck/mid) for maximum sever yield
        const targetIdx = Math.min(e.segments.length - 1, e.segments.length >= 4 ? 1 : 0);
        const seg = e.segments[targetIdx];
        const d = Math.hypot(seg.x - bot.x, seg.y - bot.y);
        const headDist = Math.hypot(e.x - bot.x, e.y - bot.y);
        // Avoid head-on collision with longer rival while flanking the tail
        if (e.tailLength >= bot.tailLength && headDist < 120) continue;

        const yieldBonus = e.segments.length - targetIdx;
        const score = (yieldBonus * 45) / (d + 80);
        if (d < 520 && score > bestScore) {
          bestScore = score;
          bestTarget = { seg, dist: d, enemy: e };
        }
      }

      if (bestTarget) {
        const angle = Math.atan2(bestTarget.seg.y - bot.y, bestTarget.seg.x - bot.x);
        const shouldBoost =
          bestTarget.dist < 240 &&
          bestTarget.dist > 60 &&
          bot.tailLength >= 3;
        return { targetAngle: angle, boost: shouldBoost };
      }
    }

    // Re-arm by foraging or grabbing loot
    const pick = this._bestPickup(bot, visiblePickups, 2.1, danger);
    if (pick) {
      return {
        targetAngle: Math.atan2(pick.pk.y - bot.y, pick.pk.x - bot.x),
        boost: pick.pk.kind === 'loot' && pick.dist < 220 && bot.tailLength >= 4,
      };
    }
    return this._wander(mem);
  }

  // 3. HEAD-HUNTER: Actively seeks head-on clashes against shorter rivals & finishes 0-orb Exposed Cores
  _decideHeadHunter(bot, visiblePlayers, visiblePickups, danger, mem) {
    if (danger && danger.dist < 230) {
      const flee = Math.atan2(bot.y - danger.enemy.y, bot.x - danger.enemy.x);
      return { targetAngle: flee, boost: danger.dist < 150 && bot.tailLength >= 3 };
    }

    if (bot.tailLength >= 1) {
      let prey = null;
      let bestScore = -Infinity;
      for (const e of visiblePlayers) {
        if (e.shieldTimer > 0) continue;
        if (e.tailLength >= bot.tailLength) continue;
        const d = Math.hypot(e.x - bot.x, e.y - bot.y);
        const exposedBonus = e.tailLength === 0 ? 2.6 : 1.0;
        const score = exposedBonus / (d + 70);
        if (d < 560 && score > bestScore) {
          bestScore = score;
          prey = { e, dist: d };
        }
      }

      if (prey) {
        // Lead intercept slightly ahead of prey head
        const lead = Math.min(0.45, prey.dist / 520);
        const tx = prey.e.x + Math.cos(prey.e.angle) * 190 * lead;
        const ty = prey.e.y + Math.sin(prey.e.angle) * 190 * lead;
        const angle = Math.atan2(ty - bot.y, tx - bot.x);
        const boost =
          prey.dist < 310 &&
          (prey.e.tailLength === 0 ? bot.tailLength >= 2 : bot.tailLength >= prey.e.tailLength + 2);
        return { targetAngle: angle, boost };
      }
    }

    const pick = this._bestPickup(bot, visiblePickups, 1.8, danger);
    if (pick) {
      return {
        targetAngle: Math.atan2(pick.pk.y - bot.y, pick.pk.x - bot.x),
        boost: false,
      };
    }
    return this._wander(mem);
  }

  // 4. VULTURE: Opportunistically boosts toward freshly severed loot clouds while dodging direct head clashes
  _decideVulture(bot, visiblePlayers, visiblePickups, danger, mem) {
    if (danger && danger.dist < 200) {
      const flee = Math.atan2(bot.y - danger.enemy.y, bot.x - danger.enemy.x);
      return { targetAngle: flee, boost: danger.dist < 140 && bot.tailLength >= 3 };
    }

    // Look specifically for severed combat loot
    let bestLoot = null;
    let bestLootDist = Infinity;
    for (let i = 0; i < visiblePickups.length; i++) {
      const pk = visiblePickups[i];
      if (pk.kind !== 'loot') continue;
      const d = Math.hypot(pk.x - bot.x, pk.y - bot.y);
      if (d < bestLootDist) {
        bestLootDist = d;
        bestLoot = pk;
      }
    }

    if (bestLoot) {
      const angle = Math.atan2(bestLoot.y - bot.y, bestLoot.x - bot.x);
      const boost = bestLootDist > 75 && bestLootDist < 420 && bot.tailLength >= 3;
      return { targetAngle: angle, boost };
    }

    const pick = this._bestPickup(bot, visiblePickups, 1.5, danger);
    if (pick) {
      return {
        targetAngle: Math.atan2(pick.pk.y - bot.y, pick.pk.x - bot.x),
        boost: false,
      };
    }
    return this._wander(mem);
  }

  // 5. SURVIVOR: Prioritizes spacing, neck protection, and evasive turns when threatened or low on embers
  _decideSurvivor(bot, visiblePlayers, visiblePickups, danger, mem) {
    // Detect ANY rival approaching our neck (segment 0) or head
    let neckThreat = null;
    let neckDist = Infinity;
    const neck = bot.segments.length > 0 ? bot.segments[0] : { x: bot.x, y: bot.y };

    for (const e of visiblePlayers) {
      if (e.shieldTimer > 0) continue;
      const dNeck = Math.hypot(e.x - neck.x, e.y - neck.y);
      const dHead = Math.hypot(e.x - bot.x, e.y - bot.y);
      const minD = Math.min(dNeck, dHead);
      if (minD < 280 && minD < neckDist) {
        neckDist = minD;
        neckThreat = e;
      }
    }

    if (danger || (neckThreat && (bot.tailLength <= 2 || neckDist < 220))) {
      const threat = danger ? danger.enemy : neckThreat;
      // Turn sharply perpendicular/away to swing neck out of attacker's path
      const away = Math.atan2(bot.y - threat.y, bot.x - threat.x);
      const evadeAngle = normalizeAngle(away + (bot.tailLength >= 4 ? 0.35 : 0));
      const shouldBoost =
        (danger && danger.dist < 190 && bot.tailLength >= 2) ||
        (neckDist < 150 && bot.tailLength >= 3);
      return { targetAngle: evadeAngle, boost: shouldBoost };
    }

    const pick = this._bestPickup(bot, visiblePickups, 1.3, danger);
    if (pick) {
      return {
        targetAngle: Math.atan2(pick.pk.y - bot.y, pick.pk.x - bot.x),
        boost: false,
      };
    }
    return this._wander(mem);
  }
}
