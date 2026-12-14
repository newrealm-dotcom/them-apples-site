// Kitchen Conversion Calculator for recipe pages (ingredient, weight, volume, temperature).
(function () {
  const root = document.getElementById('kcc-root');
  if (!root) return;
  const toggle = root.querySelector('.kcc-collapsed-btn');
  const body = root.querySelector('.kcc-body');

  // Grams per US cup (236.588 mL).
  const ING = {
    'ap-flour': ['All-purpose flour', 125], 'ww-flour': ['Whole wheat flour', 120], 'almond-flour': ['Almond flour', 96],
    'sugar': ['Granulated sugar', 200], 'brown-sugar': ['Brown sugar (packed)', 213], 'powdered-sugar': ['Powdered sugar', 120],
    'butter': ['Butter', 227], 'oil': ['Vegetable oil', 218], 'honey': ['Honey', 340], 'maple': ['Maple syrup', 315],
    'milk': ['Milk', 245], 'cream': ['Heavy cream', 238], 'water': ['Water / apple cider', 237],
    'applesauce': ['Applesauce', 245], 'apples-chopped': ['Apples, chopped', 125], 'apples-sliced': ['Apples, sliced', 110],
    'oats': ['Rolled oats', 90], 'walnuts': ['Walnuts, chopped', 120], 'pecans': ['Pecans, chopped', 110],
    'raisins': ['Raisins', 145], 'cocoa': ['Cocoa powder', 85], 'cornstarch': ['Cornstarch', 128], 'salt': ['Table salt', 292],
  };
  const VOL = { ml: ['Milliliters (mL)', 1], l: ['Liters (L)', 1000], tsp: ['Teaspoons', 4.92892], tbsp: ['Tablespoons', 14.7868], floz: ['Fluid ounces', 29.5735], cup: ['Cups', null], pint: ['Pints (US)', 473.176], quart: ['Quarts (US)', 946.353] };
  const WT = { g: ['Grams (g)', 1], kg: ['Kilograms (kg)', 1000], oz: ['Ounces (oz)', 28.3495], lb: ['Pounds (lb)', 453.592] };
  const GAS = [[1, 140], [2, 150], [3, 170], [4, 180], [5, 190], [6, 200], [7, 220], [8, 230], [9, 240]];
  let cup = 'us', mode = 'ingredient';
  const cupMl = () => (cup === 'us' ? 236.588 : 250);
  const volMl = k => (k === 'cup' ? cupMl() : VOL[k][1]);
  const num = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r.toLocaleString(undefined, { maximumFractionDigits: d }); };
  const FR = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
  function mixed(v) {
    let w = Math.floor(v), f = v - w, best = FR[0];
    FR.forEach(p => { if (Math.abs(f - p[0]) < Math.abs(f - best[0])) best = p; });
    if (best[0] === 1) { w += 1; best = FR[0]; }
    return (w ? w + (best[1] ? ' ' : '') : '') + best[1] || '0';
  }
  function friendlyMl(ml) {
    const c = ml / cupMl();
    if (c >= 0.25) return 'About ' + mixed(c) + (c > 1.1 ? ' cups' : ' cup');
    const tb = ml / 14.7868;
    if (tb >= 1) return 'About ' + mixed(tb) + ' tbsp';
    return 'About ' + mixed(ml / 4.92892) + ' tsp';
  }
  const opts = (o, sel) => Object.keys(o).map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${o[k][0]}</option>`).join('');
  const ingUnits = () => Object.assign({}, WT, VOL);

  function render() {
    const ingOpts = Object.keys(ING).map(k => `<option value="${k}">${ING[k][0]}</option>`).join('');
    body.innerHTML = `
      <div class="kcc-toolbar"><button type="button" class="kcc-text-link" data-collapse>Collapse</button></div>
      <div class="kcc-bar">
        <div class="kcc-cup-toggle" role="group" aria-label="Cup standard">
          <button type="button" data-cup="us" aria-pressed="true">US cup</button><button type="button" data-cup="metric" aria-pressed="false">Metric cup</button>
        </div>
        <p class="kcc-hint" data-cup-hint>US cup = 236.588 mL</p>
      </div>
      <div class="kcc-modes" role="tablist" aria-label="Conversion mode">
        ${[['ingredient', 'Ingredient'], ['weight', 'Weight'], ['volume', 'Volume'], ['temp', 'Temp']].map(m => `<button type="button" role="tab" data-mode="${m[0]}" aria-selected="${m[0] === mode}">${m[1]}</button>`).join('')}
      </div>
      <section class="kcc-panel" data-panel="ingredient">
        <div class="kcc-field"><label for="kcc-ing">Ingredient</label><select id="kcc-ing">${ingOpts}</select></div>
        <div class="kcc-row amount">
          <div class="kcc-field"><label for="kcc-ing-amt">Amount</label><input id="kcc-ing-amt" type="number" min="0" step="any" inputmode="decimal" value="1"></div>
          <button type="button" class="kcc-swap" data-swap="ing" aria-label="Swap conversion direction">⇄</button>
          <div class="kcc-field"><label for="kcc-ing-from">Unit</label><select id="kcc-ing-from">${opts(ingUnits(), 'cup')}</select></div>
        </div>
        <div class="kcc-field"><label for="kcc-ing-to">Convert to</label><select id="kcc-ing-to">${opts(ingUnits(), 'g')}</select></div>
        <div class="kcc-results" aria-live="polite"><p class="kcc-precise"></p><p class="kcc-friendly"></p></div>
      </section>
      <section class="kcc-panel" data-panel="weight">
        <div class="kcc-row amount">
          <div class="kcc-field"><label for="kcc-wt-amt">Amount</label><input id="kcc-wt-amt" type="number" min="0" step="any" inputmode="decimal" value="100"></div>
          <button type="button" class="kcc-swap" data-swap="wt" aria-label="Swap conversion direction">⇄</button>
          <div class="kcc-field"><label for="kcc-wt-from">From</label><select id="kcc-wt-from">${opts(WT, 'g')}</select></div>
        </div>
        <div class="kcc-field"><label for="kcc-wt-to">Convert to</label><select id="kcc-wt-to">${opts(WT, 'oz')}</select></div>
        <div class="kcc-results" aria-live="polite"><p class="kcc-precise"></p><p class="kcc-friendly"></p></div>
      </section>
      <section class="kcc-panel" data-panel="volume">
        <div class="kcc-row amount">
          <div class="kcc-field"><label for="kcc-vol-amt">Amount</label><input id="kcc-vol-amt" type="number" min="0" step="any" inputmode="decimal" value="1"></div>
          <button type="button" class="kcc-swap" data-swap="vol" aria-label="Swap conversion direction">⇄</button>
          <div class="kcc-field"><label for="kcc-vol-from">From</label><select id="kcc-vol-from">${opts(VOL, 'cup')}</select></div>
        </div>
        <div class="kcc-field"><label for="kcc-vol-to">Convert to</label><select id="kcc-vol-to">${opts(VOL, 'ml')}</select></div>
        <div class="kcc-results" aria-live="polite"><p class="kcc-precise"></p><p class="kcc-friendly"></p></div>
      </section>
      <section class="kcc-panel" data-panel="temp">
        <div class="kcc-row amount">
          <div class="kcc-field"><label for="kcc-t-amt">Temperature</label><input id="kcc-t-amt" type="number" step="any" inputmode="decimal" value="180"></div>
          <button type="button" class="kcc-swap" data-swap="t" aria-label="Swap conversion direction">⇄</button>
          <div class="kcc-field"><label for="kcc-t-from">From</label><select id="kcc-t-from"><option value="c" selected>°C</option><option value="f">°F</option><option value="gas">Gas Mark</option></select></div>
        </div>
        <div class="kcc-field"><label for="kcc-t-to">Convert to</label><select id="kcc-t-to"><option value="c">°C</option><option value="f" selected>°F</option><option value="gas">Gas Mark</option></select></div>
        <div class="kcc-results" aria-live="polite"><p class="kcc-precise"></p><p class="kcc-friendly"></p></div>
      </section>`;
    update();
  }

  const $ = s => body.querySelector(s);
  function out(panel, precise, friendly) {
    const p = body.querySelector(`[data-panel="${panel}"]`);
    p.querySelector('.kcc-precise').textContent = precise;
    p.querySelector('.kcc-friendly').textContent = friendly || '';
  }
  // Amount of `unit` in grams (weight) or mL (volume) -> grams using density.
  function toGrams(amt, unit, gPerMl) { return WT[unit] ? amt * WT[unit][1] : amt * volMl(unit) * gPerMl; }
  function fromGrams(g, unit, gPerMl) { return WT[unit] ? g / WT[unit][1] : g / gPerMl / volMl(unit); }
  const label = (u, n) => { const l = (WT[u] || VOL[u])[0].replace(/ \(.*\)/, '').toLowerCase(); return Math.abs(n - 1) < 1e-9 ? l.replace(/(inche|ounce|cup|gram|kilogram|pound|liter|milliliter|teaspoon|tablespoon|pint|quart)s\b/, '$1') : l; };

  function update() {
    body.querySelectorAll('.kcc-panel').forEach(p => p.classList.toggle('is-active', p.dataset.panel === mode));
    body.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === mode));
    body.querySelectorAll('[data-cup]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cup === cup));
    $('[data-cup-hint]').textContent = cup === 'us' ? 'US cup = 236.588 mL' : 'Metric cup = 250 mL';

    const ia = parseFloat($('#kcc-ing-amt').value), ik = $('#kcc-ing').value, ifr = $('#kcc-ing-from').value, ito = $('#kcc-ing-to').value;
    if (!(ia >= 0)) out('ingredient', '—');
    else {
      const gPerMl = ING[ik][1] / 236.588, r = fromGrams(toGrams(ia, ifr, gPerMl), ito, gPerMl);
      out('ingredient', `${num(ia, 3)} ${label(ifr, ia)} = ${num(r, WT[ito] ? 1 : 2)} ${label(ito, r)}`, VOL[ito] ? friendlyMl(r * volMl(ito)) : '');
    }
    const wa = parseFloat($('#kcc-wt-amt').value), wf = $('#kcc-wt-from').value, wt = $('#kcc-wt-to').value;
    out('weight', wa >= 0 ? `${num(wa, 3)} ${label(wf, wa)} = ${num(wa * WT[wf][1] / WT[wt][1], 2)} ${label(wt, wa * WT[wf][1] / WT[wt][1])}` : '—');
    const va = parseFloat($('#kcc-vol-amt').value), vf = $('#kcc-vol-from').value, vt = $('#kcc-vol-to').value;
    if (!(va >= 0)) out('volume', '—');
    else { const ml = va * volMl(vf); out('volume', `${num(va, 3)} ${label(vf, va)} = ${num(ml / volMl(vt), 2)} ${label(vt, ml / volMl(vt))}`, friendlyMl(ml)); }
    const ta = parseFloat($('#kcc-t-amt').value), tf = $('#kcc-t-from').value, tt = $('#kcc-t-to').value;
    if (isNaN(ta)) out('temp', '—');
    else {
      let c = tf === 'c' ? ta : tf === 'f' ? (ta - 32) * 5 / 9 : (GAS.find(g => g[0] === Math.round(ta)) || [0, NaN])[1];
      if (isNaN(c)) { out('temp', 'Gas Mark runs from 1 to 9'); return; }
      const gas = GAS.reduce((b, g) => (Math.abs(g[1] - c) < Math.abs(b[1] - c) ? g : b));
      const txt = tt === 'c' ? `${num(c, 0)} °C` : tt === 'f' ? `${num(c * 9 / 5 + 32, 0)} °F` : `Gas Mark ${gas[0]}`;
      const fan = c - 20; out('temp', txt, tt === 'f' ? `Fan oven: about ${num(fan * 9 / 5 + 32, 0)} °F` : `Fan oven: about ${num(fan, 0)} °C`);
    }
  }

  toggle.addEventListener('click', () => {
    if (!body.innerHTML) render();
    body.hidden = false; toggle.hidden = true; toggle.setAttribute('aria-expanded', 'true');
    root.classList.replace('is-collapsed', 'is-expanded');
  });
  body.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-collapse')) { body.hidden = true; toggle.hidden = false; toggle.setAttribute('aria-expanded', 'false'); root.classList.replace('is-expanded', 'is-collapsed'); toggle.focus(); return; }
    if (t.dataset.mode) mode = t.dataset.mode;
    if (t.dataset.cup) cup = t.dataset.cup;
    if (t.dataset.swap) { const a = $(`#kcc-${t.dataset.swap}-from`), b = $(`#kcc-${t.dataset.swap}-to`), v = a.value; a.value = b.value; b.value = v; }
    update();
  });
  body.addEventListener('input', update);
  body.addEventListener('change', update);
})();
