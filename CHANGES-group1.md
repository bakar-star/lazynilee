# Group 1 changes (rules + client)

Rules (`rules/firestore.rules`)
- `admins/`: nobody can create their own admin doc any more (only an existing admin / the console). `_first` is no longer special.
- Orders: fee must be >= 1000 on create and edit.
- Reopening an order (courier drop / no-show) must clear `price`, `paid`, `received`.
- `bought` requires a customer-confirmed price and a believable `boughtAt` (within 1 hour of server time).
- Completion: the customer's tap completes the order. The courier can complete only 12h after `boughtAt`. The 40% cut band is unchanged.
- `stats/`: a delivery is counted only against one of the courier's own `done` orders that has not been counted (`statCounted`), written in the same transaction.
- New `profiles/{username}`: public name, bio, avatar (+ lowercase name for search). Signed-in users may `get` any profile and `list` with `limit <= 25`.

Client
- Customer sees "I received it" (replaces PIN entry); courier sees "Finish (customer didn't confirm)" after 12h.
- Accept no longer creates a PIN; the handover-code box is gone.
- Reopen paths drop `price`.
- Courier stats counted via `bumpDoneStat(orderId)` (transaction) and `reconcileDoneStats()` when the customer completes.
- `syncProfile()` publishes the public profile; profile page reads `profiles/{uid}`; friend search also queries `profiles` by username/name prefix.
- Group-task member names no longer depend on the (admin-only) users list.

Not changed (needs a backend): `recovery/{uid}` stays publicly readable because the forgot-password screen reads it before login.
