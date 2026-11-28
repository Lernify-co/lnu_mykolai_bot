import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';

mkdirSync(dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 3000;

  -- One row per whitelisted person. The whitelist entry is created by the admin
  -- (by @username or Telegram ID); tg_id is bound on first login and never changes,
  -- so a later username change in Telegram does not lock the person out.
  CREATE TABLE IF NOT EXISTS participants (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    username            TEXT UNIQUE COLLATE NOCASE,  -- whitelist username, without @
    tg_id               INTEGER UNIQUE,
    full_name           TEXT NOT NULL DEFAULT '',    -- "Ім'я Прізвище" (registry or entered)
    tg_username         TEXT,                        -- current @username, refreshed on every login
    tg_first_name       TEXT,
    tg_last_name        TEXT,
    wishlist            TEXT NOT NULL DEFAULT '',
    wishlist_updated_at INTEGER,
    santa_notified_at   INTEGER,
    joined_at           INTEGER,                     -- first time the app was opened
    created_at          INTEGER NOT NULL
  );

  -- Result of the draw: exactly one Hamiltonian cycle (see server/draw.js).
  CREATE TABLE IF NOT EXISTS assignments (
    giver_id    INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
    receiver_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
    viewed_at   INTEGER
  );

  -- Anonymous chat between a giver ("Миколай") and their receiver.
  CREATE TABLE IF NOT EXISTS messages (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    giver_id      INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    receiver_id   INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    from_santa    INTEGER NOT NULL,   -- 1: giver -> receiver, 0: receiver -> giver
    text          TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    read_at       INTEGER,
    tg_chat_id    INTEGER,            -- where the bot delivered it (for reply relaying)
    tg_message_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS messages_pair ON messages(giver_id, receiver_id);
  CREATE INDEX IF NOT EXISTS messages_tg ON messages(tg_chat_id, tg_message_id);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const DEFAULT_SETTINGS = {
  budget: 'до 400 грн',
  exchange: '6 грудня, 18:00',
  place: 'Збори Студуряду',
  notes: '',
  theme: 'pine-vintage',
  drawn_at: '',
};

const insertDefault = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) insertDefault.run(key, value);

const selectSettings = db.prepare('SELECT key, value FROM settings');
const upsertSetting = db.prepare(
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
);

export const now = () => Date.now();

export function getSettings() {
  return Object.fromEntries(selectSettings.all().map((r) => [r.key, r.value]));
}

export function setSetting(key, value) {
  upsertSetting.run(key, String(value ?? ''));
}

let depth = 0;
/** Run fn inside a transaction (nested calls join the outer one). */
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}
