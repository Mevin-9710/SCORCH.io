// SCORCH.io 60 FPS Hand-Painted Ink-and-Ember Canvas Renderer
// State-only renderer (ZERO hit/collision decisions, ZERO per-frame ctx.shadowBlur).

import {
  INITIAL_TUNING,
  SKIN_MAP,
  computeOrbRadius,
  computeZoomForLength,
} from '../../shared/constants.js';

const PARTICLE_POOL_SIZE = 512;
const FX_POOL_SIZE = 40;
const SLASH_POOL_SIZE = 32;
const SCORCH_POOL_SIZE = 48;

export class ScorchRenderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assets = assets;

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.arena = {
      w: INITIAL_TUNING.ARENA_WIDTH,
      h: INITIAL_TUNING.ARENA_HEIGHT,
    };

    // Smooth camera state
    this.camX = this.arena.w * 0.5;
    this.camY = this.arena.h * 0.5;
    this.camZoom = 1.0;
    this.cameraInitialized = false;
    this.trauma = 0;

    // Cached parchment pattern
    this.parchmentPattern = null;

    // Zero-GC pooled particle ring buffer
    this.particles = new Array(PARTICLE_POOL_SIZE);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.4,
        size: 4,
        color: '#F26A3D',
        ink: false,
      };
    }
    this.particleCursor = 0;
    this.activeParticleCount = 0;

    // Pooled bite-slash crescent arcs
    this.slashes = new Array(SLASH_POOL_SIZE);
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      this.slashes[i] = {
        active: false,
        x: 0,
        y: 0,
        angle: 0,
        life: 0,
        maxLife: 0.24,
        color: '#FFE9BD',
        accent: '#C8372D',
      };
    }
    this.slashCursor = 0;

    // Pooled temporary parchment ink-scorch stains (zero glow!)
    this.scorches = new Array(SCORCH_POOL_SIZE);
    for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
      this.scorches[i] = {
        active: false,
        x: 0,
        y: 0,
        r: 24,
        life: 0,
        maxLife: 6.5,
      };
    }
    this.scorchCursor = 0;

    // Pooled painted impact / smoke / shatter sprites
    this.fxSprites = new Array(FX_POOL_SIZE);
    for (let i = 0; i < FX_POOL_SIZE; i++) {
      this.fxSprites[i] = {
        active: false,
        img: null,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 64,
        rot: 0,
        spin: 0,
        alpha: 1,
        additive: false,
      };
    }
    this.fxCursor = 0;
    this.phaseCache = new Map();

    // Thumbnail Validation Mode ('P' toggle)
    this.thumbnailPaused = false;
    this.thumbnailGrayscale = false;
  }

  resize(cssWidth, cssHeight) {
    // Cap DPR at 1.5 for guaranteed 60 FPS on 4 GB Chromebooks and dense mobile screens
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.width = Math.max(1, Math.floor(cssWidth));
    this.height = Math.max(1, Math.floor(cssHeight));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.parchmentPattern = null;
  }

  setArenaSize(w, h) {
    this.arena = { w, h };
  }

  setThumbnailMode(paused, grayscale = this.thumbnailGrayscale) {
    this.thumbnailPaused = Boolean(paused);
    this.thumbnailGrayscale = Boolean(grayscale);
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  spawnParticle(x, y, vx, vy, size, color, maxLife = 0.38, ink = false) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.color = color;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.ink = ink;
  }

  spawnBurst(x, y, count, color, speedMin = 65, speedMax = 210, size = 4.5) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      this.spawnParticle(
        x,
        y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        size * (0.7 + Math.random() * 0.6),
        i % 3 === 0 ? '#211915' : color,
        0.24 + Math.random() * 0.24,
        i % 3 === 0
      );
    }
  }

  spawnSlash(x, y, angle, skinId) {
    const skin = SKIN_MAP[skinId] || SKIN_MAP.vermilion;
    const s = this.slashes[this.slashCursor];
    this.slashCursor = (this.slashCursor + 1) % SLASH_POOL_SIZE;
    s.active = true;
    s.x = x;
    s.y = y;
    s.angle = angle;
    s.life = 0.24;
    s.maxLife = 0.24;
    s.color = skin.core;
    s.accent = skin.primary;
  }

  spawnScorch(x, y, radius = 26) {
    const sc = this.scorches[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % SCORCH_POOL_SIZE;
    sc.active = true;
    sc.x = x;
    sc.y = y;
    sc.r = radius;
    sc.life = 6.5;
    sc.maxLife = 6.5;
  }

  spawnFx(key, x, y, { life = 0.4, size = 90, vx = 0, vy = 0, rot = 0, spin = 0, alpha = 1, additive = false } = {}) {
    const img = this.assets.fx && this.assets.fx[key];
    if (!img) return;
    const f = this.fxSprites[this.fxCursor];
    this.fxCursor = (this.fxCursor + 1) % FX_POOL_SIZE;
    f.active = true;
    f.img = img;
    f.x = x;
    f.y = y;
    f.vx = vx;
    f.vy = vy;
    f.life = life;
    f.maxLife = life;
    f.size = size;
    f.rot = rot;
    f.spin = spin;
    f.alpha = alpha;
    f.additive = additive;
  }

  _idPhase(id) {
    let p = this.phaseCache.get(id);
    if (p === undefined) {
      let h = 0;
      const str = String(id || '');
      for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
      p = ((h >>> 0) % 1000) / 1000;
      this.phaseCache.set(id, p);
    }
    return p;
  }

  handleWorldEvent(ev, localPlayerId) {
    const involvesMe =
      localPlayerId &&
      (ev.playerId === localPlayerId ||
        ev.attackerId === localPlayerId ||
        ev.victimId === localPlayerId ||
        ev.winnerId === localPlayerId ||
        ev.loserId === localPlayerId);

    switch (ev.type) {
      case 'bite_slash': {
        this.spawnSlash(ev.x, ev.y, ev.angle || 0, ev.attackerSkin);
        const atkSkin = SKIN_MAP[ev.attackerSkin] || SKIN_MAP.vermilion;
        const vicSkin = SKIN_MAP[ev.victimSkin] || SKIN_MAP.vermilion;
        // Vaporized 1-ember puff from attacker's tail tip
        this.spawnBurst(ev.vaporizeX, ev.vaporizeY, 8, atkSkin.glow, 40, 120, 4);
        // Sever slash burst at victim cut site
        this.spawnBurst(ev.x, ev.y, 9, vicSkin.core, 85, 240, 5);
        this.spawnScorch(ev.x, ev.y, 22 + Math.min(26, (ev.severedCount || 1) * 2.5));
        // Painted strike: cracked impact + hot flash
        this.spawnFx('impact', ev.x, ev.y, {
          life: 0.34,
          size: 118 + Math.min(30, (ev.severedCount || 1) * 3),
          rot: (Math.random() - 0.5) * 0.7,
        });
        this.spawnFx('flash', ev.x, ev.y, {
          life: 0.2,
          size: 96,
          additive: true,
          alpha: 0.9,
        });
        this.spawnFx('sparks', ev.x, ev.y, {
          life: 0.42,
          size: 132,
          rot: Math.random() * Math.PI,
          additive: true,
          alpha: 0.85,
        });
        if (involvesMe) this.addTrauma(0.36);
        break;
      }
      case 'loot_reveal': {
        const skin = SKIN_MAP[ev.skinId] || SKIN_MAP.vermilion;
        this.spawnBurst(ev.x, ev.y, 5, skin.glow, 40, 110, 3.8);
        this.spawnScorch(ev.x, ev.y, 15);
        this.spawnFx('sparkles', ev.x, ev.y, {
          life: 0.55,
          size: 74,
          additive: true,
          alpha: 0.8,
        });
        break;
      }
      case 'bite_denied': {
        this.spawnBurst(ev.x, ev.y, 7, '#CFC6B8', 50, 130, 3.5);
        if (involvesMe) this.addTrauma(0.18);
        break;
      }
      case 'boost_burn': {
        const skin = SKIN_MAP[ev.skinId] || SKIN_MAP.vermilion;
        this.spawnBurst(ev.x, ev.y, 6, skin.glow, 35, 115, 3.6);
        this.spawnScorch(ev.x, ev.y, 13);
        break;
      }
      case 'head_clash': {
        if (ev.kind === 'bounce') {
          this.spawnBurst(ev.x, ev.y, 12, '#FFF0CC', 90, 220, 4.5);
          this.spawnFx('flash', ev.x, ev.y, { life: 0.24, size: 100, additive: true });
          if (involvesMe) this.addTrauma(0.32);
        } else {
          const skin = SKIN_MAP[ev.loserSkin] || SKIN_MAP.vermilion;
          this.spawnBurst(ev.x, ev.y, 18, skin.glow, 95, 290, 5.5);
          this.spawnScorch(ev.x, ev.y, 38);
          this.spawnFx('ring', ev.x, ev.y, { life: 0.5, size: 210, additive: true, alpha: 0.9 });
          this.spawnFx('shatter', ev.x, ev.y, { life: 0.6, size: 96, rot: Math.random() * 0.8 });
          this.spawnFx('smoke', ev.x, ev.y, {
            life: 1.1,
            size: 130,
            vy: -12,
            alpha: 0.55,
          });
          if (involvesMe) this.addTrauma(0.55);
        }
        break;
      }
      case 'player_death': {
        const skin = SKIN_MAP[ev.skinId] || SKIN_MAP.vermilion;
        this.spawnBurst(ev.x, ev.y, 18, skin.primary, 80, 270, 5.5);
        this.spawnScorch(ev.x, ev.y, 36);
        this.spawnFx('shatter', ev.x, ev.y, { life: 0.7, size: 108, rot: Math.random() * 0.9 });
        this.spawnFx('ring', ev.x, ev.y, { life: 0.55, size: 240, additive: true, alpha: 0.85 });
        this.spawnFx('smoke', ev.x, ev.y, { life: 1.3, size: 150, vy: -14, alpha: 0.55 });
        this.spawnFx('smokeSoft', ev.x, ev.y, {
          life: 1.7,
          size: 190,
          vy: -18,
          vx: 8,
          alpha: 0.4,
        });
        if (involvesMe) this.addTrauma(0.6);
        break;
      }
      case 'pickup_collect': {
        this.spawnBurst(ev.x, ev.y, 4, '#F5C453', 30, 85, 3);
        this.spawnFx('star', ev.x, ev.y, { life: 0.3, size: 34, additive: true, alpha: 0.9 });
        break;
      }
    }
  }

  updateEffects(dt) {
    if (this.thumbnailPaused) return;

    this.trauma = Math.max(0, this.trauma - dt * 1.9);

    let activeCount = 0;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      activeCount++;
    }
    this.activeParticleCount = activeCount;

    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const s = this.slashes[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) s.active = false;
    }

    for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
      const sc = this.scorches[i];
      if (!sc.active) continue;
      sc.life -= dt;
      if (sc.life <= 0) sc.active = false;
    }

    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const f = this.fxSprites[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        continue;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.spin * dt;
    }
  }

  render(state, dt, ghostAnchor) {
    if (this.thumbnailPaused) return;
    if (!this.assets.ready) return;

    const ctx = this.ctx;
    const nowSec = performance.now() / 1000;

    // Resolve local player for relative length badges & zoom calculation
    let localPlayer = null;
    if (state && state.me) {
      for (let i = 0; i < state.players.length; i++) {
        if (state.players[i].id === state.me) {
          localPlayer = state.players[i];
          break;
        }
      }
    }

    // Smooth camera tracking + capped 1.35x zoom-out
    const targetCamX = localPlayer ? localPlayer.x : state ? state.camX : this.arena.w * 0.5;
    const targetCamY = localPlayer ? localPlayer.y : state ? state.camY : this.arena.h * 0.5;
    const targetZoom = computeZoomForLength(localPlayer ? localPlayer.l : 6);

    if (!this.cameraInitialized && state) {
      this.camX = targetCamX;
      this.camY = targetCamY;
      this.camZoom = targetZoom;
      this.cameraInitialized = true;
    } else {
      const followRate = Math.min(1, dt * 11);
      this.camX += (targetCamX - this.camX) * followRate;
      this.camY += (targetCamY - this.camY) * followRate;
      this.camZoom += (targetZoom - this.camZoom) * Math.min(1, dt * 3.5);
    }

    // Responsive base viewport scale so desktop & mobile portrait feel balanced
    const minDim = Math.min(this.width, this.height);
    const baseScale = Math.max(0.55, Math.min(1.12, minDim / 820));
    const worldScale = baseScale / this.camZoom;

    // Subtle decaying trauma^2 camera shake
    const shakeMag = this.trauma * this.trauma * 12;
    const shakeX = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    const shakeY = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Outer desk dark-ink backing outside the parchment scroll border
    ctx.fillStyle = '#241E19';
    ctx.fillRect(0, 0, this.width, this.height);

    // World space transform
    ctx.save();
    ctx.translate(this.width * 0.5 + shakeX, this.height * 0.5 + shakeY);
    ctx.scale(worldScale, worldScale);
    ctx.translate(-this.camX, -this.camY);

    // Visible world bounds for strict frustum culling (~10x faster on Chromebooks)
    const halfViewW = (this.width * 0.5) / worldScale + 64;
    const halfViewH = (this.height * 0.5) / worldScale + 64;
    const vis = {
      minX: this.camX - halfViewW,
      maxX: this.camX + halfViewW,
      minY: this.camY - halfViewH,
      maxY: this.camY + halfViewH,
    };

    // 1. Arena Floor: Aged warm-grey parchment clipped strictly to visible bounds (ZERO glow)
    this._drawParchmentArena(ctx, worldScale, vis);

    // 2. Temporary Ink-Scorch Traces (ZERO glow)
    this._drawScorches(ctx, vis);

    if (state) {
      // 3. Pickups: Ambient Fuel Stones (Priority 4) & Severed Tail Loot (Priority 3)
      this._drawPickups(ctx, state.pickups, nowSec, vis);

      // 4. Players: Attached Tail (Priority 2) & Player Heads (Priority 1)
      // Draw other players first, local player on top for crisp clarity
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.id === state.me) continue;
        this._drawPlayer(ctx, p, false, localPlayer ? localPlayer.l : null, nowSec, worldScale, vis);
      }
      if (localPlayer) {
        this._drawPlayer(ctx, localPlayer, true, localPlayer.l, nowSec, worldScale, vis);
      }
    }

    // 5. Bite-Slash Crescent Arcs, Pooled Particles & Painted FX
    this._drawSlashes(ctx);
    this._drawParticles(ctx);
    this._drawFxSprites(ctx, vis);

    ctx.restore();

    // 6. Screen-space overlays: Coarse #1 Crown Directional Edge Indicator
    if (state && state.leaderDir !== null && state.leaderDir !== undefined) {
      this._drawLeaderEdgeIndicator(ctx, state.leaderDir, nowSec);
    }

    // 7. Mobile faint ghost thumb anchor (ONLY while dragging — NO static joystick)
    if (ghostAnchor) {
      this._drawGhostThumbAnchor(ctx, ghostAnchor);
    }

    ctx.restore();
  }

  _drawParchmentArena(ctx, worldScale, vis) {
    if (!this.parchmentPattern && this.assets.parchmentTile) {
      this.parchmentPattern = ctx.createPattern(this.assets.parchmentTile, 'repeat');
    }

    const rx = Math.max(0, vis.minX);
    const ry = Math.max(0, vis.minY);
    const rw = Math.min(this.arena.w, vis.maxX) - rx;
    const rh = Math.min(this.arena.h, vis.maxY) - ry;

    if (rw > 0 && rh > 0) {
      ctx.fillStyle = this.parchmentPattern || '#CEC8BC';
      ctx.fillRect(rx, ry, rw, rh);
    }

    // Only stroke outer scroll boundary when viewport approaches an edge
    if (
      vis.minX <= 30 ||
      vis.minY <= 30 ||
      vis.maxX >= this.arena.w - 30 ||
      vis.maxY >= this.arena.h - 30
    ) {
      const invScale = 1 / Math.max(0.45, worldScale);
      ctx.strokeStyle = '#1D1713';
      ctx.lineWidth = Math.max(8, 7 * invScale);
      ctx.strokeRect(0, 0, this.arena.w, this.arena.h);

      ctx.strokeStyle = 'rgba(196, 52, 42, 0.72)';
      ctx.lineWidth = Math.max(3, 2.6 * invScale);
      ctx.strokeRect(14, 14, this.arena.w - 28, this.arena.h - 28);
    }
  }

  _drawScorches(ctx, vis) {
    for (let i = 0; i < SCORCH_POOL_SIZE; i++) {
      const sc = this.scorches[i];
      if (!sc.active) continue;
      if (
        sc.x + sc.r < vis.minX ||
        sc.x - sc.r > vis.maxX ||
        sc.y + sc.r < vis.minY ||
        sc.y - sc.r > vis.maxY
      ) {
        continue;
      }
      const alpha = (sc.life / sc.maxLife) * 0.16;
      ctx.fillStyle = `rgba(38, 31, 26, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawPickups(ctx, pickups, nowSec, vis) {
    const fuelR = INITIAL_TUNING.FUEL_RADIUS;
    const lootR = INITIAL_TUNING.ORB_RADIUS_NECK * 0.86;
    const fuelComps = this.assets.composites.fuel;
    const lootComps = this.assets.composites.loot;

    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      if (!pk.r) continue;
      if (
        pk.x < vis.minX ||
        pk.x > vis.maxX ||
        pk.y < vis.minY ||
        pk.y > vis.maxY
      ) {
        continue;
      }

      if (pk.k === 0) {
        // Priority 4: Ambient Fuel Stone (1 composite drawImage = tiny aura + shadow + faceted stone)
        const sprite = fuelComps[pk.v % fuelComps.length];
        const drawR = fuelR * 2.35;
        const bob = Math.sin(nowSec * 2.1 + pk.x * 0.017 + pk.y * 0.011) * 1.4;
        const tilt = Math.sin(nowSec * 1.3 + pk.x * 0.01) * 0.1;
        ctx.save();
        ctx.translate(pk.x, pk.y + bob);
        ctx.rotate(tilt);
        ctx.drawImage(sprite, -drawR, -drawR, drawR * 2, drawR * 2);
        ctx.restore();
      } else {
        // Priority 3: Severed Tail Loot (1 composite drawImage = crisp glow + shadow + separable orb)
        const skinId = pk.sk || 'vermilion';
        const age = Math.max(0, nowSec - (pk.ra || 0));
        const popScale = age < 0.18 ? 0.72 + Math.sin((age / 0.18) * Math.PI * 0.75) * 0.38 : 1;
        const r = lootR * popScale;
        const comp = lootComps[skinId] || lootComps.vermilion;
        const drawR = r * 2.28;
        const bob = Math.sin(nowSec * 2.6 + pk.x * 0.02) * 1.8;
        ctx.drawImage(comp, pk.x - drawR, pk.y + bob - drawR, drawR * 2, drawR * 2);
      }
    }
  }

  _drawPlayer(ctx, p, isLocal, localLen, nowSec, worldScale, vis) {
    const skin = SKIN_MAP[p.sk] || SKIN_MAP.vermilion;
    const isShielded = p.sh > 0;
    const segCount = Math.floor(p.s.length / 2);
    const invScale = 1 / Math.max(0.45, worldScale);

    ctx.save();
    if (isShielded) {
      // Phasing visual cue for non-offensive spawn shield
      ctx.globalAlpha = 0.76;
    }

    // 1. Thin dark-outlined ember cord connecting head -> segment 1 -> ... -> segment N
    if (segCount > 0) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (let i = 0; i < segCount; i++) {
        ctx.lineTo(p.s[i * 2], p.s[i * 2 + 1]);
      }
      // Proportional outer dark ink cord stroke
      ctx.strokeStyle = skin.outline;
      ctx.lineWidth = Math.max(7.5, 6.2 * invScale);
      ctx.stroke();

      // Inner colored ember cord
      ctx.strokeStyle = skin.isInkBlack ? '#E8E0D2' : skin.cord;
      ctx.lineWidth = Math.max(3.6, 3.0 * invScale);
      ctx.stroke();
    }

    // 2. Priority 2: Attached Tail Orbs (1 composite drawImage per visible orb, frustum-culled!)
    const tailComp =
      this.assets.composites.tail[p.sk] || this.assets.composites.tail.vermilion;

    for (let i = segCount - 1; i >= 0; i--) {
      const sx = p.s[i * 2];
      const sy = p.s[i * 2 + 1];
      if (sx < vis.minX || sx > vis.maxX || sy < vis.minY || sy > vis.maxY) {
        continue;
      }

      const orbR = computeOrbRadius(i, segCount);
      const isLastSpark = p.l === 1 && i === 0;
      const isNewlyCutTip = p.cf > 0 && i === segCount - 1;
      const drawR = orbR * (p.bs ? 2.45 : 2.28);

      if (isLastSpark) {
        const flicker = 0.55 + 0.45 * Math.sin(nowSec * 28);
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * flicker;
        ctx.drawImage(tailComp, sx - drawR, sy - drawR, drawR * 2, drawR * 2);
        ctx.globalAlpha = prevAlpha;

        const ringPulse = 1 + 0.18 * Math.sin(nowSec * 18);
        ctx.strokeStyle = 'rgba(220, 48, 38, 0.9)';
        ctx.lineWidth = Math.max(2.4, 2.2 * invScale);
        ctx.beginPath();
        ctx.arc(sx, sy, (orbR + 6) * ringPulse, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.drawImage(tailComp, sx - drawR, sy - drawR, drawR * 2, drawR * 2);
      }

      // Newly cut tip flash (paired with 0.4s bite cooldown)
      if (isNewlyCutTip) {
        ctx.fillStyle = `rgba(255, 250, 235, ${Math.min(0.85, p.cf * 2.2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, orbR * 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Priority 1: Player Head (strong distinctive glow + shadow + crisp sprite)
    const headR = INITIAL_TUNING.HEAD_RADIUS;
    const headGlow = this.assets.glows.head[p.sk] || this.assets.glows.head.vermilion;
    if (headGlow) {
      const gr = headR * (p.bs ? 2.85 : 2.35);
      ctx.drawImage(headGlow, p.x - gr, p.y - gr, gr * 2, gr * 2);
    }

    // Head ground contact shadow
    ctx.fillStyle = 'rgba(28, 21, 16, 0.28)';
    ctx.beginPath();
    ctx.ellipse(p.x + 3.5, p.y + 7, headR * 1.06, headR * 0.82, p.a, 0, Math.PI * 2);
    ctx.fill();

    // Boost flame slipstream behind head when Flare Boost active
    if (p.bs) {
      const comet = this.assets.fx && this.assets.fx.comet;
      if (comet) {
        const maxSide = Math.max(comet.width, comet.height) || 1;
        const scale = (headR * (2.65 + Math.sin(nowSec * 30) * 0.14)) / maxSide;
        const cw = comet.width * scale;
        const ch = comet.height * scale;
        ctx.save();
        ctx.translate(p.x, p.y);
        // comet.webp points from bottom-left head toward top-right (-45 deg),
        // so +1.25*PI aligns its trail straight behind (-X) along the body.
        ctx.rotate(p.a + Math.PI * 1.25);
        ctx.translate(cw * 0.12, -ch * 0.12);
        ctx.globalAlpha = 0.72;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(comet, -cw * 0.5, -ch * 0.5, cw, ch);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.fillStyle = skin.core;
      ctx.globalAlpha = 0.66;
      ctx.beginPath();
      ctx.moveTo(-headR * 0.7, -headR * 0.55);
      ctx.lineTo(-headR * (1.75 + Math.sin(nowSec * 36) * 0.25), 0);
      ctx.lineTo(-headR * 0.7, headR * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Head sprite rotated to heading (painted 3-frame flame animation)
    const headDrawR = headR * 1.56;
    const frames = (this.assets.headFrames && this.assets.headFrames[p.sk]) || [];
    const hasFrames = frames.some(Boolean);
    const headSprite = hasFrames
      ? this._pickHeadSprite(p, frames, nowSec)
      : this.assets.heads[p.sk] || this.assets.heads.vermilion;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a);
    if (hasFrames && headSprite) {
      // Frame canvases share a fixed body anchor (234/352, 0.5) so the flame
      // tail stretches and flicks without ever moving the face.
      const artScale = headDrawR / 81;
      const dw = headSprite.width * artScale;
      const dh = headSprite.height * artScale;
      ctx.drawImage(headSprite, -0.6648 * dw, -0.5 * dh, dw, dh);
    } else if (headSprite) {
      ctx.drawImage(headSprite, -headDrawR, -headDrawR, headDrawR * 2, headDrawR * 2);
    }
    ctx.restore();

    // 0-Orb State (Exposed Core): painted cracked face + sharp red/white pulse
    if (p.l === 0) {
      if (!(hasFrames && this.assets.headExposed && this.assets.headExposed[p.sk])) {
        const cracked = this.assets.crackedOverlay;
        if (cracked) {
          const maxSide = Math.max(cracked.width, cracked.height) || 1;
          const cw = (cracked.width / maxSide) * headR * 2.96;
          const ch = (cracked.height / maxSide) * headR * 2.96;
          ctx.drawImage(cracked, p.x - cw * 0.5, p.y - ch * 0.5, cw, ch);
        }
      }
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 16);
      ctx.strokeStyle = pulse > 0.5 ? '#FF3B30' : '#FFF8F0';
      ctx.lineWidth = Math.max(3, 2.8 * invScale);
      ctx.beginPath();
      ctx.arc(p.x, p.y, headR + 6 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Spawn Shield (3.5s): painted spiked gold ring + warm halo
    if (isShielded) {
      const shGlow = this.assets.glows.shieldGold;
      if (shGlow) {
        const sr = headR * 2.4;
        ctx.drawImage(shGlow, p.x - sr, p.y - sr, sr * 2, sr * 2);
      }
      if (this.assets.shieldRing) {
        const sr = headR * 1.78;
        ctx.save();
        ctx.globalAlpha = 0.95;
        ctx.translate(p.x, p.y);
        ctx.rotate(nowSec * 1.1);
        ctx.drawImage(this.assets.shieldRing, -sr, -sr, sr * 2, sr * 2);
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.translate(p.x, p.y);
        ctx.rotate(nowSec * 1.8);
        ctx.strokeStyle = '#E8B331';
        ctx.lineWidth = Math.max(3, 2.8 * invScale);
        ctx.beginPath();
        ctx.arc(0, 0, headR + 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // #1 Leader Crown floating cleanly above the leader's head
    if (p.ld && this.assets.crownIcon) {
      const cw = 34;
      const bob = Math.sin(nowSec * 4.5) * 2.5;
      const crownOffsetY = !isLocal && localLen !== null ? -headR - 54 : -headR - 30;
      ctx.drawImage(
        this.assets.crownIcon,
        p.x - cw * 0.5,
        p.y + crownOffsetY + bob,
        cw,
        cw
      );
    }

    ctx.restore();

    // 4. Relative Length Badges (Colorblind-Safe) anchored cleanly ABOVE enemy heads
    if (!isLocal) {
      this._drawEnemyLengthBadge(ctx, p, localLen, invScale);
    } else if (p.n) {
      // Subtle local callsign below head only if desired — keep head/neck unobstructed!
      ctx.save();
      ctx.font = `600 ${Math.round(12 * Math.max(0.95, Math.min(1.25, invScale)))}px "DM Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(26, 21, 17, 0.72)';
      ctx.fillText(p.n, p.x, p.y + headR + 18);
      ctx.restore();
    }
  }

  _drawEnemyLengthBadge(ctx, enemy, localLen, invScale) {
    const headR = INITIAL_TUNING.HEAD_RADIUS;
    const scale = Math.max(0.92, Math.min(1.3, invScale));
    const y = enemy.y - headR - 24 * scale;

    let label = String(enemy.l);
    let tint = '#F5EFE6'; // Equal / Spectating: White/Neutral
    if (localLen !== null) {
      if (enemy.l > localLen) {
        label = `${enemy.l} ↑`;
        tint = '#FF7A70'; // Longer: Red tint
      } else if (enemy.l < localLen) {
        label = `${enemy.l} ↓`;
        tint = '#8CE89C'; // Shorter: Green/Gold tint
      } else {
        label = `${enemy.l} =`;
      }
    }
    const fontSize = Math.round(13 * scale);
    ctx.save();
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(label).width;
    const padX = 8 * scale;
    const bw = tw + padX * 2;
    const bh = 21 * scale;
    const bx = enemy.x - bw * 0.5;
    const by = y - bh * 0.5;
    const rad = bh * 0.5;

    // Dark-backed pill above enemy head (never obscuring head/neck/bite-slash)
    ctx.fillStyle = 'rgba(22, 18, 15, 0.86)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, rad);
    ctx.fill();

    ctx.strokeStyle = 'rgba(245, 239, 230, 0.22)';
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    ctx.fillStyle = tint;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, enemy.x, y + 0.5);

    // Compact enemy name directly under badge only if short
    ctx.font = `600 ${Math.round(10.5 * scale)}px "DM Sans", sans-serif`;
    ctx.fillStyle = 'rgba(30, 24, 19, 0.78)';
    ctx.fillText(enemy.n || '', enemy.x, enemy.y + headR + 15 * scale);
    ctx.restore();
  }

  _pickHeadSprite(p, frames, nowSec) {
    const exposed = p.l === 0 ? this.assets.headExposed[p.sk] : null;
    if (exposed) return exposed;
    const boost = p.bs ? this.assets.headBoost[p.sk] : null;
    if (boost) return boost;
    const usable = frames.filter(Boolean);
    if (usable.length === 0) return this.assets.heads[p.sk] || null;
    const idleCount = Math.min(2, usable.length);
    const phase = this._idPhase(p.id) * idleCount;
    return usable[Math.floor(nowSec * 5.5 + phase) % idleCount];
  }

  _drawFxSprites(ctx, vis) {
    for (let i = 0; i < FX_POOL_SIZE; i++) {
      const f = this.fxSprites[i];
      if (!f.active || !f.img) continue;
      if (f.x < vis.minX - 140 || f.x > vis.maxX + 140 || f.y < vis.minY - 140 || f.y > vis.maxY + 140) {
        continue;
      }
      const t = f.life / f.maxLife;
      const alpha = f.alpha * Math.min(1, t * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (f.additive) ctx.globalCompositeOperation = 'lighter';
      ctx.translate(f.x, f.y);
      if (f.rot) ctx.rotate(f.rot);
      const maxSide = Math.max(f.img.width, f.img.height) || 1;
      const dw = (f.img.width / maxSide) * f.size;
      const dh = (f.img.height / maxSide) * f.size;
      ctx.drawImage(f.img, -dw * 0.5, -dh * 0.5, dw, dh);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  _drawSlashes(ctx) {
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const s = this.slashes[i];
      if (!s.active) continue;
      const t = 1 - s.life / s.maxLife;
      const alpha = 1 - t;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalAlpha = alpha;

      // Crisp calligraphic bite-slash crescent arc
      const r = 24 + t * 24;
      ctx.strokeStyle = '#1E1713';
      ctx.lineWidth = 8 * (1 - t * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, r, -1.15, 1.15);
      ctx.stroke();

      ctx.strokeStyle = s.color;
      ctx.lineWidth = 4.2 * (1 - t * 0.45);
      ctx.beginPath();
      ctx.arc(0, 0, r, -1.05, 1.05);
      ctx.stroke();

      ctx.restore();
    }
  }

  _drawParticles(ctx) {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawLeaderEdgeIndicator(ctx, dirAngle, nowSec) {
    // Coarse edge-of-screen Crown + directional arrow (direction ONLY, no distance/coords)
    // Respects the Top-Left 90 x 80 px hard dead zone!
    const marginX = 48;
    const marginY = 48;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const cos = Math.cos(dirAngle);
    const sin = Math.sin(dirAngle);

    const maxDx = cx - marginX;
    const maxDy = cy - marginY;
    const tx = Math.abs(cos) > 1e-4 ? maxDx / Math.abs(cos) : Infinity;
    const ty = Math.abs(sin) > 1e-4 ? maxDy / Math.abs(sin) : Infinity;
    const dist = Math.min(tx, ty);

    let px = cx + cos * dist;
    let py = cy + sin * dist;

    // Never intrude into the Top-Left 90 x 80 px Poki safe dead zone
    if (px < 118 && py < 108) {
      if (px / 118 > py / 108) {
        px = 122;
      } else {
        py = 112;
      }
    }

    const pulse = 1 + Math.sin(nowSec * 4) * 0.06;

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(pulse, pulse);

    // Dark ink circular seal backing
    ctx.fillStyle = 'rgba(24, 19, 15, 0.86)';
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#E6B233';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Directional arrow outside ring pointing strictly along coarse angle
    ctx.save();
    ctx.rotate(dirAngle);
    ctx.fillStyle = '#E6B233';
    ctx.beginPath();
    ctx.moveTo(31, 0);
    ctx.lineTo(22, -7);
    ctx.lineTo(22, 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#1C1612';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    if (this.assets.crownIcon) {
      ctx.drawImage(this.assets.crownIcon, -14, -14, 28, 28);
    }

    ctx.restore();
  }

  _drawGhostThumbAnchor(ctx, anchor) {
    // Faint ghost thumb anchor while touching (NO static joystick)
    ctx.save();
    ctx.strokeStyle = 'rgba(28, 23, 19, 0.28)';
    ctx.fillStyle = 'rgba(28, 23, 19, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(anchor.originX, anchor.originY, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const dx = anchor.curX - anchor.originX;
    const dy = anchor.curY - anchor.originY;
    const len = Math.hypot(dx, dy);
    const maxR = 32;
    const kx = len > maxR ? anchor.originX + (dx / len) * maxR : anchor.curX;
    const ky = len > maxR ? anchor.originY + (dy / len) * maxR : anchor.curY;

    ctx.fillStyle = 'rgba(200, 55, 45, 0.35)';
    ctx.beginPath();
    ctx.arc(kx, ky, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  captureThumbnailTo(targetCanvas, grayscale = false) {
    const tctx = targetCanvas.getContext('2d');
    const tw = targetCanvas.width;
    const th = targetCanvas.height;
    tctx.save();
    tctx.clearRect(0, 0, tw, th);
    if (grayscale) {
      tctx.filter = 'grayscale(100%)';
    }
    // Center-crop canvas into 300x170 aspect ratio
    const srcAspect = this.canvas.width / this.canvas.height;
    const dstAspect = tw / th;
    let sx = 0;
    let sy = 0;
    let sw = this.canvas.width;
    let sh = this.canvas.height;
    if (srcAspect > dstAspect) {
      sw = sh * dstAspect;
      sx = (this.canvas.width - sw) * 0.5;
    } else {
      sh = sw / dstAspect;
      sy = (this.canvas.height - sh) * 0.5;
    }
    tctx.drawImage(this.canvas, sx, sy, sw, sh, 0, 0, tw, th);
    tctx.restore();
  }
}
