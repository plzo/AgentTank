// Deterministic, platform-independent simulation. Distances are pixels; time is seconds.
const TAU = Math.PI * 2;
const EPS = 1e-7;
const TIME_EPS = 1e-10;

export const RULES = Object.freeze({
  tankRadius: 16,
  moveSpeed: 210,
  reverseSpeed: 150,
  bodyTurnSpeed: 3.8,
  turretTurnSpeed: 8,
  bulletSpeed: 640,
  bulletRadius: 3,
  fireInterval: 0.1,
  maxBounces: 3,
  maxTanks: 20,
  bulletLifetime: 5,
  muzzleDistance: 25,
  physicsStep: 1 / 120,
  observationDt: 1 / 30,
  maxDeltaTime: 1,
  maxEvents: 128,
  eventLifetime: 3,
  spawnGap: 8,
});

function defineMap(id, name, subtitle, walls) {
  return Object.freeze({
    id, name, subtitle, width: 1200, height: 800,
    walls: Object.freeze(walls.map(([x, y, w, h]) => Object.freeze({ x, y, w, h }))),
  });
}

// Every layout leaves a generous outer deployment lane. Cover is symmetric so
// opposite formations have comparable routes, but the lanes reward different aim.
export const MAPS = Object.freeze([
  defineMap('crossroads', '十字火线', '宽阔侧翼与交错掩体', [
    [560, 170, 80, 170], [560, 460, 80, 170],
    [270, 240, 160, 50], [770, 510, 160, 50],
    [270, 510, 160, 50], [770, 240, 160, 50],
  ]),
  defineMap('foundry', '铸造车间', '平行通道与近距离转角', [
    [260, 180, 60, 200], [880, 420, 60, 200],
    [260, 420, 60, 200], [880, 180, 60, 200],
    [450, 270, 300, 45], [450, 485, 300, 45],
    [565, 365, 70, 70],
  ]),
  defineMap('bastion', '断环堡垒', '开放堡门与中央争夺区', [
    [360, 200, 190, 45], [650, 200, 190, 45],
    [360, 555, 190, 45], [650, 555, 190, 45],
    [360, 245, 45, 105], [360, 450, 45, 105],
    [795, 245, 45, 105], [795, 450, 45, 105],
    [565, 365, 70, 70],
  ]),
  defineMap('switchback', '折返走廊', '错位长墙与反弹射线', [
    [270, 170, 55, 330], [875, 300, 55, 330],
    [465, 300, 55, 330], [680, 170, 55, 330],
    [270, 600, 100, 35], [830, 165, 100, 35],
  ]),
  defineMap('outposts', '群岛前哨', '离散据点与多向交火', [
    [270, 200, 110, 100], [820, 500, 110, 100],
    [270, 500, 110, 100], [820, 200, 110, 100],
    [500, 170, 200, 45], [500, 585, 200, 45],
    [485, 345, 65, 110], [650, 345, 65, 110],
  ]),
]);

// Bookkeeping is deliberately not part of either the public world or bot views.
const states = new WeakMap();
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const scalarId = (value) => (typeof value === 'string' && value.trim().length > 0)
  || finite(value);
const angle = (value) => ((value % TAU) + TAU) % TAU;

function seededRandom(seed) {
  const text = `${typeof seed}:${seed}`;
  let state = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    state = Math.imul(state ^ text.charCodeAt(i), 16777619) >>> 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = state;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function wallDistanceSquared(x, y, wall) {
  const dx = x - clamp(x, wall.x, wall.x + wall.w);
  const dy = y - clamp(y, wall.y, wall.y + wall.h);
  return dx * dx + dy * dy;
}

function makeSpawns(map, roster, random) {
  const teams = [...new Set(roster.map((tank) => tank.team))];
  const candidates = [];
  const clearance = RULES.tankRadius + RULES.spawnGap / 2;
  for (let y = 44; y <= map.height - 44; y += 48) {
    for (let x = 44; x <= map.width - 44; x += 48) {
      const point = { x: x + random() * 6 - 3, y: y + random() * 6 - 3 };
      if (map.walls.every((wall) => wallDistanceSquared(point.x, point.y, wall) >= clearance ** 2)) {
        candidates.push(point);
      }
    }
  }
  const assigned = new Map();
  const occupied = [];
  const phase = (random() - 0.5) * 0.12;
  teams.forEach((team, index) => {
    const a = Math.PI + index * TAU / teams.length + phase;
    const anchor = {
      x: map.width / 2 + (map.width / 2 - 82) * Math.cos(a),
      y: map.height / 2 + (map.height / 2 - 82) * Math.sin(a),
    };
    const ranked = [...candidates].sort((left, right) =>
      ((left.x - anchor.x) ** 2 + (left.y - anchor.y) ** 2)
      - ((right.x - anchor.x) ** 2 + (right.y - anchor.y) ** 2));
    for (const tank of roster.filter((entry) => entry.team === team)) {
      const point = ranked.find((candidate) => occupied.every((other) =>
        (candidate.x - other.x) ** 2 + (candidate.y - other.y) ** 2
          >= (RULES.tankRadius * 2 + RULES.spawnGap) ** 2));
      if (!point) throw new RangeError('Map has insufficient safe spawn positions');
      assigned.set(tank.id, point);
      occupied.push(point);
    }
  });
  return assigned;
}

export function createGame(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Game options must be an object');
  }
  const { roster } = options;
  if (!Array.isArray(roster) || roster.length < 2 || roster.length > RULES.maxTanks) {
    throw new RangeError(`Roster must contain 2–${RULES.maxTanks} tanks`);
  }
  const ids = new Set();
  for (const entry of roster) {
    if (!entry || typeof entry !== 'object' || !scalarId(entry.id) || !scalarId(entry.team)) {
      throw new TypeError('Each tank needs a nonempty string or finite numeric id and team');
    }
    if (ids.has(String(entry.id))) throw new RangeError('Tank ids must be unique as action keys');
    ids.add(String(entry.id));
    if (entry.name !== undefined && typeof entry.name !== 'string') {
      throw new TypeError('Tank name must be a string');
    }
    if (entry.controller !== undefined && typeof entry.controller !== 'string') {
      throw new TypeError('Tank controller must be a string');
    }
    if (entry.botId !== undefined && entry.botId !== null && !scalarId(entry.botId)) {
      throw new TypeError('Tank botId must be a string, finite number, or null');
    }
  }
  if (new Set(roster.map((entry) => entry.team)).size < 2) {
    throw new RangeError('At least two distinct teams are required');
  }
  const map = options.mapId === undefined ? MAPS[0] : MAPS.find((entry) => entry.id === options.mapId);
  if (!map) throw new RangeError(`Unknown map id: ${String(options.mapId)}`);
  const seed = options.seed ?? 1;
  if (typeof seed !== 'string' && !finite(seed)) throw new TypeError('Seed must be a string or finite number');
  const timeLimit = options.timeLimit ?? 150;
  if (!finite(timeLimit) || timeLimit <= 0) throw new RangeError('Time limit must be positive and finite');
  const spawns = makeSpawns(map, roster, seededRandom(seed));
  const tanks = roster.map((entry) => {
    const point = spawns.get(entry.id);
    const heading = angle(Math.atan2(map.height / 2 - point.y, map.width / 2 - point.x));
    return {
      id: entry.id, name: entry.name ?? String(entry.id), team: entry.team,
      controller: entry.controller ?? 'bot', botId: entry.botId ?? null,
      x: point.x, y: point.y, bodyAngle: heading, turretAngle: heading,
      alive: true, kills: 0, deaths: 0, shots: 0, cooldown: 0,
    };
  });
  const game = {
    map, tanks, bullets: [], events: [], elapsed: 0, status: 'running',
    winner: null, tick: 0, timeLimit, seed,
  };
  states.set(game, { bulletId: 0, eventId: 0 });
  return game;
}

function assertGame(game) {
  const state = states.get(game);
  if (!state) throw new TypeError('Expected a game returned by createGame');
  return state;
}

function event(game, type, details) {
  const state = states.get(game);
  game.events.push({ id: ++state.eventId, type, time: game.elapsed, ...details });
  if (game.events.length > RULES.maxEvents) game.events.splice(0, game.events.length - RULES.maxEvents);
}

// Ray against a circle, parametrized by a displacement and t in [0, 1].
function circleHit(x, y, dx, dy, cx, cy, radius, hitOverlap = true) {
  const rx = x - cx;
  const ry = y - cy;
  const c = rx * rx + ry * ry - radius * radius;
  const a = dx * dx + dy * dy;
  const approach = rx * dx + ry * dy;
  if (c <= (hitOverlap ? EPS : EPS * 8 * radius)) {
    if (!hitOverlap && approach >= -EPS) return null;
    const length = Math.hypot(rx, ry);
    const travel = Math.hypot(dx, dy);
    return { t: 0, nx: length > EPS ? rx / length : travel > EPS ? -dx / travel : 1,
      ny: length > EPS ? ry / length : travel > EPS ? -dy / travel : 0 };
  }
  if (a < EPS * EPS || approach >= 0) return null;
  const discriminant = approach * approach - a * c;
  if (discriminant < 0) return null;
  const t = (-approach - Math.sqrt(discriminant)) / a;
  if (t < -TIME_EPS || t > 1 + TIME_EPS) return null;
  const nx = rx + dx * t;
  const ny = ry + dy * t;
  const length = Math.hypot(nx, ny);
  return { t: clamp(t, 0, 1), nx: nx / length, ny: ny / length };
}

// A circle against a rectangle is a point against its rounded Minkowski sum,
// not an expanded square: corner normals must produce genuine ricochets.
function rectangleHit(x, y, dx, dy, radius, wall) {
  const left = wall.x;
  const right = wall.x + wall.w;
  const top = wall.y;
  const bottom = wall.y + wall.h;
  // A previous contact's separation nudge can put a touching circle a few
  // ulps inside an adjacent surface. Treat that as contact, not a negative-t
  // miss that would let the next sweep start on the wrong side of the wall.
  const nearX = x - clamp(x, left, right);
  const nearY = y - clamp(y, top, bottom);
  const distance = Math.hypot(nearX, nearY);
  if (distance > EPS && distance <= radius + EPS * 4
    && dx * nearX + dy * nearY < -EPS * distance) {
    return { t: 0, nx: nearX / distance, ny: nearY / distance };
  }
  let best = null;
  const offer = (t, nx, ny) => {
    if (t >= -TIME_EPS && t <= 1 + TIME_EPS && dx * nx + dy * ny < -EPS
      && (!best || t < best.t)) best = { t: clamp(t, 0, 1), nx, ny };
  };
  if (dx > EPS) {
    const t = (left - radius - x) / dx;
    const hitY = y + dy * t;
    if (hitY >= top - EPS && hitY <= bottom + EPS) offer(t, -1, 0);
  } else if (dx < -EPS) {
    const t = (right + radius - x) / dx;
    const hitY = y + dy * t;
    if (hitY >= top - EPS && hitY <= bottom + EPS) offer(t, 1, 0);
  }
  if (dy > EPS) {
    const t = (top - radius - y) / dy;
    const hitX = x + dx * t;
    if (hitX >= left - EPS && hitX <= right + EPS) offer(t, 0, -1);
  } else if (dy < -EPS) {
    const t = (bottom + radius - y) / dy;
    const hitX = x + dx * t;
    if (hitX >= left - EPS && hitX <= right + EPS) offer(t, 0, 1);
  }
  for (const [cx, cy, sx, sy] of [
    [left, top, -1, -1], [right, top, 1, -1],
    [left, bottom, -1, 1], [right, bottom, 1, 1],
  ]) {
    const hit = circleHit(x, y, dx, dy, cx, cy, radius, false);
    if (hit && (x + dx * hit.t - cx) * sx >= -EPS
      && (y + dy * hit.t - cy) * sy >= -EPS) offer(hit.t, hit.nx, hit.ny);
  }
  return best;
}

function wallHit(map, x, y, dx, dy, radius) {
  let best = null;
  const offer = (hit) => {
    if (!hit || hit.t < -TIME_EPS || hit.t > 1 + TIME_EPS) return;
    const normal = { x: hit.nx, y: hit.ny };
    if (!best || hit.t < best.t - TIME_EPS) best = { t: clamp(hit.t, 0, 1), normals: [normal] };
    else if (Math.abs(hit.t - best.t) <= TIME_EPS
      && !best.normals.some((n) => Math.abs(n.x - normal.x) + Math.abs(n.y - normal.y) < EPS)) {
      best.normals.push(normal);
    }
  };
  if (dx < -EPS) offer({ t: x <= radius + EPS * 4 ? 0 : (radius - x) / dx, nx: 1, ny: 0 });
  if (dx > EPS) offer({ t: x >= map.width - radius - EPS * 4 ? 0 : (map.width - radius - x) / dx, nx: -1, ny: 0 });
  if (dy < -EPS) offer({ t: y <= radius + EPS * 4 ? 0 : (radius - y) / dy, nx: 0, ny: 1 });
  if (dy > EPS) offer({ t: y >= map.height - radius - EPS * 4 ? 0 : (map.height - radius - y) / dy, nx: 0, ny: -1 });
  for (const wall of map.walls) offer(rectangleHit(x, y, dx, dy, radius, wall));
  return best;
}

function moveTank(game, tank, dx, dy) {
  // Swept movement plus sliding prevents both tunnelling and sticky corners.
  for (let iteration = 0; iteration < 4 && Math.hypot(dx, dy) > EPS; iteration += 1) {
    let hit = wallHit(game.map, tank.x, tank.y, dx, dy, RULES.tankRadius);
    for (const other of game.tanks) {
      if (!other.alive || other === tank) continue;
      const contact = circleHit(tank.x, tank.y, dx, dy, other.x, other.y, RULES.tankRadius * 2, false);
      if (contact && (!hit || contact.t < hit.t - TIME_EPS)) {
        hit = { t: contact.t, normals: [{ x: contact.nx, y: contact.ny }] };
      }
    }
    if (!hit) { tank.x += dx; tank.y += dy; break; }
    tank.x += dx * hit.t;
    tank.y += dy * hit.t;
    dx *= 1 - hit.t;
    dy *= 1 - hit.t;
    for (const normal of hit.normals) {
      tank.x += normal.x * EPS;
      tank.y += normal.y * EPS;
      const into = dx * normal.x + dy * normal.y;
      if (into < 0) { dx -= into * normal.x; dy -= into * normal.y; }
    }
  }
  tank.x = clamp(tank.x, RULES.tankRadius, game.map.width - RULES.tankRadius);
  tank.y = clamp(tank.y, RULES.tankRadius, game.map.height - RULES.tankRadius);
}

function killTank(game, tank, bullet, time) {
  if (!tank.alive) return;
  tank.alive = false;
  tank.deaths += 1;
  const killer = game.tanks.find((entry) => entry.id === bullet.ownerId);
  if (killer) killer.kills += 1; // Friendly and self kills use the same attribution.
  event(game, 'kill', {
    x: tank.x, y: tank.y, team: tank.team, killerTeam: bullet.team,
    killerId: bullet.ownerId, victimId: tank.id, bulletId: bullet.id, time,
  });
}

function fire(game, tank) {
  const ux = Math.cos(tank.turretAngle);
  const uy = Math.sin(tank.turretAngle);
  const dx = ux * RULES.muzzleDistance;
  const dy = uy * RULES.muzzleDistance;
  const obstruction = wallHit(game.map, tank.x, tank.y, dx, dy, RULES.bulletRadius);
  // The visible barrel can aim into cover, but the projectile never teleports
  // through it. It starts just before the first wall and ricochets normally.
  const fraction = obstruction ? Math.max(0, obstruction.t - EPS / RULES.muzzleDistance) : 1;
  const bullet = {
    id: ++states.get(game).bulletId, ownerId: tank.id, team: tank.team,
    x: tank.x + dx * fraction, y: tank.y + dy * fraction,
    vx: ux * RULES.bulletSpeed, vy: uy * RULES.bulletSpeed,
    angle: tank.turretAngle, bounces: 0, age: 0,
  };
  tank.shots += 1;
  tank.cooldown = RULES.fireInterval;
  event(game, 'shot', { x: bullet.x, y: bullet.y, team: tank.team, tankId: tank.id, bulletId: bullet.id });
  // A nearby target can overlap the barrel; it must not be skipped by spawning
  // the projectile beyond its leading surface.
  let target = null;
  let first = fraction;
  for (const other of game.tanks) {
    if (!other.alive || other === tank) continue;
    const hit = circleHit(tank.x, tank.y, dx, dy, other.x, other.y,
      RULES.tankRadius + RULES.bulletRadius);
    if (hit && hit.t <= first) { first = hit.t; target = other; }
  }
  if (target) killTank(game, target, bullet, game.elapsed);
  else game.bullets.push(bullet);
}

function advanceBullet(game, bullet, duration, starts) {
  let remaining = Math.min(duration, Math.max(0, RULES.bulletLifetime - bullet.age));
  let passed = 0;
  const lifetimeEnds = bullet.age + duration >= RULES.bulletLifetime - TIME_EPS;
  for (let iteration = 0; iteration <= RULES.maxBounces + 1 && remaining > TIME_EPS; iteration += 1) {
    const dx = bullet.vx * remaining;
    const dy = bullet.vy * remaining;
    const wall = wallHit(game.map, bullet.x, bullet.y, dx, dy, RULES.bulletRadius);
    let victim = null;
    let first = wall ? wall.t : 1 + TIME_EPS;
    for (const tank of game.tanks) {
      if (!tank.alive || (tank.id === bullet.ownerId && bullet.bounces === 0)) continue;
      const start = starts.get(tank.id);
      const tx = tank.x - start.x;
      const ty = tank.y - start.y;
      const hit = circleHit(bullet.x, bullet.y,
        dx - tx * remaining / duration, dy - ty * remaining / duration,
        start.x + tx * passed / duration, start.y + ty * passed / duration,
        RULES.tankRadius + RULES.bulletRadius);
      // Walls win exact ties so targets cannot be hit through solid cover.
      if (hit && hit.t < first - TIME_EPS) { first = hit.t; victim = tank; }
    }
    if (victim) {
      bullet.x += dx * first;
      bullet.y += dy * first;
      killTank(game, victim, bullet, game.elapsed + passed + remaining * first);
      return false;
    }
    if (!wall) {
      bullet.x += dx;
      bullet.y += dy;
      passed += remaining;
      remaining = 0;
      break;
    }
    bullet.x += dx * wall.t;
    bullet.y += dy * wall.t;
    passed += remaining * wall.t;
    remaining *= 1 - wall.t;
    if (bullet.bounces >= RULES.maxBounces) return false;
    // A simultaneous border corner is ONE impact, reflecting both axes.
    // Nudging outward (not along the incoming ray) avoids repeated t=0 hits.
    for (const normal of wall.normals) {
      const into = bullet.vx * normal.x + bullet.vy * normal.y;
      if (into < 0) {
        bullet.vx -= 2 * into * normal.x;
        bullet.vy -= 2 * into * normal.y;
      }
      bullet.x += normal.x * EPS;
      bullet.y += normal.y * EPS;
    }
    bullet.bounces += 1;
    bullet.angle = angle(Math.atan2(bullet.vy, bullet.vx));
    event(game, 'bounce', {
      x: bullet.x, y: bullet.y, team: bullet.team, tankId: bullet.ownerId,
      bulletId: bullet.id, bounces: bullet.bounces, time: game.elapsed + passed,
    });
  }
  bullet.age += duration;
  return !lifetimeEnds;
}

function finishIfNeeded(game) {
  const counts = new Map();
  for (const tank of game.tanks) {
    if (tank.alive) counts.set(tank.team, (counts.get(tank.team) ?? 0) + 1);
  }
  if (counts.size > 1 && game.elapsed < game.timeLimit - TIME_EPS) return;
  let winner = 'draw';
  if (counts.size === 1) winner = counts.keys().next().value;
  else if (counts.size > 1) {
    const best = Math.max(...counts.values());
    const leaders = [...counts].filter(([, count]) => count === best);
    if (leaders.length === 1) winner = leaders[0][0];
  }
  game.status = 'finished';
  game.winner = winner;
  event(game, 'end', {
    x: game.map.width / 2, y: game.map.height / 2, team: winner,
    winner, reason: counts.size <= 1 ? 'elimination' : 'timeout',
  });
}

function sanitizeActions(game, actions) {
  const result = new Map();
  const valid = actions && typeof actions === 'object' && !Array.isArray(actions);
  for (const tank of game.tanks) {
    const value = valid && Object.hasOwn(actions, tank.id) ? actions[tank.id] : null;
    const action = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    result.set(tank.id, {
      throttle: finite(action.throttle) ? clamp(action.throttle, -1, 1) : 0,
      turn: finite(action.turn) ? clamp(action.turn, -1, 1) : 0,
      turretAngle: finite(action.turretAngle) ? angle(action.turretAngle) : null,
      fire: action.fire === true,
    });
  }
  return result;
}

/** Mutates and returns game. Invalid/nonpositive dt is a no-op; dt is capped at 1s. */
export function stepGame(game, dt, actions = {}) {
  assertGame(game);
  if (game.status !== 'running' || !finite(dt) || dt <= 0) return game;
  finishIfNeeded(game);
  if (game.status !== 'running') return game;
  const input = sanitizeActions(game, actions);
  let remaining = Math.min(dt, RULES.maxDeltaTime, game.timeLimit - game.elapsed);
  while (remaining > TIME_EPS && game.status === 'running') {
    const h = Math.min(remaining, RULES.physicsStep, game.timeLimit - game.elapsed);
    const starts = new Map(game.tanks.map((tank) => [tank.id, { x: tank.x, y: tank.y }]));
    for (const tank of game.tanks) {
      if (!tank.alive) continue;
      const action = input.get(tank.id);
      tank.bodyAngle = angle(tank.bodyAngle + action.turn * RULES.bodyTurnSpeed * h);
      if (action.turretAngle !== null) {
        const difference = ((action.turretAngle - tank.turretAngle + Math.PI + TAU) % TAU) - Math.PI;
        tank.turretAngle = angle(tank.turretAngle
          + clamp(difference, -RULES.turretTurnSpeed * h, RULES.turretTurnSpeed * h));
      }
      if (action.fire && tank.cooldown <= TIME_EPS) fire(game, tank);
    }
    for (const tank of game.tanks) {
      if (!tank.alive) continue;
      const action = input.get(tank.id);
      const speed = action.throttle * (action.throttle < 0 ? RULES.reverseSpeed : RULES.moveSpeed);
      moveTank(game, tank, Math.cos(tank.bodyAngle) * speed * h, Math.sin(tank.bodyAngle) * speed * h);
    }
    game.bullets = game.bullets.filter((bullet) => advanceBullet(game, bullet, h, starts));
    for (const tank of game.tanks) tank.cooldown = Math.max(0, tank.cooldown - h);
    game.elapsed = Math.min(game.timeLimit, game.elapsed + h);
    game.tick += 1;
    remaining -= h;
    game.events = game.events.filter((entry) => game.elapsed - entry.time <= RULES.eventLifetime);
    finishIfNeeded(game);
  }
  return game;
}

function copyTank(tank) {
  return Object.freeze({
    id: tank.id, name: tank.name, team: tank.team, controller: tank.controller, botId: tank.botId,
    x: tank.x, y: tank.y, bodyAngle: tank.bodyAngle, turretAngle: tank.turretAngle,
    alive: tank.alive, kills: tank.kills, deaths: tank.deaths, shots: tank.shots, cooldown: tank.cooldown,
  });
}

/** Frozen detached JSON data only. The bot host may spread this to add teamMemory. */
export function observation(game, tankId) {
  assertGame(game);
  const self = game.tanks.find((tank) => tank.id === tankId);
  if (!self) throw new RangeError(`Unknown tank id: ${String(tankId)}`);
  return Object.freeze({
    apiVersion: 1, tick: game.tick, time: game.elapsed, dt: RULES.observationDt,
    self: copyTank(self),
    allies: Object.freeze(game.tanks.filter((tank) => tank.alive && tank !== self && tank.team === self.team).map(copyTank)),
    enemies: Object.freeze(game.tanks.filter((tank) => tank.alive && tank.team !== self.team).map(copyTank)),
    bullets: Object.freeze(game.bullets.map((bullet) => Object.freeze({
      id: bullet.id, ownerId: bullet.ownerId, team: bullet.team,
      x: bullet.x, y: bullet.y, vx: bullet.vx, vy: bullet.vy, angle: bullet.angle,
      bounces: bullet.bounces, age: bullet.age,
    }))),
    map: Object.freeze({
      id: game.map.id, name: game.map.name, subtitle: game.map.subtitle,
      width: game.map.width, height: game.map.height,
      walls: Object.freeze(game.map.walls.map((wall) => Object.freeze({ x: wall.x, y: wall.y, w: wall.w, h: wall.h }))),
    }),
    rules: Object.freeze({ ...RULES }),
  });
}
