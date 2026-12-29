// Admin → Blog: the post editor (mirrors the Totally Gone Bananas admin). Loads before admin.js, which adds window.admDialog.
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- editor ----------
  const form = $('[data-post-form]');
  if (!form) return;
  const changed = () => form.dispatchEvent(new Event('change', { bubbles: true })); // for the unsaved-changes warning
  $$('[data-count-for]', form).forEach(n => { const f = document.getElementById(n.dataset.countFor); f.addEventListener('input', () => { n.textContent = f.value.length; }); });

  // slug follows the title until edited by hand
  const slug = $('[data-slug]', form), title = $('[data-title]', form), slugPreview = $('[data-slug-preview]', form);
  const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  let slugTouched = !!slug.dataset.touched;
  const showSlug = () => { slugPreview.textContent = slug.value || 'your-slug'; };
  title.addEventListener('input', () => { if (!slugTouched) { slug.value = slugify(title.value); showSlug(); } });
  slug.addEventListener('input', () => {
    slugTouched = true;
    slug.value = slug.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-');
    showSlug();
  });
  slug.addEventListener('blur', () => { slug.value = slug.value.replace(/^-+|-+$/g, ''); showSlug(); });

  // categories: type a new one, it appears ticked (created when the post is saved)
  const newCat = $('[data-new-category]', form), catBox = $('[data-category-box]', form);
  const addCategory = () => {
    const name = newCat.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 40) { newCat.setCustomValidity('Category names need 2 to 40 characters.'); newCat.reportValidity(); return; }
    newCat.setCustomValidity('');
    const id = slugify(name);
    const existing = $$('input[name="categories"], input[name="newCategories"]', catBox).find(i => i.value === id || i.value.toLowerCase() === name.toLowerCase());
    if (existing) existing.checked = true;
    else {
      const label = document.createElement('label');
      label.className = 'adm-choice';
      label.innerHTML = '<input type="checkbox" name="newCategories" checked> ';
      label.firstChild.value = name;
      label.append(name);
      catBox.append(label);
    }
    newCat.value = '';
    changed();
  };
  $('[data-add-category]', form).addEventListener('click', addCategory);
  newCat.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCategory(); } });

  // tags: tick or add custom (comma separated)
  const tagBox = $('[data-tag-box]', form), custom = $('[data-custom-tags]', form), tagErr = $('[data-tag-err]', form), tagCount = $('[data-tag-count]', form);
  const countTags = () => { const n = $$('input[name="tags"]:checked', tagBox).length; tagCount.textContent = n ? `${n} selected` : 'Optional'; };
  const addTags = () => {
    const parts = [...new Set(custom.value.split(',').map(t => t.toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean))];
    if (!parts.length) { tagErr.textContent = 'Enter a tag'; tagErr.hidden = false; return; }
    const bad = parts.filter(t => !/^[a-z0-9][a-z0-9 \-]*$/.test(t) || t.length > 40);
    parts.filter(t => !bad.includes(t)).forEach(t => {
      const hit = $$('input[name="tags"]', tagBox).find(i => i.value === t);
      if (hit) { hit.checked = true; return; }
      const label = document.createElement('label');
      label.className = 'adm-choice';
      label.innerHTML = '<input type="checkbox" name="tags" checked> ';
      label.firstChild.value = t;
      label.append(t);
      tagBox.append(label);
    });
    custom.value = bad.join(', ');
    tagErr.hidden = !bad.length;
    tagErr.textContent = bad.length ? `“${bad[0]}”: letters, numbers, spaces or hyphens only.` : '';
    countTags();
    changed();
  };
  $('[data-add-tags]', form).addEventListener('click', addTags);
  custom.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTags(); } });
  tagBox.addEventListener('change', countTags);

  // body: Visual (contenteditable) and Code (raw HTML) modes share one field
  const editor = $('[data-editor]', form), visual = $('[data-visual]', editor), code = $('[data-code]', editor);
  let mode = 'visual';
  document.execCommand('defaultParagraphSeparator', false, 'p');
  // <style> blocks stay out of the Visual editor (there they'd restyle the admin page and are easy to delete by accident).
  // They're held here, kept at the top of the saved HTML, and edited in Code view.
  let styleBlocks = '';
  const styleNote = document.createElement('p');
  styleNote.className = 'wysiwyg-style-note';
  styleNote.hidden = true;
  visual.parentNode.insertBefore(styleNote, visual);
  const pullStyles = el => {
    const found = [...el.querySelectorAll('style')];
    styleBlocks = found.map(n => n.outerHTML).join('\n');
    found.forEach(n => n.remove());
    styleNote.textContent = found.length ? `This post has ${found.length === 1 ? 'a <style> block' : found.length + ' <style> blocks'}. It's kept when you save. Switch to Code to edit it.` : '';
    styleNote.hidden = !found.length || mode === 'code';
  };
  const visualHtml = () => (styleBlocks ? styleBlocks + '\n' : '') + visual.innerHTML.trim();
  pullStyles(visual);
  code.value = visualHtml();
  const syncToCode = () => { if (mode === 'visual') code.value = visualHtml(); };
  const setMode = m => {
    if (m === mode) return;
    if (m === 'code') { code.value = visualHtml(); code.hidden = false; visual.hidden = true; styleNote.hidden = true; }
    else {
      const tmp = document.createElement('template');
      tmp.innerHTML = code.value;
      mode = m; pullStyles(tmp.content);
      visual.innerHTML = ''; visual.appendChild(tmp.content);
      visual.hidden = false; code.hidden = true;
    }
    mode = m;
    $$('[data-mode]', editor).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    $$('.wysiwyg-toolbar button', editor).forEach(b => { b.disabled = m === 'code'; });
  };
  $$('[data-mode]', editor).forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  const exec = (cmd, val) => { visual.focus(); document.execCommand(cmd, false, val); syncToCode(); refreshToolbar(); };
  $$('[data-cmd]', editor).forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
  $$('[data-cmd]', editor).forEach(b => b.addEventListener('click', () => exec(b.dataset.cmd)));
  $$('[data-block]', editor).forEach(b => {
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => {
      const tag = b.dataset.block;
      const cur = document.queryCommandValue('formatBlock').toLowerCase();
      exec('formatBlock', cur === tag ? '<p>' : `<${tag}>`);
    });
  });
  const linkBtn = $('[data-link]', editor);
  linkBtn.addEventListener('mousedown', e => e.preventDefault());
  // the dialog takes focus, so remember the selection and put it back before editing
  const keepSelection = () => {
    const sel = window.getSelection();
    const range = sel.rangeCount && visual.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    return () => { visual.focus(); if (range) { sel.removeAllRanges(); sel.addRange(range); } };
  };
  linkBtn.addEventListener('click', async () => {
    const sel = window.getSelection();
    const a = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).closest('a');
    const restore = keepSelection();
    const answer = await window.admDialog({ title: 'Link', confirmLabel: 'Set link', fields: [{ label: 'Web address', value: a ? a.getAttribute('href') : 'https://',
      check: v => (v && !/^(https?:\/\/|\/|mailto:|#)/i.test(v) ? 'Links must start with https://, http://, / or mailto:' : '') }] });
    restore();
    if (!answer) return;
    if (answer[0]) exec('createLink', answer[0]); else exec('unlink');
  });
  const imgBtn = $('[data-image]', editor);
  imgBtn.addEventListener('mousedown', e => e.preventDefault());
  imgBtn.addEventListener('click', async () => {
    const restore = keepSelection();
    const answer = await window.admDialog({ title: 'Insert an image', confirmLabel: 'Insert image', fields: [
      { label: 'Image address', value: 'https://', check: v => (/^(https?:\/\/[^\s]+|\/[^\s]+)$/i.test(v) ? '' : 'Enter an address that starts with https:// or /') },
      { label: 'What the image shows (alt text)', value: '' }] });
    restore();
    if (!answer) return;
    const [url, alt] = answer.map(v => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'));
    exec('insertHTML', `<figure><img src="${url}" alt="${alt}"></figure><p><br></p>`);
  });
  const refreshToolbar = () => {
    if (mode !== 'visual') return;
    ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].forEach(c => {
      const b = $(`[data-cmd="${c}"]`, editor);
      try { b.classList.toggle('is-active', document.queryCommandState(c)); } catch (e) {}
    });
    const blk = (document.queryCommandValue('formatBlock') || '').toLowerCase();
    $$('[data-block]', editor).forEach(b => b.classList.toggle('is-active', b.dataset.block === blk));
  };
  visual.addEventListener('input', syncToCode);
  visual.addEventListener('keyup', refreshToolbar);
  visual.addEventListener('mouseup', refreshToolbar);
  document.addEventListener('selectionchange', () => { if (visual.contains(document.activeElement) || document.activeElement === visual) refreshToolbar(); });
  // paste as clean text-ish HTML: keep structure, drop styles
  visual.addEventListener('paste', e => {
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    if (!html) return;
    e.preventDefault();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('style,script,meta,link').forEach(n => n.remove());
    doc.querySelectorAll('*').forEach(n => { [...n.attributes].forEach(a => { if (!['href', 'src', 'alt'].includes(a.name)) n.removeAttribute(a.name); }); });
    document.execCommand('insertHTML', false, doc.body.innerHTML);
    syncToCode();
  });

  // cover: upload or paste a URL, with preview and remove
  const coverMode = $('[data-cover-mode]', form), upWrap = $('[data-cover-upload]', form), urlWrap = $('[data-cover-url]', form);
  const preview = $('[data-cover-preview]', form), previewImg = $('img', preview), removeCover = $('[data-remove-cover]', form), coverErr = $('[data-cover-err]', form);
  const urlInput = $('#post-cover-url', form), fileInput = $('#post-cover', form);
  const clearWrap = $('[data-clear-cover-wrap]', form), previewWrap = $('[data-cover-preview-wrap]', form);
  const showPreview = src => { previewImg.src = src; preview.hidden = false; clearWrap.hidden = false; removeCover.value = ''; };
  $$('[data-cover-tab]', form).forEach(b => b.addEventListener('click', () => {
    const m = b.dataset.coverTab;
    coverMode.value = m;
    upWrap.hidden = m !== 'upload';
    urlWrap.hidden = m !== 'url';
    previewWrap.hidden = m !== 'url';
    $$('[data-cover-tab]', form).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.coverTab === m)));
    coverErr.hidden = true;
  }));
  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { coverErr.textContent = 'Cover must be a JPG, PNG or WebP image.'; coverErr.hidden = false; fileInput.value = ''; return; }
    if (f.size > 4 * 1024 * 1024) { coverErr.textContent = 'Images can be up to 4 MB.'; coverErr.hidden = false; fileInput.value = ''; return; }
    coverErr.hidden = true;
    showPreview(URL.createObjectURL(f));
  });
  const applyUrl = () => {
    const v = urlInput.value.trim();
    coverErr.hidden = true;
    if (!v) return;
    if (!/^(https?:\/\/|\/(?!\/))/i.test(v)) { coverErr.textContent = 'URL must start with https://, http:// or /'; coverErr.hidden = false; return; }
    showPreview(v);
  };
  $('[data-cover-preview-btn]', form).addEventListener('click', applyUrl);
  urlInput.addEventListener('blur', applyUrl);
  $('[data-clear-cover]', form).addEventListener('click', () => {
    preview.hidden = true; clearWrap.hidden = true; previewImg.removeAttribute('src'); removeCover.value = '1'; fileInput.value = ''; urlInput.value = '';
    changed();
  });

  // head JSON: read the file here and send its text
  const hj = $('[data-head-json]', form), hjText = $('[data-head-json-text]', form), hjWrap = $('[data-head-json-attached]', form);
  const hjName = $('[data-head-json-name]', form), hjErr = $('[data-head-json-err]', form), hjRemove = $('[data-remove-head-json]', form);
  hj.addEventListener('change', async () => {
    const f = hj.files[0];
    hjErr.hidden = true;
    if (!f) return;
    const fail = m => { hjErr.textContent = m; hjErr.hidden = false; hj.value = ''; hjText.value = ''; };
    if (f.size > 100000) return fail('Keep the JSON file under 100 KB.');
    if (!/\.json$/i.test(f.name) && !/json/.test(f.type)) return fail('Upload a .json file.');
    const text = await f.text();
    try { JSON.parse(text); } catch (e) { return fail('That file isn’t valid JSON.'); }
    hjText.value = text;
    hjRemove.value = '';
    hjName.textContent = `Attached: ${f.name}`;
    hjWrap.hidden = false;
  });
  $('[data-clear-head-json]', form).addEventListener('click', () => {
    hj.value = ''; hjText.value = ''; hjRemove.value = '1'; hjWrap.hidden = true;
    changed();
  });

  // before sending: copy the editor into the field and check the basics
  const clientErrors = $('[data-client-errors]', form);
  form.addEventListener('submit', e => {
    syncToCode();
    if (mode === 'code') code.value = code.value.trim();
    const errs = [];
    const plain = (mode === 'visual' ? visual.textContent : code.value.replace(/<[^>]+>/g, '')).trim();
    if (!title.value.trim()) errs.push('Give your post a title.');
    if (!plain && !/<(img|iframe|video)\b/i.test(code.value)) errs.push('Write something in the body.');
    if (!hjErr.hidden) errs.push(hjErr.textContent);
    if (!coverErr.hidden) errs.push(coverErr.textContent);
    if (newCat.value.trim()) addCategory();
    if (errs.length) {
      e.preventDefault();
      $('ul', clientErrors).innerHTML = '';
      errs.forEach(m => { const li = document.createElement('li'); li.textContent = m; $('ul', clientErrors).append(li); });
      clientErrors.hidden = false;
      clientErrors.focus();
      clientErrors.scrollIntoView({ block: 'start' });
    }
  });
})();
