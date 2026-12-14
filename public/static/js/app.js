// Front-end behavior: theme, nav, load more, servings scaler, ingredient checkboxes, favorites, share, zones
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // dark mode
  $('.theme-toggle')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
  });

  // mobile nav
  const toggle = $('.nav-toggle');
  toggle?.addEventListener('click', () => {
    const open = $('#nav').classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
  });

  // recipes: load more
  const more = $('#load-more');
  more?.addEventListener('click', async () => {
    const grid = $('#recipe-grid');
    const marker = $('.more-marker', grid);
    if (!marker) return;
    const params = new URLSearchParams(location.search);
    params.set('page', marker.dataset.next);
    params.set('partial', '1');
    more.disabled = true; more.textContent = 'Picking…';
    const html = await (await fetch('/recipes?' + params)).text();
    marker.parentNode.removeChild(marker);
    grid.insertAdjacentHTML('beforeend', html);
    more.disabled = false; more.textContent = 'Load more';
    if (!$('.more-marker', grid)) more.hidden = true;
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
      const { favorite } = await res.json();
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

  // grow zones
  if (window.APPLE_ZONES) {
    const rows = window.APPLE_ZONES;
    $('#zone-table').innerHTML = rows.map(([n, a, b, c, h, u]) => `<tr><td><b>${n}</b></td><td>${a}–${b}</td><td>${c}</td><td>${h}</td><td>${u}</td></tr>`).join('');
    $$('.zone-btn').forEach(btn => btn.addEventListener('click', () => {
      const z = Number(btn.dataset.zone);
      $$('.zone-btn').forEach(b => b.setAttribute('aria-pressed', b === btn));
      const fits = rows.filter(r => z >= r[1] && z <= r[2]);
      $('#zone-result').innerHTML = fits.length
        ? `<h3>${fits.length} varieties for zone ${z}</h3><ul>${fits.map(r => `<li><b>${r[0]}</b><br><small>${r[5]} · harvest ${r[4]}</small></li>`).join('')}</ul>`
        : `<p>Zone ${z} is a tough spot for apples. Try a container tree or a cold-hardy crabapple.</p>`;
    }));
  }
})();
