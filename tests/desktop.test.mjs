import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { listBotSources, initializeBotFolder, resolveBotFolder, MAX_BOT_BYTES } = require('../desktop/bot-store.cjs');
const artifacts = fileURLToPath(new URL('../.agent-artifacts/', import.meta.url));
async function fixture(fn) {
  await mkdir(artifacts, { recursive: true });
  const dir = await mkdtemp(path.join(artifacts, 'bot-store-'));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
test('desktop discovers JS text only, rejects invalid/large/non-file scripts without executing', () => fixture(async dir => {
  await writeFile(path.join(dir, 'valid.js'), 'throw new Error("never execute in host");');
  await writeFile(path.join(dir, 'ignore.txt'), 'text');
  await writeFile(path.join(dir, 'big.js'), Buffer.alloc(MAX_BOT_BYTES + 1));
  await writeFile(path.join(dir, 'bad.js'), Buffer.from([0xff, 0xfe, 0xff]));
  await mkdir(path.join(dir, 'directory.js'));
  const result = await listBotSources(dir);
  assert.deepEqual(result.bots.map(b => b.id), ['valid']);
  assert.match(result.bots[0].source, /never execute/);
  assert.equal(result.errors.length, 3);
}));
test('installer initializes bots once and never overwrites user edits', () => fixture(async dir => {
  const bundled = path.join(dir, 'bundled'), user = path.join(dir, 'user');
  await mkdir(bundled); await mkdir(user);
  await writeFile(path.join(bundled, 'test.js'), 'bundled');
  await writeFile(path.join(user, 'test.js'), 'user-edited');
  await initializeBotFolder({ bundledFolder: bundled, userFolder: user });
  assert.equal(await readFile(path.join(user, 'test.js'), 'utf8'), 'user-edited');
  await rm(path.join(user, 'test.js'));
  await initializeBotFolder({ bundledFolder: bundled, userFolder: user });
  assert.equal((await listBotSources(user)).bots.length, 0, 'intentional deletion survives next launch');
}));
test('bot folder matches dev, portable and installed modes', () => {
  const options = { projectDirectory: 'project', executableDirectory: 'exe', userDataDirectory: 'profile' };
  assert.equal(resolveBotFolder({ ...options, isPackaged: false }), path.join('project', 'bot'));
  assert.equal(resolveBotFolder({ ...options, isPackaged: true, installed: false }), path.join('exe', 'bot'));
  assert.equal(resolveBotFolder({ ...options, isPackaged: true, installed: true }), path.join('profile', 'bot'));
});
