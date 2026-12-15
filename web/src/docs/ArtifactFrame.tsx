import { useEffect, useRef, useState } from 'react';
import { docsApi } from '../lib/docsApi';

/**
 * An artifact drawn in its sandboxed frame (plan 452 step 3). The frame is an opaque origin (`sandbox="allow-scripts"`
 * with no `allow-same-origin`, and the same in the page's own policy header): it cannot read this page, its cookies or
 * any door of the house, and its policy closes every network road. It can only ask this page, by message, for the two
 * things the bridge offers: its own stored values and one question to the house's model. This page answers with the
 * person's own session, only for a message that came from this frame's window.
 */
export function ArtifactFrame({ id, version, title }: { id: string; version: number; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);

  useEffect(() => {
    const onMsg = async (e: MessageEvent) => {
      const w = ref.current?.contentWindow;
      const m = e.data as { bilskirnir?: string; op?: string; id?: number; key?: string; value?: string; shared?: boolean; prefix?: string; prompt?: string; height?: number } | null;
      if (!w || e.source !== w || !m || m.bilskirnir !== 'artifact') return;
      if (m.op === 'size') { setHeight(Math.max(120, Math.min(4000, Number(m.height) || 240))); return; }
      const answer = (value: unknown, error?: string) => w.postMessage({ bilskirnir: 'answer', id: m.id, value, error }, '*');
      try {
        const shared = m.shared === true;
        if (m.op === 'get') answer(await docsApi.kvGet(id, String(m.key ?? ''), shared));
        else if (m.op === 'set') { await docsApi.kvSet(id, String(m.key ?? ''), String(m.value ?? ''), shared); answer(true); }
        else if (m.op === 'delete') { await docsApi.kvDelete(id, String(m.key ?? ''), shared); answer(true); }
        else if (m.op === 'list') answer(await docsApi.kvList(id, String(m.prefix ?? ''), shared));
        else if (m.op === 'complete') answer(await docsApi.ask(id, String(m.prompt ?? '')));
        else answer(null, 'Unknown request.');
      } catch (err) { answer(null, (err as Error).message); }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [id]);

  return (
    <iframe
      ref={ref}
      key={`${id}:${version}`}
      className="docs-frame"
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src={`/api/docs/${id}/frame?v=${version}`}
      style={{ height }}
    />
  );
}
