// "Share a recipe" form: photo uploads, row lists with Enter/Backspace/paste, step photos,
// titled lists, autosave to this device, and validation before sending.
(function () {
  const form = document.getElementById('recipe-form');
  if (!form) return;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const csrf = form.elements._csrf.value;
  const draftKey = form.dataset.draftKey;
  const MAX_PHOTOS = 12, MAX_BYTES = 4 * 1024 * 1024, TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  let uid = 0;
  const id = () => 'r' + (++uid);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titleCase = s => s.replace(/(^|\s)([a-z])/g, (m, sp, ch) => sp + ch.toUpperCase());
  const linkErr = u => (u && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(u) ? 'Links need to start with http:// or https://' : '');
  const splitList = text => text.split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•▪◦]|\d+[.)]|step\s*\d+[:.)]?)\s*/i, '').trim()).filter(Boolean);

  /* ---------------- state */
  const raw = JSON.parse($('#rf-state').textContent || '{}');
  const serverErrors = JSON.parse($('#rf-errors').textContent || '{}');
  const st = { gallery: [], equipment: [], ingredientGroups: [], stepGroups: [] };
  const errs = {};
  let paste = null; // { kind: 'equipment' | 'ing' | 'step', gid }
  let focusAfter = null;

  function load(v) {
    const row = r => ({ id: id(), text: (r && r.text) || '', url: (r && r.url) || '' });
    st.gallery = (v.gallery || []).filter(g => g && g.url).map(g => ({ id: id(), url: g.url, caption: g.caption || '', status: 'done' }));
    st.equipment = (v.equipment || []).map(row);
    if (!st.equipment.length) st.equipment.push(row());
    st.ingredientGroups = (v.ingredientGroups || []).map(g => ({ id: id(), title: g.title || '', items: (g.items || []).map(row) }));
    if (!st.ingredientGroups.length) st.ingredientGroups.push({ id: id(), title: '', items: [] });
    st.ingredientGroups.forEach(g => { if (!g.items.length) g.items.push(row()); });
    st.stepGroups = (v.stepGroups || []).map(g => ({ id: id(), title: g.title || '', steps: (g.steps || []).map(s => ({ id: id(), text: s.text || '', image: s.image || '', status: s.image ? 'done' : '' })) }));
    if (!st.stepGroups.length) st.stepGroups.push({ id: id(), title: '', steps: [] });
    st.stepGroups.forEach(g => { if (!g.steps.length) g.steps.push({ id: id(), text: '', image: '', status: '' }); });
  }

  /* ---------------- rendering */
  const rowFields = (r, i, kind, label, ph) => `
    <li class="ing-row" data-row="${r.id}">
      <div class="ing-row-fields">
        <input class="field" data-k="text" value="${esc(r.text)}" maxlength="200" placeholder="${esc(ph(i))}" aria-label="${esc(label)} ${i + 1}">
        <input class="field ing-url" data-k="url" type="url" inputmode="url" value="${esc(r.url)}" maxlength="500" placeholder="Link (optional), opens in a new window" aria-label="Link for ${esc(label.toLowerCase())} ${i + 1}" ${errs[r.id] ? 'aria-invalid="true"' : ''}>
        ${errs[r.id] ? `<p class="f-err" role="alert">${esc(errs[r.id])}</p>` : ''}
      </div>
      <button type="button" class="icon-btn danger" data-act="remove" aria-label="Remove ${esc(label.toLowerCase())} ${i + 1}">×</button>
    </li>`;

  const pasteBox = (label) => `
    <div class="pastebox">
      <label for="rf-paste">${esc(label)}</label>
      <textarea id="rf-paste" class="field" rows="6"></textarea>
      <div class="row-actions">
        <button type="button" class="btn btn-red btn-small" data-act="paste-apply" disabled>Add lines</button>
        <button type="button" class="btn btn-ghost btn-small" data-act="paste-cancel">Cancel</button>
      </div>
    </div>`;

  function renderEquipment() {
    const open = paste && paste.kind === 'equipment';
    $('#rf-equipment-list').innerHTML = `
      <ol class="rows-edit" data-list="equipment">${st.equipment.map((r, i) => rowFields(r, i, 'equipment', 'Equipment', n => ['Pie dish', 'Apple corer'][n] || 'Another tool')).join('')}</ol>
      <div class="row-actions">
        <button type="button" class="btn btn-ghost btn-small" data-act="add">Add equipment</button>
        <button type="button" class="btn btn-ghost btn-small" data-act="paste-open">Paste a whole list</button>
      </div>
      ${open ? pasteBox('Paste your equipment list, one per line') : ''}`;
  }

  function renderIngredients() {
    const many = st.ingredientGroups.length > 1;
    $('#rf-ingredient-groups').innerHTML = st.ingredientGroups.map((g, gi) => `
      <div class="ing-edit-group" data-group="${g.id}">
        <div class="f">
          <label for="ig-${g.id}">List title ${gi === 0 ? '<small>(optional)</small>' : ''}</label>
          <div class="ing-edit-title-row">
            <input id="ig-${g.id}" class="field" data-k="title" value="${esc(g.title)}" maxlength="80" placeholder="${gi === 0 ? 'Apple Pie Filling' : 'Crumb Topping'}">
            ${many ? '<button type="button" class="btn btn-ghost btn-small" data-act="remove-group">Remove list</button>' : ''}
          </div>
        </div>
        <ol class="rows-edit">${g.items.map((r, i) => rowFields(r, i, 'ing', g.title || 'Ingredient', n => ['6 Granny Smith Apples', '3/4 Cup Brown Sugar'][n] || 'Another Ingredient')).join('')}</ol>
        <div class="row-actions">
          <button type="button" class="btn btn-ghost btn-small" data-act="add">Add ingredient</button>
          <button type="button" class="btn btn-ghost btn-small" data-act="paste-open">Paste a whole list</button>
        </div>
        ${paste && paste.kind === 'ing' && paste.gid === g.id ? pasteBox('Paste your ingredient list, one per line') : ''}
      </div>`).join('');
  }

  function stepMedia(s) {
    if (!s.image && !s.status) {
      return `<label class="linkbtn attach">+ Add a photo to this step<input type="file" class="sr" data-act="step-file" accept="image/jpeg,image/png,image/webp"></label>`;
    }
    const msg = s.status === 'uploading' ? 'Uploading…' : s.status === 'error' ? esc(s.error) : 'Photo attached';
    return `<div class="step-media ${s.status}"><img src="${esc(s.preview || s.image)}" alt=""><span>${msg}</span>
      <button type="button" class="linkbtn" data-act="step-file-remove">Remove</button></div>`;
  }

  function renderSteps() {
    const many = st.stepGroups.length > 1;
    $('#rf-step-groups').innerHTML = st.stepGroups.map((g, gi) => `
      <div class="ing-edit-group" data-group="${g.id}">
        <div class="f">
          <label for="sg-${g.id}">List title ${gi === 0 ? '<small>(optional)</small>' : ''}</label>
          <div class="ing-edit-title-row">
            <input id="sg-${g.id}" class="field" data-k="title" value="${esc(g.title)}" maxlength="80" placeholder="${gi === 0 ? 'Apple pie' : 'Crumb topping'}">
            ${many ? '<button type="button" class="btn btn-ghost btn-small" data-act="remove-group">Remove list</button>' : ''}
          </div>
        </div>
        <ol class="steps-edit">${g.steps.map((s, i) => `
          <li data-row="${s.id}">
            <span class="step-num" aria-hidden="true">${i + 1}</span>
            <div class="step-body">
              <textarea class="field" data-k="text" rows="2" maxlength="1500" placeholder="${i === 0 ? 'Heat the oven to 375°F and roll out the bottom crust.' : 'What happens next?'}" aria-label="${esc(g.title || 'Steps')} step ${i + 1}">${esc(s.text)}</textarea>
              ${stepMedia(s)}
            </div>
            <div class="step-tools">
              <button type="button" class="icon-btn" data-act="up" aria-label="Move step ${i + 1} up" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="icon-btn" data-act="down" aria-label="Move step ${i + 1} down" ${i === g.steps.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="icon-btn danger" data-act="remove" aria-label="Remove step ${i + 1}">×</button>
            </div>
          </li>`).join('')}</ol>
        <div class="row-actions">
          <button type="button" class="btn btn-ghost btn-small" data-act="add">Add step</button>
          <button type="button" class="btn btn-ghost btn-small" data-act="paste-open">Paste all steps</button>
        </div>
        ${paste && paste.kind === 'step' && paste.gid === g.id ? pasteBox('Paste your steps, one per line (numbers are removed for you)') : ''}
      </div>`).join('');
  }

  function renderGallery() {
    const coverId = (st.gallery.find(u => u.status !== 'error') || {}).id;
    $('#rf-gallery').innerHTML = st.gallery.map((u, i) => `
      <li class="tile ${u.status}" data-row="${u.id}">
        <div class="tile-media">
          <img src="${esc(u.preview || u.url)}" alt="">
          ${u.id === coverId ? '<span class="badge-cover">Cover</span>' : ''}
          ${u.status === 'uploading' ? '<span class="tile-state">Uploading…</span>' : ''}
          ${u.status === 'error' ? `<span class="tile-state err">${esc(u.error)}</span>` : ''}
        </div>
        <input class="field small" data-k="caption" placeholder="Caption (optional)" maxlength="140" value="${esc(u.caption)}" aria-label="Caption for photo ${i + 1}">
        <div class="tile-tools">
          <button type="button" class="icon-btn" data-act="left" aria-label="Move photo ${i + 1} earlier" ${i === 0 ? 'disabled' : ''}>←</button>
          <button type="button" class="icon-btn" data-act="right" aria-label="Move photo ${i + 1} later" ${i === st.gallery.length - 1 ? 'disabled' : ''}>→</button>
          <button type="button" class="icon-btn danger" data-act="remove" aria-label="Remove photo ${i + 1}">×</button>
        </div>
      </li>`).join('');
    updateUploading();
  }

  function renderAll() { renderGallery(); renderEquipment(); renderIngredients(); renderSteps(); }

  function rerender(which, focusId, sel) {
    ({ gallery: renderGallery, equipment: renderEquipment, ing: renderIngredients, step: renderSteps })[which]();
    const target = focusId && document.querySelector(`[data-row="${focusId}"] ${sel || '[data-k="text"]'}`);
    if (target) { target.focus(); if (target.setSelectionRange && target.value) target.setSelectionRange(target.value.length, target.value.length); }
    if (paste) { const t = $('#rf-paste'); if (t && focusAfter !== 'keep') t.focus(); }
    save();
  }

  /* ---------------- photo uploads */
  function checkFile(f) {
    if (!TYPES.includes(f.type)) return `${f.name}: use a JPG, PNG or WebP photo.`;
    if (f.size > MAX_BYTES) return `${f.name} is over 4 MB.`;
    return '';
  }
  function upload(file, item, onDone) {
    item.preview = URL.createObjectURL(file);
    item.status = 'uploading';
    const body = new FormData();
    body.append('file', file);
    fetch('/api/photos', { method: 'POST', headers: { 'x-csrf-token': csrf }, body, credentials: 'same-origin' })
      .then(r => r.json().catch(() => ({ error: 'Upload failed. Remove it and try again.' })).then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (ok && j.url) { item.url = item.image = j.url; item.status = 'done'; }
        else { item.status = 'error'; item.error = j.error || 'Upload failed. Remove it and try again.'; }
      })
      .catch(() => { item.status = 'error'; item.error = 'Upload failed. Check your connection and try again.'; })
      .then(onDone);
  }
  function addPhotos(files) {
    const room = MAX_PHOTOS - st.gallery.length;
    const list = [...files];
    const problems = [];
    list.slice(0, Math.max(0, room)).forEach(f => {
      const p = checkFile(f);
      if (p) return problems.push(p);
      const item = { id: id(), url: '', caption: '', status: 'uploading' };
      st.gallery.push(item);
      upload(f, item, () => renderGallery() || save());
    });
    if (list.length > room) problems.push('You can add up to 12 photos.');
    const e = $('#rf-gallery-err');
    e.textContent = problems.join(' ');
    e.hidden = !problems.length;
    renderGallery();
  }
  function updateUploading() {
    const busy = st.gallery.some(u => u.status === 'uploading') || st.stepGroups.some(g => g.steps.some(s => s.status === 'uploading'));
    $('#rf-uploading').hidden = !busy;
    $$('.rf-submit button[type=submit]').forEach(b => { b.disabled = busy; });
  }

  const drop = $('#rf-dropzone');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files.length) addPhotos(e.dataTransfer.files); });
  $('#rf-files').addEventListener('change', e => { addPhotos(e.target.files); e.target.value = ''; });

  const move = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; };

  $('#rf-gallery').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = st.gallery.findIndex(u => u.id === b.closest('[data-row]').dataset.row);
    if (b.dataset.act === 'remove') st.gallery.splice(i, 1);
    if (b.dataset.act === 'left') move(st.gallery, i, -1);
    if (b.dataset.act === 'right') move(st.gallery, i, 1);
    rerender('gallery');
  });
  $('#rf-gallery').addEventListener('input', e => {
    const u = st.gallery.find(x => x.id === e.target.closest('[data-row]').dataset.row);
    if (u) { u.caption = e.target.value; save(); }
  });

  /* ---------------- row lists (equipment, ingredients, steps) */
  // Each list: where its rows live and how to make a blank one.
  const lists = {
    equipment: { el: '#rf-equipment-list', rows: () => st.equipment, blank: () => ({ id: id(), text: '', url: '' }) },
    ing: { el: '#rf-ingredient-groups', groups: st.ingredientGroups, key: 'items', blank: () => ({ id: id(), text: '', url: '' }) },
    step: { el: '#rf-step-groups', key: 'steps', blank: () => ({ id: id(), text: '', image: '', status: '' }) },
  };
  const groupsOf = kind => (kind === 'ing' ? st.ingredientGroups : st.stepGroups);
  function ctx(kind, target) {
    if (kind === 'equipment') return { rows: st.equipment, group: null };
    const gEl = target.closest('[data-group]');
    const group = groupsOf(kind).find(g => g.id === (gEl && gEl.dataset.group));
    return { rows: group ? group[lists[kind].key] : [], group };
  }

  function applyPaste(kind, rows, text) {
    const lines = splitList(text);
    if (!lines.length) return;
    const kept = rows.filter(r => r.text.trim() || r.image);
    rows.splice(0, rows.length, ...kept, ...lines.map(t => Object.assign(lists[kind].blank(), { text: kind === 'step' ? t : titleCase(t) })));
  }

  Object.keys(lists).forEach(kind => {
    const root = $(lists[kind].el);

    root.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'rf-paste') {
        const n = splitList(t.value).length;
        const b = $('[data-act="paste-apply"]', root);
        b.disabled = !n; b.textContent = n ? `Add ${n} ${n === 1 ? 'line' : 'lines'}` : 'Add lines';
        return;
      }
      const { rows, group } = ctx(kind, t);
      if (t.dataset.k === 'title' && group) group.title = t.value;
      else {
        const rowEl = t.closest('[data-row]');
        const r = rowEl && rows.find(x => x.id === rowEl.dataset.row);
        if (r && t.dataset.k) r[t.dataset.k] = t.value;
      }
      save();
    });

    root.addEventListener('focusout', e => {
      const t = e.target;
      if (kind === 'step' || !(t.dataset.k === 'text' || t.dataset.k === 'title') || !t.value) return;
      const v = titleCase(t.value);
      if (v === t.value) return;
      t.value = v;
      t.dispatchEvent(new Event('input', { bubbles: true }));
    });

    root.addEventListener('keydown', e => {
      const t = e.target;
      if (t.dataset.k !== 'text' || kind === 'step') return;
      const { rows } = ctx(kind, t);
      const i = rows.findIndex(x => x.id === t.closest('[data-row]').dataset.row);
      if (e.key === 'Enter') {
        e.preventDefault();
        const r = lists[kind].blank();
        rows.splice(i + 1, 0, r);
        rerender(kind, r.id);
      } else if (e.key === 'Backspace' && !t.value && rows.length > 1) {
        e.preventDefault();
        rows.splice(i, 1);
        rerender(kind, rows[Math.max(0, i - 1)].id);
      }
    });

    root.addEventListener('paste', e => {
      const t = e.target;
      if (t.dataset.k !== 'text') return;
      const text = (e.clipboardData || window.clipboardData).getData('text');
      const multi = text.split('\n').filter(l => l.trim()).length > 1;
      if (!multi || (kind === 'step' && t.value)) return;
      e.preventDefault();
      const { group } = ctx(kind, t);
      paste = { kind, gid: group && group.id };
      rerender(kind);
      $('#rf-paste').value = text;
      $('#rf-paste').dispatchEvent(new Event('input', { bubbles: true }));
    });

    root.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.act !== 'step-file' || !t.files[0]) return;
      const f = t.files[0];
      const { rows } = ctx(kind, t);
      const s = rows.find(x => x.id === t.closest('[data-row]').dataset.row);
      const p = checkFile(f);
      if (p) { s.status = 'error'; s.error = p; return rerender('step'); }
      upload(f, s, () => rerender('step'));
      rerender('step');
    });

    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b || b.dataset.act === 'step-file') return;
      const act = b.dataset.act;
      const { rows, group } = ctx(kind, b);
      const rowEl = b.closest('[data-row]');
      const i = rowEl ? rows.findIndex(x => x.id === rowEl.dataset.row) : -1;
      let focus = null;
      if (act === 'add') { const r = lists[kind].blank(); rows.push(r); focus = r.id; }
      if (act === 'remove') {
        rows.splice(i, 1);
        if (!rows.length) rows.push(lists[kind].blank());
        focus = rows[Math.max(0, i - 1)].id;
      }
      if (act === 'up') move(rows, i, -1);
      if (act === 'down') move(rows, i, 1);
      if (act === 'step-file-remove') { const s = rows[i]; s.image = ''; s.status = ''; s.preview = ''; }
      if (act === 'remove-group') { const gs = groupsOf(kind); gs.splice(gs.indexOf(group), 1); }
      if (act === 'paste-open') {
        const same = paste && paste.kind === kind && paste.gid === (group && group.id);
        paste = same ? null : { kind, gid: group && group.id };
      }
      if (act === 'paste-cancel') paste = null;
      if (act === 'paste-apply') { applyPaste(kind, rows, $('#rf-paste').value); paste = null; }
      rerender(kind, focus);
    });
  });

  $('#rf-add-ing-group').addEventListener('click', () => {
    const g = { id: id(), title: '', items: [lists.ing.blank()] };
    st.ingredientGroups.push(g);
    renderIngredients();
    $(`#ig-${g.id}`).focus();
    save();
  });
  $('#rf-add-step-group').addEventListener('click', () => {
    const g = { id: id(), title: '', steps: [lists.step.blank()] };
    st.stepGroups.push(g);
    renderSteps();
    $(`#sg-${g.id}`).focus();
    save();
  });

  /* ---------------- tags + counters */
  const tagCount = () => {
    const n = $$('input[name=tags]:checked', form).length;
    $('#rf-tag-count').textContent = n ? `${n} selected` : 'Optional';
  };
  function addTag() {
    const input = $('#rf-tag-in');
    const err = $('#rf-tag-err');
    const tag = input.value.trim().toLowerCase().replace(/\s+/g, ' ');
    let problem = '';
    if (tag.length < 2) problem = 'Tags need at least 2 characters.';
    else if (!/^[a-z0-9 -]+$/.test(tag)) problem = 'Use letters, numbers, spaces, or hyphens.';
    else if ($$('input[name=tags]:checked', form).length >= 15) problem = 'Up to 15 tags.';
    err.textContent = problem; err.hidden = !problem;
    if (problem) return;
    const existing = $$('input[name=tags]', form).find(x => x.value === tag);
    if (existing) existing.checked = true;
    else $('#rf-tagbox').insertAdjacentHTML('beforeend', `<label class="tag-custom"><input type="checkbox" name="tags" value="${esc(tag)}" checked> ${esc(tag)}</label>`);
    input.value = '';
    tagCount(); save();
  }
  $('#rf-tag-add').addEventListener('click', addTag);
  $('#rf-tag-in').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  form.addEventListener('change', e => { if (e.target.name === 'tags') tagCount(); });

  /* ---------------- cuisine (editors only) */
  const cuisine = $('#rf-cuisine-in');
  function pickCuisine(name) {
    let opt = [...cuisine.options].find(o => o.value.toLowerCase() === name.toLowerCase());
    if (!opt) cuisine.add(opt = new Option(name, name));
    cuisine.value = opt.value;
  }
  if (cuisine) {
    const input = $('#rf-cuisine-new'), btn = $('#rf-cuisine-add'), msg = $('#rf-cuisine-err');
    let busy = false;
    const show = text => {
      msg.textContent = text; msg.hidden = !text;
      if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    };
    const ready = () => { btn.disabled = busy || !input.value.trim(); };
    const add = () => {
      if (busy || !input.value.trim()) return;
      busy = true; ready();
      fetch('/api/cuisines', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ name: input.value }), credentials: 'same-origin' })
        .then(r => r.json())
        .then(j => {
          if (!j.name) return show(j.error || 'Couldn’t add that cuisine.');
          pickCuisine(j.name); input.value = ''; show(''); save();
        })
        .catch(() => show('Couldn’t add that cuisine. Refresh the page and try again.'))
        .then(() => { busy = false; ready(); });
    };
    btn.addEventListener('click', add);
    input.addEventListener('input', ready);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  }

  $$('[data-count-for]').forEach(c => {
    const t = document.getElementById(c.dataset.countFor);
    const upd = () => { c.textContent = t.value.length; };
    t.addEventListener('input', upd); upd();
  });

  /* ---------------- autosave to this device */
  const STATIC = ['title', 'description', 'prep_min', 'cook_min', 'serves', 'difficulty', 'best_apple', 'notes', 'adapted_from', 'adapted_url'];
  function snapshot() {
    const v = {};
    STATIC.forEach(k => { if (form.elements[k]) v[k] = form.elements[k].value; });
    if (cuisine) v.cuisine = cuisine.value;
    v.categories = $$('input[name=categories]:checked', form).map(x => x.value);
    v.tags = $$('input[name=tags]:checked', form).map(x => x.value);
    v.gallery = st.gallery.filter(u => u.status === 'done' && u.url).map(u => ({ url: u.url, caption: u.caption }));
    v.equipment = st.equipment.map(r => ({ text: r.text, url: r.url }));
    v.ingredientGroups = st.ingredientGroups.map(g => ({ title: g.title, items: g.items.map(r => ({ text: r.text, url: r.url })) }));
    v.stepGroups = st.stepGroups.map(g => ({ title: g.title, steps: g.steps.map(s => ({ text: s.text, image: s.status === 'done' ? s.image : '' })) }));
    return v;
  }
  let saveTimer = null, stopped = false;
  function save() {
    updateUploading();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (stopped) return;
      try { localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), values: snapshot() })); } catch (e) { /* storage full or blocked */ }
    }, 600);
  }
  form.addEventListener('input', e => { if (!e.target.closest('#rf-equipment-list, #rf-ingredient-groups, #rf-step-groups, #rf-gallery')) save(); });
  form.addEventListener('change', e => { if (e.target.type === 'checkbox') save(); });

  function restoreStatic(v) {
    STATIC.forEach(k => { if (form.elements[k] && v[k] != null) form.elements[k].value = v[k]; });
    if (cuisine && v.cuisine) pickCuisine(v.cuisine);
    $$('input[name=categories]', form).forEach(x => { x.checked = (v.categories || []).includes(x.value); });
    (v.tags || []).forEach(t => {
      if (!$$('input[name=tags]', form).some(x => x.value === t)) $('#rf-tagbox').insertAdjacentHTML('beforeend', `<label class="tag-custom"><input type="checkbox" name="tags" value="${esc(t)}"> ${esc(t)}</label>`);
    });
    $$('input[name=tags]', form).forEach(x => { x.checked = (v.tags || []).includes(x.value); });
    $$('[data-count-for]').forEach(c => { c.textContent = document.getElementById(c.dataset.countFor).value.length; });
    tagCount();
  }

  load(raw);
  if (form.dataset.fresh === '1') {
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (draft && draft.values) {
        load(draft.values);
        restoreStatic(draft.values);
        $('#rf-restored-at').textContent = new Date(draft.at).toLocaleString();
        $('#rf-restored').hidden = false;
      }
    } catch (e) { /* ignore a corrupt draft */ }
  }
  renderAll();
  $('#rf-start-over').addEventListener('click', () => {
    stopped = true;
    try { localStorage.removeItem(draftKey); } catch (e) {}
    location.reload();
  });

  /* ---------------- validate + send */
  form.addEventListener('submit', e => {
    const intent = (e.submitter && e.submitter.value) || 'submit';
    const problems = [];
    Object.keys(errs).forEach(k => delete errs[k]);
    $$('.f-err.js', form).forEach(x => x.remove());
    $$('[aria-invalid].js-invalid', form).forEach(x => { x.removeAttribute('aria-invalid'); x.classList.remove('js-invalid'); });
    const flag = (el, msg) => {
      if (!el) return;
      problems.push(el);
      if (el.matches('input, textarea')) { el.setAttribute('aria-invalid', 'true'); el.classList.add('js-invalid'); }
      const p = document.createElement('p');
      p.className = 'f-err js'; p.setAttribute('role', 'alert'); p.textContent = msg;
      (el.matches('input, textarea') ? el.parentNode : el).appendChild(p);
    };
    const title = form.elements.title;
    if (title.value.trim().length < 2) flag(title, 'Give your recipe a name');
    if (!$$('input[name=categories]:checked', form).length) flag($('#rf-categories .tagbox'), 'Pick at least one category');
    st.equipment.forEach(r => { if (linkErr(r.url)) errs[r.id] = linkErr(r.url); });
    st.ingredientGroups.forEach(g => g.items.forEach(r => { if (linkErr(r.url)) errs[r.id] = linkErr(r.url); }));
    if (intent !== 'draft') {
      if (!st.ingredientGroups.some(g => g.items.some(r => r.text.trim()))) flag($('#rf-ingredient-groups'), 'Add at least one ingredient');
      if (!st.stepGroups.some(g => g.steps.some(s => s.text.trim()))) flag($('#rf-step-groups'), 'Add at least one step');
    }
    if (st.gallery.some(u => u.status === 'error') || st.stepGroups.some(g => g.steps.some(s => s.status === 'error'))) {
      flag($('#rf-gallery'), 'Remove the photos that failed to upload first.');
    }
    if (linkErr(form.elements.adapted_url.value.trim())) flag(form.elements.adapted_url, linkErr(form.elements.adapted_url.value.trim()));
    if (Object.keys(errs).length) {
      renderEquipment(); renderIngredients();
      problems.push(...$$('.ing-url[aria-invalid]', form));
    }
    const formErr = $('#rf-form-err');
    if (problems.length) {
      e.preventDefault();
      formErr.textContent = 'A few things need attention before saving.';
      formErr.hidden = false;
      problems.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      problems[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    formErr.hidden = true;
    const v = snapshot();
    form.elements.gallery_json.value = JSON.stringify(v.gallery);
    form.elements.equipment_json.value = JSON.stringify(v.equipment);
    form.elements.ingredients_json.value = JSON.stringify(v.ingredientGroups);
    form.elements.steps_json.value = JSON.stringify(v.stepGroups);
    stopped = true;
    try { localStorage.removeItem(draftKey); } catch (err) {}
    $$('.rf-submit button[type=submit]', form).forEach(b => { b.disabled = true; });
    if (e.submitter) e.submitter.textContent = 'Saving…';
    // disabled buttons don't submit their value, so carry the intent in a hidden field
    let hidden = form.elements.intent_value;
    if (!hidden) { hidden = document.createElement('input'); hidden.type = 'hidden'; hidden.name = 'intent'; form.appendChild(hidden); }
    hidden.value = intent;
  });

  // server-side errors for list rows: point at the section
  Object.keys(serverErrors).forEach(k => {
    const sec = k.startsWith('equipment') ? '#rf-equipment' : k.startsWith('ingredients.') ? '#rf-ingredients' : null;
    if (sec) $(sec).insertAdjacentHTML('beforeend', `<p class="f-err" role="alert">${esc(serverErrors[k])}</p>`);
  });
  const firstErr = $('.f-err', form);
  if (firstErr && Object.keys(serverErrors).length) firstErr.scrollIntoView({ block: 'center' });
})();
