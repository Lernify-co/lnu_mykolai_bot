import { config } from './config.js';

/**
 * Tiny Telegram Bot API client (no dependencies). Updates arrive by webhook (POST /api/telegram).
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

/** Sequential send, ~20 msg/s, well under Telegram's 30 msg/s limit. */
export async function broadcast(chatIds, text) {
  for (const id of chatIds) {
    await send(id, text);
    await sleep(50);
  }
}

/**
 * Points Telegram at our webhook and sets the chat menu button. Run once after each
 * deploy that changes WEBAPP_URL: `npm run webhook`.
 */
export async function setupWebhook() {
  if (!botEnabled) throw new Error('BOT_TOKEN не задано');
  if (!config.webAppUrl.startsWith('https://')) throw new Error('WEBAPP_URL має бути публічною HTTPS-адресою');
  const me = await call('getMe');
  const url = `${config.webAppUrl}/api/telegram`;
  await call('setWebhook', {
    url,
    secret_token: config.webhookSecret,
    allowed_updates: ['message'],
    max_connections: 10,
  });
  await call('setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Миколай', web_app: { url: config.webAppUrl } },
  });
  return { bot: me.username, url, info: await call('getWebhookInfo') };
}

/** Handles one update that Telegram POSTed to /api/telegram. */
export async function handleUpdate(update, { onReply }) {
  await handleMessage(update?.message, onReply);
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
