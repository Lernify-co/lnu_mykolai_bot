// Fills the local database with fictional demo participants (DEV ONLY).
//   npm run seed            — add demo people (keeps existing)
//   npm run seed -- --reset — wipe everything first
// Never run it against the production database: it adds fake people to the game.
import { sql, now, setSetting, ensureSchema } from '../server/db.js';
import { config } from '../server/config.js';

if (!config.devMode) {
  console.error('Seed only runs in DEV_MODE (no BOT_TOKEN, or DEV_MODE=1). It would add fake people to the real game.');
  process.exit(1);
}

const reset = process.argv.includes('--reset');

// [tgId or null (not joined yet), username, full name, wishlist]
const PEOPLE = [
  [1001, 'olena_koval', 'Олена Коваль', '- Книжка Сергія Жадана (будь-яка, якої в мене ще немає 📚)\n- Свічка з ароматом кориці 🕯️\n- Теплі рукавички, розмір S\n- Наліпки для ноутбука'],
  [1002, 'taras_lysenko', 'Тарас Лисенко', 'Люблю чай 🍵 — особливо зелений або трав\'яний\n- Шкарпетки з новорічним принтом (43 розмір)\n- Настільна гра або доповнення до «Каркасона»\n- Щось для походів: ліхтарик, фляга\nОсь така термокружка 😍 https://example.com/termokruzhka'],
  [1003, 'sofia_bond', 'Софія Бондаренко', '- Плівковий фотоапарат-мильниця або плівка до нього 📷\n- Скетчбук А5\n- Шоколад з горіхами'],
  [1004, 'max_shevchuk', 'Максим Шевчук', '- Пазл на 1000 елементів\n- Кава в зернах ☕\n- Щось смішне на стіл'],
  [1005, 'daryna_tk', 'Дарина Ткаченко', ''],
  [1006, 'ivan_kravchuk', 'Іван Кравчук', '- Книга з історії Львова\n- Шарф (не колючий!)'],
  [1007, 'marta_oliynyk', 'Марта Олійник', '- Набір для вишивки 🧵\n- Квітка в горщику (бажано живуча 🌱)'],
  [1008, 'yulia_savchuk', 'Юлія Савчук', '- Аромадифузор\n- Блокнот у крапочку\n- Будь-що з котиками 🐈'],
  [1009, 'bohdan_rud', 'Богдан Руденко', ''],
  [1010, 'iryna_moroz', 'Ірина Мороз', '- Бальзам для губ\n- Плейлист на флешці 😄\n- Гарячий шоколад'],
  [1011, 'ostap_hn', 'Остап Гнатюк', '- Кубик Рубіка 4×4\n- Шкарпетки, багато шкарпеток 🧦'],
  [null, 'anna_pavlenko', 'Анна Павленко', ''],
  [null, 'nazar_boyko', 'Назар Бойко', ''],
  [null, 'khrystyna_lev', 'Христина Левицька', ''],
];

await ensureSchema();
if (reset) {
  await sql`DELETE FROM messages`;
  await sql`DELETE FROM assignments`;
  await sql`DELETE FROM participants`;
  await setSetting('drawn_at', '');
}

let added = 0;
for (const [tgId, username, name, wishlist] of PEOPLE) {
  const t = now();
  const rows = await sql`INSERT INTO participants
      (username, tg_id, full_name, tg_username, wishlist, wishlist_updated_at, joined_at, created_at)
    VALUES (${username}, ${tgId}, ${name}, ${tgId ? username : null}, ${wishlist},
            ${wishlist ? t : null}, ${tgId ? t : null}, ${t})
    ON CONFLICT DO NOTHING RETURNING id`;
  added += rows.length;
}
console.log(`Seeded ${added} demo participants${reset ? ' (after reset)' : ''}. Admin in DEV_MODE: tg id 1001 (Олена Коваль).`);
await sql.end();
