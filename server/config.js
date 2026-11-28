import { readFileSync, existsSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

/** Minimal .env loader (no dependencies). Real environment variables win. */
function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadDotEnv(resolve(ROOT, '.env'));

const env = process.env;
const botToken = (env.BOT_TOKEN || '').trim();
const idList = (s) => (s || '').split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isSafeInteger);
// ADMIN_IDS takes numeric Telegram IDs and/or @usernames: "412345678, @oleksa212"
const usernameList = (s) =>
  (s || '').split(/[\s,]+/).map((x) => x.replace(/^@/, '').toLowerCase()).filter((x) => /^[a-z][a-z0-9_]{2,31}$/.test(x));
const flag = (v, fallback) => (v === undefined || v === '' ? fallback : ['1', 'true', 'yes'].includes(v.toLowerCase()));

export const config = {
  root: ROOT,
  port: Number(env.PORT) || 3000,
  botToken,
  webAppUrl: (env.WEBAPP_URL || '').trim().replace(/\/+$/, ''),
  adminIds: new Set(idList(env.ADMIN_IDS)),
  adminUsernames: new Set(usernameList(env.ADMIN_IDS)),
  databaseUrl: (env.DATABASE_URL || env.POSTGRES_URL || '').trim(),
  // Telegram sends this in X-Telegram-Bot-Api-Secret-Token so the webhook can't be faked.
  // Derived from the bot token, so there is nothing extra to configure.
  webhookSecret: botToken ? createHmac('sha256', 'mykolai-webhook').update(botToken).digest('hex') : '',
  devMode: flag(env.DEV_MODE, !botToken),
  initDataMaxAge: Number(env.INIT_DATA_MAX_AGE) || 86400,
};

// Local development convenience: the seeded demo user is the organizer.
if (config.devMode && config.adminIds.size === 0 && config.adminUsernames.size === 0) config.adminIds.add(1001);
