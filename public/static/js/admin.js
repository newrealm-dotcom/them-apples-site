// Admin behavior: sidebar, theme, menus, dialogs, toasts, bulk selection, live filters, unsaved-changes warning.
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const adm = $('.adm');
  if (!adm) return;

  // ---------- dialogs: replace the browser's confirm() and prompt() ----------
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  let dialogs = 0;
  // Resolves to true / false, or with `fields` to an array of their values / null when cancelled.
  function dialog({ title, body, confirmLabel, danger, fields }) {
    return new Promise(resolve => {
      const id = `adm-dialog-${++dialogs}`;
      const box = el('dialog', { className: 'adm-dialog' });
      const form = el('form', { method: 'dialog', noValidate: true });
      box.setAttribute('aria-labelledby', id);
      form.append(el('h2', { id, textContent: title }));
      if (body) { box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-describedby', id + '-b'); form.append(el('p', { id: id + '-b', textContent: body })); }
      const inputs = (fields || []).map((f, i) => {
        const input = el('input', { id: `${id}-f${i}`, className: 'adm-input', value: f.value || '' });
        const err = el('div', { className: 'adm-field-error', hidden: true });
        err.setAttribute('role', 'alert');
        form.append(el('div', { className: 'adm-field' }, el('label', { htmlFor: input.id, textContent: f.label }), input, err));
        return { input, err, check: f.check };
      });
      const cancel = el('button', { type: 'button', className: 'adm-btn is-secondary', textContent: 'Cancel' });
      const ok = el('button', { type: 'submit', value: 'ok', className: `adm-btn is-${danger ? 'danger' : 'primary'}`, textContent: confirmLabel });
      form.append(el('div', { className: 'adm-dialog-actions' }, cancel, ok));
      cancel.addEventListener('click', () => box.close(''));
      form.addEventListener('submit', e => {
        e.stopPropagation();
        inputs.forEach(({ input, err, check }) => {
          const message = check ? check(input.value.trim()) : '';
          err.textContent = message; err.hidden = !message;
          if (message) { e.preventDefault(); input.focus(); }
        });
      });
      box.addEventListener('close', () => {
        const yes = box.returnValue === 'ok';
        box.remove();
        resolve(fields ? (yes ? inputs.map(f => f.input.value.trim()) : null) : yes);
      });
      box.append(form);
      adm.append(box);
      box.showModal();
      if (inputs.length) inputs[0].input.select(); else cancel.focus();
    });
  }
  window.admDialog = dialog;

  // ---------- sidebar, phone drawer, theme ----------
  const collapse = $('[data-collapse]');
  collapse.addEventListener('click', () => {
    const on = adm.classList.toggle('is-collapsed');
    document.cookie = `apples_admin_nav=${on ? 'collapsed' : 'open'}; path=/admin; max-age=31536000; samesite=lax`;
    collapse.title = on ? 'Expand sidebar' : 'Collapse sidebar';
    collapse.setAttribute('aria-label', collapse.title);
  });
  const drawer = $('.adm-drawer');
  $('[data-drawer-open]').addEventListener('click', () => drawer.showModal());
  drawer.addEventListener('click', e => { if (e.target === drawer || e.target.closest('a, [data-drawer-close]')) drawer.close(); });

  const themeBtn = $('[data-theme-toggle]');
  const isDark = () => document.documentElement.dataset.theme === 'dark';
  const paintTheme = () => {
    themeBtn.title = isDark() ? 'Switch to light mode' : 'Switch to dark mode';
    themeBtn.setAttribute('aria-label', themeBtn.title);
    $('[data-icon-moon]', themeBtn).hidden = isDark();
    $('[data-icon-sun]', themeBtn).hidden = !isDark();
  };
  themeBtn.addEventListener('click', () => {
    document.documentElement.dataset.theme = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch (e) {}
    paintTheme();
  });
  paintTheme();

  // ---------- menus: native popovers, placed beside their button ----------
  const triggerOf = menu => $(`[popovertarget="${menu.id}"]`);
  const isMenu = n => n.classList && n.classList.contains('adm-menu');
  const itemsOf = menu => $$('[role="menuitem"]', menu);
  let openMenu = null;
  document.addEventListener('beforetoggle', e => {
    const menu = e.target;
    if (!isMenu(menu) || e.newState !== 'open') return;
    const box = triggerOf(menu).getBoundingClientRect(), view = document.documentElement;
    const height = itemsOf(menu).length * 44 + 24;
    const above = box.bottom + height > view.clientHeight && box.top > height;
    const start = menu.dataset.align === 'start';
    menu.style.top = above ? 'auto' : `${box.bottom + 4}px`;
    menu.style.bottom = above ? `${view.clientHeight - box.top + 4}px` : 'auto';
    menu.style.left = start ? `${Math.max(8, box.left)}px` : 'auto';
    menu.style.right = start ? 'auto' : `${Math.max(8, view.clientWidth - box.right)}px`;
  }, true);
  document.addEventListener('toggle', e => {
    if (!isMenu(e.target)) return;
    const open = e.newState === 'open';
    const trigger = triggerOf(e.target);
    if (trigger) trigger.setAttribute('aria-expanded', String(open));
    if (open) { openMenu = e.target; itemsOf(openMenu)[0]?.focus({ preventScroll: true }); } else if (openMenu === e.target) openMenu = null;
  }, true);
  window.addEventListener('scroll', () => openMenu && openMenu.hidePopover(), { passive: true });
  document.addEventListener('keydown', e => {
    if (!openMenu) return;
    const list = itemsOf(openMenu), at = list.indexOf(document.activeElement), n = list.length;
    const to = { ArrowDown: (at + 1) % n, ArrowUp: (at - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); list[to].focus(); } else if (e.key === 'Tab') openMenu.hidePopover();
  });

  // ---------- toasts ----------
  $$('.adm-toast').forEach(t => {
    $('button', t).addEventListener('click', () => t.remove());
    if (t.classList.contains('is-error')) return; // errors stay until dismissed
    let timer;
    const start = () => { timer = setTimeout(() => t.remove(), 6000); };
    const hold = () => clearTimeout(timer);
    t.addEventListener('mouseenter', hold); t.addEventListener('mouseleave', start);
    t.addEventListener('focusin', hold); t.addEventListener('focusout', start);
    start();
  });

  // ---------- selecting rows ----------
  const boxes = () => $$('input[name="ids"]');
  const picked = () => boxes().filter(b => b.checked);
  function refreshBulk() {
    const all = $('[data-select-all]'), bar = $('.adm-bulk');
    if (!bar) return;
    const n = picked().length, total = boxes().length;
    if (all) { all.checked = n > 0 && n === total; all.indeterminate = n > 0 && n < total; all.disabled = !total; }
    boxes().forEach(b => b.closest('tr').classList.toggle('is-selected', b.checked));
    bar.hidden = !n;
    $('.adm-bulk-count', bar).textContent = `${n} selected`;
    $('[data-bulk-status]').textContent = n ? `${n} selected on this page` : '';
  }
  document.addEventListener('change', e => {
    if (e.target.matches('[data-select-all]')) { boxes().forEach(b => { b.checked = e.target.checked; }); refreshBulk(); }
    if (e.target.name === 'ids') refreshBulk();
  });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-clear-picked]')) { boxes().forEach(b => { b.checked = false; }); refreshBulk(); $('[data-select-all]')?.focus(); }
  });
  window.addEventListener('pageshow', refreshBulk);
  refreshBulk();

  // ---------- unsaved changes ----------
  let leaving = false;
  const dirtyForms = new Set($$('form[data-unsaved][data-dirty]'));
  const setDirty = form => {
    dirtyForms.add(form);
    const note = $('[data-save-state]', form);
    if (note) note.textContent = 'Unsaved changes';
  };
  dirtyForms.forEach(setDirty);
  ['input', 'change'].forEach(type => document.addEventListener(type, e => {
    const form = e.target.closest && e.target.closest('form[data-unsaved]');
    if (form) setDirty(form);
  }));
  window.addEventListener('beforeunload', e => { if (dirtyForms.size && !leaving) e.preventDefault(); });
  const askToLeave = () => dialog({ title: 'Leave without saving?', body: 'Your changes on this page will be lost.', confirmLabel: 'Leave page', danger: true });
  document.addEventListener('click', async e => {
    if (!dirtyForms.size || leaving || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest && e.target.closest('a[href]');
    if (!link || link.closest('.wysiwyg-content') || (link.target && link.target !== '_self') || link.origin !== location.origin) return;
    if (link.pathname === location.pathname && link.hash) return;
    e.preventDefault(); e.stopPropagation();
    if (await askToLeave()) { leaving = true; location.href = link.href; }
  }, true);

  // ---------- submitting: confirm first where needed, and never twice ----------
  const quote = t => `“${t}”`;
  function question(btn) {
    const d = btn.dataset;
    if (d.confirm) return { title: d.confirmTitle, body: d.confirm, confirmLabel: d.confirmLabel, danger: d.confirmTone !== 'plain' };
    if (!d.confirmBulk) return null;
    const rows = picked(), n = rows.length, one = n === 1, noun = d.confirmBulk, verb = d.verb || 'Delete';
    const names = rows.map(b => quote(b.dataset.title));
    const live = rows.filter(b => b.dataset.live).length;
    return {
      title: one ? `${verb} ${names[0]}?` : `${verb} ${n} ${noun}s?`,
      body: [
        one ? '' : `${names.slice(0, 3).join(', ')}${n > 3 ? ` and ${n - 3} more` : ''}.`,
        live ? (one ? 'It is live now, and its page will stop working.' : `${live} of them ${live === 1 ? 'is live now, and its page' : 'are live now, and those pages'} will stop working.`) : '',
        d.lost, 'This can’t be undone.'
      ].filter(Boolean).join(' '),
      confirmLabel: `${verb} ${one ? noun : `${n} ${noun}s`}`, danger: true
    };
  }
  let approved = null;
  document.addEventListener('submit', async e => {
    const form = e.target, btn = e.submitter;
    if (e.defaultPrevented || form.method === 'dialog') return;
    if (form.dataset.sending) { e.preventDefault(); return; }
    if (approved !== form) {
      const ask = btn && question(btn);
      const others = [...dirtyForms].some(f => f !== form);
      if (ask || (others && form.method === 'post')) {
        e.preventDefault();
        if (ask && !(await dialog(ask))) { form.dispatchEvent(new Event('adm:cancel')); return; }
        if (others && !(await askToLeave())) return;
        approved = form;
        if (btn && btn.isConnected) form.requestSubmit(btn); else form.requestSubmit();
        approved = null;
        return;
      }
    }
    leaving = true;
    form.dataset.sending = '1';
    adm.setAttribute('aria-busy', 'true');
  });
  // coming back with the Back button must not leave forms stuck
  window.addEventListener('pageshow', () => { leaving = false; approved = null; $$('form[data-sending]').forEach(f => delete f.dataset.sending); adm.removeAttribute('aria-busy'); });

  // role picker: choosing a role asks, then saves
  $$('[data-role-form]').forEach(form => {
    const select = $('select', form), btn = $('button', form), was = select.value;
    form.addEventListener('adm:cancel', () => { select.value = was; });
    select.addEventListener('change', () => {
      if (select.value === was) return;
      const name = form.dataset.name, r = select.value, an = r === 'member' ? 'a' : 'an';
      btn.dataset.confirmTitle = `Make ${name} ${an} ${r}?`;
      btn.dataset.confirmLabel = `Make ${r}`;
      btn.dataset.confirmTone = 'plain';
      btn.dataset.confirm = {
        member: 'They can submit recipes for review, and lose any access to this admin.',
        editor: 'They can publish recipes and posts, review submissions and comments, and see members, messages and newsletter signups.',
        admin: 'They get full control, including deleting content, removing members and changing roles.'
      }[r];
      form.requestSubmit(btn);
    });
  });
  // rows that are edited in place: Save lights up once something changed
  $$('[data-edit-row]').forEach(form => {
    const save = $('[data-save-row]', form), fields = [...form.elements].filter(f => f.matches('.adm-input'));
    const sync = () => { save.disabled = !fields.some(f => f.value !== f.defaultValue); };
    fields.forEach(f => f.addEventListener('input', sync));
    sync();
  });

  // ---------- live filters: update the results without reloading the page ----------
  const filters = $('form.adm-filters'), region = $('[data-results]');
  if (filters && region) {
    let timer = null, request = null;
    const urlFor = () => {
      const qs = new URLSearchParams();
      for (const [k, v] of new FormData(filters)) if (typeof v === 'string' && v.trim()) qs.set(k, v.trim());
      return filters.getAttribute('action') + (String(qs) ? `?${qs}` : '');
    };
    const apply = async () => {
      clearTimeout(timer);
      const url = urlFor();
      if (request) request.abort();
      request = new AbortController();
      region.classList.add('is-busy'); region.setAttribute('aria-busy', 'true');
      try {
        const res = await fetch(url, { signal: request.signal, headers: { Accept: 'text/html' } });
        const next = $('[data-results]', new DOMParser().parseFromString(await res.text(), 'text/html'));
        if (!res.ok || !next) { location.href = url; return; }
        region.innerHTML = next.innerHTML;
        history.replaceState(null, '', url);
        refreshBulk();
        region.classList.remove('is-busy'); region.removeAttribute('aria-busy');
      } catch (err) { if (err.name !== 'AbortError') location.href = url; }
    };
    filters.addEventListener('submit', e => { e.preventDefault(); apply(); });
    filters.addEventListener('input', e => { if (e.target.type === 'search') { clearTimeout(timer); timer = setTimeout(apply, 350); } });
    filters.addEventListener('change', e => { if (e.target.tagName === 'SELECT') apply(); });
  }

  // ---------- analytics ----------
  const range = $('[data-range]');
  if (range) {
    const custom = $$('[data-custom]', range), pick = $('select', range);
    const sync = () => custom.forEach(n => { n.hidden = pick.value !== 'custom'; $$('input', n).forEach(i => { i.disabled = n.hidden; }); });
    pick.addEventListener('change', () => { sync(); if (pick.value !== 'custom') range.requestSubmit(); });
    sync();
  }
  const plot = $('.adm-chart-plot');
  if (plot) {
    const bars = $$('.adm-chart-bars > span', plot), tip = $('.adm-chart-tip', plot), n = bars.length;
    let at = null;
    const show = i => {
      if (at !== null) bars[at].classList.remove('is-at');
      at = i;
      tip.hidden = i === null;
      if (i === null) return;
      const d = bars[i].dataset;
      bars[i].classList.add('is-at');
      tip.children[0].textContent = d.day; tip.children[1].textContent = `${d.views} page views`; tip.children[2].textContent = `${d.users} users`;
      const left = i < n / 2;
      tip.style.left = left ? `${((i + 1) / n) * 100}%` : 'auto';
      tip.style.right = left ? 'auto' : `${((n - i) / n) * 100}%`;
      plot.setAttribute('aria-valuenow', i + 1);
      plot.setAttribute('aria-valuetext', `${d.day}: ${d.views} page views, ${d.users} users`);
    };
    const follow = e => { const b = plot.getBoundingClientRect(); show(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - b.left) / b.width) * n)))); };
    plot.addEventListener('pointermove', follow);
    plot.addEventListener('pointerdown', follow);
    plot.addEventListener('pointerleave', () => show(null));
    plot.addEventListener('focus', () => at === null && show(n - 1));
    plot.addEventListener('blur', () => show(null));
    plot.addEventListener('keydown', e => {
      const from = at === null ? n - 1 : at;
      const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: n - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      show(Math.min(n - 1, Math.max(0, to)));
    });
  }
})();
