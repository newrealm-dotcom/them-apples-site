// Recipe form: shared by "Share a recipe", owner edits and the admin editor.
// The browser builds the lists (photos, equipment, ingredients, steps) and posts them as JSON fields.

const { DEFAULT_CUISINE, normalizeCuisine, cuisineIssue } = require('./cuisines');

const UNITS = ['cup', 'cups', 'tbsp', 'tsp', 'tablespoon', 'tablespoons', 'teaspoon', 'teaspoons', 'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds', 'g', 'kg', 'ml', 'l', 'pinch', 'clove', 'cloves', 'stick', 'sticks', 'large', 'medium', 'small', 'can', 'cans', 'quart', 'quarts', 'pint', 'pints'];
const LIMITS = { gallery: 12, categories: 12, tags: 15, rows: 80, groups: 8 };
const PHOTO_RE = /^(https:\/\/[a-z0-9-]+\.(?:public\.)?blob\.vercel-storage\.com\/recipes\/[a-f0-9]{24}\.(?:jpg|png|webp)|\/(?:photos|uploads)\/[a-f0-9]{24}\.(?:jpg|png|webp))$/i;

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

// "2 1/2 cups flour" -> { qty: 2.5, unit: 'cups', name: 'flour' }
function parseIngredient(line) {
  const { qty, rest } = parseQty(String(line).replace(/^[-*•]\s*/, '').trim());
  const words = rest.split(/\s+/).filter(Boolean);
  const unit = qty !== null && UNITS.includes((words[0] || '').toLowerCase()) ? words.shift().toLowerCase() : '';
  return { qty, unit, name: words.join(' ').slice(0, 200) };
}

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const json = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
const linkOk = u => !u || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(u);
const asList = v => (Array.isArray(v) ? v : v ? [v] : []);

// What the browser form starts from, for a new or existing recipe.
function toFormState(r, fmtQty) {
  if (!r) {
    return {
      title: '', description: '', categories: [], cuisine: DEFAULT_CUISINE, serves: 4, prep_min: '', cook_min: '', difficulty: '', best_apple: '', notes: '', tags: [],
      gallery: [], equipment: [{ text: '', url: '' }], ingredientGroups: [{ title: '', items: [{ text: '', url: '' }] }],
      stepGroups: [{ title: '', steps: [{ text: '', image: '' }] }], adapted_from: '', adapted_url: '',
    };
  }
  const gallery = r.gallery && r.gallery.length ? r.gallery : r.image ? [{ url: r.image, caption: '' }] : [];
  const orEmpty = (list, blank) => (list.length ? list : [blank]);
  return {
    title: r.title, description: r.description,
    categories: [r.category, ...(r.extraList || [])].filter(Boolean),
    cuisine: r.cuisine || DEFAULT_CUISINE,
    serves: r.serves, prep_min: r.prep_min || '', cook_min: r.cook_min || '', difficulty: r.difficulty || '',
    best_apple: r.best_apple, notes: r.notes, tags: r.tagList || [],
    gallery: gallery.map(g => ({ url: g.url, caption: g.caption || '' })),
    equipment: orEmpty((r.equipmentList || []).map(e => ({ text: e.text, url: e.url || '' })), { text: '', url: '' }),
    ingredientGroups: orEmpty((r.ingredientGroups || []).map(g => ({
      title: g.group || '',
      items: g.items.map(it => ({ text: [fmtQty(it.qty), it.unit, it.name].filter(Boolean).join(' '), url: it.url || '' })),
    })), { title: '', items: [{ text: '', url: '' }] }),
    stepGroups: orEmpty((r.stepGroups || []).map(g => ({ title: g.group || '', steps: g.steps.map(s => ({ text: s.text, image: s.image || '' })) })),
      { title: '', steps: [{ text: '', image: '' }] }),
    adapted_from: r.adapted_from || '', adapted_url: r.adapted_url || '',
  };
}

// Reads a posted form. Drafts may be incomplete. Returns { values, errors, state }.
// `categoryNames` is the live slug->name map; `keepUrls` are photo URLs already on the recipe.
// Only editors choose a cuisine; for everyone else the recipe keeps `cuisine`.
function readRecipeForm(b, { intent, categoryNames, keepUrls = [], isEditor = false, cuisine: current = DEFAULT_CUISINE }) {
  const errors = {};
  const photoOk = u => PHOTO_RE.test(u) || keepUrls.includes(u);

  const title = str(b.title, 100);
  const categories = [...new Set(asList(b.categories).filter(c => categoryNames[c]))].slice(0, LIMITS.categories);
  const tags = [...new Set(asList(b.tags).map(t => str(t, 24).toLowerCase().replace(/[^a-z0-9 -]/g, '').trim()).filter(t => t.length >= 2))].slice(0, LIMITS.tags);

  const gallery = json(b.gallery_json).slice(0, LIMITS.gallery)
    .map(g => ({ url: str(g && g.url, 300), caption: str(g && g.caption, 140) }))
    .filter(g => photoOk(g.url));

  const rows = list => list.slice(0, LIMITS.rows).map(r => ({ text: str(r && r.text, 200), url: str(r && r.url, 500) })).filter(r => r.text);
  const equipment = rows(json(b.equipment_json));
  equipment.forEach((r, i) => { if (!linkOk(r.url)) errors[`equipment.${i}.url`] = 'Links need to start with http:// or https://'; });

  const ingredientGroups = json(b.ingredients_json).slice(0, LIMITS.groups).map((g, gi) => {
    const items = rows(asList(g && g.items));
    items.forEach((r, i) => { if (!linkOk(r.url)) errors[`ingredients.${gi}.${i}.url`] = 'Links need to start with http:// or https://'; });
    return { group: str(g && g.title, 80), items: items.map(r => ({ ...parseIngredient(r.text), url: r.url })) };
  }).filter(g => g.items.length);

  const stepGroups = json(b.steps_json).slice(0, LIMITS.groups).map(g => ({
    group: str(g && g.title, 80),
    steps: asList(g && g.steps).slice(0, LIMITS.rows)
      .map(s => ({ text: str(s && s.text, 1500), image: photoOk(str(s && s.image, 300)) ? str(s.image, 300) : '' }))
      .filter(s => s.text),
  })).filter(g => g.steps.length);

  const int = (v, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0; };
  const adapted_url = str(b.adapted_url, 500);
  if (!linkOk(adapted_url)) errors.adapted_url = 'Links need to start with http:// or https://';

  const cuisine = isEditor && b.cuisine != null ? normalizeCuisine(b.cuisine) : current;
  if (isEditor && cuisineIssue(cuisine)) errors.cuisine = cuisineIssue(cuisine);

  if (title.length < 2) errors.title = 'Give your recipe a name';
  if (!categories.length) errors.categories = 'Pick at least one category';
  if (intent !== 'draft') {
    if (!ingredientGroups.length) errors.ingredients = 'Add at least one ingredient';
    if (!stepGroups.length) errors.steps = 'Add at least one step';
  }

  const values = {
    title: title || 'Untitled draft',
    description: str(b.description, 300),
    category: categories[0] || Object.keys(categoryNames)[0],
    extra_categories: categories.slice(1).join(','),
    cuisine,
    tags: tags.join(', '),
    best_apple: str(b.best_apple, 80),
    difficulty: Math.min(3, Math.max(1, parseInt(b.difficulty, 10) || 1)),
    serves: Math.max(1, int(b.serves, 100) || 4),
    prep_min: int(b.prep_min, 2880),
    cook_min: int(b.cook_min, 2880),
    ingredients: JSON.stringify(ingredientGroups),
    steps: JSON.stringify(stepGroups),
    equipment: JSON.stringify(equipment),
    gallery: JSON.stringify(gallery),
    image: gallery[0] ? gallery[0].url : '',
    notes: str(b.notes, 2000),
    adapted_from: str(b.adapted_from, 120),
    adapted_url,
  };

  // Echo back what was typed so nothing is lost when validation fails.
  const state = {
    title: str(b.title, 100), description: values.description, categories, cuisine, serves: b.serves, prep_min: b.prep_min, cook_min: b.cook_min,
    difficulty: b.difficulty, best_apple: values.best_apple, notes: values.notes, tags,
    gallery: json(b.gallery_json).slice(0, LIMITS.gallery), equipment: json(b.equipment_json),
    ingredientGroups: json(b.ingredients_json), stepGroups: json(b.steps_json),
    adapted_from: values.adapted_from, adapted_url,
  };
  return { values, errors, state };
}

module.exports = { UNITS, LIMITS, parseQty, parseIngredient, toFormState, readRecipeForm };
