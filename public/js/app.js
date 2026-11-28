/*
 * «Таємний Миколай» Mini App UI · «Санта-експрес». Vanilla JS, no build step.
 * URL params (handy for previews):
 *   ?demo=pre|post|new|denied   run on the in-browser demo backend
 *   ?screen=home|reveal|wishlist|name|chat-recipient|chat-santa|admin|denied
 *   ?tab=people|access|game|pairs   admin tab
 *   ?as=<telegram id>           DEV_MODE impersonation against the real server
 */
(function () {
  'use strict';

  const ORG = 'Студентський уряд ЛНУ';
  const DENIED = 'Доступ лише для команди Студентського уряду';
  // Put the Student Government logo at public/assets/logo.svg and set LOGO = 'assets/logo.svg'.
  const LOGO = null;
  const WL_MAX = 3000;
  const STATUS = {
    ready: ['Готовий', 'ok'],
    no_wishlist: ['Без вішліста', 'warn'],
    not_joined: ['Не зайшов', 'neutral'],
  };
  const HEADER = { red: '#C8102E', page: '#FFF7EC' };

  const I = window.Icons;
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTelegram = Boolean(tg && tg.initData);
  const tgAtLeast = (v) => Boolean(inTelegram && tg.isVersionAtLeast && tg.isVersionAtLeast(v));
  const qs = new URLSearchParams(location.search);
  const $app = document.getElementById('app');
  const $overlay = document.getElementById('overlay');
  const $ = (sel) => document.querySelector(sel);

  let api = null;
  let pollTimer = null;
  let cdTimer = null;
  const S = {
    screen: 'loading',
    data: null,
    admin: null,
    tab: ['people', 'access', 'game', 'pairs'].includes(qs.get('tab')) ? qs.get('tab') : 'people',
    filter: 'all',
    query: '',
    chat: { role: null, messages: [] },
    onboarding: false,
    revealOpen: false,
    devUsers: null,
    error: null,
  };

  // ───────────────────────── utils ─────────────────────────

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function inline(s) {
    const re = /(https?:\/\/[^\s]+|www\.[^\s]+|t\.me\/[^\s]+)/gi;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      let url = m[0];
      let trail = '';
      while (/[.,:;!?)\]"'»]$/.test(url)) {
        trail = url.slice(-1) + trail;
        url = url.slice(0, -1);
      }
      const href = /^https?:/i.test(url) ? url : 'https://' + url;
      const label = url.replace(/^https?:\/\/(www\.)?/i, '');
      out += esc(s.slice(last, m.index));
      out += `<a href="${esc(href)}" data-ext rel="noopener">${esc(label.length > 42 ? label.slice(0, 40) + '…' : label)}</a>${esc(trail)}`;
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }

  /** Wishlist formatting: line breaks, "-"/"•"/"1." lists, emoji, clickable links. Always escaped. */
  function rich(text) {
    return String(text || '')
      .split('\n')
      .map((line) => {
        const item = line.match(/^\s*(?:[-•*–—]|\d+[.)])\s+(.*)$/);
        if (item) return `<p>• ${inline(item[1])}</p>`;
        return line.trim() ? `<p>${inline(line)}</p>` : '<p class="gap"></p>';
      })
      .join('');
  }

  const plural = (n, [one, few, many]) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b === 1) return one;
    if (b >= 2 && b <= 4) return few;
    return many;
  };
  const dateFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long' });
  const timeFmt = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
  const fmtDate = (ms) => (ms ? dateFmt.format(new Date(ms)) : '');
  const sameDay = (a, b) => a.toDateString() === b.toDateString();

  function relTime(ms) {
    if (!ms) return '';
    const diff = Date.now() - ms;
    const min = Math.round(diff / 60000);
    if (min < 1) return 'щойно';
    if (min < 60) return `${min} хв тому`;
    const h = Math.round(min / 60);
    if (h < 24 && sameDay(new Date(ms), new Date())) return `${h} год тому`;
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (sameDay(new Date(ms), y)) return `вчора о ${timeFmt.format(new Date(ms))}`;
    return dayFmt.format(new Date(ms));
  }

  function dayLabel(ms) {
    const d = new Date(ms);
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (sameDay(d, new Date())) return 'Сьогодні';
    if (sameDay(d, y)) return 'Вчора';
    return dayFmt.format(d);
  }

  const firstName = (name) => {
    const s = String(name || '').trim();
    if (!s) return 'друже';
    return s.startsWith('@') ? s : s.split(/\s+/)[0];
  };
  const initials = (name) =>
    String(name || '?')
      .replace('@', '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?';
  const handle = (u) => (u ? `@${esc(u)}` : '');

  /** Parse «6 грудня, 18:00» → Date. Returns null when the text has no recognizable date. */
  const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  function parseExchange(text) {
    const s = String(text || '').toLowerCase();
    const m = s.match(new RegExp(`(\\d{1,2})\\s+(${MONTHS.join('|')})(?:\\s+(\\d{4}))?`));
    if (!m) return null;
    const t = s.match(/(\d{1,2})[:.](\d{2})(?!\d)/);
    const now = new Date();
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    const build = (y) => new Date(y, MONTHS.indexOf(m[2]), Number(m[1]), t ? Number(t[1]) : 0, t ? Number(t[2]) : 0);
    let date = build(year);
    if (!m[3] && date.getTime() < now.getTime() - 45 * 864e5) date = build(year + 1);
    return isNaN(date) ? null : date;
  }

  function haptic(type) {
    if (!inTelegram || !tg.HapticFeedback) return;
    try {
      if (['light', 'medium', 'heavy'].includes(type)) tg.HapticFeedback.impactOccurred(type);
      else tg.HapticFeedback.notificationOccurred(type);
    } catch {}
  }

  let toastTimer;
  function toast(text, isError) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.innerHTML = `${isError ? I.alert : I.check}<span>${esc(text)}</span>`;
    el.classList.toggle('toast--error', Boolean(isError));
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }
  const showError = (e) => {
    console.error(e);
    haptic('error');
    toast(e && e.message ? e.message : 'Щось пішло не так', true);
  };

  async function busy(btn, fn) {
    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-busy');
    }
    try {
      return await fn();
    } finally {
      if (btn && btn.isConnected) {
        btn.disabled = false;
        btn.classList.remove('is-busy');
      }
    }
  }

  function openLink(href) {
    if (inTelegram) {
      if (/^https:\/\/t\.me\//i.test(href)) tg.openTelegramLink(href);
      else tg.openLink(href);
    } else window.open(href, '_blank', 'noopener');
  }

  // ───────────────────────── Telegram colors (light only) ─────────────────────────

  function applyColors() {
    if (!inTelegram) return;
    try {
      if (tgAtLeast('6.1')) {
        tg.setHeaderColor(HEADER.red);
        tg.setBackgroundColor(HEADER.page);
      }
      if (tgAtLeast('7.10')) tg.setBottomBarColor(HEADER.page);
    } catch {}
  }

  // ───────────────────────── overlays (sheet / dialog) ─────────────────────────

  let dialogResolve = null;
  function openSheet(html, { label = '' } = {}) {
    $overlay.innerHTML = `<div class="scrim" data-scrim><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="sheet__grip"></div>${html}</div></div>`;
    syncTelegram();
  }
  function closeOverlay(result = false) {
    $overlay.innerHTML = '';
    if (dialogResolve) {
      const r = dialogResolve;
      dialogResolve = null;
      r(result);
    }
    syncTelegram();
  }
  const overlayOpen = () => Boolean($overlay.firstElementChild);

  /** iOS-style alert. buttons: [{ label, value, kind: 'primary'|'danger' }] */
  function dialog(title, text, buttons) {
    if (dialogResolve) closeOverlay(false);
    $overlay.innerHTML = `<div class="scrim scrim--center" data-scrim><div class="dialog" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="dialog__body"><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}</div>
      ${buttons.map((b, i) => `<button type="button" class="${b.kind ? 'is-' + b.kind : ''}" data-dialog="${i}">${esc(b.label)}</button>`).join('')}
    </div></div>`;
    syncTelegram();
    return new Promise((resolve) => {
      dialogResolve = (v) => resolve(v);
      $overlay.querySelectorAll('[data-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => closeOverlay(buttons[Number(btn.dataset.dialog)].value));
      });
    });
  }
  const confirmDialog = (title, text, ok = 'Так', danger = false) =>
    dialog(title, text, [
      { label: ok, value: true, kind: danger ? 'danger' : 'primary' },
      { label: 'Скасувати', value: false },
    ]);

  // ───────────────────────── shared blocks ─────────────────────────

  function flakes(n = 22) {
    let html = '';
    for (let i = 0; i < n; i++) {
      const s = (2 + Math.random() * 3).toFixed(1);
      html += `<span class="flk" style="left:${(Math.random() * 96).toFixed(1)}%;width:${s}px;height:${s}px;animation-duration:${(7 + Math.random() * 8).toFixed(1)}s;animation-delay:-${(Math.random() * 14).toFixed(1)}s;opacity:${(0.35 + Math.random() * 0.45).toFixed(2)}"></span>`;
    }
    return `<div class="flakes" aria-hidden="true">${html}</div>`;
  }

  function topbar({ back = false, title = 'Таємний Миколай', sub = 'міні-застосунок' } = {}) {
    if (inTelegram) return devBanner();
    return `${devBanner()}<header class="topbar">
      <div class="topbar__side">${back ? `<button class="bar-btn" data-action="back" aria-label="Назад">${I.svg('back', 22)}<span>Назад</span></button>` : ''}</div>
      <div class="topbar__title"><b>${esc(title)}</b><small>${esc(sub)}</small></div>
      <div class="topbar__side topbar__side--end"></div>
    </header>`;
  }

  function devBanner() {
    if (!api || api.isDemo || inTelegram) return '';
    const me = S.data && S.data.me;
    return `<div class="dev-banner">DEV_MODE: ти тестуєш як <b>${me ? esc(me.fullName || me.username) : 'гість'}</b> · <button data-action="dev-switch">змінити</button></div>`;
  }

  const adminChip = () =>
    S.data && S.data.isAdmin ? `<button class="hero-chip" data-action="admin">${I.shield}Штаб</button>` : '';

  function brand() {
    const tile = LOGO ? `<img src="${esc(LOGO)}" alt="Логотип Студентського уряду" />` : I.svg('gift', 26);
    return `<div class="brand">
      <div class="brand__logo">${I.hat(46)}<div class="brand__tile">${tile}</div></div>
      <span class="brand__name">${esc(ORG)}</span>
      ${adminChip()}
    </div>`;
  }

  function ruleTiles() {
    const r = S.data.rules;
    const tiles = [
      ['', 'wallet', 'Бюджет', r.budget],
      ['tile--red', 'calendar', 'Обмін', r.exchange],
      ['tile--gold', 'pin', 'Де', r.place],
    ].filter((t) => t[3]);
    if (!tiles.length) return '';
    return `<div class="tiles ${tiles.length === 2 ? 'tiles--2' : ''}">${tiles
      .map(([cls, icon, label, value]) => `<div class="tile ${cls}"><span style="display:flex">${I.svg(icon, 22)}</span><span class="tile__label">${label}</span><span class="tile__value">${esc(value)}</span></div>`)
      .join('')}</div>`;
  }

  function notesCard() {
    const n = S.data.rules.notes;
    if (!n) return '';
    return `<div class="notice"><span class="notice__icon">${I.sparkle}</span><span><strong>Важливо.</strong> ${esc(n)}</span></div>`;
  }

  function countdownBlock() {
    const target = parseExchange(S.data.rules.exchange);
    if (!target) {
      return `<p class="lead lead--on-red">Миколай уже пакує сани. Обмін подарунків:</p>
        <div class="countdown countdown--fallback">${esc(S.data.rules.exchange || 'скоро')}</div>`;
    }
    const diff = target.getTime() - Date.now();
    if (diff <= 0) {
      const today = Date.now() - target.getTime() < 18 * 3600e3;
      return `<p class="lead lead--on-red">${today ? 'Сани приземлилися!' : 'Обмін подарунків уже відбувся.'}</p>
        <div class="countdown countdown--fallback">${today ? 'Сьогодні обмін! 🎁' : 'Дякуємо, Миколаю! 🎄'}</div>`;
    }
    return `<p class="lead lead--on-red">Миколай уже пакує сани. До обміну:</p>
      <div class="countdown" role="timer" aria-label="До обміну подарунками" data-cd="${target.getTime()}">${countdownInner(diff)}</div>`;
  }

  function countdownInner(diff) {
    let sec = Math.max(0, Math.floor(diff / 1000));
    const d = Math.floor(sec / 86400);
    sec -= d * 86400;
    const h = Math.floor(sec / 3600);
    sec -= h * 3600;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    const p2 = (n) => String(n).padStart(2, '0');
    return `<span class="countdown__d">${d}</span><span class="countdown__u">${plural(d, ['день', 'дні', 'днів'])}</span>
      <span class="countdown__t">${p2(h)}:${p2(m)}:<span class="tick">${p2(s)}</span></span>`;
  }

  function startCountdown() {
    clearInterval(cdTimer);
    const el = $('[data-cd]');
    if (!el) return;
    const target = Number(el.dataset.cd);
    cdTimer = setInterval(() => {
      const box = $('[data-cd]');
      if (!box) return clearInterval(cdTimer);
      const diff = target - Date.now();
      if (diff <= 0) {
        clearInterval(cdTimer);
        return render();
      }
      box.innerHTML = countdownInner(diff);
    }, 1000);
  }

  // ───────────────────────── screens ─────────────────────────

  const screens = {
    loading: () => `<div aria-busy="true" aria-label="Завантаження" style="display:flex;flex-direction:column;gap:16px">
        <div class="hero hero--center" style="gap:12px;padding:28px 20px 40px">
          <div class="skel" style="width:150px;height:12px;border-radius:6px"></div>
          <div class="spin" style="color:rgba(255,255,255,.7)">${I.svg('snowflake', 40)}</div>
          <div class="skel" style="width:200px;height:26px"></div>
          <div class="skel" style="width:130px;height:14px;border-radius:7px"></div>
        </div>
        <div style="padding:0 16px;display:flex;flex-direction:column;gap:16px">
          <div class="card" style="gap:10px"><div class="skel skel--soft" style="width:90%;height:14px"></div><div class="skel skel--soft" style="width:70%;height:14px"></div><div class="skel skel--soft" style="width:80%;height:14px"></div></div>
          <div class="tiles"><div class="skel skel--soft" style="height:96px"></div><div class="skel skel--soft" style="height:96px"></div><div class="skel skel--soft" style="height:96px"></div></div>
        </div>
      </div>`,

    error: () => `${topbar()}<div class="state">
        <div style="position:relative"><div class="state__icon">${I.svg('alert', 44)}</div></div>
        <h1 class="display">Олені заблукали</h1>
        <p class="lead hint">${esc(S.error || 'Не вдалося завантажити дані. Перевір інтернет і спробуй ще раз.')}</p>
        <button class="btn btn--soft" data-action="reload">${I.refresh}Спробувати знову</button>
      </div>`,

    outside: () => `<div class="redscreen">${flakes()}<div class="redscreen__body">
        <div class="lock-wrap"><div class="lock-badge">${Icons.present(110)}</div></div>
        <h1 class="display">Таємний Миколай</h1>
        <p class="lead lead--on-red">Цей застосунок відкривається всередині Telegram — через бота ${esc(ORG)}.</p>
      </div></div>`,

    dev: () => `${topbar({ title: 'Режим розробника', sub: 'обери, ким увійти' })}
      <div class="content content--plain">
        <div class="page-head"><div><h1 class="display">Увійти як…</h1>
          <p class="lead hint">Дані з локальної бази (<code>npm run seed</code>). Організатор у DEV_MODE — Telegram ID 1001.</p></div></div>
        <div class="card card--flush">
          ${(S.devUsers || []).map((u, i) => `<button class="row person" data-action="dev-as" data-id="${u.id}" data-username="${esc(u.username || '')}">
              <span class="avatar avatar--${i % 3}">${esc(initials(u.name))}</span>
              <span class="row__body"><span class="person__name">${esc(u.name)}</span><span class="person__sub">${handle(u.username) || 'ID ' + esc(u.id)}${u.id === 1001 ? ' · організатор' : ''}</span></span>
              <span class="pill pill--${STATUS[u.status][1]}">${STATUS[u.status][0]}</span>
            </button>`).join('') || '<p class="hint" style="padding:16px 0">База порожня — запусти npm run seed</p>'}
          <button class="row person" data-action="dev-as" data-id="777000" data-username="stranger">
            <span class="row__icon">${I.lock}</span>
            <span class="row__body"><span class="person__name">Чужий користувач</span><span class="person__sub">не в списку — екран «немає доступу»</span></span>
          </button>
        </div>
        <div class="card card--tagged"><span class="tag tag--gold">Без сервера</span>
          <p class="lead hint">Демо на вигаданих даних:</p>
          <a class="btn btn--soft" href="/?demo=pre">Демо: до жеребкування</a>
          <a class="btn btn--soft" href="/?demo=post">Демо: після жеребкування</a>
          <a class="btn btn--soft" href="/?demo=new">Демо: новий учасник</a>
        </div>
      </div>`,

    denied: () => `${topbar()}<div class="redscreen">${flakes()}<div class="redscreen__body">
        <div class="lock-wrap"><div class="lock-badge">${I.svg('lock', 52)}</div>${I.hat(64)}</div>
        <div style="display:flex;flex-direction:column;gap:10px">
          <h1 class="display" style="font-size:24px">${esc(DENIED)}</h1>
          <p class="lead lead--on-red">Ельфи не знайшли тебе у списку учасників. Якщо це помилка — напиши організатору, і він додасть тебе.</p>
        </div>
        <div class="glass-pill">${S.data && S.data.tgUsername ? `Твій Telegram: <strong>@${esc(S.data.tgUsername)}</strong>` : 'У тебе немає @username — передай організатору свій Telegram ID'}</div>
      </div></div>`,

    name: () => {
      const me = S.data.me;
      const source = me.fullName || me.suggestedName || '';
      const [fn = '', ...rest] = source.split(/\s+/);
      return `${topbar()}
        <div class="hero hero--center" style="padding:20px 20px 44px">${flakes()}
          <div class="bob">${Icons.present(120)}</div>
          <div style="display:flex;flex-direction:column;gap:8px">
            <h1 class="display" style="font-size:28px">Хо-хо-хо!<br>Це Таємний Миколай</h1>
            <p class="lead lead--on-red">Командна традиція Студуряду: кожен таємно готує подарунок для когось із нас.</p>
          </div>
          ${I.scallop()}
        </div>
        <div class="content">
          <div class="card" style="gap:14px">
            ${[
              ['Напиши вішліст', 'Що тобі було б приємно отримати — і чого точно не треба.'],
              ['Дочекайся жеребкування', 'Організатор запустить його, а бот повідомить тебе.'],
              ['Даруй таємно', 'Дізнаєшся, кому готуєш подарунок. Хто твій Миколай — секрет до обміну.'],
            ].map(([t, d], i) => `<div class="step"><div class="step__num">${i + 1}</div><div class="media__body"><div class="title">${t}</div><div class="hint" style="font-size:14px;line-height:1.4">${d}</div></div></div>`).join('')}
          </div>
          <form class="card card--tagged" data-form="name">
            <span class="tag tag--red">Як тебе звати?</span>
            <label class="field"><span>Ім’я</span><input class="input" id="fn" value="${esc(fn)}" autocomplete="given-name" maxlength="40" required /></label>
            <label class="field"><span>Прізвище</span><input class="input" id="ln" value="${esc(rest.join(' '))}" autocomplete="family-name" maxlength="40" required /></label>
            <div class="field-hint">${I.info}<span>${source ? 'Узяли з твого профілю Telegram — перевір, будь ласка.' : 'Справжнє ім’я, не нік — щоб Миколай знав, кому дарує.'}</span></div>
          </form>
        </div>
        <div class="footer"><button class="btn" data-action="save-name">${S.data.game.drawn ? 'Далі' : 'Поїхали — мій вішліст'}</button></div>`;
    },

    home: () => (S.data.game.drawn ? homeAfter() : homeBefore()),

    wishlist: () => {
      const me = S.data.me;
      const drawn = S.data.game.drawn;
      const text = me.wishlist || '';
      const chips = [
        ['chip--red', 'Розмір одягу', 'Розмір: '],
        ['chip--green', 'Улюблені кольори', 'Кольори: '],
        ['chip--gold', 'Хобі', 'Захоплення: '],
        ['', 'Чого не треба', 'Не треба: '],
      ];
      return `${topbar({ back: !S.onboarding })}
        <div class="content content--plain">
          <div class="page-head">
            <div><h1 class="display">Лист Миколаю</h1>
              <p class="lead hint">Пиши як зручно: списком, з емодзі чи посиланнями. Твій Миколай побачить усе саме так.</p></div>
            <div class="wig">${I.svg('gift', 40)}</div>
          </div>
          <label for="wl" class="sr-only">Текст вішліста</label>
          <textarea id="wl" class="letter" maxlength="${WL_MAX}" placeholder="Наприклад:&#10;• Розмір: M, шкарпетки 39–42&#10;• Люблю: зелений, настолки, каву&#10;• Не треба: солодощі, свічки">${esc(text)}</textarea>
          <div class="letter-meta"><span id="wl-state">${wlStateHtml(false)}</span><span id="wl-count">${text.length} / ${WL_MAX}</span></div>
          <div class="card card--tagged">
            <span class="tag tag--gold">Підказки від ельфів</span>
            <div class="chips">${chips.map(([cls, label, prefix]) => `<button type="button" class="chip ${cls}" data-action="wl-insert" data-text="${esc(prefix)}">${I.plus}${label}</button>`).join('')}</div>
            <div class="hint small">${drawn ? 'Змінювати можна будь-коли — твій Миколай отримає сповіщення про зміни.' : 'Змінювати можна будь-коли — навіть після жеребкування. Твій Миколай отримає сповіщення.'}</div>
          </div>
        </div>
        <div class="footer">
          <button class="btn" data-action="save-wishlist">${I.check}Зберегти</button>
          ${S.onboarding ? '<button class="btn btn--link" data-action="skip-wishlist">Заповню пізніше</button>' : ''}
        </div>`;
    },

    reveal: () => {
      const opened = S.revealOpen;
      return `${topbar()}${window.Reveal.markup(S.data.recipient, S.data.rules, { opened, flakes: flakes() })}
        <div class="footer">${opened
          ? '<button class="btn" id="reveal-cta" data-action="home">Подивитися вішліст</button>'
          : `<button class="btn" id="reveal-cta" data-action="open-gift">${I.gift}Розгорнути подарунок</button>`}</div>`;
    },

    chat: () => {
      const toRecipient = S.chat.role === 'recipient';
      const r = S.data.recipient;
      const rName = r ? r.name : 'підопічним';
      const title = toRecipient ? 'Анонімний чат' : 'Листи від Миколая';
      const sub = toRecipient ? `${rName} · анонімно` : 'хто він — секрет до обміну';
      return `${topbar({ back: true, title, sub })}
        <div class="content content--plain" style="gap:10px;padding-top:16px">
          ${inTelegram ? `<div class="chat-head"><h1 class="display" style="font-size:20px">${esc(title)}</h1><span class="hint small">${esc(sub)}</span></div>` : ''}
          <div class="notice"><span class="notice__icon">${toRecipient ? I.svg('incognito', 24) : I.svg('mail', 24)}</span>
            <span>${toRecipient
              ? `<strong>Ти інкогніто.</strong> Бот пересилає повідомлення від імені «Таємного Миколая», а відповіді повертає сюди. Хто ти — секрет до обміну.`
              : '<strong>Тобі пише твій Миколай.</strong> Він анонімний, а ти — ні. Відповідай тут або реплаєм на повідомлення в боті.'}</span>
          </div>
          <div class="msgs" id="msgs">${chatHtml()}</div>
        </div>
        <form class="composer" data-form="chat">
          <label for="msg" class="sr-only">${toRecipient ? 'Анонімне повідомлення' : 'Відповідь Миколаю'}</label>
          <textarea id="msg" rows="1" maxlength="1000" placeholder="${toRecipient ? 'Пиши як Миколай…' : 'Відповісти Миколаю…'}" autocomplete="off"></textarea>
          <button class="send-btn" type="submit" aria-label="${toRecipient ? 'Надіслати анонімно' : 'Надіслати'}">${I.svg('send', 20)}</button>
        </form>`;
    },

    admin: () => {
      const back = Boolean(S.data && S.data.access === 'ok');
      const tabs = [['people', 'Учасники'], ['access', 'Доступ'], ['game', 'Гра'], ['pairs', 'Пари']];
      return `${topbar({ back })}
        <div class="hero hero--admin">${flakes(16)}
          <div class="media">
            <div class="hq-icon">${I.hat(34)}<div>${I.svg('shield', 22)}</div></div>
            <div class="media__body"><h1 class="display">Штаб Миколая</h1><span style="font-size:13px;opacity:.88">Адмін-панель · бачиш лише ти</span></div>
          </div>
          <nav class="seg" aria-label="Розділи адмін-панелі">${tabs.map(([id, t]) => `<button type="button" data-action="tab" data-tab="${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>
          ${I.scallop()}
        </div>
        <div class="content">${S.admin ? adminTabs[S.tab]() : '<div class="card"><div class="skel skel--soft" style="height:14px;width:80%"></div><div class="skel skel--soft" style="height:14px;width:60%"></div></div>'}</div>`;
    },
  };

  function homeBefore() {
    const d = S.data;
    const g = d.game;
    const me = d.me;
    const pct = g.total ? Math.round((g.ready / g.total) * 100) : 0;
    return `${topbar()}
      <div class="hero">${flakes()}
        ${brand()}
        <div class="greet hoho"><h1 class="display">Хо-хо-хо,<br>${esc(firstName(me.fullName))}!</h1></div>
        <div style="display:flex;flex-direction:column;gap:8px">${countdownBlock()}</div>
        ${I.scallop()}
      </div>
      <div class="content">
        <div class="card">
          <div class="media"><div class="icon-tile wig">${I.svg('gift', 26)}</div>
            <div class="media__body"><span class="title">Жеребкування скоро!</span><span class="hint" style="font-size:14px">Бот напише, щойно пари складуться</span></div></div>
          <div class="split"><span class="hint">Готові до жеребкування</span><b>${g.ready} з ${g.total}</b></div>
          <div class="candy-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
        </div>
        ${ruleTiles()}
        ${notesCard()}
        ${myWishlistBlock()}
      </div>
      <div class="footer"><button class="btn" data-action="edit-wishlist">${I.pen}${me.wishlist ? 'Редагувати вішліст' : 'Написати вішліст'}</button></div>`;
  }

  function myWishlistBlock() {
    const me = S.data.me;
    if (!me.wishlist) {
      return `<div class="empty">
        <div class="icon-tile icon-tile--gold wig">${I.svg('gift', 24)}</div>
        <div class="title">Вішліст поки порожній</div>
        <div class="hint">Санта не вгадує думки — підкажи йому кількома ідеями.</div>
      </div>`;
    }
    return `<div class="card card--tagged">
      <span class="tag">Мій вішліст</span>
      <div class="rich">${rich(me.wishlist)}</div>
      <div class="card-foot" style="padding-top:8px"><span class="hint small">Оновлено ${esc(relTime(me.wishlistUpdatedAt))}</span></div>
    </div>`;
  }

  function recipientHero(r, animate) {
    const link = r.username
      ? `<a class="handle-pill" href="https://t.me/${esc(r.username)}" data-ext>@${esc(r.username)} ${I.chevron}</a>`
      : r.tgId
        ? `<a class="handle-pill" href="tg://user?id=${esc(r.tgId)}">Профіль у Telegram ${I.chevron}</a>`
        : '';
    return `<div class="recipient ${animate ? 'pop' : ''}">
      <div class="eyebrow">Ти даруєш подарунок…</div>
      <div class="big-avatar-wrap">${I.hat(52)}<div class="big-avatar">${esc(initials(r.name))}</div></div>
      <div class="recipient__name">${esc(r.name)}</div>
      ${link}
      <div class="secret">${I.incognito} Це таємниця — ${esc(firstName(r.name))} не знає, хто дарує подарунок</div>
    </div>`;
  }

  function homeAfter() {
    const d = S.data;
    const r = d.recipient;
    const me = d.me;
    const top = d.isAdmin ? `<div style="display:flex;justify-content:flex-end;margin:-10px -6px -6px">${adminChip()}</div>` : '';
    const hero = d.inChain && r
      ? `<div class="hero hero--center" style="padding:22px 20px 48px">${flakes()}${top}${recipientHero(r, false)}${I.scallop()}</div>`
      : `<div class="hero hero--center">${flakes()}${top}
          <div class="bob">${Icons.present(110)}</div>
          <h1 class="display">Жеребкування вже відбулося</h1>
          <p class="lead lead--on-red">Тебе поки немає в ланцюжку — напиши організатору, і тебе додадуть без перезапуску гри.</p>
          ${I.scallop()}</div>`;

    let wl = '';
    if (d.inChain && r) {
      wl = r.wishlist
        ? `<div class="card card--tagged">
            <span class="tag" style="max-width:calc(100% - 140px)">Вішліст: ${esc(firstName(r.name))}</span>
            ${r.wishlistUpdatedAt ? `<span class="tag-end">${I.clock}${esc(relTime(r.wishlistUpdatedAt))}</span>` : ''}
            <div class="rich">${rich(r.wishlist)}</div>
          </div>`
        : `<div class="empty">
            <div class="spin" style="color:var(--gold)">${I.svg('snowflake', 34)}</div>
            <div class="title">${esc(firstName(r.name))} ще пише листа Миколаю</div>
            <div class="hint">Бот повідомить, щойно вішліст з’явиться. А поки — запитай анонімно.</div>
          </div>`;
    }

    const rows = [];
    if (d.inChain && r) {
      rows.push(navRow('chat-recipient', '', 'incognito', 'Написати анонімно', 'Запитай розмір чи вподобання', d.unread.fromRecipient));
    }
    if (d.hasSanta) {
      const n = d.unread.fromSanta;
      rows.push(navRow('chat-santa', 'row__icon--gold', 'mail', 'Листи від Миколая', n ? `${n} ${plural(n, ['нове повідомлення', 'нові повідомлення', 'нових повідомлень'])}` : 'Твій Миколай може написати анонімно', n));
    }
    rows.push(navRow('edit-wishlist', 'row__icon--green', 'pen', 'Мій лист Миколаю', me.wishlist ? 'Твій Миколай отримає сповіщення про зміни' : 'Поки порожній — підкажи Миколаю', 0));

    return `${topbar()}${hero}
      <div class="content">
        ${wl}
        ${ruleTiles()}
        ${notesCard()}
        <div class="card card--flush">${rows.join('')}</div>
      </div>`;
  }

  function navRow(action, iconCls, icon, title, sub, badge) {
    return `<button class="row" data-action="${action}">
      <span class="row__icon ${iconCls}">${I[icon]}${badge ? `<span class="badge">${badge}</span>` : ''}</span>
      <span class="row__body"><span class="title">${esc(title)}</span><span class="hint small">${esc(sub)}</span></span>
      <span class="row__chev">${I.chevron}</span>
    </button>`;
  }

  function wlStateHtml(dirty) {
    return dirty ? '<span class="dot"></span> Є незбережені зміни' : 'Усе збережено';
  }

  function chatHtml() {
    const msgs = S.chat.messages;
    const toRecipient = S.chat.role === 'recipient';
    if (!msgs.length) {
      return `<p class="chat-empty">${toRecipient ? 'Ще немає повідомлень. Напиши перше — наприклад, уточни розмір 🎄' : 'Твій Миколай ще нічого не писав. Коли напише — лист з’явиться тут.'}</p>`;
    }
    const r = S.data.recipient;
    const other = toRecipient ? firstName(r ? r.name : 'Підопічний') : 'Таємний Миколай';
    const mine = toRecipient ? 'Миколай (це ти)' : 'Ти';
    let lastDay = '';
    return msgs
      .map((m) => {
        const day = dayLabel(m.createdAt);
        const sep = day !== lastDay ? `<div class="day">${esc(day)}</div>` : '';
        lastDay = day;
        return `${sep}<div class="msg ${m.mine ? 'msg--mine' : ''}"><div class="bubble">
          <span class="bubble__who">${esc(m.mine ? mine : other)}</span>
          <span class="bubble__text">${esc(m.text)}</span>
          <span class="bubble__time">${timeFmt.format(new Date(m.createdAt))}</span>
        </div></div>`;
      })
      .join('');
  }

  // ───────────────────────── admin tabs ─────────────────────────

  function statusPills(p) {
    const [label, kind] = STATUS[p.status];
    const late = S.admin.game.drawn && p.status !== 'not_joined' && !p.inChain;
    return `<span class="pill pill--${kind}">${label}</span>${late ? '<span class="pill pill--danger">не в ланцюжку</span>' : ''}`;
  }

  function personSub(p) {
    if (p.username && p.name === '@' + p.username) return 'ім’я ще не вказано';
    return p.username ? handle(p.username) : `ID ${esc(p.tgId)}`;
  }

  const adminTabs = {
    people() {
      const a = S.admin;
      const count = (st) => a.participants.filter((p) => p.status === st).length;
      const filters = [['all', `Усі · ${a.participants.length}`], ['ready', 'Готові'], ['no_wishlist', 'Без вішліста'], ['not_joined', 'Не зайшли']];
      const noWl = count('no_wishlist');
      return `<div class="tiles">
          <div class="tile tile--stat"><span class="tile__num">${count('ready')}</span><span class="tile__label">Готові</span></div>
          <div class="tile tile--stat tile--gold"><span class="tile__num">${noWl}</span><span class="tile__label">Без вішліста</span></div>
          <div class="tile tile--stat tile--neutral"><span class="tile__num">${count('not_joined')}</span><span class="tile__label">Не зайшли</span></div>
        </div>
        <label class="search">${I.search}<span class="sr-only">Пошук</span><input class="input" id="people-q" type="search" placeholder="Ім’я або @username" value="${esc(S.query)}" autocomplete="off" /></label>
        <div class="chips chips--scroll">${filters.map(([id, t]) => `<button type="button" class="filter" data-action="filter" data-filter="${id}" aria-pressed="${S.filter === id}">${t}</button>`).join('')}</div>
        <div class="card card--flush" id="people">
          ${a.participants.map((p, i) => `<button type="button" class="row person" data-action="person" data-id="${p.id}" data-status="${p.status}" data-search="${esc((p.name + ' ' + (p.username || '')).toLowerCase())}">
              <span class="avatar avatar--${i % 3}">${esc(initials(p.name))}</span>
              <span class="row__body"><span class="person__name">${esc(p.name)}</span><span class="person__sub">${personSub(p)}</span></span>
              <span class="person__end">${statusPills(p)}</span>
            </button>`).join('')}
          <p class="hint" id="people-empty" style="padding:18px 0;margin:0;text-align:center;${a.participants.length ? 'display:none' : ''}">${a.participants.length ? 'Нікого не знайдено' : 'Список порожній — додай учасників у вкладці «Доступ»'}</p>
        </div>
        ${noWl ? `<button class="btn btn--soft" data-action="remind">${I.bell}Нагадати ${noWl} ${plural(noWl, ['учаснику', 'учасникам', 'учасникам'])} у боті</button>` : ''}`;
    },

    access() {
      const a = S.admin;
      return `<div class="card card--tagged">
          <span class="tag tag--red">Додати учасників</span>
          <p class="lead hint" style="font-size:14px">По одному в рядку або через кому. Ім’я після ніка необов’язкове — тоді учаснику не треба вводити його самому.</p>
          <label class="field"><span>Список</span><textarea class="input" id="wl-add" rows="5" placeholder="@ivan_petrenko Іван Петренко&#10;@olena_k, @taras_l&#10;123456789 Марта Коваль"></textarea></label>
          <button class="btn" data-action="wl-add">${I.userPlus}Додати</button>
        </div>
        <div class="notice"><span class="notice__icon">${I.svg('info', 22)}</span>
          <span><strong>Як це працює.</strong> Учасник заходить за @username або Telegram ID, і застосунок назавжди прив’язує його до цього акаунта. Зараз у списку ${a.participants.length} ${plural(a.participants.length, ['людина', 'людини', 'людей'])}. Видалити когось можна у вкладці «Учасники».</span>
        </div>`;
    },

    game() {
      const a = S.admin;
      const g = a.game;
      const pf = a.preflight;
      const seen = a.pairs.filter((p) => p.viewedAt).length;
      let draw;
      if (!g.drawn) {
        const parts = [`${pf.eligible} ${plural(pf.eligible, ['учасник', 'учасники', 'учасників'])}`];
        if (pf.noWishlist.length) parts.push(`${pf.noWishlist.length} без вішліста`);
        if (pf.notJoined.length) parts.push(`${pf.notJoined.length} не ${plural(pf.notJoined.length, ['зайшов', 'зайшли', 'зайшли'])}`);
        draw = `<div class="candy-frame candy"><div>
            <div class="wig" style="color:var(--red)">${I.svg('gift', 44)}</div>
            <div style="display:flex;flex-direction:column;gap:4px"><span class="display" style="font-size:20px">Час жеребкування!</span><span class="hint" style="font-size:14px">${parts.join(' · ')}</span></div>
            <button class="btn btn--red" data-action="draw-sheet" ${pf.eligible < 2 ? 'disabled' : ''}>${I.shuffle}Запустити жеребкування</button>
            <span class="hint small">${pf.eligible < 2 ? 'Потрібно щонайменше 2 учасники, які зайшли в застосунок.' : 'Один спільний ланцюжок, без пар «один одному». Бот одразу всіх сповістить.'}</span>
          </div></div>`;
      } else {
        const late = a.lateJoiners.length
          ? `<div class="card card--tagged"><span class="tag tag--gold">Зайшли після жеребкування</span>
              ${a.lateJoiners.map((p) => `<div class="media"><div class="media__body"><b>${esc(p.name)}</b><span class="hint small">${personSub(p)}</span></div>
                <button class="btn btn--soft" style="width:auto;min-height:40px" data-action="chain-insert" data-id="${p.id}">${I.plus}В ланцюжок</button></div>`).join('')}
              <span class="hint small">Додамо в ланцюжок без перезапуску: зміниться лише одна пара.</span>
            </div>`
          : '';
        draw = `<div class="card" style="padding:18px 16px;gap:14px">
            <div class="media"><div class="icon-tile icon-tile--green">${I.svg('check', 26)}</div>
              <div class="media__body"><span class="title" style="font-size:16px">Пари складено!</span><span class="hint" style="font-size:14px">${esc(fmtDate(g.drawnAt))} · ${seen} з ${a.pairs.length} вже переглянули</span></div></div>
            ${g.singleCycle === false ? `<div class="notice notice--warn"><span class="notice__icon">${I.alert}</span><span>Ланцюжок не суцільний — перевір пари.</span></div>` : ''}
            <button class="btn btn--locked" disabled>${I.lock}Жеребкування закрито</button>
            <button class="btn btn--danger-soft" data-action="redraw-sheet">${I.refresh}Провести повторно…</button>
          </div>${late}`;
      }
      const s = a.settings;
      const parsed = parseExchange(s.exchange);
      return `${draw}
        <form class="card card--tagged" data-form="settings" style="gap:12px">
          <span class="tag">Правила гри</span>
          <label class="field"><span>Бюджет</span><input class="input" id="s-budget" maxlength="120" value="${esc(s.budget)}" /></label>
          <label class="field"><span>Дата і час обміну</span><input class="input" id="s-exchange" maxlength="120" value="${esc(s.exchange)}" />
            <span class="field-hint" id="s-exchange-hint">${exchangeHint(parsed)}</span></label>
          <label class="field"><span>Місце</span><input class="input" id="s-place" maxlength="120" value="${esc(s.place || '')}" placeholder="Збори Студуряду, ауд. 112" /></label>
          <label class="field"><span>Додатково (необов’язково)</span><textarea class="input" id="s-notes" rows="2" maxlength="300" placeholder="Підпиши подарунок іменем отримувача 🎀">${esc(s.notes)}</textarea></label>
          <button class="btn btn--soft" data-action="save-settings" style="margin-top:4px">Зберегти правила</button>
        </form>`;
    },

    pairs() {
      const a = S.admin;
      if (!a.pairs.length) {
        return `<div class="empty"><div class="icon-tile icon-tile--gold">${I.svg('shuffle', 24)}</div>
          <div class="title">Пар ще немає</div><div class="hint">Вони з’являться тут одразу після жеребкування.</div></div>`;
      }
      const seen = a.pairs.filter((p) => p.viewedAt).length;
      return `<div class="card">
          <div class="split"><span class="hint">Переглянули свою пару</span><b>${seen} з ${a.pairs.length}</b></div>
          <div class="candy-bar" aria-hidden="true"><span style="width:${Math.round((seen / a.pairs.length) * 100)}%"></span></div>
          <span class="hint small">Ланцюжок по порядку: кожен дарує наступному, останній — першому.</span>
        </div>
        <div class="card card--flush">
          ${a.pairs.map((p) => `<div class="pair">
              <div class="pair__line">
                <span class="pair__who"><b>${esc(p.giver.name)}</b><small>${handle(p.giver.username)}</small></span>
                <span class="pair__arrow">${I.arrow}</span>
                <span class="pair__who"><b>${esc(p.receiver.name)}</b><small>${handle(p.receiver.username)}</small></span>
              </div>
              <span class="pill pill--${p.viewedAt ? 'ok' : 'neutral'}">${p.viewedAt ? `переглянув(-ла) ${esc(fmtDate(p.viewedAt))}` : 'ще не переглянув(-ла)'}</span>
            </div>`).join('')}
        </div>
        <button class="btn btn--soft" data-action="csv">${I.download}Завантажити CSV</button>
        <button class="btn btn--soft" data-action="copy-pairs">${I.copy}Скопіювати список</button>`;
    },
  };

  function exchangeHint(parsed) {
    return parsed
      ? `${I.clock}<span>Відлік на головній: до ${esc(fmtDate(parsed.getTime()))}</span>`
      : `${I.info}<span>Напиши дату як «6 грудня, 18:00» — тоді на головній з’явиться відлік.</span>`;
  }

  function applyPeopleFilter() {
    const q = S.query.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll('#people .person').forEach((row) => {
      const ok = (S.filter === 'all' || row.dataset.status === S.filter) && (!q || row.dataset.search.includes(q));
      row.classList.toggle('hidden', !ok);
      if (ok) shown++;
    });
    const empty = $('#people-empty');
    if (empty && S.admin && S.admin.participants.length) empty.style.display = shown ? 'none' : '';
  }

  function drawSheet() {
    const a = S.admin;
    const pf = a.preflight;
    const byStatus = (st) => a.participants.filter((p) => p.status === st);
    const list = (people, cls = '') =>
      `<div class="namelist ${cls}">${people.map((p) => `<div><span>${esc(p.name)}</span><small>${handle(p.username)}</small></div>`).join('')}</div>`;
    const noWl = byStatus('no_wishlist');
    const notJoined = byStatus('not_joined');
    let text = `Усі ${pf.eligible} ${plural(pf.eligible, ['учасник', 'учасники', 'учасників'])} отримають підопічного, а бот одразу всіх сповістить.`;
    if (noWl.length) text = `${noWl.length} ${plural(noWl.length, ['учасник', 'учасники', 'учасників'])} ще без вішліста. Їхні Миколаї побачать порожній лист — можна спершу нагадати.`;
    openSheet(
      `<div style="display:flex;flex-direction:column;gap:6px"><div class="display">Запускаємо?</div><div class="hint">${esc(text)}</div></div>
      ${noWl.length ? list(noWl) : ''}
      ${notJoined.length ? `<div class="hint small">Не зайшли в застосунок — не братимуть участі:</div>${list(notJoined, 'namelist--neutral')}` : ''}
      ${noWl.length ? `<button class="btn btn--soft" data-action="remind" style="min-height:48px">${I.bell}Нагадати їм у боті</button>` : ''}
      <button class="btn btn--red" data-action="draw">${noWl.length ? 'Все одно запустити' : 'Запустити'}</button>
      <button class="btn btn--link" data-action="close-sheet">Скасувати</button>`,
      { label: 'Підтвердження жеребкування' },
    );
  }

  function redrawSheet() {
    const a = S.admin;
    const seen = a.pairs.filter((p) => p.viewedAt).length;
    openSheet(
      `<div class="icon-tile icon-tile--danger">${I.svg('alert', 26)}</div>
      <div style="display:flex;flex-direction:column;gap:6px"><div class="display">Перезапустити жеребкування?</div>
        <div class="hint">Усі поточні пари й анонімні листування буде видалено, кожен отримає нового підопічного.${seen ? ` ${seen} ${plural(seen, ['людина вже бачила', 'людини вже бачили', 'людей уже бачили'])} свою пару.` : ''} Скасувати це не можна.</div></div>
      <label class="field"><span>Щоб підтвердити, введи слово ${esc(a.redrawPhrase)}</span><input class="input input--danger" id="redraw-word" autocomplete="off" autocapitalize="characters" /></label>
      <button class="btn btn--locked" data-action="redraw" id="redraw-btn" disabled>${I.refresh}Перезапустити</button>
      <button class="btn btn--link" data-action="close-sheet">Скасувати</button>`,
      { label: 'Повторне жеребкування' },
    );
  }

  // ───────────────────────── navigation ─────────────────────────

  function render() {
    $app.dataset.screen = S.screen;
    $app.innerHTML = screens[S.screen]();
    if (S.screen === 'admin' && S.tab === 'people' && S.admin) applyPeopleFilter();
    startCountdown();
    syncTelegram();
  }

  function go(screen) {
    if (screen !== 'chat') stopPolling();
    closeOverlay(false);
    S.screen = screen;
    render();
    window.scrollTo(0, 0);
  }

  function goHome() {
    if (!S.data || S.data.access !== 'ok') return S.data && S.data.isAdmin ? openAdmin() : go('denied');
    S.onboarding = false;
    go('home');
  }

  function isDirty() {
    const ta = $('#wl');
    return Boolean(ta && S.data && S.data.me && ta.value !== (S.data.me.wishlist || ''));
  }

  async function back() {
    if (overlayOpen()) return closeOverlay(false);
    if (S.screen === 'wishlist' && isDirty()) {
      const leave = await dialog('Вийти без збереження?', 'Зміни у вішлісті не збережено. Якщо вийдеш, вони зникнуть.', [
        { label: 'Залишитися', value: false, kind: 'primary' },
        { label: 'Вийти без збереження', value: true, kind: 'danger' },
      ]);
      if (!leave) return;
    }
    goHome();
  }

  function syncTelegram() {
    if (!inTelegram) return;
    const hasAccess = S.data && S.data.access === 'ok';
    const showBack =
      overlayOpen() ||
      (S.screen === 'wishlist' && !S.onboarding) ||
      S.screen === 'chat' ||
      (S.screen === 'admin' && hasAccess);
    try {
      if (showBack) tg.BackButton.show();
      else tg.BackButton.hide();
      if (tgAtLeast('7.0') && tg.SettingsButton) {
        if (S.data && S.data.isAdmin && S.screen !== 'admin') tg.SettingsButton.show();
        else tg.SettingsButton.hide();
      }
    } catch {}
  }

  async function openAdmin() {
    S.admin = null;
    go('admin');
    S.admin = await api.admin.state();
    if (S.screen === 'admin') render();
  }

  async function openChat(role) {
    S.chat = { role, messages: [] };
    go('chat');
    await refreshChat(true);
    if (role === 'recipient') S.data.unread.fromRecipient = 0;
    else S.data.unread.fromSanta = 0;
    if (!api.isDemo) pollTimer = setInterval(() => refreshChat().catch(() => {}), 12000);
  }

  async function refreshChat(force) {
    const { messages } = await api.thread(S.chat.role);
    if (S.screen !== 'chat') return;
    const changed = force || messages.length !== S.chat.messages.length;
    S.chat.messages = messages;
    const box = $('#msgs');
    if (box && changed) {
      box.innerHTML = chatHtml();
      window.scrollTo(0, document.body.scrollHeight);
    }
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function openScreen(name) {
    if (name === 'admin') return openAdmin();
    if (name === 'chat-recipient') return openChat('recipient');
    if (name === 'chat-santa') return openChat('santa');
    if (name === 'wishlist' && qs.get('onboarding')) S.onboarding = true;
    if (name === 'reveal' && !(S.data.recipient)) return go('home');
    if (screens[name]) return go(name);
    go('home');
  }

  function routeAfterLogin() {
    if (S.data.game.drawn && S.data.recipient && !S.data.recipient.viewed) {
      S.revealOpen = false;
      return go('reveal');
    }
    go('home');
  }

  // ───────────────────────── actions ─────────────────────────

  const actions = {
    home: goHome,
    back,
    admin: openAdmin,
    reload: () => location.reload(),
    'close-sheet': () => closeOverlay(false),

    'dev-as': (el) => {
      sessionStorage.setItem('dev-as', el.dataset.id);
      sessionStorage.setItem('dev-as-username', el.dataset.username || '');
      location.href = location.pathname;
    },
    'dev-switch': () => {
      sessionStorage.removeItem('dev-as');
      sessionStorage.removeItem('dev-as-username');
      location.href = location.pathname;
    },

    async 'save-name'(btn) {
      const full = `${$('#fn').value.trim()} ${$('#ln').value.trim()}`.trim();
      if (full.split(/\s+/).length < 2) return toast('Вкажи і ім’я, і прізвище', true);
      await busy(btn, async () => {
        S.data = await api.saveProfile(full);
      });
      haptic('success');
      requestWriteAccess();
      if (S.data.game.drawn) return routeAfterLogin();
      S.onboarding = true;
      go('wishlist');
    },

    'edit-wishlist': () => {
      S.onboarding = false;
      go('wishlist');
    },
    'wl-insert': (el) => {
      const ta = $('#wl');
      if (!ta) return;
      const base = ta.value.replace(/\s*$/, '');
      ta.value = (base ? base + '\n' : '') + '• ' + el.dataset.text;
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      updateWishlistMeta();
      haptic('light');
    },
    async 'save-wishlist'(btn) {
      const ta = $('#wl');
      const text = ta ? ta.value : S.data.me.wishlist;
      await busy(btn, async () => {
        S.data = await api.saveWishlist(text);
      });
      haptic('success');
      toast('Лист Миколаю збережено!');
      goHome();
    },
    'skip-wishlist': goHome,

    async 'open-gift'() {
      if (S.revealOpen) return;
      S.revealOpen = true;
      api
        .markViewed()
        .then(() => (S.data.recipient.viewed = true))
        .catch((e) => console.warn(e));
      const root = $('#reveal');
      const cta = $('#reveal-cta');
      if (!root) return render();
      if (cta) cta.classList.add('is-waiting');
      await window.Reveal.play(root, {
        haptic,
        onShown: () => {
          if (!cta || !cta.isConnected) return;
          cta.dataset.action = 'home';
          cta.innerHTML = 'Подивитися вішліст';
          cta.classList.remove('is-waiting');
          cta.classList.add('rv-cta-in');
        },
      });
    },

    'chat-recipient': () => openChat('recipient'),
    'chat-santa': () => openChat('santa'),

    tab: (el) => {
      S.tab = el.dataset.tab;
      render();
    },
    filter: (el) => {
      S.filter = el.dataset.filter;
      document.querySelectorAll('[data-action="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      applyPeopleFilter();
    },

    async 'wl-add'(btn) {
      const text = $('#wl-add').value;
      if (!text.trim()) return toast('Введи хоча б один @username', true);
      const res = await busy(btn, () => api.admin.addWhitelist(text));
      S.admin = res.state;
      const { added, skipped, invalid } = res.result;
      render();
      if (invalid.length) {
        $('#wl-add').value = invalid.join('\n');
        toast(`Додано: ${added.length}. Не розпізнано: ${invalid.join(', ')}`, true);
      } else {
        haptic('success');
        toast(`Додано: ${added.length}${skipped.length ? ` · уже були: ${skipped.length}` : ''}`);
      }
    },

    person(el) {
      const p = S.admin.participants.find((x) => x.id === Number(el.dataset.id));
      if (!p) return;
      const i = S.admin.participants.indexOf(p);
      const joined = p.joinedAt ? `Зайшов(-ла) ${esc(fmtDate(p.joinedAt))}` : 'Ще не відкривав(-ла) застосунок';
      openSheet(
        `<div class="media"><span class="avatar avatar--${i % 3}" style="width:52px;height:52px;font-size:18px">${esc(initials(p.name))}</span>
          <div class="media__body"><div class="display" style="font-size:19px">${esc(p.name)}</div><span class="hint small">${personSub(p)}</span></div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${statusPills(p)}</div>
        <div class="hint small">${joined}${p.tgId ? ` · Telegram ID ${esc(p.tgId)}` : ''}</div>
        ${p.username ? `<a class="btn btn--soft" href="https://t.me/${esc(p.username)}" data-ext>${I.send}Написати в Telegram</a>` : ''}
        <button class="btn btn--danger-soft" data-action="remove" data-id="${p.id}">${I.trash}Видалити зі списку</button>
        <button class="btn btn--link" data-action="close-sheet">Закрити</button>`,
        { label: p.name },
      );
    },

    async remove(btn) {
      const id = Number(btn.dataset.id);
      const p = S.admin.participants.find((x) => x.id === id);
      const extra = p && p.inChain ? 'Ланцюжок з’єднається автоматично: Миколай цієї людини отримає нового підопічного.' : 'Людина більше не зможе зайти в застосунок.';
      if (!(await confirmDialog(`Видалити ${p ? p.name : 'учасника'}?`, extra, 'Видалити', true))) return;
      S.admin = await api.admin.remove(id);
      render();
      toast('Видалено');
    },

    async remind(btn) {
      const n = S.admin.participants.filter((p) => p.status === 'no_wishlist').length;
      const inSheet = overlayOpen();
      if (!inSheet && !(await confirmDialog('Нагадати у боті?', `${n} ${plural(n, ['учасник', 'учасники', 'учасників'])} без вішліста отримають повідомлення від бота.`, 'Надіслати'))) return;
      const res = await busy(btn, () => api.admin.remind());
      S.admin = res.state;
      const { sent, total } = res.result;
      if (!total) toast('Усі вже заповнили вішліст 🎉');
      else if (!sent) toast('Бот не зміг надіслати: його не підключено або учасники не запускали бота', true);
      else toast(sent === total ? `Нагадали ${sent} ${plural(sent, ['учаснику', 'учасникам', 'учасникам'])} 🔔` : `Надіслано ${sent} з ${total}`);
      if (inSheet && btn.isConnected) {
        btn.disabled = true;
        btn.innerHTML = `${I.check}Нагадування надіслано`;
      } else render();
    },

    'draw-sheet': drawSheet,
    async draw(btn) {
      S.admin = await busy(btn, () => api.admin.draw());
      closeOverlay(false);
      haptic('success');
      if (S.data && S.data.access === 'ok') S.data = await api.me();
      render();
      toast('Жеребкування відбулося! 🎄');
    },

    'redraw-sheet': redrawSheet,
    async redraw(btn) {
      const phrase = $('#redraw-word').value.trim().toUpperCase();
      if (phrase !== S.admin.redrawPhrase) return toast(`Введи «${S.admin.redrawPhrase}» для підтвердження`, true);
      S.admin = await busy(btn, () => api.admin.draw(phrase));
      closeOverlay(false);
      haptic('success');
      if (S.data && S.data.access === 'ok') S.data = await api.me();
      render();
      toast('Нове жеребкування проведено');
    },

    async 'chain-insert'(btn) {
      S.admin = await busy(btn, () => api.admin.insert(Number(btn.dataset.id)));
      render();
      toast('Додано в ланцюжок');
    },

    async 'save-settings'(btn) {
      const body = {
        budget: $('#s-budget').value,
        exchange: $('#s-exchange').value,
        place: $('#s-place').value,
        notes: $('#s-notes').value,
      };
      S.admin = await busy(btn, () => api.admin.settings(body));
      if (S.data) {
        const { budget, exchange, place = '', notes } = S.admin.settings;
        S.data.rules = { budget, exchange, place, notes };
      }
      render();
      haptic('success');
      toast('Правила збережено');
    },

    async csv() {
      const url = api.admin.csvUrl();
      if (url && tgAtLeast('8.0') && tg.downloadFile) return tg.downloadFile({ url, file_name: 'mykolai-pairs.csv' });
      const blob = await api.admin.csvBlob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'mykolai-pairs.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    async 'copy-pairs'() {
      const text = S.admin.pairs
        .map((p) => `${p.giver.name}${p.giver.username ? ` (@${p.giver.username})` : ''} → ${p.receiver.name}${p.receiver.username ? ` (@${p.receiver.username})` : ''}`)
        .join('\n');
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast('Список пар скопійовано');
    },
  };

  async function sendChat() {
    const input = $('#msg');
    const text = input.value.trim();
    if (!text) return;
    const btn = $('.send-btn');
    const res = await busy(btn, () => api.sendMessage(S.chat.role, text));
    input.value = '';
    autoGrow(input);
    S.chat.messages = res.messages;
    $('#msgs').innerHTML = chatHtml();
    window.scrollTo(0, document.body.scrollHeight);
    haptic('light');
  }

  function updateWishlistMeta() {
    const ta = $('#wl');
    if (!ta) return;
    const c = $('#wl-count');
    const st = $('#wl-state');
    if (c) c.textContent = `${ta.value.length} / ${WL_MAX}`;
    if (st) st.innerHTML = wlStateHtml(isDirty());
  }

  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 3, 140) + 'px';
  }

  document.addEventListener('click', (e) => {
    if (e.target.matches && e.target.matches('[data-scrim]')) return closeOverlay(false);
    const link = e.target.closest('a[data-ext]');
    if (link) {
      e.preventDefault();
      return openLink(link.href);
    }
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    Promise.resolve()
      .then(() => fn(el, e))
      .catch(showError);
  });

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target.dataset.form;
    if (form === 'chat') sendChat().catch(showError);
    if (form === 'name') actions['save-name']($('[data-action="save-name"]')).catch(showError);
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'msg' && e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
      e.preventDefault();
      sendChat().catch(showError);
    }
    if (e.key === 'Escape' && overlayOpen()) closeOverlay(false);
  });

  document.addEventListener('input', (e) => {
    const id = e.target.id;
    if (id === 'wl') updateWishlistMeta();
    if (id === 'msg') autoGrow(e.target);
    if (id === 'people-q') {
      S.query = e.target.value;
      applyPeopleFilter();
    }
    if (id === 's-exchange') $('#s-exchange-hint').innerHTML = exchangeHint(parseExchange(e.target.value));
    if (id === 'redraw-word') {
      const ok = e.target.value.trim().toUpperCase() === S.admin.redrawPhrase;
      const btn = $('#redraw-btn');
      btn.disabled = !ok;
      btn.classList.toggle('btn--locked', !ok);
      btn.classList.toggle('btn--danger', ok);
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (S.screen === 'wishlist' && isDirty()) e.preventDefault();
  });

  if (inTelegram) {
    tg.BackButton.onClick(() => back().catch(showError));
    if (tg.SettingsButton) tg.SettingsButton.onClick(() => openAdmin().catch(showError));
  }

  // ───────────────────────── boot ─────────────────────────

  async function boot() {
    applyColors();
    render();
    if (tg) {
      try {
        tg.ready();
        tg.expand();
        if (tgAtLeast('7.7')) tg.disableVerticalSwipes();
      } catch {}
    }

    const demo = qs.get('demo');
    if (demo) api = window.DemoApi.create(demo);
    else if (inTelegram) api = window.Api.create({ initData: tg.initData });
    else {
      const cfg = await window.Api.config().catch(() => null);
      if (!cfg || !cfg.devMode) return go('outside');
      const as = qs.get('as') || sessionStorage.getItem('dev-as');
      if (!as) {
        S.devUsers = (await window.Api.devUsers()).users;
        return go('dev');
      }
      api = window.Api.create({ devUserId: as, devUsername: qs.get('as_username') || sessionStorage.getItem('dev-as-username') || '' });
    }

    try {
      S.data = await api.me();
    } catch (e) {
      S.error = e.message;
      return go('error');
    }

    const forced = qs.get('screen');
    if (forced) return openScreen(forced);
    if (S.data.access !== 'ok') return S.data.isAdmin ? openAdmin() : go('denied');
    if (!S.data.me.fullName) return go('name');
    requestWriteAccess();
    routeAfterLogin();
  }

  /** The bot can only message people who allowed it; ask once inside Telegram. */
  function requestWriteAccess() {
    if (!tgAtLeast('6.9')) return;
    const u = tg.initDataUnsafe && tg.initDataUnsafe.user;
    if (!u || u.allows_write_to_pm || localStorage.getItem('write-access-asked')) return;
    localStorage.setItem('write-access-asked', '1');
    try {
      tg.requestWriteAccess(() => {});
    } catch {}
  }

  boot().catch((e) => {
    S.error = e.message;
    go('error');
  });
})();
