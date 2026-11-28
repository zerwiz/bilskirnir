import { useCallback, useEffect, useState } from 'react';
import type { Row } from '@shared/types';
import { conversationsApi, type Conversation, type ConversationHit } from '../../lib/configApi';
import { displayName, useSelectedBot, useStore } from '../../store';
import { Icon } from '../Icon';
import { Markdown } from '../Markdown';
import { Modal } from './Modal';
import '../../styles/config.css';

const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** An agent's conversations: the list, a search through the words, and one of them to read. */
export function ConversationsModal() {
  const bot = useSelectedBot();
  const setModal = useStore((s) => s.setModal);
  const close = useCallback(() => setModal(null), [setModal]);
  const [list, setList] = useState<Conversation[] | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ConversationHit[] | null>(null);
  const [open, setOpen] = useState<{ generation: number; rows: Row[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => { if (bot) conversationsApi.list(bot.id).then((r) => setList(r.conversations)).catch((e) => setError(e.message)); }, [bot?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!bot || !query.trim()) { setHits(null); return; }
    let live = true;
    const t = setTimeout(() => conversationsApi.search(bot.id, query).then((r) => { if (live) setHits(r.hits); }).catch((e) => setError(e.message)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [bot?.id, query]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!bot) return null;
  const read = (generation: number) => { setNote(null); conversationsApi.read(bot.id, generation).then(setOpen).catch((e) => setError(e.message)); };

  return (
    <Modal onClose={close} className="conversations" label={`Conversations with ${bot.name}`}>
      <div className="modal__header">
        {open && <button type="button" className="link-btn" onClick={() => setOpen(null)}>All conversations</button>}
        <span className="modal__title">{open ? 'Read only' : `Conversations with ${displayName(bot)}`}</span>
        <button type="button" className="modal__close" onClick={close} aria-label="Close"><Icon name="close" size={14} opacity={0.68} /></button>
      </div>
      <div className="conversations__body">
        {error && <div className="cfg-error" role="alert">{error}</div>}
        {open ? (
          <div className="conversations__read">
            <div className="conversations__keep">
              <a className="cfg-btn cfg-btn--secondary" href={conversationsApi.exportUrl(bot.id, open.generation)} download>Export as a file</a>
              <button type="button" className="cfg-btn cfg-btn--secondary" onClick={() => conversationsApi.remember(bot.id, open.generation).then((r) => setNote(`Written to the well: ${r.line}`)).catch((e) => setError(e.message))}>Remember in the well</button>
            </div>
            {note && <div className="cfg-row__sub" role="status">{note}</div>}
            {open.rows.map((r) => r.body.type === 'message' ? (
              <div key={r.seq} className={`conversations__line is-${r.body.role}`}>
                <div className="cfg-row__sub">{r.body.role === 'user' ? r.body.from?.name ?? 'You' : displayName(bot)} · {when(r.createdAt)}</div>
                <Markdown text={r.body.text} />
              </div>
            ) : r.body.type === 'notice' || r.body.type === 'event' ? <div key={r.seq} className="cfg-row__sub">{r.body.text}</div>
              : r.body.type === 'tool-call' ? <div key={r.seq} className="cfg-row__sub">{r.body.label}</div> : null)}
          </div>
        ) : (
          <>
            <input className="text-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search what was said" aria-label="Search what was said" />
            <div className="panel-card">
              {hits ? (hits.length === 0 ? <div className="panel-empty">Nothing said holds those words.</div> : hits.map((h) => (
                <button type="button" className="cfg-row conversations__item" key={`${h.generation}:${h.seq}`} onClick={() => read(h.generation)}>
                  <span className="cfg-row__text"><span className="cfg-row__title">{h.snippet}</span><span className="cfg-row__sub">{when(h.at)}{h.current ? ' · this conversation' : ''}</span></span>
                </button>
              ))) : !list ? <div className="panel-empty">Loading…</div> : list.length === 0 ? <div className="panel-empty">Nothing has been said yet.</div> : list.map((c) => (
                <button type="button" className="cfg-row conversations__item" key={c.generation} onClick={() => read(c.generation)}>
                  <span className="cfg-row__text">
                    <span className="cfg-row__title">{c.opening || 'No words in it'}</span>
                    <span className="cfg-row__sub">{when(c.lastAt)} · {c.messages} message{c.messages === 1 ? '' : 's'}{c.current ? ' · this conversation' : ''}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
