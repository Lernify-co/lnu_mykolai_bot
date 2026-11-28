/*
 * «Розкриття пари» — the after-draw reveal, as a three-act motion sequence:
 *
 *   idle    the gift floats in a pulsing golden glow, sparkles twinkle, light rays turn slowly
 *   charge  (≈950 ms) title and hint slip away, the gift shakes harder and harder,
 *           the glow swells, haptics build from light to heavy, the gift crouches
 *   burst   the lid is blown off and spins away, a beam of light shoots out of the box,
 *           white flash, double shockwave, a spray of stars, confetti cannons from both corners
 *   shown   the avatar springs out, the Santa hat drops onto it, the name assembles
 *           letter by letter and glows, then the @handle, the secret line and the rule chips
 *   done    rays drift to the avatar, a soft confetti rain, the main button morphs
 *
 * CSS lives in app.css («reveal» section); particles use the Web Animations API.
 * With prefers-reduced-motion the final state is shown at once.
 */
(function () {
  const I = window.Icons;
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#FFFFFF', '#F3C14B', '#1E8A52', '#FFB3BE', '#FFE08A', '#7FD3A6'];

  const initials = (name) =>
    String(name || '?').replace('@', '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  const firstName = (name) => {
    const s = String(name || '').trim();
    return s.startsWith('@') ? s : s.split(/\s+/)[0] || '';
  };

  function giftSvg() {
    return `<svg class="gx" viewBox="0 0 200 200" aria-hidden="true">
      <g class="gx-box">
        <rect x="42" y="92" width="116" height="88" rx="10" fill="var(--green)"/>
        <rect x="42" y="92" width="116" height="12" fill="rgba(0,0,0,.14)"/>
        <rect x="92" y="92" width="16" height="88" fill="var(--gold)"/>
      </g>
      <g class="gx-lid">
        <rect x="34" y="70" width="132" height="28" rx="8" fill="#1E8A52"/>
        <rect x="92" y="70" width="16" height="28" fill="var(--gold)"/>
        <path d="M100 70c-10-22-36-26-36-9 0 11 22 11 36 9zM100 70c10-22 36-26 36-9 0 11-22 11-36 9z" fill="none" stroke="var(--gold)" stroke-width="8" stroke-linejoin="round"/>
        <circle cx="100" cy="69" r="7" fill="var(--gold)"/>
      </g>
    </svg>`;
  }

  function nameLetters(name) {
    let i = 0;
    return String(name || '')
      .trim()
      .split(/\s+/)
      .map((word) => `<span class="rv-w">${Array.from(word).map((ch) => `<span class="rv-l" style="--i:${i++}">${esc(ch)}</span>`).join('')}</span>`)
      .join(' ');
  }

  /** Markup for the whole reveal screen body. `opened` renders the final state with no motion. */
  function markup(r, rules, { opened = false, flakes = '' } = {}) {
    const chips = [rules.budget, rules.exchange, rules.place].filter(Boolean);
    const link = r.username
      ? `<a class="handle-pill" href="https://t.me/${esc(r.username)}" data-ext>@${esc(r.username)} ${I.chevron}</a>`
      : r.tgId
        ? `<a class="handle-pill" href="tg://user?id=${esc(r.tgId)}">Профіль у Telegram ${I.chevron}</a>`
        : '';
    const twinkles = [
      [8, 18, 0], [86, 10, 0.5], [92, 64, 1.1], [4, 72, 1.5], [50, -4, 0.8],
    ].map(([x, y, d]) => `<span class="rv-tw" style="left:${x}%;top:${y}%;--d:${d}s"></span>`).join('');

    return `<div class="redscreen rv ${opened ? 'is-burst is-shown is-done is-static' : ''}" id="reveal">
      ${flakes}
      <div class="rv-rays" aria-hidden="true"></div>
      <div class="rv-flash" aria-hidden="true"></div>
      <div class="rv-fx" aria-hidden="true"></div>
      <div class="rv-stack">
        <div class="rv-idle">
          <h1 class="display rv-title">Жеребкування<br>відбулося!</h1>
          <button type="button" class="rv-gift" data-action="open-gift" aria-label="Розгорнути подарунок">
            <span class="rv-float">
              <span class="rv-glow"></span>
              <span class="rv-disc"></span>
              ${twinkles}
              <span class="rv-shake"><span class="rv-beam"></span>${giftSvg()}</span>
            </span>
          </button>
          <div class="rv-hint"><div class="title" style="font-size:17px">Торкнись подарунка</div><div style="font-size:14px;opacity:.9">Розгорнути можна лише раз — смакуй момент</div></div>
        </div>
        <div class="rv-card">
          <div class="eyebrow">Ти даруєш подарунок…</div>
          <div class="rv-avatar-wrap">
            <span class="rv-hatdrop">${I.hat(52)}</span>
            <div class="big-avatar rv-avatar">${esc(initials(r.name))}</div>
          </div>
          <div class="recipient__name rv-name" aria-label="${esc(r.name)}"><span aria-hidden="true">${nameLetters(r.name)}</span></div>
          ${link}
          <div class="secret">${I.incognito} Це таємниця — ${esc(firstName(r.name))} не знає, хто дарує подарунок</div>
          ${chips.length ? `<div class="rule-chips">${chips.map((c, i) => `<span style="--i:${i}">${esc(c)}</span>`).join('')}</div>` : ''}
        </div>
      </div>
    </div>`;
  }

  // ───────── particles ─────────

  function centerOf(root, el) {
    const a = root.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2 };
  }

  function piece(fx, cls, size, color) {
    const el = document.createElement('span');
    el.className = 'rv-p ' + cls;
    el.style.width = size[0] + 'px';
    el.style.height = size[1] + 'px';
    el.style.marginLeft = -size[0] / 2 + 'px';
    el.style.marginTop = -size[1] / 2 + 'px';
    el.style.background = color;
    fx.appendChild(el);
    return el;
  }

  function run(el, frames, opts) {
    const anim = el.animate(frames, { fill: 'forwards', ...opts });
    anim.onfinish = () => el.remove();
    return anim;
  }

  function shockwave(fx, c) {
    [[0, 4, 9, 700], [110, 2, 13, 900]].forEach(([delay, border, scale, duration]) => {
      const el = piece(fx, 'rv-ring', [60, 60], 'transparent');
      el.style.borderWidth = border + 'px';
      el.style.left = c.x + 'px';
      el.style.top = c.y + 'px';
      run(el, [{ transform: 'scale(.2)', opacity: 1 }, { transform: `scale(${scale})`, opacity: 0 }], {
        duration,
        delay,
        easing: 'cubic-bezier(.1,.7,.3,1)',
      });
    });
  }

  function sparks(fx, c) {
    for (let i = 0; i < 46; i++) {
      const a = (Math.PI * 2 * i) / 46 + rand(-0.12, 0.12);
      const d = rand(120, 320);
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d - 30;
      const kind = i % 3;
      const star = Math.round(rand(12, 22));
      const el =
        kind === 0
          ? piece(fx, 'rv-star', [star, star], pick(['#FFFFFF', '#F3C14B', '#FFE08A']))
          : kind === 1
            ? piece(fx, 'rv-dot', [7, 7], pick(COLORS))
            : piece(fx, 'rv-streak', [3, 22], pick(['#FFFFFF', '#FFE08A']));
      el.style.left = c.x + 'px';
      el.style.top = c.y + 'px';
      const deg = (a * 180) / Math.PI + 90;
      const spin = kind === 2 ? deg : rand(-200, 200);
      run(
        el,
        [
          { transform: `translate(0,0) rotate(${kind === 2 ? deg : 0}deg) scale(.2)`, opacity: 1 },
          { transform: `translate(${dx * 0.75}px,${dy * 0.75}px) rotate(${spin}deg) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy + 70}px) rotate(${spin * 1.3}deg) scale(.3)`, opacity: 0 },
        ],
        { duration: rand(900, 1500), easing: 'cubic-bezier(.12,.8,.3,1)' },
      );
    }
  }

  /** Paper confetti fired from the bottom corners, with gravity, drag and a paper flutter. */
  function cannons(fx) {
    const W = fx.clientWidth;
    const H = fx.clientHeight;
    const g = 0.0013;
    [-1, 1].forEach((side) => {
      const x0 = side < 0 ? -10 : W + 10;
      const y0 = H * 0.9;
      for (let i = 0; i < 38; i++) {
        const theta = (rand(58, 82) * Math.PI) / 180;
        const v = rand(0.95, 1.45);
        const vx = -side * Math.cos(theta) * v * rand(0.7, 1.2);
        const vy = -Math.sin(theta) * v;
        const T = rand(2300, 3200);
        const spin = rand(0.3, 0.9) * (Math.random() < 0.5 ? -1 : 1);
        const flip = rand(0.6, 1.4);
        const shape = pick([['rv-paper', [8, 14]], ['rv-paper', [7, 10]], ['rv-dot', [8, 8]], ['rv-ribbon', [4, 20]]]);
        const el = piece(fx, shape[0], shape[1], pick(COLORS));
        el.style.left = x0 + 'px';
        el.style.top = y0 + 'px';
        const frames = [];
        for (let k = 0; k <= 16; k++) {
          const p = k / 16;
          const t = p * T;
          const drag = 1 - p * 0.45;
          const x = vx * t * drag;
          const y = vy * t + 0.5 * g * t * t * (0.55 + 0.45 * p);
          frames.push({
            transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(spin * t).toFixed(0)}deg) rotateX(${(flip * t * 0.5).toFixed(0)}deg)`,
            opacity: p > 0.82 ? (1 - p) / 0.18 : 1,
          });
        }
        run(el, frames, { duration: T, delay: rand(0, 160), easing: 'linear' });
      }
    });
  }

  function rain(fx, ms) {
    const W = fx.clientWidth;
    const H = fx.clientHeight;
    for (let i = 0; i < 46; i++) {
      const shape = pick([['rv-paper', [7, 12]], ['rv-dot', [6, 6]], ['rv-ribbon', [3, 16]]]);
      const el = piece(fx, shape[0], shape[1], pick(COLORS));
      const x = rand(0, W);
      const sway = rand(-50, 50);
      el.style.left = x + 'px';
      el.style.top = '-24px';
      const r = rand(-360, 360);
      run(
        el,
        [
          { transform: 'translate(0,0) rotate(0deg)', opacity: 0 },
          { transform: `translate(${sway}px,${H * 0.35}px) rotate(${r * 0.4}deg) rotateY(180deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${-sway * 0.5}px,${H * 0.7}px) rotate(${r * 0.7}deg) rotateY(360deg)`, opacity: 1, offset: 0.7 },
          { transform: `translate(${sway * 0.3}px,${H + 40}px) rotate(${r}deg) rotateY(540deg)`, opacity: 0 },
        ],
        { duration: rand(2800, 4600), delay: rand(0, ms), easing: 'linear' },
      );
    }
  }

  /** Plays the sequence. `haptic(kind)` gets 'light' | 'medium' | 'heavy' | 'success'. */
  async function play(root, { haptic = () => {}, onShown = () => {} } = {}) {
    if (reduceMotion() || !root.animate) {
      root.classList.add('is-burst', 'is-shown', 'is-done', 'is-static');
      haptic('success');
      onShown();
      return;
    }
    const fx = root.querySelector('.rv-fx');
    const gift = root.querySelector('.rv-shake');
    const c = centerOf(root, gift);
    root.style.setProperty('--cx', c.x + 'px');
    root.style.setProperty('--cy', c.y + 'px');

    // Act 1 · charge
    root.classList.add('is-charge');
    [[0, 'light'], [200, 'light'], [380, 'medium'], [540, 'medium'], [680, 'heavy'], [800, 'heavy'], [900, 'heavy']].forEach(([t, k]) =>
      setTimeout(() => haptic(k), t),
    );
    await sleep(950);

    // Act 2 · burst
    root.classList.add('is-burst');
    haptic('success');
    shockwave(fx, c);
    sparks(fx, c);
    cannons(fx);
    await sleep(380);

    // Act 3 · reveal
    root.classList.add('is-shown');
    await sleep(60);
    const avatar = root.querySelector('.rv-avatar-wrap');
    if (avatar) {
      const a = centerOf(root, avatar);
      root.style.setProperty('--cx', a.x + 'px');
      root.style.setProperty('--cy', a.y + 'px');
    }
    await sleep(1100);
    root.classList.add('is-done');
    onShown();
    rain(fx, 2200);
  }

  window.Reveal = { markup, play };
})();
