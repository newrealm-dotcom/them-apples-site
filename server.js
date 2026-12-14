const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { ready, all, get, run, loadCategories, CATEGORIES, CATEGORY_NAME, BLOG_CATEGORIES, hydrateRecipe, searchRecipes, allTags } = require('./db');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
const SITE_URL = process.env.SITE_URL
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${PORT}`);
// Vercel Blob: newer store connections use BLOB_STORE_ID + automatic OIDC; older ones use a static token.
const HAS_BLOB = !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const LOCAL_UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'data', 'uploads');

// Settings check: in production, report what's missing instead of crashing on startup.
const MISSING = PROD ? [
  !process.env.SESSION_SECRET && 'SESSION_SECRET',
  !(process.env.DATABASE_URL || process.env.POSTGRES_URL) && 'DATABASE_URL (connect a Neon Postgres database in the Storage tab)',
  !HAS_BLOB && 'Blob store (connect one in the Storage tab, then redeploy)',
].filter(Boolean) : [];

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
if (PROD) app.set('trust proxy', 1);

// Health check: shows which settings are present (never their values) and whether the database answers.
app.get('/healthz', async (req, res) => {
  let database = 'not configured';
  if (process.env.DATABASE_URL || process.env.POSTGRES_URL || !PROD) {
    try { await ready(); database = 'ok'; } catch (e) { database = `error: ${e.code || e.name || 'unknown'}`; console.error(e); }
  }
  res.json({ ok: !MISSING.length && database === 'ok', missing: MISSING, database, blobVars: Object.keys(process.env).filter(k => /BLOB/.test(k)).sort(), node: process.version });
});
if (MISSING.length) {
  console.error('Missing settings: ' + MISSING.join(', '));
  app.use((req, res) => res.status(503).type('html').send(`<!doctype html><meta charset="utf-8"><title>Setup needed</title>
<body style="font-family:system-ui;background:#FEF1DA;color:#441401;max-width:640px;margin:60px auto;padding:0 20px">
<h1>Almost ripe! 🍎</h1><p>The site needs these settings in Vercel (Project → Settings → Environment Variables), then a redeploy:</p>
<ul>${MISSING.map(m => `<li><b>${m}</b></li>`).join('')}</ul></body>`));
}

app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.json({ limit: '50kb' }));
app.use(cookieSession({
  name: 'apples',
  secret: process.env.SESSION_SECRET || 'dev-only-change-me', // production without a secret never reaches here (see MISSING)
  sameSite: 'lax',
  httpOnly: true,
  secure: PROD,
  maxAge: 1000 * 60 * 60 * 24 * 30,
}));

// Static files. On Vercel, public/ is served by the CDN and express.static is skipped.
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', extensions: ['html'] }));
if (!HAS_BLOB) app.use('/uploads', express.static(LOCAL_UPLOAD_DIR, { maxAge: '7d' }));
// Photos in a private Blob store are streamed through the app.
app.get('/photos/:name', async (req, res, next) => {
  if (!HAS_BLOB || !/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(req.params.name)) return next();
  try {
    const { get } = require('@vercel/blob');
    const result = await get(`recipes/${req.params.name}`, { access: 'private' });
    if (!result || result.statusCode !== 200) return next();
    res.set('Content-Type', result.blob.contentType).set('Cache-Control', 'public, max-age=604800, immutable');
    require('stream').Readable.fromWeb(result.stream).pipe(res);
  } catch (e) { next(e); }
});
// Removed pages: send old links home
app.get(['/game', '/game.html', '/grow-zones'], (req, res) => res.redirect(301, '/'));

// ---------- request helpers ----------
app.use(async (req, res, next) => {
  await ready();
  await loadCategories();
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(16).toString('hex');
  const user = req.session.userId
    ? await get('SELECT id, email, username, is_admin, role, bio, created_at FROM users WHERE id = ?', req.session.userId)
    : null;
  if (req.session.userId && !user) req.session.userId = null;
  req.user = user || null;
  if (req.user) req.user.isStaff = req.user.role === 'admin' || req.user.role === 'editor';
  res.locals.user = req.user;
  res.locals.csrf = req.session.csrf;
  res.locals.path = req.path;
  res.locals.turnstileSiteKey = process.env.TURNSTILE_SITE_KEY || '';
  res.locals.hasAccount = /(?:^|;\s*)ha=1/.test(req.headers.cookie || '');
  res.locals.categories = CATEGORIES;
  res.locals.blogCategories = BLOG_CATEGORIES;
  res.locals.flash = req.session.flash || null;
  req.session.flash = null;
  res.locals.fmtTime = fmtTime;
  res.locals.fmtDate = fmtDate;
  res.locals.fmtQty = fmtQty;
  res.locals.favIds = req.user && req.method === 'GET'
    ? new Set((await all('SELECT recipe_id FROM favorites WHERE user_id = ?', req.user.id)).map(f => f.recipe_id))
    : new Set();
  next();
});

// CSRF check on every form/JSON write (multipart routes check after parsing)
function csrfOk(req) {
  const token = (req.body && req.body._csrf) || req.get('x-csrf-token');
  return typeof token === 'string' && token === req.session.csrf;
}
app.use((req, res, next) => {
  if (req.method !== 'POST' || req.is('multipart/form-data')) return next();
  if (!csrfOk(req)) return res.status(403).render('error', { title: 'Expired form', message: 'That form expired. Go back, refresh, and try again.' });
  next();
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function flash(req, type, text) { req.session.flash = { type, text }; }
function requireUser(req, res, next) {
  if (req.user) return next();
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
}
function safeNext(n, fallback = '/profile') { return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : fallback; }
function fmtTime(min) {
  if (!min) return '—';
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}
function fmtDate(d) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function fmtQty(q) {
  if (q === null || q === undefined || q === '') return '';
  const n = Number(q);
  if (Number.isNaN(n)) return String(q);
  const whole = Math.floor(n), frac = n - whole;
  if (frac > 0.96) return String(whole + 1);
  if (frac < 0.04) return String(whole);
  const hit = [[0.125, '⅛'], [0.25, '¼'], [0.333, '⅓'], [0.5, '½'], [0.667, '⅔'], [0.75, '¾']].find(([v]) => Math.abs(frac - v) < 0.04);
  if (hit) return (whole ? whole : '') + hit[1];
  return String(Math.round(n * 100) / 100);
}
function slugify(s) {
  return s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'recipe';
}
async function uniqueSlug(base) {
  let slug = base, i = 2;
  while (await get('SELECT 1 FROM recipes WHERE slug = ?', slug)) slug = `${base}-${i++}`;
  return slug;
}
async function recipeOfTheDay() {
  const free = await all("SELECT * FROM recipes WHERE status = 'published' AND premium = 0 ORDER BY id");
  if (!free.length) return null;
  const day = Math.floor(Date.now() / 86400000);
  return hydrateRecipe(free[day % free.length]);
}
const notFound = res => res.status(404).render('error', { title: 'Not found', message: 'That page fell off the tree. Try the recipes instead.' });

// ---------- pages ----------
app.get('/', async (req, res) => {
  const fresh = (await searchRecipes({ limit: 8 })).recipes;
  const posts = await all("SELECT * FROM posts WHERE status = 'published' ORDER BY created_at DESC LIMIT 3");
  const promoRow = await get("SELECT value FROM settings WHERE key = 'promo'");
  const promo = promoRow ? JSON.parse(promoRow.value) : null;
  const heroRow = await get("SELECT value FROM settings WHERE key = 'hero'");
  const heroBg = heroRow ? (JSON.parse(heroRow.value).image || '') : '';
  res.render('home', { title: null, fresh, posts, promo: promo && promo.enabled ? promo : null, rotd: await recipeOfTheDay(), heroBg });
});

app.get('/recipes', async (req, res) => {
  const PAGE = 12;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const filters = {
    q: String(req.query.q || '').trim().slice(0, 100),
    category: CATEGORY_NAME[req.query.category] ? req.query.category : '',
    tag: String(req.query.tag || '').slice(0, 40),
    sort: String(req.query.sort || 'newest'),
  };
  const { total, recipes } = await searchRecipes({ ...filters, limit: PAGE, offset: (page - 1) * PAGE });
  const favIds = req.user ? new Set((await all('SELECT recipe_id FROM favorites WHERE user_id = ?', req.user.id)).map(r => r.recipe_id)) : new Set();
  const hasMore = page * PAGE < total;
  if (req.query.partial) return res.render('partials/card-list', { recipes, favIds, hasMore, page });
  res.render('recipes', { title: 'Recipes', filters, total, recipes, favIds, hasMore, page, tags: await allTags() });
});

// ---------- share / edit a recipe (works like the Bananas form) ----------
const { toFormState, readRecipeForm } = require('./recipe-form');
const canEditRecipe = (user, r) => !!user && (user.isStaff || (r.author_id === user.id && r.status !== 'published'));
function renderRecipeForm(res, { recipe = null, state, errors = {}, status = 200 }) {
  const staff = !!(res.locals.user && res.locals.user.isStaff);
  res.status(status).render('recipe-new', {
    title: recipe ? `Edit: ${recipe.title}` : 'Share a recipe',
    edit: recipe, isEditor: staff, state, errors,
    tagChoices: res.locals.tagChoices || [],
    formAction: recipe ? `/recipes/${recipe.slug}/edit` : '/recipes/new',
  });
}
async function tagChoices(res) {
  res.locals.tagChoices = (await allTags()).map(t => (typeof t === 'string' ? t : t.tag || t.name)).filter(Boolean).slice(0, 40);
}

app.get('/recipes/new', requireUser, async (req, res) => {
  await tagChoices(res);
  renderRecipeForm(res, { state: toFormState(null, fmtQty) });
});

app.post('/recipes/new', requireUser, async (req, res) => {
  if (!csrfOk(req)) return res.status(403).render('error', { title: 'Expired form', message: 'That form expired. Go back, refresh, and try again.' });
  const intent = ['draft', 'submit', 'publish'].includes(req.body.intent) ? req.body.intent : 'submit';
  const { values, errors, state } = readRecipeForm(req.body, { intent, categoryNames: CATEGORY_NAME });
  if (Object.keys(errors).length) { await tagChoices(res); return renderRecipeForm(res, { state, errors, status: 400 }); }
  const status = intent === 'draft' ? 'draft' : req.user.isStaff ? 'published' : 'pending';
  const slug = await uniqueSlug(slugify(values.title));
  await run(`INSERT INTO recipes (slug, title, description, category, extra_categories, tags, best_apple, difficulty, serves, prep_min, cook_min,
    ingredients, steps, equipment, gallery, image, notes, adapted_from, adapted_url, status, author_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    slug, values.title, values.description, values.category, values.extra_categories, values.tags, values.best_apple, values.difficulty,
    values.serves, values.prep_min, values.cook_min, values.ingredients, values.steps, values.equipment, values.gallery, values.image,
    values.notes, values.adapted_from, values.adapted_url, status, req.user.id);
  flash(req, 'ok', status === 'published' ? 'Recipe published!' : status === 'draft'
    ? 'Draft saved. Only you can see it until you send it in.'
    : 'Thanks! Your recipe is in the review basket. We’ll publish it once it’s checked.');
  res.redirect(`/recipes/${slug}?saved=${status}`);
});

app.get('/recipes/:slug/edit', requireUser, async (req, res) => {
  const r = await get('SELECT * FROM recipes WHERE slug = ?', req.params.slug);
  if (!r) return notFound(res);
  if (!canEditRecipe(req.user, r)) return res.redirect(`/recipes/${r.slug}`);
  await tagChoices(res);
  renderRecipeForm(res, { recipe: r, state: { ...toFormState(hydrateRecipe(r), fmtQty), slug: r.slug, premium: r.premium } });
});

app.post('/recipes/:slug/edit', requireUser, async (req, res) => {
  if (!csrfOk(req)) return res.status(403).render('error', { title: 'Expired form', message: 'That form expired. Go back, refresh, and try again.' });
  const r = await get('SELECT * FROM recipes WHERE slug = ?', req.params.slug);
  if (!r) return notFound(res);
  if (!canEditRecipe(req.user, r)) return res.redirect(`/recipes/${r.slug}`);
  const old = hydrateRecipe(r);
  const keepUrls = [r.image, ...old.gallery.map(g => g.url), ...old.stepGroups.flatMap(g => g.steps.map(s => s.image))].filter(Boolean);
  const intent = ['draft', 'submit', 'publish'].includes(req.body.intent) ? req.body.intent : 'submit';
  const { values, errors, state } = readRecipeForm(req.body, { intent, categoryNames: CATEGORY_NAME, keepUrls });
  if (Object.keys(errors).length) {
    await tagChoices(res);
    return renderRecipeForm(res, { recipe: r, state: { ...state, slug: req.body.slug, premium: req.body.premium ? 1 : 0 }, errors, status: 400 });
  }
  const staff = req.user.isStaff;
  const status = intent === 'draft' ? 'draft' : staff ? 'published' : 'pending';
  let slug = r.slug, premium = r.premium;
  if (staff) {
    const wanted = slugify(String(req.body.slug || '').trim() || values.title);
    if (wanted !== r.slug) slug = await uniqueSlug(wanted);
    premium = req.body.premium ? 1 : 0;
  }
  await run(`UPDATE recipes SET slug = ?, title = ?, description = ?, category = ?, extra_categories = ?, tags = ?, best_apple = ?, difficulty = ?,
    serves = ?, prep_min = ?, cook_min = ?, ingredients = ?, steps = ?, equipment = ?, gallery = ?, image = ?, notes = ?, adapted_from = ?,
    adapted_url = ?, premium = ?, status = ?, updated_at = now() WHERE id = ?`,
    slug, values.title, values.description, values.category, values.extra_categories, values.tags, values.best_apple, values.difficulty,
    values.serves, values.prep_min, values.cook_min, values.ingredients, values.steps, values.equipment, values.gallery, values.image,
    values.notes, values.adapted_from, values.adapted_url, premium, status, r.id);
  flash(req, 'ok', status === 'published' ? 'Recipe saved and live.' : status === 'draft' ? 'Draft saved.' : 'Sent for review. Thanks!');
  res.redirect(`/recipes/${slug}?saved=${status}`);
});

// One photo per request (Vercel caps request bodies at 4.5 MB). The form uploads as soon as a file is picked.
app.post('/api/photos', requireUser, (req, res) => {
  upload.single('file')(req, res, async err => {
    try {
      if (!csrfOk(req)) return res.status(403).json({ error: 'That form expired. Refresh the page and try again.' });
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Photos can be up to 4 MB.' : 'That photo couldn’t be uploaded.' });
      if (!req.file) return res.status(400).json({ error: 'Use a JPG, PNG or WebP photo.' });
      const url = await savePhoto(req.file);
      if (!url) return res.status(400).json({ error: 'That file doesn’t look like a photo.' });
      res.json({ url });
    } catch (e) {
      console.error('photo upload failed', e);
      res.status(500).json({ error: 'Upload failed. Remove it and try again.' });
    }
  });
});

app.get('/recipes/:slug', async (req, res) => {
  const raw = await get('SELECT r.*, u.username AS author FROM recipes r LEFT JOIN users u ON u.id = r.author_id WHERE r.slug = ?', req.params.slug);
  if (!raw) return notFound(res);
  const isOwner = req.user && raw.author_id === req.user.id;
  if (raw.status !== 'published' && !isOwner && !(req.user && req.user.isStaff)) return notFound(res);
  const recipe = hydrateRecipe(raw);
  const locked = !!recipe.premium && !req.user;
  const ratings = await all(`SELECT ra.*, u.username FROM ratings ra JOIN users u ON u.id = ra.user_id
    WHERE ra.recipe_id = ? ORDER BY ra.created_at DESC`, recipe.id);
  const summary = await get('SELECT AVG(stars)::float8 AS avg, COUNT(*)::int AS n FROM ratings WHERE recipe_id = ?', recipe.id);
  const mine = req.user ? ratings.find(r => r.user_id === req.user.id) : null;
  const isFav = req.user ? !!(await get('SELECT 1 FROM favorites WHERE user_id = ? AND recipe_id = ?', req.user.id, recipe.id)) : false;
  const related = (await all(`SELECT * FROM recipes WHERE status = 'published' AND category = ? AND id != ? ORDER BY random() LIMIT 3`,
    recipe.category, recipe.id)).map(hydrateRecipe);
  res.render('recipe', { title: recipe.title, description: recipe.description, recipe, locked, ratings, summary, mine, isFav, related });
});

// ---------- blog archive (works like the Totally Gone Bananas archive) ----------
const BLOG_CAROUSEL = 5;          // featured coverflow when unfiltered
const BLOG_FIRST_GRID = 30;       // first screen under the carousel: 10 rows of 3
const BLOG_PAGE = 9;              // later desktop pages: 3 rows of 3
const BLOG_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// start/end of a calendar day in US Eastern time, as UTC ISO strings
function easternDayRange(day) {
  const noonUtc = new Date(day + 'T12:00:00Z');
  const tzName = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })
    .formatToParts(noonUtc).find(x => x.type === 'timeZoneName').value; // e.g. "GMT-5"
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(tzName);
  const offMin = m ? (parseInt(m[1], 10) * 60 + (m[2] ? Math.sign(parseInt(m[1], 10)) * parseInt(m[2], 10) : 0)) : -300;
  const start = new Date(Date.parse(day + 'T00:00:00Z') - offMin * 60000);
  return [start.toISOString(), new Date(start.getTime() + 864e5).toISOString()];
}

function blogFilters(q) {
  const category = BLOG_CATEGORIES.some(c => c.slug === q.category) ? String(q.category) : '';
  const date = BLOG_DATE_RE.test(String(q.date || '')) ? String(q.date) : '';
  const where = ["status = 'published'"], args = [];
  if (category) { where.push('category = ?'); args.push(category); }
  if (date) { const [a, b] = easternDayRange(date); where.push('created_at >= ? AND created_at < ?'); args.push(a, b); }
  return { category, date, where: where.join(' AND '), args };
}

const blogCard = p => ({
  slug: p.slug, title: p.title, excerpt: p.excerpt, cover: p.cover || '',
  topic: (BLOG_CATEGORIES.find(c => c.slug === p.category) || {}).name || ''
});

app.get('/blog', async (req, res) => {
  const f = blogFilters(req.query);
  const filtered = Boolean(f.category || f.date);
  const fetchCount = filtered ? BLOG_FIRST_GRID : BLOG_CAROUSEL + BLOG_FIRST_GRID;
  const [posts, countRow] = await Promise.all([
    all(`SELECT * FROM posts WHERE ${f.where} ORDER BY created_at DESC LIMIT ${fetchCount}`, ...f.args),
    get(`SELECT COUNT(*)::int AS n FROM posts WHERE ${f.where}`, ...f.args)
  ]);
  const total = countRow ? Number(countRow.n) : 0;
  const categoryName = f.category ? (BLOG_CATEGORIES.find(c => c.slug === f.category) || {}).name : '';
  const dateLabel = f.date ? new Date(f.date + 'T16:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : '';
  let heading = 'Apples in the Wild';
  let lede = 'Variety guides, orchard trips, kitchen experiments and apple lore. Pick a topic or dive into the latest story.';
  if (categoryName) { heading = categoryName; lede = `Stories filed under ${categoryName}.`; }
  else if (dateLabel) { heading = `Posts from ${dateLabel}`; lede = `Everything published on ${dateLabel} (Eastern Time).`; }
  const cards = posts.map(blogCard);
  const carousel = filtered ? [] : cards.slice(0, Math.min(BLOG_CAROUSEL, cards.length));
  const grid = cards.slice(carousel.length);
  res.render('blog', {
    title: filtered ? heading : 'Apples in the Wild',
    description: 'The archive: every post we’ve ever written about apples, in one place.',
    heading, lede, filtered, total, carousel, grid,
    category: f.category, date: f.date, nextOffset: posts.length
  });
});

app.get('/api/posts', async (req, res) => {
  const f = blogFilters(req.query);
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || BLOG_PAGE));
  const rows = await all(`SELECT * FROM posts WHERE ${f.where} ORDER BY created_at DESC LIMIT ${limit + 1} OFFSET ${offset}`, ...f.args);
  res.set('Cache-Control', 'no-store');
  res.json({ posts: rows.slice(0, limit).map(blogCard), hasMore: rows.length > limit });
});
// ---------- blog post (works like a Totally Gone Bananas post) ----------
// Post bodies are plain text with light Markdown: ## / ### headings, **bold**, *italic*,
// [links](https://…), ![images](url), "- " or "1. " lists and "> " quotes. Everything is escaped first.
const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^(https?:\/\/|\/(?!\/)|#|mailto:)/i.test(u) ? u : '#';
function inlineMd(text) {
  let t = escHtml(text);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => `<img src="${safeUrl(url)}" alt="${alt}" loading="lazy">`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const ext = /^https?:\/\//i.test(url) && !/howyoulikethemapples\.com/i.test(url);
    return `<a href="${safeUrl(url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t;
}
function renderPostBody(body) {
  const out = [];
  String(body || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(block => {
    block = block.trim();
    if (!block) return;
    const lines = block.split('\n');
    if (/^#{2,3} /.test(lines[0])) {
      const lvl = lines[0].startsWith('### ') ? 3 : 2;
      out.push(`<h${lvl}>${inlineMd(lines[0].replace(/^#{2,3} /, ''))}</h${lvl}>`);
      if (lines.length > 1) out.push(`<p>${inlineMd(lines.slice(1).join(' '))}</p>`);
    } else if (lines.every(l => /^[-*] /.test(l))) {
      out.push('<ul>' + lines.map(l => `<li>${inlineMd(l.slice(2))}</li>`).join('') + '</ul>');
    } else if (lines.every(l => /^\d+[.)] /.test(l))) {
      out.push('<ol>' + lines.map(l => `<li>${inlineMd(l.replace(/^\d+[.)] /, ''))}</li>`).join('') + '</ol>');
    } else if (lines.every(l => /^>/.test(l))) {
      out.push(`<blockquote><p>${inlineMd(lines.map(l => l.replace(/^>\s?/, '')).join(' '))}</p></blockquote>`);
    } else if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(block)) {
      out.push(`<figure>${inlineMd(block)}</figure>`);
    } else {
      out.push(`<p>${lines.map(inlineMd).join('<br>')}</p>`);
    }
  });
  return out.join('\n');
}
const easternDateKey = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
const longDate = d => new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });

app.get('/blog/:slug', async (req, res) => {
  const post = await get('SELECT * FROM posts WHERE slug = ?', req.params.slug);
  const staff = !!(req.user && req.user.isStaff);
  if (!post || (post.status !== 'published' && !staff)) return notFound(res);
  const [comments, sameCat, recent] = await Promise.all([
    all("SELECT display_name, body, created_at FROM post_comments WHERE post_id = ? AND status = 'approved' ORDER BY created_at ASC", post.id),
    post.category ? all("SELECT * FROM posts WHERE id != ? AND status = 'published' AND category = ? ORDER BY created_at DESC LIMIT 3", post.id, post.category) : [],
    all("SELECT * FROM posts WHERE id != ? AND status = 'published' ORDER BY created_at DESC LIMIT 6", post.id)
  ]);
  const commentSent = req.session.commentSent === post.id;
  if (commentSent) delete req.session.commentSent;
  // related: same topic first, topped up with the newest posts
  const related = sameCat.slice();
  for (const p of recent) { if (related.length >= 3) break; if (!related.some(r => r.id === p.id)) related.push(p); }
  res.render('post', {
    title: post.title, description: post.excerpt, post, commentSent,
    bodyHtml: renderPostBody(post.body),
    dateLabel: longDate(post.created_at), dateHref: '/blog?date=' + easternDateKey(post.created_at),
    topic: (BLOG_CATEGORIES.find(c => c.slug === post.category) || null),
    comments: comments.map(c => ({ ...c, when: longDate(c.created_at) })),
    related: related.map(blogCard), staff
  });
});

app.post('/blog/:slug/comments', async (req, res) => {
  const post = await get("SELECT id, slug, status FROM posts WHERE slug = ?", req.params.slug);
  if (!post) return notFound(res);
  const back = `/blog/${post.slug}#comments`;
  if (req.body.website) return res.redirect(back); // honeypot
  const name = String(req.body.displayName || '').trim().slice(0, 80);
  const body = String(req.body.body || '').trim().slice(0, 4000);
  if (post.status !== 'published') flash(req, 'err', 'Comments are only open on published posts.');
  else if (!name || body.length < 2) flash(req, 'err', 'Please add your name and a comment.');
  else if (!(await turnstileOk(req))) flash(req, 'err', 'Please finish the quick “are you human” check and try again.');
  else {
    const recentFromHere = await get("SELECT COUNT(*)::int AS n FROM post_comments WHERE post_id = ? AND display_name = ? AND created_at > now() - interval '1 minute'", post.id, name);
    if (recentFromHere && recentFromHere.n > 0) flash(req, 'err', 'Hang on a moment before posting another comment.');
    else {
      await run('INSERT INTO post_comments (post_id, user_id, display_name, body) VALUES (?, ?, ?, ?)', post.id, req.user ? req.user.id : null, name, body);
      req.session.commentSent = post.id;
    }
  }
  res.redirect(back);
});

app.get('/our-faves', async (req, res) => {
  const faves = await all("SELECT * FROM faves WHERE status = 'published' ORDER BY kind, sort, id");
  const top = (await searchRecipes({ sort: 'top', limit: 3 })).recipes;
  res.render('faves', { title: 'Our Faves', faves, top });
});
app.get('/about', (req, res) => res.render('about', { title: 'About' }));
app.get('/merch', (req, res) => res.render('merch', { title: 'Merch' }));
app.get('/terms', (req, res) => res.render('legal', { title: 'Terms of Use', kind: 'terms' }));
app.get('/policy', (req, res) => res.render('legal', { title: 'Privacy Policy', kind: 'policy' }));

// ---------- auth ----------
app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/profile');
  const join = req.query.intent === 'join';
  res.render('login', { title: join ? 'Join the orchard' : 'Log in', intent: join ? 'join' : 'login', next: safeNext(req.query.next), error: null, form: {} });
});

app.post('/login', async (req, res) => {
  const id = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  const user = await get('SELECT * FROM users WHERE lower(email) = lower(?) OR lower(username) = lower(?)', id, id);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).render('login', { title: 'Log in', intent: 'login', next, error: 'That email and password don’t match.', form: { email: id } });
  }
  req.session.userId = user.id;
  res.cookie('ha', '1', { maxAge: 365 * 864e5, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  flash(req, 'ok', `Welcome back, ${user.username}!`);
  res.redirect(next);
});

app.post('/join', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  let error = null;
  if (!EMAIL_RE.test(email)) error = 'Enter a valid email address.';
  else if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) error = 'Usernames are 3 to 24 letters, numbers or underscores.';
  else if (password.length < 8) error = 'Passwords need at least 8 characters.';
  else if (await get('SELECT 1 FROM users WHERE lower(email) = ?', email)) error = 'There’s already an account with that email. Try logging in.';
  else if (await get('SELECT 1 FROM users WHERE lower(username) = lower(?)', username)) error = 'That username is taken.';
  if (error) return res.status(400).render('login', { title: 'Join the orchard', intent: 'join', next, error, form: { email, username } });
  const row = await get('INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?) RETURNING id', email, username, bcrypt.hashSync(password, 10));
  if (req.body.newsletter) await run("INSERT INTO subscribers (email, source) VALUES (?, 'join') ON CONFLICT DO NOTHING", email);
  req.session.userId = row.id;
  res.cookie('ha', '1', { maxAge: 365 * 864e5, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  flash(req, 'ok', `Welcome to the orchard, ${username}! Every recipe is unlocked now.`);
  res.redirect(next);
});

app.post('/logout', (req, res) => {
  req.session = null;
  res.redirect('/');
});

// ---------- member features ----------
app.get('/profile', requireUser, async (req, res) => {
  const favorites = (await all(`SELECT r.* FROM favorites f JOIN recipes r ON r.id = f.recipe_id
    WHERE f.user_id = ? AND r.status = 'published' ORDER BY f.created_at DESC`, req.user.id)).map(hydrateRecipe);
  const made = await all(`SELECT ra.*, r.title, r.slug FROM ratings ra JOIN recipes r ON r.id = ra.recipe_id
    WHERE ra.user_id = ? ORDER BY ra.created_at DESC`, req.user.id);
  const submitted = (await all('SELECT * FROM recipes WHERE author_id = ? ORDER BY created_at DESC', req.user.id)).map(hydrateRecipe);
  const subscribed = !!(await get('SELECT 1 FROM subscribers WHERE email = lower(?)', req.user.email));
  res.render('profile', { title: 'My Orchard', favorites, made, submitted, subscribed });
});

app.post('/profile', requireUser, async (req, res) => {
  await run('UPDATE users SET bio = ? WHERE id = ?', String(req.body.bio || '').slice(0, 280), req.user.id);
  if (req.body.newsletter) await run("INSERT INTO subscribers (email, source) VALUES (lower(?), 'profile') ON CONFLICT DO NOTHING", req.user.email);
  else await run('DELETE FROM subscribers WHERE email = lower(?)', req.user.email);
  flash(req, 'ok', 'Profile saved.');
  res.redirect('/profile');
});

app.post('/recipes/:slug/favorite', requireUser, async (req, res) => {
  const r = await get("SELECT id FROM recipes WHERE slug = ? AND status = 'published'", req.params.slug);
  if (!r) return notFound(res);
  const exists = await get('SELECT 1 FROM favorites WHERE user_id = ? AND recipe_id = ?', req.user.id, r.id);
  if (exists) await run('DELETE FROM favorites WHERE user_id = ? AND recipe_id = ?', req.user.id, r.id);
  else await run('INSERT INTO favorites (user_id, recipe_id) VALUES (?, ?) ON CONFLICT DO NOTHING', req.user.id, r.id);
  if ((req.get('accept') || '').includes('application/json')) return res.json({ favorite: !exists });
  res.redirect(`/recipes/${req.params.slug}`);
});

app.post('/recipes/:slug/rate', requireUser, async (req, res) => {
  const r = await get("SELECT id FROM recipes WHERE slug = ? AND status = 'published'", req.params.slug);
  if (!r) return notFound(res);
  const stars = parseInt(req.body.stars, 10);
  if (!(stars >= 1 && stars <= 5)) {
    flash(req, 'err', 'Pick from 1 to 5 apples.');
    return res.redirect(`/recipes/${req.params.slug}#made-it`);
  }
  const tip = String(req.body.tip || '').trim().slice(0, 600);
  await run(`INSERT INTO ratings (user_id, recipe_id, stars, tip) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, recipe_id) DO UPDATE SET stars = excluded.stars, tip = excluded.tip, created_at = now()`,
    req.user.id, r.id, stars, tip);
  flash(req, 'ok', 'Thanks for telling us how it went!');
  res.redirect(`/recipes/${req.params.slug}#made-it`);
});

// ---------- recipe submission with photo ----------
// Photos go to Vercel Blob when a store is connected, otherwise to a local folder.
// Vercel caps request bodies at 4.5 MB, so photos are limited to 4 MB.
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 30 },
  fileFilter: (req, file, cb) => cb(null, !!IMAGE_TYPES[file.mimetype]),
});
function looksLikeImage(buf) {
  const hex = buf.subarray(0, 12).toString('hex');
  return hex.startsWith('ffd8ff') || hex.startsWith('89504e47') || (hex.startsWith('52494646') && buf.subarray(8, 12).toString() === 'WEBP');
}
let blobAccess = null; // learned on first upload
async function savePhoto(file) {
  if (!file || !looksLikeImage(file.buffer)) return '';
  const name = crypto.randomBytes(12).toString('hex') + IMAGE_TYPES[file.mimetype];
  if (HAS_BLOB) {
    // Works with public or private stores: try public first, fall back to private.
    const { put } = require('@vercel/blob');
    const opts = { contentType: file.mimetype, addRandomSuffix: false };
    if (blobAccess !== 'private') {
      try {
        const blob = await put(`recipes/${name}`, file.buffer, { ...opts, access: 'public' });
        blobAccess = 'public';
        return blob.url;
      } catch (e) {
        if (blobAccess === 'public') throw e;
        console.warn('Public Blob upload failed, trying private store:', e.name || e.message);
      }
    }
    await put(`recipes/${name}`, file.buffer, { ...opts, access: 'private' });
    blobAccess = 'private';
    return `/photos/${name}`;
  }
  fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOCAL_UPLOAD_DIR, name), file.buffer);
  return `/uploads/${name}`;
}

// Text format: lines become items; a line starting with "## " starts a new group.
// Ingredient lines like "2 1/2 cups flour" split into qty / unit / name.
const UNITS = ['cup', 'cups', 'tbsp', 'tsp', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons', 'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds', 'g', 'kg', 'ml', 'l', 'pinch', 'clove', 'cloves', 'stick', 'sticks', 'large', 'medium', 'small', 'can', 'cans', 'quart', 'quarts', 'pint', 'pints'];
function parseQty(s) {
  const map = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
  const parts = s.split(/\s+/);
  let total = 0, used = 0;
  for (const part of parts) {
    if (/^\d+$/.test(part) || /^\d*\.\d+$/.test(part)) total += parseFloat(part);
    else if (/^\d+\/[1-9]\d*$/.test(part)) { const [a, b] = part.split('/'); total += a / b; }
    else if (/^\d*[½¼¾⅓⅔⅛]$/.test(part)) total += (parseInt(part, 10) || 0) + map[part.slice(-1)];
    else break;
    used++;
  }
  return used ? { qty: Math.round(total * 1000) / 1000, rest: parts.slice(used).join(' ') } : { qty: null, rest: s };
}
function parseGroups(text, isIngredients) {
  const key = isIngredients ? 'items' : 'steps';
  const groups = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 120)) {
    if (line.startsWith('## ')) { cur = { group: line.slice(3).trim().slice(0, 60), [key]: [] }; groups.push(cur); continue; }
    if (!cur) { cur = { group: '', [key]: [] }; groups.push(cur); }
    if (isIngredients) {
      const { qty, rest } = parseQty(line.replace(/^[-*•]\s*/, ''));
      const words = rest.split(/\s+/);
      const unit = qty !== null && UNITS.includes((words[0] || '').toLowerCase()) ? words.shift() : '';
      cur.items.push({ qty, unit, name: words.join(' ').slice(0, 200) });
    } else cur.steps.push(line.replace(/^\d+[.)]\s*/, '').slice(0, 1000));
  }
  return groups.filter(g => g[key].length);
}

// ---------- newsletter + contact ----------
// Cloudflare Turnstile: only enforced once TURNSTILE_SECRET_KEY is set
async function turnstileOk(req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  const token = String(req.body['cf-turnstile-response'] || '');
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    const ip = req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (ip) body.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const data = await r.json();
    return data.success === true;
  } catch (e) {
    console.error('turnstile verify failed', e);
    return false;
  }
}

app.post('/subscribe', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) flash(req, 'err', 'That email doesn’t look right.');
  else if (!(await turnstileOk(req))) flash(req, 'err', 'Please finish the quick “are you human” check and try again.');
  else {
    await run('INSERT INTO subscribers (email, source) VALUES (?, ?) ON CONFLICT DO NOTHING', email, 'footer');
    flash(req, 'ok', 'You’re on the list. Fresh picks are headed your way.');
  }
  res.redirect(safeNext(req.body.back, '/') + '#newsletter');
});

app.post('/contact', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  const email = String(req.body.email || '').trim().slice(0, 200);
  const body = String(req.body.message || '').trim().slice(0, 4000);
  if (req.body.website) return res.redirect('/about#contact'); // honeypot
  if (!name || !EMAIL_RE.test(email) || body.length < 5) {
    flash(req, 'err', 'Please fill in your name, a valid email and a message.');
  } else {
    await run('INSERT INTO messages (name, email, body) VALUES (?, ?, ?)', name, email, body);
    flash(req, 'ok', 'Message received. We’ll get back to you soon.');
  }
  res.redirect('/about#contact');
});


// ---------- admin ----------
require('./admin')(app, { flash, slugify, uniqueSlug, savePhoto, parseGroups, notFound, upload, csrfOk, fmtQty });

// ---------- RSS ----------
app.get('/feed.xml', async (req, res) => {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const recipes = (await all("SELECT slug, title, description, created_at FROM recipes WHERE status = 'published' ORDER BY created_at DESC LIMIT 20"))
    .map(r => ({ ...r, link: `${SITE_URL}/recipes/${r.slug}` }));
  const posts = (await all("SELECT slug, title, excerpt AS description, created_at FROM posts WHERE status = 'published' ORDER BY created_at DESC LIMIT 20"))
    .map(p => ({ ...p, link: `${SITE_URL}/blog/${p.slug}` }));
  const items = [...recipes, ...posts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 30);
  res.type('application/rss+xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>How You Like Them Apples</title><link>${SITE_URL}</link>
<description>Apple recipes, orchard stories and good-natured trash talk.</description>
${items.map(i => `<item><title>${esc(i.title)}</title><link>${i.link}</link><guid>${i.link}</guid><description>${esc(i.description)}</description><pubDate>${new Date(i.created_at).toUTCString()}</pubDate></item>`).join('\n')}
</channel></rss>`);
});

// ---------- errors ----------
app.use((req, res) => notFound(res));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  try {
    res.status(500).render('error', { title: 'Something went wrong', message: 'Our apple cart tipped over. Please try again.' });
  } catch (e) { res.status(500).send('Something went wrong.'); }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`How You Like Them Apples running at ${SITE_URL}`));
}
module.exports = app;
