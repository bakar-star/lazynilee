/*
 * LaZy Nile Cloud Functions — deploy with: firebase deploy --only functions
 *
 * Two entry points:
 *
 * 1) housekeeping (onSchedule, every 10 minutes)
 *    - Expiry: open errands waiting longer than EXPIRE_MS get `expiredAt`
 *      stamped (the client derives the "expired" state itself; this stamp is
 *      the durable record + stops repeat notifications).
 *    - Scheduled release: errands scheduled for later get `releasedAt` set
 *      10 minutes before their time (the board already shows them from then;
 *      this notifies the customer and marks the release server-side).
 *    - Settlement reminders: delivered errands with an unpaid 40% cut get a
 *      reminder notification for the runner (throttled to one per order per
 *      3 days via `settleRemindedAt`).
 *    - Public counter: stats/public.delivered is incremented exactly once
 *      per order (guarded by `countedAt`) so the homepage can show a real
 *      total without listing every order.
 *
 * 2) receiptEmail (onDocumentUpdated orders/{id})
 *    - When an order transitions to `done`, emails a receipt to the
 *      customer's saved email (and an earnings note to the runner) via SMTP.
 *    - Requires SMTP_* env vars (see functions/.env.example). If SMTP is not
 *      configured the function logs and skips — deliveries are unaffected.
 *    - Safe to retry: guarded by `receiptEmailedAt` on the order.
 *
 * Notification records are written to notifications/{uid}/items/{id} for
 * future push/inbox sync. The current web inbox derives events client-side
 * (see deriveNotifs in core.js), so these docs are a bonus record, not a
 * dependency.
 *
 * NOTE on expiry: the client also derives expiry on its own (core.js
 * isExpired), so this job is a backstop + notification source, not the
 * only mechanism. Constants below mirror core.js — keep them in sync.
 */

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const nodemailer = require('nodemailer');

initializeApp();
const db = getFirestore();

const EXPIRE_MS = 30 * 60000;      // core.js: open orders expire after 30 min
const DUE_LEAD_MS = 10 * 60000;    // core.js: scheduled errands go live 10 min early
const SETTLE_REMIND_MS = 3 * 864e5; // remind at most once every 3 days per order

const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
const waitStart = o => Math.max(o.bumpedAt || o.createdAt || 0, o.when ? (new Date(o.when).getTime() || 0) : 0);
const isExpiredAt = (o, now) => o.status === 'open' && now - waitStart(o) > EXPIRE_MS;
const cutFor = o => (o && o.cut != null ? o.cut : 0);

async function notify(uid, orderId, type, title, body) {
  if (!uid) return;
  await db.collection('notifications').doc(uid).collection('items').add({
    orderId, type, title, body, at: Date.now(), read: false,
  }).catch(() => {});
}

/* ---------------- scheduled housekeeping ---------------- */
exports.housekeeping = onSchedule(
  { schedule: 'every 10 minutes', timeZone: 'Africa/Lagos' },
  async () => {
    const now = Date.now();

    // --- open errands: expiry stamps + scheduled releases ---
    const openSnap = await db.collection('orders').where('status', '==', 'open').get();
    for (const doc of openSnap.docs) {
      const o = doc.data();
      const patch = {};

      if (!o.expiredAt && isExpiredAt(o, now)) {
        patch.expiredAt = now;
        await notify(o.uid, doc.id, 'expired', 'Your errand expired',
          `"${o.item}" from ${o.from} got no runner in 30 minutes. Repost it from My orders to put it back on the board.`);
      }

      const when = o.when ? (new Date(o.when).getTime() || 0) : 0;
      if (when && !o.releasedAt && when - now <= DUE_LEAD_MS && when > now - EXPIRE_MS) {
        patch.releasedAt = now;
        await notify(o.uid, doc.id, 'released', 'Your scheduled errand is live',
          `"${o.item}" is now on the runner board. A runner should pick it up shortly.`);
      }

      if (Object.keys(patch).length) await doc.ref.update(patch).catch(() => {});
    }

    // --- delivered errands: public counter + settlement reminders ---
    const doneSnap = await db.collection('orders')
      .where('status', '==', 'done').limit(500).get();
    const settledSnap = await db.collection('settled').get();
    const settled = new Set(settledSnap.docs.map(d => d.id));

    let newlyCounted = 0;
    for (const doc of doneSnap.docs) {
      const o = doc.data();
      const patch = {};

      if (!o.countedAt) { patch.countedAt = now; newlyCounted++; }

      const runnerUid = o.runner && o.runner.uid;
      if (runnerUid && cutFor(o) > 0 && !settled.has(doc.id)
          && (!o.settleRemindedAt || now - o.settleRemindedAt > SETTLE_REMIND_MS)) {
        patch.settleRemindedAt = now;
        await notify(runnerUid, doc.id, 'settle', 'Settlement reminder',
          `You owe LaZy Nile ${naira(cutFor(o))} for "${o.item}". Please settle with the team.`);
      }

      if (Object.keys(patch).length) await doc.ref.update(patch).catch(() => {});
    }
    if (newlyCounted > 0) {
      await db.doc('stats/public').set(
        { delivered: FieldValue.increment(newlyCounted), updatedAt: now },
        { merge: true });
    }
  });

/* ---------------- email receipts ---------------- */
function mailer() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !MAIL_FROM) return null;
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
}

async function userEmail(uid) {
  if (!uid) return '';
  const u = await db.doc('users/' + uid).get().catch(() => null);
  const d = u && u.exists ? u.data() : null;
  return d && d.email ? d.email : '';
}

exports.receiptEmail = onDocumentUpdated('orders/{orderId}', async (event) => {
  const before = event.data.before.data();
  const after = event.data.after.data();
  const orderId = event.params.orderId;

  // Only on the transition into `done`, and only once per order.
  if (before.status === 'done' || after.status !== 'done' || after.receiptEmailedAt) return;

  const tx = mailer();
  if (!tx) {
    console.log('SMTP not configured; skipping receipt email for', orderId);
    return;
  }
  const from = process.env.MAIL_FROM;
  const fee = after.fee || 0, discount = after.promoDiscount || 0;
  const itemPrice = after.price && after.price.confirmedAt ? after.price.amount : null;
  const total = itemPrice != null ? itemPrice + fee - discount : null;

  const [custEmail, runnerEmail] = await Promise.all([
    userEmail(after.uid),
    userEmail(after.runner && after.runner.uid),
  ]);

  const sends = [];
  if (custEmail) {
    sends.push(tx.sendMail({
      from, to: custEmail,
      subject: `LaZy Nile receipt — ${after.item}`,
      text: [
        'Hi,', '',
        `Your errand "${after.item}" was delivered.`,
        `Route: ${after.from}${after.from2 ? ' + ' + after.from2 : ''} → ${after.to}${after.room ? ', ' + after.room : ''}`,
        `Runner: ${after.runner ? after.runner.name : '—'}`,
        itemPrice != null ? `Item price: ${naira(itemPrice)}` : null,
        `Delivery fee: ${naira(fee)}${discount ? ' (promo −' + naira(discount) + ')' : ''}`,
        total != null ? `Total paid: ${naira(total)}` : null,
        '', 'Thanks for using LaZy Nile.',
      ].filter(Boolean).join('\n'),
    }).catch(e => console.error('customer receipt failed', orderId, e.message)));
  }
  if (runnerEmail && after.runner) {
    const earned = fee - cutFor(after);
    sends.push(tx.sendMail({
      from, to: runnerEmail,
      subject: `LaZy Nile delivery — you earned ${naira(earned)}`,
      text: [
        'Hi,', '',
        `You delivered "${after.item}" (${after.from} → ${after.to}).`,
        `You earned: ${naira(earned)}`,
        cutFor(after) > 0 ? `Settlement due to LaZy Nile: ${naira(cutFor(after))}` : 'No settlement due on this order (promo).',
        '', 'Thanks for running with LaZy Nile.',
      ].join('\n'),
    }).catch(e => console.error('runner receipt failed', orderId, e.message)));
  }

  await Promise.all(sends);
  await event.data.after.ref.update({ receiptEmailedAt: Date.now() }).catch(() => {});
});
