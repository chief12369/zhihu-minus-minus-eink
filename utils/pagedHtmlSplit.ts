import { parseDocument } from 'htmlparser2';

export interface HtmlPiece {
  key: string;
  html: string;
  /** 同一长段落拆出的分块共享同一个 flow id，落在同一页时可重新合并成完整段 */
  flow?: string;
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const NON_RENDER_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'link',
  'meta',
  'template',
  'head',
  'title',
]);
const WRAPPER_TAGS = new Set(['div', 'section', 'article', 'main']);
const BLOCK_CHILD_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'blockquote',
  'pre',
  'table',
  'hr',
]);

function parseChildren(html: string): any[] {
  try {
    return (
      (parseDocument(html, {
        withStartIndices: true,
        withEndIndices: true,
      } as any) as any)?.children || []
    );
  } catch {
    return [];
  }
}

function splitFragment(html: string): string[] {
  const out: string[] = [];
  const source = html.trim();
  if (!source) return out;
  for (const node of parseChildren(source)) {
    if (node.type === 'text') {
      const text = String(node.data || '').trim();
      if (text) out.push(`<p>${text}</p>`);
      continue;
    }
    if (node.type !== 'tag' && node.type !== 'script' && node.type !== 'style') {
      continue;
    }
    const start = node.startIndex;
    const end = node.endIndex;
    if (typeof start !== 'number' || typeof end !== 'number' || end < start) {
      continue;
    }
    const piece = source.slice(start, end + 1).trim();
    if (!piece) continue;
    const name = String(node.name || '').toLowerCase();
    if (NON_RENDER_TAGS.has(name)) continue;
    const children: any[] = Array.isArray(node.children) ? node.children : [];
    const hasBlockChild = children.some(
      (c) =>
        c.type === 'tag' &&
        BLOCK_CHILD_TAGS.has(String(c.name || '').toLowerCase()),
    );
    if (WRAPPER_TAGS.has(name) && hasBlockChild) {
      // 展开纯布局容器（日报正文整篇包在一个 <div class="main-wrap"> 里），
      // 让里面的段落/图片成为独立块才能真分页。
      const openEnd = piece.indexOf('>');
      const closeTag = `</${name}>`;
      const inner = piece.endsWith(closeTag)
        ? piece.slice(openEnd + 1, piece.length - closeTag.length)
        : piece.slice(openEnd + 1);
      out.push(...splitFragment(inner));
      continue;
    }
    out.push(piece);
  }
  return out;
}

/** 把富文本 HTML 按顶层块切开（自动剥掉 script 并展开布局容器），每块可单独测量高度 */
export function splitTopLevelHtml(html: string): HtmlPiece[] {
  const raw = splitFragment(html);
  if (raw.length === 0) {
    return html ? [{ key: 'h0-0', html }] : [];
  }
  return raw.map((piece, i) => ({ key: `h0-${i}`, html: piece }));
}

export function stripTagsText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

/** 取顶层标签名（用于给测量渲染器注册包裹层） */
export function topLevelTags(pieces: HtmlPiece[]): string[] {
  const set = new Set<string>();
  pieces.forEach((p) => {
    const m = /^<([a-zA-Z][\w:-]*)/.exec(p.html.trim());
    if (m) set.add(m[1].toLowerCase());
  });
  return Array.from(set);
}

/** 在顶层元素的开始标签上注入 data-mkey，供测量包裹层识别 */
export function markTopLevelPiece(html: string, key: string): string {
  const trimmed = html.trim();
  return trimmed.replace(
    /^<([a-zA-Z][\w:-]*)/,
    `<$1 data-mkey="${key}"`,
  );
}

function getOuterWrapper(
  html: string,
): { open: string; close: string; inner: string; tag: string } | null {
  const trimmed = html.trim();
  const m = /^<([a-zA-Z][\w:-]*)([^>]*)>/.exec(trimmed);
  if (!m) return null;
  const open = m[0];
  if (/\/>$/.test(open)) return null;
  const tag = m[1].toLowerCase();
  const close = `</${tag}>`;
  if (!trimmed.toLowerCase().endsWith(close)) return null;
  return {
    open,
    close,
    inner: trimmed.slice(open.length, trimmed.length - close.length),
    tag,
  };
}

/** 把一段内联 HTML 按可见字符数切分，切点处自动闭合/重开内联标签 */
function splitInnerByChars(inner: string, maxChars: number): string[] {
  const parts = inner.split(/(<[^>]+>)/g).filter((p) => p.length > 0);
  const chunks: string[] = [];
  let buf: string[] = [];
  let used = 0;
  let dirty = false;
  const stack: { tag: string; open: string }[] = [];

  const closeAll = () =>
    stack
      .slice()
      .reverse()
      .map((s) => `</${s.tag}>`)
      .join('');
  const openAll = () => stack.map((s) => s.open).join('');
  const fresh = () => {
    buf = [];
    used = 0;
    dirty = false;
    const oa = openAll();
    if (oa) buf.push(oa);
  };
  const flush = () => {
    buf.push(closeAll());
    chunks.push(buf.join(''));
  };

  fresh();
  for (const part of parts) {
    if (part.startsWith('<')) {
      if (/^<\//.test(part)) {
        const name = part
          .slice(2, -1)
          .trim()
          .toLowerCase();
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (stack[i].tag === name) {
            stack.splice(i, 1);
            break;
          }
        }
        buf.push(part);
        dirty = true;
      } else {
        const nameMatch = /^<([a-zA-Z][\w:-]*)/.exec(part);
        const name = nameMatch ? nameMatch[1].toLowerCase() : '';
        const selfClosing = /\/>$/.test(part) || VOID_TAGS.has(name);
        if (name && !selfClosing) stack.push({ tag: name, open: part });
        buf.push(part);
        dirty = true;
      }
      continue;
    }
    const chars = Array.from(part);
    for (let i = 0; i < chars.length; i += 1) {
      if (used >= maxChars) {
        flush();
        fresh();
      }
      buf.push(chars[i]);
      used += 1;
      dirty = true;
      if (
        used >= maxChars * 0.72 &&
        '。！？；!?;'.includes(chars[i])
      ) {
        flush();
        fresh();
      }
    }
  }
  if (dirty) flush();
  return chunks;
}

/** 把单个超长块按字符数拆成多块（保留外层标签与内联标签结构） */
export function splitHtmlBlock(
  html: string,
  maxChars: number,
): string[] | null {
  const limit = Math.max(8, Math.floor(maxChars));
  const wrap = getOuterWrapper(html);
  if (wrap) {
    const innerChunks = splitInnerByChars(wrap.inner, limit);
    if (innerChunks.length <= 1) return null;
    const openNoPid = wrap.open.replace(
      /\sdata-pid\s*=\s*["'][^"']*["']/i,
      '',
    );
    return innerChunks.map(
      (c, i) => `${i === 0 ? wrap.open : openNoPid}${c}${wrap.close}`,
    );
  }
  const chunks = splitInnerByChars(html, limit);
  return chunks.length > 1 ? chunks : null;
}

/** 含标签、含实体的原始可见字符计数（与拆块时的计数口径一致） */
export function rawTextLength(html: string): number {
  return html.replace(/<[^>]+>/g, '').length;
}

/** 给 <p> 追加 class（用于分块续行去掉段后空白） */
export function addHtmlClass(html: string, cls: string): string {
  return html.replace(/^(\s*<p\b)([^>]*?)(>)/i, (m, pre, attrs, close) => {
    if (/class\s*=\s*"([^"]*)"/i.test(attrs)) {
      return `${pre}${attrs.replace(
        /class\s*=\s*"([^"]*)"/i,
        (mm: string, c: string) => `class="${c} ${cls}"`,
      )}${close}`;
    }
    return `${pre}${attrs} class="${cls}"${close}`;
  });
}

/** 合并同一长段的两个 <p> 分块（保留第一块外层属性） */
export function mergePChunks(first: string, next: string): string {
  const am = /^(\s*<p\b[^>]*>)([\s\S]*)(<\/p>\s*)$/i.exec(first);
  const bm = /^(\s*<p\b[^>]*>)([\s\S]*)(<\/p>\s*)$/i.exec(next);
  if (!am || !bm) return first + next;
  return am[1] + am[2] + bm[2] + am[3];
}

/** 按句子边界切分段落内联 HTML（长句超限时才退到逗号/硬切），避免把词语劈开 */
function splitInnerBySentences(
  inner: string,
  minChars: number,
  maxChars: number,
): string[] {
  const parts = inner.split(/(<[^>]+>)/g).filter((p) => p.length > 0);
  const chunks: string[] = [];
  let buf: string[] = [];
  let used = 0;
  let dirty = false;
  let pendingBreak = false;
  const stack: { tag: string; open: string }[] = [];
  const SENTENCE_END = '。！？!?';
  const CLOSERS = '”’」』）】"\'';
  const CLAUSE = '，、；：,;:';

  const closeAll = () =>
    stack
      .slice()
      .reverse()
      .map((s) => `</${s.tag}>`)
      .join('');
  const openAll = () => stack.map((s) => s.open).join('');
  const fresh = () => {
    buf = [];
    used = 0;
    dirty = false;
    pendingBreak = false;
    const oa = openAll();
    if (oa) buf.push(oa);
  };
  const flush = () => {
    buf.push(closeAll());
    chunks.push(buf.join(''));
  };

  fresh();
  for (const part of parts) {
    if (part.startsWith('<')) {
      if (/^<\//.test(part)) {
        const name = part
          .slice(2, -1)
          .trim()
          .toLowerCase();
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (stack[i].tag === name) {
            stack.splice(i, 1);
            break;
          }
        }
        buf.push(part);
        dirty = true;
      } else {
        const nameMatch = /^<([a-zA-Z][\w:-]*)/.exec(part);
        const name = nameMatch ? nameMatch[1].toLowerCase() : '';
        const selfClosing = /\/>$/.test(part) || VOID_TAGS.has(name);
        if (name && !selfClosing) stack.push({ tag: name, open: part });
        buf.push(part);
        dirty = true;
      }
      continue;
    }
    const chars = Array.from(part);
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (pendingBreak && !CLOSERS.includes(ch)) {
        flush();
        fresh();
      }
      if (
        used > 0 &&
        (used >= maxChars ||
          (used >= maxChars * 0.85 && CLAUSE.includes(ch)))
      ) {
        if (
          CLAUSE.includes(ch) ||
          SENTENCE_END.includes(ch) ||
          CLOSERS.includes(ch)
        ) {
          // 标点跟着前一句走，别让下一页开头出现“，”“。”
          buf.push(ch);
          dirty = true;
          flush();
          fresh();
          used = 0;
          continue;
        }
        flush();
        fresh();
      }
      buf.push(ch);
      used += 1;
      dirty = true;
      if (SENTENCE_END.includes(ch) && used >= minChars) {
        pendingBreak = true;
      }
    }
  }
  if (dirty) flush();
  return chunks;
}

/** 按句子把长段落拆成若干块（保留外层标签与内联标签结构） */
export function splitHtmlSentenceChunks(
  html: string,
  minChars: number,
  maxChars: number,
): string[] | null {
  const min = Math.max(8, Math.floor(minChars));
  const max = Math.max(min + 4, Math.floor(maxChars));
  const wrap = getOuterWrapper(html);
  if (wrap) {
    const innerChunks = splitInnerBySentences(wrap.inner, min, max);
    if (innerChunks.length <= 1) return null;
    const openNoPid = wrap.open.replace(
      /\sdata-pid\s*=\s*["'][^"']*["']/i,
      '',
    );
    return innerChunks.map(
      (c, i) => `${i === 0 ? wrap.open : openNoPid}${c}${wrap.close}`,
    );
  }
  const chunks = splitInnerBySentences(html, min, max);
  return chunks.length > 1 ? chunks : null;
}
