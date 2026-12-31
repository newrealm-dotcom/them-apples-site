// Category pills on one row with a "more" toggle (homepage hero and blog)
(function () {
  // ---------- category pills: one row, with a "more" toggle ----------
  document.querySelectorAll('[data-more-pills]').forEach(box => {
    const body = box.querySelector('.filter-pills-body');
    const content = box.querySelector('.filter-pills-content');
    const toggle = box.querySelector('.filter-pills-toggle');
    let expanded = false;
    const measure = () => {
      const first = content.querySelector('a');
      const oneRow = (first ? first.offsetHeight : 44) + 6;
      const gap = parseFloat(getComputedStyle(content.firstElementChild).rowGap) || 0;
      const hasMore = content.scrollHeight > oneRow + gap + 2;
      box.classList.toggle('has-more', hasMore);
      toggle.hidden = !hasMore;
      body.style.maxHeight = expanded ? '' : oneRow + 'px';
    };
    const set = v => {
      expanded = v;
      box.classList.toggle('is-expanded', v);
      toggle.setAttribute('aria-expanded', String(v));
      toggle.setAttribute('aria-label', v ? 'Show fewer categories' : 'Show more categories');
      toggle.querySelector('.filter-pills-toggle-text').textContent = v ? 'less' : 'more';
      toggle.querySelector('.filter-pills-toggle-arrow').textContent = v ? '▴' : '▾';
      measure();
    };
    toggle.addEventListener('click', () => set(!expanded));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && expanded) set(false); });
    if (window.ResizeObserver) new ResizeObserver(measure).observe(content);
    window.addEventListener('resize', measure);
    if (document.fonts) document.fonts.ready.then(measure);
    measure();
  });
})();
