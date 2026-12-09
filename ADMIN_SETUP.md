# Adding an admin (manual Firebase setup)

The admin console (`admin.html`) is **login-only** — there is no admin
signup form. (The old first-time setup form could never work: it tried
to create the account with `role: "admin"`, which the security rules
reject at creation.) Admins are therefore created by hand in the
Firebase console, once.

## Steps

1. **Deploy the latest code first** so the security rules are current:

   ```
   firebase deploy
   ```

2. **Create a normal account** for the admin-to-be on the main site
   (sign up with the username/password you want to use for admin,
   e.g. `boss`). Any role (`member`) is fine.

3. **Firestore → `users` → `<username>`** → add/edit the field:
   - `role` = `admin` (type: **string**, exactly `admin`)

4. **Firestore → create collection `admins`** → create a document with
   ID = the same `<username>` (e.g. `boss`), with any fields you like,
   for example:
   - `at` = a number (timestamp)

   This document is what the security rules check (`isAdmin()`), so
   don't skip it. Do **not** create an `admins/_first` document: it is
   no longer used, and the rules no longer let any signed-in user create
   an `admins/` document themselves. Only the Firebase console or an
   existing admin can add one.

5. **Open `admin.html`** and log in with that username/password.
   The dashboard loads.

## Troubleshooting

- **"That account is not an admin" at login** → the `role` field on
  `users/<username>` is missing or not exactly the string `admin`.
- **Logged in but dashboard actions fail with permission errors** →
  the `admins/<username>` document is missing (step 4). The document
  ID must match the username exactly (lowercase).
- **Can't log in at all** → check the account exists under
  Firebase Authentication (Email/Password provider enabled), and
  that `lazy-nile.web.app` is listed under Authentication → Settings
  → Authorized domains.

## Notes

- To add another admin later, repeat steps 2–4 with the new username.
- To remove an admin: delete `admins/<username>` and set
  `users/<username>.role` back to `member`.
- The `admin.html` URL is not secret by itself — protection comes
  from the login plus the security rules. Don't share admin
  credentials.

## What the console covers

- **Overview** — Forge Spaces, circles, people, milestones completed, crew seats
  filled, remixes, how many spaces reached Showcase/Shipped, crew roles,
  categories.
- **Projects** — every Forge Space with owner, crew and progress; change a
  status or delete a space.
- **Circles** — every study circle; delete one.
- **People** — owner/joined/circle counts and skills; suspend or restore.
- **Reports** — reports filed on projects and circles; close a case or remove
  the space.
- **Support** — reply, close or reopen support messages.
- **Settings** — the campus announcement banner and the audit log.

All admin actions are written to `audit/`, so every status change, deletion,
suspension, reply and banner edit is traceable.
