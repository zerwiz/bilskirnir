import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Visual, VISUAL_LANGS } from './Visual';
import { openFile, useStore } from '../store';

/** The language of a fenced block and its text, read from the markdown tree (`<pre><code class="language-x">`). */
function fenced(node: any): { lang: string; text: string } | null {
  const code = node?.children?.[0];
  if (code?.tagName !== 'code') return null;
  const cls: string[] = code.properties?.className ?? [];
  const lang = cls.find((c) => String(c).startsWith('language-'))?.slice('language-'.length) ?? '';
  const text = (code.children ?? []).map((c: any) => (c.type === 'text' ? c.value : '')).join('').replace(/\n$/, '');
  return { lang, text };
}

/** An absolute path on a machine (not a page of this hall): it opens in the Files tab. */
const isPath = (href?: string) => !!href && href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/');

/** A picture named by its path: drawn small in the reply, from the hall's file door; a tap opens it in the Files tab. */
function PathImage({ path, alt }: { path: string; alt: string }) {
  const botId = useStore((s) => s.selectedBotId);
  const name = path.split('/').pop() || path;
  if (!botId) return null;
  const src = `/api/hands/file/raw?bot=${encodeURIComponent(botId)}&path=${encodeURIComponent(path)}`;
  return (
    <button type="button" className="inline-image" onClick={() => openFile(path)} aria-label={`Open ${name} in Files`}>
      <img src={src} alt={alt || name} loading="lazy" />
      <span>{name}</span>
    </button>
  );
}

const components: Components = {
  a: ({ node: _n, href, children, ...props }) => (isPath(href)
    ? <button type="button" className="path-link" onClick={() => openFile(href!)} title={`Open ${href} in Files`}>{children}</button>
    : <a {...props} href={href} target="_blank" rel="noreferrer noopener">{children}</a>),
  img: ({ node: _n, src, alt, ...props }) => (typeof src === 'string' && isPath(src)
    ? <PathImage path={src} alt={alt ?? ''} />
    : <img {...props} src={src} alt={alt ?? ''} />),
  table: ({ node: _n, ...props }) => (
    <div className="md-table"><table {...props} /></div>
  ),
  // A fenced chart, html, svg or view block is drawn in place (Visual.tsx); every other block stays code.
  pre: ({ node, ...props }) => {
    const f = fenced(node);
    if (f && VISUAL_LANGS.has(f.lang)) return <Visual lang={f.lang} source={f.text} />;
    return <pre {...props} />;
  },
};

/** Assistant message markdown: paragraphs, lists, blockquotes, inline code, code blocks (screen 02), tables, and inline visuals. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>
    </div>
  );
});
