import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

/**
 * Validates Telegram Mini App initData.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * secret = HMAC_SHA256(key="WebAppData", msg=bot_token)
 * hash   = HMAC_SHA256(key=secret, msg=data_check_string)
 */
export function validateInitData(initData, botToken, maxAgeSec) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  if (expected.length !== hash.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(hash))) return null;

  const authDate = Number(params.get('auth_date'));
  if (maxAgeSec && (!authDate || Date.now() / 1000 - authDate > maxAgeSec)) return null;
  return parseUser(params);
}

function parseUser(params) {
  try {
    const user = JSON.parse(params.get('user') || 'null');
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

/**
 * Returns the Telegram user ({ id, username, first_name, last_name }) or null.
 *  - Production: `Authorization: tma <initData>` header (or ?tma= for file downloads), verified with BOT_TOKEN.
 *  - DEV_MODE: additionally `X-Dev-User-Id` / `?as=` impersonation for testing in a normal browser.
 */
export function authenticate(req, url) {
  const header = req.headers.authorization || '';
  const initData = header.startsWith('tma ') ? header.slice(4) : url.searchParams.get('tma') || '';

  if (initData) {
    if (config.botToken) return validateInitData(initData, config.botToken, config.initDataMaxAge);
    if (config.devMode) return parseUser(new URLSearchParams(initData)); // unverified: no token yet
    return null;
  }

  if (config.devMode) {
    const id = Number(req.headers['x-dev-user-id'] || url.searchParams.get('as'));
    if (Number.isSafeInteger(id) && id > 0) {
      const username = req.headers['x-dev-username'] || url.searchParams.get('as_username') || undefined;
      return { id, username: username ? decodeURIComponent(username) : undefined };
    }
  }
  return null;
}
