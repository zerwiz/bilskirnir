import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Visual, VISUAL_LANGS } from './Visual';

/** The language of a fenced block and its text, read from the markdown tree (`<pre><code class="language-x">`). */
function fenced(node: any): { lang: string; text: string } | null {
  const code = node?.children?.[0];
  if (code?.tagName !== 'code') return null;
  const cls: string[] = code.properties?.className ?? [];
  const lang = cls.find((c) => String(c).startsWith('language-'))?.slice('language-'.length) ?? '';
  const text = (code.children ?? []).map((c: any) => (c.type === 'text' ? c.value : '')).join('').replace(/\n$/, '');
  return { lang, text };
}

const components: Components = {
  a: ({ node: _n, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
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
