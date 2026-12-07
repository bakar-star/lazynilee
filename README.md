# LaZy Nile

Static campus-errand web app (`index.html` + `admin.html`, shared `core.js`/`icons.js`/`styles.css`)
backed by Firebase Auth + Cloud Firestore. Deployed on GitHub Pages from `main`.

## Firebase setup checklist

In the Firebase Console for project `lazy-nile`:

1. **Firestore Database** created.
2. **Authentication → Sign-in method → Email/Password enabled** — the app signs users in as
   `<username>@lazynile.app`.
3. **Authentication → Settings → Authorized domains** includes `bakar-star.github.io`
   (and `localhost` for local dev).
4. **Security rules published** — see below. The repo file alone changes nothing live.

## Firestore rules

`firestore.rules` (drafted from the app's actual queries/writes) + `firebase.json`.
Deploy either way:

```sh
npm install -g firebase-tools
firebase login
firebase use lazy-nile
firebase deploy --only firestore:rules
```

…or paste the contents of `firestore.rules` into
**Firestore Database → Rules → Publish**. Publishing takes effect immediately —
test signup/login/order/chat with a throwaway account right after.

The rules enforce: own-profile-only user writes (no self-promotion to admin/
verified/suspended flags), admin-only settings/settlements/audit reads,
participant-only chat + contacts, and order updates limited to operational fields
with the 40% cut immutable after delivery.

**Known residual exposure:** order documents contain runner phone/bank details and
the handover PIN, and every signed-in user loads recent orders (runner board).
The UI only reveals these to participants, but the data is in each user's snapshot.
Closing this properly means moving those fields to a participant-only subcollection
(like `contacts`) — a follow-up refactor, not done yet.

## PWA

Installable via `manifest.webmanifest` + `sw.js` (registered from `core.js`).
Display mode is `standalone` (with `display_override` preferring it): the installed
app fills the screen with no browser chrome, while the system status/notification
bar (top) and navigation bar (bottom) remain visible — the app's own header/tab bar
stay sticky/fixed as usual. (`display: fullscreen` would hide the system bars in
immersive mode; change `display`/`display_override` in the manifest if you ever
want that instead.) `viewport-fit=cover` + `env(safe-area-inset-*)` padding keep
content clear of notches and system bars.
The service worker precaches the app shell, uses network-first for navigations and
stale-while-revalidate for same-origin assets, and never intercepts Firestore/Auth
traffic. Icons live in `icons/` (192/512, maskable, Apple touch, SVG favicon).
If you change the precache list or strategy, bump `CACHE_VERSION` in `sw.js`.

Note: browser notifications still only fire while the app is open — there is no
push backend (no FCM/server), so "runners are being notified" means in-app only.

## Features (feature batch)

- **Notification inbox** (`#inbox`, bell in the header with unread badge):
  events are derived client-side from live order data (`deriveNotifs` in
  `core.js`) — acceptances, price confirmations, "item bought", deliveries,
  report updates, settlement due, urgent errands waiting on your pickup
  spots. Read state is per-browser. No extra collection or server needed.
- **Board search & filters**: text search (item/spot/name/room/notes),
  minimum fee, and sort (best route / fee high→low / fee low→high / newest)
  on the runner board.
- **Payout account on profile**: bank/account saved to the user doc at
  signup-accept time and editable on the Account page (was browser-local only).
- **Privacy self-service** (Account page): "Download my data" exports profile
  (password hash/salt stripped), orders, posts and your chat messages as JSON.
  "Delete my account" cancels your open errands, deletes the profile and the
  Auth user. Publish the updated `firestore.rules` for the delete to be allowed.
- **Scheduled jobs** (`functions/index.js`, deploy below): every 10 minutes —
  stamps `expiredAt` on stale open errands, marks scheduled errands
  `releasedAt` 10 minutes before their time, writes settlement reminders to
  `notifications/{uid}/items`, and maintains the public `stats/public`
  delivered counter. The client already derives expiry/release itself, so
  these are the durable record + notifications, not a dependency.
- **Email receipts**: when an order is delivered, the customer (and runner)
  get an email receipt if they saved an email address (signup field or
  Account page). Needs SMTP env vars — see `functions/.env.example`.
- **Location sharing (lite)**: "Share my location" chip in chat shows an
  OpenStreetMap embed and drops a Google Maps link into the chat. Nothing is
  stored. (A live moving map would need a presence backend — later.)
- **Group errands (lite)**: requesters can open an errand for sharing;
  friends tap **Join group** on the board and the fee is split equally
  (shown on the card; each person pays their share directly to the runner).
  A "Share invite" button copies a WhatsApp-ready message.
- **Popular items (lite)**: the request form suggests your most-ordered
  items (derived from real orders) — tap to fill the item in. Runners don't
  manage menus; this is the demand-driven version.
- **Referral codes + promo codes (lite)**: every account has an invite link
  (`?ref=<username>`, captured at signup; count on the Account page). Admins
  create percentage-off promo codes in `admin.html` (max uses / expiry);
  customers apply them on the request form. The discount comes off the
  customer's fee; the runner still earns the full fee (platform absorbs it).

### Deploying the functions

```bash
cd functions && npm install
firebase deploy --only functions
```

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` as
function environment variables (see `functions/.env.example`). Without SMTP
the receipt emails are skipped (logged) and everything else still works.
Also publish the updated `firestore.rules` (`firebase deploy --only
firestore:rules`) so self-service deletion, referral counts, group joins and
the new collections are permitted.

## TODO (needs a human value)

- `SUPPORT_PHONE` in `core.js` is still the placeholder `2340000000000` — replace
  with the real LaZy Nile support/WhatsApp number. Every support button uses it.
