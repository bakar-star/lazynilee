# Group 2 changes (client + config)

Fixed
- 60/40 bar stayed invisible: it is clipped to nothing until revealed, so an IntersectionObserver could never see it. `afterRender` now watches its parent. Reduced-motion users skip the effect. (`.steps` items are revealed by motion.js only; the double reveal is gone.)
  Full-page screenshots that never scroll will still show below-the-fold sections as blank; that is the scroll-reveal working as designed.
- `refreshMe()` no longer blanks `ME.matric` (it lives in `private/`, not `users/`), so the accept form no longer asks verified couriers again.
- Service worker: app code (js, css, html, manifest) is network-first with a 4s fallback to cache; cache bumped to v15. A deploy is live on the next load.
- Pickup spots no longer repeat the hostel names; they are taken from `HOSTELS`.

Cost / cleanup
- Board query: open orders from the last 3 days, newest first, max 100. My orders / jobs: newest 60, with a "Show older tasks" button.
- Owner's app cancels its own open orders after 24h with no courier (reason "Expired: no courier took it").
- Order chat loads the latest 100 messages (server ordered); DM chat likewise.
- DM delivery receipts use `lastId` on the thread doc instead of an extra `get()` per message.
- `rules/firestore.indexes.json` added and wired into `firebase.json` (orders: status+createdAt, uid+createdAt, runner.uid+createdAt; messages: oid+at).
  Deploy with `firebase deploy --only firestore:indexes,firestore:rules,hosting`; indexes take a few minutes to build and the app shows empty lists until they do.

Features
- Cancellation reason: customers (cancel), couriers (drop) and customers (reassign) pick a reason; cancelled cards show it.
- "Reassign courier" button for customers while the order is `taken` (blocked once marked paid). Recorded as `reassign` in `dropLog`; it does not count against the courier.
- Courier earnings page: "Settlement history" table and the settled date on each delivery.

Rules touched: `cancelReason` on owner cancel, `lastId` on `dms` updates.
