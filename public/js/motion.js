/* NileDash motion helpers: scroll reveal, count-up, header shadow, button ripple.
   Pure progressive enhancement: if anything here fails the site still works. */
(function(){
  'use strict';
  var reduce = false;
  try{ reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(_){}

  /* header gets a soft shadow once the page scrolls */
  var hdr = document.querySelector('header');
  function onScroll(){ if(hdr) hdr.classList.toggle('scrolled', (window.scrollY || 0) > 6); }
  window.addEventListener('scroll', onScroll, {passive:true}); onScroll();


  /* chat: floating "jump to latest" button when scrolled away from the newest message */
  var ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  document.addEventListener('scroll', function(e){
    var l = e.target; if(!l || !l.classList || !l.classList.contains('chat-list')) return;
    var host = l.parentElement; if(!host) return;
    var b = host.querySelector(':scope > .to-latest');
    if(!b){
      b = document.createElement('button'); b.type = 'button'; b.className = 'to-latest'; b.setAttribute('aria-label', 'Jump to latest message'); b.innerHTML = ARROW;
      b.addEventListener('click', function(){ l.scrollTo({top:l.scrollHeight, behavior:'smooth'}); });
      host.appendChild(b);
    }
    b.classList.toggle('show', l.scrollHeight - l.scrollTop - l.clientHeight > 140);
  }, true);

  if(reduce || !('IntersectionObserver' in window)) return;

  /* count-up for numbers marked data-count */
  function countUp(el){
    var end = parseInt(el.getAttribute('data-count'), 10); if(isNaN(end)) return;
    var t0 = performance.now(), dur = 900;
    (function step(t){
      var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(end * e);
      if(p < 1) requestAnimationFrame(step);
    })(t0);
  }

  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if(!en.isIntersecting) return;
      var el = en.target; io.unobserve(el);
      if(el.hasAttribute('data-count')) countUp(el);
      if(el.classList.contains('rv')) el.classList.add('in');
    });
  }, {threshold:.12, rootMargin:'0px 0px -6% 0px'});

  var SEL = '.band, .cards > .card, .steps > li, .layout > *, .faq details, .acct > .panel, .dash > *, footer, .pagehead + .panel, .stats > .stat';
  function scan(){
    var app = document.getElementById('app'); if(!app) return;
    app.querySelectorAll('[data-count]:not([data-mo])').forEach(function(el){ el.setAttribute('data-mo', '1'); io.observe(el); });
    var vh = window.innerHeight || 800, i = 0;
    app.querySelectorAll(SEL).forEach(function(el){
      if(el.hasAttribute('data-mo')) return; el.setAttribute('data-mo', '1');
      /* anything already on screen keeps its page-entrance animation; only content below the fold waits for scroll */
      if(el.getBoundingClientRect().top < vh * .9) return;
      el.style.setProperty('--rd', ((i++ % 4) * 70) + 'ms');
      el.classList.add('rv'); io.observe(el);
    });
  }
  var app = document.getElementById('app'), pending = false;
  if(app) new MutationObserver(function(){ if(pending) return; pending = true; requestAnimationFrame(function(){ pending = false; scan(); }); }).observe(app, {childList:true});
  scan();

  /* tap ripple on buttons */
  document.addEventListener('pointerdown', function(e){
    var b = e.target.closest && e.target.closest('.btn'); if(!b || b.disabled) return;
    var r = b.getBoundingClientRect();
    b.style.setProperty('--rx', (e.clientX - r.left) + 'px'); b.style.setProperty('--rx2', (e.clientY - r.top) + 'px');
    b.classList.remove('is-ripple'); void b.offsetWidth; b.classList.add('is-ripple');
    setTimeout(function(){ b.classList.remove('is-ripple'); }, 620);
  }, {passive:true});
})();
