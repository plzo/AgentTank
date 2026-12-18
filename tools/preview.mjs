import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ROOT } from './shared.mjs';

const require = createRequire(import.meta.url);
const { listBotSources } = require('../desktop/bot-store.cjs');
const { DOCUMENT_CSP, WORKER_CSP, isAllowedFile } = require('../desktop/security.cjs');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };
const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1–65535 的整数。');
const server = http.createServer(async (req, res) => {
  const deny = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return deny(403, 'Only loopback host is supported');
  if (req.method !== 'GET') return deny(405, 'GET only');
  try {
    const pathname = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${port}`).pathname);
    let body, type;
    if (pathname.startsWith('/bot/')) {
      // Re-read on demand: same validation as desktop; never execute a bot in Node.
      const { bots } = await listBotSources(path.join(ROOT, 'bot'));
      if (pathname === '/bot/manifest.json') {
        body = JSON.stringify(bots.map(({ id, name, file }) => ({ id, name, file }))); type = MIME['.json'];
      } else {
        const bot = bots.find(bot => `/bot/${bot.file}` === pathname);
        if (!bot) return deny(404, 'Bot not found');
        body = bot.source; type = MIME['.js'];
      }
    } else {
      const filename = path.resolve(ROOT, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!isAllowedFile(pathToFileURL(filename).href, ROOT)) return deny(403, 'Forbidden');
      body = await readFile(filename); type = MIME[path.extname(filename)] || 'application/octet-stream';
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Security-Policy': pathname === '/src/bot-worker.js' ? WORKER_CSP : DOCUMENT_CSP,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(body);
  } catch { deny(404, 'Not found'); }
});
server.on('error', error => { console.error(`预览启动失败：${error.message}`); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => {
  console.log(`回响坦克浏览器预览：http://127.0.0.1:${port}`);
  console.log('在本机浏览器打开以上地址。仅监听本机，Ctrl+C 停止；正式发布请使用桌面打包脚本。');
});
process.on('SIGINT', () => server.close());
process.on('SIGTERM', () => server.close());
