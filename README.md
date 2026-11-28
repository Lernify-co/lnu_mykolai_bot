# Таємний Миколай: Telegram Mini App

Secret Santa for the ЛНУ Student Government (20–50 people). It's a Telegram Mini App plus a small bot that sends notifications and relays the anonymous chat. It has **no dependencies**: Node ≥ 22.13 with the built-in `node:sqlite`, `node:http` and `fetch`.

```
npm run seed      # fictional demo participants (dev only; add -- --reset to wipe)
npm start         # http://localhost:3000
npm test          # draw-algorithm tests
```

- `http://localhost:3000/?demo=pre|post|new|denied` is a demo that runs with no backend
- `http://localhost:3000/`: without `BOT_TOKEN` the server runs in **DEV_MODE**, so you can pick which participant to log in as. In DEV_MODE the admin is Telegram ID 1001.

## Adding the bot later

1. Create a bot in @BotFather and copy the token.
2. `cp .env.example .env`, then fill in `BOT_TOKEN`, `WEBAPP_URL` (a public **HTTPS** address) and `ADMIN_IDS` (the organizer's Telegram ID; @userinfobot shows it).
3. In @BotFather → *Bot Settings → Configure Mini App*, set the same URL (optional: the server also sets the menu button by itself).
4. `npm run start`. For local testing over HTTPS, use `cloudflared tunnel --url http://localhost:3000` or ngrok.
5. **Before production**, delete `data/` (it holds the demo data) and make sure `DEV_MODE` is not enabled.

**Deploying with Docker** (any VPS, Fly.io, Railway, and similar):

```
docker build -t mykolai .
docker run -d --name mykolai -p 3000:3000 -v mykolai-data:/data \
  -e BOT_TOKEN=... -e WEBAPP_URL=https://your-domain -e ADMIN_IDS=123456789 mykolai
```

Put it behind HTTPS (Caddy, nginx, or the platform's TLS). `GET /healthz` returns `ok`. In production (`DEV_MODE=0`) you can't open the app as someone else.

The bot uses long polling, so it doesn't need a webhook. If a participant never pressed /start in the bot, Telegram won't let the bot message them. The app asks for permission (`requestWriteAccess`) the first time it opens.

## How it maps to the spec

| Spec item | Where |
|---|---|
| Whitelist by @username / ID, bound to an immutable Telegram ID on first login | `server/game.js → login()`, `parseWhitelist()` |
| Stub screen «Доступ лише для команди Студентського уряду» | screen `denied` |
| First and last name (from the organizer's list, or entered on first login) | screen `name`. In the admin panel: `@user Ім'я Прізвище` |
| Wishlist: free text, lists, emoji, clickable links, editable any time | screen `wishlist`, `rich()` in `app.js` |
| «Твій підопічний оновив вішліст!» push to the giver (10-min anti-spam cooldown) | `saveWishlist()` |
| Draw runs only manually, notification to everyone | `runDraw()` + `broadcast()` |
| **One Hamiltonian cycle**: Fisher–Yates + U1→U2→…→UN→U1 | `server/draw.js`, tests in `test/` |
| Re-draw blocked: you must type «ПЕРЕЗАПУСТИТИ» | `runDraw(confirm)` + admin danger zone |
| Recipient screen: name, clickable @username, current wishlist | `recipientHero()`, `homeAfter()` |
| Admin: add/remove from the whitelist, statuses (Не зайшов / Без вішліста / Готовий) | admin tabs «Учасники» (tap a row to remove) and «Доступ» |
| Bot reminder to everyone with an empty wishlist | `POST /api/admin/remind` → `remindNoWishlist()` |
| Warning before the draw (who didn't join / has no wishlist) | admin tab «Гра» |
| Master View of pairs + "viewed" status, CSV export, copy | admin tab «Пари» |
| Rules block (budget, exchange date, place), editable by the admin | `ruleTiles()`, admin tab «Гра» |
| Anonymous chat (optional in the spec, done): bot relays on its own behalf, reply via reply-to or in the app | `sendMessage()`, `relayReply()`, screen `chat` |

Extras that help in real life:
- Removing a participant **after** the draw doesn't break the cycle (G→X→R becomes G→R, and only G gets a new recipient).
- Anyone who joins after the draw can be **added to the chain** without restarting it (G→R becomes G→X→R).
- A countdown to the exchange on the home screen, parsed from the «Обмін» text (e.g. «6 грудня, 18:00»).

## Structure

```
server/  index.js (HTTP + static)  api.js (routes)  game.js (logic)  draw.js (algorithm)
         auth.js (initData HMAC check)  bot.js (Bot API, console stub without a token)  db.js (SQLite)
public/  index.html  css/app.css (all styles and color tokens)
         js/app.js (UI)  js/icons.js (icons + illustrations)  js/api.js (HTTP)  js/demo.js (demo with no backend)
```

## Design language («Санта-експрес»)

- **Red hero** with falling snow and a scalloped snow edge at the top of the main screens; full-red screens for «no access» and the gift reveal.
- **White cards** on warm paper (`.card`), with a tilted label (`.tag`) naming the card.
- **Green** (`.btn`) is the main action, pinned in the bottom bar (`.footer`); **red** with a 3D edge (`.btn--red`) is the big one-off action (the draw); **soft** (`.btn--soft`) is secondary.
- Rule tiles (budget / exchange / place) in green, red and gold.
- Display font: Unbounded (titles, buttons, numbers). Body: the system font.
- Colors are CSS variables in `public/css/app.css`. The app is light-only: it ignores Telegram's and the OS dark mode.
- Inside Telegram the native header is painted red and the native Back / Settings buttons are used; in a browser the app draws its own top bar.

## Branding (Student Government logo)

Put the logo at `public/assets/logo.svg` and set `LOGO = 'assets/logo.svg'` at the top of `public/js/app.js`. Until then the hero shows a gift icon in the logo slot.
