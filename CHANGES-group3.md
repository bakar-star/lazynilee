# Group 3 changes (backend fixes)

- Delete account: re-authenticates first, deletes Firestore docs (stats, profiles, recovery, private, users, uids) and removes the Auth user LAST. Previously Auth was deleted first, so every Firestore delete was rejected.
- Rules: `dms/{pairId}/messages` read checks the pairId instead of reading the thread doc, so a brand-new chat loads and its listener survives.
- Rules: group join may only add yourself to an existing group; leave may only remove yourself.
- Rules: a sender can re-send their own pending friend request.
- `STAT_EPOCH` moved to 2026-12-09 00:00 UTC (was tomorrow, so today's customer-completed deliveries were never counted). Keep it at or before your deploy time.
- `sw.js` cache bumped to v16.

Deploy: `firebase deploy --only firestore:rules,hosting`
