// The right sidebar's Files tab (plan 259 §15.10, track D item 6): a path named in a reply, opened in place. Text is
// shown with line numbers, Markdown is set, an image is drawn. The hall reads only the agent's shelf, the home through
// Skrymir, and the hands' own pictures; anything else says plainly why it is not shown.
import { useEffect, useState } from 'react';
import type { Bot } from '@shared/types';
import { api, type HandsFile } from '../lib/api';
import { useStore } from '../store';
import { Markdown } from './Markdown';

const WHERE: Record<string, string> = { shelf: "the agent's shelf", home: 'the home, read by Skrymir', hands: "the hands' pictures" };
const kb = (n?: number) => (n === undefined ? '' : n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`);

export function FilesTab({ bot }: { bot: Bot }) {
  const path = useStore((s) => s.filePath);
  const [file, setFile] = useState<HandsFile | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!path) { setFile(null); return; }
    let live = true;
    setFile(null); setFailed(null);
    api.handsFile(bot.id, path).then((f) => live && setFile(f)).catch((e) => {
      // say which read failed and why, in the API's own words when it gave any
      const why = (e as Error).message && !/^Failed to fetch$/i.test((e as Error).message) ? (e as Error).message : 'the hall did not answer at /api/hands/file';
      if (live) setFailed(`The file could not be read: ${why}. Open it again from the reply.`);
    });
    return () => { live = false; };
  }, [bot.id, path]);

  if (!path) {
    return <div className="files-tab__state">No file open. A path in a reply opens here.</div>;
  }
  const name = path.split('/').pop() || path;
  return (
    <section className="files-tab" aria-label={`File ${name}`}>
      <header className="files-tab__head">
        <div className="files-tab__name" title={path}>{name}</div>
        <div className="files-tab__meta">{path}{file?.where ? ` · ${WHERE[file.where]}` : ''}{file?.size !== undefined ? ` · ${kb(file.size)}` : ''}</div>
      </header>
      {failed ? (
        <div className="files-tab__state is-down" role="alert">{failed}</div>
      ) : !file ? (
        <div className="files-tab__state" aria-busy="true">Opening…</div>
      ) : file.state !== 'ok' ? (
        <div className={`files-tab__state is-${file.state}`} role="status">{file.error}</div>
      ) : file.kind === 'image' ? (
        <img className="files-tab__image" src={file.src} alt={name} />
      ) : file.kind === 'binary' ? (
        <div className="files-tab__state">Not text. <a href={file.src} download={name}>Download {name}</a></div>
      ) : file.kind === 'markdown' ? (
        <div className="files-tab__prose"><Markdown text={file.body ?? ''} /></div>
      ) : (
        <pre className="files-tab__code" tabIndex={0} aria-label={`The text of ${name}`}>
          {(file.body ?? '').split('\n').map((line, i) => (
            <span key={i} className="files-tab__line"><span className="files-tab__no" aria-hidden="true">{i + 1}</span>{line || ' '}{'\n'}</span>
          ))}
        </pre>
      )}
      {file?.note && <div className="files-tab__state">{file.note}</div>}
    </section>
  );
}
