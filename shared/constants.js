// SCORCH.io Shared Constants & Initial Tuning
// Pure JS module (NO DOM / Canvas dependencies)

export const INITIAL_TUNING = Object.freeze({
  // Locked tuning knobs flagged for playtest iteration
  SHIELD_SEC: 3.5,
  REVIVE_RATIO: 0.5,
  MAX_ZOOM_OUT: 1.35,
  PICKUP_CAP: 250,
  LEADER_PING_SEC: 4.5,

  // Fixed-timestep & networking cadence
  TICK_RATE: 60,
  DT: 1 / 60,
  SNAPSHOT_RATE: 20,

  // Arena scroll dimensions (outer scroll border = instant elimination)
  ARENA_WIDTH: 4200,
  ARENA_HEIGHT: 3200,
  SPAWN_BORDER_INSET: 360,
  MIN_SAFE_CLEARANCE: 280,

  // Core 1:1 tail geometry & movement (head hitbox & turn rate remain constant)
  START_LENGTH: 3,
  HEAD_RADIUS: 22,
  ORB_RADIUS_NECK: 17,
  ORB_RADIUS_TIP: 11.5,
  FUEL_RADIUS: 9.5, // ~40% smaller than circular tail orbs, angular/faceted
  SEGMENT_SPACING: 27,
  NECK_OFFSET: 41,

  BASE_SPEED: 235,
  BOOST_SPEED: 385,
  TURN_RATE: 5.4, // rad/sec (constant regardless of tail length)
  BOOST_BURN_SEC: 0.95, // seconds of continuous boost per 1 burned tail ember
  BITE_COOLDOWN_SEC: 0.4,
  BOUNCE_COOLDOWN_SEC: 0.32,
  HEAD_BOUNCE_IMPULSE: 360,
  DENIED_BOUNCE_IMPULSE: 260,
  KNOCKBACK_DAMPING: 7.5,

  // Population & loot budget
  TARGET_POPULATION: 16,
  AMBIENT_FUEL_TARGET: 175,
  AMBIENT_SPAWN_PER_SEC: 14,
  FRESH_LOOT_PROTECT_SEC: 3.5,
  STALE_LOOT_SEC: 16.0,

  // Human-equivalent viewport half-extents (base zoom = 1.0)
  VIEWPORT_HALF_W: 920,
  VIEWPORT_HALF_H: 580,
});

export const SKINS = Object.freeze([
  {
    id: 'vermilion',
    name: 'Vermilion',
    rewarded: false,
    primary: '#C8372D',
    secondary: '#E85A34',
    glow: '#F4763E',
    core: '#FFE9BD',
    outline: '#211915',
    cord: '#9E2B22',
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    rewarded: false,
    primary: '#1E56A0',
    secondary: '#377AD1',
    glow: '#4B96F0',
    core: '#DEF2FF',
    outline: '#161C26',
    cord: '#174078',
  },
  {
    id: 'jade',
    name: 'Jade',
    rewarded: false,
    primary: '#1B7F5C',
    secondary: '#2DA678',
    glow: '#40C48E',
    core: '#DCFFEC',
    outline: '#14231D',
    cord: '#145C42',
  },
  {
    id: 'ink',
    name: 'Ink-Black',
    rewarded: false,
    primary: '#1E1B18',
    secondary: '#35302B',
    glow: '#8C8479',
    core: '#FFFDF7', // Bright white-hot inner core for high contrast against dark ink outline
    outline: '#0A0908',
    cord: '#292420',
    isInkBlack: true,
  },
  {
    id: 'gilded',
    name: 'Gilded Ochre',
    rewarded: true,
    primary: '#B88412',
    secondary: '#DCA628',
    glow: '#F2C547',
    core: '#FFF8D6',
    outline: '#241B0B',
    cord: '#8C620C',
  },
  {
    id: 'plum',
    name: 'Sumi Plum',
    rewarded: true,
    primary: '#722D6E',
    secondary: '#9E4599',
    glow: '#C462BF',
    core: '#FDE4FF',
    outline: '#211220',
    cord: '#542052',
  },
]);

export const SKIN_MAP = Object.freeze(
  Object.fromEntries(SKINS.map((s) => [s.id, s]))
);

export const VALID_SKIN_IDS = new Set(SKINS.map((s) => s.id));

export function computeZoomForLength(tailLength) {
  const extra = Math.max(0, tailLength - INITIAL_TUNING.START_LENGTH);
  // Smooth asymptotic curve from 1.0 up to strictly MAX_ZOOM_OUT (1.35)
  const t = 1 - Math.exp(-extra / 28);
  return 1 + (INITIAL_TUNING.MAX_ZOOM_OUT - 1) * t;
}

export function computeOrbRadius(segmentIndexZeroBased, tailLength) {
  if (tailLength <= 1) return INITIAL_TUNING.ORB_RADIUS_NECK;
  const frac = segmentIndexZeroBased / Math.max(1, tailLength - 1);
  return (
    INITIAL_TUNING.ORB_RADIUS_NECK +
    (INITIAL_TUNING.ORB_RADIUS_TIP - INITIAL_TUNING.ORB_RADIUS_NECK) * frac
  );
}

export function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
