// Allow-list renderer: TipTap/ProseMirror JSON -> React elements. Server- and client-safe.
// Unknown node/mark types are dropped; URLs are scheme-checked; embeds are rebuilt from a parsed
// video ID, so no user-controlled HTML, attribute or iframe URL ever reaches the DOM.
import { createElement as h, Fragment } from 'react';

export function safeHref(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (/^(https?:\/\/|mailto:)/i.test(s)) return s.slice(0, 2000);
  if (/^\/(?!\/)/.test(s)) return s.slice(0, 2000);
  return null;
}
export function safeImg(u) {
  if (typeof u !== 'string') return null;
  return /^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim().slice(0, 2000) : null;
}
export function youtubeId(src) {
  if (typeof src !== 'string') return null;
  const m = src.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function marks(node, child, key) {
  let el = child;
  for (const m of node.marks || []) {
    switch (m.type) {
      case 'bold': el = h('strong', { key }, el); break;
      case 'italic': el = h('em', { key }, el); break;
      case 'underline': el = h('u', { key }, el); break;
      case 'strike': el = h('s', { key }, el); break;
      case 'code': el = h('code', { key }, el); break;
      case 'link': {
        const href = safeHref(m.attrs?.href);
        if (href) el = h('a', { key, href, rel: 'noopener noreferrer nofollow ugc', target: href.startsWith('/') ? undefined : '_blank' }, el);
        break;
      }
      default: break;
    }
  }
  return el;
}

function kids(node, depth) {
  return (node.content || []).map((c, i) => render(c, i, depth + 1));
}

function render(node, key, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return null;
  switch (node.type) {
    case 'doc': return h(Fragment, { key }, kids(node, depth));
    case 'text': return marks(node, typeof node.text === 'string' ? node.text : '', key);
    case 'paragraph': return h('p', { key }, kids(node, depth));
    case 'heading': {
      const lvl = Math.min(Math.max(Number(node.attrs?.level) || 2, 2), 4);
      return h('h' + lvl, { key }, kids(node, depth));
    }
    case 'bulletList': return h('ul', { key }, kids(node, depth));
    case 'orderedList': return h('ol', { key, start: Number(node.attrs?.start) > 1 ? Number(node.attrs.start) : undefined }, kids(node, depth));
    case 'listItem': return h('li', { key }, kids(node, depth));
    case 'blockquote': return h('blockquote', { key }, kids(node, depth));
    case 'codeBlock': {
      const text = (node.content || []).map((c) => (typeof c.text === 'string' ? c.text : '')).join('');
      return h('pre', { key }, h('code', null, text));
    }
    case 'hardBreak': return h('br', { key });
    case 'horizontalRule': return h('hr', { key });
    case 'image': {
      const src = safeImg(node.attrs?.src);
      return src ? h('img', { key, src, alt: String(node.attrs?.alt || '').slice(0, 300), loading: 'lazy', decoding: 'async' }) : null;
    }
    case 'youtube': {
      const id = youtubeId(node.attrs?.src);
      return id ? h('div', { key, className: 'embed' }, h('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${id}`, title: 'Embedded video', loading: 'lazy',
        allow: 'accelerometer; encrypted-media; gyroscope; picture-in-picture', allowFullScreen: true,
        referrerPolicy: 'strict-origin-when-cross-origin', sandbox: 'allow-scripts allow-same-origin allow-presentation',
      })) : null;
    }
    case 'table': return h('table', { key }, h('tbody', null, kids(node, depth)));
    case 'tableRow': return h('tr', { key }, kids(node, depth));
    case 'tableHeader':
    case 'tableCell': {
      const span = (v) => (Number(v) > 1 && Number(v) < 50 ? Number(v) : undefined);
      return h(node.type === 'tableHeader' ? 'th' : 'td', { key, colSpan: span(node.attrs?.colspan), rowSpan: span(node.attrs?.rowspan) }, kids(node, depth));
    }
    default: return null;
  }
}

export function StoryBody({ doc }) {
  return h('div', { className: 'prose' }, render(doc && doc.type === 'doc' ? doc : { type: 'doc', content: [] }, 'root'));
}
