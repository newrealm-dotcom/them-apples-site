// Our Faves: "Load more", then infinite scroll on desktop; one tile per scroll on phones.
// Mirrors the Totally Gone Bananas /our-faves page.
(function () {
  const feed = document.querySelector('[data-faves-feed]');
  if (!feed) return;
  const MOBILE_QUERY = window.matchMedia('(max-width: 900px)');
  const DESKTOP_PAGE = 9;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const grid = feed.querySelector('.faves-grid');
  const sentinel = feed.querySelector('.blog-feed-sentinel');
  const moreWrap = feed.querySelector('.faves-feed-more');
  const moreBtn = moreWrap && moreWrap.querySelector('button');
  const status = feed.querySelector('.blog-feed-status');
  const skip = feed.dataset.skip || '0';
  let offset = parseInt(feed.dataset.offset, 10) || 0;
  let hasMore = offset < (parseInt(feed.dataset.total, 10) || 0);
  let loading = false, scrollMode = false, io = null;
  let sawDesktop = !MOBILE_QUERY.matches, mobileShown = 0;
  const isMobile = () => MOBILE_QUERY.matches;
  const pagingOneByOne = () => isMobile() && !sawDesktop;
  // phones show the first few picks in the strip under the cover instead, so they leave the grid there
  const tiles = () => [...grid.children].filter(t => !(isMobile() && t.hasAttribute('data-strip')));
  const seen = new Set([...grid.querySelectorAll('.faves-tile-copy h2 a')].map(a => a.getAttribute('href')));

  const tileHtml = p => {
    const href = '/blog/' + encodeURIComponent(p.slug);
    return `<li class="faves-tile"><a href="${href}" class="faves-tile-media" tabindex="-1" aria-label="${esc(p.title)}">` +
      (p.cover ? `<img src="${esc(p.cover)}" alt="" width="800" height="600" loading="lazy">` : '<span class="faves-media-ph"></span>') +
      `<span class="faves-tile-index" aria-hidden="true"></span></a><div class="faves-tile-copy">` +
      (p.topic ? `<p class="blog-card-topic">${esc(p.topic)}</p>` : '') +
      `<h2><a href="${href}">${esc(p.title)}</a></h2><a class="blog-card-read" href="${href}">Read</a></div></li>`;
  };

  async function loadMore(limit) {
    if (loading || !hasMore) return 0;
    loading = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = 'Loading…'; }
    if (scrollMode || isMobile()) status.hidden = false;
    try {
      const res = await fetch(`/api/faves?offset=${offset}&limit=${limit}&skip=${skip}`);
      if (!res.ok) throw new Error('fetch failed');
      const data = await res.json();
      const fresh = data.posts.filter(p => !seen.has('/blog/' + encodeURIComponent(p.slug)));
      fresh.forEach(p => seen.add('/blog/' + encodeURIComponent(p.slug)));
      grid.insertAdjacentHTML('beforeend', fresh.map(tileHtml).join(''));
      offset += data.count;
      hasMore = data.count > 0 && data.hasMore;
      sync();
      return fresh.length;
    } catch (e) {
      return 0;
    } finally {
      loading = false;
      status.hidden = true;
      if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = 'Load more'; }
    }
  }

  function sync() {
    const mobile = isMobile();
    feed.classList.toggle('is-mobile-ready', mobile);
    if (mobile) document.documentElement.setAttribute('data-faves-mobile', '');
    else document.documentElement.removeAttribute('data-faves-mobile');
    grid.querySelectorAll('[data-strip]').forEach(t => { t.hidden = mobile; });
    tiles().forEach((t, i) => { t.hidden = pagingOneByOne() && i >= mobileShown; });
    if (moreWrap) moreWrap.hidden = mobile || scrollMode || !hasMore;
    if (io) { io.disconnect(); io = null; }
    if (!mobile && scrollMode && hasMore) {
      io = new IntersectionObserver(en => { if (en.some(x => x.isIntersecting)) loadMore(DESKTOP_PAGE); }, { rootMargin: '400px 0px' });
      io.observe(sentinel);
    }
  }

  moreBtn && moreBtn.addEventListener('click', () => { scrollMode = true; loadMore(DESKTOP_PAGE).then(sync); });

  // phones: one tile per trip to the bottom; a gesture arms it, layout growth does not
  let armed = false, held = false;
  const inView = () => sentinel.getBoundingClientRect().top <= window.innerHeight + 160;
  async function revealOne() {
    if (mobileShown < tiles().length) { mobileShown++; sync(); return; }
    if (!hasMore) return;
    if (await loadMore(1) > 0) { mobileShown++; sync(); }
  }
  function pump() {
    if (!isMobile() || !armed || held || loading || !inView()) return;
    const more = pagingOneByOne() ? (mobileShown < tiles().length || hasMore) : hasMore;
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
