import { db, now, tx, getSettings, setSetting } from './db.js';
import { buildCycle, isSingleCycle, chainOrder, removeFromCycle, insertIntoCycle } from './draw.js';
import { send, broadcast } from './bot.js';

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

const sql = {
  byId: db.prepare('SELECT * FROM participants WHERE id = ?'),
  byTg: db.prepare('SELECT * FROM participants WHERE tg_id = ?'),
  byUsername: db.prepare('SELECT * FROM participants WHERE username = ?'),
  all: db.prepare('SELECT * FROM participants'),
  bind: db.prepare(`UPDATE participants
    SET tg_id = ?, tg_username = ?, tg_first_name = COALESCE(?, tg_first_name),
        tg_last_name = COALESCE(?, tg_last_name), joined_at = COALESCE(joined_at, ?)
    WHERE id = ?`),
  insert: db.prepare('INSERT INTO participants (username, tg_id, full_name, created_at) VALUES (?, ?, ?, ?)'),
  setName: db.prepare('UPDATE participants SET full_name = ? WHERE id = ?'),
  setNameIfEmpty: db.prepare("UPDATE participants SET full_name = ? WHERE id = ? AND full_name = ''"),
  setWishlist: db.prepare('UPDATE participants SET wishlist = ?, wishlist_updated_at = ? WHERE id = ?'),
  setNotified: db.prepare('UPDATE participants SET santa_notified_at = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM participants WHERE id = ?'),

  pairs: db.prepare('SELECT * FROM assignments'),
  pairByGiver: db.prepare('SELECT * FROM assignments WHERE giver_id = ?'),
  pairByReceiver: db.prepare('SELECT * FROM assignments WHERE receiver_id = ?'),
  clearPairs: db.prepare('DELETE FROM assignments'),
  insertPair: db.prepare('INSERT INTO assignments (giver_id, receiver_id, viewed_at) VALUES (?, ?, ?)'),
  markViewed: db.prepare('UPDATE assignments SET viewed_at = COALESCE(viewed_at, ?) WHERE giver_id = ?'),

  msgById: db.prepare('SELECT * FROM messages WHERE id = ?'),
  msgInsert: db.prepare(
    'INSERT INTO messages (giver_id, receiver_id, from_santa, text, created_at) VALUES (?, ?, ?, ?, ?)',
  ),
  msgThread: db.prepare('SELECT * FROM messages WHERE giver_id = ? AND receiver_id = ? ORDER BY id'),
  msgMarkRead: db.prepare(
    'UPDATE messages SET read_at = ? WHERE giver_id = ? AND receiver_id = ? AND from_santa = ? AND read_at IS NULL',
  ),
  msgMarkOneRead: db.prepare('UPDATE messages SET read_at = COALESCE(read_at, ?) WHERE id = ?'),
  msgSetTg: db.prepare('UPDATE messages SET tg_chat_id = ?, tg_message_id = ? WHERE id = ?'),
  msgByTg: db.prepare('SELECT * FROM messages WHERE tg_chat_id = ? AND tg_message_id = ?'),
  msgUnreadFromSanta: db.prepare(
    'SELECT COUNT(*) AS n FROM messages WHERE receiver_id = ? AND from_santa = 1 AND read_at IS NULL',
  ),
  msgUnreadFromReceiver: db.prepare(
    'SELECT COUNT(*) AS n FROM messages WHERE giver_id = ? AND from_santa = 0 AND read_at IS NULL',
  ),
  msgClear: db.prepare('DELETE FROM messages'),
  msgPruneOrphans: db.prepare(`DELETE FROM messages WHERE NOT EXISTS (
    SELECT 1 FROM assignments a WHERE a.giver_id = messages.giver_id AND a.receiver_id = messages.receiver_id)`),
};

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

function loadCycle() {
  return new Map(sql.pairs.all().map((r) => [r.giver_id, r.receiver_id]));
}

/** Replace all assignments with `cycle`, keeping "viewed" for pairs that did not change. */
function writeCycle(cycle) {
  if (cycle.size && !isSingleCycle(cycle)) throw new Error('Refusing to save: assignments are not a single cycle');
  const old = new Map(sql.pairs.all().map((r) => [r.giver_id, r]));
  tx(() => {
    sql.clearPairs.run();
    for (const [giver, receiver] of cycle) {
      const prev = old.get(giver);
      sql.insertPair.run(giver, receiver, prev && prev.receiver_id === receiver ? prev.viewed_at : null);
    }
    sql.msgPruneOrphans.run();
  });
  return [...cycle].filter(([g, r]) => old.get(g)?.receiver_id !== r).map(([g]) => g); // givers with a new receiver
}

const isDrawn = () => Boolean(getSettings().drawn_at);
export const refresh = (p) => (p ? sql.byId.get(p.id) : null);

// ───────────────────────── auth / whitelist ─────────────────────────

/**
 * Find the whitelisted participant for a Telegram user and bind their immutable ID.
 * 1) by Telegram ID (already bound, or whitelisted by ID);
 * 2) by @username, only if that entry is not bound to someone else yet.
 */
export function login(tgUser) {
  let p = sql.byTg.get(tgUser.id);
  if (!p && tgUser.username) {
    const entry = sql.byUsername.get(tgUser.username);
    if (entry && entry.tg_id == null) p = entry;
  }
  if (!p) return null;
  sql.bind.run(tgUser.id, tgUser.username ?? null, tgUser.first_name ?? null, tgUser.last_name ?? null, now(), p.id);
  return sql.byId.get(p.id);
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

export function addToWhitelist(text) {
  const { entries, invalid } = parseWhitelist(text);
  const added = [];
  const skipped = [];
  tx(() => {
    for (const e of entries) {
      const existing = e.tgId ? sql.byTg.get(e.tgId) : sql.byUsername.get(e.username);
      if (existing) {
        if (e.name) sql.setNameIfEmpty.run(e.name, existing.id);
        skipped.push(e.raw);
        continue;
      }
      sql.insert.run(e.username ?? null, e.tgId ?? null, e.name, now());
      added.push(e.raw);
    }
  });
  return { added, skipped, invalid };
}

export function removeParticipant(id) {
  const p = sql.byId.get(id);
  if (!p) throw new HttpError(404, 'Учасника не знайдено');
  let changedGivers = [];
  tx(() => {
    const cycle = loadCycle();
    if (cycle.has(id)) {
      const next = removeFromCycle(cycle, id);
      changedGivers = writeCycle(next);
      if (!next.size) setSetting('drawn_at', '');
    }
    sql.remove.run(id);
  });
  for (const g of changedGivers) send(sql.byId.get(g)?.tg_id, TEXT.newReceiver);
}

// ───────────────────────── draw ─────────────────────────

export function runDraw(confirm) {
  if (isDrawn() && confirm !== REDRAW_PHRASE) {
    throw new HttpError(409, `Жеребкування вже проведено. Для повторного введи «${REDRAW_PHRASE}».`);
  }
  const eligible = sql.all.all().filter((p) => p.joined_at);
  if (eligible.length < 2) throw new HttpError(400, 'Потрібно щонайменше 2 учасники, які зайшли в застосунок');

  const cycle = buildCycle(eligible.map((p) => p.id));
  tx(() => {
    sql.msgClear.run();
    sql.clearPairs.run();
    writeCycle(cycle);
    setSetting('drawn_at', now());
  });
  broadcast(eligible.map((p) => p.tg_id), TEXT.drawn);
  return cycle.size;
}

export function insertIntoChain(id) {
  const p = sql.byId.get(id);
  if (!p) throw new HttpError(404, 'Учасника не знайдено');
  if (!p.joined_at) throw new HttpError(400, 'Учасник ще не заходив у застосунок');
  if (!isDrawn()) throw new HttpError(400, 'Жеребкування ще не проводилось');
  const cycle = loadCycle();
  if (cycle.has(id)) throw new HttpError(400, 'Учасник уже в ланцюжку');
  const changed = writeCycle(insertIntoCycle(cycle, id));
  for (const g of changed) send(sql.byId.get(g)?.tg_id, g === id ? TEXT.addedToChain : TEXT.newReceiver);
}

// ───────────────────────── participant actions ─────────────────────────

export function saveProfile(p, fullName) {
  const name = clean(fullName, LIMITS.name);
  if (name.length < 2) throw new HttpError(400, "Вкажи ім'я та прізвище");
  sql.setName.run(name, p.id);
}

export function saveWishlist(p, text) {
  const wishlist = clean(text, LIMITS.wishlist, { multiline: true });
  if (wishlist === p.wishlist) return;
  sql.setWishlist.run(wishlist, now(), p.id);
  if (!isDrawn()) return;
  const pair = sql.pairByReceiver.get(p.id);
  if (!pair) return;
  if (p.santa_notified_at && now() - p.santa_notified_at < SANTA_NOTIFY_COOLDOWN_MS) return;
  sql.setNotified.run(now(), p.id);
  send(sql.byId.get(pair.giver_id)?.tg_id, TEXT.wishlistUpdated);
}

export function markViewed(p) {
  sql.markViewed.run(now(), p.id);
}

// ───────────────────────── anonymous chat ─────────────────────────

/** role = who the current user talks to: 'recipient' (I am the Santa) or 'santa' (I am the receiver). */
function pairFor(p, role) {
  const pair =
    role === 'recipient' ? sql.pairByGiver.get(p.id) : role === 'santa' ? sql.pairByReceiver.get(p.id) : null;
  if (!pair) throw new HttpError(404, role === 'recipient' ? 'У тебе ще немає підопічного' : 'У тебе ще немає Миколая');
  return pair;
}

export function thread(p, role) {
  const pair = pairFor(p, role);
  const iAmSanta = role === 'recipient';
  sql.msgMarkRead.run(now(), pair.giver_id, pair.receiver_id, iAmSanta ? 0 : 1);
  return sql.msgThread.all(pair.giver_id, pair.receiver_id).map((m) => ({
    id: m.id,
    mine: Boolean(m.from_santa) === iAmSanta,
    text: m.text,
    createdAt: m.created_at,
  }));
}

export async function sendMessage(p, role, text) {
  const body = clean(text, LIMITS.message, { multiline: true });
  if (!body) throw new HttpError(400, 'Порожнє повідомлення');
  const pair = pairFor(p, role);
  const { lastInsertRowid } = sql.msgInsert.run(pair.giver_id, pair.receiver_id, role === 'recipient' ? 1 : 0, body, now());
  await deliver(Number(lastInsertRowid));
  return thread(p, role);
}

/** Bot relays the message from its own name, so the giver stays anonymous. */
async function deliver(messageId) {
  const m = sql.msgById.get(messageId);
  const giver = sql.byId.get(m.giver_id);
  const receiver = sql.byId.get(m.receiver_id);
  const to = m.from_santa ? receiver : giver;
  const text = m.from_santa
    ? `🎅 Повідомлення від твого Таємного Миколая:\n\n${m.text}\n\n↩️ Щоб відповісти анонімно — зроби реплай на це повідомлення або відкрий застосунок.`
    : `📨 Відповідь від підопічного (${displayName(receiver)}):\n\n${m.text}\n\n↩️ Реплай на це повідомлення — і бот передасть відповідь, не розкриваючи тебе.`;
  const sent = await send(to?.tg_id, text);
  if (sent) sql.msgSetTg.run(sent.chatId, sent.messageId, m.id);
}

/**
 * Called by the bot when someone replies to a relayed message in the bot chat.
 * Returns null if the reply is not to a relayed message, false if the pair no longer exists.
 */
export async function relayReply({ fromTgId, replyToMessageId, text }) {
  const original = sql.msgByTg.get(fromTgId, replyToMessageId);
  if (!original) return null;
  const pair = sql.pairByGiver.get(original.giver_id);
  if (!pair || pair.receiver_id !== original.receiver_id) return false;
  const body = clean(text, LIMITS.message, { multiline: true });
  if (!body) return false;
  sql.msgMarkOneRead.run(now(), original.id);
  const { lastInsertRowid } = sql.msgInsert.run(
    original.giver_id,
    original.receiver_id,
    original.from_santa ? 0 : 1, // the replier is the addressee of the original
    body,
    now(),
  );
  await deliver(Number(lastInsertRowid));
  return true;
}

// ───────────────────────── views ─────────────────────────

export function publicState(p, { isAdmin = false, tgUser = null } = {}) {
  const s = getSettings();
  const people = sql.all.all();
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
    const pair = sql.pairByGiver.get(p.id);
    if (pair) {
      const r = sql.byId.get(pair.receiver_id);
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
    state.hasSanta = Boolean(sql.pairByReceiver.get(p.id));
    state.unread = {
      fromSanta: sql.msgUnreadFromSanta.get(p.id).n,
      fromRecipient: sql.msgUnreadFromReceiver.get(p.id).n,
    };
  }
  return state;
}

export function adminState() {
  const s = getSettings();
  const people = sql.all.all();
  const cycle = loadCycle();
  const viewed = new Map(sql.pairs.all().map((r) => [r.giver_id, r.viewed_at]));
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

export function updateSettings(body) {
  for (const key of ['budget', 'exchange', 'place', 'notes']) {
    if (typeof body[key] === 'string') setSetting(key, clean(body[key], LIMITS.setting, { multiline: key === 'notes' }));
  }
  if (body.theme !== undefined) {
    if (!THEMES.includes(body.theme)) throw new HttpError(400, 'Невідома тема');
    setSetting('theme', body.theme);
  }
}

/** Bot reminder to everyone who joined but still has an empty wishlist. */
export async function remindNoWishlist() {
  const targets = sql.all.all().filter((p) => p.tg_id && statusOf(p) === 'no_wishlist');
  let sent = 0;
  for (const p of targets) if (await send(p.tg_id, TEXT.remindWishlist)) sent++;
  return { total: targets.length, sent };
}

export function pairsCsv() {
  const { pairs } = adminState();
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
export function devUsers() {
  return sql.all.all().map((p) => ({
    id: p.tg_id ?? 900000 + p.id,
    username: handleOf(p),
    name: displayName(p),
    status: statusOf(p),
  }));
}
