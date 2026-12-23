// Google Recipe structured data for a published recipe page.
const { DEFAULT_CUISINE } = require('./cuisines');

const duration = min => (min > 0 ? `PT${Math.floor(min / 60) ? Math.floor(min / 60) + 'H' : ''}${min % 60 ? (min % 60) + 'M' : ''}` : undefined);

function recipeJsonLd(recipe, { siteUrl, summary, locked, categoryNames, fmtQty }) {
  const url = `${siteUrl}/recipes/${recipe.slug}`;
  const abs = u => (/^https?:\/\//i.test(u) ? u : siteUrl + u);
  const images = [...new Set([recipe.image, ...recipe.gallery.map(g => g.url)].filter(Boolean))].map(abs);
  const cats = [recipe.category, ...recipe.extraList].map(c => categoryNames[c]).filter(Boolean);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: recipe.title,
    url,
    mainEntityOfPage: url,
    description: recipe.description || undefined,
    image: images.length ? images : undefined,
    datePublished: new Date(recipe.created_at).toISOString(),
    dateModified: new Date(recipe.updated_at).toISOString(),
    author: recipe.author ? { '@type': 'Person', name: recipe.author } : { '@type': 'Organization', name: 'How You Like Them Apples' },
    recipeCuisine: recipe.cuisine || DEFAULT_CUISINE,
    recipeCategory: cats.length ? cats.join(', ') : undefined,
    keywords: recipe.tagList.length ? recipe.tagList.join(', ') : undefined,
    recipeYield: String(recipe.serves),
    prepTime: duration(recipe.prep_min),
    cookTime: duration(recipe.cook_min),
    totalTime: duration(recipe.totalMin),
  };
  if (summary && summary.n) {
    data.aggregateRating = { '@type': 'AggregateRating', ratingValue: Math.round(summary.avg * 10) / 10, ratingCount: summary.n, bestRating: 5, worstRating: 1 };
  }
  if (recipe.premium) data.isAccessibleForFree = false;
  if (locked) {
    // Never put members-only ingredients or steps in the page source for visitors.
    data.hasPart = { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.lock-card' };
  } else {
    data.recipeIngredient = recipe.ingredientGroups.flatMap(g => g.items.map(it => [fmtQty(it.qty), it.unit, it.name].filter(Boolean).join(' ')));
    let n = 0;
    data.recipeInstructions = recipe.stepGroups.flatMap(g => {
      const steps = g.steps.map(s => ({ '@type': 'HowToStep', text: s.text, url: `${url}#step-${++n}`, image: s.image ? abs(s.image) : undefined }));
      return g.group ? [{ '@type': 'HowToSection', name: g.group, itemListElement: steps }] : steps;
    });
  }
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

module.exports = { recipeJsonLd };
