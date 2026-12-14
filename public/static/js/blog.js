// Blog archive: coverflow carousel, flip counter, topic pills, "Load more" then infinite scroll.
// Mirrors the Totally Gone Bananas /blog behaviour.
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MOBILE_QUERY = window.matchMedia('(max-width: 900px)');
  const DESKTOP_PAGE = 9;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- split-flap counter ----------
  function digitEl(d) {
    const el = document.createElement('span');
    el.className = 'flip-digit';
    el.innerHTML = half('top', d) + half('bottom', d);
    el.dataset.d = d;
    return el;
  }
  function half(pos, d) { return `<span class="flip-digit-half flip-digit-${pos}"><span class="flip-digit-num">${d}</span></span>`; }
  function setDigit(el, next) {
    const prev = el.dataset.d;
    if (prev === next) return;
    el.dataset.d = next;
    if (reduceMotion) { el.innerHTML = half('top', next) + half('bottom', next); return; }
    el.innerHTML = half('top', next) + half('bottom', prev) +
      `<span class="flip-digit-leaf"><span class="flip-digit-leaf-front">${half('top', prev)}</span><span class="flip-digit-leaf-back">${half('bottom', next)}</span></span>`;
    el.classList.add('is-flipping');
    const leaf = el.querySelector('.flip-digit-leaf-back');
    leaf.addEventListener('animationend', () => {
      el.innerHTML = half('top', next) + half('bottom', next);
      el.classList.remove('is-flipping');
    }, { once: true });
  }
  document.querySelectorAll('.flip-counter[data-flip-value]').forEach(box => {
    const target = String(Math.max(0, parseInt(box.dataset.flipValue, 10) || 0));
    let from = target;
    try {
      const raw = sessionStorage.getItem(box.dataset.flipKey);
      sessionStorage.setItem(box.dataset.flipKey, target);
      if (raw != null && raw !== target && /^\d+$/.test(raw)) from = raw;
    } catch (e) { /* storage blocked */ }
    const width = Math.max(from.length, target.length);
    const pad = s => s.padStart(width, ' ');
    const start = pad(from), end = pad(target);
    const els = [...start].map(d => digitEl(d.trim()));
    els.forEach(e => box.appendChild(e));
    if (start !== end) requestAnimationFrame(() => requestAnimationFrame(() => {
      [...end].forEach((d, i) => setDigit(els[i], d.trim()));
      if (end.trim().length < width) els.slice(0, width - end.trim().length).forEach(e => e.remove());
    }));
  });

  // ---------- coverflow ----------
  const flow = document.querySelector('[data-coverflow]');
  if (flow) {
    const slides = [...flow.querySelectorAll('.blog-coverflow-slide')];
    const n = slides.length;
    let index = 0;
    const wrap = i => ((i % n) + n) % n;
    const rel = (i, a) => { let d = i - a; if (d > n / 2) d -= n; if (d < -n / 2) d += n; return d; };
    const render = () => {
      slides.forEach((s, i) => {
        const off = n === 1 ? 0 : rel(i, index), abs = Math.abs(off);
        s.classList.remove('is-active', 'is-near', 'is-far');
        s.hidden = abs > 2;
        s.style.order = String(off + 10);
        s.classList.add(abs === 0 ? 'is-active' : abs === 1 ? 'is-near' : 'is-far');
        const link = s.querySelector('.blog-coverflow-link');
        const title = link.dataset.title;
        link.setAttribute('aria-label', abs === 0 ? `${title}, read more` : `Show ${title}`);
        link.tabIndex = abs > 2 ? -1 : 0;
      });
    };
    const go = i => { if (n > 1) { index = wrap(i); render(); } };
    slides.forEach((s, i) => s.querySelector('.blog-coverflow-link').addEventListener('click', e => {
      if (!s.classList.contains('is-active')) { e.preventDefault(); go(i); }
    }));
    flow.querySelector('.prev')?.addEventListener('click', () => go(index - 1));
    flow.querySelector('.next')?.addEventListener('click', () => go(index + 1));
    const prevBtn = flow.querySelector('.prev'), nextBtn = flow.querySelector('.next');
    if (prevBtn) prevBtn.style.order = '0';
    if (nextBtn) nextBtn.style.order = '99';
    flow.addEventListener('keydown', e => {
      if (e.target !== flow) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    });
    let touchX = null;
    flow.addEventListener('touchstart', e => { touchX = e.changedTouches[0] ? e.changedTouches[0].clientX : null; }, { passive: true });
    flow.addEventListener('touchend', e => {
      if (touchX == null) return;
      const dx = (e.changedTouches[0] ? e.changedTouches[0].clientX : touchX) - touchX;
      if (dx > 40) go(index - 1);
      if (dx < -40) go(index + 1);
      touchX = null;
    });
    render();
  }

  // ---------- topic pills: one row, with a "more" toggle ----------
  document.querySelectorAll('[data-pills]').forEach(box => {
    const body = box.querySelector('.filter-pills-body');
    const content = box.querySelector('.filter-pills-content');
    const toggle = box.querySelector('.filter-pills-toggle');
    let expanded = false;
    const measure = () => {
      const first = content.querySelector('.blog-topic');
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

  // ---------- phone category picker ----------
  document.querySelector('[data-blog-category]')?.addEventListener('change', e => {
    const v = e.target.value;
    window.location.href = v ? '/blog?category=' + encodeURIComponent(v) : '/blog';
  });

  // ---------- feed: Load more, then infinite scroll (desktop); one card per scroll (phone) ----------
  const feed = document.querySelector('[data-blog-feed]');
  if (!feed) return;
  const grid = feed.querySelector('.blog-cover-grid');
  const sentinel = feed.querySelector('.blog-feed-sentinel');
  const moreWrap = feed.querySelector('.blog-feed-more');
  const moreBtn = moreWrap && moreWrap.querySelector('button');
  const status = feed.querySelector('.blog-feed-status');
  let offset = parseInt(feed.dataset.offset, 10) || 0;
  let hasMore = offset < (parseInt(feed.dataset.total, 10) || 0);
  let loading = false, scrollMode = false, io = null;
  // phones that never saw desktop width reveal grid cards one at a time
  let sawDesktop = !MOBILE_QUERY.matches;
  let mobileShown = parseInt(feed.dataset.mobileInitial, 10) || 0;
  const cards = () => [...grid.children];

  const cardHtml = p => `<li class="blog-cover-card"><a href="/blog/${encodeURIComponent(p.slug)}" class="blog-cover-card-link">` +
    (p.cover ? `<img src="${esc(p.cover)}" alt="" width="800" height="600" loading="lazy">` : '<span class="blog-cover-card-ph"></span>') +
    '<span class="blog-cover-card-shade" aria-hidden="true"></span><span class="blog-cover-card-copy">' +
    `<span class="blog-cover-card-title">${esc(p.title)}</span>` +
    (p.topic ? `<span class="blog-cover-card-topic">${esc(p.topic)}</span>` : '') +
    (p.excerpt ? `<span class="blog-cover-card-excerpt">${esc(p.excerpt)}</span>` : '') +
    '</span></a></li>';

  async function loadMore(limit) {
    if (loading || !hasMore) return 0;
    loading = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading…'; }
    if (scrollMode || isMobile()) status.hidden = false;
    try {
      const q = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      if (feed.dataset.category) q.set('category', feed.dataset.category);
      if (feed.dataset.date) q.set('date', feed.dataset.date);
      if (feed.dataset.tag) q.set('tag', feed.dataset.tag);
      const res = await fetch('/api/posts?' + q);
      if (!res.ok) throw new Error('fetch failed');
      const data = await res.json();
      grid.insertAdjacentHTML('beforeend', data.posts.map(cardHtml).join(''));
      offset += data.posts.length;
      hasMore = data.posts.length > 0 && data.hasMore;
      sync();
      return data.posts.length;
    } catch (e) {
      return 0; // keep hasMore so the button / sentinel can retry
    } finally {
      loading = false;
      status.hidden = true;
      if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = 'Load more'; }
    }
  }

  const isMobile = () => MOBILE_QUERY.matches;
  const pagingOneByOne = () => isMobile() && !sawDesktop;

  function sync() {
    const mobile = isMobile();
    feed.classList.toggle('is-mobile-ready', mobile);
    if (mobile) document.documentElement.setAttribute('data-blog-mobile', '');
    else document.documentElement.removeAttribute('data-blog-mobile');
    cards().forEach((c, i) => { c.hidden = pagingOneByOne() && i >= mobileShown; });
    if (moreWrap) moreWrap.hidden = mobile || scrollMode || !hasMore;
    setupObserver();
  }

  function setupObserver() {
    if (io) { io.disconnect(); io = null; }
    if (isMobile() || !scrollMode || !hasMore) return;
    io = new IntersectionObserver(entries => {
      if (entries.some(en => en.isIntersecting)) loadMore(DESKTOP_PAGE);
    }, { rootMargin: '400px 0px' });
    io.observe(sentinel);
  }

  moreBtn && moreBtn.addEventListener('click', () => {
    scrollMode = true;
    loadMore(DESKTOP_PAGE).then(sync);
  });

  // phone: one card per trip to the bottom; a gesture arms it, layout growth does not
  let armed = false, held = false;
  const inView = () => sentinel.getBoundingClientRect().top <= window.innerHeight + 160;
  async function revealOne() {
    if (mobileShown < cards().length) { mobileShown++; sync(); return; }
    if (!hasMore) return;
    const added = await loadMore(1);
    if (added > 0) { mobileShown++; sync(); }
  }
  function pump() {
    if (!isMobile() || !armed || held || loading || !inView()) return;
    const more = pagingOneByOne() ? (mobileShown < cards().length || hasMore) : hasMore;
    if (!more) return;
    held = true;
    if (pagingOneByOne()) revealOne(); else loadMore(1);
  }
  const arm = () => { armed = true; pump(); };
  window.addEventListener('wheel', arm, { passive: true });
  window.addEventListener('touchmove', arm, { passive: true });
  window.addEventListener('keydown', e => { if (['ArrowDown', 'PageDown', ' ', 'End'].includes(e.key)) arm(); });
  window.addEventListener('scroll', () => { if (!inView()) held = false; pump(); }, { passive: true });

  MOBILE_QUERY.addEventListener('change', () => { if (!MOBILE_QUERY.matches) sawDesktop = true; sync(); });
  sync();
})();
