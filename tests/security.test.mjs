import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { DOCUMENT_CSP, WORKER_CSP, isAllowedFile, isTrustedSender, secureSession } = require('../desktop/security.cjs');
const root = fileURLToPath(new URL('../', import.meta.url));
const file = name => pathToFileURL(path.join(root, name)).href;

test('desktop file allowlist denies network, bot sources, system files and traversal', () => {
  for (const name of ['index.html', 'src/app.js', 'src/core/engine.js', 'src/bot-worker.js', 'assets/mark.svg']) assert.equal(isAllowedFile(file(name), root), true);
  for (const url of ['https://example.com/', 'ws://localhost/', file('bot/sentinel.js'), file('desktop/preload.cjs'), file('package.json'), file('../secret.js'), 'file:///C:/Windows/win.ini']) assert.equal(isAllowedFile(url, root), false);
});
test('desktop IPC accepts only the current main document/frame', () => {
  const index = path.join(root, 'index.html');
  const frame = { url: pathToFileURL(index).href };
  const contents = { isDestroyed: () => false, mainFrame: frame };
  assert.equal(isTrustedSender({ sender: contents, senderFrame: frame }, contents, index), true);
  const appFrame = { url: 'ricochet://app/index.html' };
  const appContents = { isDestroyed: () => false, mainFrame: appFrame };
  assert.equal(isTrustedSender({ sender: appContents, senderFrame: appFrame }, appContents, index), true);
  for (const url of ['ricochet://other/index.html', 'ricochet://app/src/app.js', 'ricochet://app/index.html?spoof=1']) {
    const wrongFrame = { url }, wrong = { isDestroyed: () => false, mainFrame: wrongFrame };
    assert.equal(isTrustedSender({ sender: wrong, senderFrame: wrongFrame }, wrong, index), false);
  }
  assert.equal(isTrustedSender({ sender: contents, senderFrame: { ...frame } }, contents, index), false);
  assert.equal(isTrustedSender({ sender: {}, senderFrame: frame }, contents, index), false);
  assert.equal(isTrustedSender({ sender: contents, senderFrame: { url: 'https://example.com' } }, contents, index), false);
});
test('static Worker alone receives blob-import CSP; file protocol blocks bot FS', async () => {
  let handler;
  const session = {
    protocol: { handle: (scheme, fn) => { assert.equal(scheme, 'ricochet'); handler = fn; } },
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {},
    webRequest: { onBeforeRequest() {}, onHeadersReceived() {} },
  };
  secureSession(session, root);
  assert.ok(!DOCUMENT_CSP.includes("script-src 'self' blob:"));
  assert.ok(WORKER_CSP.includes("script-src 'self' blob:"));
  const worker = await handler({ url: 'ricochet://app/src/bot-worker.js' });
  assert.equal(worker.status, 200); assert.equal(worker.headers.get('content-security-policy'), WORKER_CSP);
  const page = await handler({ url: 'ricochet://app/index.html' });
  assert.equal(page.status, 200); assert.equal(page.headers.get('content-security-policy'), DOCUMENT_CSP);
  const denied = await handler({ url: 'ricochet://app/bot/sentinel.js' });
  assert.equal(denied.status, 403);
});
