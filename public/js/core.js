/* NileDash shared code: used by index.html and admin.html */
const BASE_FEE = 1000, CUT = 0.4;
/* ---- tunable rules (change here) ---- */
const EXPIRE_MS = 30*60000;        /* open orders expire after 30 min with no courier */
const BUMP_FEE = 300;              /* "repost with +N" */
const BUMP_AFTER_MS = 10*60000;    /* customer can bump a still-open order after this */
const URGENT_NUDGE_MS = 8*60000;   /* urgent orders still open after this get pushed to couriers */
const SETTLE_DAYS = 2;             /* couriers should settle NileDash's 40% within this many days */
const STRIKE_WARN = 3;             /* cancellations + no-shows before the admin sees a red flag */
const ORDER_WINDOW_DAYS = 90;      /* Firestore: every signed-in user live-loads orders created in this window (fewer reads) plus all of their own */
const REQUIRE_PRICE_CONFIRM = true;  /* true = courier must send an item price and the customer must confirm it before "Item bought" */
const REQUIRE_VERIFIED = true;     /* couriers must be admin-verified (Student ID checked) before accepting a task */
const HOSTELS = ['Lake Victoria','Lake Tana','White Nile','Nile Delta','Shebelle','Mississippi','Black Volta','Limpopo','Congo','Niger','Zambezi','Ubangi','Lake Chad','Boys hostel'];
const SPOTS = {
  'Food court':["Cherry's Kitchen",'Delicias','Pizza 360','Street Food','W Sauce','Suya 17','Plates and Perks','Quick Fix','Dot Cafe',"B's Chops and Grill","Yammy's",'Trailblazers',"Freeny's","Zulky's",'Paparimz'],
  'Around campus':['Niger','Congo','Ubangi','Limpopo','Car park','Mini mart','Other']
};
const STATUS = {open:'Waiting for a courier',expired:'Expired, no courier',taken:'Courier accepted',bought:'Item bought, on the way',done:'Delivered',cancelled:'Cancelled'};
const BI = {open:'clock',expired:'timer',taken:'user-check',bought:'shopping-bag',done:'circle-check',cancelled:'circle-x'};
const bdg = s => `<span class="badge b-${s}">${ico(BI[s])}${STATUS[s]}</span>`;

/* ---------- expiry (derived from timestamps; a backend job can later write status:'expired') ---------- */
const waitStart = o => Math.max(o.bumpedAt || o.createdAt || 0, o.when ? (new Date(o.when).getTime() || 0) : 0);
const isExpired = o => !!o && o.status === 'open' && Date.now() - waitStart(o) > EXPIRE_MS;
const ostat = o => isExpired(o) ? 'expired' : o.status;
const waitedMs = o => Math.max(0, Date.now() - (o.bumpedAt || o.createdAt || 0));
const minsLeft = o => Math.max(0, Math.ceil((waitStart(o) + EXPIRE_MS - Date.now()) / 60000));
/* a future-scheduled task only reaches the board shortly before its time, so
   "schedule for later" actually holds the order instead of exposing it now */
const DUE_LEAD_MS = 10*60000;
const isDue = o => { const t = o && o.when ? (new Date(o.when).getTime() || 0) : 0; return !t || t - Date.now() <= DUE_LEAD_MS; };

/* ---------- "inside the hostel" gate (safety rule from the FAQ) ---------- */
const FEMALE_HOSTELS = HOSTELS.filter(h => h !== 'Boys hostel');
const insideFemale = o => !!(o && o.inside && FEMALE_HOSTELS.includes(o.to));
/* a courier qualifies only if they said they are female AND an admin approved them */
const eligibleInside = u => !!(u && u.gender === 'female' && u.femaleStatus === 'approved');
const canTake = (o, u) => !insideFemale(o) || eligibleInside(u);
const openForRunners = () => S.orders.filter(o => o.status === 'open' && isDue(o) && !isExpired(o) && !(ME && (ME.blocks || []).includes(o.uid)) && (!ME || o.uid !== ME.username) && (!ME || canTake(o, ME)));

/* ---------- courier accountability ---------- */
function strikesOf(uid){
  let cancels = 0, noshows = 0;
  S.orders.forEach(o => (o.dropLog || []).forEach(d => { if(d.uid === uid){ d.type === 'noshow' ? noshows++ : cancels++; } }));
  const done = S.orders.filter(o => o.status === 'done' && o.runner && o.runner.uid === uid).length;
  return {cancels, noshows, strikes: cancels + noshows, done};
}
const durFmt = ms => { const m = Math.round(ms / 60000); return m < 1 ? '< 1 min' : m < 60 ? m + ' min' : (m / 60).toFixed(1).replace(/\.0$/, '') + ' hr'; };
const intl = p => { p = String(p||'').replace(/\D/g,''); return p.startsWith('0') ? '234' + p.slice(1) : p; };
const waLink = (p, t) => 'https://wa.me/' + intl(p) + (t ? '?text=' + encodeURIComponent(t) : '');
/* manual theme (dark/light) on top of the CSS-variable palettes */
function getTheme(){ try{ const t = localStorage.getItem('lazynile_theme'); if(t === 'dark' || t === 'light') return t; }catch(_){} return (typeof window !== 'undefined' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; }
function applyTheme(t, save){
  document.documentElement.dataset.theme = t;
  if(save !== false){ try{ localStorage.setItem('lazynile_theme', t); }catch(_){} }
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.content = t === 'dark' ? '#0A1319' : '#0B5D5A');
}
function toggleTheme(){ const t = getTheme() === 'dark' ? 'light' : 'dark'; applyTheme(t); return t; }
try{ applyTheme(getTheme(), false); }catch(_){}
/* shareable deep link to a task on the board + WhatsApp share text */
function taskLink(o){ return location.origin + BASE + '/board?task=' + o.id; }
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function taskCode(){ const r = () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return 'ND-' + r() + r() + r() + '-' + r() + r() + r(); }
function normCode(s){ return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function taskShareText(o){ return 'NileDash task: ' + o.item + '\n' + o.from + ' \u2192 ' + o.to + (o.room ? ', ' + o.room : '') + '\nFee: ' + naira(o.fee) + (o.urgent ? ' \u00b7 URGENT' : '') + '\nCan you help? Open it here: ' + taskLink(o); }
const QUICK = {runner:["I'm at the vendor",'On my way','Outside','Item unavailable'], customer:["I'm coming down",'Please wait','Thank you']};
const naira = n => '₦' + Math.round(n).toLocaleString('en-NG');
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lsGet(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d }catch(e){ return d } }
function lsSet(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }

/* ---------- data layer: shared db when available, else this browser only ---------- */
const S = { contacts: {}, orders: [], posts: [], users: [], settled: {}, support: [], promo: false, promoCodes: {}, announce: '', lastMsg: {}, audit: [], mode: 'local', ready: false, timeout: false, authReady: false };
const subs = new Set();
const notify = () => subs.forEach(f => f());
let db = null, auth = null, WANT_USERS = false;

const local = {
  load(){ const d = lsGet('lazynile', {}); S.orders = d.orders || []; S.settled = d.settled || {}; S.posts = d.posts || []; S.promo = !!d.promo; S.promoCodes = d.promoCodes || {}; S.announce = d.announce || ''; S.audit = d.audit || []; },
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
   (customer confirms price while courier marks bought, bump vs claim, ...) can't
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
  if(db){ await db.doc('settings/main').set({promo: on, announce: S.announce}, {merge:true}); return; }
  S.promo = on; local.patch({promo: on}); notify();
}
async function setAnnounce(t){
  if(db){ await db.doc('settings/main').set({promo: S.promo, announce: t}, {merge:true}); return; }
  S.announce = t; local.patch({announce: t}); notify();
}
/* promo codes live on the same settings doc ({CODE:{pct,maxUses,active,expiresAt}}):
   merge-sets above preserve them. S.promoCodes is filled by the settings listener. */
async function setPromoCodes(codes){
  if(db){ await db.doc('settings/main').set({promoCodes: codes}, {merge:true}); S.promoCodes = codes; notify(); return; }
  S.promoCodes = codes; local.patch({promoCodes: codes}); notify();
}
async function initData(){
  try{
    const cfg = window.FIREBASE_CONFIG || window.SB_CONFIG;
    if(window.firebase && cfg){
      firebase.initializeApp(cfg); db = firebase.firestore(); auth = firebase.auth();
      try{ db.enablePersistence({synchronizeTabs:true}).catch(() => {}); }catch(_){}
    } else if(window.firebase){
      console.error('[NileDash] Firebase SDK loaded but no config found: window.FIREBASE_CONFIG is undefined. Check firebase-config.js -- falling back to local-only mode.');
    }
  }catch(e){ console.error('[NileDash] Firebase init failed -- falling back to local-only mode:', e); db = null; auth = null; }
  if(!db){
    local.load(); S.ready = true;
    window.addEventListener('storage', () => { local.load(); notify(); chatSubs.forEach(f => f()); });
    return;
  }
  S.mode = 'shared'; S.ready = true;
  db.doc('settings/main').onSnapshot(s => { const d = s.data() || {}; S.promo = !!d.promo; S.announce = d.announce || ''; S.promoCodes = d.promoCodes || {}; notify(); }, dataErr);
}

/* ---------- live listeners: started after sign-in, stopped on sign-out ---------- */
let unsubs = [];
const ordSrc = {};
/* a live listener failed (offline, permission-denied, ...): surface the
   "trouble reaching live data" banner instead of silently showing stale data.
   Any successful orders snapshot clears it again. */
function dataErr(e){ console.warn('[NileDash] live data listener error:', e && (e.code || e.message)); if(!S.timeout){ S.timeout = true; notify(); } }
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
  const loadContacts = q => q.onSnapshot(s => { s.docs.forEach(d => { S.contacts[d.id] = d.data(); }); notify(); }, dataErr);
  const loadSupport = q => q.onSnapshot(s => { S.support = s.docs.map(d => ({...d.data(), id:d.id})).sort((a, b) => b.at - a.at); notify(); }, dataErr);
  if(ME.role === 'admin'){
    add(db.collection('audit').orderBy('at', 'desc').limit(200).onSnapshot(s => { S.audit = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
    add(loadContacts(db.collection('contacts')));
    add(loadSupport(db.collection('support').orderBy('at', 'desc').limit(100)));
    if(WANT_USERS) add(db.collection('users').onSnapshot(s => { S.users = s.docs.map(d => ({...d.data(), username:d.id})); notify(); }, dataErr));
  } else {
    /* participants-only contact records: my tasks as customer + tasks I run as courier */
    add(loadContacts(db.collection('contacts').where('uid', '==', ME.username)));
    add(loadContacts(db.collection('contacts').where('courierUid', '==', ME.username)));
    add(loadSupport(db.collection('support').where('uid', '==', ME.username)));
  }
}
function stopShared(){ unsubs.forEach(u => { try{ u(); }catch(_){} }); unsubs = []; Object.keys(ordSrc).forEach(k => delete ordSrc[k]); S.timeout = false; if(db){ S.orders = []; S.posts = []; S.settled = {}; S.lastMsg = {}; S.users = []; S.contacts = {}; S.support = []; } }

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
const LOGO = `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="var(--brand)"/><path d="M7 25.8c2.2-1.8 4.3-1.8 6.5 0s4.3 1.8 6.5 0 4-1.6 6-.8" stroke="var(--accent)" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M10.5 21v-13L23.5 21V8" stroke="var(--on-brand)" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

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
const meFrom = u => ({username:u.username, name:u.name, phone:u.phone, role:u.role, gender:u.gender || '', matric:u.matric || '', vstatus:u.vstatus || '', femaleStatus:u.femaleStatus || '', avatar:u.avatar || '', trusted:u.trusted || null, blocks:u.blocks || [], bank:u.bank || '', account:u.account || '', accName:u.accName || '', referredBy:u.referredBy || ''});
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
  if(u.suspended){ if(auth) await auth.signOut(); throw new Error('This account is suspended. Contact NileDash support.'); }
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
  const refBy = String(lsGet('lazynile_ref', '') || '').toLowerCase(); /* ?ref=<username> invite link captured on landing */
  if(/^[a-z0-9_.-]{3,24}$/.test(refBy) && refBy !== un) prof.referredBy = refBy;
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
async function sysMsg(oid, text){ try{ await chatSend({id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), oid, uid:'system', name:'NileDash', at:Date.now(), type:'text', text, sys:true}); }catch(e){} }

/* ---------- privacy: customer phone is only visible to the courier while the item is bought and on the way ---------- */
const phoneVisible = (o, u) => !!(u && o && (o.uid === u.username || (o.runner && o.runner.uid === u.username && o.status === 'bought')));
/* ---------- customers are rated by couriers too ---------- */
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
/* clean-path URLs: /board, /orders, /chat/<orderId> ... (base prefix on
   subpath hosts like GitHub Pages, where the app lives under /lazynilee) */
const BASE = (() => { try{ const p = location.pathname; return (p === '/lazynilee' || p.startsWith('/lazynilee/')) ? '/lazynilee' : ''; }catch(_){ return ''; } })();
function pathSegs(){ const p = location.pathname.slice(BASE.length).replace(/^\/+/, '').replace(/\/+$/, ''); return p ? p.split('/').filter(Boolean) : []; }
function goPath(path, replace){
  const url = BASE + (path.charAt(0) === '/' ? path : '/' + path);
  if((location.pathname + location.search) !== url){ if(replace) history.replaceState({}, '', url); else history.pushState({}, '', url); }
}
/* ---------- customer phone lives in contacts/{orderId}; Firestore rules only release it to the courier while the item is bought ---------- */
/* Sensitive per-task fields (phones, bank, handover PIN) live in the
   participants-only contacts/{orderId} record — never in the order document,
   which every signed-in user can read. S.contacts[oid] = {uid, name, phone,
   courierUid?, courierName?, courierPhone?, bank?, account?, accName?, pin?}. */
/* ---------- support tickets (in-app help -> admin dashboard) ---------- */
function supportList(){ if(!ME) return []; const a = db ? (S.support || []) : lsGet('lazynile_support', []); return a.filter(t => ME.role === 'admin' || t.uid === ME.username).sort((x, y) => y.at - x.at); }
async function submitSupport(text){
  const doc = {id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), uid:ME.username, name:ME.name, text:String(text).slice(0, 2000), at:Date.now(), status:'open'};
  if(db){ await db.collection('support').doc(doc.id).set(doc); }
  else { const a = lsGet('lazynile_support', []); a.unshift(doc); lsSet('lazynile_support', a); S.support = a; notify(); }
  return doc;
}
async function setSupportStatus(id, status, reply){
  const patch = {status};
  if(reply !== undefined) patch.reply = reply;
  if(status === 'replied'){ patch.repliedAt = Date.now(); patch.replyBy = ME.username; }
  if(db){ await db.doc('support/' + id).set(patch, {merge:true}); }
  else { const a = lsGet('lazynile_support', []); const t = a.find(x => x.id === id); if(t){ Object.assign(t, patch); lsSet('lazynile_support', a); S.support = a; notify(); } }
}
async function putContact(oid, c, merge){
  const cur = (S.contacts[oid] && typeof S.contacts[oid] === 'object') ? S.contacts[oid] : {};
  const next = merge ? {...cur, ...c} : c;
  if(db) await db.doc('contacts/' + oid).set(next, {merge:true});
  else { const a = lsGet('lazynile_contacts', {}); a[oid] = next; lsSet('lazynile_contacts', a); }
  S.contacts[oid] = next;
}
function contactOf(o){
  if(!o) return {};
  const c = S.contacts[o.id];
  if(c && typeof c === 'object') return c;
  if(!db) return lsGet('lazynile_contacts', {})[o.id] || {};
  return {};
}
const phoneOf = o => {
  if(!o) return '';
  if(ME && o.uid === ME.username) return ME.phone || '';
  const c = contactOf(o);
  return c.phone || (!db ? (o.phone || '') : '');
};
/* the customer's view of the assigned courier's phone / the handover PIN */
function myCourierPhone(o){
  if(!o || !ME) return '';
  const c = contactOf(o);
  if(o.uid === ME.username) return (o.runner && o.runner.uid) ? (c.courierPhone || '') : '';
  if(o.runner && o.runner.uid === ME.username) return ME.phone || '';
  return '';
}
function myPin(o){
  if(!o || !ME) return '';
  const c = contactOf(o);
  if(o.uid === ME.username) return c.pin || '';
  if(o.runner && o.runner.uid === ME.username) return c.pin || '';
  return '';
}
const wantContact = new Set();
async function ensureContact(o){
  if(!ME || S.contacts[o.id] !== undefined || wantContact.has(o.id) || !phoneVisible(o, ME)) return;
  wantContact.add(o.id);
  try{ let c; if(db){ const s = await db.doc('contacts/' + o.id).get(); c = s.exists ? s.data() : null; } else c = lsGet('lazynile_contacts', {})[o.id]; S.contacts[o.id] = c || ''; }
  catch(e){ wantContact.delete(o.id); return; }
  notify();
}

/* ---------- PWA: register the service worker (app-shell caching / offline) ---------- */
if('serviceWorker' in navigator){
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}

/* ---------- board search/filter/sort (pure, unit-tested) ---------- */
function boardQuery(list, o){
  o = o || {};
  let out = [...list];
  const q = String(o.q || '').trim().toLowerCase();
  if(q) out = out.filter(x => [x.item, x.name, x.from, x.from2, x.to, x.room, x.notes].join(' ').toLowerCase().includes(q));
  const mf = +o.minFee || 0;
  if(mf) out = out.filter(x => x.fee >= mf);
  if(o.sort === 'fee-desc') out.sort((a, b) => b.fee - a.fee);
  else if(o.sort === 'fee-asc') out.sort((a, b) => a.fee - b.fee);
  else if(o.sort === 'newest') out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return out;
}

/* ---------- popular items (menu-lite: derived from real orders) ---------- */
function popularItems(orders, limit){
  const m = new Map();
  (orders || []).forEach(o => {
    if(!o.item || !o.from) return;
    const k = o.item.trim().toLowerCase() + '|' + o.from;
    const e = m.get(k) || {item:o.item.trim(), from:o.from, count:0};
    e.count++; m.set(k, e);
  });
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, limit || 6);
}

/* ---------- location sharing links (no Maps API key needed) ---------- */
const mapsLink = (lat, lng) => 'https://www.google.com/maps/search/?api=1&query=' + (+lat).toFixed(6) + ',' + (+lng).toFixed(6);
function osmEmbed(lat, lng){
  lat = +lat; lng = +lng;
  const d = 0.01;
  return 'https://www.openstreetmap.org/export/embed.html?bbox=' + (lng-d) + '%2C' + (lat-d) + '%2C' + (lng+d) + '%2C' + (lat+d) + '&layer=mapnik&marker=' + lat + '%2C' + lng;
}

/* ---------- group tasks: fee split maths ---------- */
function groupShare(o){
  const members = (o && o.groupMembers) || [];
  const payable = Math.max(0, (o ? o.fee : 0) - (o && o.promoDiscount ? o.promoDiscount : 0));
  return {members, count: members.length + 1, perPerson: Math.round(payable / (members.length + 1))};
}

/* ---------- promo codes ---------- */
/* codeObj: {pct, maxUses, uses?, active, expiresAt}; redemptions counted from orders by the caller.
   The discount comes off the fee the CUSTOMER pays; the courier still earns the full fee
   (the platform absorbs it), so `cut` stays based on o.fee. Returns null when not usable. */
function promoDiscount(codeObj, fee, redemptions, now){
  if(!codeObj || codeObj.active === false) return null;
  if(codeObj.expiresAt && now > codeObj.expiresAt) return null;
  if(codeObj.maxUses > 0 && (redemptions || 0) >= codeObj.maxUses) return null;
  const pct = Math.min(100, Math.max(0, +codeObj.pct || 0));
  if(!pct) return null;
  let amount = Math.round(fee * pct / 100);
  amount = Math.min(amount, Math.max(0, fee - 100)); /* never make the fee negative or zero */
  return amount > 0 ? {pct, amount} : null;
}

/* ---------- notification inbox (derived client-side from live order data) ----------
   No extra collection and no server needed: events are recomputed from the orders
   the user already receives. Read state is per-browser localStorage. */
function deriveNotifs(me, orders, settled, now){
  if(!me || !me.username) return [];
  now = now || Date.now();
  settled = settled || {};
  const out = [];
  const mySpots = new Set();
  (orders || []).forEach(o => { if(o.runner && o.runner.uid === me.username && o.status === 'taken'){ mySpots.add(o.from); if(o.from2) mySpots.add(o.from2); } });
  (orders || []).forEach(o => {
    const mine = o.uid === me.username, myRun = !!(o.runner && o.runner.uid === me.username);
    if(mine){
      if(o.takenAt && o.runner) out.push({key:'accepted:' + o.id + ':' + o.takenAt, at:o.takenAt, type:'accepted', oid:o.id, title:'Courier accepted your task', body:(o.runner.name || 'A courier') + ' is on the way to ' + o.from + (o.runner.eta ? ' · ETA ' + o.runner.eta : '')});
      if(o.price && o.price.confirmedAt) out.push({key:'priceok:' + o.id + ':' + o.price.confirmedAt, at:o.price.confirmedAt, type:'price', oid:o.id, title:'Price confirmed', body:'You confirmed ' + naira(o.price.amount) + ' for ' + o.item});
      if(o.boughtAt) out.push({key:'bought:' + o.id + ':' + o.boughtAt, at:o.boughtAt, type:'bought', oid:o.id, title:'Item bought', body:(o.runner ? o.runner.name : 'Your courier') + ' is on the way to you with ' + o.item});
      if(o.doneAt) out.push({key:'done:' + o.id + ':' + o.doneAt, at:o.doneAt, type:'done', oid:o.id, title:'Delivered', body:o.item + ' was delivered' + (o.review ? '' : ' — leave your courier a review')});
      (o.reports || []).forEach((r, i) => {
        if(r.by !== me.username) return;
        const h = (r.history || []).filter(x => x.by !== me.username).pop();
        if(h) out.push({key:'report:' + o.id + ':' + i + ':' + h.at, at:h.at, type:'report', oid:o.id, title:'Report update: ' + (CASE[h.status] || h.status), body:o.item + (h.amount ? ' · refund ' + naira(h.amount) : '')});
      });
    }
    if(myRun){
      if(o.price && o.price.at && !o.price.confirmedAt && o.status === 'taken') out.push({key:'pricewait:' + o.id + ':' + o.price.msgId, at:o.price.at, type:'pricewait', oid:o.id, title:'Waiting for price confirmation', body:'You sent ' + naira(o.price.amount) + ' for ' + o.item});
      if(o.paid && o.paid.at && !o.received) out.push({key:'paid:' + o.id + ':' + o.paid.at, at:o.paid.at, type:'paid', oid:o.id, title:'Customer paid', body:'Confirm receipt for ' + o.item + ' when the money lands'});
      if(o.status === 'done' && o.doneAt && cutFor(o) > 0 && !settled[o.id]) out.push({key:'settle:' + o.id + ':' + o.doneAt, at:o.doneAt, type:'settle', oid:o.id, title:'Settlement due', body:'You owe NileDash ' + naira(cutFor(o)) + ' for ' + o.item});
      if(o.status === 'open') {} /* courier can't be courier of an open order */
    }
    if(!mine && !myRun && o.status === 'open' && o.urgent && isDue(o) && !isExpired(o) && canTake(o, me) && waitedMs(o) >= URGENT_NUDGE_MS && (mySpots.has(o.from) || (o.from2 && mySpots.has(o.from2))))
      out.push({key:'urgent:' + o.id + ':' + (o.bumpedAt || o.createdAt || 0), at:o.bumpedAt || o.createdAt || 0, type:'urgent', oid:o.id, title:'Urgent task waiting', body:o.item + ' · ' + o.from + ' → ' + o.to});
  });
  return out.sort((a, b) => b.at - a.at).slice(0, 50);
}
const notifReadKey = () => 'lazynile_notifs_read_' + (ME ? ME.username : 'x');
const notifReadMap = () => lsGet(notifReadKey(), {});
const unreadNotifs = list => (list || []).filter(n => !notifReadMap()[n.key]);
function markNotifRead(key){ const m = notifReadMap(); m[key] = Date.now(); lsSet(notifReadKey(), m); }
function markAllNotifsRead(list){ const m = notifReadMap(); (list || []).forEach(n => { m[n.key] = Date.now(); }); lsSet(notifReadKey(), m); }

/* ---------- privacy export assembly (pure) ---------- */
function collectMyData(userDoc, orders, posts, messagesByOrder){
  const u = {...(userDoc || {})};
  delete u.hash; delete u.salt; /* never export password material, even in local mode */
  const flat = [];
  Object.entries(messagesByOrder || {}).forEach(([oid, msgs]) => (msgs || []).forEach(m => flat.push({oid, ...m})));
  return {
    exportedAt: new Date().toISOString(),
    profile: u,
    orders: orders || [],
    posts: posts || [],
    messages: flat.sort((a, b) => (a.at || 0) - (b.at || 0))
  };
}
