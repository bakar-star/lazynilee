/* LaZy Nile shared code: used by index.html and admin.html */
const BASE_FEE = 1000, CUT = 0.4;
/* ---- tunable rules (change here) ---- */
const EXPIRE_MS = 30*60000;        /* open orders expire after 30 min with no runner */
const BUMP_FEE = 300;              /* "repost with +N" */
const BUMP_AFTER_MS = 10*60000;    /* customer can bump a still-open order after this */
const URGENT_NUDGE_MS = 8*60000;   /* urgent orders still open after this get pushed to runners */
const SETTLE_DAYS = 2;             /* runners should settle LaZy's 40% within this many days */
const STRIKE_WARN = 3;             /* cancellations + no-shows before the admin sees a red flag */
const ORDER_WINDOW_DAYS = 90;      /* Firestore: every signed-in user live-loads orders created in this window (fewer reads) plus all of their own */
const REQUIRE_PRICE_CONFIRM = true;  /* true = runner must send an item price and the customer must confirm it before "Item bought" */
const REQUIRE_VERIFIED = false;    /* true = runners must be admin-verified (matric checked) before accepting */
const HOSTELS = ['Lake Victoria','Lake Tana','White Nile','Nile Delta','Shebelle','Mississippi','Black Volta','Limpopo','Congo','Niger','Zambezi','Ubangi','Lake Chad','Boys hostel'];
const SPOTS = {
  'Food court':["Cherry's Kitchen",'Delicias','Pizza 360','Street Food','W Sauce','Suya 17','Plates and Perks','Quick Fix','Dot Cafe',"B's Chops and Grill","Yammy's",'Trailblazers',"Freeny's","Zulky's",'Paparimz'],
  'Around campus':['Car park','Mini mart','Front of hostel','Opposite hostel','Print shop (boys hostel)','Agnizo laundry','Other']
};
const STATUS = {open:'Waiting for a runner',expired:'Expired, no runner',taken:'Runner accepted',bought:'Item bought, on the way',done:'Delivered',cancelled:'Cancelled'};
const BI = {open:'clock',expired:'timer',taken:'user-check',bought:'shopping-bag',done:'circle-check',cancelled:'circle-x'};
const bdg = s => `<span class="badge b-${s}">${ico(BI[s])}${STATUS[s]}</span>`;

/* ---------- expiry (derived from timestamps; a backend job can later write status:'expired') ---------- */
const waitStart = o => Math.max(o.bumpedAt || o.createdAt || 0, o.when ? (new Date(o.when).getTime() || 0) : 0);
const isExpired = o => !!o && o.status === 'open' && Date.now() - waitStart(o) > EXPIRE_MS;
const ostat = o => isExpired(o) ? 'expired' : o.status;
const waitedMs = o => Math.max(0, Date.now() - (o.bumpedAt || o.createdAt || 0));
const minsLeft = o => Math.max(0, Math.ceil((waitStart(o) + EXPIRE_MS - Date.now()) / 60000));
/* a future-scheduled errand only reaches the board shortly before its time, so
   "schedule for later" actually holds the order instead of exposing it now */
const DUE_LEAD_MS = 10*60000;
const isDue = o => { const t = o && o.when ? (new Date(o.when).getTime() || 0) : 0; return !t || t - Date.now() <= DUE_LEAD_MS; };

/* ---------- "inside the hostel" gate (safety rule from the FAQ) ---------- */
const FEMALE_HOSTELS = HOSTELS.filter(h => h !== 'Boys hostel');
const insideFemale = o => !!(o && o.inside && FEMALE_HOSTELS.includes(o.to));
/* a runner qualifies only if they said they are female AND an admin approved them */
const eligibleInside = u => !!(u && u.gender === 'female' && u.femaleStatus === 'approved');
const canTake = (o, u) => !insideFemale(o) || eligibleInside(u);
const openForRunners = () => S.orders.filter(o => o.status === 'open' && isDue(o) && !isExpired(o) && !(ME && (ME.blocks || []).includes(o.uid)) && (!ME || o.uid !== ME.username) && (!ME || canTake(o, ME)));

/* ---------- runner accountability ---------- */
function strikesOf(uid){
  let cancels = 0, noshows = 0;
  S.orders.forEach(o => (o.dropLog || []).forEach(d => { if(d.uid === uid){ d.type === 'noshow' ? noshows++ : cancels++; } }));
  const done = S.orders.filter(o => o.status === 'done' && o.runner && o.runner.uid === uid).length;
  return {cancels, noshows, strikes: cancels + noshows, done};
}
const durFmt = ms => { const m = Math.round(ms / 60000); return m < 1 ? '< 1 min' : m < 60 ? m + ' min' : (m / 60).toFixed(1).replace(/\.0$/, '') + ' hr'; };
const SUPPORT_PHONE = '2340000000000'; /* TODO: put the LaZy Nile support number here, e.g. 2348012345678 */
const intl = p => { p = String(p||'').replace(/\D/g,''); return p.startsWith('0') ? '234' + p.slice(1) : p; };
const waLink = (p, t) => 'https://wa.me/' + intl(p) + (t ? '?text=' + encodeURIComponent(t) : '');
const QUICK = {runner:["I'm at the vendor",'On my way','Outside','Item unavailable'], customer:["I'm coming down",'Please wait','Thank you']};
const naira = n => '₦' + Math.round(n).toLocaleString('en-NG');
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lsGet(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d }catch(e){ return d } }
function lsSet(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }

/* ---------- data layer: shared db when available, else this browser only ---------- */
const S = { contacts: {}, orders: [], posts: [], users: [], settled: {}, promo: false, announce: '', lastMsg: {}, audit: [], mode: 'local', ready: false, timeout: false, authReady: false };
const subs = new Set();
const notify = () => subs.forEach(f => f());
let db = null, auth = null, WANT_USERS = false;

const local = {
  load(){ const d = lsGet('lazynile', {}); S.orders = d.orders || []; S.settled = d.settled || {}; S.posts = d.posts || []; S.promo = !!d.promo; S.announce = d.announce || ''; S.audit = d.audit || []; },
  patch(p){ lsSet('lazynile', {...lsGet('lazynile', {}), ...p}); }
};
async function putOrder(o){
  if(db){ await db.doc('orders/' + o.id).set(o); return; }
  local.load();
  const i = S.orders.findIndex(x => x.id === o.id);
  i < 0 ? S.orders.unshift(o) : S.orders[i] = o;
  local.patch({orders: S.orders}); notify();
}
/* update an order from a FRESH read inside a transaction, so concurrent edits
   (customer confirms price while runner marks bought, bump vs claim, ...) can't
   silently clobber each other with a stale whole-doc overwrite. The mutator gets
   the current doc and returns the next one; throwing inside it aborts the write.
   (claimOrder below already worked this way; this generalizes it.) */
async function transactOrder(id, mutator){
  if(db){
    const ref = db.doc('orders/' + id); let next = null;
    await db.runTransaction(async tx => {
      const s = await tx.get(ref);
      if(!s.exists) throw new Error('gone');
      next = mutator({...s.data(), id});
      if(!next) throw new Error('gone');
      tx.set(ref, next);
    });
    return next;
  }
  local.load();
  const cur = S.orders.find(o => o.id === id);
  if(!cur) throw new Error('gone');
  const next = mutator({...cur});
  if(!next) throw new Error('gone');
  await putOrder(next);
  return next;
}
/* same fresh-read transaction for posts (reply appends used to lose concurrent replies) */
async function transactPost(id, mutator){
  if(db){
    const ref = db.doc('posts/' + id); let next = null;
    await db.runTransaction(async tx => {
      const s = await tx.get(ref);
      if(!s.exists) throw new Error('gone');
      next = mutator({...s.data(), id});
      if(!next) throw new Error('gone');
      tx.set(ref, next);
    });
    return next;
  }
  local.load();
  const cur = S.posts.find(p => p.id === id);
  if(!cur) throw new Error('gone');
  const next = mutator({...cur});
  if(!next) throw new Error('gone');
  await putPost(next);
  return next;
}
/* claim an open order: re-read fresh, write with a unique token, then confirm the token survived (last writer wins otherwise) */
async function claimOrder(id, build){
  if(db){
    const ref = db.doc('orders/' + id), token = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); let next = null;
    try{ await db.runTransaction(async tx => { const s = await tx.get(ref), cur = s.exists ? {...s.data(), id} : null; if(!cur || cur.status !== 'open' || isExpired(cur) || !isDue(cur)) throw new Error('gone'); next = {...build(cur), claim:token}; tx.set(ref, next); }); return {ok:true, order:next}; }
    catch(e){ return {ok:false}; }
  }
  let cur;
  if(db){ const s = await db.doc('orders/' + id).get(); cur = s.exists ? {...s.data(), id} : null; }
  else { local.load(); cur = S.orders.find(o => o.id === id); }
  if(!cur || cur.status !== 'open' || isExpired(cur)) return {ok:false};
  const token = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
  const next = {...build(cur), claim: token};
  await putOrder(next);
  if(!db) return {ok:true, order:next};
  await new Promise(r => setTimeout(r, 800));
  const chk = await db.doc('orders/' + id).get();
  return chk.exists && chk.data().claim === token ? {ok:true, order:next} : {ok:false};
}
async function putPost(p){
  if(db){ await db.doc('posts/' + p.id).set(p); return; }
  local.load(); const i = S.posts.findIndex(x => x.id === p.id); i < 0 ? S.posts.unshift(p) : S.posts[i] = p;
  local.patch({posts: S.posts}); notify();
}
async function delPost(id){
  if(db){ await db.doc('posts/' + id).delete(); return; }
  local.load(); S.posts = S.posts.filter(x => x.id !== id); local.patch({posts: S.posts}); notify();
}
async function setSettled(id, on){
  if(db){ const r = db.doc('settled/' + id); on ? await r.set({at: Date.now()}) : await r.delete(); return; }
  local.load(); on ? S.settled[id] = Date.now() : delete S.settled[id];
  local.patch({settled: S.settled}); notify();
}
async function setPromo(on){
  if(db){ await db.doc('settings/main').set({promo: on, announce: S.announce}); return; }
  S.promo = on; local.patch({promo: on}); notify();
}
async function setAnnounce(t){
  if(db){ await db.doc('settings/main').set({promo: S.promo, announce: t}); return; }
  S.announce = t; local.patch({announce: t}); notify();
}
async function initData(){
  try{
    const cfg = window.FIREBASE_CONFIG || window.SB_CONFIG;
    if(window.firebase && cfg){
      firebase.initializeApp(cfg); db = firebase.firestore(); auth = firebase.auth();
      try{ db.enablePersistence({synchronizeTabs:true}).catch(() => {}); }catch(_){}
    } else if(window.firebase){
      console.error('[LaZy Nile] Firebase SDK loaded but no config found: window.FIREBASE_CONFIG is undefined. Check firebase-config.js -- falling back to local-only mode.');
    }
  }catch(e){ console.error('[LaZy Nile] Firebase init failed -- falling back to local-only mode:', e); db = null; auth = null; }
  if(!db){
    local.load(); S.ready = true;
    window.addEventListener('storage', () => { local.load(); notify(); chatSubs.forEach(f => f()); });
    return;
  }
  S.mode = 'shared'; S.ready = true;
  db.doc('settings/main').onSnapshot(s => { const d = s.data() || {}; S.promo = !!d.promo; S.announce = d.announce || ''; notify(); }, dataErr);
}

/* ---------- live listeners: started after sign-in, stopped on sign-out ---------- */
let unsubs = [];
const ordSrc = {};
/* a live listener failed (offline, permission-denied, ...): surface the
   "trouble reaching live data" banner instead of silently showing stale data.
   Any successful orders snapshot clears it again. */
function dataErr(e){ console.warn('[LaZy Nile] live data listener error:', e && (e.code || e.message)); if(!S.timeout){ S.timeout = true; notify(); } }
function mergeOrders(){ const m = new Map(); Object.values(ordSrc).forEach(a => a.forEach(o => m.set(o.id, o))); S.orders = [...m.values()]; if(S.timeout) S.timeout = false; notify(); }
function listenOrders(key, q){ unsubs.push(q.onSnapshot(s => { ordSrc[key] = s.docs.map(d => ({...d.data(), id:d.id})); mergeOrders(); }, dataErr)); }
function startShared(){
  stopShared();
  if(!db || !ME) return;
  const oc = db.collection('orders'), win = Date.now() - ORDER_WINDOW_DAYS * 864e5, add = u => unsubs.push(u);
  if(ME.role === 'admin') listenOrders('all', oc);
  else { listenOrders('recent', oc.where('createdAt', '>', win)); listenOrders('mine', oc.where('uid', '==', ME.username)); listenOrders('jobs', oc.where('runner.uid', '==', ME.username)); }
  add(db.collection('posts').orderBy('createdAt', 'desc').limit(100).onSnapshot(s => { S.posts = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
  add(db.collection('settled').where('at', '>', win).onSnapshot(s => { S.settled = Object.fromEntries(s.docs.map(d => [d.id, d.data().at])); notify(); }, dataErr));
  add(db.collection('lastmsg').where('members', 'array-contains', ME.username).onSnapshot(s => { const l = {}; s.docs.forEach(d => { const m = d.data(); l[m.oid] = {at:m.at, uid:m.uid}; }); S.lastMsg = l; notify(); }, dataErr));
  if(ME.role === 'admin'){
    add(db.collection('audit').orderBy('at', 'desc').limit(200).onSnapshot(s => { S.audit = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
    add(db.collection('contacts').onSnapshot(s => { s.docs.forEach(d => { S.contacts[d.id] = d.data().phone; }); notify(); }, dataErr));
    if(WANT_USERS) add(db.collection('users').onSnapshot(s => { S.users = s.docs.map(d => ({...d.data(), username:d.id})); notify(); }, dataErr));
  }
}
function stopShared(){ unsubs.forEach(u => { try{ u(); }catch(_){} }); unsubs = []; Object.keys(ordSrc).forEach(k => delete ordSrc[k]); S.timeout = false; if(db){ S.orders = []; S.posts = []; S.settled = {}; S.lastMsg = {}; S.users = []; S.contacts = {}; } }

/* ---------- helpers ---------- */
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.hidden = false; t.classList.remove('in','out'); void t.offsetWidth; t.classList.add('in'); clearTimeout(toast.t); toast.t = setTimeout(() => { t.classList.replace('in','out'); setTimeout(() => { if(t.classList.contains('out')) t.hidden = true; }, 220); }, 2800); }
async function copy(text, label){
  try{ await navigator.clipboard.writeText(text); toast(label || 'Copied'); return true; }
  catch(e){
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    let ok = false; try{ ok = document.execCommand('copy'); }catch(_){}
    ta.remove(); toast(ok ? (label || 'Copied') : 'Could not copy. Select the text and copy it.'); return ok;
  }
}
const ago = ts => { const m = Math.max(0, Math.round((Date.now() - ts) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m/60) + ' hr ago' : Math.round(m/1440) + ' d ago'; };
const sorted = () => [...S.orders].sort((a,b) => (b.createdAt||0) - (a.createdAt||0));
const cutFor = o => o.cut ?? Math.round(o.fee * CUT);
const initials = n => (n || '?').split(/\s+/).filter(Boolean).slice(0,2).map(w => w[0].toUpperCase()).join('');
function pageHead(eyebrow, title, lead){ return `<div class="pagehead"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</div>`; }
const LOGO = `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="var(--brand)"/><path d="M6 20c3-4.5 6-4.5 9 0s6 4.5 9 0 3-3 4-2.5" stroke="var(--on-brand)" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M6 13c3-4.5 6-4.5 9 0s6 4.5 9 0 3-3 4-2.5" stroke="var(--accent)" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>`;

/* ---------- accounts (shared by both pages) ---------- */
const SESSION_KEY = 'lazynile_session';
let ME = null, onAuth = () => {};
async function sha(text){
  try{ const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join(''); }
  catch(e){ let h = 5381; for(const c of text) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return 'f' + (h >>> 0).toString(16); }
}
const newSalt = () => Math.random().toString(36).slice(2,10) + Date.now().toString(36);
const hashPw = (pw, salt) => sha(salt + ':' + pw);
async function getUser(u){
  u = String(u).trim().toLowerCase(); if(!u) return null;
  if(db){ const s = await db.doc('users/' + u).get(); return s.exists ? {...s.data(), username:u} : null; }
  const all = lsGet('lazynile_users', {}); return all[u] ? {...all[u], username:u} : null;
}
async function putUser(u, d){
  u = u.toLowerCase();
  if(db) await db.doc('users/' + u).set(d);
  else { const all = lsGet('lazynile_users', {}); all[u] = d; lsSet('lazynile_users', all); S.users = Object.entries(all).map(([k,v]) => ({...v, username:k})); notify(); }
}
async function patchUser(un, patch){
  const u = await getUser(un); if(!u) throw new Error('No such user');
  const {username, ...rest} = u; await putUser(un, {...rest, ...patch});
}
function watchUsers(){
  if(db){ WANT_USERS = true; if(ME && ME.role === 'admin') startShared(); return; }
  const f = () => { const all = lsGet('lazynile_users', {}); S.users = Object.entries(all).map(([k,v]) => ({...v, username:k})); };
  f(); window.addEventListener('storage', () => { f(); notify(); });
}
const meFrom = u => ({username:u.username, name:u.name, phone:u.phone, role:u.role, gender:u.gender || '', matric:u.matric || '', vstatus:u.vstatus || '', femaleStatus:u.femaleStatus || '', avatar:u.avatar || '', trusted:u.trusted || null, blocks:u.blocks || []});
function setMe(u){ ME = meFrom(u); lsSet(SESSION_KEY, ME.username); startShared(); onAuth(); }
/* pull the latest flags (admin approvals, suspension) into the open session */
async function refreshMe(){
  if(!ME) return;
  try{
    const u = await getUser(ME.username); if(!u) return;
    if(u.suspended){ signOut(); return; }
    const n = meFrom(u); if(JSON.stringify(n) !== JSON.stringify(ME)){ const rc = n.role !== ME.role; ME = n; if(rc) startShared(); notify(); }
  }catch(e){}
}
async function doLogin(username, pw){
  let u;
  if(auth){
    const un = String(username).trim().toLowerCase();
    try{ await auth.signInWithEmailAndPassword(un + EMAIL_DOMAIN, pw); }
    catch(e){ throw new Error(e.code === 'auth/too-many-requests' ? 'Too many attempts. Wait a few minutes and try again.' : e.code === 'auth/network-request-failed' ? 'No connection. Check your internet and try again.' : 'Username or password is incorrect.'); }
    u = await getUser(un);
    if(!u){ await auth.signOut(); throw new Error('That account has no profile. Sign up again or contact support.'); }
  } else {
    u = await getUser(username);
    if(!u || (await hashPw(pw, u.salt)) !== u.hash) throw new Error('Username or password is incorrect.');
  }
  if(u.suspended){ if(auth) await auth.signOut(); throw new Error('This account is suspended. Contact LaZy Nile support.'); }
  setMe(u);
}
async function createAccount(d, role){
  const un = d.username.trim().toLowerCase();
  if(!d.name.trim()) throw new Error('Enter your full name.');
  if(!/^[0-9+\s-]{7,16}$/.test(d.phone.trim())) throw new Error('Enter a valid phone number.');
  if(!/^[a-z0-9_.-]{3,24}$/.test(un)) throw new Error('Username must be 3 to 24 letters, numbers, dots, dashes or underscores.');
  if(role !== 'admin' && !['female','male'].includes(d.gender)) throw new Error('Select your gender. It is used to keep female hostels safe.');
  if(d.password.length < 6) throw new Error('Password must be at least 6 characters.');
  if(d.password !== d.confirm) throw new Error('The two passwords do not match.');
  if(!auth && await getUser(un)) throw new Error('That username is taken. Try another.');
  const prof = {name:d.name.trim(), phone:d.phone.trim(), gender: d.gender || '', avatar: d.avatar || '', createdAt: Date.now()};
  if(auth){
    try{ await auth.createUserWithEmailAndPassword(un + EMAIL_DOMAIN, d.password); }
    catch(e){ throw new Error(e.code === 'auth/email-already-in-use' ? 'That username is taken. Try another.' : e.code === 'auth/network-request-failed' ? 'No connection. Check your internet and try again.' : 'Could not create the account. Try again.'); }
    try{ await putUser(un, {...prof, role: role === 'admin' ? 'member' : role}); }  /* admins are promoted through the admins collection, never by writing role */
    catch(e){ try{ await auth.currentUser.delete(); }catch(_){} throw new Error('Could not save your profile. Try again.'); }
  } else {
    const salt = newSalt();
    await putUser(un, {...prof, role, salt, hash: await hashPw(d.password, salt)});
  }
  setMe({username:un, ...prof, role});
}
function signOut(){ if(auth) auth.signOut().catch(() => {}); stopShared(); ME = null; lsSet(SESSION_KEY, null); onAuth(); toast('Logged out'); }
async function restoreSession(){
  if(auth){
    try{ const au = await new Promise(r => { const off = auth.onAuthStateChanged(x => { off(); r(x); }); }); if(au){ const u = await getUser(unFromEmail(au.email)); if(u && !u.suspended) setMe(u); else await auth.signOut(); } }catch(e){}
    return;
  }
  try{ const su = lsGet(SESSION_KEY, null); if(su){ const u = await getUser(su); if(u && !u.suspended) setMe(u); } }catch(e){}
}

/* ---------- chat storage (one conversation per order) ---------- */
const chatSubs = new Set();
const chatKey = oid => 'lazynile_chat_' + oid;
function chatWatch(oid, cb){
  if(!db){
    const f = () => cb(lsGet(chatKey(oid), []));
    chatSubs.add(f); f();
    return () => chatSubs.delete(f);
  }
  const col = db.collection('messages');
  let src = col;
  try{ if(typeof col.where === 'function') src = col.where('oid', '==', oid); }catch(e){ src = col; }
  const unsub = src.onSnapshot(
    s => cb(s.docs.map(d => ({...d.data(), id: d.id})).filter(m => m.oid === oid).sort((a,b) => a.at - b.at)),
    () => toast('Could not load the chat. Check your connection.')
  );
  return typeof unsub === 'function' ? unsub : () => {};
}
async function chatSend(m){
  if(db){ await db.doc('messages/' + m.id).set(m);
    if(!m.sys){ const o = S.orders.find(x => x.id === m.oid); if(o && o.runner) db.doc('lastmsg/' + m.oid).set({oid:m.oid, at:m.at, uid:m.uid, members:[o.uid, o.runner.uid]}).catch(() => {}); }
    return; }
  const list = lsGet(chatKey(m.oid), []); list.push(m);
  localStorage.setItem(chatKey(m.oid), JSON.stringify(list)); /* throws if storage is full */
  chatSubs.forEach(f => f());
}

/* ---------- unread chat, offline queue, badges ---------- */
const readKey = () => 'lazynile_read_' + (ME ? ME.username : 'x');
const markRead = oid => lsSet(readKey(), {...lsGet(readKey(), {}), [oid]: Date.now()});
function unread(oid){
  if(!ME) return false;
  const last = db ? S.lastMsg[oid] : (lsGet(chatKey(oid), []).slice(-1)[0]);
  return !!(last && last.uid !== ME.username && last.at > (lsGet(readKey(), {})[oid] || 0));
}
const unreadCount = () => ME ? S.orders.filter(o => o.runner && (o.uid === ME.username || o.runner.uid === ME.username) && unread(o.id)).length : 0;
const QUEUE = [];
async function flushQueue(){ while(QUEUE.length){ try{ await chatSend(QUEUE[0]); QUEUE.shift(); }catch(e){ return; } } }
window.addEventListener('online', () => { toast('Back online'); flushQueue(); });
window.addEventListener('offline', () => toast("You're offline. Messages will send when you reconnect."));
function badgeOf(n){ return n >= 50 ? ico('trophy') + '50+ deliveries' : n >= 25 ? ico('medal') + '25 deliveries' : n >= 5 ? ico('bike') + '5 deliveries' : ''; }
async function sysMsg(oid, text){ try{ await chatSend({id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), oid, uid:'system', name:'LaZy Nile', at:Date.now(), type:'text', text, sys:true}); }catch(e){} }

/* ---------- privacy: customer phone is only visible to the runner while the item is bought and on the way ---------- */
const phoneVisible = (o, u) => !!(u && o && (o.uid === u.username || (o.runner && o.runner.uid === u.username && o.status === 'bought')));
/* ---------- customers are rated by runners too ---------- */
function custRatingOf(uid){ const r = S.orders.filter(o => o.uid === uid && o.custReview); return r.length ? {n:r.length, avg:r.reduce((a,o) => a + o.custReview.stars, 0) / r.length} : {n:0, avg:0}; }
/* ---------- report cases ---------- */
const CASE = {open:'Open', investigating:'Investigating', refunded:'Refunded', closed:'Closed'};
const CASE_BADGE = {open:'b-open', investigating:'b-taken', refunded:'b-bought', closed:'b-done'};
const caseStatus = r => r.status || (r.reviewed ? 'closed' : 'open');
/* ---------- admin audit log ---------- */
async function logAudit(action, target, detail){
  const e = {id:'a' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), at:Date.now(), by:ME ? ME.username : '?', action, target:target || '', detail:detail || ''};
  try{ if(db) await db.doc('audit/' + e.id).set(e); else { local.load(); S.audit.unshift(e); local.patch({audit:S.audit.slice(0,500)}); notify(); } }catch(_){}
}

/* ---------- profile pictures: cropped square and shrunk to ~112px so they are cheap to store and show ---------- */
function avatarFrom(file){
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); const s = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 112;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 112, 112); res(c.toDataURL('image/jpeg', .8)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
    img.src = url;
  });
}
const avHTML = (name, src, cls = '') => `<span class="av ${cls}">${src && String(src).startsWith('data:image/') ? `<img src="${esc(src)}" alt="">` : (name ? esc(initials(name)) : ico('user'))}</span>`;

/* ---------- Firebase Auth: usernames are mapped to a private email-style login ---------- */
const EMAIL_DOMAIN = '@lazynile.app';
const unFromEmail = e => String(e || '').split('@')[0];
/* ---------- customer phone lives in contacts/{orderId}; Firestore rules only release it to the runner while the item is bought ---------- */
async function putContact(oid, c){
  if(db) await db.doc('contacts/' + oid).set(c);
  else { const a = lsGet('lazynile_contacts', {}); a[oid] = c; lsSet('lazynile_contacts', a); }
  S.contacts[oid] = c.phone;
}
const phoneOf = o => (ME && o.uid === ME.username) ? ME.phone : (S.contacts[o.id] || (db ? '' : o.phone) || '');
const wantContact = new Set();
async function ensureContact(o){
  if(!ME || S.contacts[o.id] !== undefined || wantContact.has(o.id) || !phoneVisible(o, ME)) return;
  wantContact.add(o.id);
  try{ let c; if(db){ const s = await db.doc('contacts/' + o.id).get(); c = s.exists ? s.data() : null; } else c = lsGet('lazynile_contacts', {})[o.id]; S.contacts[o.id] = c ? c.phone : ''; }
  catch(e){ wantContact.delete(o.id); return; }
  notify();
}

/* ---------- PWA: register the service worker (app-shell caching / offline) ---------- */
if('serviceWorker' in navigator){
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
