/* Line icons (24×24, stroke = currentColor). Usage: Icons.gift, Icons.svg('gift', 18). */
(function () {
  const P = {
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    incognito: '<path d="M3 11h18"/><path d="M6 11l2-6h8l2 6"/><circle cx="7.5" cy="16" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/><path d="M10 16h4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="M16 15h2"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
    alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
    snowflake: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9 3.5l3 2 3-2M9 20.5l3-2 3 2"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5L4 12z"/>',
    shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4"/><path d="M18 4l3 3-3 3M18 14l3 3-3 3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    userPlus: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',
  };

  const svg = (name, size = 24, extra = '') =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${P[name] || ''}</svg>`;

  const Icons = { svg };
  for (const name of Object.keys(P)) Icons[name] = svg(name, 20);

  /* Illustrations (colors come from CSS variables of the active scheme) */
  Icons.hat = (w = 46, cls = 'hat') =>
    `<svg class="${cls}" width="${w}" height="${Math.round(w * 0.875)}" viewBox="0 0 64 56" aria-hidden="true"><path d="M8 40C14 14 34 4 52 12c-6 6-8 16-6 28z" fill="var(--red-deep)"/><rect x="4" y="37" width="48" height="13" rx="6.5" fill="#fff"/><circle cx="54" cy="13" r="7" fill="#fff"/></svg>`;

  Icons.present = (size = 120) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="rgba(255,255,255,0.14)"/><rect x="30" y="52" width="60" height="44" rx="6" fill="var(--green)"/><rect x="26" y="40" width="68" height="16" rx="5" fill="#1E8A52"/><rect x="55" y="40" width="10" height="56" fill="var(--gold)"/><path d="M60 40c-6-12-20-14-20-5 0 6 12 6 20 5zM60 40c6-12 20-14 20-5 0 6-12 6-20 5z" fill="none" stroke="var(--gold)" stroke-width="5" stroke-linejoin="round"/><path d="M22 28l2 5 5 2-5 2-2 5-2-5-5-2 5-2z M98 22l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="var(--gold)"/></svg>`;

  /* Scalloped snow edge at the bottom of every red hero */
  Icons.scallop = () =>
    '<svg class="scallop" aria-hidden="true" viewBox="0 0 390 26" preserveAspectRatio="none"><path d="M0 26V10 Q16 26 32 10 Q48 22 64 10 Q80 26 96 10 Q112 22 128 10 Q144 26 160 10 Q176 22 192 10 Q208 26 224 10 Q240 22 256 10 Q272 26 288 10 Q304 22 320 10 Q336 26 352 10 Q368 22 384 10 Q400 26 416 10 V26Z"/></svg>';

  window.Icons = Icons;
})();
