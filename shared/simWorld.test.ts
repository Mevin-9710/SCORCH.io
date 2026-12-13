import test from 'node:test';
import assert from 'node:assert/strict';
import { SimWorld } from './simWorld.js';
import { INITIAL_TUNING, computeZoomForLength } from './constants.js';

function makeSeededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('spawning gives exactly 3 tail embers and 3.5s phasing shield', () => {
  const world = new SimWorld({ rng: makeSeededRng(1), seedFuel: false });
  const p = world.spawnPlayer({ id: 'a', name: 'A' });
  assert.equal(p.tailLength, 3);
  assert.equal(p.segments.length, 3);
  assert.equal(p.shieldTimer, INITIAL_TUNING.SHIELD_SEC);
});

test('1-ember bite cost is vaporized, k..N detaches, biting segment 1 leaves Exposed Core (0), and 0.4s cooldown prevents double-bite', () => {
  const world = new SimWorld({ rng: makeSeededRng(2), seedFuel: false });
  const victim = world.spawnPlayer({
    id: 'victim',
    tailLength: 6,
    shieldTimer: 0,
    position: { x: 1500, y: 1500, angle: 0 },
  });
  // Place attacker directly overlapping victim segment 3 (index 2, 1-based k = 3)
  const seg3 = victim.segments[2];
  const attacker = world.spawnPlayer({
    id: 'attacker',
    tailLength: 4,
    shieldTimer: 0,
    position: { x: seg3.x, y: seg3.y - 6, angle: Math.PI / 2 },
  });

  world.step();

  // Attacker spent 1 ember (4 -> 3), vaporized (NOT dropped on floor)
  assert.equal(attacker.tailLength, 3);
  // Victim had segments 1..6; biting segment 3 (idx 2) detaches 3..6 (4 orbs), leaving 1..2 (len 2)
  assert.equal(victim.tailLength, 2);
  assert.equal(victim.alive, true);

  // Only the 4 severed victim orbs should be in pickups (attacker's 1 ember was vaporized)
  assert.equal(world.pickups.length, 4);
  assert.equal(world.pickups[0].revealed, false);
  assert.equal(world.pickups[1].revealed, false); // Staggered domino reveal!
  assert.ok(world.pickups[1].revealAt > world.pickups[0].revealAt);

  // Stepping again immediately does NOT double-bite due to 0.4s target cooldown
  const seg1 = victim.segments[0];
  attacker.x = seg1.x;
  attacker.y = seg1.y;
  world.step();
  assert.equal(victim.tailLength, 2);
  assert.equal(attacker.tailLength, 3);

  // After 0.4s cooldown expires, biting segment 1 (neck) strips victim to 0 (Exposed Core), NOT instant kill
  for (let i = 0; i < 30; i++) {
    attacker.x = 500;
    attacker.y = 500;
    world.step();
  }
  const neck = victim.segments[0];
  attacker.x = neck.x;
  attacker.y = neck.y;
  world.step();

  assert.equal(victim.tailLength, 0);
  assert.equal(victim.alive, true); // Stripping to 0 is Exposed Core, NOT instant death
  assert.equal(attacker.tailLength, 2);
});

test('0-orb attacker cannot bite enemy tail and bounces off harmlessly', () => {
  const world = new SimWorld({ rng: makeSeededRng(3), seedFuel: false });
  const victim = world.spawnPlayer({
    id: 'victim',
    tailLength: 5,
    shieldTimer: 0,
    position: { x: 1800, y: 1500, angle: 0 },
  });
  const seg = victim.segments[1];
  const attacker = world.spawnPlayer({
    id: 'zero',
    tailLength: 0,
    shieldTimer: 0,
    position: { x: seg.x, y: seg.y - 10, angle: Math.PI / 2 },
  });

  world.step();
  const events = world.drainEvents();
  assert.equal(victim.tailLength, 5);
  assert.equal(attacker.alive, true);
  assert.equal(victim.alive, true);
  assert.ok(events.some((e) => e.type === 'bite_denied' && e.attackerId === 'zero'));
});

test('head-to-head rules: longer wins, equal > 0 bounces, 0 == 0 mutual death, exposed core dies to >= 1', () => {
  // 1. Longer wins
  {
    const w = new SimWorld({ rng: makeSeededRng(4), seedFuel: false });
    const a = w.spawnPlayer({ id: 'a', tailLength: 8, shieldTimer: 0, position: { x: 1500, y: 1500, angle: 0 } });
    const b = w.spawnPlayer({ id: 'b', tailLength: 4, shieldTimer: 0, position: { x: 1520, y: 1500, angle: Math.PI } });
    w.step();
    assert.equal(a.alive, true);
    assert.equal(b.alive, false);
    assert.equal(b.deathCause, 'head_to_head');
    assert.equal(w.pickups.length, 4); // B dropped its 4 remaining orbs
  }

  // 2. Equal > 0 elastic bounce (both survive)
  {
    const w = new SimWorld({ rng: makeSeededRng(5), seedFuel: false });
    const a = w.spawnPlayer({ id: 'a', tailLength: 5, shieldTimer: 0, position: { x: 1500, y: 1500, angle: 0 } });
    const b = w.spawnPlayer({ id: 'b', tailLength: 5, shieldTimer: 0, position: { x: 1520, y: 1500, angle: Math.PI } });
    w.step();
    assert.equal(a.alive, true);
    assert.equal(b.alive, true);
    const events = w.drainEvents();
    assert.ok(events.some((e) => e.type === 'head_clash' && e.kind === 'bounce'));
  }

  // 3. 0 == 0 mutual elimination
  {
    const w = new SimWorld({ rng: makeSeededRng(6), seedFuel: false });
    const a = w.spawnPlayer({ id: 'a', tailLength: 0, shieldTimer: 0, position: { x: 1500, y: 1500, angle: 0 } });
    const b = w.spawnPlayer({ id: 'b', tailLength: 0, shieldTimer: 0, position: { x: 1520, y: 1500, angle: Math.PI } });
    w.step();
    assert.equal(a.alive, false);
    assert.equal(b.alive, false);
  }

  // 4. Head vs Exposed Core (1 vs 0) -> instant elimination of 0
  {
    const w = new SimWorld({ rng: makeSeededRng(7), seedFuel: false });
    const a = w.spawnPlayer({ id: 'a', tailLength: 1, shieldTimer: 0, position: { x: 1500, y: 1500, angle: 0 } });
    const b = w.spawnPlayer({ id: 'b', tailLength: 0, shieldTimer: 0, position: { x: 1520, y: 1500, angle: Math.PI } });
    w.step();
    assert.equal(a.alive, true);
    assert.equal(b.alive, false);
    assert.equal(b.deathCause, 'exposed_core');
  }
});

test('spawn shield phases cleanly through rivals and cancels immediately on Flare Boost', () => {
  const world = new SimWorld({ rng: makeSeededRng(8), seedFuel: false });
  const shielded = world.spawnPlayer({
    id: 's',
    tailLength: 3,
    shieldTimer: 3.5,
    position: { x: 1500, y: 1500, angle: 0 },
  });
  const giant = world.spawnPlayer({
    id: 'g',
    tailLength: 20,
    shieldTimer: 0,
    position: { x: 1515, y: 1500, angle: Math.PI },
  });

  world.step();
  assert.equal(shielded.alive, true);
  assert.equal(giant.alive, true);
  assert.equal(shielded.vx, 0); // Phased cleanly with zero bounce

  // Activating Flare Boost cancels shield immediately
  world.setPlayerInput('s', 0, true);
  world.step();
  assert.equal(shielded.shieldTimer, 0);
});

test('rewarded revive grants Math.max(3, Math.floor(0.5 * L_death)) and enforces hard 1-per-run cap', () => {
  const world = new SimWorld({ rng: makeSeededRng(9), seedFuel: false });
  const p = world.spawnPlayer({
    id: 'hero',
    tailLength: 19,
    shieldTimer: 0,
    position: { x: 10, y: 1500, angle: Math.PI }, // Hits border
  });
  world.step();
  assert.equal(p.alive, false);
  assert.equal(p.deathCause, 'border');
  assert.equal(p.lastDeathLength, 19);

  const r1 = world.revivePlayer('hero', p.runToken);
  assert.equal(r1.ok, true);
  assert.equal(r1.tailLength, 9); // Math.max(3, Math.floor(0.5 * 19)) === 9
  assert.equal(p.shieldTimer, INITIAL_TUNING.SHIELD_SEC);

  // Kill a second time in the same run
  p.x = 5;
  world.step();
  assert.equal(p.alive, false);
  const r2 = world.revivePlayer('hero', p.runToken);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'revive_already_used');
});

test('pickup cap (250) evicts oldest ambient fuel first, protects freshly severed loot, and pauses ambient spawning', () => {
  const world = new SimWorld({ rng: makeSeededRng(10), seedFuel: false });
  // Fill 245 ambient fuel stones
  for (let i = 0; i < 245; i++) {
    world._spawnAmbientFuel();
  }
  // Drop 20 freshly severed loot orbs (total 265 > 250)
  const segs = Array.from({ length: 20 }, (_, i) => ({ x: 1000 + i * 20, y: 1000 }));
  world._spawnStaggeredLoot(segs, 'vermilion');
  world.step();

  // 15 ambient fuel stones evicted to bring total back to 250; ALL 20 fresh loot orbs preserved
  assert.equal(world.pickups.length, 250);
  const lootCount = world.pickups.filter((pk) => pk.kind === 'loot').length;
  assert.equal(lootCount, 20);

  // Now test fresh burst exceeding 250 with ZERO ambient fuel: fresh loot is NOT deleted immediately
  const w2 = new SimWorld({ rng: makeSeededRng(11), seedFuel: false });
  const bigSegs = Array.from({ length: 270 }, (_, i) => ({ x: 500 + (i % 50) * 20, y: 500 + Math.floor(i / 50) * 20 }));
  w2._spawnStaggeredLoot(bigSegs, 'cobalt');
  w2.step();
  assert.equal(w2.pickups.length, 270); // Brief burst overage allowed, ambient spawning paused
  assert.equal(w2.pickups.filter((pk) => pk.kind === 'fuel').length, 0);
});

test('staggered loot collision activates ONLY when visibly revealed and zoom caps at 1.35x', () => {
  const world = new SimWorld({ rng: makeSeededRng(12), seedFuel: false });
  const segs = Array.from({ length: 10 }, (_, i) => ({ x: 1200 + i * 30, y: 1200 }));
  world._spawnStaggeredLoot(segs, 'jade');

  // Last orb (index 9) is NOT revealed at t=0
  const lastOrb = world.pickups[9];
  assert.equal(lastOrb.revealed, false);

  // Place player directly on top of unrevealed orb -> must NOT collect yet
  const p = world.spawnPlayer({
    id: 'collector',
    tailLength: 3,
    shieldTimer: 0,
    position: { x: lastOrb.x, y: lastOrb.y, angle: 0 },
  });
  world.step();
  assert.equal(p.tailLength, 3);

  // Zoom strictly capped at 1.35
  assert.ok(computeZoomForLength(1000) <= INITIAL_TUNING.MAX_ZOOM_OUT);
  assert.ok(computeZoomForLength(1000) > 1.34);
});
