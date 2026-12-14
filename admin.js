// Admin back office: /admin/*
// Editors and admins ("staff") manage content; only admins manage user roles.
const { all, get, run, loadCategories, CATEGORIES, CATEGORY_NAME, BLOG_CATEGORIES, hydrateRecipe, splitList } = require('./db');

const RECIPE_STATUSES = ['published', 'draft', 'pending', 'rejected'];
const POST_STATUSES = ['published', 'draft'];
const FAVE_KINDS = [['tool', 'Kitchen tools'], ['pantry', 'Pantry staples'], ['read', 'Worth bookmarking']];
const PAGE_SIZE = 20;

module.exports = function mountAdmin(app, h) {
  const { flash, slugify, uniqueSlug, savePhoto, parseGroups, notFound, upload, csrfOk, fmtQty } = h;

  // ---------- access ----------
  function requireStaff(req, res, next) {
    if (req.user && req.user.isStaff) return next();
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
      (SELECT COUNT(*)::int FROM posts) AS posts,
      (SELECT COUNT(*)::int FROM faves) AS faves,
      (SELECT COUNT(*)::int FROM categories) AS categories,
      (SELECT COUNT(*)::int FROM blog_categories) AS "blogCategories",
      (SELECT COUNT(*)::int FROM users) AS members,
      (SELECT COUNT(*)::int FROM subscribers) AS subscribers,
      (SELECT COUNT(*)::int FROM messages WHERE read_at IS NULL) AS unread,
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
    view(res, 'homepage', { section: 'Homepage', promo });
  });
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
      ingredients, steps, notes, adapted_from, image, premium, status, author_id)
      SELECT ?, title || ' (copy)', description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
      ingredients, steps, notes, adapted_from, image, premium, 'draft', author_id FROM recipes WHERE id = ?`, slug, id);
  }

  // groups -> textarea text (inverse of parseGroups)
  function groupsToText(groups, isIngredients) {
    return groups.map(g => {
      const lines = (isIngredients ? g.items : g.steps).map(it => isIngredients
        ? [fmtQty(it.qty), it.unit, it.name].filter(Boolean).join(' ')
        : it);
      return (g.group ? `## ${g.group}\n` : '') + lines.join('\n');
    }).join('\n');
  }

  app.get('/admin/recipes/:id/edit', async (req, res) => {
    const r = await get('SELECT * FROM recipes WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!r) return notFound(res);
    const x = hydrateRecipe(r);
    const form = { ...r, ingredients: groupsToText(x.ingredientGroups, true), steps: groupsToText(x.stepGroups, false) };
    res.render('recipe-new', { title: `Edit: ${r.title}`, form, error: null, edit: r, statuses: RECIPE_STATUSES });
  });

  app.post('/admin/recipes/:id', withUpload('photo', async (req, res) => {
    const r = await get('SELECT * FROM recipes WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!r) return notFound(res);
    const b = req.body;
    const fail = msg => res.status(400).render('recipe-new', { title: `Edit: ${r.title}`, form: { ...r, ...b }, error: msg, edit: r, statuses: RECIPE_STATUSES });
    const title = String(b.title || '').trim().slice(0, 120);
    const ingredients = parseGroups(b.ingredients, true);
    const steps = parseGroups(b.steps, false);
    if (title.length < 3) return fail('Give the recipe a name.');
    if (!CATEGORY_NAME[b.category]) return fail('Pick a category.');
    if (!ingredients.length || !steps.length) return fail('Add at least one ingredient and one step.');
    let slug = r.slug;
    const wanted = slugify(String(b.slug || '').trim() || title);
    if (wanted !== r.slug) slug = await uniqueSlug(wanted);
    const extra = intersectCats(b.extra_categories).filter(c => c !== b.category).join(',');
    const tags = String(b.tags || '').split(',').map(t => t.trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 15).join(', ');
    const int = (v, d, max) => Math.min(max, Math.max(0, parseInt(v, 10) || d));
    const image = b.removePhoto ? '' : (await savePhoto(req.file)) || r.image;
    await run(`UPDATE recipes SET slug = ?, title = ?, description = ?, category = ?, extra_categories = ?, tags = ?, best_apple = ?,
      difficulty = ?, serves = ?, prep_min = ?, cook_min = ?, ingredients = ?, steps = ?, notes = ?, adapted_from = ?, image = ?,
      premium = ?, status = ?, updated_at = now() WHERE id = ?`,
      slug, title, String(b.description || '').trim().slice(0, 400), b.category, extra, tags, String(b.best_apple || '').trim().slice(0, 80),
      Math.min(3, Math.max(1, parseInt(b.difficulty, 10) || 1)), int(b.serves, 4, 100) || 1, int(b.prep_min, 0, 1440), int(b.cook_min, 0, 1440),
      JSON.stringify(ingredients), JSON.stringify(steps), String(b.notes || '').trim().slice(0, 1000), String(b.adapted_from || '').trim().slice(0, 120),
      image, b.premium ? 1 : 0, RECIPE_STATUSES.includes(b.status) ? b.status : r.status, r.id);
    flash(req, 'ok', 'Recipe saved.');
    res.redirect(`/admin/recipes/${r.id}/edit`);
  }));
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
  app.get('/admin/posts', async (req, res) => {
    const total = (await get('SELECT COUNT(*)::int AS n FROM posts')).n;
    const page = Math.min(pageOf(req), Math.max(1, Math.ceil(total / PAGE_SIZE)));
    const posts = await all(`SELECT * FROM posts ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, created_at DESC LIMIT ? OFFSET ?`,
      PAGE_SIZE, (page - 1) * PAGE_SIZE);
    view(res, 'posts', { section: 'Blog', posts, total, page, pages: Math.ceil(total / PAGE_SIZE) });
  });
  app.get('/admin/posts/new', (req, res) => view(res, 'post-form', { section: 'Blog', post: { status: 'draft', category: '' }, error: null }));
  app.get('/admin/posts/:id/edit', async (req, res) => {
    const post = await get('SELECT * FROM posts WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!post) return notFound(res);
    view(res, 'post-form', { section: 'Blog', post, error: null });
  });
  async function savePost(req, res, existing) {
    const b = req.body;
    const title = String(b.title || '').trim().slice(0, 160);
    const data = {
      title, excerpt: String(b.excerpt || '').trim().slice(0, 400), body: String(b.body || '').slice(0, 50000),
      category: BLOG_CATEGORIES.some(c => c.slug === b.category) ? b.category : '',
      status: POST_STATUSES.includes(b.status) ? b.status : 'draft',
    };
    if (title.length < 3 || !data.body.trim()) return view(res.status(400), 'post-form', { section: 'Blog', post: { ...existing, ...data }, error: 'Add a title and some text.' });
    const cover = b.removeCover ? '' : (await savePhoto(req.file)) || (existing && existing.cover) || '';
    if (existing) {
      let slug = existing.slug;
      const wanted = slugify(String(b.slug || '').trim() || title);
      if (wanted !== slug) slug = await uniquePostSlug(wanted);
      const publishedNow = existing.status !== 'published' && data.status === 'published';
      await run(`UPDATE posts SET slug = ?, title = ?, excerpt = ?, body = ?, category = ?, status = ?, cover = ?, updated_at = now()
        ${publishedNow ? ', created_at = now()' : ''} WHERE id = ?`, slug, data.title, data.excerpt, data.body, data.category, data.status, cover, existing.id);
      flash(req, 'ok', 'Post saved.');
      return res.redirect(`/admin/posts/${existing.id}/edit`);
    }
    const slug = await uniquePostSlug(slugify(String(b.slug || '').trim() || title));
    const row = await get(`INSERT INTO posts (slug, title, excerpt, body, category, status, cover) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      slug, data.title, data.excerpt, data.body, data.category, data.status, cover);
    flash(req, 'ok', data.status === 'published' ? 'Post published.' : 'Draft saved.');
    res.redirect(`/admin/posts/${row.id}/edit`);
  }
  async function uniquePostSlug(base) {
    let slug = base, i = 2;
    while (await get('SELECT 1 FROM posts WHERE slug = ?', slug)) slug = `${base}-${i++}`;
    return slug;
  }
  app.post('/admin/posts', withUpload('cover', (req, res) => savePost(req, res, null)));
  app.post('/admin/posts/bulk', async (req, res) => {
    const ids = intIds(req.body.ids);
    const action = String(req.body.action || '');
    if (!ids.length) { flash(req, 'err', 'Select at least one post.'); return res.redirect('/admin/posts'); }
    const list = ids.map(() => '?').join(',');
    if (action.startsWith('status:') && POST_STATUSES.includes(action.slice(7))) {
      await run(`UPDATE posts SET status = ?, updated_at = now() WHERE id IN (${list})`, action.slice(7), ...ids);
    } else if (action === 'clone') {
      for (const id of ids) {
        const p = await get('SELECT slug FROM posts WHERE id = ?', id);
        if (p) await run(`INSERT INTO posts (slug, title, excerpt, body, category, cover, status)
          SELECT ?, title || ' (copy)', excerpt, body, category, cover, 'draft' FROM posts WHERE id = ?`, await uniquePostSlug(p.slug + '-copy'), id);
      }
    } else if (action === 'delete' && req.user.role === 'admin') {
      await run(`DELETE FROM posts WHERE id IN (${list})`, ...ids);
    } else { flash(req, 'err', action === 'delete' ? 'Only admins can delete.' : 'Pick an action.'); return res.redirect('/admin/posts'); }
    flash(req, 'ok', `Updated ${ids.length} post${ids.length === 1 ? '' : 's'}.`);
    res.redirect('/admin/posts');
  });
  app.post('/admin/posts/:id', withUpload('cover', async (req, res) => {
    const post = await get('SELECT * FROM posts WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!post) return notFound(res);
    await savePost(req, res, post);
  }));

  // ---------- our faves ----------
  app.get('/admin/our-faves', async (req, res) => {
    const faves = await all('SELECT * FROM faves ORDER BY kind, sort, id');
    view(res, 'faves', { section: 'Our Faves', faves, kinds: FAVE_KINDS });
  });
  app.get('/admin/our-faves/new', (req, res) => view(res, 'fave-form', { section: 'Our Faves', fave: { kind: 'tool', status: 'published', sort: 0 }, kinds: FAVE_KINDS, error: null }));
  app.get('/admin/our-faves/:id/edit', async (req, res) => {
    const fave = await get('SELECT * FROM faves WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!fave) return notFound(res);
    view(res, 'fave-form', { section: 'Our Faves', fave, kinds: FAVE_KINDS, error: null });
  });
  async function saveFave(req, res, id) {
    const b = req.body;
    const url = String(b.url || '').trim();
    const data = [
      FAVE_KINDS.some(k => k[0] === b.kind) ? b.kind : 'tool',
      String(b.title || '').trim().slice(0, 120),
      String(b.blurb || '').trim().slice(0, 600),
      /^https?:\/\//.test(url) ? url.slice(0, 500) : '',
      b.status === 'draft' ? 'draft' : 'published',
      parseInt(b.sort, 10) || 0,
    ];
    if (!data[1]) return view(res.status(400), 'fave-form', { section: 'Our Faves', fave: { id, kind: data[0], title: '', blurb: data[2], url: data[3], status: data[4], sort: data[5] }, kinds: FAVE_KINDS, error: 'Give it a title.' });
    try {
      if (id) await run('UPDATE faves SET kind = ?, title = ?, blurb = ?, url = ?, status = ?, sort = ? WHERE id = ?', ...data, id);
      else await run('INSERT INTO faves (kind, title, blurb, url, status, sort) VALUES (?, ?, ?, ?, ?, ?)', ...data);
    } catch (e) {
      if (e.code === '23505') return view(res.status(400), 'fave-form', { section: 'Our Faves', fave: { id, kind: data[0], title: data[1], blurb: data[2], url: data[3], status: data[4], sort: data[5] }, kinds: FAVE_KINDS, error: 'There’s already a fave with that title.' });
      throw e;
    }
    flash(req, 'ok', 'Fave saved.');
    res.redirect('/admin/our-faves');
  }
  app.post('/admin/our-faves', (req, res) => saveFave(req, res, null));
  app.post('/admin/our-faves/bulk', async (req, res) => {
    const ids = intIds(req.body.ids);
    const list = ids.map(() => '?').join(',');
    const action = String(req.body.action || '');
    if (!ids.length) flash(req, 'err', 'Select at least one fave.');
    else if (action === 'status:published' || action === 'status:draft') { await run(`UPDATE faves SET status = ? WHERE id IN (${list})`, action.slice(7), ...ids); flash(req, 'ok', 'Updated.'); }
    else if (action === 'delete' && req.user.role === 'admin') { await run(`DELETE FROM faves WHERE id IN (${list})`, ...ids); flash(req, 'ok', 'Deleted.'); }
    else flash(req, 'err', action === 'delete' ? 'Only admins can delete.' : 'Pick an action.');
    res.redirect('/admin/our-faves');
  });
  app.post('/admin/our-faves/:id', (req, res) => saveFave(req, res, parseInt(req.params.id, 10) || 0));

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
