import { useEffect, useRef } from 'react';

/**
 * The source of a document, edited by hand, with the agent's latest change lit behind the text. The lit range sits in
 * a mirror under a transparent textarea, so what he types and what the agent writes are one thing on one page.
 */
export function Editor({ text, mark, readOnly, onChange, label }: { text: string; mark: { from: number; len: number } | null; readOnly: boolean; onChange: (t: string) => void; label: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const from = mark ? Math.min(mark.from, text.length) : 0;
  const to = mark ? Math.min(from + mark.len, text.length) : 0;

  const sync = () => { if (area.current && mirror.current) { mirror.current.scrollTop = area.current.scrollTop; mirror.current.scrollLeft = area.current.scrollLeft; } };
  // follow the change: the lit range is scrolled into view while the agent writes
  useEffect(() => {
    if (!mark || !area.current || !mirror.current) return;
    const el = mirror.current.querySelector('mark');
    if (el) { const top = (el as HTMLElement).offsetTop - 80; area.current.scrollTop = Math.max(0, top); sync(); }
  }, [mark?.from, mark?.len, text.length]);

  return (
    <div className="docs-editor">
      <div className="docs-editor__mirror" ref={mirror} aria-hidden>
        {mark && to > from ? <>{text.slice(0, from)}<mark className="docs-editor__mark">{text.slice(from, to)}</mark>{text.slice(to)}{'\n'}</> : <>{text}{'\n'}</>}
      </div>
      <textarea ref={area} className="docs-editor__area" value={text} readOnly={readOnly} spellCheck onScroll={sync} onChange={(e) => onChange(e.target.value)} aria-label={label} />
    </div>
  );
}
