import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { config } from './config.js';
import { handleApi } from './api.js';
import { botEnabled } from './bot.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// /design/ = design showcase + layout audit (DEV_MODE only); everything else = the Mini App.
const STATIC_ROOTS = [
  ...(config.devMode ? [['/design/', resolve(config.root, 'design')]] : []),
  ['/', resolve(config.root, 'public')],
];

async function serveStatic(req, res, pathname) {
  if (pathname === '/design' && config.devMode) {
    res.writeHead(301, { location: '/design/' });
    return res.end();
  }
  for (const [prefix, dir] of STATIC_ROOTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      break;
    }
    let file = resolve(dir, rel || 'index.html');
    if (file !== dir && !file.startsWith(dir + sep)) break; // path traversal
    try {
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
      const body = await readFile(file);
      const ext = extname(file).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'cache-control': ext === '.html' || config.devMode ? 'no-cache' : 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      break;
    }
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  return serveStatic(req, res, url.pathname);
});

server.listen(config.port, () => {
  console.log(`🎄 Таємний Миколай: http://localhost:${config.port}`);
  if (config.devMode) {
    console.log(`   Демо без сервера: http://localhost:${config.port}/?demo=pre`);
    console.log('   DEV_MODE увімкнено: відкривай у браузері й обирай користувача. НЕ вмикай у продакшені!');
    if (botEnabled) console.warn('   ⚠️  BOT_TOKEN задано разом із DEV_MODE — будь-хто може видати себе за іншого.');
  }
  const admins = [...config.adminIds, ...[...config.adminUsernames].map((u) => '@' + u)];
  console.log(`   Адміни: ${admins.join(', ') || '— не задано (ADMIN_IDS)'}`);
  if (botEnabled) console.log('   Бот працює через вебхук: після зміни WEBAPP_URL запусти `npm run webhook`.');
  else console.log('   BOT_TOKEN не задано: бот вимкнений, сповіщення виводяться в консоль.');
});

