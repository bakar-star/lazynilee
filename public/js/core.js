/* NileForge data layer — auth, profiles, posts, friends, DMs, projects, circles, presence.
   No payments, no orders, no settlements. Same Firebase project, same PWA shell. */
const ONLINE_STALE_MS = 15*60000;
const HOSTELS = ['Lake Victoria','Lake Tana','White Nile','Nile Delta','Shebelle','Mississippi','Black Volta','Limpopo','Congo','Niger','Zambezi','Ubangi','Lake Chad','Boys hostel'];
const CATEGORIES = ['Web & Apps','AI & Data','Design','Research','Business','Social Impact','Hardware','Content','Other'];
const ROLES = ['Lead','Builder','Researcher','Designer','Storyteller'];
const SKILLS = ['JavaScript','Python','UI Design','Figma','Research','Writing','Video','Data','Marketing','Electronics','Public Speaking','Project Management','Flutter','Firebase','Canva','Excel'];
const PSTATUS = {idea:'Idea', building:'Building', showcase:'Showcase', shipped:'Shipped'};
const PBI = {idea:'sparkles', building:'hammer', showcase:'trophy', shipped:'circle-check'};
const pbdg = s => `<span class="badge b-${s}">${ico(PBI[s])}${PSTATUS[s] || s}</span>`;
function getTheme(){ try{ const t = localStorage.getItem('lazynile_theme'); if(t === 'dark' || t === 'light') return t; }catch(_){} return (typeof window !== 'undefined' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; }
function applyTheme(t, save){
  document.documentElement.dataset.theme = t;
  if(save !== false){ try{ localStorage.setItem('lazynile_theme', t); }catch(_){} }
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.content = t === 'dark' ? '#0A1319' : '#0B5D5A');
}
function toggleTheme(){ const t = getTheme() === 'dark' ? 'light' : 'dark'; applyTheme(t); return t; }
try{ applyTheme(getTheme(), false); }catch(_){}
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lsGet(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d }catch(e){ return d } }
function lsSet(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
const S = { projects: [], circles: [], posts: [], users: [], support: [], profiles: {}, private: {}, presence: {}, friendships: [], dms: {}, announce: '', lastMsg: {}, audit: [], mode: 'local', ready: false, timeout: false, authReady: false };
const subs = new Set();
const notify = () => subs.forEach(f => f());
let _renderSig = '';
function dataSignature(){
  try{
    const prj = S.projects.map(p => p.id + (p.updatedAt||0) + crewSize(p.members) + (p.tasks||[]).filter(t=>t.done).length + (p.likes||[]).length + p.status).join(',');
    const cir = S.circles.map(c => c.id + (c.updatedAt||0) + crewSize(c.members)).join(',');
    const pst = S.posts.length + ':' + (S.posts[0] ? S.posts[0].id : '') + ':' + S.posts.reduce((a, p) => a + (p.likes ? p.likes.length : 0) + (p.replies ? p.replies.length : 0), 0);
    const sup = S.support.length + ':' + S.support.reduce((a, s) => a + ((s.status || '')[0] || ''), '');
    const fr = S.friendships.map(f => f.status).join(',');
    const dms = Object.entries(S.dms || {}).map(([k, t]) => k + (t.lastAt || 0) + (((t.read || {})[ME ? ME.username : '']) || 0)).join(',');
    const onl = [...new Set([...Object.keys(S.presence || {}).filter(u => isOnline(u)), ...(ME && isOnline(ME.username) ? [ME.username] : [])])].sort().join(',');
    const lm = Object.entries(S.lastMsg || {}).map(([k, v]) => k + v.at + v.uid).join(',');
    const usr = S.users.length;
    const aud = S.audit.length + ':' + (S.audit[0] ? S.audit[0].at : 0);
    const ctl = (S.announce || '') + '|' + (S.timeout ? 1 : 0) + '|' + (S.mode || '');
    const me = ME ? ME.username + (ME.name || '') + ((ME.skills||[]).join(',')) + ((ME.avatar || '').length) : '';
    return [me, prj, cir, pst, sup, fr, dms, onl, lm, usr, aud, ctl].join('|');
  }catch(_){ return null; }
}
function sigChanged(){ const s = dataSignature(); if(s === null) return true; if(s === _renderSig) return false; _renderSig = s; return true; }
let db = null, auth = null, WANT_USERS = false;
const local = {
  load(){ const d = lsGet('nileforge', {}); S.projects = d.projects || []; S.circles = d.circles || []; S.posts = d.posts || []; S.announce = d.announce || ''; S.audit = d.audit || []; },
  patch(p){ lsSet('nileforge', {...lsGet('nileforge', {}), ...p}); }
};
async function putProject(p){
  if(db){ await db.doc('projects/' + p.id).set(p); return; }
  local.load(); const i = S.projects.findIndex(x => x.id === p.id); i < 0 ? S.projects.unshift(p) : S.projects[i] = p;
  local.patch({projects: S.projects}); notify();
}
async function transactProject(id, mutator){
  if(db){
    const ref = db.doc('projects/' + id); let next = null;
    await db.runTransaction(async tx => { const s = await tx.get(ref); if(!s.exists) throw new Error('gone'); next = mutator({...s.data(), id}); if(!next) throw new Error('gone'); tx.set(ref, next); });
    return next;
  }
  local.load(); const cur = S.projects.find(p => p.id === id); if(!cur) throw new Error('gone');
  const next = mutator({...cur}); if(!next) throw new Error('gone'); await putProject(next); return next;
}
async function delProject(id){
  if(db){ await db.doc('projects/' + id).delete(); return; }
  local.load(); S.projects = S.projects.filter(x => x.id !== id); local.patch({projects: S.projects}); notify();
}
async function putCircle(c){
  if(db){ await db.doc('circles/' + c.id).set(c); return; }
  local.load(); const i = S.circles.findIndex(x => x.id === c.id); i < 0 ? S.circles.unshift(c) : S.circles[i] = c;
  local.patch({circles: S.circles}); notify();
}
async function transactCircle(id, mutator){
  if(db){
    const ref = db.doc('circles/' + id); let next = null;
    await db.runTransaction(async tx => { const s = await tx.get(ref); if(!s.exists) throw new Error('gone'); next = mutator({...s.data(), id}); if(!next) throw new Error('gone'); tx.set(ref, next); });
    return next;
  }
  local.load(); const cur = S.circles.find(c => c.id === id); if(!cur) throw new Error('gone');
  const next = mutator({...cur}); if(!next) throw new Error('gone'); await putCircle(next); return next;
}
async function delCircle(id){
  if(db){ await db.doc('circles/' + id).delete(); return; }
  local.load(); S.circles = S.circles.filter(x => x.id !== id); local.patch({circles: S.circles}); notify();
}
async function putPost(p){
  if(db){ await db.doc('posts/' + p.id).set(p); return; }
  local.load(); const i = S.posts.findIndex(x => x.id === p.id); i < 0 ? S.posts.unshift(p) : S.posts[i] = p;
  local.patch({posts: S.posts}); notify();
}
async function transactPost(id, mutator){
  if(db){
    const ref = db.doc('posts/' + id); let next = null;
    await db.runTransaction(async tx => { const s = await tx.get(ref); if(!s.exists) throw new Error('gone'); next = mutator({...s.data(), id}); if(!next) throw new Error('gone'); tx.set(ref, next); });
    return next;
  }
  local.load(); const cur = S.posts.find(p => p.id === id); if(!cur) throw new Error('gone');
  const next = mutator({...cur}); if(!next) throw new Error('gone'); await putPost(next); return next;
}
async function delPost(id){
  if(db){ await db.doc('posts/' + id).delete(); return; }
  local.load(); S.posts = S.posts.filter(x => x.id !== id); local.patch({posts: S.posts}); notify();
}
async function setAnnounce(t){
  if(db){ await db.doc('settings/main').set({announce: t}, {merge:true}); return; }
  S.announce = t; local.patch({announce: t}); notify();
}
function loadSdk(){
  const base = 'https://www.gstatic.com/firebasejs/10.14.1/';
  return Promise.all(['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'].map(f => new Promise(res => {
    try{ const s = document.createElement('script'); s.src = base + f; s.onload = res; s.onerror = res; document.head.appendChild(s); }catch(_){ res(); }
  }))).then(() => {});
}
function attachSettings(){
  db.doc('settings/main').onSnapshot(s => { const d = s.data() || {}; S.announce = d.announce || ''; notify(); }, dataErr);
}
function firebaseInit(cfg){
  try{
    if(!(firebase.apps && firebase.apps.length)) firebase.initializeApp(cfg);
    db = firebase.firestore(); auth = firebase.auth();
    try{ db.enablePersistence({synchronizeTabs:true}).catch(() => {}); }catch(_){}
    return true;
  }catch(e){ console.error('[NileForge] Firebase init failed -- falling back to local-only mode:', e); db = null; auth = null; return false; }
}
async function initData(){
  try{
    const cfg = window.FIREBASE_CONFIG || window.SB_CONFIG;
    const canLoad = () => cfg && typeof document !== 'undefined' && document.createElement && document.head && document.querySelector('script[src*="firebasejs"]');
    if(!window.firebase && canLoad()){ await Promise.race([loadSdk(), new Promise(r => setTimeout(r, 6000))]); }
    if(window.firebase && cfg && !db){ firebaseInit(cfg); }
    else if(window.firebase && !cfg){ console.error('[NileForge] Firebase SDK loaded but no config found: window.FIREBASE_CONFIG is undefined. Check firebase-config.js -- falling back to local-only mode.'); }
  }catch(e){ console.error('[NileForge] Firebase init failed -- falling back to local-only mode:', e); db = null; auth = null; }
  if(!db){
    local.load(); S.ready = true;
    window.addEventListener('storage', () => { local.load(); notify(); chatSubs.forEach(f => f()); });
    const cfg2 = window.FIREBASE_CONFIG || window.SB_CONFIG;
    if(cfg2 && typeof document !== 'undefined' && document.createElement && document.head && document.querySelector('script[src*="firebasejs"]')){
      (async () => {
        for(let i = 0; i < 6 && !db; i++){
          await new Promise(r => setTimeout(r, 4000));
          await Promise.race([loadSdk(), new Promise(r => setTimeout(r, 8000))]);
          if(window.firebase && cfg2 && !db && firebaseInit(cfg2)){
            S.mode = 'shared'; attachSettings();
            if(ME) refreshMe(); else restoreSession();
            try{ if(typeof render === 'function') render(); }catch(_){}
            notify();
          }
        }
      })();
    }
    return;
  }
  S.mode = 'shared'; S.ready = true; attachSettings();
}
let unsubs = [];
function dataErr(e){
  const code = (e && e.code) || '';
  console.warn('[NileForge] live data listener error:', code || (e && e.message));
  if(code.indexOf('permission-denied') >= 0) return;
  if(!S.timeout){ S.timeout = true; notify(); }
  if(!dataErr._retryT){ dataErr._retryT = setTimeout(() => { dataErr._retryT = null; if(S.timeout && db && ME) startShared(); }, 60000); }
}
function startShared(){
  stopShared();
  if(!db || !ME) return;
  syncProfile();
  const add = u => unsubs.push(u);
  add(db.collection('projects').orderBy('updatedAt', 'desc').limit(100).onSnapshot(s => { S.projects = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
  add(db.collection('circles').orderBy('updatedAt', 'desc').limit(100).onSnapshot(s => { S.circles = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
  add(db.collection('posts').orderBy('createdAt', 'desc').limit(100).onSnapshot(s => { S.posts = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
  add(db.collection('lastmsg').where('members', 'array-contains', ME.username).onSnapshot(s => { const l = {}; s.docs.forEach(d => { const m = d.data(); l[m.oid] = {at:m.at, uid:m.uid, mid:m.mid || ''}; }); S.lastMsg = l; Object.entries(l).forEach(([oid, v]) => { if(v.uid !== ME.username) patchDelivered(oid); }); notify(); }, dataErr));
  add(db.collection('presence').onSnapshot(s => { S.presence = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); notify(); }, dataErr));
  add(db.collection('friendships').where('members', 'array-contains', ME.username).onSnapshot(s => { S.friendships = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
  add(db.collection('dms').where('members', 'array-contains', ME.username).onSnapshot(s => { S.dms = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); Object.keys(S.dms).forEach(patchDeliveredDM); notify(); }, dataErr));
  setOnline(isOnline(ME.username));
  const loadSupport = q => q.onSnapshot(s => { S.support = s.docs.map(d => ({...d.data(), id:d.id})).sort((a, b) => b.at - a.at); notify(); }, dataErr);
  if(ME.role === 'admin'){
    add(db.collection('audit').orderBy('at', 'desc').limit(200).onSnapshot(s => { S.audit = s.docs.map(d => ({...d.data(), id:d.id})); notify(); }, dataErr));
    add(loadSupport(db.collection('support').orderBy('at', 'desc').limit(100)));
    add(db.collection('private').onSnapshot(s => { S.private = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); notify(); }, dataErr));
    if(WANT_USERS) add(db.collection('users').onSnapshot(s => { S.users = s.docs.map(d => ({...d.data(), username:d.id})); notify(); }, dataErr));
  } else {
    add(loadSupport(db.collection('support').where('uid', '==', ME.username)));
    add(db.doc('private/' + ME.username).onSnapshot(s => { S.private = {[ME.username]: s.exists ? s.data() : {}}; notify(); }, dataErr));
  }
}
function stopShared(){ unsubs.forEach(u => { try{ u(); }catch(_){} }); unsubs = []; S.timeout = false; if(db){ S.projects = []; S.circles = []; S.posts = []; S.lastMsg = {}; S.users = []; S.support = []; S.profiles = {}; S.private = {}; S.presence = {}; S.friendships = []; S.dms = {}; } }
if(typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if(!document.hidden && ME){ refreshMe(); notify(); } });
if(typeof setInterval !== 'undefined') setInterval(() => { if(ME && isOnline(ME.username) && (typeof document === 'undefined' || !document.hidden)) setOnline(true); }, 5 * 60000);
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
const initials = n => (n || '?').split(/\s+/).filter(Boolean).slice(0,2).map(w => w[0].toUpperCase()).join('');
function pageHead(eyebrow, title, lead){ return `<div class="pagehead"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</div>`; }
const LOGO = `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="var(--brand)"/><path d="M7 25.8c2.2-1.8 4.3-1.8 6.5 0s4.3 1.8 6.5 0 4-1.6 6-.8" stroke="var(--accent)" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M10.5 21v-13L23.5 21V8" stroke="var(--on-brand)" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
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
const meFrom = u => ({username:u.username, name:u.name, phone:u.phone || '', role:u.role, avatar:u.avatar || '', blocks:u.blocks || [], referredBy:u.referredBy || '', bio:u.bio || '', skills:u.skills || [], interests:u.interests || []});
function setMe(u){ ME = meFrom(u); lsSet(SESSION_KEY, ME.username); lsSet('lazynile_me_cache', ME); startShared(); if(!db) setOnline(isOnline(ME.username)); onAuth(); }
async function refreshMe(){
  if(!ME) return;
  try{
    const u = await getUser(ME.username); if(!u) return;
    if(u.suspended){ signOut(); return; }
    const n = meFrom(u); if(JSON.stringify(n) !== JSON.stringify(ME)){ const rc = n.role !== ME.role; ME = n; lsSet('lazynile_me_cache', n); if(rc) startShared(); notify(); }
    syncProfile();
  }catch(e){}
}
async function googleAuth(){
  if(!auth) throw new Error('Google sign-up is available on the live site. Please use the form here.');
  const res = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  const u = res.user;
  let un = null;
  const lookup = async () => { const m = await db.doc('uids/' + u.uid).get(); return (m.exists && m.data()) ? (m.data().username || null) : null; };
  try{ un = await lookup(); }
  catch(_){ try{ await new Promise(r => setTimeout(r, 700)); un = await lookup(); }catch(__){ un = null; } }
  let profile = null;
  if(un){ try{ profile = await getUser(un); }catch(_){ profile = null; } }
  return {user: u, username: profile ? un : null, profile, claimed: (!profile && un) ? un : null};
}
async function claimUsername(uid, un){
  const ref = db.doc('uids/' + uid);
  const cur = await ref.get();
  if(cur.exists){
    if(cur.data().username === un) return;
    throw new Error('You already started sign-up with a different username. Finish that sign-up or contact support.');
  }
  await ref.set({username: un});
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
  if(u.suspended){ if(auth) await auth.signOut(); throw new Error('This account is suspended. Contact NileForge support.'); }
  setMe(u);
}
async function createAccount(d, role){
  const un = d.username.trim().toLowerCase();
  const google = d.provider === 'google';
  if(!d.name.trim()) throw new Error('Enter your full name.');
  if(!/^[a-z0-9_.-]{3,24}$/.test(un)) throw new Error('Username must be 3 to 24 letters, numbers, dots, dashes or underscores.');
  if(!google){
    if(d.password.length < 8) throw new Error('Password must be at least 8 characters.');
    if(d.password !== d.confirm) throw new Error('The two passwords do not match.');
  }
  if(!auth && await getUser(un)) throw new Error('That username is taken. Try another.');
  const picked = Array.isArray(d.skills) ? d.skills.filter(x => typeof x === 'string').slice(0, 12) : [];
  const prof = {name:d.name.trim(), phone:(d.phone || '').trim(), avatar: d.avatar || '', provider: google ? 'google' : 'password', createdAt: Date.now(), bio:'', skills:picked, interests:[]};
  if(google && d.gemail) prof.gemail = String(d.gemail).toLowerCase().slice(0, 80);
  const refBy = String(lsGet('lazynile_ref', '') || '').toLowerCase();
  if(/^[a-z0-9_.-]{3,24}$/.test(refBy) && refBy !== un) prof.referredBy = refBy;
  if(auth){
    if(google){
      try{ await claimUsername(d.guid, un); }
      catch(e){ throw new Error(e.code === 'permission-denied' ? 'That username is taken. Try another.' : (e.message || 'Could not verify that username. Try again.')); }
      try{ await putUser(un, {...prof, role}); }
      catch(e){ try{ await db.doc('uids/' + d.guid).delete(); }catch(_){} throw new Error('Could not save your profile. Try again.'); }
    } else {
      try{ await auth.createUserWithEmailAndPassword(un + EMAIL_DOMAIN, d.password); }
      catch(e){ throw new Error(e.code === 'auth/email-already-in-use' ? 'That username is taken. Try another.' : e.code === 'auth/network-request-failed' ? 'No connection. Check your internet and try again.' : 'Could not create the account. Try again.'); }
      try{ await putUser(un, {...prof, role}); }
      catch(e){ try{ await auth.currentUser.delete(); }catch(_){} throw new Error('Could not save your profile. Try again.'); }
    }
  } else {
    const salt = newSalt();
    await putUser(un, {...prof, role, salt, hash: await hashPw(d.password, salt)});
  }
  if(google){ S.lastRecovery = null; }
  else { try{ S.lastRecovery = await setupRecovery(un, d.password); }catch(_){ S.lastRecovery = null; } }
  setMe({username:un, ...prof, role});
}
function signOut(){ if(auth) auth.signOut().catch(() => {}); stopShared(); ME = null; lsSet(SESSION_KEY, null); lsSet('lazynile_me_cache', null); onAuth(); toast('Logged out'); }
async function restoreSession(){
  const su = lsGet(SESSION_KEY, null), cm = lsGet('lazynile_me_cache', null);
  if(su && cm && cm.username === su){ ME = cm; startShared(); verifySession(); return; }
  await verifySession();
}
async function verifySession(){
  if(auth){
    try{ const au = await new Promise(r => { const off = auth.onAuthStateChanged(x => { off(); r(x); }); }); if(au){ const un = await unFromEmail(au.email, au.uid); const u = un ? await getUser(un) : null; if(u && !u.suspended) setMe(u); else if(ME && ME.username === un) signOut(); } else if(ME) signOut(); }catch(e){}
    return;
  }
  try{ const su = lsGet(SESSION_KEY, null); if(su){ const u = await getUser(su); if(u && !u.suspended) setMe(u); else if(u && u.suspended && ME && ME.username === su) signOut(); } }catch(e){}
}
const pairIdOf = (a, b) => [String(a), String(b)].sort().join('~');
const myFriendships = () => db ? (S.friendships || []) : lsGet('lazynile_friendships', []).filter(f => f.members && f.members.includes(ME.username));
function friendState(uid){
  if(!ME || uid === ME.username) return 'self';
  const f = myFriendships().find(x => x.members && x.members.includes(uid));
  if(!f) return 'none';
  if(f.status === 'accepted') return 'friends';
  return f.from === ME.username ? 'sent' : 'received';
}
async function sendFriendRequest(uid, name){
  const pairId = pairIdOf(ME.username, uid), now = Date.now();
  const doc = {members:pairId.split('~'), from:ME.username, to:uid, fromName:ME.name, toName:name || uid, status:'pending', at:now, updatedAt:now};
  if(db){ await db.doc('friendships/' + pairId).set(doc); return; }
  const a = lsGet('lazynile_friendships', []).filter(f => pairIdOf(f.members[0], f.members[1]) !== pairId); a.push(doc); lsSet('lazynile_friendships', a); notify();
}
async function acceptFriend(uid){
  const pairId = pairIdOf(ME.username, uid);
  if(db){ await db.doc('friendships/' + pairId).set({status:'accepted', updatedAt:Date.now()}, {merge:true}); return; }
  const a = lsGet('lazynile_friendships', []), f = a.find(x => pairIdOf(x.members[0], x.members[1]) === pairId);
  if(f){ f.status = 'accepted'; f.updatedAt = Date.now(); }
  lsSet('lazynile_friendships', a); notify();
}
async function removeFriendship(uid){
  const pairId = pairIdOf(ME.username, uid);
  if(db){ await db.doc('friendships/' + pairId).delete(); return; }
  lsSet('lazynile_friendships', lsGet('lazynile_friendships', []).filter(f => pairIdOf(f.members[0], f.members[1]) !== pairId)); notify();
}
function dmThreads(){ return db ? (S.dms || {}) : lsGet('lazynile_dms', {}); }
function dmUnread(th){ if(!ME || !th || !th.lastBy || th.lastBy === ME.username) return false; return (th.lastAt || 0) > (((th.read || {})[ME.username]) || 0); }
function dmWatch(pairId, cb){
  if(!db){ const f = () => cb(lsGet('lazynile_dm_' + pairId, [])); chatSubs.add(f); f(); return () => chatSubs.delete(f); }
  const unsub = db.doc('dms/' + pairId).collection('messages').orderBy('at', 'desc').limit(CHAT_LIMIT).onSnapshot(s => cb(s.docs.map(d => ({...d.data(), id:d.id})).sort((a, b) => a.at - b.at)), () => toast('Could not load the chat. Check your connection.'));
  return typeof unsub === 'function' ? unsub : () => {};
}
async function dmSend(other, otherName, text){
  const pairId = pairIdOf(ME.username, other), now = Date.now();
  const m = {id:'m' + now.toString(36) + Math.random().toString(36).slice(2, 5), uid:ME.username, name:ME.name, at:now, text:String(text).slice(0, 2000)};
  const members = pairId.split('~'), names = {};
  names[members[0]] = members[0] === ME.username ? ME.name : otherName;
  names[members[1]] = members[1] === ME.username ? ME.name : otherName;
  if(db){
    await db.doc('dms/' + pairId).set({members, names, lastText:m.text.slice(0, 120), lastAt:now, lastBy:ME.username, lastId:m.id}, {merge:true});
    await db.doc('dms/' + pairId).collection('messages').doc(m.id).set(m);
    return;
  }
  const list = lsGet('lazynile_dm_' + pairId, []); list.push(m); lsSet('lazynile_dm_' + pairId, list);
  const th = lsGet('lazynile_dms', {});
  th[pairId] = {...(th[pairId] || {}), members, names, lastText:m.text.slice(0, 120), lastAt:now, lastBy:ME.username, read:{...(((th[pairId] || {}).read) || {}), [ME.username]:now}};
  lsSet('lazynile_dms', th);
  chatSubs.forEach(f => f()); notify();
}
async function dmMarkRead(pairId){
  if(db){ try{ await db.doc('dms/' + pairId).set({read:{[ME.username]:Date.now()}}, {merge:true}); }catch(_){} return; }
  const th = lsGet('lazynile_dms', {});
  if(th[pairId]){ th[pairId].read = {...(th[pairId].read || {}), [ME.username]:Date.now()}; lsSet('lazynile_dms', th); }
}
const _rcptDone = new Set(), _dmDelivTried = {};
function _rcptPatch(m, seen, now){
  const kd = m.id + ':d', ks = m.id + ':s';
  const wantD = !m.deliveredAt && !_rcptDone.has(kd);
  const wantS = seen && !m.seenAt && !_rcptDone.has(ks);
  if(!wantD && !wantS) return null;
  if(wantD) _rcptDone.add(kd);
  if(wantS) _rcptDone.add(ks);
  const patch = {};
  if(wantD || wantS) patch.deliveredAt = m.deliveredAt || now;
  if(wantS) patch.seenAt = now;
  return patch;
}
async function chatReceipts(oid, msgs, seen){
  if(!ME || !oid) return;
  const now = Date.now();
  const todo = (msgs || []).filter(m => m && m.id && m.uid && m.uid !== ME.username && !m.sys && (!m.deliveredAt || (seen && !m.seenAt)));
  if(db){
    todo.forEach(m => { const patch = _rcptPatch(m, seen, now); if(patch) db.doc('messages/' + m.id).update(patch).catch(() => { _rcptDone.delete(m.id + ':d'); _rcptDone.delete(m.id + ':s'); }); });
    return;
  }
  const list = lsGet(chatKey(oid), []); let ch = false;
  todo.forEach(m => { const patch = _rcptPatch(m, seen, now); if(!patch) return; const t = list.find(x => x.id === m.id); if(t){ Object.assign(t, patch); ch = true; } });
  if(ch){ lsSet(chatKey(oid), list); chatSubs.forEach(f => f()); }
}
async function dmReceipts(pairId, msgs, seen){
  if(!ME || !pairId) return;
  const now = Date.now();
  const todo = (msgs || []).filter(m => m && m.id && m.uid && m.uid !== ME.username && (!m.deliveredAt || (seen && !m.seenAt)));
  if(db){
    todo.forEach(m => { const patch = _rcptPatch(m, seen, now); if(patch) db.doc('dms/' + pairId + '/messages/' + m.id).update(patch).catch(() => { _rcptDone.delete(m.id + ':d'); _rcptDone.delete(m.id + ':s'); }); });
    return;
  }
  const list = lsGet('lazynile_dm_' + pairId, []); let ch = false;
  todo.forEach(m => { const patch = _rcptPatch(m, seen, now); if(!patch) return; const t = list.find(x => x.id === m.id); if(t){ Object.assign(t, patch); ch = true; } });
  if(ch){ lsSet('lazynile_dm_' + pairId, list); chatSubs.forEach(f => f()); }
}
async function patchDelivered(oid){
  if(!ME || !oid) return;
  if(db){ const lm = S.lastMsg[oid]; if(lm && lm.mid && lm.uid !== ME.username) return chatReceipts(oid, [{id: lm.mid, uid: lm.uid}], false); return; }
  const list = lsGet(chatKey(oid), []); const m = [...list].reverse().find(x => x.uid !== ME.username && !x.sys);
  if(m) return chatReceipts(oid, [m], false);
}
async function patchDeliveredDM(pairId){
  if(!ME || !pairId) return;
  const th = (db ? (S.dms || {})[pairId] : lsGet('lazynile_dms', {})[pairId]) || {};
  if(!th.lastBy || th.lastBy === ME.username) return;
  const key = pairId + ':' + (th.lastAt || 0);
  if(_dmDelivTried[key]) return; _dmDelivTried[key] = 1;
  if(db && th.lastId){ setTimeout(() => dmReceipts(pairId, [{id:th.lastId, uid:th.lastBy}], false), 1200); return; }
  if(db){
    try{ const s = await db.doc('dms/' + pairId).collection('messages').orderBy('at', 'desc').limit(1).get();
      const d = s.docs[0]; if(d){ const m = d.data(); if(m.uid !== ME.username && !m.deliveredAt) return dmReceipts(pairId, [{...m, id: d.id}], false); } }catch(_){}
    return;
  }
  const list = lsGet('lazynile_dm_' + pairId, []); const m = [...list].reverse().find(x => x.uid !== ME.username);
  if(m) return dmReceipts(pairId, [m], false);
}
const CHAT_LIMIT = 100;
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
  try{ if(typeof col.where === 'function') src = col.where('oid', '==', oid).orderBy('at', 'desc').limit(CHAT_LIMIT); }catch(e){ src = col; }
  const unsub = src.onSnapshot(
    s => cb(s.docs.map(d => ({...d.data(), id: d.id})).filter(m => m.oid === oid).sort((a,b) => a.at - b.at)),
    () => toast('Could not load the chat. Check your connection.')
  );
  return typeof unsub === 'function' ? unsub : () => {};
}
async function chatSend(m){
  if(db){ await db.doc('messages/' + m.id).set(m);
    if(!m.sys){ const p = S.projects.find(x => x.id === m.oid); const c = S.circles.find(x => x.id === m.oid); const mem = p ? crewList(p.members).map(x=>x.uid) : c ? crewList(c.members).map(x=>x.uid) : []; if(mem.length) db.doc('lastmsg/' + m.oid).set({oid:m.oid, at:m.at, uid:m.uid, mid:m.id, members:mem}).catch(() => {}); }
    return; }
  const list = lsGet(chatKey(m.oid), []); list.push(m);
  localStorage.setItem(chatKey(m.oid), JSON.stringify(list));
  chatSubs.forEach(f => f());
}
const readKey = () => 'lazynile_read_' + (ME ? ME.username : 'x');
const markRead = oid => lsSet(readKey(), {...lsGet(readKey(), {}), [oid]: Date.now()});
function unread(oid){
  if(!ME) return false;
  const last = db ? S.lastMsg[oid] : (lsGet(chatKey(oid), []).slice(-1)[0]);
  return !!(last && last.uid !== ME.username && last.at > (lsGet(readKey(), {})[oid] || 0));
}
const unreadCount = () => ME ? [...S.projects, ...S.circles].filter(x => isMember(x, ME.username) && unread(x.id)).length : 0;
const QUEUE = [];
async function flushQueue(){ while(QUEUE.length){ try{ await chatSend(QUEUE[0]); QUEUE.shift(); }catch(e){ return; } } }
let _offlineShown = false;
async function probeNet(){
  if(typeof fetch !== 'function' || !/^https?:$/.test(location.protocol)) return navigator.onLine !== false;
  try{
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 3500) : null;
    const r = await fetch('./sw.js?_p=' + Date.now(), {cache: 'no-store', signal: ctl ? ctl.signal : undefined});
    if(t) clearTimeout(t);
    return !!(r && r.ok);
  }catch(_){ return false; }
}
window.addEventListener('online', async () => { if(QUEUE.length) flushQueue(); if(!_offlineShown) return; if(!await probeNet()) return; _offlineShown = false; toast('Back online'); });
window.addEventListener('offline', async () => { if(_offlineShown) return; if(await probeNet()) return; _offlineShown = true; toast("You're offline. Messages will send when you reconnect."); });
function presenceOf(uid){ if(db) return (S.presence || {})[uid] || null; return lsGet('lazynile_presence', {})[uid] || null; }
function isOnline(uid){ const p = presenceOf(uid); if(p) return !!p.online && Date.now() - (p.at || 0) < ONLINE_STALE_MS; return ME && uid === ME.username ? lsGet('lazynile_online_' + uid, true) !== false : false; }
function onlineCount(){ const m = db ? (S.presence || {}) : lsGet('lazynile_presence', {}), now = Date.now(); return Object.values(m).filter(p => p && p.online && now - (p.at || 0) < ONLINE_STALE_MS).length; }
async function setOnline(v){
  if(!ME) return;
  const p = {online:!!v, at:Date.now(), role:ME.role, name:ME.name, mode:'forge'};
  lsSet('lazynile_online_' + ME.username, !!v);
  if(db){ if(!S.presence) S.presence = {}; S.presence[ME.username] = p; try{ await db.doc('presence/' + ME.username).set(p, {merge:true}); }catch(_){} notify(); }
  else { const m = lsGet('lazynile_presence', {}); m[ME.username] = p; lsSet('lazynile_presence', m); notify(); }
}
async function sysMsg(oid, text){ try{ await chatSend({id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), oid, uid:'system', name:'NileForge', at:Date.now(), type:'text', text, sys:true}); }catch(e){} }
async function logAudit(action, target, detail){
  const e = {id:'a' + Date.now().toString(36) + Math.random().toString(36).slice(2,5), at:Date.now(), by:ME ? ME.username : '?', action, target:target || '', detail:detail || ''};
  try{ if(db) await db.doc('audit/' + e.id).set(e); else { local.load(); S.audit.unshift(e); local.patch({audit:S.audit.slice(0,500)}); notify(); } }catch(_){}
}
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
const EMAIL_DOMAIN = '@lazynile.app';
const unFromEmail = async (email, uid) => { const e = String(email || '').toLowerCase(); if(e.endsWith(EMAIL_DOMAIN)) return e.split('@')[0]; if(db && uid){ try{ const m = await db.doc('uids/' + uid).get(); if(m.exists) return m.data().username; }catch(_){} } return e.split('@')[0]; };
const BASE = (() => { try{ const p = location.pathname; return (p === '/lazynilee' || p.startsWith('/lazynilee/')) ? '/lazynilee' : ''; }catch(_){ return ''; } })();
function pathSegs(){ const p = location.pathname.slice(BASE.length).replace(/^\/+/, '').replace(/\/+$/, ''); return p ? p.split('/').filter(Boolean) : []; }
function goPath(path, replace){
  const url = BASE + (path.charAt(0) === '/' ? path : '/' + path);
  if((location.pathname + location.search) !== url){ if(replace) history.replaceState({}, '', url); else history.pushState({}, '', url); }
}
function supportList(){ if(!ME) return []; const a = db ? (S.support || []) : lsGet('lazynile_support', []); return a.filter(t => ME.role === 'admin' || t.uid === ME.username).sort((x, y) => y.at - x.at); }
async function submitSupport(text){
  const doc = {id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), uid:ME.username, name:ME.name, text:String(text).slice(0, 2000), at:Date.now(), status:'open'};
  if(db){ await db.collection('support').doc(doc.id).set(doc); }
  else { const a = lsGet('lazynile_support', []); a.unshift(doc); lsSet('lazynile_support', a); S.support = a; notify(); }
  return doc;
}
async function submitSupportPublic(d){
  const doc = {id:'s' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), uid:'', name:String((d && d.name) || 'Guest').slice(0, 80), contact:String((d && d.contact) || '').trim().slice(0, 254), text:String((d && d.text) || '').slice(0, 2000), at:Date.now(), status:'open', pub:true};
  if(db){ await db.collection('support').doc(doc.id).set(doc); return doc; }
  const a = lsGet('lazynile_support', []); a.unshift(doc); lsSet('lazynile_support', a); return doc;
}
async function setSupportStatus(id, status, reply){
  const patch = {status};
  if(reply !== undefined) patch.reply = reply;
  if(status === 'replied'){ patch.repliedAt = Date.now(); patch.replyBy = ME.username; }
  if(db){ await db.doc('support/' + id).set(patch, {merge:true}); }
  else { const a = lsGet('lazynile_support', []); const t = a.find(x => x.id === id); if(t){ Object.assign(t, patch); lsSet('lazynile_support', a); S.support = a; notify(); } }
}
let profSig = '';
async function syncProfile(){
  if(!db || !ME) return;
  const d = {name:ME.name || ME.username, nameLower:String(ME.name || ME.username).toLowerCase().slice(0, 80), bio:ME.bio || '', avatar:ME.avatar || '', skills:ME.skills || [], interests:ME.interests || [], updatedAt:Date.now()};
  const sig = ME.username + '|' + d.name + '|' + d.bio + '|' + d.skills.join(',') + '|' + d.avatar.length + '|' + d.avatar.slice(-24);
  if(sig === profSig) return; profSig = sig;
  try{ await db.doc('profiles/' + ME.username).set(d); S.profiles[ME.username] = d; }catch(_){ profSig = ''; }
}
function ensureProfile(uid){
  if(!db || !uid || !ME || S.profiles[uid] !== undefined) return;
  S.profiles[uid] = null;
  db.doc('profiles/' + uid).get().then(s => { S.profiles[uid] = s.exists ? s.data() : null; if(s.exists) notify(); }).catch(() => {});
}
async function searchProfiles(q){
  q = String(q || '').trim().toLowerCase(); if(!db || q.length < 2) return [];
  const end = q + '\uf8ff', pc = db.collection('profiles');
  const [a, b] = await Promise.all([
    pc.orderBy(firebase.firestore.FieldPath.documentId()).startAt(q).endAt(end).limit(10).get(),
    pc.orderBy('nameLower').startAt(q).endAt(end).limit(10).get()
  ]);
  const out = new Map();
  [...a.docs, ...b.docs].forEach(d => { if(!out.has(d.id)) out.set(d.id, {u:d.id, nm:d.data().name || d.id}); });
  return [...out.values()];
}
function privateOf(uid){ return (db ? (S.private || {}) : lsGet('lazynile_private', {}))[uid] || {}; }
async function setPrivate(patch, un){
  const u = un || ME.username;
  if(db){ await db.doc('private/' + u).set(patch, {merge:true}); return; }
  const m = lsGet('lazynile_private', {}); m[u] = {...(m[u] || {}), ...patch}; lsSet('lazynile_private', m); S.private = m; notify();
}
if('serviceWorker' in navigator){
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
/* ---- Forge helpers ---- */
const progressOf = p => { const t = p.tasks || []; return t.length ? Math.round(t.filter(x => x.done).length / t.length * 100) : 0; };
// Crew members are stored as a map keyed by username: { amina: {name, role, at} }.
// The map shape is what lets the security rules allow exactly one join or leave.
const crewSize = m => (m && typeof m === 'object' && !Array.isArray(m)) ? Object.keys(m).length : Array.isArray(m) ? m.length : 0;
const crewList = m => {
  if(!m) return [];
  if(Array.isArray(m)) return m.map(x => ({uid:x.uid, name:x.name, role:x.role || ''}));
  return Object.entries(m).map(([uid, v]) => ({uid, name:(v && v.name) || uid, role:(v && v.role) || ''}));
};
const crewAdd = (m, uid, name, role) => ({...crewList(m).reduce((a, x) => { a[x.uid] = {name:x.name, role:x.role}; return a; }, {}), [uid]: {name, role}});
const crewDrop = (m, uid) => { const o = {...(m || {})}; delete o[uid]; return o; };
const isMember = (p, uid) => !!(p.members && p.members[uid]);
const myRole = (p, uid) => ((p.members || {})[uid] || {}).role || '';
const skillMatch = (p, me) => { const mine = (me && me.skills) || []; return (p.skillsNeeded || []).filter(s => mine.includes(s)); };
const openRoles = p => ROLES.filter(r => !crewList(p.members).some(m => m.role === r));
const checkinStreak = p => { const c = p.checkins || {}; let n = 0; crewList(p.members).forEach(m => { const last = c[m.uid] || 0; if(last && Date.now() - last < 7*864e5) n++; }); return n; };
function deriveNotifs(me, projects, circles, posts, friendships, dms, now){
  if(!me || !me.username) return [];
  now = now || Date.now();
  const out = [];
  (friendships || []).forEach(f => { if(f.to === me.username && f.status === 'pending') out.push({key:'friend:' + f.from, at:f.at || now, type:'friend', title:'Friend request', body:(f.fromName || f.from) + ' wants to connect with you'}); });
  (projects || []).forEach(p => {
    if(isMember(p, me.username)){
      if(p.updatedAt && p.owner !== me.username) out.push({key:'proj:' + p.id + ':' + p.updatedAt, at:p.updatedAt, type:'project', oid:p.id, title:'Project update', body:p.title + ' was updated'});
      (p.tasks || []).forEach(t => { if(t.done && t.at && t.by !== me.username && t.at > now - 7*864e5) out.push({key:'task:' + p.id + ':' + t.id, at:t.at, type:'task', oid:p.id, title:'Milestone done', body:'"' + t.title + '" in ' + p.title}); });
    }
  });
  (circles || []).forEach(c => { if(isMember(c, me.username) && c.updatedAt && c.owner !== me.username) out.push({key:'circle:' + c.id + ':' + c.updatedAt, at:c.updatedAt, type:'circle', oid:c.id, title:'Circle update', body:c.name + ' was updated'}); });
  (posts || []).forEach(p => {
    if(p.uid === me.username) return;
    (p.replies || []).forEach(r => { if(r.uid === me.username) return; if(r.at && r.at > now - 7*864e5) out.push({key:'reply:' + p.id + ':' + r.at, at:r.at, type:'reply', title:'New reply', body:'On your post: ' + String(p.text||'').slice(0, 80)}); });
  });
  Object.entries(dms || {}).forEach(([k, t]) => { if(t.lastBy && t.lastBy !== me.username && t.lastAt) out.push({key:'dm:' + k + ':' + t.lastAt, at:t.lastAt, type:'dm', title:'New message', body:t.lastText || 'You have a new message'}); });
  return out.sort((a, b) => b.at - a.at).slice(0, 50);
}
const notifReadKey = () => 'lazynile_notifs_read_' + (ME ? ME.username : 'x');
const notifReadMap = () => lsGet(notifReadKey(), {});
const unreadNotifs = list => (list || []).filter(n => !notifReadMap()[n.key]);
function markNotifRead(key){ const m = notifReadMap(); m[key] = Date.now(); lsSet(notifReadKey(), m); }
function markAllNotifsRead(list){ const m = notifReadMap(); (list || []).forEach(n => { m[n.key] = Date.now(); }); lsSet(notifReadKey(), m); }
function collectMyData(userDoc, projects, circles, posts, messagesByProject){
  const u = {...(userDoc || {})};
  delete u.hash; delete u.salt;
  const flat = [];
  Object.entries(messagesByProject || {}).forEach(([oid, msgs]) => (msgs || []).forEach(m => flat.push({oid, ...m})));
  return { exportedAt: new Date().toISOString(), profile: u, projects: projects || [], circles: circles || [], posts: posts || [], messages: flat.sort((a, b) => (a.at || 0) - (b.at || 0)) };
}

/* ---- Password recovery (same scheme as the original NileDash build) ---- */
const RC_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function genRecoveryCode(){ const b = new Uint8Array(16); if(typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b); else for(let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); let s = ''; for(let i = 0; i < 16; i++){ s += RC_ALPHABET[b[i] % RC_ALPHABET.length]; if(i % 4 === 3 && i < 15) s += '-'; } return s; }
const rcClean = c => String(c || '').toUpperCase().replace(/[^A-Z2-9]/g, '');
const rcB64 = buf => { let s = ''; const u = new Uint8Array(buf); for(let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
const rcUnb64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
async function rcKey(code){ const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('niledash-recovery:' + rcClean(code))); return crypto.subtle.importKey('raw', dig, 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function rcEnc(code, text){ if(typeof crypto === 'undefined' || !crypto.subtle) throw new Error('Recovery codes need this page served over HTTPS.'); const key = await rcKey(code), iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, new TextEncoder().encode(String(text))); return {iv:rcB64(iv), data:rcB64(ct)}; }
async function rcDec(code, rec){ const key = await rcKey(code); const pt = await crypto.subtle.decrypt({name:'AES-GCM', iv:rcUnb64(rec.iv)}, key, rcUnb64(rec.data)); return new TextDecoder().decode(pt); }
async function getRecoveryDoc(username){
  if(db){ const s = await db.doc('recovery/' + username).get(); return s.exists ? s.data() : null; }
  const u = await getUser(username); return u && u.recIv ? {iv:u.recIv, data:u.recData} : null;
}
async function setRecoveryCode(username, code, password){
  const enc = await rcEnc(code, password);
  if(db){ await db.doc('recovery/' + username).set({...enc, updatedAt:Date.now()}, {merge:true}); return; }
  await patchUser(username, {recIv:enc.iv, recData:enc.data});
}
async function clearRecovery(username){
  if(db){ await db.doc('recovery/' + username).delete(); return; }
  await patchUser(username, {recIv:'', recData:''});
}
async function decryptRecovery(username, code){
  const rec = await getRecoveryDoc(username); if(!rec || !rec.iv || !rec.data) return null;
  try{ return await rcDec(code, rec); }catch(_){ return null; }
}
async function setupRecovery(username, password){
  const code = genRecoveryCode();
  await setRecoveryCode(username, code, password);
  return code;
}
async function doResetPassword(username, code, newPw){
  const un = String(username || '').trim().toLowerCase();
  if(!/^[a-z0-9_.-]{3,24}$/.test(un)) throw new Error('Enter your username.');
  if(String(newPw || '').length < 8) throw new Error('New password must be at least 8 characters.');
  if(rcClean(code).length < 8) throw new Error('Enter the recovery code from when you signed up.');
  const old = await decryptRecovery(un, code);
  if(!old) throw new Error('That recovery code is incorrect for this username.');
  if(auth){
    try{ await auth.signInWithEmailAndPassword(un + EMAIL_DOMAIN, old); }
    catch(_){ throw new Error('This recovery code no longer matches the account password. Message support from the Help page.'); }
    try{ await auth.currentUser.updatePassword(newPw); }
    catch(_){ try{ await auth.signOut(); }catch(__){} throw new Error('Could not reset the password. Try again.'); }
    try{ await setRecoveryCode(un, code, newPw); }catch(_){}
    try{ await auth.signOut(); }catch(_){}
  } else {
    const u = await getUser(un);
    if(!u || (await hashPw(old, u.salt)) !== u.hash) throw new Error('This recovery code no longer matches the account password. Message support from the Help page.');
    const salt = newSalt(); await patchUser(un, {salt, hash: await hashPw(newPw, salt)});
    try{ await setRecoveryCode(un, code, newPw); }catch(_){}
  }
}
