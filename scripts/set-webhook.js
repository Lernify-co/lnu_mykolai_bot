// Points the Telegram bot at <WEBAPP_URL>/api/telegram and sets the "Миколай" menu button.
// Run once after deploying (and whenever WEBAPP_URL changes):
//   npm run webhook
// Uses BOT_TOKEN and WEBAPP_URL from .env (or the environment).
import { setupWebhook } from '../server/bot.js';

try {
  const { bot, url, info } = await setupWebhook();
  console.log(`✅ @${bot} → ${url}`);
  if (info.last_error_message) console.log(`   Остання помилка Telegram: ${info.last_error_message}`);
  console.log(`   Оновлень у черзі: ${info.pending_update_count}`);
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}
