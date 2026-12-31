// Admin back office: /admin/*
// Editors and admins ("staff") manage content; only admins manage user roles.
const { all, get, run, loadCategories, CATEGORIES, CATEGORY_NAME, BLOG_CATEGORIES, hydrateRecipe, splitList } = require('./db');
const ga = require('./ga');
const ui = require('./admin-ui');
const { LISTS, PER_PAGE, PAGE_SIZES, parseList, sortParams, listHref, isFiltered, contains } = require('./admin-list');

const RECIPE_STATUSES = ['published', 'draft', 'pending', 'rejected'];
const POST_STATUSES = ['published', 'draft'];

module.exports = function mountAdmin(app, h) {
  const { flash, slugify, uniqueSlug, savePhoto, upload, csrfOk } = h;
  // staff get the admin's own "not found" page; everyone else gets the site's
  const notFound = res => (res.req.user && res.req.user.isStaff ? view(res.status(404), 'not-found', { section: 'Not found' }) : h.notFound(res));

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

  // Shared by every admin page: the sidebar's waiting counts and how the sidebar was left.
  app.use('/admin', async (req, res, next) => {
    res.locals.counts = await get(`SELECT
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'pending') AS pending,
      (SELECT COUNT(*)::int FROM messages WHERE read_at IS NULL) AS unread,
      (SELECT COUNT(*)::int FROM post_comments WHERE status = 'pending') AS comments`);
    res.locals.ui = ui;
    res.locals.isAdminRole = req.user.role === 'admin';
    res.locals.navPath = res.locals.adminPath = req.originalUrl.split('?')[0];
    res.locals.navCollapsed = /(?:^|;\s*)apples_admin_nav=collapsed/.test(req.headers.cookie || '');
    next();
  });

  const view = (res, name, locals) => res.render(`admin/${name}`, locals);
  const intIds = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => parseInt(x, 10)).filter(Number.isInteger).slice(0, 5000);
  // Forms send back the list address they came from, so filters and the page number survive an action.
  const backTo = (req, fallback) => { const b = String((req.body && req.body.back) || ''); return b === fallback || b.startsWith(fallback + '?') ? b : fallback; };
  // A row's own menu sends one=action|id; the bulk bar sends action plus the ticked ids.
  function chosen(req) {
    const one = /^([a-z:]+)\|(\d{1,9})$/.exec(String(req.body.one || ''));
    return one ? { action: one[1], ids: [Number(one[2])] } : { action: String(req.body.action || ''), ids: intIds(req.body.ids) };
  }
  const named = (rows, noun) => (rows.length === 1 ? `“${rows[0].title}”` : ui.plural(rows.length, noun));

  // One page of a list. `from` and `where` are SQL written in this file; user input only travels in `params`.
  async function loadList(def, req, { select, from, where = [], params = [], order }) {
    const p = parseList(def, req.query);
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await get(`SELECT COUNT(*)::int AS n FROM ${from} ${w}`, ...params)).n;
    const size = p.perPage === 'all' ? Math.max(1, total) : p.perPage;
    const pages = Math.max(1, Math.ceil(total / size));
    p.page = Math.min(p.page, pages);
    const rows = await all(`SELECT ${select} FROM ${from} ${w} ORDER BY ${order || `${def.sorts[p.sort].col} ${p.dir === 'asc' ? 'ASC' : 'DESC'}`}, 1 LIMIT ? OFFSET ?`,
      ...params, size, (p.page - 1) * size);
    return {
      def, params: p, total, pages, page: p.page, rows, first: (p.page - 1) * size + 1, filtered: isFiltered(p), keep: sortParams(def, p),
      sizes: def.resizable ? ['', ...PAGE_SIZES].map(v => ({ value: v, label: `Show ${v || PER_PAGE}`, on: String(p.perPage) === (v || String(PER_PAGE)) })) : null,
      href: listHref(def, p, { page: p.page }), prevHref: listHref(def, p, { page: p.page - 1 }), nextHref: listHref(def, p, { page: p.page + 1 }),
      clearHref: listHref(def, p, { q: '', filters: {} }),
    };
  }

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
  // newest joins, saves and ratings
  const memberActivity = limit => all(`SELECT * FROM (
      SELECT 'joined' AS kind, u.username, NULL AS title, NULL AS slug, u.created_at AS at FROM users u
      UNION ALL SELECT 'saved', u.username, r.title, r.slug, f.created_at FROM favorites f JOIN users u ON u.id = f.user_id JOIN recipes r ON r.id = f.recipe_id
      UNION ALL SELECT 'rated', u.username, r.title, r.slug, ra.created_at FROM ratings ra JOIN users u ON u.id = ra.user_id JOIN recipes r ON r.id = ra.recipe_id
    ) x ORDER BY at DESC LIMIT ?`, limit);

  app.get('/admin', async (req, res) => {
    const { counts } = res.locals;
    const f = await get(`SELECT
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'published' AND premium = 0) AS free,
      (SELECT COUNT(*)::int FROM recipes WHERE status = 'published' AND premium = 1) AS premium,
      (SELECT COUNT(*)::int FROM users) AS members,
      (SELECT COUNT(*)::int FROM users WHERE created_at > now() - interval '7 days') AS "membersNew",
      (SELECT COUNT(*)::int FROM subscribers) AS newsletter,
      (SELECT COUNT(*)::int FROM subscribers WHERE created_at > now() - interval '7 days') AS "newsletterNew",
      (SELECT COUNT(*)::int FROM favorites WHERE created_at > now() - interval '7 days') AS saves,
      (SELECT COUNT(*)::int FROM ratings WHERE created_at > now() - interval '7 days') AS ratings,
      (SELECT COUNT(*)::int FROM recipes) AS "allRecipes",
      (SELECT COUNT(*)::int FROM posts p WHERE NOT ${FAVES_WHERE}) AS posts,
      (SELECT COUNT(*)::int FROM posts p WHERE ${FAVES_WHERE}) AS faves,
      (SELECT COUNT(*)::int FROM categories) AS categories,
      (SELECT COUNT(*)::int FROM blog_categories) AS "blogCategories"`);

    const tasks = [];
    if (counts.pending) {
      const top = await all("SELECT title FROM recipes WHERE status = 'pending' ORDER BY created_at LIMIT 2");
      const rest = counts.pending - top.length;
      tasks.push({ icon: 'inbox', title: `${ui.plural(counts.pending, 'recipe')} to review`, detail: top.map(r => r.title).join(', ') + (rest > 0 ? ` and ${rest} more` : ''), href: '/admin/review', action: 'Review recipes' });
    }
    if (counts.comments) {
      const c = await get("SELECT c.display_name, p.title FROM post_comments c JOIN posts p ON p.id = c.post_id WHERE c.status = 'pending' ORDER BY c.created_at LIMIT 1");
      tasks.push({ icon: 'chat', title: `${ui.plural(counts.comments, 'comment')} to approve`, detail: c ? `${counts.comments > 1 ? 'Oldest: ' : ''}${c.display_name} on “${c.title}”` : '', href: '/admin/comments', action: 'Review comments' });
    }
    if (counts.unread) {
      const m = await get('SELECT name FROM messages WHERE read_at IS NULL ORDER BY created_at DESC LIMIT 1');
      tasks.push({ icon: 'letter', title: ui.plural(counts.unread, 'unread message'), detail: m ? `${counts.unread > 1 ? 'Newest from ' : 'From '}${m.name}` : '', href: '/admin/messages?state=unread', action: 'Read messages' });
    }
    const content = (await all(`SELECT * FROM (
        SELECT 'Recipe' AS type, id, slug, title, status, updated_at AS at, created_at FROM recipes
        UNION ALL SELECT CASE WHEN ${FAVES_WHERE} THEN 'Fave' ELSE 'Blog post' END, id, slug, title, status, updated_at, created_at FROM posts p
      ) x ORDER BY at DESC LIMIT 8`)).map(c => ({
      ...c, href: c.type === 'Recipe' ? `/recipes/${c.slug}/edit` : `/admin/posts/${c.id}/edit${c.type === 'Fave' ? '?from=faves' : ''}`,
      status: c.type !== 'Recipe' && isScheduled(c) ? 'scheduled' : c.status,
    }));
    const library = [
      [f.allRecipes, 'recipe', '/admin/recipes'], [f.posts, 'blog post', '/admin/posts'], [f.faves, 'fave', '/admin/our-faves'],
      [f.categories, 'recipe category', '/admin/categories', 'recipe categories'], [f.blogCategories, 'blog category', '/admin/blog-categories', 'blog categories'],
      [(await allTagCounts()).length, 'tag', '/admin/tags'],
    ];
    view(res, 'overview', { section: 'Overview', f, tasks, content, library, activity: await memberActivity(8) });
  });

  // ---------- members ----------
  app.get('/admin/members', async (req, res) => {
    const { q } = parseList(LISTS.members, req.query);
    const admin = res.locals.isAdminRole; // only admins see and search email addresses
    const list = await loadList(LISTS.members, req, {
      select: `u.id, u.username, u.role, u.created_at${admin ? ', u.email' : ''}`, from: 'users u',
      ...(q ? { where: [admin ? '(u.username ILIKE ? OR u.email ILIKE ?)' : 'u.username ILIKE ?'], params: admin ? [contains(q), contains(q)] : [contains(q)] } : {}),
    });
    const span = days => `created_at > now() - interval '${days} days'`;
    const e = {};
    for (const d of [7, 28]) {
      e[d] = await get(`SELECT
        (SELECT COUNT(DISTINCT user_id)::int FROM (SELECT user_id FROM favorites WHERE ${span(d)} UNION ALL SELECT user_id FROM ratings WHERE ${span(d)}) a) AS active,
        (SELECT COUNT(DISTINCT user_id)::int FROM favorites WHERE ${span(d)}) AS savers,
        (SELECT COUNT(DISTINCT user_id)::int FROM ratings WHERE ${span(d)}) AS raters,
        (SELECT COUNT(*)::int FROM favorites WHERE ${span(d)}) AS saves,
        (SELECT COUNT(*)::int FROM ratings WHERE ${span(d)}) AS ratings,
        (SELECT COUNT(*)::int FROM users WHERE ${span(d)}) AS joined,
        (SELECT COUNT(*)::int FROM subscribers WHERE ${span(d)}) AS newsletter`);
    }
    const engagement = [['Active members', 'active'], ['Members who saved a recipe', 'savers'], ['Members who rated a recipe', 'raters'], ['Recipe saves', 'saves'],
      ['Ratings', 'ratings'], ['New members', 'joined'], ['Newsletter signups', 'newsletter']].map(([label, k]) => [label, e[7][k], e[28][k]]);
    view(res, 'members', { section: 'Members', list, engagement, activity: await memberActivity(12) });
  });
  // Editors and admins must be changed to member first, so nobody loses a staff account by accident.
  app.post('/admin/members/remove', requireAdminRole, async (req, res) => {
    const { ids } = chosen(req);
    const back = backTo(req, '/admin/members');
    if (!ids.length) { flash(req, 'err', 'Select at least one member.'); return res.redirect(back); }
    const gone = await run(`DELETE FROM users WHERE role = 'member' AND id <> ? AND id IN (${ids.map(() => '?').join(',')}) RETURNING username`, req.user.id, ...ids);
    if (gone.length < ids.length) flash(req, 'err', `Removed ${gone.length} of ${ids.length}. Editors and admins have to be changed to member first.`);
    else flash(req, 'ok', `Removed ${gone.length === 1 ? gone[0].username : ui.plural(gone.length, 'member')}.`);
    res.redirect(back);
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
    const { q, filters } = parseList(LISTS.recipes, req.query);
    const where = [], params = [];
    if (filters.status) { where.push('r.status = ?'); params.push(filters.status); }
    if (filters.plan) { where.push('r.premium = ?'); params.push(filters.plan === 'members' ? 1 : 0); }
    if (q) { where.push('r.title ILIKE ?'); params.push(contains(q)); }
    const list = await loadList(LISTS.recipes, req, { select: 'r.id, r.slug, r.title, r.status, r.premium, r.image, r.updated_at', from: 'recipes r', where, params });
    view(res, 'recipes', { section: 'Recipes', list });
  });

  app.post('/admin/recipes/bulk', async (req, res) => {
    const { action, ids } = chosen(req);
    const back = backTo(req, '/admin/recipes');
    const done = (type, text) => { flash(req, type, text); res.redirect(back); };
    if (!ids.length) return done('err', 'Select at least one recipe.');
    const marks = ids.map(() => '?').join(',');
    if (action.startsWith('status:') && RECIPE_STATUSES.includes(action.slice(7))) {
      const rows = await run(`UPDATE recipes SET status = ?, updated_at = now() WHERE id IN (${marks}) RETURNING title`, action.slice(7), ...ids);
      return done('ok', `${named(rows, 'recipe')} set to ${action.slice(7)}.`);
    }
    if (action === 'premium' || action === 'free') {
      const rows = await run(`UPDATE recipes SET premium = ?, updated_at = now() WHERE id IN (${marks}) RETURNING title`, action === 'premium' ? 1 : 0, ...ids);
      return done('ok', `${named(rows, 'recipe')} set to ${action === 'premium' ? 'members only' : 'free'}.`);
    }
    if (action === 'clone') {
      let slug = null;
      for (const id of ids) slug = (await cloneRecipe(id)) || slug;
      if (ids.length === 1 && slug) { flash(req, 'ok', 'Copied as a draft. You’re editing the copy.'); return res.redirect(`/recipes/${slug}/edit`); }
      return done('ok', `Copied ${ui.plural(ids.length, 'recipe')} as drafts.`);
    }
    if (action === 'delete') {
      if (req.user.role !== 'admin') return done('err', 'Only admins can delete.');
      const rows = await run(`DELETE FROM recipes WHERE id IN (${marks}) RETURNING title`, ...ids);
      return done('ok', `Deleted ${named(rows, 'recipe')}.`);
    }
    done('err', 'Pick an action.');
  });

  async function cloneRecipe(id) {
    const r = await get('SELECT * FROM recipes WHERE id = ?', id);
    if (!r) return;
    const slug = await uniqueSlug(r.slug.replace(/-copy(-\d+)?$/, '') + '-copy');
    await run(`INSERT INTO recipes (slug, title, description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
      ingredients, steps, equipment, gallery, notes, adapted_from, adapted_url, cuisine, image, premium, status, author_id)
      SELECT ?, title || ' (copy)', description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
      ingredients, steps, equipment, gallery, notes, adapted_from, adapted_url, cuisine, image, premium, 'draft', author_id FROM recipes WHERE id = ?`, slug, id);
    return slug;
  }

  // The recipe editor is the same form members use (with editor settings for staff).
  app.get('/admin/recipes/:id/edit', async (req, res) => {
    const r = await get('SELECT slug FROM recipes WHERE id = ?', parseInt(req.params.id, 10) || 0);
    if (!r) return notFound(res);
    res.redirect(`/recipes/${r.slug}/edit`);
  });

  // ---------- review queue ----------
  app.get('/admin/review', async (req, res) => {
    const pending = (await all(`SELECT r.*, u.username AS author FROM recipes r LEFT JOIN users u ON u.id = r.author_id
      WHERE r.status = 'pending' ORDER BY r.created_at`)).map(hydrateRecipe);
    view(res, 'review', { section: 'Review queue', pending });
  });
  app.post('/admin/review/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const sets = {
      approve: ["status = 'published', created_at = now()", t => `Published “${t}”.`],
      'approve-premium': ["status = 'published', premium = 1, created_at = now()", t => `Published “${t}” for members only.`],
      reject: ["status = 'rejected'", t => `Rejected “${t}”.`],
    }[req.body.action];
    // only a recipe that is still waiting: a second click, or another editor, can't undo a decision
    const [row] = sets ? await run(`UPDATE recipes SET ${sets[0]}, updated_at = now() WHERE id = ? AND status = 'pending' RETURNING title`, id) : [];
    if (row) flash(req, 'ok', sets[1](row.title)); else flash(req, 'err', 'That recipe is no longer waiting for review.');
    res.redirect('/admin/review');
  });

  // ---------- recipe categories ----------
  app.get('/admin/categories', async (req, res) => {
    const cats = await all(`SELECT c.*, (SELECT COUNT(*)::int FROM recipes r WHERE r.category = c.slug
      OR (',' || r.extra_categories || ',') LIKE '%,' || c.slug || ',%') AS n FROM categories c ORDER BY sort, name`);
    view(res, 'categories', { section: 'Recipe categories', cats, kind: 'recipe', base: '/admin/categories' });
  });
  app.get('/admin/blog-categories', async (req, res) => {
    const cats = await all(`SELECT c.*, (SELECT COUNT(*)::int FROM posts p WHERE p.category = c.slug
      OR (',' || p.categories || ',') LIKE '%,' || c.slug || ',%') AS n, c.slug = 'our-faves' AS fixed FROM blog_categories c ORDER BY sort, name`);
    view(res, 'categories', { section: 'Blog categories', cats, kind: 'blog', base: '/admin/blog-categories' });
  });
  for (const [base, table, usage] of [
    ['/admin/categories', 'categories', "SELECT COUNT(*)::int AS n FROM recipes WHERE category = ? OR (',' || extra_categories || ',') LIKE ?"],
    ['/admin/blog-categories', 'blog_categories', "SELECT COUNT(*)::int AS n FROM posts WHERE category = ? OR (',' || categories || ',') LIKE ?"],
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
        const n = (await get(usage, slug, `%,${slug},%`)).n;
        if (slug === 'our-faves' && table === 'blog_categories') { flash(req, 'err', 'The Our Faves page needs that category, so it can’t be deleted.'); return res.redirect(base); }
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

  // ---------- tags (shared by recipes and blog posts) ----------
  async function allTagCounts() {
    const tags = new Map();
    for (const kind of ['recipes', 'posts']) {
      for (const r of await all(`SELECT tags FROM ${kind} WHERE tags <> ''`)) {
        for (const t of new Set(splitList(r.tags).map(x => x.toLowerCase()))) {
          if (!tags.has(t)) tags.set(t, { name: t, recipes: 0, posts: 0 });
          tags.get(t)[kind]++;
        }
      }
    }
    return [...tags.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  app.get('/admin/tags', async (req, res) => view(res, 'tags', { section: 'Tags', tags: await allTagCounts() }));
  app.post('/admin/tags', async (req, res) => {
    const from = String(req.body.tag || '').trim().toLowerCase();
    const removing = req.body.action === 'delete';
    const to = removing ? '' : String(req.body.to || '').trim().toLowerCase().slice(0, 30);
    if (!from || (!removing && !to)) { flash(req, 'err', 'Enter the new tag name.'); return res.redirect('/admin/tags'); }
    if (!removing && !TAG_OK.test(to)) { flash(req, 'err', 'Tags can use letters, numbers, spaces or hyphens.'); return res.redirect('/admin/tags'); }
    let n = 0;
    for (const [kind, sep] of [['recipes', ', '], ['posts', ',']]) {
      for (const r of await all(`SELECT id, tags FROM ${kind} WHERE tags <> ''`)) {
        const had = splitList(r.tags);
        if (!had.some(t => t.toLowerCase() === from)) continue;
        await run(`UPDATE ${kind} SET tags = ? WHERE id = ?`, [...new Set(had.map(t => (t.toLowerCase() === from ? to : t)).filter(Boolean))].join(sep), r.id);
        n++;
      }
    }
    flash(req, 'ok', to ? `Renamed “${from}” to “${to}” in ${ui.plural(n, 'place')}.` : `Removed “${from}” from ${ui.plural(n, 'place')}.`);
    res.redirect('/admin/tags');
  });

  // ---------- blog posts (works like the Totally Gone Bananas admin) ----------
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
  async function postFormView(res, post, errors, back, savedSlug) {
    await loadCategories(true);
    const selectedCats = [...new Set([post.category, ...splitList(post.categories)].filter(Boolean))];
    const faves = back === '/admin/our-faves' || selectedCats.includes('our-faves');
    view(res, 'post-form', {
      ...(faves ? { navPath: '/admin/our-faves' } : {}), scheduled: isScheduled(post), savedSlug: savedSlug || post.slug,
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
  const FAVES_WHERE = `(p.category = '${FAVES_CATEGORY}' OR (',' || p.categories || ',') LIKE '%,${FAVES_CATEGORY},%')`;
  const isScheduled = p => p.status === 'published' && new Date(p.created_at).getTime() > Date.now();
  const POST_LISTS = ['/admin/posts', '/admin/our-faves'];
  // which post list to go back to: an explicit form field, else the page the request came from
  const listFor = req => {
    const b = String((req.body && req.body.back) || '').split('?')[0];
    if (POST_LISTS.includes(b)) return b;
    return /\/admin\/our-faves/.test(req.get('referer') || '') ? '/admin/our-faves' : '/admin/posts';
  };
  const fromFaves = list => (list === '/admin/our-faves' ? '?from=faves' : '');

  async function postList(req, res, def, only, locals) {
    const { q, filters } = parseList(def, req.query);
    const where = [only], params = [];
    if (filters.status) { where.push('p.status = ?'); params.push(filters.status); }
    if (q) { where.push('p.title ILIKE ?'); params.push(contains(q)); }
    const list = await loadList(def, req, { select: 'p.id, p.slug, p.title, p.status, p.cover, p.created_at, p.updated_at', from: 'posts p', where, params });
    list.rows.forEach(p => { p.scheduled = isScheduled(p); });
    view(res, 'posts', { list, ...locals });
  }

  // the Blog list leaves out Our Faves posts; they're managed under Our Faves
  app.get('/admin/posts', (req, res) => postList(req, res, LISTS.posts, `NOT ${FAVES_WHERE}`, {
    section: 'Blog', faves: false, intro: 'Stories, updates and tips on /blog. Posts in the Our Faves category are listed under Our Faves.',
    newHref: '/admin/posts/new', newLabel: 'New post', blank: ['pen', 'No posts yet', 'Write the first one and it will show up here.']
  }));
  app.get('/admin/our-faves', (req, res) => postList(req, res, LISTS.faves, FAVES_WHERE, {
    section: 'Our Faves', faves: true, intro: 'Hand-picked favorites that appear on /our-faves.',
    newHref: '/admin/our-faves/new', newLabel: 'New fave', blank: ['heart', 'No faves yet', 'Add the first one and it will show up here.']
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
    if (errors.length) return postFormView(res.status(400), { ...draft, slug: String(b.slug || '') }, [...new Set(errors)], listFor(req), existing && existing.slug);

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
    const { action, ids } = chosen(req);
    const list = listFor(req);
    const back = backTo(req, list);
    const done = (type, text) => { flash(req, type, text); res.redirect(back); };
    if (!ids.length) return done('err', 'Select at least one post.');
    const marks = ids.map(() => '?').join(',');
    if (action.startsWith('status:') && POST_STATUSES.includes(action.slice(7))) {
      const rows = await run(`UPDATE posts SET status = ?, updated_at = now() WHERE id IN (${marks}) RETURNING title`, action.slice(7), ...ids);
      return done('ok', `${named(rows, 'post')} set to ${action.slice(7)}.`);
    }
    if (action === 'clone') {
      if (!adminOnly(req, res)) return;
      let last = null;
      for (const id of ids) last = (await clonePost(id)) || last;
      if (ids.length === 1 && last) { flash(req, 'ok', 'Copied as a draft. You’re editing the copy.'); return res.redirect(`/admin/posts/${last}/edit${fromFaves(list)}`); }
      return done('ok', `Copied ${ui.plural(ids.length, 'post')} as drafts.`);
    }
    if (action === 'delete') {
      if (!adminOnly(req, res)) return;
      const rows = await run(`DELETE FROM posts WHERE id IN (${marks}) RETURNING title`, ...ids);
      return done('ok', `Deleted ${named(rows, 'post')}.`);
    }
    done('err', 'Pick an action.');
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
    const { q, filters } = parseList(LISTS.tips, req.query);
    const where = [], params = [];
    if (filters.tip) where.push("ra.tip <> ''");
    if (q) { where.push('(u.username ILIKE ? OR r.title ILIKE ? OR ra.tip ILIKE ?)'); params.push(contains(q), contains(q), contains(q)); }
    const list = await loadList(LISTS.tips, req, {
      select: 'ra.recipe_id, ra.user_id, ra.stars, ra.tip, ra.created_at, u.username, r.title, r.slug',
      from: 'ratings ra JOIN users u ON u.id = ra.user_id JOIN recipes r ON r.id = ra.recipe_id', where, params });
    view(res, 'tips', { section: 'Ratings & tips', list });
  });
  app.post('/admin/tips/delete', async (req, res) => {
    const u = parseInt(req.body.user_id, 10) || 0, r = parseInt(req.body.recipe_id, 10) || 0;
    if (req.body.only === 'tip') await run("UPDATE ratings SET tip = '' WHERE user_id = ? AND recipe_id = ?", u, r);
    else await run('DELETE FROM ratings WHERE user_id = ? AND recipe_id = ?', u, r);
    flash(req, 'ok', req.body.only === 'tip' ? 'Tip removed. The rating stays.' : 'Rating deleted.');
    res.redirect(backTo(req, '/admin/tips'));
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
  // Google leaves out days with no visits; put them back as zeros so the chart is spaced by real days.
  function everyDay(daily, { start, end }) {
    const first = Date.parse(start), days = Math.round((Date.parse(end) - first) / 864e5) + 1;
    if (!daily.length || !(days > 0 && days <= 1100)) return daily;
    const byDate = new Map(daily.map(d => [d.date, d]));
    return Array.from({ length: days }, (_, i) => {
      const date = isoDay(new Date(first + i * 864e5)).replace(/-/g, '');
      return byDate.get(date) || { date, pageViews: 0, activeUsers: 0 };
    });
  }
  app.get('/admin/analytics', async (req, res) => {
    const range = gaRange(req.query);
    const configured = ga.gaConfig() !== null;
    let dashboard = null;
    let error = null;
    if (configured) {
      try { dashboard = await ga.fetchDashboard(range); dashboard.daily = everyDay(dashboard.daily, range); } catch (e) { error = (e && e.message) || 'Could not load Google Analytics data'; }
    }
    view(res, 'analytics', { section: 'Analytics', reload: req.originalUrl, range, presets: GA_PRESETS, today: isoDay(new Date()), configured, dashboard, error });
  });

  // ---------- newsletter ----------
  app.get('/admin/newsletter', async (req, res) => {
    const { q } = parseList(LISTS.newsletter, req.query);
    const list = await loadList(LISTS.newsletter, req, { select: 's.email, s.source, s.created_at', from: 'subscribers s', ...(q ? { where: ['s.email ILIKE ?'], params: [contains(q)] } : {}) });
    view(res, 'newsletter', { section: 'Newsletter', list });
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
    res.redirect(backTo(req, '/admin/newsletter'));
  });

  // ---------- contact messages ----------
  app.get('/admin/messages', async (req, res) => {
    const { q, filters } = parseList(LISTS.messages, req.query);
    const where = [], params = [];
    if (filters.state) where.push(`m.read_at IS ${filters.state === 'unread' ? '' : 'NOT '}NULL`);
    if (q) { where.push('(m.name ILIKE ? OR m.email ILIKE ? OR m.body ILIKE ?)'); params.push(contains(q), contains(q), contains(q)); }
    const list = await loadList(LISTS.messages, req, { select: 'm.id, m.name, m.email, m.body, m.created_at, m.read_at', from: 'messages m', where, params, order: '(m.read_at IS NULL) DESC, m.created_at DESC' });
    view(res, 'messages', { section: 'Messages', list });
  });
  app.post('/admin/messages/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    if (req.body.action === 'delete') { await run('DELETE FROM messages WHERE id = ?', id); flash(req, 'ok', 'Message deleted.'); }
    else if (req.body.action === 'unread') await run('UPDATE messages SET read_at = NULL WHERE id = ?', id);
    else await run('UPDATE messages SET read_at = now() WHERE id = ?', id);
    res.redirect(backTo(req, '/admin/messages'));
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
    if (a === 'delete') { await run('DELETE FROM post_comments WHERE id = ?', id); flash(req, 'ok', 'Comment deleted.'); }
    else if (a === 'approve' || a === 'deny') {
      await run('UPDATE post_comments SET status = ?, reviewed_at = now() WHERE id = ?', a === 'approve' ? 'approved' : 'denied', id);
      flash(req, 'ok', a === 'approve' ? 'Comment approved. It’s live on the post.' : 'Comment denied.');
    }
    res.redirect('/admin/comments');
  });

  // ---------- users & roles (admins only) ----------
  app.get('/admin/users', requireAdminRole, async (req, res) => {
    const { q, filters } = parseList(LISTS.users, req.query);
    const where = [], params = [];
    if (filters.role) { where.push('u.role = ?'); params.push(filters.role); }
    if (q) { where.push('(u.username ILIKE ? OR u.email ILIKE ?)'); params.push(contains(q), contains(q)); }
    const list = await loadList(LISTS.users, req, { select: 'u.id, u.email, u.username, u.role, u.created_at', from: 'users u', where, params });
    view(res, 'users', { section: 'Users & roles', list });
  });
  app.post('/admin/users/:id', requireAdminRole, async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const back = backTo(req, '/admin/users');
    const { role } = req.body;
    if (id === req.user.id) { flash(req, 'err', 'You can’t change your own role.'); return res.redirect(back); }
    if (!['member', 'editor', 'admin'].includes(role)) { flash(req, 'err', 'Pick a role.'); return res.redirect(back); }
    const [u] = await run('UPDATE users SET role = ?, is_admin = ? WHERE id = ? RETURNING username', role, role === 'admin' ? 1 : 0, id);
    if (u) flash(req, 'ok', `${u.username} is now ${role === 'member' ? 'a' : 'an'} ${role}.`); else flash(req, 'err', 'That user no longer exists.');
    res.redirect(back);
  });

  // anything else under /admin
  app.get('/admin/*splat', (req, res) => notFound(res));
};
