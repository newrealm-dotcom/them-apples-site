// Front-end behavior: theme, nav, load more, servings scaler, ingredient checkboxes, favorites, share
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // Analytics: push events into the GTM dataLayer (GTM forwards them to GA4; see gtm/ in the repo).
  const track = (event, params) => { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event }, params)); };
  const trackSave = (favorite, recipeId) => {
    track(favorite ? 'save_recipe' : 'unsave_recipe', { recipe_id: recipeId });
    if (favorite) track('button_click', { button_text: 'Save recipe', recipe_id: recipeId });
  };
  const hasAccount = /(?:^|;\s*)ha=1/.test(document.cookie);
  // Join / sign-in links are signup gates: count the click and what the visitor wanted to do.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="/login"]');
    if (a) {
      const url = new URL(a.href, location.href);
      const next = url.searchParams.get('next') || '';
      const intent = url.searchParams.get('intent') === 'join' && !hasAccount ? 'join'
        : /#made-it|%23made-it/.test(next) ? 'rate'
        : /^\/recipes\/new/.test(next) ? 'submit'
        : /^\/recipes\//.test(next) ? (a.textContent.includes('Save') ? 'save' : 'recipe')
        : 'sign_in';
      const text = a.textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
      track('button_click', { button_text: text + (a.textContent.includes('Save') ? ' (signed out)' : ''), intent });
      track('signup_gate', { intent, path: location.pathname });
      return;
    }
    // Any other element can opt in with data-track="Button name".
    const t = e.target.closest('[data-track]');
    if (t) track('button_click', { button_text: t.dataset.track });
  });

  // dark mode
  const themeBtn = $('.theme-toggle');
  const syncTheme = () => {
    if (!themeBtn) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.setAttribute('aria-checked', String(dark));
    $('.theme-toggle-label', themeBtn).textContent = dark ? 'Dark' : 'Light';
  };
  syncTheme();
  themeBtn?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
    syncTheme();
  });

  // header: compact logo after scrolling
  // small dead zone so the header can't flicker back and forth right at the switch point
  const root = document.documentElement;
  const onScroll = () => {
    const y = window.scrollY, on = root.classList.contains('header-scrolled');
    if (!on && y >= 24) root.classList.add('header-scrolled');
    else if (on && y < 8) root.classList.remove('header-scrolled');
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // header: Blog dropdown opens on hover, closes on outside click / Escape
  $$('.top-more').forEach(d => {
    let t;
    d.addEventListener('mouseenter', () => { clearTimeout(t); d.open = true; });
    d.addEventListener('mouseleave', () => { t = setTimeout(() => { d.open = false; }, 120); });
    d.addEventListener('focusout', e => { if (!d.contains(e.relatedTarget)) d.open = false; });
  });
  document.addEventListener('click', e => $$('.top-more[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }));

  // header: hamburger drawer
  const mnav = $('.mobile-nav');
  if (mnav) {
    const btn = $('.hamburger', mnav), panel = $('.mobile-nav-panel', mnav), back = $('.mobile-nav-backdrop', mnav);
    const setOpen = open => {
      mnav.classList.toggle('is-open', open);
      panel.hidden = !open;
      back.hidden = !open;
      btn.setAttribute('aria-expanded', open);
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      document.body.style.overflow = open ? 'hidden' : '';
    };
    btn.addEventListener('click', () => setOpen(panel.hidden));
    back.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      $$('.top-more[open]').forEach(d => { d.open = false; });
    });
  }

  // recipe cards: heart saves to favorites without leaving the page
  document.addEventListener('submit', async e => {
    const f = e.target.closest('.card-fav-form');
    if (!f) return;
    e.preventDefault();
    const btn = $('.card-fav', f);
    try {
      const res = await fetch(f.action, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(new FormData(f)) });
      if (!res.ok) throw new Error();
      const { favorite, recipe_id } = await res.json();
      trackSave(favorite, recipe_id);
      btn.setAttribute('aria-pressed', String(favorite));
      btn.setAttribute('aria-label', (favorite ? 'Remove from favorites' : 'Save to favorites') + btn.getAttribute('aria-label').replace(/^[^:]*/, ''));
    } catch (err) { f.submit(); }
  });

  // recipes: split-flap count. Remembers the last count this visit (sessionStorage) and flips to the new one.
  document.querySelectorAll('[data-flip-counter]').forEach(counter => {
    const target = String(Math.max(0, parseInt(counter.dataset.value, 10) || 0));
    const key = counter.dataset.persist;
    if (!key) return;
    let prev = null;
    try { prev = sessionStorage.getItem(key); sessionStorage.setItem(key, target); } catch (e) { /* storage blocked */ }
    if (prev == null || prev === target || !/^\d+$/.test(prev)) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const half = (pos, n) => `<span class="flip-digit-half flip-digit-${pos}"><span class="flip-digit-num">${n}</span></span>`;
    const tile = n => `<span class="flip-digit">${half('top', n)}${half('bottom', n)}</span>`;
    // start from the old number, then flip each changed digit (matched from the right)
    const from = prev.padStart(target.length, ' ').slice(-target.length);
    counter.innerHTML = [...target].map((d, i) => tile(from[i] === ' ' ? d : from[i])).join('');
    if (reduce) { counter.innerHTML = [...target].map(tile).join(''); return; }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      [...counter.children].forEach((el, i) => {
        const was = from[i], now = target[i];
        if (was === ' ' || was === now) return;
        el.querySelector('.flip-digit-top .flip-digit-num').textContent = now;
        const leaf = document.createElement('span');
        leaf.className = 'flip-digit-leaf';
        leaf.innerHTML = `<span class="flip-digit-leaf-front">${half('top', was)}</span><span class="flip-digit-leaf-back">${half('bottom', now)}</span>`;
        el.classList.add('is-flipping');
        el.appendChild(leaf);
        leaf.addEventListener('animationend', e => {
          if (e.animationName !== 'flip-digit-bottom') return;
          el.querySelector(':scope > .flip-digit-bottom .flip-digit-num').textContent = now;
          leaf.remove(); el.classList.remove('is-flipping');
        });
      });
    }));
  });

  // recipes: load more
  const more = $('#load-more');
  more?.addEventListener('click', async (e) => {
    const grid = $('#recipe-grid');
    const marker = grid && $('.more-marker', grid);
    if (!marker) return; // no grid: let the link work normally
    e.preventDefault();
    if (more.getAttribute('aria-disabled') === 'true') return;
    const params = new URLSearchParams(location.search);
    params.set('page', marker.dataset.next);
    params.set('partial', '1');
    more.setAttribute('aria-disabled', 'true'); more.textContent = 'Picking…';
    const html = await (await fetch('/recipes?' + params)).text();
    marker.parentNode.removeChild(marker);
    grid.insertAdjacentHTML('beforeend', html);
    more.removeAttribute('aria-disabled'); more.textContent = 'View More Recipes';
    const next = $('.more-marker', grid);
    if (!next) { more.hidden = true; return; }
    const link = new URLSearchParams(location.search); link.delete('partial'); link.set('page', next.dataset.next);
    more.href = '/recipes?' + link;
  });

  // recipe page: scaler + checkboxes
  const recipe = $('.recipe');
  if (recipe) {
    const base = Number(recipe.dataset.serves) || 1;
    let serves = base;
    const out = $('#serves-out');
    const fmt = n => {
      const whole = Math.floor(n), frac = n - whole;
      if (frac > 0.96) return String(whole + 1);
      if (frac < 0.04) return String(whole);
      const fr = [[0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']].find(([v]) => Math.abs(frac - v) < 0.04);
      return fr ? (whole || '') + fr[1] : String(Math.round(n * 100) / 100);
    };
    $$('.scaler button').forEach(b => b.addEventListener('click', () => {
      serves = Math.max(1, Math.min(base * 6, serves + Number(b.dataset.step)));
      out.textContent = serves;
      $$('.qty').forEach(q => { if (q.dataset.qty !== '') q.textContent = fmt(Number(q.dataset.qty) * serves / base); });
    }));
    const key = 'checked:' + location.pathname;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) {}
    $$('.ing-list input').forEach(cb => {
      cb.checked = saved.includes(cb.id);
      cb.addEventListener('change', () => {
        const ids = $$('.ing-list input:checked').map(c => c.id);
        try { localStorage.setItem(key, JSON.stringify(ids)); } catch (e) {}
      });
    });

    // Make Premium: show progress while the page reloads
    $('.premium-toggle')?.addEventListener('submit', e => {
      const b = $('button', e.currentTarget);
      b.disabled = true; b.textContent = b.dataset.savingLabel;
      track('button_click', { button_text: b.getAttribute('aria-pressed') === 'true' ? 'Make free' : 'Make Premium' });
    });

    // favorite without reload
    const favForm = $('.fav-form');
    favForm?.addEventListener('submit', async e => {
      e.preventDefault();
      const res = await fetch(favForm.action, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(new FormData(favForm)),
      });
      if (!res.ok) return favForm.submit();
      const { favorite, recipe_id } = await res.json();
      trackSave(favorite, recipe_id);
      const btn = $('.fav-btn', favForm);
      btn.textContent = favorite ? '♥ Saved' : '♡ Save';
      btn.setAttribute('aria-pressed', favorite);
    });

    $('.share-btn')?.addEventListener('click', async e => {
      if (navigator.share) { try { await navigator.share({ title: document.title, url: location.href }); } catch (err) {} return; }
      try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied!'; }
      catch (err) { window.prompt('Copy this link:', location.href); }
    });
  }
})();
