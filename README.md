# Flash USDT — user panel + admin panel

Buy Flash USDT with real USDT (TRC20 / BEP20). Minimum order **22 USDT**.
Rate default: **1 USDT = 9.7068 Flash USDT**, so **22 USDT = 213.55 Flash USDT**.
Change the rate anytime from the admin panel.

## Pages and URLs

After deploy you get one URL (for example `https://your-app.up.railway.app`):

| URL | What opens |
|---|---|
| `/` | User panel — landing page + buy flow (default) |
| `/admin` | Admin panel — wallets, rate, orders (password login) |

## User flow

1. Landing page → **Get started**
2. Enter amount (minimum 22 USDT) → sees Flash USDT amount instantly
3. Payment screen → shows the admin wallet address for the chosen network (TRC20 / BEP20), copy button + QR code
4. Upload payment screenshot + enter destination wallet address
5. Submit → server generates a **TX ID** (for example `TXF-8K3P2QX9`), order status **Processing**
6. Order can be tracked anytime on the landing page with the TX ID

## Admin flow (`/admin`)

- **Wallets** — add multiple USDT addresses for TRC20 and BEP20, label them, turn them on/off, delete, then **Save wallets**. Active wallets appear on the user payment screen.
- **Settings** — rate (Flash USDT per 1 USDT) and minimum amount, with a live preview (22 USDT = 213.55 Flash USDT at the default rate). Also a switch to delete/hide the **Order summary** card on the user panel — when off, no user can see it.
- **Orders** — every order with TX ID, amount, destination wallet and payment screenshot (click thumbnail to view full). Set status to Processing / Completed / Rejected. Users see the new status when they track their TX ID.
- **Overview** — total orders, processing, completed, USDT volume.

## Run locally

```bash
node server.js
# user panel:  http://localhost:3000/
# admin panel: http://localhost:3000/admin   password: admin123 (default)
```

No `npm install` needed — the server uses only built-in Node.js modules.

## Deploy on Railway

1. Push this folder to a GitHub repository.
2. Railway → **New Project → Deploy from GitHub repo** → select the repo.
3. Railway detects `package.json` / `railway.json` and runs `node server.js`. It sets `PORT` automatically.
4. In **Variables**, set:
   - `ADMIN_PASSWORD` — a strong password of your choice (default `admin123` only for first test)
   - `ADMIN_TOKEN_SECRET` — any long random string (optional)
5. Open your Railway URL: `/` is the user panel, `/admin` is the admin panel.
6. Sign in to `/admin`, add your real TRC20 and BEP20 wallet addresses, activate them, and press **Save wallets**. Until a wallet is added, the payment screen shows a sorry/not-available message and no address is shown — there are no default or fake wallets.

### Data note

Settings and orders are saved in `data/db.json` on the server. On Railway the filesystem is kept while the app is running, but a redeploy can reset it. For permanent storage, attach a Railway **Volume** mounted at `data/` (or move `data/db.json` to a database later). Payment screenshots are stored with each order as a compressed image (max about 3 MB).

Before accepting real payments:
- Change `ADMIN_PASSWORD` (see above)
- Add and activate your real TRC20 and BEP20 wallet addresses in `/admin` (payments stay unavailable until you do, by design)
- Test one small order end-to-end: buy flow → admin sees screenshot → set Completed → track TX ID shows Completed

## API

| Method | Route | Description |
|---|---|---|
| GET | `/api/settings` | Public rate, minimum, active wallets |
| POST | `/api/orders` | Create order (amount, networks, destination wallet, screenshot) → returns TX ID |
| GET | `/api/orders/track?txId=TXF-XXXX` | Track order by TX ID |
| POST | `/api/admin/login` | `{password}` → admin token (24h) |
| GET | `/api/admin/settings` / `orders` | Admin data (token required) |
| POST | `/api/admin/settings` | Save rate, minimum and wallets |
| PATCH | `/api/admin/orders/:id` | Update order status |
| DELETE | `/api/admin/orders/:id` | Delete order (user can no longer track it) |

## Design

Built with the [unslop](https://github.com/heydamir/unslop) method by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0: quiet ink-ledger chrome, one teal accent (the USDT colour), mono tabular figures, and a receipt-style exchange ticket as the signature detail. No gradients, glows, or emoji icons — Lucide-style inline SVG throughout.
