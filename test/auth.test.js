import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { validateInitData } from '../server/auth.js';

// Build initData exactly like Telegram does, signed with a fake bot token.
const TOKEN = '123456:TEST-token-for-unit-tests';
function sign(fields, token = TOKEN) {
  const params = new URLSearchParams(fields);
  const dcs = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', secret).update(dcs).digest('hex'));
  return params.toString();
}
const user = { id: 1001, first_name: 'Олена', username: 'olena_koval' };
const now = () => String(Math.floor(Date.now() / 1000));

test('accepts initData signed with the bot token', () => {
  const data = sign({ auth_date: now(), query_id: 'AAE', user: JSON.stringify(user) });
  assert.deepEqual(validateInitData(data, TOKEN, 86400), user);
});

test('rejects tampered data (someone swaps the user)', () => {
  const data = sign({ auth_date: now(), user: JSON.stringify(user) }).replace('1001', '1002');
  assert.equal(validateInitData(data, TOKEN, 86400), null);
});

test('rejects data signed with another token', () => {
  const data = sign({ auth_date: now(), user: JSON.stringify(user) }, '999:other');
  assert.equal(validateInitData(data, TOKEN, 86400), null);
});

test('rejects expired data and data without a hash', () => {
  const old = sign({ auth_date: String(Math.floor(Date.now() / 1000) - 3 * 86400), user: JSON.stringify(user) });
  assert.equal(validateInitData(old, TOKEN, 86400), null);
  assert.equal(validateInitData(`auth_date=${now()}&user=${encodeURIComponent(JSON.stringify(user))}`, TOKEN, 86400), null);
});

test('includes the newer "signature" field in the check string', () => {
  const data = sign({ auth_date: now(), signature: 'abc', user: JSON.stringify(user) });
  assert.deepEqual(validateInitData(data, TOKEN, 86400), user);
});
