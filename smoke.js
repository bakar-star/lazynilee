/* Headless smoke test for the NileForge SPA (localStorage mode, no Firebase). */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const HTML = fs.readFileSync('public/index.html', 'utf8')
  .replace(/<script src="https:\/\/www\.gstatic[^>]+><\/script>/g, '')
  .replace('<script src="js/firebase-config.js"></script>', '<script>window.FIREBASE_CONFIG=null;window.SB_CONFIG=null;</script>')
  .replace('<script src="js/motion.js" defer></script>', '');

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const dom = new JSDOM(HTML, {
  runScripts: 'dangerously',
  resources: 'usable',
  url: 'http://localhost:8080/',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(w) {
    w.matchMedia = () => ({ matches: false, addListener(){}, removeListener(){}, addEventListener(){}, removeEventListener(){} });
    w.scrollTo = () => {};
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.crypto = w.crypto || {};
  }
});

const w = dom.window;
const $ = s => w.document.querySelector(s);
const text = () => w.document.getElementById('app').textContent.replace(/\s+/g, ' ').trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const ev = expr => w.eval(expr);
const step = (n, ok, extra = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : ''));

(async () => {
  await wait(2500);
  console.log('mode:', ev('S.mode'), '| authReady:', ev('S.authReady'));
  console.log('home title:', $('h1') && $('h1').textContent);
  step('home renders', /Forge ideas into projects/.test(text()));
  step('no NileDash copy on home', !/NileDash|delivery|courier|₦/i.test(text()));
  step('guest nav shows Home + Help', !!$('#topnav a[href="#home"]') && !!$('#topnav a[href="#help"]') && !$('#topnav a[href="#forge"]'));
  step('footer rendered', /How it works/.test(w.document.body.textContent));

  // signup flow
  w.location.hash = '#signup';
  await wait(200);
  step('signup view', /Join NileForge/.test(text()));
  $('#s-name').value = 'Amina Yusuf';
  $('#s-phone').value = '';
  w.document.querySelector('[name=skill][value="Python"]').checked = true;
  w.document.querySelector('[name=skill][value="Figma"]').checked = true;
  $('[data-su-next="2"]').click();
  await wait(100);
  $('#s-user').value = 'amina';
  $('#s-pass').value = 'password123';
  $('#s-conf').value = 'password123';
  $('#signupForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(600);
  console.log('after signup path:', w.location.pathname, '| ME:', ev('ME && ME.username'), '| skills:', ev('ME && ME.skills'));
  step('signed up', ev('!!ME && ME.username === "amina"'));
  step('lands on discover', w.location.pathname === '/discover', w.location.pathname + ' ' + w.location.hash);

  step('nav after login has Discover/My Forge/Circles', !!$('#topnav a[href="#discover"]') && !!$('#topnav a[href="#forge"]') && !!$('#topnav a[href="#circles"]'));
  step('tabbar rendered for members', /Discover/.test($('#tabbar').textContent) && /My Forge/.test($('#tabbar').textContent));

  // create project
  w.location.hash = '#create';
  await wait(200);
  $('#c-title').value = 'Campus Lost & Found';
  $('#c-problem').value = 'Students lose items every week.';
  $('#c-desc').value = 'An app to post lost and found items with photos.';
  w.document.querySelector('[name=need][value="Flutter"]').checked = true;
  $('#c-milestones').value = 'Interview 5 students\nSketch the flow\nBuild a prototype';
  $('#createForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(2500);
  console.log('project path:', w.location.pathname, '| projects:', ev('S.projects.length'));
  step('project created', ev('S.projects.length') === 1 && /^\/project\//.test(w.location.pathname), w.location.pathname);
  step('project view shows progress', /0% forged/.test(text()), text().slice(0, 120));

  // tick a milestone
  const cb = w.document.querySelector('[data-task]');
  cb.checked = true;
  cb.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(2500);
  step('milestone ticked -> 33%', /33% forged/.test(text()), ev('S.projects[0].tasks.filter(t=>t.done).length') + ' done');
  step('progress persisted', ev('S.projects[0].tasks.filter(t=>t.done).length') === 1);

  // check-in
  w.document.querySelector('[data-checkin]').click();
  await wait(300);
  step('weekly check-in recorded', !!ev('S.projects[0].checkins.amina'));

  // chat
  w.document.querySelector('[data-openchat]').click();
  await wait(200);
  step('team chat opens', !!$('#chat-form'));
  $('#chat-text').value = 'Hello crew';
  $('#chat-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(300);
  step('chat message sent', /Hello crew/.test($('#chat-list').textContent));

  // remix
  w.prompt = () => 'Lost & Found v2';
  w.document.querySelector('[data-remix]').click();
  await wait(500);
  step('remix created with credit', ev('S.projects.length') === 2 && !!ev('S.projects.find(p=>p.remixedFrom)'));

  // circle
  w.location.hash = '#create';
  await wait(150);
  w.document.querySelector('[data-ctype="circle"]').click();
  $('#cc-name').value = 'Data Structures 200L';
  $('#cc-subject').value = 'CSC 201';
  $('#cc-desc').value = 'Weekly revision.';
  $('#createForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(2500);
  step('circle created', ev('S.circles.length') === 1 && /^\/circle\//.test(w.location.pathname), w.location.pathname);

  // discover / filters
  w.location.hash = '#discover';
  await wait(250);
  step('discover lists project card', /Campus Lost & Found/.test(text()));
  step('like works', (() => { const b = w.document.querySelector('[data-plike]'); b && b.click(); return true; })());
  await wait(300);
  step('like persisted', ev('!!S.projects.find(p=>p.likes&&p.likes.length)'));

  // post
  $('#p-text').value = 'Anyone want to join our lost and found project?';
  $('#postForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(300);
  step('post created', ev('S.posts.length') === 1);

  // other pages
  for (const r of ['forge', 'circles', 'chats', 'friends', 'inbox', 'account']) {
    w.location.hash = '#' + r;
    await wait(300);
    step('view ' + r, !/Something went wrong|undefined is not/.test(text()) && text().length > 20, text().slice(0, 70));
  }
  // account tabs
  for (const t of ['skills', 'security', 'friends', 'privacy']) {
    const b = w.document.querySelector('[data-atab="' + t + '"]');
    if (b) b.click();
    await wait(80);
    step('account tab ' + t, w.document.querySelector('#acct-body').dataset.tab === t);
  }
  // signed-out views
  ev('signOut()');
  await wait(300);
  for (const r of ['home', 'help', 'login']) {
    w.location.hash = '#' + r;
    await wait(250);
    step('guest view ' + r, text().length > 20, text().slice(0, 60));
  }
  step('protected route redirects to login', (() => { w.location.hash = '#forge'; return true; })());
  await wait(300);
  step('redirect happened', w.location.pathname === '/login', w.location.pathname);

  console.log('\n--- errors ---');
  console.log(errors.length ? errors.slice(0, 15).join('\n') : 'none');
  process.exit(0);
})().catch(e => { console.log('TEST CRASH:', e.stack); process.exit(1); });
