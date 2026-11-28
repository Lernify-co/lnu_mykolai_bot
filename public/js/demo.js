/*
 * In-browser demo backend (no server): open index.html?demo=pre|post|new|denied.
 * Same interface as window.Api so the whole UI can be clicked through and themed
 * without a bot token. All names are fictional.
 */
(function () {
  const H = 3600e3;
  const PEOPLE = [
    ['olena_koval', 'Олена Коваль', '- Книжка Сергія Жадана (будь-яка, якої в мене ще немає 📚)\n- Свічка з ароматом кориці 🕯️\n- Теплі рукавички, розмір S\n- Наліпки для ноутбука'],
    ['taras_lysenko', 'Тарас Лисенко', 'Люблю чай 🍵 — особливо зелений або трав\'яний\n- Шкарпетки з новорічним принтом (43 розмір)\n- Настільна гра або доповнення до «Каркасона»\n- Щось для походів: ліхтарик, фляга\nОсь така термокружка 😍 https://example.com/termokruzhka'],
    ['sofia_bond', 'Софія Бондаренко', '- Плівка для фотоапарата 📷\n- Скетчбук А5\n- Шоколад з горіхами'],
    ['max_shevchuk', 'Максим Шевчук', '- Пазл на 1000 елементів\n- Кава в зернах ☕'],
    ['daryna_tk', 'Дарина Ткаченко', ''],
    ['ivan_kravchuk', 'Іван Кравчук', '- Книга з історії Львова\n- Шарф (не колючий!)'],
    ['marta_oliynyk', 'Марта Олійник', '- Набір для вишивки 🧵\n- Квітка в горщику 🌱'],
    ['yulia_savchuk', 'Юлія Савчук', '- Аромадифузор\n- Будь-що з котиками 🐈'],
    ['bohdan_rud', 'Богдан Руденко', ''],
    ['iryna_moroz', 'Ірина Мороз', '- Бальзам для губ\n- Гарячий шоколад'],
    ['ostap_hn', 'Остап Гнатюк', '- Кубик Рубіка 4×4\n- Шкарпетки, багато шкарпеток 🧦'],
    ['anna_pavlenko', 'Анна Павленко', '- Чашка з ведмедиком\n- Пряники 🍪'],
    ['nazar_boyko', 'Назар Бойко', '- Навушники-вкладиші (недорогі)\n- Кава'],
    ['khrystyna_lev', 'Христина Левицька', ''],
    ['roman_hrytsak', 'Роман Грицак', ''],
    ['viktoria_sh', 'Вікторія Шульга', ''],
  ];
  const NOT_JOINED = new Set(['khrystyna_lev', 'roman_hrytsak', 'viktoria_sh']);
  const THEMES = ['frost', 'night', 'gingerbread', 'pine', 'pine-forest', 'pine-snow', 'pine-night', 'pine-vintage', 'pine-vyshyvanka', 'pine-gold'];
  const PHRASE = 'ПЕРЕЗАПУСТИТИ';
  const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function create(preset) {
    const t0 = Date.now();
    const params = new URLSearchParams(location.search);
    const db = {
      people: PEOPLE.map(([username, name, wishlist], i) => ({
        id: i + 1,
        username,
        name,
        wishlist,
        joined: !NOT_JOINED.has(username),
        updatedAt: wishlist ? t0 - (i + 2) * 5 * H : null,
      })),
      settings: { budget: 'до 400 грн', exchange: '6 грудня, 18:00', place: 'ауд. 112', notes: 'Підпиши подарунок іменем отримувача 🎀', theme: 'pine-vintage' },
      drawnAt: null,
      cycle: new Map(),
      viewed: new Set(),
      messages: [],
      denied: preset === 'denied',
    };
    const me = db.people[0];
    // ?stress=1 — worst-case content for layout QA 
    const stress = params.has('stress');
    if (stress) {
      Object.assign(db.people[0], { username: 'oleksandra_viktoria_koval_shevch', name: 'Олександра-Вікторія Коваль-Шевченко' });
      Object.assign(db.people[1], {
        username: 'maksymilian_lysenko_zadorozhnyi1',
        name: 'Максиміліан Костянтинович Лисенко-Задорожний',
        wishlist: 'Найбільше хочу щось тепле й корисне на зиму, бо в гуртожитку холодно 🥶\n- Плед (бажано великий, 200×220, сірий або оливковий)\n- Термокружка, яка справді тримає тепло: https://example.com/catalog/kitchen/thermo-mugs/stainless-steel-vacuum-insulated-travel-mug-500ml?color=olive&ref=wishlist\n- Книжка «Сто років самотності» Ґабріеля Ґарсії Маркеса в паперовій палітурці\n1. Шкарпетки 43 розмір\n2. Ще шкарпетки 😄',
      });
      db.people[2].name = 'Анастасія-Марія Бондаренко-Вишневецька';
      Object.assign(db.settings, {
        budget: 'до 400 грн (можна трохи більше, якщо дуже хочеться)',
        exchange: '6 грудня о 18:30',
        place: 'актова зала головного корпусу (вул. Університетська, 1)',
        notes: 'Підпиши подарунок іменем отримувача та не забудь приклеїти записку з побажанням — без підпису ми не знайдемо, кому він 🎀',
      });
    }
    const suggestedName = me.name;
    if (preset === 'new') {
      me.name = '';
      me.wishlist = '';
      me.updatedAt = null;
    }

    if (preset === 'post') {
      // Fixed demo chain: Олена → Тарас → … → Олена (one cycle).
      const order = db.people.filter((p) => p.joined).map((p) => p.id);
      order.forEach((id, i) => db.cycle.set(id, order[(i + 1) % order.length]));
      db.drawnAt = t0 - 26 * H;
      order.slice(1, 9).forEach((id) => db.viewed.add(id));
      if (params.get('screen') && params.get('screen') !== 'reveal') db.viewed.add(me.id);
      const santaOfMe = order[order.length - 1];
      db.messages.push(
        { id: 1, giver: me.id, receiver: 2, fromSanta: true, text: 'Привіт! Ти писав про чай — який більше любиш: зелений чи трав\'яний? 🎅', at: t0 - 20 * H, read: true },
        { id: 2, giver: me.id, receiver: 2, fromSanta: false, text: stress ? 'Зелений, особливо з жасмином 🍵 А ще ось посилання на мій улюблений: https://example.com/tea/green-jasmine-dragon-pearls-premium-loose-leaf-100g — дякуюююююююююююююююююююю, Миколаю!' : 'Зелений, особливо з жасмином 🍵 Дякую, Миколаю!', at: t0 - 18 * H, read: false },
        { id: 3, giver: santaOfMe, receiver: me.id, fromSanta: true, text: 'Привіт! Підкажи, будь ласка, улюблений колір — для рукавичок 🧤', at: t0 - 3 * H, read: false },
      );
    }

    const byId = (id) => db.people.find((p) => p.id === id);
    const status = (p) => (!p.joined ? 'not_joined' : p.wishlist.trim() ? 'ready' : 'no_wishlist');
    const pairOf = (role) => {
      if (role === 'recipient' && db.cycle.has(me.id)) return [me.id, db.cycle.get(me.id)];
      if (role === 'santa') for (const [g, r] of db.cycle) if (r === me.id) return [g, r];
      throw new Error('Пару не знайдено');
    };

    function state() {
      const base = {
        isAdmin: true,
        theme: db.settings.theme,
        rules: { budget: db.settings.budget, exchange: db.settings.exchange, place: db.settings.place, notes: db.settings.notes },
        game: {
          drawn: Boolean(db.drawnAt),
          drawnAt: db.drawnAt,
          total: db.people.length,
          joined: db.people.filter((p) => p.joined).length,
          ready: db.people.filter((p) => status(p) === 'ready').length,
        },
      };
      if (db.denied) return { ...base, isAdmin: false, access: 'denied', tgUsername: 'random_student' };
      const out = {
        ...base,
        access: 'ok',
        me: { id: me.id, fullName: me.name, suggestedName, username: me.username, wishlist: me.wishlist, wishlistUpdatedAt: me.updatedAt, status: status(me) },
        inChain: db.cycle.has(me.id),
        recipient: null,
        hasSanta: [...db.cycle.values()].includes(me.id),
        unread: { fromSanta: 0, fromRecipient: 0 },
      };
      if (out.inChain) {
        const r = byId(db.cycle.get(me.id));
        out.recipient = { name: r.name, username: r.username, tgId: 1000 + r.id, wishlist: r.wishlist, wishlistUpdatedAt: r.updatedAt, viewed: db.viewed.has(me.id) };
        out.unread.fromRecipient = db.messages.filter((m) => m.giver === me.id && !m.fromSanta && !m.read).length;
        out.unread.fromSanta = db.messages.filter((m) => m.receiver === me.id && m.fromSanta && !m.read).length;
      }
      return clone(out);
    }

    function thread(role) {
      const [g, r] = pairOf(role);
      const iAmSanta = role === 'recipient';
      return db.messages
        .filter((m) => m.giver === g && m.receiver === r)
        .map((m) => {
          if (m.fromSanta !== iAmSanta) m.read = true;
          return { id: m.id, mine: m.fromSanta === iAmSanta, text: m.text, createdAt: m.at };
        });
    }

    function adminState() {
      const brief = (p) => ({ id: p.id, name: p.name || '@' + p.username, username: p.username });
      const participants = db.people
        .map((p) => ({ ...brief(p), whitelistUsername: p.username, tgId: p.joined ? 1000 + p.id : null, status: status(p), joinedAt: p.joined ? t0 - 40 * H : null, inChain: db.cycle.has(p.id) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'uk'));
      const order = [];
      if (db.cycle.size) {
        const start = db.cycle.keys().next().value;
        let cur = start;
        do { order.push(cur); cur = db.cycle.get(cur); } while (cur !== start && order.length <= db.cycle.size);
      }
      return clone({
        settings: { ...db.settings },
        themes: THEMES,
        redrawPhrase: PHRASE,
        game: { drawn: Boolean(db.drawnAt), drawnAt: db.drawnAt, chainLength: db.cycle.size, singleCycle: db.cycle.size ? order.length === db.cycle.size : null },
        participants,
        preflight: {
          eligible: participants.filter((p) => p.status !== 'not_joined').length,
          notJoined: participants.filter((p) => p.status === 'not_joined').map((p) => p.name),
          noWishlist: participants.filter((p) => p.status === 'no_wishlist').map((p) => p.name),
        },
        lateJoiners: db.drawnAt ? participants.filter((p) => p.status !== 'not_joined' && !p.inChain) : [],
        pairs: order.map((g) => ({ giver: brief(byId(g)), receiver: brief(byId(db.cycle.get(g))), viewedAt: db.viewed.has(g) ? t0 - 10 * H : null })),
      });
    }

    function shuffle(a) {
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }

    return {
      isDemo: true,
      me: async () => (await wait(), state()),
      saveProfile: async (fullName) => {
        await wait();
        if (String(fullName).trim().length < 2) throw new Error("Вкажи ім'я та прізвище");
        me.name = String(fullName).trim();
        return state();
      },
      saveWishlist: async (text) => {
        await wait(400);
        me.wishlist = String(text).trim();
        me.updatedAt = Date.now();
        return state();
      },
      markViewed: async () => (db.viewed.add(me.id), { ok: true }),
      thread: async (role) => (await wait(150), { messages: thread(role) }),
      sendMessage: async (role, text) => {
        await wait(300);
        const [g, r] = pairOf(role);
        db.messages.push({ id: db.messages.length + 1, giver: g, receiver: r, fromSanta: role === 'recipient', text, at: Date.now(), read: false });
        return { messages: thread(role) };
      },
      admin: {
        state: async () => (await wait(), adminState()),
        addWhitelist: async (text) => {
          await wait();
          const added = [];
          const invalid = [];
          for (const item of String(text).split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
            const m = item.match(/^@?([A-Za-z][A-Za-z0-9_]{2,31})(?:\s+(.+))?$/);
            if (!m) { invalid.push(item); continue; }
            if (db.people.some((p) => p.username.toLowerCase() === m[1].toLowerCase())) continue;
            db.people.push({ id: db.people.length + 1, username: m[1], name: m[2] || '', wishlist: '', joined: false, updatedAt: null });
            added.push(item);
          }
          return { result: { added, skipped: [], invalid }, state: adminState() };
        },
        remove: async (id) => {
          await wait();
          if (db.cycle.has(id)) {
            const receiver = db.cycle.get(id);
            const giver = [...db.cycle].find(([, r]) => r === id)[0];
            db.cycle.delete(id);
            if (giver === receiver) db.cycle.clear();
            else { db.cycle.set(giver, receiver); db.viewed.delete(giver); }
          }
          db.people = db.people.filter((p) => p.id !== id);
          return adminState();
        },
        draw: async (confirm) => {
          await wait(600);
          if (db.drawnAt && confirm !== PHRASE) throw new Error(`Для повторного жеребкування введи «${PHRASE}»`);
          const ids = shuffle(db.people.filter((p) => p.joined).map((p) => p.id));
          if (ids.length < 2) throw new Error('Потрібно щонайменше 2 учасники');
          db.cycle = new Map(ids.map((id, i) => [id, ids[(i + 1) % ids.length]]));
          db.viewed.clear();
          db.messages = [];
          db.drawnAt = Date.now();
          return adminState();
        },
        insert: async (id) => {
          await wait();
          const givers = [...db.cycle.keys()];
          const g = givers[Math.floor(Math.random() * givers.length)];
          db.cycle.set(id, db.cycle.get(g));
          db.cycle.set(g, id);
          return adminState();
        },
        settings: async (s) => {
          await wait(200);
          Object.assign(db.settings, s);
          return adminState();
        },
        remind: async () => {
          await wait(300);
          const total = db.people.filter((p) => status(p) === 'no_wishlist').length;
          return { result: { total, sent: total }, state: adminState() };
        },
        csvUrl: () => null,
        csvBlob: async () => {
          const rows = [['Хто дарує', 'Username', 'Кому дарує', 'Username', 'Переглянув']];
          for (const p of adminState().pairs) rows.push([p.giver.name, '@' + p.giver.username, p.receiver.name, '@' + p.receiver.username, p.viewedAt ? 'так' : 'ні']);
          return new Blob(['﻿' + rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n')], { type: 'text/csv' });
        },
      },
    };
  }

  window.DemoApi = { create };
})();
