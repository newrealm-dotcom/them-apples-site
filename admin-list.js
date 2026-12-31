// URL state for admin lists: search, filters, sorting and paging (same rules as the Totally Gone Bananas admin).
const PER_PAGE = 25;
// Larger page sizes, for lists marked `resizable`. Kept in the URL as "show".
const PAGE_SIZES = ['50', '100', '200', 'all'];
const STATUS_NAMES = { published: 'Published', pending: 'Pending', draft: 'Draft', rejected: 'Rejected' };
const pickNames = keys => Object.fromEntries(keys.map(k => [k, STATUS_NAMES[k]]));

// sorts: the first one is the default. `col` is SQL and only ever comes from this file.
const postList = path => ({
  path, noun: 'post', search: 'Search post titles',
  sorts: { updated: { col: 'p.updated_at', dir: 'desc' }, title: { col: 'lower(p.title)', dir: 'asc' }, status: { col: 'p.status', dir: 'asc' } },
  filters: { status: { label: 'Status', all: 'All statuses', options: pickNames(['published', 'draft']) } },
});
const LISTS = {
  recipes: {
    path: '/admin/recipes', noun: 'recipe', search: 'Search recipe titles', resizable: true,
    sorts: { updated: { col: 'r.updated_at', dir: 'desc' }, title: { col: 'lower(r.title)', dir: 'asc' } },
    filters: {
      status: { label: 'Status', all: 'All statuses', options: STATUS_NAMES },
      plan: { label: 'Access', all: 'All access', options: { free: 'Free', members: 'Members only' } },
    },
  },
  posts: postList('/admin/posts'),
  faves: { ...postList('/admin/our-faves'), noun: 'fave', search: 'Search fave titles' },
  members: { path: '/admin/members', noun: 'member', search: 'Search members', sorts: { joined: { col: 'u.created_at', dir: 'desc' }, name: { col: 'lower(u.username)', dir: 'asc' } }, filters: {} },
  users: {
    path: '/admin/users', noun: 'user', search: 'Search usernames or emails',
    sorts: { joined: { col: 'u.created_at', dir: 'desc' }, name: { col: 'lower(u.username)', dir: 'asc' } },
    filters: { role: { label: 'Role', all: 'All roles', options: { admin: 'Admins', editor: 'Editors', member: 'Members' } } },
  },
  newsletter: { path: '/admin/newsletter', noun: 'signup', search: 'Search email addresses', sorts: { joined: { col: 's.created_at', dir: 'desc' }, email: { col: 'lower(s.email)', dir: 'asc' } }, filters: {} },
  tips: {
    path: '/admin/tips', noun: 'rating', search: 'Search members, recipes or tips', sorts: { added: { col: 'ra.created_at', dir: 'desc' } },
    filters: { tip: { label: 'Tips', all: 'With or without a tip', options: { yes: 'With a tip' } } },
  },
  messages: {
    path: '/admin/messages', noun: 'message', search: 'Search messages', sorts: { added: { col: 'm.created_at', dir: 'desc' } },
    filters: { state: { label: 'State', all: 'Read and unread', options: { unread: 'Unread', read: 'Read' } } },
  },
};
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function parseList(def, query) {
  const get = k => (typeof query[k] === 'string' ? query[k] : '');
  const sort = has(def.sorts, get('sort')) ? get('sort') : Object.keys(def.sorts)[0];
  const show = def.resizable && PAGE_SIZES.includes(get('show')) ? get('show') : '';
  return {
    q: get('q').trim().slice(0, 100),
    filters: Object.fromEntries(Object.entries(def.filters).map(([name, f]) => [name, has(f.options, get(name)) ? get(name) : ''])),
    sort,
    dir: ['asc', 'desc'].includes(get('dir')) ? get('dir') : def.sorts[sort].dir,
    page: /^\d{1,6}$/.test(get('page')) ? Math.max(1, Number(get('page'))) : 1,
    perPage: show === 'all' ? 'all' : Number(show || PER_PAGE),
  };
}
// only the sort settings that differ from the default
function sortParams(def, p) {
  return {
    ...(p.sort !== Object.keys(def.sorts)[0] ? { sort: p.sort } : {}),
    ...(p.dir !== def.sorts[p.sort].dir ? { dir: p.dir } : {}),
  };
}
// the same list with some settings changed; anything but a page change goes back to page 1
function listHref(def, params, change = {}) {
  const next = { ...params, page: 1, ...change };
  const qs = new URLSearchParams();
  if (next.q) qs.set('q', next.q);
  for (const name of Object.keys(def.filters)) if (next.filters[name]) qs.set(name, next.filters[name]);
  for (const [k, v] of Object.entries(sortParams(def, next))) qs.set(k, v);
  if (next.perPage !== PER_PAGE) qs.set('show', String(next.perPage));
  if (next.page > 1) qs.set('page', String(next.page));
  const s = qs.toString();
  return def.path + (s ? `?${s}` : '');
}
const isFiltered = p => !!(p.q || Object.values(p.filters).some(Boolean));
const contains = q => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

module.exports = { LISTS, PER_PAGE, PAGE_SIZES, parseList, sortParams, listHref, isFiltered, contains };
