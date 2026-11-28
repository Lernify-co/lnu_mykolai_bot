import { config } from './config.js';

/**
 * Tiny Telegram Bot API client (no dependencies, long polling).
 * Without BOT_TOKEN every outgoing message is printed to the console instead,
 * so the whole app works locally before the bot exists.
 */

export const botEnabled = Boolean(config.botToken);
const API = `https://api.telegram.org/bot${config.botToken}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, params = {}) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

function openAppKeyboard(text = '🎁 Відкрити Таємного Миколая') {
  if (!config.webAppUrl.startsWith('https://')) return undefined;
  return { inline_keyboard: [[{ text, web_app: { url: config.webAppUrl } }]] };
}

/** Send a plain-text message. Returns { chatId, messageId } or null. Never throws. */
export async function send(chatId, text, { button = true } = {}) {
  if (!chatId) return null;
  if (!botEnabled) {
    console.log(`[bot:stub] → ${chatId}: ${text.replace(/\n+/g, ' ⏎ ')}`);
    return null;
  }
  try {
    const msg = await call('sendMessage', {
      chat_id: chatId,
      text,
      reply_markup: button ? openAppKeyboard() : undefined,
      link_preview_options: { is_disabled: true },
    });
    return { chatId: msg.chat.id, messageId: msg.message_id };
  } catch (err) {
    // Typical reason: the user never pressed /start in the bot.
    console.warn(`[bot] send to ${chatId} failed: ${err.message}`);
    return null;
  }
}

/** Sequential send, ~20 msg/s — well under Telegram's 30 msg/s limit. */
export async function broadcast(chatIds, text) {
  for (const id of chatIds) {
    await send(id, text);
    await sleep(50);
  }
}

export function startBot({ onReply }) {
  if (!botEnabled) {
    console.log('[bot] BOT_TOKEN не задано — бот вимкнений, сповіщення виводяться в консоль.');
    return;
  }
  (async () => {
    const me = await call('getMe');
    console.log(`[bot] @${me.username} запущено (long polling)`);
    await call('deleteWebhook', { drop_pending_updates: false });
    if (openAppKeyboard()) {
      await call('setChatMenuButton', {
        menu_button: { type: 'web_app', text: 'Миколай', web_app: { url: config.webAppUrl } },
      }).catch((e) => console.warn('[bot] setChatMenuButton:', e.message));
    } else {
      console.warn('[bot] WEBAPP_URL не задано або не HTTPS — кнопка відкриття Mini App не показуватиметься.');
    }

    let offset = 0;
    for (;;) {
      try {
        const updates = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
        for (const u of updates) {
          offset = u.update_id + 1;
          await handleMessage(u.message, onReply).catch((e) => console.warn('[bot] handler error:', e.message));
        }
      } catch (err) {
        console.warn('[bot] polling error:', err.message);
        await sleep(3000);
      }
    }
  })().catch((err) => console.error('[bot] failed to start:', err.message));
}

async function handleMessage(msg, onReply) {
  if (!msg || msg.chat.type !== 'private' || !msg.text) return;

  if (msg.reply_to_message) {
    const relayed = await onReply({
      fromTgId: msg.from.id,
      replyToMessageId: msg.reply_to_message.message_id,
      text: msg.text,
    });
    if (relayed !== null) {
      await send(msg.chat.id, relayed ? '✅ Передано анонімно.' : '⚠️ Ця розмова вже неактуальна.', { button: false });
      return;
    }
  }

  if (msg.text.startsWith('/start')) {
    await send(
      msg.chat.id,
      '🎄 Привіт! Це «Таємний Миколай» Студентського уряду.\n\nВідкрий застосунок, заповни вішліст і чекай на жеребкування — бот повідомить, коли воно відбудеться.',
    );
    return;
  }

  await send(msg.chat.id, 'Щоб відповісти на анонімне повідомлення, зроби реплай на нього. Усе інше — у застосунку 👇');
}
