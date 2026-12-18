import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, RULES, createGame, observation, stepGame } from '../src/core/engine.js';

const STEP = 1 / 120;
const roster = [
  { id: 'a', name: 'Alpha', team: 'blue', controller: 'human', botId: null },
  { id: 'b', name: 'Bravo', team: 'red', controller: 'bot', botId: 'rookie' },
];
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be close to ${expected}`);

function arena(entries = roster, width = 1200, height = 800, walls = [], options = {}) {
  const game = createGame({ roster: entries, seed: 17, ...options });
  // The production maps are immutable. A test-only replacement lets geometry
  // assertions isolate a single collision without depending on cover layout.
  game.map = { id: 'test', name: 'Test', subtitle: '', width, height, walls };
  game.tanks.forEach((tank, index) => Object.assign(tank, {
    x: 100 + index * 400, y: 100 + index * 500,
    bodyAngle: 0, turretAngle: 0,
  }));
  return game;
}

function advance(game, seconds, actions = {}) {
  const ticks = Math.round(seconds / STEP);
  for (let i = 0; i < ticks; i += 1) stepGame(game, STEP, actions);
  return game;
}

function projectile(game, overrides = {}) {
  const bullet = {
    id: 999, ownerId: 'a', team: 'blue', x: 100, y: 300,
    vx: RULES.bulletSpeed, vy: 0, angle: 0, bounces: 0, age: 0,
    ...overrides,
  };
  game.bullets.push(bullet);
  return bullet;
}

function clearOfWall(tank, wall, radius = RULES.tankRadius) {
  const x = Math.max(wall.x, Math.min(tank.x, wall.x + wall.w));
  const y = Math.max(wall.y, Math.min(tank.y, wall.y + wall.h));
  return Math.hypot(tank.x - x, tank.y - y) >= radius - 1e-6;
}

test('rules and five complete immutable production maps are exported', () => {
  for (const [key, expected] of Object.entries({
    tankRadius: 16, moveSpeed: 210, reverseSpeed: 150, bodyTurnSpeed: 3.8,
    turretTurnSpeed: 8, bulletSpeed: 640, bulletRadius: 3, fireInterval: 0.1,
    maxBounces: 3, maxTanks: 20, bulletLifetime: 5,
  })) assert.equal(RULES[key], expected);
  assert.ok(MAPS.length >= 5);
  assert.equal(new Set(MAPS.map((map) => map.id)).size, MAPS.length);
  assert.ok(Object.isFrozen(RULES));
  assert.ok(Object.isFrozen(MAPS));
  for (const map of MAPS) {
    assert.equal(map.width, 1200);
    assert.equal(map.height, 800);
    assert.ok(map.name && map.subtitle && map.walls.length > 0);
    assert.ok(Object.isFrozen(map));
    assert.ok(Object.isFrozen(map.walls));
    for (const wall of map.walls) {
      assert.ok(Object.isFrozen(wall));
      assert.ok(wall.x >= 0 && wall.y >= 0 && wall.w > 0 && wall.h > 0);
      assert.ok(wall.x + wall.w <= map.width && wall.y + wall.h <= map.height);
    }
  }
});

test('creation preserves roster metadata and initializes explicit public state', () => {
  const game = createGame({ roster, seed: 'my match' });
  assert.equal(game.map.id, MAPS[0].id);
  assert.equal(game.status, 'running');
  assert.equal(game.winner, null);
  assert.equal(game.elapsed, 0);
  assert.equal(game.tick, 0);
  assert.equal(game.timeLimit, 150);
  assert.equal(game.seed, 'my match');
  assert.deepEqual(game.bullets, []);
  assert.deepEqual(game.events, []);
  for (let i = 0; i < roster.length; i += 1) {
    for (const key of ['id', 'name', 'team', 'controller', 'botId']) {
      assert.equal(game.tanks[i][key], roster[i][key]);
    }
    assert.equal(game.tanks[i].alive, true);
    for (const key of ['kills', 'deaths', 'shots', 'cooldown']) assert.equal(game.tanks[i][key], 0);
  }
  assert.deepEqual(roster, [
    { id: 'a', name: 'Alpha', team: 'blue', controller: 'human', botId: null },
    { id: 'b', name: 'Bravo', team: 'red', controller: 'bot', botId: 'rookie' },
  ]);
});

test('20 safe spawns across every map, seeds, and two to twenty teams', () => {
  for (const map of MAPS) {
    for (const teams of [2, 3, 4, 10, 20]) {
      for (const seed of [0, 1, 921, 'map test']) {
        const entries = Array.from({ length: 20 }, (_, i) => ({
          id: i, team: i % teams, name: `Tank ${i}`, controller: 'bot', botId: 'test',
        }));
        const game = createGame({ roster: entries, mapId: map.id, seed });
        assert.equal(game.tanks.length, 20);
        for (const tank of game.tanks) {
          assert.ok(tank.x >= RULES.tankRadius && tank.x <= map.width - RULES.tankRadius);
          assert.ok(tank.y >= RULES.tankRadius && tank.y <= map.height - RULES.tankRadius);
          assert.ok(map.walls.every((wall) => clearOfWall(tank, wall)));
          for (const other of game.tanks) {
            if (other === tank) continue;
            assert.ok(Math.hypot(tank.x - other.x, tank.y - other.y)
              >= RULES.tankRadius * 2 + RULES.spawnGap - 1e-6);
          }
        }
        if (teams === 2) {
          const first = game.tanks.filter((tank) => tank.team === 0);
          const second = game.tanks.filter((tank) => tank.team === 1);
          assert.ok(first.every((tank) => tank.x < map.width / 2));
          assert.ok(second.every((tank) => tank.x > map.width / 2));
          assert.ok(Math.max(...first.map((tank) => tank.x)) - Math.min(...first.map((tank) => tank.x)) < 200);
        }
      }
    }
  }
});

test('identical seeds and inputs reproduce the entire simulation without global randomness', () => {
  const options = { roster, mapId: 'foundry', seed: 'reproducible' };
  const first = createGame(options);
  const second = createGame(options);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first.tanks, createGame({ ...options, seed: 'different' }).tanks);
  for (let i = 0; i < 500; i += 1) {
    const actions = {
      a: { throttle: Math.sin(i / 20), turn: Math.cos(i / 90), turretAngle: i / 50, fire: true },
      b: { throttle: 1, turn: -0.3, turretAngle: -i / 90, fire: i % 3 !== 0 },
    };
    stepGame(first, STEP, actions);
    stepGame(second, STEP, actions);
  }
  assert.deepEqual(first, second);
});

test('forward/reverse speeds and body/turret angular speed are bounded and independent', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 300, y: 300 });
  advance(game, 1, { a: { throttle: 1 } });
  near(game.tanks[0].x, 510);
  near(game.tanks[0].y, 300);
  advance(game, 1, { a: { throttle: -1 } });
  near(game.tanks[0].x, 360);
  const before = game.tanks[0].turretAngle;
  stepGame(game, STEP, { a: { turn: 1 } });
  near(game.tanks[0].bodyAngle, RULES.bodyTurnSpeed * STEP);
  near(game.tanks[0].turretAngle, before);
  stepGame(game, STEP, { a: { turretAngle: 1 } });
  near(game.tanks[0].turretAngle, RULES.turretTurnSpeed * STEP);
  near(game.tanks[0].bodyAngle, RULES.bodyTurnSpeed * STEP);
  game.tanks[0].turretAngle = Math.PI * 2 - 0.01;
  stepGame(game, STEP, { a: { turretAngle: 0.01 } });
  near(game.tanks[0].turretAngle, 0.01);
});

test('fire is limited to ten shots per simulation second and cooldown survives release', () => {
  const game = arena(roster, 10000, 2000);
  Object.assign(game.tanks[1], { x: 9000, y: 1900 });
  advance(game, 1, { a: { fire: true } });
  assert.equal(game.tanks[0].shots, 10);
  near(game.elapsed, 1);
  stepGame(game, STEP, { a: { fire: true } });
  assert.equal(game.tanks[0].shots, 11);
  advance(game, 5 / 120);
  stepGame(game, STEP, { a: { fire: true } });
  assert.equal(game.tanks[0].shots, 11);
  advance(game, 5 / 120, { a: { fire: true } });
  assert.equal(game.tanks[0].shots, 11);
  stepGame(game, STEP, { a: { fire: true } });
  assert.equal(game.tanks[0].shots, 12);
  assert.ok(game.events.filter((entry) => entry.type === 'shot').every((entry) => entry.team === 'blue'));
  const times = game.events.filter((entry) => entry.type === 'shot').map((entry) => entry.time);
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i] - times[i - 1] >= 0.1 - 1e-9);
});

test('large dt substeps preserve ten-shot cap, and excessive dt is capped at one second', () => {
  const game = arena(roster, 10000, 2000);
  Object.assign(game.tanks[1], { x: 9000, y: 1900 });
  assert.equal(stepGame(game, 100, { a: { fire: true, throttle: 1 } }), game);
  assert.equal(game.tanks[0].shots, 10);
  near(game.tanks[0].x, 310);
  near(game.elapsed, 1);
  assert.equal(game.tick, 120);
});

test('tank-circle collision stops at walls/borders, slides and cannot tunnel', () => {
  const wall = { x: 220, y: 100, w: 1, h: 500 };
  const game = arena(roster, 1200, 800, [wall]);
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  stepGame(game, 1, { a: { throttle: 1 } });
  near(game.tanks[0].x, 204);
  assert.ok(clearOfWall(game.tanks[0], wall));
  game.tanks[0].bodyAngle = Math.PI / 4;
  const before = game.tanks[0].y;
  stepGame(game, 0.5, { a: { throttle: 1 } });
  near(game.tanks[0].x, 204);
  assert.ok(game.tanks[0].y > before + 70);
  Object.assign(game.tanks[0], { x: 40, y: 40, bodyAngle: Math.PI * 1.25 });
  stepGame(game, 1, { a: { throttle: 1 } });
  near(game.tanks[0].x, 16);
  near(game.tanks[0].y, 16);
});

test('rounded wall corners do not act like expanded square obstacles', () => {
  const wall = { x: 220, y: 220, w: 100, h: 100 };
  const game = arena(roster, 1200, 800, [wall]);
  Object.assign(game.tanks[0], { x: 190, y: 205, bodyAngle: 0 });
  stepGame(game, 0.1, { a: { throttle: 1 } });
  assert.ok(game.tanks[0].x > 204, 'circle should enter the expanded-square corner region');
  assert.ok(clearOfWall(game.tanks[0], wall));
});

test('living tank circles block each other without overlapping', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  Object.assign(game.tanks[1], { x: 200, y: 300 });
  advance(game, 1, { a: { throttle: 1 } });
  near(game.tanks[0].x, 168);
  assert.ok(Math.hypot(game.tanks[0].x - game.tanks[1].x,
    game.tanks[0].y - game.tanks[1].y) >= RULES.tankRadius * 2 - 1e-6);
});

test('multiple touching constraints cannot nudge a tank through a wall or another tank', () => {
  // Reproduced crowded contact: sliding against a second tank can nudge the
  // first circle a few ulps into an already touching wall.
  const wall = { x: 565, y: 365, w: 70, h: 70 };
  const covered = arena(roster, 1200, 800, [wall]);
  Object.assign(covered.tanks[0], {
    x: 651.0000000538602, y: 410.45170749027045, bodyAngle: 2.068766775830941,
  });
  Object.assign(covered.tanks[1], { x: 665.7647588314841, y: 438.8418800861744 });
  stepGame(covered, STEP, { a: { throttle: 1 } });
  assert.ok(clearOfWall(covered.tanks[0], wall));
  assert.ok(Math.hypot(covered.tanks[0].x - covered.tanks[1].x,
    covered.tanks[0].y - covered.tanks[1].y) >= 32 - 1e-6);

  const border = arena();
  Object.assign(border.tanks[0], {
    x: 784.6388783166248, y: 783.9999999911374, bodyAngle: 3.1852339688138613,
  });
  Object.assign(border.tanks[1], {
    x: 797.8101054884129, y: 754.8363447208202, bodyAngle: 5.162503447807259,
  });
  stepGame(border, STEP, { a: { throttle: -1 }, b: { throttle: -1 } });
  assert.ok(border.tanks.every((tank) => tank.y <= 784));
  assert.ok(Math.hypot(border.tanks[0].x - border.tanks[1].x,
    border.tanks[0].y - border.tanks[1].y) >= 32 - 1e-6);
});

test('direct swept hit kills once, attributes stats, ends round and never respawns', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  Object.assign(game.tanks[1], { x: 210, y: 300 });
  advance(game, 0.25, { a: { fire: true } });
  assert.equal(game.tanks[1].alive, false);
  assert.equal(game.tanks[1].deaths, 1);
  assert.equal(game.tanks[0].kills, 1);
  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'blue');
  const kill = game.events.find((entry) => entry.type === 'kill');
  assert.equal(kill.killerId, 'a');
  assert.equal(kill.victimId, 'b');
  assert.equal(kill.team, 'red');
  const finished = JSON.stringify(game);
  advance(game, 2, { b: { fire: true, throttle: 1 } });
  assert.equal(JSON.stringify(game), finished);
  assert.equal(game.events.filter((entry) => entry.type === 'end').length, 1);
});

test('friendly fire kills, but does not end a round while two teams remain', () => {
  const game = arena([...roster, { id: 'c', team: 'blue' }]);
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  Object.assign(game.tanks[2], { x: 180, y: 300 });
  advance(game, 0.15, { a: { fire: true } });
  assert.equal(game.tanks[2].alive, false);
  assert.equal(game.tanks[2].deaths, 1);
  assert.equal(game.tanks[0].kills, 1);
  assert.equal(game.status, 'running');
  const kill = game.events.find((entry) => entry.type === 'kill');
  assert.equal(kill.killerTeam, 'blue');
  assert.equal(kill.team, 'blue');
});

test('a close target overlapping the muzzle is not bypassed', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  Object.assign(game.tanks[1], { x: 132, y: 300 });
  stepGame(game, STEP, { a: { fire: true } });
  assert.equal(game.tanks[1].alive, false);
  assert.equal(game.tanks[0].kills, 1);
});

test('unbounced bullets ignore the owner; bounced bullets can kill their owner', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 100, y: 300 });
  projectile(game, { x: 100, y: 300, vx: -640 });
  stepGame(game, STEP);
  assert.equal(game.tanks[0].alive, true);
  game.bullets = [];
  projectile(game, { x: 70, y: 300, vx: 640, bounces: 1 });
  advance(game, 0.1);
  assert.equal(game.tanks[0].alive, false);
  assert.equal(game.tanks[0].kills, 1);
  assert.equal(game.tanks[0].deaths, 1);
  assert.equal(game.winner, 'red');
});

test('real wall ricochet returns a shot into its owner', () => {
  const game = arena();
  Object.assign(game.tanks[0], { x: 100, y: 40, bodyAngle: -Math.PI / 2, turretAngle: Math.PI * 1.5 });
  stepGame(game, STEP, { a: { fire: true } });
  advance(game, 0.1);
  assert.equal(game.tanks[0].alive, false);
  assert.equal(game.events.filter((entry) => entry.type === 'bounce').length, 1);
  assert.equal(game.events.find((entry) => entry.type === 'kill').killerId, 'a');
});

test('muzzle cannot cross thin cover and wall blocks a target behind it', () => {
  const wall = { x: 200, y: 200, w: 1, h: 300 };
  const game = arena(roster, 1200, 800, [wall]);
  Object.assign(game.tanks[0], { x: 184, y: 300 });
  Object.assign(game.tanks[1], { x: 230, y: 300 });
  stepGame(game, STEP, { a: { fire: true } });
  const shot = game.events.find((entry) => entry.type === 'shot');
  assert.ok(shot.x <= wall.x - RULES.bulletRadius);
  assert.equal(game.tanks[1].alive, true);
  assert.equal(game.events.filter((entry) => entry.type === 'bounce').length, 1);
  advance(game, 0.25);
  assert.equal(game.tanks[1].alive, true);
});

test('swept projectiles cannot tunnel through thin walls or tanks in a large caller dt', () => {
  const wall = { x: 202.5, y: 200, w: 0.1, h: 300 };
  const covered = arena(roster, 1200, 800, [wall]);
  Object.assign(covered.tanks[0], { x: 100, y: 300 });
  Object.assign(covered.tanks[1], { x: 240, y: 300 });
  projectile(covered, { x: 198, y: 300 });
  stepGame(covered, 0.1);
  assert.equal(covered.tanks[1].alive, true);
  assert.ok(covered.events.some((entry) => entry.type === 'bounce'));

  const open = arena();
  Object.assign(open.tanks[1], { x: 202.5, y: 300 });
  projectile(open, { x: 180, y: 300 });
  stepGame(open, 0.1);
  assert.equal(open.tanks[1].alive, false);
});

test('relative swept collision detects a moving target crossing a bullet', () => {
  const game = arena();
  Object.assign(game.tanks[1], { x: 200, y: 319.5, bodyAngle: Math.PI * 1.5 });
  projectile(game, { x: 197.5, y: 300 });
  stepGame(game, STEP, { b: { throttle: 1 } });
  assert.equal(game.tanks[1].alive, false);
});

test('three real ricochets survive, fourth wall collision destroys the bullet', () => {
  const game = arena(roster, 100, 800);
  Object.assign(game.tanks[0], { x: 25, y: 100 });
  Object.assign(game.tanks[1], { x: 75, y: 700 });
  const bullet = projectile(game, { x: 50, y: 400 });
  advance(game, 0.375);
  assert.equal(game.bullets.length, 1);
  assert.equal(bullet.bounces, 3);
  assert.equal(game.events.filter((entry) => entry.type === 'bounce').length, 3);
  near(Math.hypot(bullet.vx, bullet.vy), RULES.bulletSpeed);
  advance(game, 0.15);
  assert.equal(game.bullets.length, 0);
  assert.equal(game.events.filter((entry) => entry.type === 'bounce').length, 3);
});

test('exact border corner is one finite reflection, both velocity axes reflect', () => {
  const game = arena(roster, 200, 200);
  Object.assign(game.tanks[0], { x: 25, y: 170 });
  Object.assign(game.tanks[1], { x: 170, y: 25 });
  const speed = RULES.bulletSpeed / Math.sqrt(2);
  const bullet = projectile(game, { x: 190, y: 190, vx: speed, vy: speed, angle: Math.PI / 4 });
  advance(game, 0.025);
  assert.equal(bullet.bounces, 1);
  near(bullet.vx, -speed);
  near(bullet.vy, -speed);
  assert.ok(bullet.x < 197 && bullet.y < 197);
  assert.ok(Number.isFinite(bullet.x) && Number.isFinite(bullet.y));
});

test('rounded obstacle corner ricochet is not a stuck zero-time loop', () => {
  const wall = { x: 300, y: 300, w: 100, h: 100 };
  const game = arena(roster, 1200, 800, [wall]);
  const speed = RULES.bulletSpeed / Math.sqrt(2);
  const bullet = projectile(game, { x: 290, y: 290, vx: speed, vy: speed });
  advance(game, 0.05);
  assert.equal(bullet.bounces, 1);
  assert.ok(bullet.vx < 0 && bullet.vy < 0);
  near(Math.hypot(bullet.vx, bullet.vy), RULES.bulletSpeed);
  assert.ok(bullet.x < 290 && bullet.y < 290);
});

test('bullets expire at five seconds without a collision', () => {
  const game = arena(roster, 10000, 2000);
  Object.assign(game.tanks[1], { x: 9000, y: 1900 });
  const bullet = projectile(game, { x: 100, y: 800 });
  advance(game, 4.9);
  assert.equal(game.bullets.length, 1);
  near(bullet.age, 4.9);
  advance(game, 0.1);
  assert.equal(game.bullets.length, 0);
});

test('winner is last living team; zero survivors and tied timeouts are draws', () => {
  const empty = arena();
  empty.tanks.forEach((tank) => { tank.alive = false; });
  stepGame(empty, STEP);
  assert.equal(empty.status, 'finished');
  assert.equal(empty.winner, 'draw');

  const tie = arena(roster, 1200, 800, [], { timeLimit: 0.05 });
  stepGame(tie, 1);
  assert.equal(tie.status, 'finished');
  assert.equal(tie.winner, 'draw');
  near(tie.elapsed, 0.05);
  assert.equal(tie.events.find((entry) => entry.type === 'end').reason, 'timeout');

  const superior = arena([...roster, { id: 'c', team: 'blue' }], 1200, 800, [], { timeLimit: 0.05 });
  stepGame(superior, 1);
  assert.equal(superior.status, 'finished');
  assert.equal(superior.winner, 'blue');

  const numeric = arena([{ id: 1, team: 0 }, { id: 2, team: 1 }]);
  numeric.tanks[1].alive = false;
  stepGame(numeric, STEP);
  assert.equal(numeric.winner, 0);
});

test('observation is a detached, recursively immutable, fully visible JSON snapshot', () => {
  const game = arena([...roster, { id: 'c', team: 'blue' }]);
  projectile(game);
  const view = observation(game, 'a');
  assert.equal(view.apiVersion, 1);
  assert.equal(view.tick, 0);
  assert.equal(view.time, 0);
  assert.equal(view.dt, 1 / 30);
  assert.equal(view.self.id, 'a');
  assert.deepEqual(view.allies.map((tank) => tank.id), ['c']);
  assert.deepEqual(view.enemies.map((tank) => tank.id), ['b']);
  assert.equal(view.map.walls.length, game.map.walls.length);
  assert.equal(view.bullets.length, 1);
  assert.equal(view.rules.bulletSpeed, 640);
  assert.equal('teamMemory' in view, false);
  assert.equal('events' in view, false);
  assert.equal('seed' in view, false);
  assert.equal('states' in view, false);
  assert.deepEqual(JSON.parse(JSON.stringify(view)), view);
  assert.notEqual(view.self, game.tanks[0]);
  assert.notEqual(view.bullets[0], game.bullets[0]);
  assert.notEqual(view.map, game.map);
  assert.notEqual(view.rules, RULES);
  assert.throws(() => { view.self.x = -100; }, TypeError);
  assert.throws(() => { view.enemies.push({}); }, TypeError);
  assert.throws(() => { view.rules.moveSpeed = 10000; }, TypeError);
  const x = view.self.x;
  stepGame(game, STEP, { a: { throttle: 1 } });
  assert.equal(view.self.x, x);
  assert.notEqual(game.tanks[0].x, x);
  game.tanks[2].alive = false;
  assert.deepEqual(observation(game, 'a').allies, []);
  assert.throws(() => observation(game, 'missing'), RangeError);
});

test('events are timestamped, short-lived and bounded even during 20-tank volleys', () => {
  const entries = Array.from({ length: 20 }, (_, i) => ({ id: String(i), team: i % 2 }));
  const game = arena(entries, 20000, 20000);
  game.tanks.forEach((tank, i) => Object.assign(tank, { x: 100, y: 100 + i * 200 }));
  const actions = Object.fromEntries(entries.map((tank) => [tank.id, { fire: true }]));
  advance(game, 1, actions);
  assert.equal(game.events.length, RULES.maxEvents);
  assert.ok(game.events.every((entry) => ['shot', 'bounce', 'kill', 'end'].includes(entry.type)));
  assert.ok(game.events.every((entry) => Number.isFinite(entry.x) && Number.isFinite(entry.y)
    && Number.isFinite(entry.time) && entry.team !== undefined));
  assert.equal(new Set(game.events.map((entry) => entry.id)).size, game.events.length);
  advance(game, RULES.eventLifetime + 0.1);
  assert.equal(game.events.length, 0);
});

test('invalid creation input fails explicitly rather than creating a broken world', () => {
  for (const options of [null, true, [], 'bad']) assert.throws(() => createGame(options), TypeError);
  for (const entries of [undefined, [], [roster[0]], Array(21).fill(roster[0])]) {
    assert.throws(() => createGame({ roster: entries }), RangeError);
  }
  assert.throws(() => createGame({ roster: [{ id: 'a', team: 1 }, { id: 'b', team: 1 }] }), RangeError);
  assert.throws(() => createGame({ roster: [{ id: 'a', team: 1 }, { id: 'a', team: 2 }] }), RangeError);
  assert.throws(() => createGame({ roster: [{ id: 1, team: 1 }, { id: '1', team: 2 }] }), RangeError);
  for (const bad of [null, {}, { id: '', team: 1 }, { id: NaN, team: 1 },
    { id: 'a', team: {} }, { id: 'a', team: 1, name: {} },
    { id: 'a', team: 1, controller: {} }, { id: 'a', team: 1, botId: {} }]) {
    assert.throws(() => createGame({ roster: [bad, roster[1]] }), TypeError);
  }
  assert.throws(() => createGame({ roster, mapId: 'missing' }), RangeError);
  for (const timeLimit of [0, -1, NaN, Infinity, '150']) {
    assert.throws(() => createGame({ roster, timeLimit }), RangeError);
  }
  for (const seed of [{}, [], Infinity, true]) assert.throws(() => createGame({ roster, seed }), TypeError);
  assert.throws(() => stepGame({}, STEP), TypeError);
  assert.throws(() => observation({}, 'a'), TypeError);
});

test('invalid dt/actions are sanitized, numeric inputs are clamped, inherited keys ignored', () => {
  const game = arena();
  const before = JSON.stringify(game);
  for (const dt of [0, -1, NaN, Infinity, -Infinity, undefined, null, '1']) {
    stepGame(game, dt, { a: { fire: true, throttle: 1 } });
    assert.equal(JSON.stringify(game), before);
  }
  for (const actions of [null, undefined, 42, [], { a: null }, { a: [] },
    { a: { throttle: Infinity, turn: NaN, turretAngle: Infinity, fire: 'true' } },
    Object.create({ a: { throttle: 1, fire: true } })]) {
    stepGame(game, STEP, actions);
  }
  assert.equal(game.tanks[0].x, 100);
  assert.equal(game.tanks[0].shots, 0);
  assert.equal(game.tanks[0].bodyAngle, 0);
  assert.equal(game.tanks[0].turretAngle, 0);
  stepGame(game, STEP, { a: { throttle: 999, turn: -999, turretAngle: -1e10, fire: 1 } });
  near(game.tanks[0].bodyAngle, Math.PI * 2 - RULES.bodyTurnSpeed * STEP);
  assert.ok(Math.hypot(game.tanks[0].x - 100, game.tanks[0].y - 100) <= RULES.moveSpeed * STEP + 1e-6);
  assert.ok(Number.isFinite(game.tanks[0].turretAngle));
  assert.equal(game.tanks[0].shots, 0);

  const special = arena([{ id: '__proto__', team: 1 }, { id: 'constructor', team: 2 }]);
  stepGame(special, STEP, JSON.parse('{"__proto__":{"fire":true}}'));
  assert.equal(special.tanks[0].shots, 1);
  assert.equal(special.tanks[1].shots, 0);
});
