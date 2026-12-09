# NileForge

**Forge ideas into projects. Find your crew.**

A campus app where students turn ideas into real projects — with a crew, roles,
milestones and a team chat in one space — and where they can discover, remix and
study together. No payments anywhere: no orders, no fees, no settlements.

Static site backed by Firebase Auth + Cloud Firestore.
Deployed on Firebase Hosting (primary) and GitHub Pages (mirror).

## What it does

| Piece | What it is |
| --- | --- |
| **Forge Spaces** | A project space: title, the problem, what you're building, category, status, crew, milestones and a team chat. |
| **Crew roles** | Lead, Builder, Researcher, Designer, Storyteller. Each role is a seat; open seats are shown so you know what's missing. |
| **Progress** | Milestones are ticked by the crew; the card shows a % bar and "n of m milestones". |
| **Weekly check-in** | A crew member taps "Weekly check-in"; the space shows how many members checked in this week. |
| **Idea Remix** | Fork any idea into your own space with credit — the lineage ("Remixed from X by Y") is public on both cards. |
| **Skill Match** | You list skills; every card tells you "You match N skills" against what the project needs. |
| **Study Circles** | Course groups for revision, past questions and resources — a space with a chat, separate from build projects. |
| **Showcase** | Status flows Idea → Building → Showcase → Shipped; the showcase is the campus wall of finished work. |
| **Social** | Campus feed (posts + questions with replies and likes), friends, direct messages with read receipts, presence. |

## Repository layout

```
firebase.json          hosting (public/) + rules wiring — deploy config
.firebaserc            default Firebase project (lazy-nile)
rules/firestore.rules  Firestore security rules (projects, circles, social)
public/                everything the browser loads (hosting root)
  index.html             the app: views, router, nav, tabbar, chat overlays
  admin.html             admin console (projects, circles, people, reports)
  404.html               GitHub Pages deep-link shim (?p= restore)
  manifest.webmanifest   PWA manifest
  sw.js                  service worker (app-shell cache)
  js/core.js             shared data/auth/social/forge layer
  js/icons.js            icon set
  js/motion.js           scroll-reveal motion layer
  js/firebase-config.js  Firebase project config
  css/styles.css         all styles (teal/amber theme, light + dark)
  icons/                 app icons + favicon
rules-lint.js          offline rules syntax/API checker (no Java needed)
rules.test.js          rules tests against the Firestore emulator
smoke.js               headless smoke test (jsdom, localStorage mode)
```

GitHub Pages: set **Settings → Pages → Source** to the default branch,
**`/public` folder**, so deep links like `/project/<id>` resolve through the
`404.html` shim. Firebase Hosting needs no setting — `firebase.json` points
`hosting.public` at `public/` and rewrites `**` to `/index.html`.

## Firebase setup checklist

In the Firebase Console for project `lazy-nile`:

1. **Firestore Database** created.
2. **Authentication → Sign-in method → Email/Password enabled** — the app signs
   users in as `<username>@lazynile.app`.
3. **Authentication → Settings → Authorized domains** includes
   `bakar-star.github.io` (and `localhost` for local dev).
4. **Security rules published** — the repo file alone changes nothing live.

## Firestore rules

`rules/firestore.rules` is written from the app's actual queries and writes.

**Check them before deploying.** The CLI only compiles rules when you deploy,
and a compile failure blocks the whole deploy, so both checks below are worth
running first:

```sh
node rules-lint.js          # offline syntax/API check, no Java needed
npm i -D @firebase/rules-unit-testing
firebase emulators:exec --only firestore --project demo-nileforge "node rules.test.js"
```

`rules-lint.js` catches the class of bug that once broke a deploy — JS habits
that rules do not have, such as an anonymous `function (m) { … }` callback,
loops, `%`, `++`, arrow functions or `?.` — and it flags methods outside the
rules API (`.map()` does not exist on a rules list or map). `rules.test.js`
runs the real rules in the emulator and asserts the join/leave/milestone/chat
contract described below.

Deploy either way:

```sh
npm install -g firebase-tools
firebase login
firebase use lazy-nile
firebase deploy --only firestore:rules
```

…or paste the file into **Firestore Database → Rules → Publish**. Publishing
takes effect immediately — test signup, creating a project, joining a crew and
chatting with a throwaway account right after.

What the rules enforce:

- own-profile writes only (no self-promotion to `admin`), phone numbers stay in
  `users/` and are never listed;
- `projects`: the owner edits the space; crew members may only tick milestones
  and check in; any signed-in user may like, join or leave a crew — joining
  writes only your own key, leaving deletes only your own key, and the owner
  can never leave their own space;
- `circles`: the owner edits, anyone may join or leave;
- `messages` (project/circle chat): member-only read and write, text ≤ 2000;
- `friendships` / `dms`: accepted-friendship gate, receipt-only updates;
- support and audit: admin-only, except your own support messages.

### Why crew members are a map, not a list

`members` is an object keyed by username:

```js
members: { amina: { name: 'Amina Yusuf', role: 'Lead' }, bisi: { name: 'Bisi', role: 'Designer' } }
```

Rules cannot loop over a list, so a list of `{uid, …}` objects cannot express
"you may only remove yourself". With a map the check is exact and cheap:
`request.resource.data.members.diff(resource.data.members).affectedKeys().hasOnly([uname()])`.
The app normalises old list-shaped data at render time (`crewList` in
`js/core.js`), so an existing project still opens fine.

## Collections

`users`, `profiles`, `uids`, `admins`, `settings`, `projects`, `circles`,
`posts`, `friendships`, `dms` (+ `messages` subcollection), `messages`,
`lastmsg`, `presence`, `support`, `audit`, `recovery`, `private`.

Retired from the previous build: `orders`, `settled`, `stats`, `contacts`.
Old order documents are inert — nothing reads them any more, and no rule grants
access to them, so they can be deleted from the console whenever you like.

## Local development

There is no build step. Serve the folder over HTTP (not `file://`, the service
worker and the router need a real origin):

```sh
python3 -m http.server 8080 --directory public
```

Without a Firebase config the app runs in **local mode**: everything (accounts,
projects, chat, DMs) is stored in `localStorage` under the `nileforge` key, so
you can try the whole product offline. Add a real config to
`js/firebase-config.js` to switch to Firestore.

Headless check:

```sh
npm i jsdom --no-save
node smoke.js
```

It signs up, creates a project, ticks a milestone, checks in, chats, remixes,
creates a circle, likes, posts, and walks every view — printing PASS/FAIL.

## Admin

`admin.html` is login-only; admins are created by hand in the Firebase console
(see `ADMIN_SETUP.md`). The console covers: overview and progress stats,
Forge Spaces (status changes, deletion), study circles, people (suspend /
restore), reports, support inbox, the campus announcement banner and the audit
log. There is no money anywhere in it.
