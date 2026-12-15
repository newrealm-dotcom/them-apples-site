// Admin helpers: select-all checkboxes, selection count, confirm dialogs for destructive buttons
(function () {
  document.querySelectorAll('.admin-bulk').forEach(form => {
    const all = form.querySelector('[data-select-all]');
    const boxes = () => [...form.querySelectorAll('input[name="ids"]')];
    const count = form.querySelector('[data-selected-count]');
    const update = () => {
      const n = boxes().filter(b => b.checked).length;
      if (count) count.textContent = n ? `${n} selected` : '';
      if (all) { all.checked = n && n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; }
    };
    all?.addEventListener('change', () => { boxes().forEach(b => { b.checked = all.checked; }); update(); });
    form.addEventListener('change', e => { if (e.target.name === 'ids') update(); });
    form.addEventListener('submit', e => {
      if (!boxes().some(b => b.checked)) { e.preventDefault(); alert('Select at least one item first.'); return; }
      const action = form.querySelector('select[name="action"]')?.value;
      if (action === 'delete' && !confirm('Delete the selected items? This can’t be undone.')) e.preventDefault();
    });
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-confirm]');
    if (btn && !confirm(btn.dataset.confirm)) e.preventDefault();
  });
})();

// Admin nav: keep the links on one row; whatever doesn't fit goes under a "More" dropdown (like Totally Gone Bananas)
(function () {
  const nav = document.querySelector('[data-admin-nav]');
  const more = nav && nav.querySelector('[data-admin-more]');
  if (!more) return;
  const btn = more.querySelector('button');
  const menu = more.querySelector('.admin-nav-menu');
  const badge = more.querySelector('[data-more-badge]');
  const caret = more.querySelector('[data-more-caret]');
  const links = [...nav.querySelectorAll(':scope > a')];
  nav.classList.add('has-more');

  const setOpen = open => {
    btn.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
    caret.textContent = open ? '▴' : '▾';
  };

  function layout() {
    setOpen(false);
    links.forEach(a => { a.hidden = false; });
    more.hidden = true;
    menu.textContent = '';
    if (nav.scrollWidth <= nav.clientWidth + 1) return; // everything fits

    // room for the More button, then fill the row in order
    more.hidden = false;
    const gap = parseFloat(getComputedStyle(nav).columnGap) || 0;
    const room = nav.clientWidth - more.offsetWidth - gap;
    let used = 0, shown = 0;
    for (const a of links) {
      const w = a.offsetWidth + (shown ? gap : 0);
      if (used + w > room) break;
      used += w; shown++;
    }
    shown = Math.max(1, shown);
    const rest = links.slice(shown);
    rest.forEach(a => {
      a.hidden = true;
      const li = document.createElement('li');
      const copy = a.cloneNode(true);
      copy.hidden = false;
      copy.removeAttribute('data-badge');
      li.appendChild(copy);
      menu.appendChild(li);
    });
    const total = rest.reduce((n, a) => n + (parseInt(a.dataset.badge, 10) || 0), 0);
    badge.hidden = !total;
    badge.textContent = total || '';
    badge.setAttribute('aria-label', total ? `${total} need attention` : '');
    const active = rest.some(a => a.classList.contains('active'));
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'true'); else btn.removeAttribute('aria-current');
  }

  btn.addEventListener('click', () => setOpen(menu.hidden));
  document.addEventListener('click', e => { if (!more.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus(); } });
  more.addEventListener('focusout', e => { if (!more.contains(e.relatedTarget)) setOpen(false); });

  let frame = 0, lastWidth = -1;
  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (nav.clientWidth !== lastWidth) { lastWidth = nav.clientWidth; layout(); } }); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedule).observe(nav);
  else window.addEventListener('resize', schedule);
  layout(); lastWidth = nav.clientWidth;
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { lastWidth = -1; schedule(); });
})();
