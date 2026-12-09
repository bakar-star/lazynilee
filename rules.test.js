#!/usr/bin/env node
/*
 * Firestore rules tests for NileForge.
 *
 * Runs against the Firestore emulator — no real project, no credentials:
 *
 *   npm i -D @firebase/rules-unit-testing firebase-tools   # once
 *   firebase emulators:exec --only firestore --project demo-nileforge "node rules.test.js"
 *
 * (needs Java for the emulator; `node rules-lint.js` is the offline fallback)
 *
 * The cases below are the contract the client relies on:
 *  - you can only ever add or remove yourself in a crew;
 *  - the owner cannot leave their own space;
 *  - a member may tick milestones, an outsider may not;
 *  - project chat is members-only;
 *  - retired collections (orders, settled, stats) are closed.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-nileforge';
const rules = fs.readFileSync(path.join(__dirname, 'rules/firestore.rules'), 'utf8');

let t;
const cases = [];
const test = (name, fn) => cases.push({ name, fn });

const db = whose => t.authenticatedContext(whose).firestore();
const anon = () => t.unauthenticatedContext().firestore();

const project = (owner, members, extra = {}) => ({
  id: 'p1',
  title: 'Campus Lost & Found',
  problem: 'Students lose items.',
  desc: 'A board for lost and found.',
  category: 'Web & Apps',
  status: 'idea',
  skillsNeeded: ['Flutter'],
  owner,
  ownerName: owner,
  members,
  tasks: [{ id: 't1', title: 'Interview 5 students', done: false, by: '', at: 0 }],
  likes: [],
  checkins: {},
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...extra
});

async function run() {
  t = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_PORT || 8080) }
  });

  // ---- seed: two users, one project owned by amina with bisi on the crew ----
  await t.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await f.doc('users/amina').set({ name: 'Amina', role: 'member', createdAt: 1 });
    await f.doc('users/bisi').set({ name: 'Bisi', role: 'member', createdAt: 1 });
    await f.doc('users/chidi').set({ name: 'Chidi', role: 'member', createdAt: 1 });
    await f.doc('projects/p1').set(project('amina', { amina: { name: 'Amina', role: 'Lead' }, bisi: { name: 'Bisi', role: 'Builder' } }));
    await f.doc('projects/mine').set(project('chidi', { chidi: { name: 'Chidi', role: 'Lead' } }, { id: 'mine', title: 'Robotics Club Bot' }));
  });

  /* ---------------- projects ---------------- */

  test('anyone signed in can read a project, guests cannot', async () => {
    await assertSucceeds(db('chidi').doc('projects/p1').get());
    await assertFails(anon().doc('projects/p1').get());
  });

  test('a stranger can join by adding only themselves', async () => {
    await assertSucceeds(db('chidi').doc('projects/p1').update({
      members: {
        amina: { name: 'Amina', role: 'Lead' },
        bisi: { name: 'Bisi', role: 'Builder' },
        chidi: { name: 'Chidi', role: 'Designer' }
      },
      updatedAt: Date.now()
    }));
  });

  test('you cannot add someone else to a crew', async () => {
    await assertFails(db('dan').doc('projects/p1').update({
      members: {
        amina: { name: 'Amina', role: 'Lead' },
        bisi: { name: 'Bisi', role: 'Builder' },
        chidi: { name: 'Chidi', role: 'Designer' },
        dan: { name: 'Dan', role: 'Builder' }
      },
      updatedAt: Date.now()
    }));
  });

  test('a join must carry a real crew role', async () => {
    await assertFails(db('dan').doc('projects/p1').update({
      members: {
        amina: { name: 'Amina', role: 'Lead' },
        bisi: { name: 'Bisi', role: 'Builder' },
        chidi: { name: 'Chidi', role: 'Designer' },
        dan: { name: 'Dan', role: 'Overlord' }
      },
      updatedAt: Date.now()
    }));
  });

  test('a member can leave (removing only themselves)', async () => {
    await assertSucceeds(db('bisi').doc('projects/p1').update({
      members: { amina: { name: 'Amina', role: 'Lead' }, chidi: { name: 'Chidi', role: 'Designer' } },
      updatedAt: Date.now()
    }));
  });

  test('the owner cannot remove themselves from their own space', async () => {
    await assertFails(db('amina').doc('projects/p1').update({
      members: { chidi: { name: 'Chidi', role: 'Designer' } },
      updatedAt: Date.now()
    }));
  });

  test('members of other projects cannot be stripped out by a non-owner', async () => {
    await assertFails(db('chidi').doc('projects/p1').update({
      members: { amina: { name: 'Amina', role: 'Lead' } },
      updatedAt: Date.now()
    }));
  });

  test('a crew member can tick a milestone', async () => {
    await assertSucceeds(db('chidi').doc('projects/p1').update({
      tasks: [{ id: 't1', title: 'Interview 5 students', done: true, by: 'Chidi', at: Date.now() }],
      updatedAt: Date.now()
    }));
  });

  test('an outsider cannot tick a milestone', async () => {
    await assertFails(db('dan').doc('projects/p1').update({
      tasks: [{ id: 't1', title: 'Interview 5 students', done: true, by: 'Dan', at: Date.now() }],
      updatedAt: Date.now()
    }));
  });

  test('the owner can change the status and edit the space', async () => {
    await assertSucceeds(db('amina').doc('projects/p1').update({ status: 'building', updatedAt: Date.now() }));
    await assertSucceeds(db('amina').doc('projects/p1').update({ title: 'Campus Lost & Found App', desc: 'Now with photos.' }));
  });

  test('nobody can rewrite the owner or the creation time', async () => {
    await assertFails(db('amina').doc('projects/p1').update({ owner: 'chidi' }));
    await assertFails(db('amina').doc('projects/p1').update({ createdAt: 99 }));
  });

  test('anyone can like, once', async () => {
    await assertSucceeds(db('dan').doc('projects/p1').update({ likes: ['dan'] }));
    await assertFails(db('dan').doc('projects/p1').update({ likes: ['dan', 'ewa'] }));
  });

  test('only the owner or an admin can delete a space', async () => {
    await assertFails(db('chidi').doc('projects/mine').delete());
    await assertSucceeds(db('chidi').doc('projects/mine').delete());
  });

  test('a project must be created by its owner, leading the crew', async () => {
    await assertFails(db('chidi').doc('projects/new1').set(project('amina', { amina: { name: 'Amina', role: 'Lead' } }, { id: 'new1' })));
    await assertFails(db('chidi').doc('projects/new2').set(project('chidi', { amina: { name: 'Amina', role: 'Lead' } }, { id: 'new2' })));
    await assertSucceeds(db('chidi').doc('projects/new3').set(project('chidi', { chidi: { name: 'Chidi', role: 'Lead' } }, { id: 'new3' })));
  });

  /* ---------------- circles ---------------- */

  test('a circle can be joined but not rewritten by a joiner', async () => {
    await t.withSecurityRulesDisabled(ctx => ctx.firestore().doc('circles/c1').set({
      id: 'c1', name: 'Data Structures 200L', subject: 'CSC 201', desc: 'Revision',
      owner: 'amina', ownerName: 'Amina',
      members: { amina: { name: 'Amina', role: 'Member' } },
      createdAt: 1, updatedAt: 1
    }));
    await assertSucceeds(db('bisi').doc('circles/c1').update({
      members: { amina: { name: 'Amina', role: 'Member' }, bisi: { name: 'Bisi', role: 'Member' } },
      updatedAt: Date.now()
    }));
    await assertFails(db('chidi').doc('circles/c1').update({ name: 'Hijacked' }));
  });

  /* ---------------- chat ---------------- */

  test('project chat is members-only', async () => {
    const msg = { oid: 'p1', uid: 'chidi', name: 'Chidi', at: Date.now(), type: 'text', text: 'Hello crew' };
    await assertSucceeds(db('chidi').doc('messages/m1').set(msg));
    await assertFails(db('dan').doc('messages/m2').set({ ...msg, uid: 'dan' }));
    await assertSucceeds(db('chidi').doc('messages/m2').set({ ...msg, id: 'm2', uid: 'system', sys: true, text: 'Bisi left the crew.' }));
    await assertFails(db('dan').doc('messages/m1').get());
  });

  /* ---------------- retired collections ---------------- */

  test('retired payment collections are closed', async () => {
    await assertFails(db('amina').doc('orders/o1').get());
    await assertFails(db('amina').doc('orders/o1').set({ uid: 'amina', item: 'Food', fee: 1000, status: 'open' }));
    await assertFails(db('amina').doc('settled/o1').get());
    await assertFails(db('amina').doc('stats/amina').get());
    await assertFails(db('amina').doc('contacts/o1').get());
  });

  /* ---------------- people ---------------- */

  test('a user cannot promote themselves or read someone private record', async () => {
    await assertFails(db('amina').doc('users/amina').update({ role: 'admin' }));
    await assertSucceeds(db('amina').doc('users/amina').update({ bio: 'Building things on campus.' }));
    await assertFails(db('amina').doc('users/bisi').get());
    await assertSucceeds(db('amina').doc('users/amina').get());
  });

  test('public profiles are readable, phone numbers are not part of them', async () => {
    await assertSucceeds(db('amina').doc('profiles/amina').set({
      name: 'Amina', nameLower: 'amina', bio: 'Builds things', avatar: '', skills: ['Python'], interests: [], updatedAt: Date.now()
    }));
    await assertSucceeds(db('chidi').doc('profiles/amina').get());
    await assertFails(db('amina').doc('profiles/amina').set({
      name: 'Amina', nameLower: 'amina', bio: '', avatar: '', skills: [], interests: [], updatedAt: Date.now(), phone: '0801'
    }));
  });

  /* ---------------- run ---------------- */
  let pass = 0, fail = 0;
  for(const c of cases) {
    try { await c.fn(); console.log('PASS ' + c.name); pass++; }
    catch(e) { console.log('FAIL ' + c.name + '\n     ' + String(e.message || e).split('\n')[0]); fail++; }
  }
  await t.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
