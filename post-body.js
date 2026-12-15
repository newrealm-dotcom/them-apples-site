// Blog post bodies.
// New posts are written in the admin Visual/Code editor and saved as HTML.
// Older posts are plain text with light Markdown (## headings, **bold**, lists, links).
// Either way, renderPostBody() returns safe HTML for the post page and the editor.
const sanitizeHtml = require('sanitize-html');

const SANITIZE = {
  allowedTags: ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'a', 'ul', 'ol', 'li',
    'blockquote', 'img', 'figure', 'figcaption', 'hr', 'code', 'pre', 'span', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'iframe', 'video', 'source', 'style'],
  // <style> blocks are kept so staff can style things like a table inside a post. Only editors and admins can write post bodies.
  allowVulnerableTags: true,
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
    iframe: ['src', 'width', 'height', 'title', 'allow', 'allowfullscreen', 'frameborder', 'class'],
    video: ['src', 'controls', 'poster', 'width', 'height', 'playsinline', 'muted', 'loop', 'class'],
    source: ['src', 'type'],
    th: ['scope', 'colspan', 'rowspan'],
    td: ['colspan', 'rowspan'],
    '*': ['class']
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'],
  transformTags: {
    a: (tag, attribs) => {
      const ext = /^https?:\/\//i.test(attribs.href || '') && !/howyoulikethemapples\.com/i.test(attribs.href || '');
      return { tagName: 'a', attribs: ext ? { ...attribs, target: '_blank', rel: 'noopener' } : attribs };
    },
    img: (tag, attribs) => ({ tagName: 'img', attribs: { loading: 'lazy', ...attribs } })
  }
};

const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^(https?:\/\/|\/(?!\/)|#|mailto:)/i.test(u) ? u : '#';

function inlineMd(text) {
  let t = escHtml(text);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => `<img src="${safeUrl(url)}" alt="${alt}">`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => `<a href="${safeUrl(url)}">${label}</a>`);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t;
}

function markdownToHtml(body) {
  const out = [];
  String(body || '').replace(/\r/g, '').split(/\n\s*\n/).forEach(block => {
    block = block.trim();
    if (!block) return;
    const lines = block.split('\n');
    if (/^#{2,3} /.test(lines[0])) {
      const lvl = lines[0].startsWith('### ') ? 3 : 2;
      out.push(`<h${lvl}>${inlineMd(lines[0].replace(/^#{2,3} /, ''))}</h${lvl}>`);
      if (lines.length > 1) out.push(`<p>${inlineMd(lines.slice(1).join(' '))}</p>`);
    } else if (lines.every(l => /^[-*] /.test(l))) {
      out.push('<ul>' + lines.map(l => `<li>${inlineMd(l.slice(2))}</li>`).join('') + '</ul>');
    } else if (lines.every(l => /^\d+[.)] /.test(l))) {
      out.push('<ol>' + lines.map(l => `<li>${inlineMd(l.replace(/^\d+[.)] /, ''))}</li>`).join('') + '</ol>');
    } else if (lines.every(l => /^>/.test(l))) {
      out.push(`<blockquote><p>${inlineMd(lines.map(l => l.replace(/^>\s?/, '')).join(' '))}</p></blockquote>`);
    } else if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(block)) {
      out.push(`<figure>${inlineMd(block)}</figure>`);
    } else {
      out.push(`<p>${lines.map(inlineMd).join('<br>')}</p>`);
    }
  });
  return out.join('\n');
}

const looksLikeHtml = s => /^\s*<(p|h[1-6]|ul|ol|blockquote|figure|div|img|table|pre|hr|iframe|video|style)\b/i.test(String(s || ''));

function renderPostBody(body) {
  return sanitizeHtml(looksLikeHtml(body) ? String(body) : markdownToHtml(body), SANITIZE);
}

const sanitizePostHtml = html => sanitizeHtml(String(html || ''), SANITIZE);
// plain text from HTML; block ends become spaces so "<h2>A</h2><p>B</p>" reads "A B", and entities are decoded
const htmlToText = html => sanitizeHtml(String(html || '').replace(/<\/(p|h[1-6]|li|blockquote|figure|div|tr)>|<br\s*\/?>/gi, '$& '), { allowedTags: [], allowedAttributes: {} })
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();

module.exports = { renderPostBody, sanitizePostHtml, htmlToText, escHtml };
