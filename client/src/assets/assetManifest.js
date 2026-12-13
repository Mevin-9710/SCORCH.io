// SCORCH.io Centralized Asset Manifest + Offscreen Procedural Ink-and-Ember Sprite Cache
// Pre-bakes all sprites and radial glow stamps once at startup (ZERO per-frame ctx.shadowBlur).

import { SKINS, SKIN_MAP } from '../../../shared/constants.js';

export const ASSET_MANIFEST = Object.freeze({
  parchmentTile: 'parchment_bg.webp',
  fuelStone: 'fuel_stone.webp',
  fuelStoneVariants: Object.freeze(['fuel_stone_1.webp', 'fuel_stone_2.webp']),
  crownIcon: 'crown.webp',
  crackedOverlay: 'cracked_overlay.webp',
  shieldRing: 'ui/ring_spiked.webp',
  // Painted head animation: 2 idle flame frames + boost / exposed-core faces.
  headFrames: Object.freeze({
    vermilion: Object.freeze(['head_vermilion_f0.webp', 'head_vermilion_f1.webp', 'head_vermilion_f2.webp']),
    cobalt: Object.freeze(['head_cobalt_f0.webp', 'head_cobalt_f1.webp', 'head_cobalt_f2.webp']),
    jade: Object.freeze(['head_jade_f0.webp', 'head_jade_f1.webp', 'head_jade_f2.webp']),
    ink: Object.freeze(['head_ink_f0.webp', 'head_ink_f1.webp', 'head_ink_f2.webp']),
    gilded: Object.freeze(['head_gilded_f0.webp', 'head_gilded_f1.webp', 'head_gilded_f2.webp']),
    plum: Object.freeze(['head_plum_f0.webp', 'head_plum_f1.webp', 'head_plum_f2.webp']),
  }),
  headBoost: Object.freeze({
    vermilion: 'head_vermilion_boost.webp',
    cobalt: 'head_cobalt_boost.webp',
    jade: 'head_jade_boost.webp',
    ink: 'head_ink_boost.webp',
    gilded: 'head_gilded_boost.webp',
    plum: 'head_plum_boost.webp',
  }),
  headExposed: Object.freeze({
    vermilion: 'head_vermilion_exposed.webp',
    cobalt: 'head_cobalt_exposed.webp',
    jade: 'head_jade_exposed.webp',
    ink: 'head_ink_exposed.webp',
    gilded: 'head_gilded_exposed.webp',
    plum: 'head_plum_exposed.webp',
  }),
  portraits: Object.freeze({
    vermilion: 'portrait_vermilion.webp',
    cobalt: 'portrait_cobalt.webp',
    jade: 'portrait_jade.webp',
    ink: 'portrait_ink.webp',
    gilded: 'portrait_gilded.webp',
    plum: 'portrait_plum.webp',
  }),
  tailOrb: Object.freeze({
    vermilion: 'tail_vermilion.webp',
    cobalt: 'tail_cobalt.webp',
    jade: 'tail_jade.webp',
    ink: 'tail_ink.webp',
    gilded: 'tail_gilded.webp',
    plum: 'tail_plum.webp',
  }),
  // Painted impact / smoke / shatter sprites (loaded directly, not discovered).
  fx: Object.freeze({
    impact: 'fx/impact.webp',
    flash: 'fx/flash.webp',
    ring: 'fx/ring.webp',
    sparks: 'fx/sparks.webp',
    sparkles: 'fx/sparkles.webp',
    smoke: 'fx/smoke.webp',
    smokeSoft: 'fx/smoke_soft.webp',
    wisp: 'fx/wisp.webp',
    shatter: 'fx/shatter.webp',
    star: 'fx/star.webp',
    comet: 'ui/comet.webp',
  }),
  rewardedSkins: Object.freeze(['gilded', 'plum']),
});

function createOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Deterministic pseudo-random for consistent aged parchment grain
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bakeParchmentTile() {
  const size = 512;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const rand = mulberry32(1987);

  // Muted, warm-grey aged parchment (low saturation, mid-range brightness, zero glow)
  ctx.fillStyle = '#CEC8BC';
  ctx.fillRect(0, 0, size, size);

  // Subtle organic paper wash mottling
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 36 + rand() * 88;
    const warm = rand() > 0.5;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, warm ? 'rgba(176, 166, 150, 0.14)' : 'rgba(222, 217, 206, 0.16)');
    grad.addColorStop(1, 'rgba(206, 200, 188, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine paper fibers & tiny mineral flecks
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 9;
    const ang = rand() * Math.PI * 2;
    ctx.strokeStyle =
      rand() > 0.45 ? 'rgba(110, 102, 92, 0.08)' : 'rgba(244, 240, 232, 0.11)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Faint low-contrast sumi-ink gridlines for clear spatial motion feel
  const cell = 128;
  ctx.strokeStyle = 'rgba(72, 65, 57, 0.11)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let g = 0; g < size; g += cell) {
    ctx.moveTo(g + 0.5, 0);
    ctx.lineTo(g + 0.5, size);
    ctx.moveTo(0, g + 0.5);
    ctx.lineTo(size, g + 0.5);
  }
  ctx.stroke();

  // Delicate ink registration crosses at grid intersections
  ctx.strokeStyle = 'rgba(58, 52, 45, 0.22)';
  ctx.lineWidth = 1.25;
  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      ctx.beginPath();
      ctx.moveTo(gx - 4, gy + 0.5);
      ctx.lineTo(gx + 5, gy + 0.5);
      ctx.moveTo(gx + 0.5, gy - 4);
      ctx.lineTo(gx + 0.5, gy + 5);
      ctx.stroke();
    }
  }

  return c;
}

function bakeGlowStamp(hexColor, innerAlpha, midAlpha, size = 128) {
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const half = size / 2;

  // Convert #RRGGBB to r,g,b
  const clean = hexColor.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);

  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${innerAlpha})`);
  grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, ${midAlpha})`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function bakeHeadSprite(skin) {
  const size = 128;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = 38;

  ctx.save();
  ctx.translate(cx, cy);

  // Hand-painted calligraphic ember crest / arrowhead silhouette facing +X
  ctx.beginPath();
  ctx.moveTo(r * 1.26, 0); // Sharp forward prow
  ctx.bezierCurveTo(r * 0.92, -r * 0.82, -r * 0.08, -r * 1.12, -r * 0.86, -r * 0.72);
  ctx.quadraticCurveTo(-r * 1.05, 0, -r * 0.86, r * 0.72);
  ctx.bezierCurveTo(-r * 0.08, r * 1.12, r * 0.92, r * 0.82, r * 1.26, 0);
  ctx.closePath();

  // Painted pigment fill
  const fillGrad = ctx.createRadialGradient(r * 0.2, 0, 4, 0, 0, r * 1.25);
  if (skin.isInkBlack) {
    // Ink-Black MUST feature a bright white-hot inner core for high contrast
    fillGrad.addColorStop(0, '#FFFDF7');
    fillGrad.addColorStop(0.42, '#EAE4D8');
    fillGrad.addColorStop(0.68, '#2C2824');
    fillGrad.addColorStop(1, '#12100E');
  } else {
    fillGrad.addColorStop(0, skin.core);
    fillGrad.addColorStop(0.38, skin.secondary);
    fillGrad.addColorStop(1, skin.primary);
  }
  ctx.fillStyle = fillGrad;
  ctx.fill();

  // Crisp dark sumi-ink outer outline
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = skin.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Inner painted rim & hot ember core mark
  if (skin.isInkBlack) {
    // Bold bright white-hot core diamond + crisp rim highlight
    ctx.beginPath();
    ctx.moveTo(r * 0.62, 0);
    ctx.lineTo(-r * 0.04, -r * 0.42);
    ctx.lineTo(-r * 0.48, 0);
    ctx.lineTo(-r * 0.04, r * 0.42);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 250, 236, 0.85)';
    ctx.stroke();
  } else {
    // Bright inner calligraphy flame core
    ctx.beginPath();
    ctx.ellipse(-r * 0.08, 0, r * 0.44, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fillStyle = skin.core;
    ctx.globalAlpha = 0.72;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Expressive forward brush eyes (shows heading instantaneously!)
  const eyeColor = skin.isInkBlack ? '#0E0D0C' : skin.outline;
  ctx.fillStyle = eyeColor;
  // Upper eye slit
  ctx.beginPath();
  ctx.ellipse(r * 0.46, -r * 0.34, r * 0.17, r * 0.09, 0.32, 0, Math.PI * 2);
  ctx.fill();
  // Lower eye slit
  ctx.beginPath();
  ctx.ellipse(r * 0.46, r * 0.34, r * 0.17, r * 0.09, -0.32, 0, Math.PI * 2);
  ctx.fill();

  // Crisp specular glint inside eyes
  ctx.fillStyle = '#FFFDF8';
  ctx.beginPath();
  ctx.arc(r * 0.52, -r * 0.34, 2.3, 0, Math.PI * 2);
  ctx.arc(r * 0.52, r * 0.34, 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return c;
}

function bakeTailOrbSprite(skin) {
  const size = 96;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const half = size / 2;
  const r = 34;

  // Distinct circular painted ember orb
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);

  const grad = ctx.createRadialGradient(half - 6, half - 6, 3, half, half, r);
  if (skin.isInkBlack) {
    // Bright white-hot inner core so Ink-Black orbs stay sharply visible
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.45, '#E9E2D4');
    grad.addColorStop(0.72, '#2B2723');
    grad.addColorStop(1, '#141210');
  } else {
    grad.addColorStop(0, skin.core);
    grad.addColorStop(0.45, skin.secondary);
    grad.addColorStop(1, skin.primary);
  }
  ctx.fillStyle = grad;
  ctx.fill();

  // Dark sumi-ink ring outline
  ctx.lineWidth = 6;
  ctx.strokeStyle = skin.outline;
  ctx.stroke();

  // Subtle brush-stroke inner crescent highlight
  ctx.beginPath();
  ctx.arc(half - 8, half - 8, r * 0.34, Math.PI * 1.1, Math.PI * 1.85);
  ctx.strokeStyle = skin.isInkBlack
    ? 'rgba(255, 255, 255, 0.95)'
    : 'rgba(255, 252, 240, 0.72)';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  return c;
}

function bakeFuelStoneSprite(variant = 0) {
  // Angular / faceted matte fuel stone (~40% smaller visually than circular tail orbs)
  const size = 64;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const shapes = [
    // Sharp diamond-kite cinder
    [
      [0, -21],
      [18, -4],
      [11, 19],
      [-14, 16],
      [-19, -6],
    ],
    // Faceted hex-shard
    [
      [-6, -21],
      [15, -14],
      [21, 5],
      [4, 21],
      [-17, 13],
      [-19, -7],
    ],
    // Crisp triangular-bevel flint
    [
      [2, -22],
      [20, 4],
      [7, 20],
      [-18, 12],
      [-16, -11],
    ],
  ];

  const pts = shapes[variant % shapes.length];

  ctx.save();
  ctx.translate(cx, cy);

  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();

  // Matte mineral-ember surface (zero glossy orb look)
  ctx.fillStyle = '#D9822B';
  ctx.fill();

  // Angular facet shading (top-left lit facet, bottom-right shaded facet)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.closePath();
  ctx.fillStyle = '#F2C063';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.lineTo(pts[3][0], pts[3][1]);
  ctx.closePath();
  ctx.fillStyle = '#9E4C1B';
  ctx.fill();

  // Crisp dark ink outline
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.lineWidth = 5;
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = '#231B16';
  ctx.stroke();

  ctx.restore();
  return c;
}

function bakeCrownSprite() {
  const size = 64;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');

  ctx.save();
  ctx.translate(size / 2, size / 2 + 4);

  ctx.beginPath();
  ctx.moveTo(-20, 12);
  ctx.lineTo(-23, -10);
  ctx.lineTo(-9, -1);
  ctx.lineTo(0, -18);
  ctx.lineTo(9, -1);
  ctx.lineTo(23, -10);
  ctx.lineTo(20, 12);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -18, 0, 12);
  grad.addColorStop(0, '#FFE37A');
  grad.addColorStop(0.55, '#E3A422');
  grad.addColorStop(1, '#B36F12');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1E1712';
  ctx.stroke();

  // Vermilion imperial seal dot in center
  ctx.beginPath();
  ctx.arc(0, 3, 4.2, 0, Math.PI * 2);
  ctx.fillStyle = '#C8372D';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#1E1712';
  ctx.stroke();

  ctx.restore();
  return c;
}

function bakeCrackedOverlay() {
  // Cracked dark-ink shell overlay over head for 0-orb Exposed Core state
  const size = 128;
  const c = createOffscreen(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  ctx.save();
  ctx.translate(cx, cy);

  // Dark ink cracked mantle ring
  ctx.beginPath();
  ctx.arc(0, 0, 37, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 14, 13, 0.42)';
  ctx.fill();

  // Jagged fissure lines radiating from center
  const cracks = [
    [
      [-4, -2],
      [14, -18],
      [29, -12],
    ],
    [
      [2, 3],
      [18, 16],
      [33, 11],
    ],
    [
      [-3, 1],
      [-18, -14],
      [-32, -22],
    ],
    [
      [-2, 5],
      [-20, 14],
      [-30, 25],
    ],
    [
      [4, -1],
      [22, 0],
      [39, -3],
    ],
  ];

  // Glowing crimson/white under-fissure
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const path of cracks) {
    ctx.beginPath();
    ctx.moveTo(path[0][0], path[0][1]);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
    ctx.strokeStyle = 'rgba(255, 76, 58, 0.92)';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    ctx.strokeStyle = '#14100E';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // Hot exposed fissure heart
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF3EB';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#D9342B';
  ctx.stroke();

  ctx.restore();
  return c;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export class AssetStore {
  constructor() {
    this.ready = false;
    this.parchmentTile = null;
    this.heads = {};
    this.headFrames = {};
    this.headBoost = {};
    this.headExposed = {};
    this.portraits = {};
    this.tailOrbs = {};
    this.fuelStones = [];
    this.crownIcon = null;
    this.crackedOverlay = null;
    this.shieldRing = null;
    this.fx = {};
    this.glows = {
      head: {},
      tail: {},
      loot: {},
      fuelAura: null,
      shieldGold: null,
    };
    this.loadedCustomFiles = [];
  }

  _bakeComposite(size, glowCanvas, glowScale, shadowOffset, spriteCanvas, spriteScale) {
    const c = createOffscreen(size, size);
    const ctx = c.getContext('2d');
    const half = size / 2;

    if (glowCanvas) {
      const gr = half * glowScale;
      ctx.drawImage(glowCanvas, half - gr, half - gr, gr * 2, gr * 2);
    }

    if (shadowOffset) {
      ctx.fillStyle = 'rgba(30, 23, 18, 0.21)';
      ctx.beginPath();
      ctx.ellipse(
        half + shadowOffset.x,
        half + shadowOffset.y,
        shadowOffset.rx,
        shadowOffset.ry,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    if (spriteCanvas) {
      const sr = half * spriteScale;
      ctx.drawImage(spriteCanvas, half - sr, half - sr, sr * 2, sr * 2);
    }

    return c;
  }

  _rebuildComposites() {
    this.composites = {
      tail: {},
      loot: {},
      fuel: [],
    };
    for (const skin of SKINS) {
      this.composites.tail[skin.id] = this._bakeComposite(
        128,
        this.glows.tail[skin.id],
        0.96,
        { x: 4, y: 8, rx: 24, ry: 18 },
        this.tailOrbs[skin.id],
        0.58
      );
      this.composites.loot[skin.id] = this._bakeComposite(
        128,
        this.glows.loot[skin.id],
        1.0,
        { x: 3.5, y: 7, rx: 23, ry: 17 },
        this.tailOrbs[skin.id],
        0.58
      );
    }
    this.composites.fuel = this.fuelStones.map((fs) =>
      this._bakeComposite(
        80,
        this.glows.fuelAura,
        0.88,
        { x: 2.5, y: 5, rx: 14, ry: 10 },
        fs,
        0.62
      )
    );
  }

  async init() {
    // 1. Immediately pre-bake procedural Ink-and-Ember sprites + glow stamps (0ms fallback)
    this.parchmentTile = bakeParchmentTile();
    this.crownIcon = bakeCrownSprite();
    this.crackedOverlay = bakeCrackedOverlay();
    this.fuelStones = [
      bakeFuelStoneSprite(0),
      bakeFuelStoneSprite(1),
      bakeFuelStoneSprite(2),
    ];

    // Glow Priority Ladder (strictly pre-baked offscreen stamps, ZERO ctx.shadowBlur):
    // 1. Player Head (strong distinctive glow)
    // 2. Attached Tail (clear ember glow)
    // 3. Severed Tail Loot (crisp separable glow)
    // 4. Ambient Fuel Stones (tiny low-alpha aura only)
    for (const skin of SKINS) {
      this.heads[skin.id] = bakeHeadSprite(skin);
      this.tailOrbs[skin.id] = bakeTailOrbSprite(skin);
      this.glows.head[skin.id] = bakeGlowStamp(skin.glow, 0.44, 0.16, 128);
      this.glows.tail[skin.id] = bakeGlowStamp(skin.glow, 0.30, 0.10, 96);
      this.glows.loot[skin.id] = bakeGlowStamp(skin.glow, 0.50, 0.18, 96);
    }
    this.glows.fuelAura = bakeGlowStamp('#E08A2E', 0.14, 0.04, 64);
    this.glows.shieldGold = bakeGlowStamp('#F2C249', 0.34, 0.12, 128);
    this._rebuildComposites();

    this.ready = true;

    // 2. Discover & load any user-provided assets from client/public/assets/ cleanly (zero 404 spam)
    try {
      const res = await fetch('/assets/index.json', { cache: 'no-cache' });
      const data = res.ok ? await res.json() : null;
      const available = new Set(Array.isArray(data?.files) ? data.files : []);
      if (available.size === 0) throw new Error('no custom assets');

      const jobs = [];
      const tryBind = (filename, onLoad) => {
        if (!filename || !available.has(filename)) return;
        jobs.push(
          loadImage(`/assets/${filename}`)
            .then((img) => {
              onLoad(img);
              this.loadedCustomFiles.push(filename);
            })
            .catch(() => {
              // Keep procedural fallback on corrupt image
            })
        );
      };

      tryBind(ASSET_MANIFEST.parchmentTile, (img) => {
        this.parchmentTile = img;
      });
      tryBind(ASSET_MANIFEST.crownIcon, (img) => {
        this.crownIcon = img;
      });
      tryBind(ASSET_MANIFEST.crackedOverlay, (img) => {
        this.crackedOverlay = img;
      });

      for (const [skinId, files] of Object.entries(ASSET_MANIFEST.headFrames)) {
        const frames = new Array(files.length);
        files.forEach((file, idx) => {
          tryBind(file, (img) => {
            frames[idx] = img;
            if (idx === 0) this.heads[skinId] = img;
          });
        });
        this.headFrames[skinId] = frames;
        tryBind(ASSET_MANIFEST.headBoost[skinId], (img) => {
          this.headBoost[skinId] = img;
        });
        tryBind(ASSET_MANIFEST.headExposed[skinId], (img) => {
          this.headExposed[skinId] = img;
        });
        tryBind(ASSET_MANIFEST.portraits[skinId], (img) => {
          this.portraits[skinId] = img;
        });
      }
      for (const [skinId, file] of Object.entries(ASSET_MANIFEST.tailOrb)) {
        tryBind(file, (img) => {
          this.tailOrbs[skinId] = img;
        });
      }

      await Promise.all(jobs);

      // Ambient fuel stones: prefer a 3-variant set, fall back to a single
      // custom stone (repeated) if only the base file was provided.
      const fuelFiles = [
        ASSET_MANIFEST.fuelStone,
        ...ASSET_MANIFEST.fuelStoneVariants,
      ];
      const fuelLoaded = await Promise.all(
        fuelFiles.map((file) =>
          available.has(file)
            ? loadImage(`/assets/${file}`)
                .then((img) => ({ file, img }))
                .catch(() => null)
            : Promise.resolve(null)
        )
      );
      const hits = fuelLoaded.filter(Boolean);
      if (hits.length > 0) {
        const base = (hits.find((h) => h.file === ASSET_MANIFEST.fuelStone) || hits[0]).img;
        this.fuelStones = fuelFiles.map((file) => {
          const hit = hits.find((h) => h.file === file);
          return hit ? hit.img : base;
        });
        for (const hit of hits) this.loadedCustomFiles.push(hit.file);
      }

      if (this.loadedCustomFiles.length > 0) {
        this._rebuildComposites();
      }
    } catch {
      // Offline or static preview without index endpoint: procedural fallbacks already active
    }

    // 3. Painted FX + shield ring are shipped with the game (not user drop-ins),
    //    so load them directly and keep going if one is unavailable.
    await Promise.all([
      ...Object.entries(ASSET_MANIFEST.fx).map(([key, file]) =>
        loadImage(`/assets/${file}`)
          .then((img) => {
            this.fx[key] = img;
          })
          .catch(() => {})
      ),
      loadImage(`/assets/${ASSET_MANIFEST.shieldRing}`)
        .then((img) => {
          this.shieldRing = img;
        })
        .catch(() => {}),
    ]);

    return this;
  }

  getSkinMeta(skinId) {
    return SKIN_MAP[skinId] || SKIN_MAP.vermilion;
  }
}
