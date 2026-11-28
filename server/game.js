import { sql, now, tx, getSettings, setSetting } from './db.js';
import { buildCycle, isSingleCycle, chainOrder, removeFromCycle, insertIntoCycle } from './draw.js';
import { send, broadcast } from './bot.js';
import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const THEMES = [
  'frost', 'night', 'gingerbread', 'pine',
  'pine-forest', 'pine-snow', 'pine-night', 'pine-vintage', 'pine-vyshyvanka', 'pine-gold',
];
export const REDRAW_PHRASE = 'ПЕРЕЗАПУСТИТИ';
export const DENIED_TEXT = 'Доступ лише для команди Студентського уряду';

const LIMITS = { wishlist: 3000, message: 1000, name: 80, setting: 300 };
const SANTA_NOTIFY_COOLDOWN_MS = 10 * 60 * 1000; // don't spam the giver on every keystroke-save

const TEXT = {
  drawn: '🎄 Жеребкування відбулося! Заходь подивитися, кому ти готуєш подарунок.',
  wishlistUpdated: '✍️ Твій підопічний оновив вішліст! Заходь подивитися.',
  newReceiver: '🔄 Зміни в грі: у тебе новий підопічний. Заходь подивитися, кому тепер даруєш подарунок.',
  addedToChain: '🎁 Тебе додано до гри! Заходь подивитися, кому ти готуєш подарунок.',
  remindWishlist: '🎅 Нагадування від ельфів: твій вішліст ще порожній. Напиши кілька ідей — так твоєму Миколаю буде легше обрати подарунок!',
};

// All queries take an optional `db` so they can run inside a transaction (tx).
const q = {
  byId: async (id, db = sql) => (await db`SELECT * FROM participants WHERE id = ${id}`)[0],
  byTg: async (tgId, db = sql) => (await db`SELECT * FROM participants WHERE tg_id = ${tgId}`)[0],
  byUsername: async (u, db = sql) => (await db`SELECT * FROM participants WHERE lower(username) = lower(${u})`)[0],
  all: (db = sql) => db`SELECT * FROM participants ORDER BY id`,

  pairs: (db = sql) => db`SELECT * FROM assignments`,
  pairByGiver: async (id, db = sql) => (await db`SELECT * FROM assignments WHERE giver_id = ${id}`)[0],
  pairByReceiver: async (id, db = sql) => (await db`SELECT * FROM assignments WHERE receiver_id = ${id}`)[0],

  msgInsert: async (giverId, receiverId, fromSanta, text, db = sql) =>
    (
      await db`INSERT INTO messages (giver_id, receiver_id, from_santa, text, created_at)
               VALUES (${giverId}, ${receiverId}, ${fromSanta}, ${text}, ${now()}) RETURNING id`
    )[0].id,
};

/** Lock the drawn_at setting row so parallel draws / chain edits can't interleave. */
const lockGame = async (t) => (await t`SELECT value FROM settings WHERE key = 'drawn_at' FOR UPDATE`)[0]?.value;

// ───────────────────────── helpers ─────────────────────────

function clean(value, max, { multiline = false } = {}) {
  let s = String(value ?? '').replace(/\r\n?/g, '\n');
  s = multiline ? s.replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  return s.slice(0, max);
}

export function displayName(p) {
  if (!p) return '';
  if (p.full_name) return p.full_name;
  const tgName = [p.tg_first_name, p.tg_last_name].filter(Boolean).join(' ');
  if (tgName) return tgName;
  const handle = p.tg_username || p.username;
  return handle ? `@${handle}` : `ID ${p.tg_id}`;
}

const handleOf = (p) => p?.tg_username || p?.username || null;

export function statusOf(p) {
  if (!p.joined_at) return 'not_joined';
  if (!p.wishlist.trim()) return 'no_wishlist';
  return 'ready';
}

async function loadCycle(db = sql) {
  return new Map((await q.pairs(db)).map((r) => [r.giver_id, r.receiver_id]));
}

/** Replace all assignments with `cycle`, keeping "viewed" for pairs that did not change. Call inside tx. */
async function writeCycle(t, cycle) {
  if (cycle.size && !isSingleCycle(cycle)) throw new Error('Refusing to save: assignments are not a single cycle');
  const old = new Map((await q.pairs(t)).map((r) => [r.giver_id, r]));
  await t`DELETE FROM assignments`;
  for (const [giver, receiver] of cycle) {
    const prev = old.get(giver);
    const viewedAt = prev && prev.receiver_id === receiver ? prev.viewed_at : null;
    await t`INSERT INTO assignments (giver_id, receiver_id, viewed_at) VALUES (${giver}, ${receiver}, ${viewedAt})`;
  }
  await t`DELETE FROM messages WHERE NOT EXISTS (
            SELECT 1 FROM assignments a WHERE a.giver_id = messages.giver_id AND a.receiver_id = messages.receiver_id)`;
  return [...cycle].filter(([g, r]) => old.get(g)?.receiver_id !== r).map(([g]) => g); // givers with a new receiver
}

const isDrawn = async () => Boolean((await getSettings()).drawn_at);
export const refresh = async (p) => (p ? q.byId(p.id) : null);

async function notify(participantIds, textFor) {
  for (const id of participantIds) {
    const p = await q.byId(id);
    await send(p?.tg_id, textFor(id));
  }
}

// ───────────────────────── auth / whitelist ─────────────────────────

/**
 * Find the whitelisted participant for a Telegram user and bind their immutable ID.
 * 1) by Telegram ID (already bound, or whitelisted by ID);
 * 2) by @username, only if that entry is not bound to someone else yet.
 */
export async function login(tgUser) {
  let p = await q.byTg(tgUser.id);
  if (!p && tgUser.username) {
    const entry = await q.byUsername(tgUser.username);
    if (entry && entry.tg_id == null) p = entry;
  }
  if (!p) return null;
  const [bound] = await sql`UPDATE participants
    SET tg_id = ${tgUser.id}, tg_username = ${tgUser.username ?? null},
        tg_first_name = COALESCE(${tgUser.first_name ?? null}, tg_first_name),
        tg_last_name = COALESCE(${tgUser.last_name ?? null}, tg_last_name),
        joined_at = COALESCE(joined_at, ${now()})
    WHERE id = ${p.id}
    RETURNING *`;
  return bound ?? null;
}

/**
 * Admin check. ADMIN_IDS may list numeric IDs (checked directly) and @usernames.
 * A username admin is bound to the Telegram ID that first logs in with it; after that only
 * that account is admin for it, even if it renames itself or the username gets reused.
 * Removing the username from ADMIN_IDS revokes it. To re-bind: DELETE FROM admin_bindings WHERE username = '...'.
 */
export async function isAdmin(tgUser) {
  if (config.adminIds.has(tgUser.id)) return true;
  if (!config.adminUsernames.size) return false;
  const bound = await sql`SELECT username FROM admin_bindings WHERE tg_id = ${tgUser.id}`;
  if (bound.some((b) => config.adminUsernames.has(b.username))) return true;

  const username = tgUser.username?.toLowerCase();
  if (!username || !config.adminUsernames.has(username)) return false;
  await sql`INSERT INTO admin_bindings (username, tg_id, bound_at) VALUES (${username}, ${tgUser.id}, ${now()})
            ON CONFLICT (username) DO NOTHING`;
  const [row] = await sql`SELECT tg_id FROM admin_bindings WHERE username = ${username}`;
  return row?.tg_id === tgUser.id;
}

/**
 * Accepts one entry per line (or comma separated):
 *   @username Ім'я Прізвище
 *   https://t.me/username
 *   123456789 Ім'я Прізвище      ← Telegram ID
 */
export function parseWhitelist(text) {
  const entries = [];
  const invalid = [];
  for (const item of String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
    const byId = item.match(/^(?:id[:\s]*)?(\d{5,15})(?:\s+(.+))?$/i);
    const byName = item.match(/^(?:https?:\/\/)?(?:t\.me\/|@)?([A-Za-z][A-Za-z0-9_]{2,31})(?:\s+(.+))?$/);
    const name = (m) => (m[2] || '').replace(/^[-–—:|]\s*/, '').trim().slice(0, LIMITS.name);
    if (byId) entries.push({ tgId: Number(byId[1]), name: name(byId), raw: item });
    else if (byName) entries.push({ username: byName[1], name: name(byName), raw: item });
    else invalid.push(item);
  }
  return { entries, invalid };
}

export async function addToWhitelist(text) {
  const { entries, invalid } = parseWhitelist(text);
  const added = [];
  const skipped = [];
  await tx(async (t) => {
    for (const e of entries) {
      const existing = e.tgId ? await q.byTg(e.tgId, t) : await q.byUsername(e.username, t);
      if (existing) {
        if (e.name) await t`UPDATE participants SET full_name = ${e.name} WHERE id = ${existing.id} AND full_name = ''`;
        skipped.push(e.raw);
        continue;
      }
      await t`INSERT INTO participants (username, tg_id, full_name, created_at)
              VALUES (${e.username ?? null}, ${e.tgId ?? null}, ${e.name}, ${now()})`;
      added.push(e.raw);
    }
  });
  return { added, skipped, invalid };
}

export async function removeParticipant(id) {
  const p = await q.byId(id);
  if (!p) throw new HttpError(404, 'Учасника не знайдено');
  const changedGivers = await tx(async (t) => {
    await lockGame(t);
    let changed = [];
    const cycle = await loadCycle(t);
    if (cycle.has(id)) {
      const next = removeFromCycle(cycle, id);
      changed = await writeCycle(t, next);
      if (!next.size) await setSetting('drawn_at', '', t);
    }
    await t`DELETE FROM participants WHERE id = ${id}`;
    return changed;
  });
  await notify(changedGivers, () => TEXT.newReceiver);
}

// ───────────────────────── draw ─────────────────────────

export async function runDraw(confirm) {
  const eligible = await tx(async (t) => {
    const drawnAt = await lockGame(t);
    if (drawnAt && confirm !== REDRAW_PHRASE) {
      throw new HttpError(409, `Жеребкування вже проведено. Для повторного введи «${REDRAW_PHRASE}».`);
    }
    const people = (await q.all(t)).filter((p) => p.joined_at);
    if (people.length < 2) throw new HttpError(400, 'Потрібно щонайменше 2 учасники, які зайшли в застосунок');

    const cycle = buildCycle(people.map((p) => p.id));
    await t`DELETE FROM messages`;
    await t`DELETE FROM assignments`;
    await writeCycle(t, cycle);
    await setSetting('drawn_at', now(), t);
    return people;
  });
  // Awaited on purpose: a serverless function may be frozen as soon as it responds.
  await broadcast(eligible.map((p) => p.tg_id), TEXT.drawn);
  return eligible.length;
}

export async function insertIntoChain(id) {
  const changed = await tx(async (t) => {
    const drawnAt = await lockGame(t);
    const p = await q.byId(id, t);
    if (!p) throw new HttpError(404, 'Учасника не знайдено');
    if (!p.joined_at) throw new HttpError(400, 'Учасник ще не заходив у застосунок');
    if (!drawnAt) throw new HttpError(400, 'Жеребкування ще не проводилось');
    const cycle = await loadCycle(t);
    if (cycle.has(id)) throw new HttpError(400, 'Учасник уже в ланцюжку');
    return writeCycle(t, insertIntoCycle(cycle, id));
  });
  await notify(changed, (g) => (g === id ? TEXT.addedToChain : TEXT.newReceiver));
}

// ───────────────────────── participant actions ─────────────────────────

export async function saveProfile(p, fullName) {
  const name = clean(fullName, LIMITS.name);
  if (name.length < 2) throw new HttpError(400, "Вкажи ім'я та прізвище");
  await sql`UPDATE participants SET full_name = ${name} WHERE id = ${p.id}`;
}

export async function saveWishlist(p, text) {
  const wishlist = clean(text, LIMITS.wishlist, { multiline: true });
  if (wishlist === p.wishlist) return;
  await sql`UPDATE participants SET wishlist = ${wishlist}, wishlist_updated_at = ${now()} WHERE id = ${p.id}`;
  if (!(await isDrawn())) return;
  const pair = await q.pairByReceiver(p.id);
  if (!pair) return;
  if (p.santa_notified_at && now() - p.santa_notified_at < SANTA_NOTIFY_COOLDOWN_MS) return;
  await sql`UPDATE participants SET santa_notified_at = ${now()} WHERE id = ${p.id}`;
  await notify([pair.giver_id], () => TEXT.wishlistUpdated);
}

export async function markViewed(p) {
  await sql`UPDATE assignments SET viewed_at = COALESCE(viewed_at, ${now()}) WHERE giver_id = ${p.id}`;
}

// ───────────────────────── anonymous chat ─────────────────────────

/** role = who the current user talks to: 'recipient' (I am the Santa) or 'santa' (I am the receiver). */
async function pairFor(p, role) {
  const pair =
    role === 'recipient' ? await q.pairByGiver(p.id) : role === 'santa' ? await q.pairByReceiver(p.id) : null;
  if (!pair) throw new HttpError(404, role === 'recipient' ? 'У тебе ще немає підопічного' : 'У тебе ще немає Миколая');
  return pair;
}

export async function thread(p, role) {
  const pair = await pairFor(p, role);
  const iAmSanta = role === 'recipient';
  await sql`UPDATE messages SET read_at = ${now()}
            WHERE giver_id = ${pair.giver_id} AND receiver_id = ${pair.receiver_id}
              AND from_santa = ${iAmSanta ? 0 : 1} AND read_at IS NULL`;
  const rows = await sql`SELECT * FROM messages
                         WHERE giver_id = ${pair.giver_id} AND receiver_id = ${pair.receiver_id} ORDER BY id`;
  return rows.map((m) => ({
    id: m.id,
    mine: Boolean(m.from_santa) === iAmSanta,
    text: m.text,
    createdAt: m.created_at,
  }));
}

export async function sendMessage(p, role, text) {
  const body = clean(text, LIMITS.message, { multiline: true });
  if (!body) throw new HttpError(400, 'Порожнє повідомлення');
  const pair = await pairFor(p, role);
  const id = await q.msgInsert(pair.giver_id, pair.receiver_id, role === 'recipient' ? 1 : 0, body);
  await deliver(id);
  return thread(p, role);
}

/** Bot relays the message from its own name, so the giver stays anonymous. */
async function deliver(messageId) {
  const [m] = await sql`SELECT * FROM messages WHERE id = ${messageId}`;
  const giver = await q.byId(m.giver_id);
  const receiver = await q.byId(m.receiver_id);
  const to = m.from_santa ? receiver : giver;
  const text = m.from_santa
    ? `🎅 Повідомлення від твого Таємного Миколая:\n\n${m.text}\n\n↩️ Щоб відповісти анонімно — зроби реплай на це повідомлення або відкрий застосунок.`
    : `📨 Відповідь від підопічного (${displayName(receiver)}):\n\n${m.text}\n\n↩️ Реплай на це повідомлення — і бот передасть відповідь, не розкриваючи тебе.`;
  const sent = await send(to?.tg_id, text);
  if (sent) await sql`UPDATE messages SET tg_chat_id = ${sent.chatId}, tg_message_id = ${sent.messageId} WHERE id = ${m.id}`;
}

/**
 * Called by the bot when someone replies to a relayed message in the bot chat.
 * Returns null if the reply is not to a relayed message, false if the pair no longer exists.
 */
export async function relayReply({ fromTgId, replyToMessageId, text }) {
  const [original] = await sql`SELECT * FROM messages WHERE tg_chat_id = ${fromTgId} AND tg_message_id = ${replyToMessageId}`;
  if (!original) return null;
  const pair = await q.pairByGiver(original.giver_id);
  if (!pair || pair.receiver_id !== original.receiver_id) return false;
  const body = clean(text, LIMITS.message, { multiline: true });
  if (!body) return false;
  await sql`UPDATE messages SET read_at = COALESCE(read_at, ${now()}) WHERE id = ${original.id}`;
  const id = await q.msgInsert(
    original.giver_id,
    original.receiver_id,
    original.from_santa ? 0 : 1, // the replier is the addressee of the original
    body,
  );
  await deliver(id);
  return true;
}

// ───────────────────────── views ─────────────────────────

export async function publicState(p, { isAdmin = false, tgUser = null } = {}) {
  const [s, people] = await Promise.all([getSettings(), q.all()]);
  const drawn = Boolean(s.drawn_at);
  const base = {
    isAdmin,
    theme: s.theme,
    rules: { budget: s.budget, exchange: s.exchange, place: s.place ?? '', notes: s.notes },
    game: {
      drawn,
      drawnAt: drawn ? Number(s.drawn_at) : null,
      total: people.length,
      joined: people.filter((x) => x.joined_at).length,
      ready: people.filter((x) => statusOf(x) === 'ready').length,
    },
  };
  if (!p) return { ...base, access: 'denied', tgUsername: tgUser?.username ?? null };

  const state = {
    ...base,
    access: 'ok',
    me: {
      id: p.id,
      fullName: p.full_name,
      suggestedName: [p.tg_first_name, p.tg_last_name].filter(Boolean).join(' '),
      username: handleOf(p),
      wishlist: p.wishlist,
      wishlistUpdatedAt: p.wishlist_updated_at,
      status: statusOf(p),
    },
    inChain: false,
    recipient: null,
    hasSanta: false,
    unread: { fromSanta: 0, fromRecipient: 0 },
  };
  if (drawn) {
    const [pair, santaPair, [unread]] = await Promise.all([
      q.pairByGiver(p.id),
      q.pairByReceiver(p.id),
      sql`SELECT
            COUNT(*) FILTER (WHERE receiver_id = ${p.id} AND from_santa = 1) AS from_santa,
            COUNT(*) FILTER (WHERE giver_id = ${p.id} AND from_santa = 0) AS from_recipient
          FROM messages WHERE read_at IS NULL`,
    ]);
    if (pair) {
      const r = people.find((x) => x.id === pair.receiver_id);
      state.inChain = true;
      state.recipient = {
        name: displayName(r),
        username: handleOf(r),
        tgId: r.tg_id,
        wishlist: r.wishlist,
        wishlistUpdatedAt: r.wishlist_updated_at,
        viewed: Boolean(pair.viewed_at),
      };
    }
    state.hasSanta = Boolean(santaPair);
    state.unread = { fromSanta: unread.from_santa, fromRecipient: unread.from_recipient };
  }
  return state;
}

export async function adminState() {
  const [s, people, pairRows] = await Promise.all([getSettings(), q.all(), q.pairs()]);
  const cycle = new Map(pairRows.map((r) => [r.giver_id, r.receiver_id]));
  const viewed = new Map(pairRows.map((r) => [r.giver_id, r.viewed_at]));
  const byId = new Map(people.map((p) => [p.id, p]));
  const brief = (p) => ({ id: p.id, name: displayName(p), username: handleOf(p) });

  const participants = people
    .map((p) => ({
      ...brief(p),
      whitelistUsername: p.username,
      tgId: p.tg_id,
      status: statusOf(p),
      joinedAt: p.joined_at,
      inChain: cycle.has(p.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));

  const drawn = Boolean(s.drawn_at);
  return {
    settings: { budget: s.budget, exchange: s.exchange, place: s.place ?? '', notes: s.notes, theme: s.theme },
    themes: THEMES,
    redrawPhrase: REDRAW_PHRASE,
    game: {
      drawn,
      drawnAt: drawn ? Number(s.drawn_at) : null,
      chainLength: cycle.size,
      singleCycle: cycle.size ? isSingleCycle(cycle) : null,
    },
    participants,
    preflight: {
      eligible: participants.filter((p) => p.status !== 'not_joined').length,
      notJoined: participants.filter((p) => p.status === 'not_joined').map((p) => p.name),
      noWishlist: participants.filter((p) => p.status === 'no_wishlist').map((p) => p.name),
    },
    lateJoiners: drawn ? participants.filter((p) => p.status !== 'not_joined' && !p.inChain) : [],
    pairs: chainOrder(cycle).map((g) => ({
      giver: brief(byId.get(g)),
      receiver: brief(byId.get(cycle.get(g))),
      viewedAt: viewed.get(g) ?? null,
    })),
  };
}

export async function updateSettings(body) {
  for (const key of ['budget', 'exchange', 'place', 'notes']) {
    if (typeof body[key] === 'string') await setSetting(key, clean(body[key], LIMITS.setting, { multiline: key === 'notes' }));
  }
  if (body.theme !== undefined) {
    if (!THEMES.includes(body.theme)) throw new HttpError(400, 'Невідома тема');
    await setSetting('theme', body.theme);
  }
}

/** Bot reminder to everyone who joined but still has an empty wishlist. */
export async function remindNoWishlist() {
  const targets = (await q.all()).filter((p) => p.tg_id && statusOf(p) === 'no_wishlist');
  let sent = 0;
  for (const p of targets) if (await send(p.tg_id, TEXT.remindWishlist)) sent++;
  return { total: targets.length, sent };
}

export async function pairsCsv() {
  const { pairs } = await adminState();
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Хто дарує', 'Username', 'Кому дарує', 'Username', 'Переглянув']];
  for (const p of pairs) {
    rows.push([
      p.giver.name,
      p.giver.username ? `@${p.giver.username}` : '',
      p.receiver.name,
      p.receiver.username ? `@${p.receiver.username}` : '',
      p.viewedAt ? new Date(p.viewedAt).toISOString() : 'ні',
    ]);
  }
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/** DEV_MODE only: lets you open the app in a browser "as" any participant. */
export async function devUsers() {
  return (await q.all()).map((p) => ({
    id: p.tg_id ?? 900000 + p.id,
    username: handleOf(p),
    name: displayName(p),
    status: statusOf(p),
  }));
}
