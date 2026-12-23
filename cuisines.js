// Cuisine names for schema.org recipeCuisine (works like the Bananas site).
// Editors pick one on the recipe form; it goes to Google in the recipe's JSON-LD and is not shown on the page.
const { all, get, run } = require('./db');

const DEFAULT_CUISINE = 'American';

// Trim, collapse spaces, title-case. Empty becomes American.
function normalizeCuisine(raw) {
  const cleaned = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').toLowerCase();
  if (!cleaned) return DEFAULT_CUISINE;
  return cleaned.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (m, before, letter) => before + letter.toUpperCase());
}

function cuisineIssue(name) {
  if (name.length < 2) return 'Cuisine needs at least 2 characters';
  if (name.length > 40) return 'Keep the cuisine under 40 characters';
  if (!/^[\p{L}\p{N}](?:[\p{L}\p{N}'’&., -]*[\p{L}\p{N}.])?$/u.test(name)) return 'Use letters, numbers, spaces, or hyphens';
  return '';
}

async function listCuisines() {
  return (await all('SELECT name FROM cuisines ORDER BY sort, name')).map(c => c.name);
}

// Adds a cuisine unless it is already listed (any capitalisation). Returns the stored name.
async function ensureCuisine(name) {
  await run('INSERT INTO cuisines (name, sort) SELECT ?, COALESCE(MAX(sort), 0) + 1 FROM cuisines ON CONFLICT DO NOTHING', name);
  return (await get('SELECT name FROM cuisines WHERE lower(name) = lower(?)', name)).name;
}

module.exports = { DEFAULT_CUISINE, normalizeCuisine, cuisineIssue, listCuisines, ensureCuisine };
