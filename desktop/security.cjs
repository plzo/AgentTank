'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { fileURLToPath, pathToFileURL } = require('node:url');

const DOCUMENT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "media-src 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');
const WORKER_CSP = `${DOCUMENT_CSP.replace("script-src 'self'", "script-src 'self' blob:")}; frame-ancestors 'none'`;

function isAllowedFile(url, appRoot) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'file:' || parsed.hostname) return false;
    const relative = path.relative(appRoot, fileURLToPath(parsed));
    if (relative === 'index.html') return true;
    if (!relative || path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`)) return false;
    const [directory] = relative.split(path.sep);
    return (directory === 'src' || directory === 'assets') && /\.(?:m?js|css|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|json|mp3|wav|ogg)$/i.test(relative);
  } catch { return false; }
}

function appFileURL(url, appRoot) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'ricochet:' || parsed.hostname !== 'app' || parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash) return null;
  const filename = path.resolve(appRoot, `.${decodeURIComponent(parsed.pathname)}`);
  const fileURL = pathToFileURL(filename).href;
  return isAllowedFile(fileURL, appRoot) ? fileURL : null;
}

function sameDocumentFile(url, indexFile) {
  if (url === 'ricochet://app/index.html') return true;
  const parsed = new URL(url);
  if (parsed.protocol !== 'file:' || parsed.hostname || parsed.search || parsed.hash) return false;
  const actual = path.resolve(fileURLToPath(parsed));
  const expected = path.resolve(indexFile);
  // Chromium canonicalizes Windows drive letters; URL string equality is too strict.
  return process.platform === 'win32' ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
}

function isTrustedSender(event, webContents, indexFile) {
  try {
    return Boolean(webContents) && !webContents.isDestroyed()
      && event.sender === webContents
      && event.senderFrame === webContents.mainFrame
      && sameDocumentFile(event.senderFrame.url, indexFile);
  } catch { return false; }
}

function cspForFile(url, appRoot) {
  try {
    return fileURLToPath(url) === path.join(appRoot, 'src', 'bot-worker.js') ? WORKER_CSP : DOCUMENT_CSP;
  } catch { return DOCUMENT_CSP; }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
};

function secureSession(session, appRoot) {
  // A secure standard app origin supports Worker Blob modules consistently.
  // The protocol maps only whitelisted bundled assets and supplies a separate
  // Worker CSP while the main document keeps strict script-src 'self'.
  session.protocol.handle('ricochet', async request => {
    const mapped = appFileURL(request.url, appRoot);
    if (!mapped) return new Response('Forbidden', { status: 403 });
    try {
      const filename = fileURLToPath(mapped);
      return new Response(await fs.readFile(filename), { headers: {
        'Content-Type': MIME_TYPES[path.extname(filename).toLowerCase()] || 'application/octet-stream',
        'Content-Security-Policy': cspForFile(mapped, appRoot),
        'X-Content-Type-Options': 'nosniff',
      } });
    } catch { return new Response('Not found', { status: 404 }); }
  });
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.on('will-download', event => event.preventDefault());
  session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    // Blob ES modules are created in the sandboxed static bot Worker only. No HTTP,
    // WebSocket, arbitrary file:// or user bot folder requests reach the renderer.
    const allowedBlob = details.url.startsWith('blob:') && details.resourceType === 'script';
    callback({ cancel: !allowedBlob && !Boolean(appFileURL(details.url, appRoot)) });
  });
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    for (const key of Object.keys(responseHeaders)) {
      if (key.toLowerCase() === 'content-security-policy') delete responseHeaders[key];
    }
    responseHeaders['Content-Security-Policy'] = [details.url.startsWith('blob:') ? WORKER_CSP : cspForFile(appFileURL(details.url, appRoot) || details.url, appRoot)];
    callback({ responseHeaders });
  });
}

module.exports = { DOCUMENT_CSP, WORKER_CSP, isAllowedFile, isTrustedSender, secureSession };
