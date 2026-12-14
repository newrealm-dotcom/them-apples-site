// Admin helpers: select-all checkboxes, selection count, confirm dialogs for destructive buttons
(function () {
  document.querySelectorAll('.admin-bulk').forEach(form => {
    const all = form.querySelector('[data-select-all]');
    const boxes = () => [...form.querySelectorAll('input[name="ids"]')];
    const count = form.querySelector('[data-selected-count]');
    const update = () => {
      const n = boxes().filter(b => b.checked).length;
      if (count) count.textContent = n ? `${n} selected` : '';
      if (all) { all.checked = n && n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; }
    };
    all?.addEventListener('change', () => { boxes().forEach(b => { b.checked = all.checked; }); update(); });
    form.addEventListener('change', e => { if (e.target.name === 'ids') update(); });
    form.addEventListener('submit', e => {
      if (!boxes().some(b => b.checked)) { e.preventDefault(); alert('Select at least one item first.'); return; }
      const action = form.querySelector('select[name="action"]')?.value;
      if (action === 'delete' && !confirm('Delete the selected items? This can’t be undone.')) e.preventDefault();
    });
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-confirm]');
    if (btn && !confirm(btn.dataset.confirm)) e.preventDefault();
  });
})();
