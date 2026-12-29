// Small HTML helpers for the admin templates (available there as `ui`). Everything they take is escaped here.
const { listHref } = require('./admin-list');
const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// One stroke icon set for the whole admin. 24px grid, currentColor.
const ICONS = {
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  recipe: 'M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM5 18a2 2 0 0 1 2-2h11M9 8h5',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  heart: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z',
  layout: 'M4 5h16v14H4zM4 10h16',
  inbox: 'M4 13l2.5-8h11L20 13v6H4zM4 13h5a3 3 0 0 0 6 0h5',
  chat: 'M4 5h16v11H11l-4 4v-4H4z',
  folder: 'M4 6h6l2 2.5h8V19H4z',
  stack: 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4',
  tag: 'M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.5a3.5 3.5 0 0 1 0 6.4M17.5 15c2.1.7 3.5 2.5 3.5 5',
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  key: 'M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 11h9M18 11v4',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4 4',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  sidebar: 'M4 5h16v14H4zM10 5v14',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  up: 'M12 19V5M6 11l6-6 6 6',
  descend: 'M12 5v14M6 13l6 6 6-6',
  sort: 'M8 10l4-4 4 4M8 14l4 4 4-4',
  logout: 'M14 4h5v16h-5M4 12h11M11 8l4 4-4 4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-3.5 3.5-6 8-6s8 2.5 8 6',
  sliders: 'M4 8h8M16 8h4M4 16h4M12 16h8M14 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.7-5 2.7 1.1-5.5L4 9.7 9.6 9z',
  letter: 'M4 10l8-6 8 6v10H4zM4 10l8 6 8-6',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
};
const icon = (name, size = 18) => `<svg class="adm-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'dots' ? 2.6 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${ICONS[name]}"/></svg>`;

const NAV = [
  { label: null, items: [['/admin', 'Overview', 'home'], ['/admin/analytics', 'Analytics', 'chart']] },
  { label: 'Content', items: [['/admin/recipes', 'Recipes', 'recipe'], ['/admin/posts', 'Blog', 'pen'], ['/admin/our-faves', 'Our Faves', 'heart'], ['/admin/homepage', 'Homepage', 'layout']] },
  { label: 'Moderation', items: [['/admin/review', 'Review queue', 'inbox', 'pending'], ['/admin/comments', 'Comments', 'chat', 'comments'], ['/admin/tips', 'Ratings & tips', 'star'], ['/admin/messages', 'Messages', 'letter', 'unread']] },
  { label: 'Organize', items: [['/admin/categories', 'Recipe categories', 'folder'], ['/admin/blog-categories', 'Blog categories', 'stack'], ['/admin/tags', 'Tags', 'tag']] },
  { label: 'Audience', items: [['/admin/members', 'Members', 'users'], ['/admin/newsletter', 'Newsletter', 'mail']] },
  { label: 'Settings', adminOnly: true, items: [['/admin/users', 'Users & roles', 'key']] },
].map(g => ({ ...g, items: g.items.map(([href, label, ic, badge]) => ({ href, label, icon: ic, badge })) }));
const isActive = (href, path) => (href === '/admin' ? /^\/admin\/?$/.test(path) : path === href || path.startsWith(href + '/'));
function currentPage(path) {
  for (const g of NAV) { const item = g.items.find(i => isActive(i.href, path)); if (item) return { group: g.label, item }; }
  return null;
}

const attrs = (o = {}) => Object.entries(o).map(([k, v]) => (v === false || v === undefined || v === null ? '' : v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join('');
const badge = (tone, text, ic) => `<span class="adm-badge is-${tone}">${ic ? icon(ic, 12) : ''}${esc(text)}</span>`;
const STATUS = {
  published: ['good', 'Published'], pending: ['attention', 'Pending'], draft: ['neutral', 'Draft'], rejected: ['bad', 'Rejected'],
  scheduled: ['attention', 'Scheduled'], approved: ['good', 'Approved'], denied: ['neutral', 'Denied'],
};
const status = s => badge(...(STATUS[s] || ['neutral', s]));
const ROLE = { admin: ['brand', 'Admin'], editor: ['neutral', 'Editor'], member: ['plain', 'Member'] };
const role = r => badge(...(ROLE[r] || ['neutral', r]));

// button or link: { href, label, icon, variant: primary|secondary|quiet|danger, small, ...any attribute }
function button({ href, label, icon: ic, variant = 'secondary', small, ...rest }) {
  const cls = `adm-btn is-${variant}${small ? ' is-small' : ''}`;
  const inner = (ic ? icon(ic, 16) : '') + esc(label);
  return href ? `<a class="${cls}" href="${esc(href)}"${attrs(rest)}>${inner}</a>` : `<button class="${cls}"${attrs({ type: 'button', ...rest })}>${inner}</button>`;
}

// A button that opens a list of actions, using the browser's own popover (Escape and outside clicks close it).
let menuId = 0;
function menu({ label, trigger, cls, entries, align = 'end' }) {
  const id = `adm-menu-${(menuId = (menuId + 1) % 1e9)}`;
  const items = entries.filter(Boolean).map(e => {
    if (e === 'separator') return '<hr>';
    const { label: text, icon: ic, href, danger, ...rest } = e;
    const inner = `${ic ? icon(ic, 16) : ''}<span>${esc(text)}</span>`;
    const a = attrs({ role: 'menuitem', tabindex: '-1', ...rest });
    return href ? `<a class="adm-menu-item" href="${esc(href)}"${a}>${inner}</a>` : `<button type="${rest.name || rest.form ? 'submit' : 'button'}" class="adm-menu-item${danger ? ' is-danger' : ''}"${a}>${inner}</button>`;
  }).join('');
  return `<button type="button" class="${cls}"${attrs({ 'aria-label': label, title: label })} aria-haspopup="menu" aria-expanded="false" popovertarget="${id}">${trigger}</button>`
    + `<div id="${id}" popover role="menu"${attrs({ 'aria-label': label })} class="adm-menu" data-align="${align}">${items}</div>`;
}

// small version of an uploaded photo; other addresses are used as they are
const thumb = url => String(url || '').replace(/^\/photos\/([a-f0-9]{24}\.(?:jpg|png|webp))$/, '/photos/thumb/$1');
const num = n => Number(n || 0).toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
const ET = 'America/New_York';
const year = d => d.toLocaleDateString('en-US', { year: 'numeric', timeZone: ET });
// "Dec 29", with the year when it isn't this one
function date(d) {
  const x = new Date(d);
  return x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: ET, ...(year(x) === year(new Date()) ? {} : { year: 'numeric' }) });
}
const empty = (ic, title, text = '', action = '') => `<div class="adm-empty">${icon(ic, 24)}<p class="adm-empty-title">${esc(title)}</p>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
const stat = (label, value, detail, href) => {
  const inner = `<span class="adm-stat-label">${esc(label)}</span><b>${esc(value)}</b>${detail ? `<span class="adm-stat-detail">${esc(detail)}</span>` : ''}`;
  return `<li class="adm-stat">${href ? `<a href="${esc(href)}">${inner}</a>` : `<div>${inner}</div>`}</li>`;
};
// table heading; with `sort` it becomes a link that sorts by that column, or reverses it
function th(key, label, { list, sort, hide } = {}) {
  if (!list || !sort) return `<th role="columnheader" scope="col" class="is-${key}"><span${hide ? ' class="sr"' : ''}>${esc(label)}</span></th>`;
  const { def, params: p } = list;
  const on = p.sort === sort;
  const href = listHref(def, p, { sort, dir: on ? (p.dir === 'asc' ? 'desc' : 'asc') : def.sorts[sort].dir });
  return `<th role="columnheader" scope="col" class="is-${key} is-sortable"${on ? ` aria-sort="${p.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><a href="${esc(href)}">${esc(label)}${icon(on ? (p.dir === 'asc' ? 'up' : 'descend') : 'sort', 14)}</a></th>`;
}
const check = (label, a) => `<label class="adm-check"><input type="checkbox"${attrs(a)}><span>${esc(label)}</span></label>`;

module.exports = { esc, icon, NAV, isActive, currentPage, badge, status, role, button, menu, thumb, num, plural, date, empty, stat, th, check, attrs };
