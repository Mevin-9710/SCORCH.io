// SCORCH.io Compact Network Protocol Schemas
// Pure JS module (NO DOM / Canvas dependencies)

export const MSG_TYPE = Object.freeze({
  // Client -> Server
  JOIN: 'join',
  INPUT: 'in',
  REVIVE_REQUEST: 'revive',
  SKIN_SELECT: 'skin',
  PING: 'ping',

  // Server -> Client
  WELCOME: 'welcome',
  SNAPSHOT: 'snap',
  DEATH: 'death',
  REVIVED: 'revived',
  PONG: 'pong',
});

export function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[^a-zA-Z0-9 _\-.]/g, '').trim().slice(0, 14);
  return cleaned;
}

export function parseClientMessage(raw) {
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!data || typeof data.t !== 'string') return null;

    switch (data.t) {
      case MSG_TYPE.INPUT: {
        const targetAngle = Number(data.a);
        if (!Number.isFinite(targetAngle)) return null;
        return {
          t: MSG_TYPE.INPUT,
          a: targetAngle,
          b: Boolean(data.b),
        };
      }
      case MSG_TYPE.JOIN:
        return {
          t: MSG_TYPE.JOIN,
          name: sanitizeName(data.name),
          skinId: typeof data.skinId === 'string' ? data.skinId : 'vermilion',
        };
      case MSG_TYPE.REVIVE_REQUEST:
        return {
          t: MSG_TYPE.REVIVE_REQUEST,
          runToken: typeof data.runToken === 'string' ? data.runToken : '',
        };
      case MSG_TYPE.SKIN_SELECT:
        return {
          t: MSG_TYPE.SKIN_SELECT,
          skinId: typeof data.skinId === 'string' ? data.skinId : 'vermilion',
        };
      case MSG_TYPE.PING:
        return {
          t: MSG_TYPE.PING,
          ts: Number(data.ts) || 0,
        };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

export function encodePlayerForSnapshot(p) {
  // Compact tuple/object representation for low bandwidth at 20 Hz
  const segs = new Array(p.segments.length * 2);
  for (let i = 0; i < p.segments.length; i++) {
    segs[i * 2] = Math.round(p.segments[i].x);
    segs[i * 2 + 1] = Math.round(p.segments[i].y);
  }
  return {
    id: p.id,
    n: p.name,
    sk: p.skinId,
    x: round1(p.x),
    y: round1(p.y),
    a: round2(p.angle),
    l: p.tailLength,
    sh: round2(p.shieldTimer),
    bs: p.isBoosting ? 1 : 0,
    cf: round2(p.cutFlashTimer),
    ld: p.isLeader ? 1 : 0,
    s: segs,
  };
}

export function encodePickupForSnapshot(pk) {
  return {
    id: pk.id,
    x: Math.round(pk.x),
    y: Math.round(pk.y),
    k: pk.kind === 'loot' ? 1 : 0,
    sk: pk.skinId || '',
    r: pk.revealed ? 1 : 0,
    ra: round2(pk.revealAt),
    v: pk.variant || 0,
  };
}
