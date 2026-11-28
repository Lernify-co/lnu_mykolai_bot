// Fills the local database with fictional demo participants (DEV ONLY).
//   npm run seed            — add demo people (keeps existing)
//   npm run seed -- --reset — wipe everything first
// Delete the data/ folder before going to production.
import { db, now, setSetting } from '../server/db.js';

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

if (reset) {
  db.exec('DELETE FROM messages; DELETE FROM assignments; DELETE FROM participants;');
  setSetting('drawn_at', '');
}

const insert = db.prepare(`INSERT OR IGNORE INTO participants
  (username, tg_id, full_name, tg_username, wishlist, wishlist_updated_at, joined_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

let added = 0;
for (const [tgId, username, name, wishlist] of PEOPLE) {
  const t = now();
  added += insert.run(username, tgId, name, tgId ? username : null, wishlist, wishlist ? t : null, tgId ? t : null, t).changes;
}
console.log(`Seeded ${added} demo participants${reset ? ' (after reset)' : ''}. Admin in DEV_MODE: tg id 1001 (Олена Коваль).`);
