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

## TODO (needs a human value)

- `SUPPORT_PHONE` in `core.js` is still the placeholder `2340000000000` — replace
  with the real LaZy Nile support/WhatsApp number. Every support button uses it.
