// Postgres data layer.
// Production (Vercel): set DATABASE_URL (Neon / any Postgres). Local dev without DATABASE_URL
// uses PGlite, an embedded Postgres stored in ./data/pg, so no database server is needed.
const path = require('path');

let driver; // { query(text, params) -> {rows}, exec(sql) }
function getDriver() {
  if (driver) return driver;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { Pool } = require('pg');
    const pool = new Pool({
      connectionString: url,
      max: 5,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
    });
    driver = { query: (t, p) => pool.query(t, p), exec: sql => pool.query(sql) };
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const dir = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'pg');
    const pg = new PGlite(dir);
    driver = { query: (t, p) => pg.query(t, p), exec: sql => pg.exec(sql) };
  }
  return driver;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  bio TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_ci ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_username_ci ON users (lower(username));

CREATE TABLE IF NOT EXISTS recipes (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  extra_categories TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  best_apple TEXT NOT NULL DEFAULT '',
  difficulty INTEGER NOT NULL DEFAULT 1,
  serves INTEGER NOT NULL DEFAULT 4,
  prep_min INTEGER NOT NULL DEFAULT 0,
  cook_min INTEGER NOT NULL DEFAULT 0,
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  adapted_from TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  premium INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tip TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recipe_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recipe_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscribers (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blog_categories (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member';
UPDATE users SET role = 'admin' WHERE is_admin = 1 AND role = 'member';
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE posts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS gallery TEXT NOT NULL DEFAULT '[]';
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS equipment TEXT NOT NULL DEFAULT '[]';
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS adapted_url TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS cuisine TEXT NOT NULL DEFAULT 'American';
CREATE TABLE IF NOT EXISTS cuisines (
  name TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS cuisines_name_ci ON cuisines (lower(name));
CREATE TABLE IF NOT EXISTS post_comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER,
  display_name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS post_comments_post_status ON post_comments (post_id, status);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS seo_title TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS meta_description TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS categories TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS head_json TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS login_codes (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  link_hash TEXT NOT NULL UNIQUE,
  next TEXT NOT NULL DEFAULT '/profile',
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_codes_email ON login_codes (lower(email), created_at);
CREATE TABLE IF NOT EXISTS auth_attempts (
  id SERIAL PRIMARY KEY,
  bucket TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_attempts_bucket ON auth_attempts (bucket, created_at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT NOT NULL DEFAULT 0;
-- Our Faves are now blog posts in the "Our Faves" blog category; the old separate list is gone
DROP TABLE IF EXISTS faves;
INSERT INTO blog_categories (slug, name, sort) VALUES ('our-faves', 'Our Faves', 900) ON CONFLICT (slug) DO NOTHING;
UPDATE posts SET category = 'varieties' WHERE category = '' AND slug = 'which-apple-for-which-job-a-no-nonsense-field-guide';
UPDATE posts SET category = 'kitchen-tests' WHERE category = '' AND slug = 'how-to-keep-cut-apples-from-browning';
UPDATE posts SET category = 'orchard-trips' WHERE category = '' AND slug = 'a-weekend-at-the-cider-mill';

CREATE TABLE IF NOT EXISTS scores (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

// The admin account follows ADMIN_PASSWORD: created if missing, password updated if it changed.
async function ensureAdmin() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return;
  // the admin signs in by email too: keep OrchardKeeper on the admin's address (unless another account already uses it)
  const adminEmail = (process.env.ADMIN_EMAIL || 'newrealmprint@gmail.com').trim().toLowerCase();
  try {
    await getDriver().query(`UPDATE users SET email = $1 WHERE lower(username) = 'orchardkeeper' AND lower(email) <> $1
      AND NOT EXISTS (SELECT 1 FROM users u2 WHERE lower(u2.email) = $1 AND lower(u2.username) <> 'orchardkeeper')`, [adminEmail]);
  } catch (e) { console.error('Could not set admin email', e.message); }
  // lost authenticator? set ADMIN_MFA_RESET=1 in Vercel, redeploy, sign in, set it up again, then remove the variable
  if (process.env.ADMIN_MFA_RESET === '1') await getDriver().query("UPDATE users SET totp_secret = '', totp_enabled = 0 WHERE lower(username) = 'orchardkeeper'");
  const bcrypt = require('bcryptjs');
  const q = (t, p) => getDriver().query(toPg(t), p).then(r => r.rows);
  const [admin] = await q("SELECT id, password_hash FROM users WHERE lower(username) = 'orchardkeeper'");
  if (!admin) {
    const email = adminEmail;
    const [row] = await q(`INSERT INTO users (email, username, password_hash, is_admin, role, bio) VALUES (?, 'OrchardKeeper', ?, 1, 'admin', ?)
      ON CONFLICT DO NOTHING RETURNING id`, [email, bcrypt.hashSync(pw, 10), 'Head picker. Professional apple pusher.']);
    if (row) await q('UPDATE recipes SET author_id = ? WHERE author_id IS NULL AND status = ?', [row.id, 'published']);
    else console.error('Could not create admin: ADMIN_EMAIL is already used by another account.');
  } else if (!bcrypt.compareSync(pw, admin.password_hash)) {
    await q("UPDATE users SET password_hash = ?, is_admin = 1, role = 'admin' WHERE id = ?", [bcrypt.hashSync(pw, 10), admin.id]);
  }
}

// Write SQL with ? placeholders; they're converted to $1, $2… for Postgres.
function toPg(sql) { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); }

let readyPromise;
function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await getDriver().exec(SCHEMA);
      const { rows } = await getDriver().query('SELECT COUNT(*)::int AS n FROM recipes');
      const cats = await getDriver().query('SELECT COUNT(*)::int AS n FROM categories');
      if (cats.rows[0].n === 0) {
        for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
          await getDriver().query('INSERT INTO categories (slug, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [c.slug, c.name, i]);
        }
        for (const [i, c] of DEFAULT_BLOG_CATEGORIES.entries()) {
          await getDriver().query('INSERT INTO blog_categories (slug, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [c.slug, c.name, i]);
        }
      }
      const cuisines = await getDriver().query('SELECT COUNT(*)::int AS n FROM cuisines');
      if (cuisines.rows[0].n === 0) {
        for (const [i, name] of DEFAULT_CUISINES.entries()) {
          await getDriver().query('INSERT INTO cuisines (name, sort) VALUES ($1, $2) ON CONFLICT DO NOTHING', [name, i]);
        }
      }
      if (rows[0].n === 0) await require('./seed').seed();
      await ensureAdmin();
      await loadCategories(true);
    })().catch(err => { readyPromise = null; throw err; });
  }
  return readyPromise;
}

async function all(sql, ...params) { return (await getDriver().query(toPg(sql), params)).rows; }
async function get(sql, ...params) { return (await all(sql, ...params))[0]; }
async function run(sql, ...params) { return all(sql, ...params); }

const DEFAULT_CATEGORIES = [
  { slug: 'breakfast', name: 'Breakfast' },
  { slug: 'pies-tarts', name: 'Pies & tarts' },
  { slug: 'breads-cakes', name: 'Breads, cakes & bakes' },
  { slug: 'crisps-crumbles', name: 'Crisps, crumbles & cobblers' },
  { slug: 'snacks', name: 'Snacks & bites' },
  { slug: 'caramel-candy', name: 'Caramel & candy apples' },
  { slug: 'frozen', name: 'Frozen treats' },
  { slug: 'savory', name: 'Savory' },
  { slug: 'butters-sauces', name: 'Butters, sauces & jams' },
  { slug: 'drinks', name: 'Drinks & ciders' },
  { slug: 'cookies-bars', name: 'Cookies & bars' },
  { slug: 'no-bake', name: 'No bake' },
  { slug: 'preserving', name: 'Preserving & canning' },
];
const DEFAULT_CUISINES = ['American', 'Southern', 'Caribbean', 'Mexican', 'Filipino', 'Indian', 'Thai', 'Vietnamese', 'Malaysian', 'Latin', 'German'];
const DEFAULT_BLOG_CATEGORIES = [
  { slug: 'varieties', name: 'Variety guides' },
  { slug: 'kitchen-tests', name: 'Kitchen tests' },
  { slug: 'orchard-trips', name: 'Orchard trips' },
];
// Live lists, refreshed from the database (mutated in place so references stay valid).
const CATEGORIES = DEFAULT_CATEGORIES.slice();
const CATEGORY_NAME = Object.fromEntries(CATEGORIES.map(c => [c.slug, c.name]));
const BLOG_CATEGORIES = DEFAULT_BLOG_CATEGORIES.slice();
let catsLoadedAt = 0;
async function loadCategories(force = false) {
  if (!force && Date.now() - catsLoadedAt < 30000) return;
  const cats = (await getDriver().query('SELECT slug, name FROM categories ORDER BY sort, name')).rows;
  const blog = (await getDriver().query('SELECT slug, name FROM blog_categories ORDER BY sort, name')).rows;
  CATEGORIES.splice(0, CATEGORIES.length, ...cats);
  for (const k of Object.keys(CATEGORY_NAME)) delete CATEGORY_NAME[k];
  cats.forEach(c => { CATEGORY_NAME[c.slug] = c.name; });
  BLOG_CATEGORIES.splice(0, BLOG_CATEGORIES.length, ...blog);
  catsLoadedAt = Date.now();
}
const DIFFICULTY = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };

function splitList(s) {
  return (s || '').split(',').map(x => x.trim()).filter(Boolean);
}

function parseJson(v) {
  try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; }
}

function hydrateRecipe(r) {
  if (!r) return r;
  return {
    ...r,
    tagList: splitList(r.tags),
    extraList: splitList(r.extra_categories),
    categoryName: CATEGORY_NAME[r.category] || r.category,
    difficultyName: DIFFICULTY[r.difficulty] || 'Easy',
    totalMin: (r.prep_min || 0) + (r.cook_min || 0),
    ingredientGroups: parseJson(r.ingredients),
    // steps used to be plain strings; newer ones are { text, image }
    stepGroups: parseJson(r.steps).map(g => ({ ...g, steps: (g.steps || []).map(st => (typeof st === 'string' ? { text: st, image: '' } : { text: st.text || '', image: st.image || '' })) })),
    gallery: parseJson(r.gallery),
    equipmentList: parseJson(r.equipment),
  };
}

const SORTS = {
  newest: 'r.created_at DESC, r.id DESC',
  quickest: '(r.prep_min + r.cook_min) ASC, r.id DESC',
  easiest: 'r.difficulty ASC, (r.prep_min + r.cook_min) ASC',
  az: 'lower(r.title) ASC',
  top: 'avg_stars DESC NULLS LAST, rating_count DESC, r.id DESC',
};

async function searchRecipes({ q = '', category = '', tag = '', sort = 'newest', limit = 12, offset = 0 } = {}) {
  const where = ["r.status = 'published'"];
  const params = [];
  if (q) {
    // every word must appear somewhere: title, description, tags or ingredients
    for (const word of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
      where.push('(r.title ILIKE ? OR r.description ILIKE ? OR r.tags ILIKE ? OR r.ingredients ILIKE ?)');
      const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(like, like, like, like);
    }
  }
  if (category) {
    where.push("(r.category = ? OR (',' || r.extra_categories || ',') LIKE ?)");
    params.push(category, `%,${category},%`);
  }
  if (tag) {
    where.push("(',' || replace(r.tags, ', ', ',') || ',') LIKE ?");
    params.push(`%,${tag.replace(/[\\%_]/g, '\\$&')},%`);
  }
  const order = SORTS[sort] || SORTS.newest;
  const base = `FROM recipes r
    LEFT JOIN (SELECT recipe_id, AVG(stars)::float8 AS avg_stars, COUNT(*)::int AS rating_count FROM ratings GROUP BY recipe_id) rt
      ON rt.recipe_id = r.id
    WHERE ${where.join(' AND ')}`;
  const total = (await get(`SELECT COUNT(*)::int AS n ${base}`, ...params)).n;
  const rows = await all(`SELECT r.*, rt.avg_stars, COALESCE(rt.rating_count, 0) AS rating_count ${base}
    ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset);
  return { total, recipes: rows.map(hydrateRecipe) };
}

async function allTags() {
  const rows = await all("SELECT tags FROM recipes WHERE status = 'published'");
  const set = new Set();
  rows.forEach(r => splitList(r.tags).forEach(t => set.add(t)));
  return [...set].sort();
}

module.exports = { ready, all, get, run, loadCategories, CATEGORIES, CATEGORY_NAME, BLOG_CATEGORIES, DIFFICULTY, hydrateRecipe, searchRecipes, allTags, splitList };
