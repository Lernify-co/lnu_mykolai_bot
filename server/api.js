import { config } from './config.js';
import { authenticate } from './auth.js';
import { botEnabled, handleUpdate } from './bot.js';
import { ensureSchema } from './db.js';
import * as game from './game.js';

const { HttpError } = game;

const state = async (c) => game.publicState(await game.refresh(c.participant), c);

/**
 * Route flags:
 *   auth: false       — public
 *   participant: true — must be on the whitelist
 *   admin: true       — Telegram ID or @username must be in ADMIN_IDS (see game.isAdmin)
 *   dev: true         — only in DEV_MODE
 */
const routes = [
  { method: 'GET', path: '/api/config', auth: false, handler: () => ({ devMode: config.devMode, bot: botEnabled }) },
  { method: 'GET', path: '/api/dev/users', auth: false, dev: true, handler: async () => ({ users: await game.devUsers() }) },
  // Telegram bot webhook (set it with `npm run webhook`). Checked by the secret header, not initData.
  { method: 'POST', path: '/api/telegram', auth: false, telegram: true, handler: (c) => telegramUpdate(c) },

  { method: 'GET', path: '/api/me', handler: state },
  {
    method: 'POST', path: '/api/me/profile', participant: true,
    handler: async (c) => (await game.saveProfile(c.participant, c.body.fullName), state(c)),
  },
  {
    method: 'PUT', path: '/api/me/wishlist', participant: true,
    handler: async (c) => (await game.saveWishlist(c.participant, c.body.wishlist), state(c)),
  },
  { method: 'POST', path: '/api/me/viewed', participant: true, handler: async (c) => (await game.markViewed(c.participant), { ok: true }) },
  {
    method: 'GET', path: '/api/messages/:role', participant: true,
    handler: async (c) => ({ messages: await game.thread(c.participant, c.params.role) }),
  },
  {
    method: 'POST', path: '/api/messages/:role', participant: true,
    handler: async (c) => ({ messages: await game.sendMessage(c.participant, c.params.role, c.body.text) }),
  },

  { method: 'GET', path: '/api/admin/state', admin: true, handler: () => game.adminState() },
  {
    method: 'POST', path: '/api/admin/whitelist', admin: true,
    handler: async (c) => ({ result: await game.addToWhitelist(c.body.text), state: await game.adminState() }),
  },
  {
    method: 'DELETE', path: '/api/admin/participants/:id', admin: true,
    handler: async (c) => (await game.removeParticipant(Number(c.params.id)), game.adminState()),
  },
  { method: 'POST', path: '/api/admin/draw', admin: true, handler: async (c) => (await game.runDraw(c.body.confirm), game.adminState()) },
  {
    method: 'POST', path: '/api/admin/chain/:id', admin: true,
    handler: async (c) => (await game.insertIntoChain(Number(c.params.id)), game.adminState()),
  },
  {
    method: 'POST', path: '/api/admin/remind', admin: true,
    handler: async () => ({ result: await game.remindNoWishlist(), state: await game.adminState() }),
  },
  { method: 'PUT', path: '/api/admin/settings', admin: true, handler: async (c) => (await game.updateSettings(c.body), game.adminState()) },
  {
    method: 'GET', path: '/api/admin/pairs.csv', admin: true,
    handler: async (c) => {
      const csv = await game.pairsCsv();
      c.res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="mykolai-pairs.csv"',
        'cache-control': 'no-store',
      });
      c.res.end(csv);
    },
  },
];

async function telegramUpdate(c) {
  const secret = c.req.headers['x-telegram-bot-api-secret-token'];
  if (!config.webhookSecret || secret !== config.webhookSecret) throw new HttpError(401, 'Bad webhook secret');
  try {
    await handleUpdate(c.body, { onReply: game.relayReply });
  } catch (err) {
    // Answer 200 anyway: otherwise Telegram keeps re-sending the same update.
    console.error('[bot] update failed:', err);
  }
  return { ok: true };
}

const compiled = routes.map((r) => ({
  ...r,
  regex: new RegExp('^' + r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'),
}));

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Завеликий запит');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Некоректний JSON');
  }
}

export async function handleApi(req, res, url) {
  try {
    let match = null;
    const route = compiled.find((r) => r.method === req.method && (match = url.pathname.match(r.regex)));
    if (!route || (route.dev && !config.devMode)) return json(res, 404, { error: 'Not found' });

    await ensureSchema();
    const ctx = { req, res, url, params: match.groups || {}, body: {}, participant: null, isAdmin: false, tgUser: null };
    if (route.auth !== false) {
      const tgUser = authenticate(req, url);
      if (!tgUser) return json(res, 401, { error: 'Не вдалося перевірити Telegram-авторизацію' });
      ctx.tgUser = tgUser;
      ctx.isAdmin = await game.isAdmin(tgUser);
      ctx.participant = await game.login(tgUser);
      if (route.admin && !ctx.isAdmin) return json(res, 403, { error: 'Лише для організатора' });
      if (route.participant && !ctx.participant) return json(res, 403, { error: game.DENIED_TEXT });
    }
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) ctx.body = await readJson(req, route.telegram ? 1024 * 1024 : undefined);

    const result = await route.handler(ctx);
    if (!res.headersSent) json(res, 200, result ?? { ok: true });
  } catch (err) {
    if (err instanceof HttpError) return json(res, err.status, { error: err.message });
    console.error(err);
    json(res, 500, { error: 'Внутрішня помилка сервера' });
  }
}
