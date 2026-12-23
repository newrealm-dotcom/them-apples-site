// Admin back office: /admin/*
// Editors and admins ("staff") manage content; only admins manage user roles.
const { all, get, run, loadCategories, CATEGORIES, CATEGORY_NAME, BLOG_CATEGORIES, hydrateRecipe, splitList } = require('./db');
const ga = require('./ga');

const RECIPE_STATUSES = ['published', 'draft', 'pending', 'rejected'];
const POST_STATUSES = ['published', 'draft'];
const PAGE_SIZE = 20;

module.exports = function mountAdmin(app, h) {
  const { flash, slugify, uniqueSlug, savePhoto, parseGroups, notFound, upload, csrfOk, fmtQty } = h;

  // ---------- access ----------
  function requireStaff(req, res, next) {
    if (req.user && req.user.isStaff) return next();
    if (req.user && req.user.needsMfa) return res.redirect(`/login/mfa?next=${encodeURIComponent(req.method === 'GET' ? req.originalUrl : '/admin')}`);
    if (!req.user && req.method === 'GET') return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    return notFound(res);
  }
  function requireAdminRole(req, res, next) {
    if (req.user && req.user.role === 'admin') return next();
    flash(req, 'err', 'Only admins can manage roles.');
    res.redirect('/admin');
  }
  app.use('/admin', requireStaff);

  // Counts used by the nav badges, the alert banners and the overview.
  app.use('/admin', async (req, res, next) => {
    const c = await get(`SELECT
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'published') AS recipes,
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'pending') AS pending,
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'draft') AS drafts,
      (SELECT COUNT(*)::int FROM posts WHERE NOT (category = 'our-faves' OR (',' || categories || ',') LIKE '%,our-faves,%')) AS posts,
      (SELECT COUNT(*)::int FROM posts WHERE category = 'our-faves' OR (',' || categories || ',') LIKE '%,our-faves,%') AS faves,
      (SELECT COUNT(*)::int FROM categories) AS categories,
      (SELECT COUNT(*)::int FROM blog_categories) AS "blogCategories",
      (SELECT COUNT(*)::int FROM users) AS members,
      (SELECT COUNT(*)::int FROM subscribers) AS subscribers,
      (SELECT COUNT(*)::int FROM messages WHERE read_at IS NULL) AS unread,
      (SELECT COUNT(*)::int FROM post_comments WHERE status = 'pending') AS comments,
      (SELECT COUNT(*)::int FROM ratings WHERE created_at > now() - interval '7 days') AS "tipsRecent"`);
    c.tags = (await allTagCounts()).length;
    res.locals.counts = c;
    res.locals.isAdminRole = req.user.role === 'admin';
    res.locals.adminPath = req.originalUrl.split('?')[0];
    next();
  });

  const view = (res, name, locals) => res.render(`admin/${name}`, { title: 'Admin', ...locals });
  const intIds = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => parseInt(x, 10)).filter(Number.isInteger).slice(0, 500);
  const pageOf = req => Math.max(1, parseInt(req.query.page, 10) || 1);

  // multipart forms: parse, then check CSRF
  function withUpload(field, handler) {
    return (req, res, next) => upload.single(field)(req, res, async err => {
      try {
        if (!csrfOk(req)) return res.status(403).render('error', { title: 'Expired form', message: 'That form expired. Go back, refresh, and try again.' });
        if (err) { flash(req, 'err', err.code === 'LIMIT_FILE_SIZE' ? 'Images can be up to 4 MB.' : 'That image couldn’t be uploaded.'); return res.redirect(req.get('referer') || '/admin'); }
        await handler(req, res);
      } catch (e) { next(e); }
    });
  }

  // ---------- overview ----------
  app.get('/admin', (req, res) => view(res, 'overview', { section: 'Overview' }));

  // ---------- members & engagement ----------
  app.get('/admin/members', async (req, res) => {
    const s = await get(`SELECT
      (SELECT COUNT(*)::int FROM users) AS "membersTotal",
      (SELECT COUNT(*)::int FROM users WHERE created_at > now() - interval '7 days') AS "joined7",
      (SELECT COUNT(*)::int FROM users WHERE created_at > now() - interval '28 days') AS "joined28",
      (SELECT COUNT(DISTINCT user_id)::int FROM (SELECT user_id FROM favorites WHERE created_at > now() - interval '7 days'
         UNION ALL SELECT user_id FROM ratings WHERE created_at > now() - interval '7 days') a) AS "active7",
      (SELECT COUNT(DISTINCT user_id)::int FROM (SELECT user_id FROM favorites WHERE created_at > now() - interval '28 days'
         UNION ALL SELECT user_id FROM ratings WHERE created_at > now() - interval '28 days') a) AS "active28",
      (SELECT COUNT(*)::int FROM favorites WHERE created_at > now() - interval '7 days') AS "saves7",
      (SELECT COUNT(*)::int FROM ratings WHERE created_at > now() - interval '7 days') AS "made7",
      (SELECT COUNT(DISTINCT user_id)::int FROM favorites WHERE created_at > now() - interval '7 days') AS "savers7",
      (SELECT COUNT(DISTINCT user_id)::int FROM ratings WHERE created_at > now() - interval '7 days') AS "makers7",
      (SELECT COUNT(DISTINCT user_id)::int FROM favorites WHERE created_at > now() - interval '28 days') AS "savers28",
      (SELECT COUNT(DISTINCT user_id)::int FROM ratings WHERE created_at > now() - interval '28 days') AS "makers28",
      (SELECT COUNT(*)::int FROM subscribers) AS "newsletterTotal",
      (SELECT COUNT(*)::int FROM subscribers WHERE created_at > now() - interval '7 days') AS "newsletter7"`);
    const recentMembers = await all('SELECT id, username, created_at FROM users ORDER BY created_at DESC LIMIT 10');
    const activity = await all(`SELECT * FROM (
        SELECT 'saved' AS kind, u.username, r.title, r.slug, f.created_at AS at FROM favorites f JOIN users u ON u.id = f.user_id JOIN recipes r ON r.id = f.recipe_id
        UNION ALL
        SELECT 'made' AS kind, u.username, r.title, r.slug, ra.created_at AS at FROM ratings ra JOIN users u ON u.id = ra.user_id JOIN recipes r ON r.id = ra.recipe_id
      ) x ORDER BY at DESC LIMIT 15`);
    view(res, 'members', { section: 'Members', s, recentMembers, activity });
  });

  // ---------- homepage promo ----------
  app.get('/admin/homepage', async (req, res) => {
    const row = await get("SELECT value FROM settings WHERE key = 'promo'");
    const promo = row ? JSON.parse(row.value) : { enabled: false, heading: '', body: '', buttonLabel: '', buttonHref: '/recipes', image: '' };
    const heroRow = await get("SELECT value FROM settings WHERE key = 'hero'");
    const hero = heroRow ? JSON.parse(heroRow.value) : { image: '' };
    view(res, 'homepage', { section: 'Homepage', promo, hero });
  });
  // header background photo (desktop homepage hero)
  app.post('/admin/homepage/hero', withUpload('image', async (req, res) => {
    const old = await get("SELECT value FROM settings WHERE key = 'hero'");
    const prev = old ? JSON.parse(old.value) : {};
    const hero = { image: req.body.removeImage ? '' : (await savePhoto(req.file)) || prev.image || '' };
    await run("INSERT INTO settings (key, value) VALUES ('hero', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", JSON.stringify(hero));
    flash(req, 'ok', 'Header background saved.');
    res.redirect('/admin/homepage');
  }));
  app.post('/admin/homepage', withUpload('image', async (req, res) => {
    const b = req.body;
    const old = await get("SELECT value FROM settings WHERE key = 'promo'");
    const prev = old ? JSON.parse(old.value) : {};
    const href = String(b.buttonHref || '').trim();
    const promo = {
      enabled: !!b.enabled,
      heading: String(b.heading || '').trim().slice(0, 120),
      body: String(b.body || '').trim().slice(0, 400),
      buttonLabel: String(b.buttonLabel || '').trim().slice(0, 40),
      buttonHref: /^(\/(?!\/)|https:\/\/)/.test(href) ? href.slice(0, 300) : '/recipes',
      image: b.removeImage ? '' : (await savePhoto(req.file)) || prev.image || '',
    };
    await run("INSERT INTO settings (key, value) VALUES ('promo', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", JSON.stringify(promo));
    flash(req, 'ok', 'Homepage promo saved.');
    res.redirect('/admin/homepage');
  }));

  // ---------- recipes ----------
  app.get('/admin/recipes', async (req, res) => {
    const status = RECIPE_STATUSES.includes(req.query.status) ? req.query.status : '';
    const q = String(req.query.q || '').trim().slice(0, 80);
    const where = [], params = [];
    if (status) { where.push('r.status = ?'); params.push(status); }
    if (q) { where.push('r.title ILIKE ?'); params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = (await get(`SELECT COUNT(*)::int AS n FROM recipes r ${w}`, ...params)).n;
    const page = Math.min(pageOf(req), Math.max(1, Math.ceil(total / PAGE_SIZE)));
    const recipes = (await all(`SELECT r.*, u.username AS author FROM recipes r LEFT JOIN users u ON u.id = r.author_id ${w}
      ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, r.updated_at DESC LIMIT ? OFFSET ?`,
      ...params, PAGE_SIZE, (page - 1) * PAGE_SIZE)).map(hydrateRecipe);
    const split = await get("SELECT COUNT(*) FILTER (WHERE premium = 1)::int AS premium, COUNT(*) FILTER (WHERE premium = 0)::int AS free FROM recipes WHERE status = 'published'");
    view(res, 'recipes', { section: 'Recipes', recipes, total, page, pages: Math.ceil(total / PAGE_SIZE), status, q, split });
  });

  app.post('/admin/recipes/bulk', async (req, res) => {
    const ids = intIds(req.body.ids);
    const action = String(req.body.action || '');
    if (!ids.length) { flash(req, 'err', 'Select at least one recipe.'); return res.redirect('/admin/recipes'); }
    const list = ids.map(() => '?').join(',');
    let msg = '';
    if (action.startsWith('status:') && RECIPE_STATUSES.includes(action.slice(7))) {
      await run(`UPDATE recipes SET status = ?, updated_at = now() WHERE id IN (${list})`, action.slice(7), ...ids);
      msg = `Set ${ids.length} to ${action.slice(7)}.`;
    } else if (action === 'premium' || action === 'free') {
      await run(`UPDATE recipes SET premium = ?, updated_at = now() WHERE id IN (${list})`, action === 'premium' ? 1 : 0, ...ids);
      msg = `Made ${ids.length} ${action === 'premium' ? 'members-only' : 'free'}.`;
    } else if (action === 'clone') {
      for (const id of ids) await cloneRecipe(id);
      msg = `Cloned ${ids.length} as drafts.`;
    } else if (action === 'delete') {
      if (req.user.role !== 'admin') { flash(req, 'err', 'Only admins can delete.'); return res.redirect('/admin/recipes'); }
      await run(`DELETE FROM recipes WHERE id IN (${list})`, ...ids);
      msg = `Deleted ${ids.length}.`;
    } else { flash(req, 'err', 'Pick an action.'); return res.redirect('/admin/recipes'); }
    flash(req, 'ok', msg);
    res.redirect(String(req.body.back || '').startsWith('/admin/') ? req.body.back : '/admin/recipes');
  });

  async function cloneRecipe(id) {
    const r = await get('SELECT * FROM recipes WHERE id = ?', id);
    if (!r) return;
    const slug = await uniqueSlug(r.slug.replace(/-copy(-\d+)?$/, '') + '-copy');
    await run(`INSERT INTO recipes (slug, title, description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
      ingredients, steps, equipment, gallery, notes, adapted_from, adapted_url, cuisine, image, premium, status, author_id)
      SELECT ?, title || ' (copy)', description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
      ingredients, steps, equipment, gallery, notes, adapted_from, adapted_url, cuisine, image, premium, 'draft', author_id FROM recipes WHERE id = ?`, slug, id);
  }

  // The recipe editor is the same form members use (with editor settings for staff).
  app.get('/admin/recipes/:id/edit', async (req, res) => {
    const r = await get('SELECT slug FROM recipes WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!r) return notFound(res);
    res.redirect(`/recipes/${r.slug}/edit`);
  });
  function intersectCats(v) { return (Array.isArray(v) ? v : v ? [v] : []).filter(c => CATEGORY_NAME[c]).slice(0, 5); }

  // ---------- review queue ----------
  app.get('/admin/review', async (req, res) => {
    const pending = (await all(`SELECT r.*, u.username AS author FROM recipes r LEFT JOIN users u ON u.id = r.author_id
      WHERE r.status = 'pending' ORDER BY r.created_at`)).map(hydrateRecipe);
    view(res, 'review', { section: 'Review queue', pending });
  });
  app.post('/admin/review/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const action = req.body.action;
    if (action === 'approve') await run("UPDATE recipes SET status = 'published', created_at = now(), updated_at = now() WHERE id = ?", id);
    else if (action === 'approve-premium') await run("UPDATE recipes SET status = 'published', premium = 1, created_at = now(), updated_at = now() WHERE id = ?", id);
    else if (action === 'reject') await run("UPDATE recipes SET status = 'rejected', updated_at = now() WHERE id = ?", id);
    flash(req, 'ok', action === 'reject' ? 'Recipe rejected.' : 'Recipe published.');
    res.redirect('/admin/review');
  });

  // ---------- recipe categories ----------
  app.get('/admin/categories', async (req, res) => {
    const cats = await all(`SELECT c.*, (SELECT COUNT(*)::int FROM recipes r WHERE r.category = c.slug
      OR (',' || r.extra_categories || ',') LIKE '%,' || c.slug || ',%') AS n FROM categories c ORDER BY sort, name`);
    view(res, 'categories', { section: 'Recipe categories', cats, kind: 'recipe', base: '/admin/categories' });
  });
  app.get('/admin/blog-categories', async (req, res) => {
    const cats = await all(`SELECT c.*, (SELECT COUNT(*)::int FROM posts p WHERE p.category = c.slug) AS n FROM blog_categories c ORDER BY sort, name`);
    view(res, 'categories', { section: 'Blog categories', cats, kind: 'blog', base: '/admin/blog-categories' });
  });
  for (const [base, table, usage] of [
    ['/admin/categories', 'categories', "SELECT COUNT(*)::int AS n FROM recipes WHERE category = ? OR (',' || extra_categories || ',') LIKE ?"],
    ['/admin/blog-categories', 'blog_categories', 'SELECT COUNT(*)::int AS n FROM posts WHERE category = ?'],
  ]) {
    app.post(base, async (req, res) => {
      const name = String(req.body.name || '').trim().slice(0, 60);
      if (!name) { flash(req, 'err', 'Give the category a name.'); return res.redirect(base); }
      let slug = slugify(name), i = 2;
      while (await get(`SELECT 1 FROM ${table} WHERE slug = ?`, slug)) slug = `${slugify(name)}-${i++}`;
      await run(`INSERT INTO ${table} (slug, name, sort) VALUES (?, ?, ?)`, slug, name, parseInt(req.body.sort, 10) || 0);
      await loadCategories(true);
      flash(req, 'ok', `Added “${name}”.`);
      res.redirect(base);
    });
    app.post(`${base}/:slug`, async (req, res) => {
      const slug = String(req.params.slug);
      if (req.body.action === 'delete') {
        const n = (table === 'categories' ? await get(usage, slug, `%,${slug},%`) : await get(usage, slug)).n;
        if (n) { flash(req, 'err', `That category is used by ${n} item${n === 1 ? '' : 's'}. Move them first.`); return res.redirect(base); }
        await run(`DELETE FROM ${table} WHERE slug = ?`, slug);
        flash(req, 'ok', 'Category deleted.');
      } else {
        const name = String(req.body.name || '').trim().slice(0, 60);
        if (name) await run(`UPDATE ${table} SET name = ?, sort = ? WHERE slug = ?`, name, parseInt(req.body.sort, 10) || 0, slug);
        flash(req, 'ok', 'Category saved.');
      }
      await loadCategories(true);
      res.redirect(base);
    });
  }

  // ---------- tags ----------
  async function allTagCounts() {
    const counts = new Map();
    for (const r of await all('SELECT tags FROM recipes')) splitList(r.tags).forEach(t => counts.set(t, (counts.get(t) || 0) + 1));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }
  app.get('/admin/tags', async (req, res) => view(res, 'tags', { section: 'Tags', tags: await allTagCounts() }));
  app.post('/admin/tags', async (req, res) => {
    const from = String(req.body.tag || '').trim().toLowerCase();
    const to = req.body.action === 'delete' ? '' : String(req.body.to || '').trim().toLowerCase().slice(0, 30);
    if (!from || (req.body.action !== 'delete' && !to)) { flash(req, 'err', 'Enter the new tag name.'); return res.redirect('/admin/tags'); }
    const rows = await all("SELECT id, tags FROM recipes WHERE (',' || replace(tags, ', ', ',') || ',') LIKE ?", `%,${from},%`);
    for (const r of rows) {
      const next = [...new Set(splitList(r.tags).map(t => (t === from ? to : t)).filter(Boolean))].join(', ');
      await run('UPDATE recipes SET tags = ? WHERE id = ?', next, r.id);
    }
    flash(req, 'ok', to ? `Renamed “${from}” to “${to}” on ${rows.length} recipe${rows.length === 1 ? '' : 's'}.` : `Removed “${from}” from ${rows.length} recipe${rows.length === 1 ? '' : 's'}.`);
    res.redirect('/admin/tags');
  });

  // ---------- blog posts ----------
  // ---------- blog posts (works like the Totally Gone Bananas admin) ----------
  const POSTS_PAGE = 10;
  const ET = 'America/New_York';
  // offset in minutes of US Eastern time at a given instant (e.g. -300 or -240)
  function etOffsetMin(date) {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: ET, timeZoneName: 'shortOffset' }).formatToParts(date).find(x => x.type === 'timeZoneName').value;
    const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name);
    return m ? parseInt(m[1], 10) * 60 + (m[2] ? Math.sign(parseInt(m[1], 10)) * parseInt(m[2], 10) : 0) : -300;
  }
  // "2026-12-14T09:30" in Eastern time -> Date
  function easternLocalToDate(v) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v || ''))) return null;
    const asUtc = Date.parse(v + ':00Z');
    const guess = new Date(asUtc - etOffsetMin(new Date(asUtc)) * 60000);
    return new Date(asUtc - etOffsetMin(guess) * 60000);
  }
  // Date -> "2026-12-14T09:30" in Eastern time
  function toEasternLocal(d) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ET, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(d)).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  const normTag = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
  const TAG_OK = /^[a-z0-9][a-z0-9 \-]*$/;

  async function postTagChoices(post) {
    const set = new Set();
    for (const r of await all('SELECT tags FROM recipes')) splitList(r.tags).forEach(t => set.add(normTag(t)));
    for (const r of await all("SELECT tags FROM posts WHERE tags <> ''")) splitList(r.tags).forEach(t => set.add(normTag(t)));
    splitList(post && post.tags).forEach(t => set.add(normTag(t)));
    set.delete('');
    return [...set].sort();
  }
  async function postFormView(res, post, errors, back) {
    await loadCategories(true);
    const selectedCats = [...new Set([post.category, ...splitList(post.categories)].filter(Boolean))];
    const faves = back === '/admin/our-faves' || selectedCats.includes('our-faves');
    view(res, 'post-form', {
      section: faves ? 'Our Faves' : 'Blog', post, errors: errors || [], back: faves ? '/admin/our-faves' : '/admin/posts', faves,
      selectedCats, tagChoices: await postTagChoices(post), selectedTags: splitList(post.tags).map(normTag),
      bodyHtml: h.renderPostBody(post.body || ''),
      publishedLocal: toEasternLocal(post.created_at || new Date()),
      // uploads live in /photos/ or Vercel Blob; anything else was pasted as a URL
      coverIsUrl: !!post.cover && !post.cover.startsWith('/photos/') && !/\.blob\.vercel-storage\.com\//i.test(post.cover)
    });
  }

  // Our Faves are blog posts in the "Our Faves" blog category (works like Totally Gone Bananas' /admin/our-faves)
  const FAVES_CATEGORY = 'our-faves';
  const FAVES_WHERE = `(category = '${FAVES_CATEGORY}' OR (',' || categories || ',') LIKE '%,${FAVES_CATEGORY},%')`;
  const LISTS = ['/admin/posts', '/admin/our-faves'];
  // which post list to go back to: an explicit form field, else the page the request came from
  const listFor = req => {
    const b = String((req.body && req.body.back) || '');
    if (LISTS.includes(b)) return b;
    return /\/admin\/our-faves/.test(req.get('referer') || '') ? '/admin/our-faves' : '/admin/posts';
  };
  const fromFaves = list => (list === '/admin/our-faves' ? '?from=faves' : '');

  async function postList(req, res, where, locals) {
    const w = where ? `WHERE ${where}` : '';
    const total = (await get(`SELECT COUNT(*)::int AS n FROM posts ${w}`)).n;
    const pages = Math.max(1, Math.ceil(total / POSTS_PAGE));
    const page = Math.min(pageOf(req), pages);
    const posts = await all(`SELECT * FROM posts ${w} ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, created_at DESC LIMIT ? OFFSET ?`,
      POSTS_PAGE, (page - 1) * POSTS_PAGE);
    const now = Date.now();
    posts.forEach(p => {
      p.scheduled = p.status === 'published' && new Date(p.created_at).getTime() > now;
      p.detail = p.status === 'published' ? `${p.scheduled ? 'scheduled' : 'published'} ${fmtDate(p.created_at)}` : `updated ${fmtDate(p.updated_at)}`;
    });
    view(res, 'posts', { posts, total, page, pages, ...locals });
  }

  // the Blog list leaves out Our Faves posts; they're managed under Our Faves
  app.get('/admin/posts', (req, res) => postList(req, res, `NOT ${FAVES_WHERE}`, {
    section: 'Blog', listBase: '/admin/posts', heading: 'Blog posts',
    intro: 'Write updates, stories and tips. Published posts appear on /blog. Posts in the Our Faves category are listed under Our Faves instead.',
    newHref: '/admin/posts/new', newLabel: 'New post', emptyText: 'No posts yet.', emptyCta: 'Write the first one'
  }));
  app.get('/admin/our-faves', (req, res) => postList(req, res, FAVES_WHERE, {
    section: 'Our Faves', listBase: '/admin/our-faves', heading: 'Our Faves',
    intro: 'Hand-picked favorites that appear on /our-faves.',
    newHref: '/admin/our-faves/new', newLabel: 'New fave', emptyText: 'No favorites yet.', emptyCta: 'Add the first one'
  }));
  const fmtDate = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: ET });

  app.get('/admin/posts/new', (req, res) => postFormView(res, { status: 'draft', category: '', categories: '', tags: '' }));
  // new fave: a blog post with the Our Faves category already ticked
  app.get('/admin/our-faves/new', (req, res) => postFormView(res, { status: 'draft', category: FAVES_CATEGORY, categories: FAVES_CATEGORY, tags: '' }, null, '/admin/our-faves'));
  app.get('/admin/posts/:id/edit', async (req, res) => {
    const post = await get('SELECT * FROM posts WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!post) return notFound(res);
    postFormView(res, post, null, req.query.from === 'faves' ? '/admin/our-faves' : null);
  });

  async function savePost(req, res, existing) {
    const b = req.body;
    const intent = b.intent === 'draft' ? 'draft' : 'publish';
    const errors = [];
    const title = String(b.title || '').trim().slice(0, 160);
    const bodyHtml = h.sanitizePostHtml(String(b.body || '').slice(0, 200000));
    const bodyText = h.htmlToText(bodyHtml);
    let excerpt = String(b.excerpt || '').trim().slice(0, 400);
    const seoTitle = String(b.seoTitle || '').trim().slice(0, 70);
    const metaDescription = String(b.metaDescription || '').trim().slice(0, 160);

    // categories: ticked existing ones + any typed new ones (created on save)
    await loadCategories(true);
    const cats = [];
    for (const c of [].concat(b.categories || [])) if (BLOG_CATEGORIES.some(x => x.slug === c) && !cats.includes(c)) cats.push(c);
    for (const name of [].concat(b.newCategories || []).concat(b.newCategory || []).map(n => String(n).trim().replace(/\s+/g, ' ')).filter(Boolean)) {
      if (name.length < 2 || name.length > 40) { errors.push('Category names need 2 to 40 characters.'); continue; }
      const slug = (slugify(name) || 'category').slice(0, 40);
      if (!BLOG_CATEGORIES.some(x => x.slug === slug)) await run('INSERT INTO blog_categories (slug, name, sort) VALUES (?, ?, 999) ON CONFLICT (slug) DO NOTHING', slug, name);
      if (!cats.includes(slug)) cats.push(slug);
    }
    await loadCategories(true);

    // tags: ticked + custom (comma separated)
    const tags = [];
    for (const raw of [].concat(b.tags || []).concat(String(b.customTags || '').split(','))) {
      const t = normTag(raw);
      if (!t) continue;
      if (!TAG_OK.test(t)) { errors.push(`“${t}”: tags can use letters, numbers, spaces or hyphens.`); continue; }
      if (!tags.includes(t)) tags.push(t);
    }

    // head JSON (optional): must parse
    let headJson = existing ? existing.head_json : '';
    if (b.removeHeadJson) headJson = '';
    const headText = String(b.headJsonText || '').trim();
    if (headText) {
      if (headText.length > 100000) errors.push('Keep the JSON file under 100 KB.');
      else { try { headJson = JSON.stringify(JSON.parse(headText)); } catch (e) { errors.push('That head JSON file isn’t valid JSON.'); } }
    }

    // publish date (Eastern time)
    const when = b.publishedAt ? easternLocalToDate(b.publishedAt) : new Date();
    if (!when) errors.push('Pick a valid publish date and time.');

    // cover: uploaded file, pasted URL, existing, or removed
    let cover = existing ? existing.cover : '';
    if (b.removeCover) cover = '';
    if (b.coverMode === 'url') {
      const url = String(b.coverUrl || '').trim();
      if (url && !/^(https?:\/\/|\/(?!\/))/i.test(url)) errors.push('Cover URL must start with https://, http:// or /');
      else cover = url;
    } else {
      const uploaded = await savePhoto(req.file);
      if (uploaded) cover = uploaded;
    }

    if (!title) errors.push('Give your post a title.');
    if (!bodyText && !/<(img|iframe|video)\b/i.test(bodyHtml)) errors.push('Write something in the body.');
    if (!excerpt && bodyText) excerpt = bodyText.length > 180 ? bodyText.slice(0, 177).replace(/\s+\S*$/, '') + '…' : bodyText;

    let slug = slugify(String(b.slug || '').trim() || title).slice(0, 80);
    const draft = {
      ...(existing || {}), title, excerpt, body: bodyHtml, seo_title: seoTitle, meta_description: metaDescription,
      category: cats[0] || '', categories: cats.join(','), tags: tags.join(','), head_json: headJson, cover, slug,
      created_at: when || (existing && existing.created_at) || new Date()
    };
    if (errors.length) return postFormView(res.status(400), { ...draft, slug: String(b.slug || '') }, [...new Set(errors)], listFor(req));

    if (!existing || slug !== existing.slug) {
      const clash = await get('SELECT id FROM posts WHERE slug = ?', slug);
      if (clash && (!existing || clash.id !== existing.id)) slug = await uniquePostSlug(slug);
    }
    const status = intent === 'publish' ? 'published' : 'draft';
    const vals = [slug, title, excerpt, bodyHtml, cats[0] || '', cats.join(','), tags.join(','), seoTitle, metaDescription, headJson, status, cover, when.toISOString()];
    let id;
    if (existing) {
      await run(`UPDATE posts SET slug = ?, title = ?, excerpt = ?, body = ?, category = ?, categories = ?, tags = ?, seo_title = ?, meta_description = ?,
        head_json = ?, status = ?, cover = ?, created_at = ?, updated_at = now() WHERE id = ?`, ...vals, existing.id);
      id = existing.id;
    } else {
      id = (await get(`INSERT INTO posts (slug, title, excerpt, body, category, categories, tags, seo_title, meta_description, head_json, status, cover, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...vals)).id;
    }
    if (status === 'published') {
      flash(req, 'ok', when > new Date() ? `Scheduled. It goes live ${fmtDate(when)}.` : (existing && existing.status === 'published' ? 'Post updated.' : 'Post published.'));
      return res.redirect(`/blog/${slug}`);
    }
    flash(req, 'ok', 'Draft saved.');
    res.redirect(cats.includes(FAVES_CATEGORY) ? '/admin/our-faves' : '/admin/posts');
  }
  async function uniquePostSlug(base) {
    let slug = base, i = 2;
    while (await get('SELECT 1 FROM posts WHERE slug = ?', slug)) slug = `${base}-${i++}`;
    return slug;
  }
  async function clonePost(id) {
    const p = await get('SELECT * FROM posts WHERE id = ?', id);
    if (!p) return null;
    const row = await get(`INSERT INTO posts (slug, title, excerpt, body, category, categories, tags, seo_title, meta_description, head_json, cover, status)
      SELECT ?, title || ' (copy)', excerpt, body, category, categories, tags, seo_title, meta_description, head_json, cover, 'draft' FROM posts WHERE id = ? RETURNING id`,
      await uniquePostSlug(p.slug + '-copy'), id);
    return row && row.id;
  }
  const adminOnly = (req, res) => {
    if (req.user.role === 'admin') return true;
    flash(req, 'err', 'Only admins can clone or delete posts.');
    res.redirect(listFor(req));
    return false;
  };

  app.post('/admin/posts', withUpload('cover', (req, res) => savePost(req, res, null)));
  app.post('/admin/posts/bulk', async (req, res) => {
    const ids = intIds(req.body.ids);
    const action = String(req.body.action || '');
    const list = listFor(req);
    const ref = req.get('referer') || '';
    const back = ref.includes(list) ? ref : list; // keeps the page number
    if (!ids.length) { flash(req, 'err', 'Select at least one post.'); return res.redirect(back); }
    const marks = ids.map(() => '?').join(',');
    if (action === 'edit') {
      if (ids.length !== 1) { flash(req, 'err', 'Select exactly one post to edit.'); return res.redirect(back); }
      return res.redirect(`/admin/posts/${ids[0]}/edit${fromFaves(list)}`);
    }
    if (action.startsWith('status:') && POST_STATUSES.includes(action.slice(7))) {
      await run(`UPDATE posts SET status = ?, updated_at = now() WHERE id IN (${marks})`, action.slice(7), ...ids);
      flash(req, 'ok', `Set ${ids.length} post${ids.length === 1 ? '' : 's'} to ${action.slice(7)}.`);
      return res.redirect(back);
    }
    if (action === 'clone') {
      if (!adminOnly(req, res)) return;
      let last = null;
      for (const id of ids) last = await clonePost(id);
      if (ids.length === 1 && last) { flash(req, 'ok', 'Cloned as a draft.'); return res.redirect(`/admin/posts/${last}/edit${fromFaves(list)}`); }
      flash(req, 'ok', `Cloned ${ids.length} posts as drafts.`);
      return res.redirect(list);
    }
    if (action === 'delete') {
      if (!adminOnly(req, res)) return;
      await run(`DELETE FROM posts WHERE id IN (${marks})`, ...ids);
      flash(req, 'ok', `Deleted ${ids.length} post${ids.length === 1 ? '' : 's'}.`);
      return res.redirect(list);
    }
    flash(req, 'err', 'Pick an action.');
    res.redirect(back);
  });
  app.post('/admin/posts/:id/clone', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const id = await clonePost(parseInt(req.params.id, 10) || 0);
    if (!id) return notFound(res);
    flash(req, 'ok', 'Cloned as a draft.');
    res.redirect(`/admin/posts/${id}/edit${fromFaves(listFor(req))}`);
  });
  app.post('/admin/posts/:id/delete', async (req, res) => {
    if (!adminOnly(req, res)) return;
    await run('DELETE FROM posts WHERE id = ?', parseInt(req.params.id, 10) || 0);
    flash(req, 'ok', 'Post deleted.');
    res.redirect(listFor(req));
  });
  app.post('/admin/posts/:id', withUpload('cover', async (req, res) => {
    const post = await get('SELECT * FROM posts WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!post) return notFound(res);
    await savePost(req, res, post);
  }));

  // any other /admin/our-faves/... path goes to the Our Faves list
  app.get('/admin/our-faves/*splat', (req, res) => res.redirect('/admin/our-faves'));

  // ---------- ratings & tips (the site's comments) ----------
  app.get('/admin/tips', async (req, res) => {
    const tips = await all(`SELECT ra.*, u.username, r.title, r.slug FROM ratings ra JOIN users u ON u.id = ra.user_id
      JOIN recipes r ON r.id = ra.recipe_id ORDER BY ra.created_at DESC LIMIT 200`);
    view(res, 'tips', { section: 'Ratings & tips', tips });
  });
  app.post('/admin/tips/delete', async (req, res) => {
    const u = parseInt(req.body.user_id, 10) || 0, r = parseInt(req.body.recipe_id, 10) || 0;
    if (req.body.only === 'tip') await run("UPDATE ratings SET tip = '' WHERE user_id = ? AND recipe_id = ?", u, r);
    else await run('DELETE FROM ratings WHERE user_id = ? AND recipe_id = ?', u, r);
    flash(req, 'ok', req.body.only === 'tip' ? 'Tip removed; the rating stays.' : 'Rating deleted.');
    res.redirect('/admin/tips');
  });

  // ---------- analytics (Google Analytics 4) ----------
  const GA_PRESETS = [
    { id: '7d', label: 'Last 7 days', days: 7 },
    { id: '28d', label: 'Last 28 days', days: 28 },
    { id: '90d', label: 'Last 90 days', days: 90 },
    { id: '365d', label: 'Last 12 months', days: 365 },
  ];
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const isoDay = d => d.toISOString().slice(0, 10);
  function gaRange(q) {
    const today = isoDay(new Date());
    const start = typeof q.start === 'string' ? q.start : '';
    const end = typeof q.end === 'string' ? q.end : '';
    if (ISO_DATE.test(start) && ISO_DATE.test(end)) {
      const [s, e] = start <= end ? [start, end] : [end, start];
      return { start: s, end: e > today ? today : e, preset: null };
    }
    const preset = GA_PRESETS.find(p => p.id === q.range) || GA_PRESETS[1];
    const from = new Date();
    from.setUTCDate(from.getUTCDate() - (preset.days - 1));
    return { start: isoDay(from), end: today, preset: preset.id };
  }
  app.get('/admin/analytics', async (req, res) => {
    const range = gaRange(req.query);
    const configured = ga.gaConfig() !== null;
    let dashboard = null;
    let error = null;
    if (configured) {
      try { dashboard = await ga.fetchDashboard(range); } catch (e) { error = (e && e.message) || 'Could not load Google Analytics data'; }
    }
    view(res, 'analytics', { section: 'Analytics', range, presets: GA_PRESETS, today: isoDay(new Date()), configured, dashboard, error });
  });

  // ---------- newsletter ----------
  app.get('/admin/newsletter', async (req, res) => {
    const rows = await all('SELECT * FROM subscribers ORDER BY created_at DESC LIMIT 500');
    view(res, 'newsletter', { section: 'Newsletter', rows });
  });
  app.get('/admin/newsletter.csv', async (req, res) => {
    const rows = await all('SELECT email, source, created_at FROM subscribers ORDER BY created_at');
    res.type('text/csv').attachment('them-apples-subscribers.csv')
      .send('email,source,subscribed_at\n' + rows.map(r => `${r.email},${r.source},${new Date(r.created_at).toISOString()}`).join('\n'));
  });
  app.get('/admin/subscribers.csv', (req, res) => res.redirect('/admin/newsletter.csv'));
  app.post('/admin/newsletter/delete', async (req, res) => {
    await run('DELETE FROM subscribers WHERE email = ?', String(req.body.email || '').toLowerCase());
    flash(req, 'ok', 'Removed from the list.');
    res.redirect('/admin/newsletter');
  });

  // ---------- contact messages ----------
  app.get('/admin/messages', async (req, res) => {
    const messages = await all('SELECT * FROM messages ORDER BY (read_at IS NULL) DESC, created_at DESC LIMIT 200');
    view(res, 'messages', { section: 'Messages', messages });
  });
  app.post('/admin/messages/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    if (req.body.action === 'delete') await run('DELETE FROM messages WHERE id = ?', id);
    else if (req.body.action === 'unread') await run('UPDATE messages SET read_at = NULL WHERE id = ?', id);
    else await run('UPDATE messages SET read_at = now() WHERE id = ?', id);
    res.redirect('/admin/messages');
  });

  // ---------- blog comments: approve or deny before they appear ----------
  app.get('/admin/comments', async (req, res) => {
    const pending = await all(`SELECT c.*, p.title AS post_title, p.slug AS post_slug FROM post_comments c
      JOIN posts p ON p.id = c.post_id WHERE c.status = 'pending' ORDER BY c.created_at ASC LIMIT 200`);
    const recent = await all(`SELECT c.*, p.title AS post_title, p.slug AS post_slug FROM post_comments c
      JOIN posts p ON p.id = c.post_id WHERE c.status <> 'pending' ORDER BY c.reviewed_at DESC NULLS LAST LIMIT 30`);
    view(res, 'comments', { section: 'Comments', pending, recent });
  });
  app.post('/admin/comments/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const a = req.body.action;
    if (a === 'delete') await run('DELETE FROM post_comments WHERE id = ?', id);
    else if (a === 'approve' || a === 'deny') {
      await run('UPDATE post_comments SET status = ?, reviewed_at = now() WHERE id = ?', a === 'approve' ? 'approved' : 'denied', id);
      flash(req, 'ok', a === 'approve' ? 'Comment approved. It’s live on the post.' : 'Comment denied.');
    }
    res.redirect('/admin/comments');
  });

  // ---------- users & roles (admins only) ----------
  app.get('/admin/users', requireAdminRole, async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const users = q
      ? await all('SELECT id, email, username, role, created_at FROM users WHERE username ILIKE ? OR email ILIKE ? ORDER BY created_at DESC LIMIT 200', `%${q}%`, `%${q}%`)
      : await all('SELECT id, email, username, role, created_at FROM users ORDER BY created_at DESC LIMIT 200');
    view(res, 'users', { section: 'Users', users, q });
  });
  app.post('/admin/users/:id', requireAdminRole, async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    if (id === req.user.id) { flash(req, 'err', 'You can’t change your own role.'); return res.redirect('/admin/users'); }
    if (req.body.action === 'delete') {
      await run('DELETE FROM users WHERE id = ?', id);
      flash(req, 'ok', 'Member removed.');
    } else {
      const role = ['member', 'editor', 'admin'].includes(req.body.role) ? req.body.role : 'member';
      await run('UPDATE users SET role = ?, is_admin = ? WHERE id = ?', role, role === 'admin' ? 1 : 0, id);
      flash(req, 'ok', 'Role updated.');
    }
    res.redirect('/admin/users');
  });
};
