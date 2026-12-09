# NileDash

Static campus-task web app backed by Firebase Auth + Cloud Firestore.
Deployed on Firebase Hosting (primary) and GitHub Pages (mirror).

## Repository layout

```
firebase.json        hosting (public/) + rules wiring — deploy config
.firebaserc          default Firebase project (lazy-nile)
rules/firestore.rules  Firestore security rules (status-machine orders)
public/              everything the browser loads (hosting root)
  index.html           the app
  admin.html           admin page (settlements, verification, promos)
  404.html             GitHub Pages deep-link shim (?p= restore)
  manifest.webmanifest PWA manifest
  sw.js                service worker (app-shell cache)
  js/core.js           shared data/auth/helpers layer
  js/icons.js          icon set
  js/firebase-config.js  Firebase project config
  css/styles.css       all styles
  icons/               app icons + favicon
```

GitHub Pages: set **Settings → Pages → Source** to `main` branch, **`/public`
folder** (one-time setting) so deep links like `/chat/<id>` resolve via the
`404.html` shim. Firebase Hosting needs no setting — `firebase.json` points
`hosting.public` at `public/` and rewrites `**` to `/index.html`.

## Firebase setup checklist

In the Firebase Console for project `lazy-nile`:

1. **Firestore Database** created.
2. **Authentication → Sign-in method → Email/Password enabled** — the app signs users in as
   `<username>@lazynile.app`.
3. **Authentication → Settings → Authorized domains** includes `bakar-star.github.io`
   (and `localhost` for local dev).
4. **Security rules published** — see below. The repo file alone changes nothing live.

## Firestore rules

`rules/firestore.rules` (drafted from the app's actual queries/writes) + `firebase.json`.
Deploy either way:

```sh
npm install -g firebase-tools
firebase login
firebase use lazy-nile
firebase deploy --only firestore:rules
```

…or paste the contents of `rules/firestore.rules` into
**Firestore Database → Rules → Publish**. Publishing takes effect immediately —
test signup/login/order/chat with a throwaway account right after.

The rules enforce: own-profile-only user writes (no self-promotion to admin/
verified/suspended flags), admin-only settings/settlements/audit reads,
participant-only chat + contacts, and order updates limited to operational fields
with the 40% cut immutable after delivery.

**Privacy:** order documents are readable by every signed-in user (the board),
so they never contain secrets — courier phone/bank details
live in the participants-only `contacts/{orderId}` record. The customer's "I received it" tap completes an order (the courier can close it
only 12 hours after buying). Deliveries are counted in `stats/` only against a real,
finished, not-yet-counted order. Public profile fields (name, bio, avatar) live in
`profiles/`; phone, matric and ID photo never do. Order writes follow a
status machine (actor + from→to status + allowed fields per transition), promo
codes are validated against `settings/main` at creation, and text/photo inputs
are size-bounded. Deploy rules and hosting together (`firebase deploy`) so the
app code and rules land in the same window.

## PWA

Installable via `manifest.webmanifest` + `sw.js` (registered from `public/js/core.js`).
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
push backend (no FCM/server), so "couriers are being notified" means in-app only.

## Features (feature batch)

- **Notification inbox** (`#inbox`, bell in the header with unread badge):
  events are derived client-side from live order data (`deriveNotifs` in
  `public/js/core.js`) — acceptances, price confirmations, "item bought", deliveries,
  report updates, settlement due, urgent tasks waiting on your pickup
  spots. Read state is per-browser. No extra collection or server needed.
- **Board search & filters**: text search (item/spot/name/room/notes),
  minimum fee, and sort (best route / fee high→low / fee low→high / newest)
  on the courier board.
- **Payout account on profile**: bank/account saved to the user doc at
  signup-accept time and editable on the Account page (was browser-local only).
- **Privacy self-service** (Account page): "Download my data" exports profile
  (password hash/salt stripped), orders, posts and your chat messages as JSON.
  "Delete my account" cancels your open tasks, deletes the profile and the
  Auth user. Publish the updated `rules/firestore.rules` for the delete to be allowed.
- **Location sharing (lite)**: "Share my location" chip in chat shows an
  OpenStreetMap embed and drops a Google Maps link into the chat. Nothing is
  stored. (A live moving map would need a presence backend — later.)
- **Group tasks (lite)**: requesters can open a task for sharing;
  friends tap **Join group** on the board and the fee is split equally
  (shown on the card; each person pays their share directly to the courier).
  A "Share invite" button copies a WhatsApp-ready message.
- **Popular items (lite)**: the request form suggests your most-ordered
  items (derived from real orders) — tap to fill the item in. Couriers don't
  manage menus; this is the demand-driven version.
- **Referral codes + promo codes (lite)**: every account has an invite link
  (`?ref=<username>`, captured at signup; count on the Account page). Admins
  create percentage-off promo codes in `admin.html` (max uses / expiry);
  customers apply them on the request form. The discount comes off the
  customer's fee; the courier still earns the full fee (platform absorbs it).

Note: there is deliberately **no Cloud Functions code** in this repo.
Functions require the Blaze (pay-as-you-go) plan, and everything the site
needs works client-side (expiry, release timing and inbox notifications are
derived from order data). Deploy with plain `firebase deploy` on the free
plan — publish the updated `rules/firestore.rules` (`firebase deploy --only
firestore:rules`) so self-service deletion, referral counts and group joins
are permitted.

## TODO (needs a human value)

- `SUPPORT_PHONE` in `public/js/core.js` is still the placeholder `2340000000000` — replace
  with the real NileDash support/WhatsApp number. Every support button uses it.
