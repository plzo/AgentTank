import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createGame, stepGame, observation, MAPS } from '../src/core/engine.js';

const files = (await readdir(new URL('../bot/', import.meta.url))).filter(f => f.endsWith('.js'));
for (const file of files) {
  test(`${file}: independent instances, team coordination, finite actions, full round`, async () => {
    const module = await import(new URL(`../bot/${file}`, import.meta.url));
    assert.equal(typeof module.default.createAgent, 'function');
    for (const map of MAPS) {
      const roster = Array.from({ length: 6 }, (_, i) => ({ id: `team-${i < 3 ? 1 : 2}-${i % 3 + 1}`, team: `team-${i < 3 ? 1 : 2}`, name: `T${i}`, controller: 'bot', botId: file }));
      const game = createGame({ mapId: map.id, seed: 2048, roster, timeLimit: 12 });
      const agents = new Map(roster.map(t => [t.id, module.default.createAgent({ id: t.id, team: t.team, seed: 2048 })]));
      const memories = { 'team-1': {}, 'team-2': {} };
      let actions = {}, updates = 0;
      for (let i = 0; i < 1441 && game.status === 'running'; i++) {
        if (i % 4 === 0) for (const tank of game.tanks.filter(t => t.alive)) {
          const obs = observation(game, tank.id), json = JSON.stringify(obs);
          const action = agents.get(tank.id).update({ ...obs, teamMemory: memories[tank.team] });
          assert.equal(JSON.stringify(obs), json, 'bot must not mutate observation');
          for (const key of ['throttle','turn','turretAngle']) assert.ok(Number.isFinite(action[key]), `${key} must be finite`);
          assert.ok(action.throttle >= -1 && action.throttle <= 1);
          assert.ok(action.turn >= -1 && action.turn <= 1);
          assert.equal(typeof action.fire, 'boolean'); actions[tank.id] = action; updates++;
        }
        stepGame(game, 1 / 120, actions);
      }
      assert.ok(updates > 0); assert.equal(game.status, 'finished');
      assert.ok(game.tanks.some(t => t.shots > 0), 'bots should shoot');
      assert.ok(game.tanks.every(t => Number.isFinite(t.x) && Number.isFinite(t.y)));
    }
  });
}
test('preview manifest matches shipped scripts', async () => {
  const manifest = JSON.parse(await readFile(new URL('../bot/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.map(b => b.file).sort(), files.sort());
  assert.equal(new Set(manifest.map(b => b.id)).size, files.length);
});
