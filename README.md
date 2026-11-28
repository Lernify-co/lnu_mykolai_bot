# Таємний Миколай: Telegram Mini App

Secret Santa for the ЛНУ Student Government (20–50 people). It's a Telegram Mini App plus a small bot that sends notifications and relays the anonymous chat. It runs on **Vercel** (static `public/` + one serverless function) with a **Supabase** Postgres database. The bot receives messages by **webhook**, so nothing has to run 24/7. The only dependency is the `postgres` driver.

```
npm install
npm run seed      # fictional demo participants (DEV_MODE only; add -- --reset to wipe)
npm start         # http://localhost:3000
npm test          # draw-algorithm and initData tests
npm run webhook   # point the bot at WEBAPP_URL/api/telegram and set the menu button
```

Every command needs `DATABASE_URL` in `.env` (see `.env.example`). For local work, use a separate Supabase project or a local Postgres, not the production database.

- `http://localhost:3000/?demo=pre|post|new|denied` is a demo that runs with no backend
- `http://localhost:3000/`: without `BOT_TOKEN` the server runs in **DEV_MODE**, so you can pick which participant to log in as. In DEV_MODE the admin is Telegram ID 1001.

## Deploying (Vercel + Supabase)

1. **Supabase:** create a project in **Central EU (Frankfurt)**, the same region as the Vercel function (`fra1` in `vercel.json`), and save the database password. In **Connect**, copy the **Transaction pooler** connection string (port 6543) and put your password into it. The tables are created automatically on the first request.
2. **Vercel:** import the GitHub repo. Set **Application Preset** to **Other** (`vercel.json` configures the rest). Under **Environment Variables**, add:
   - `DATABASE_URL`: the Supabase string from step 1
   - `BOT_TOKEN`: from @BotFather
   - `ADMIN_IDS`: the organizers, comma-separated: numeric Telegram IDs (@userinfobot shows them) and/or `@usernames`, e.g. `412345678, @oleksa212`. A `@username` admin is bound to the first Telegram account that opens the app with it, so renaming or a reused username can't move admin rights. To re-bind one, run `DELETE FROM admin_bindings WHERE username = 'name';` in Supabase.
   - `WEBAPP_URL`: the project's address, e.g. `https://lnu-mykolai-bot.vercel.app` (you can add it after the first deploy, then redeploy)
3. **Bot webhook:** put the same `BOT_TOKEN` and `WEBAPP_URL` in your local `.env` and run `npm run webhook` once. It points Telegram at `WEBAPP_URL/api/telegram` (protected by a secret derived from the token) and sets the «Миколай» menu button. Run it again whenever `WEBAPP_URL` changes.
4. Open the bot, press /start, tap «Миколай», and add the team in the admin tab «Доступ».

`GET /healthz` returns `ok`. In production (`BOT_TOKEN` set, `DEV_MODE` not set) you can't open the app as someone else, and `npm run seed` refuses to run.

Notes:
- Vercel shuts the function down when idle. That's fine: Telegram's webhook and the Mini App's requests wake it, and the first request after a pause takes about a second longer.
- Only one place can receive the bot's updates at a time. If you run `npm run webhook` with a local ngrok URL for testing, run it again with the Vercel URL afterwards.
- If a participant never pressed /start in the bot, Telegram won't let the bot message them. The app asks for permission (`requestWriteAccess`) the first time it opens.
- The tables live in Supabase's `public` schema with row-level security enabled and no policies, so Supabase's REST API can't read them. The app connects to Postgres directly.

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
api/     index.js (Vercel function: all /api/* and /healthz)
server/  index.js (local HTTP + static)  api.js (routes)  game.js (logic)  draw.js (algorithm)
         auth.js (initData HMAC check)  bot.js (Bot API + webhook, console stub without a token)  db.js (Postgres)
scripts/ seed.js (demo data)  set-webhook.js (npm run webhook)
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
