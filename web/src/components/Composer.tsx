import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Bot } from '@shared/types';
import { api } from '../lib/api';
import { configApi, conversationsApi } from '../lib/configApi';
import type { Catalogue } from '@shared/types';
import { PickList, type PickOption } from './PickList';
import { displayName, useStore } from '../store';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { endCall, isCallActive, startCall, useVoice } from '../voice/call';
import { useDictation } from '../voice/dictation';

const MAX_H = 200;

let catalogueAsk: { at: number; p: Promise<Catalogue> } | null = null;
/** The catalogue for the chip, asked again after a minute; a failed ask is a catalogue that is down, said as such. */
function chipCatalogue(): Promise<Catalogue> {
  if (!catalogueAsk || Date.now() - catalogueAsk.at > 60_000) {
    catalogueAsk = { at: Date.now(), p: configApi.piCatalogue().then((r) => r.catalogue)
      .catch((e): Catalogue => ({ state: 'down', at: null, providers: [], why: (e as Error).message || 'the hall did not answer' })) };
  }
  return catalogueAsk.p;
}

/**
 * The model of this conversation, on pi (plan 259 §15.7): switchable inside it, from the house's catalogue. The first
 * choice follows the agent's own model. When the catalogue is down or not set the chip says so, rather than offering
 * nothing but the agent's model.
 */
function ConversationModel({ bot, onError }: { bot: Bot; onError: (m: string) => void }) {
  const [cat, setCat] = useState<Catalogue | null>(null);
  useEffect(() => {
    let alive = true;
    void chipCatalogue().then((c) => { if (alive) setCat(c); });
    return () => { alive = false; };
  }, [bot.id]);
  const own = bot.piModel ?? 'pi’s default';
  const out = cat && (cat.state === 'down' || cat.state === 'not set');
  const options: PickOption[] = [{ value: '', label: `Agent’s model`, hint: own },
    ...(cat?.providers ?? []).flatMap((p) => p.models.map((m) => ({ value: `${p.id}/${m.id}`, label: m.id, hint: p.id })))];
  if (out) options.push({ value: '__catalogue', label: `Catalogue ${cat.state}: no other model can be chosen`, disabled: true });
  if (bot.conversationModel && !options.some((o) => o.value === bot.conversationModel)) options.push({ value: bot.conversationModel, label: bot.conversationModel, hint: 'not in the catalogue' });
  return (
    <span className={`composer__model${out ? ' is-out' : ''}`} title={out ? `The model catalogue is ${cat.state}: ${cat.why ?? ''}` : 'The model for this conversation'}>
      <PickList label={out ? `Model for this conversation (catalogue ${cat.state})` : 'Model for this conversation'} value={bot.conversationModel ?? ''} placeholder={own}
        options={options}
        onPick={(v) => conversationsApi.model(bot.id, v || null).catch((e) => onError((e as Error).message))} />
      {out && <span className="composer__model-note" role="status">catalogue {cat.state}</span>}
    </span>
  );
}

const drafts = new Map<string, string>();

export function Composer({ bot, running }: { bot: Bot; running: boolean }) {
  const [text, setText] = useState(() => drafts.get(bot.id) ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const setModal = useStore((s) => s.setModal);

  // Per-bot drafts.
  useEffect(() => { setText(drafts.get(bot.id) ?? ''); setError(null); ref.current?.focus(); }, [bot.id]);
  useEffect(() => { drafts.set(bot.id, text); }, [bot.id, text]);

  // Auto-grow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, MAX_H)}px`;
    el.style.overflowY = el.scrollHeight > MAX_H ? 'auto' : 'hidden';
  }, [text]);

  // ⌘I focuses the prompt.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); ref.current?.focus(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true); setError(null);
    try {
      await api.send(bot.id, t);
      setText('');
      drafts.delete(bot.id);
    } catch (e) {
      setError((e as Error).message || 'The word did not reach them');
    } finally {
      setSending(false);
      ref.current?.focus();
    }
  };

  const stop = () => api.interrupt(bot.id).catch((e) => setError(e.message));
  const fresh = () => api.fresh(bot.id).catch((e) => setError(e.message));

  // Dictation: insert the transcript at the cursor.
  const insertText = (t: string) => {
    const el = ref.current;
    setText((cur) => {
      const start = el && document.activeElement === el ? el.selectionStart : cur.length;
      const end = el && document.activeElement === el ? el.selectionEnd : cur.length;
      const before = cur.slice(0, start);
      const after = cur.slice(end);
      const pre = before && !/\s$/.test(before) ? ' ' : '';
      const post = after && !/^\s/.test(after) ? ' ' : '';
      requestAnimationFrame(() => { if (el) { const pos = before.length + pre.length + t.length; el.focus(); el.setSelectionRange(pos, pos); } });
      return before + pre + t + post + after;
    });
  };
  const dictation = useDictation(insertText, setError, bot.voiceLanguage);
  const inCall = useVoice((s) => isCallActive(s) && s.botId === bot.id);

  const hasText = text.trim().length > 0;
  const multiline = text.includes('\n') || (ref.current?.scrollHeight ?? 0) > 30;

  return (
    <div className="composer-area">
      {error && <div className="composer__error">{error} <button type="button" className="link-btn" onClick={() => setError(null)}>Dismiss</button></div>}
      <div className={`composer${multiline ? ' is-multiline' : ''}`}>
        <div className="composer__left">
          <span className="composer__plus-anchor">
            <button type="button" className="composer__btn" onClick={() => setMenu(!menu)} aria-label="More actions" aria-expanded={menu}>
              <Icon name="composer_plus" opacity={0.56} />
            </button>
            {menu && (
              <Menu
                placement="above"
                onClose={() => setMenu(false)}
                items={[
                  { label: 'New conversation', onSelect: fresh },
                  { label: 'Past conversations', onSelect: () => setModal('conversations') },
                  { label: 'Connect apps', onSelect: () => setModal('apps') },
                ]}
              />
            )}
          </span>
          <textarea
            ref={ref}
            className="composer__input"
            rows={1}
            value={text}
            placeholder={`Write to ${displayName(bot)}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}
            aria-label={`Write to ${bot.name}`}
          />
        </div>
        <div className="composer__right">
          {bot.kind !== 'room' && bot.engine === 'pi' && <ConversationModel bot={bot} onError={setError} />}
          {bot.kind !== 'room' && (
            <button
              type="button"
              className={`composer__think${bot.thinkingOff ? ' is-off' : ''}`}
              aria-pressed={bot.thinkingOff}
              title={bot.thinkingOff ? 'Thinking is off for this conversation. Turn it on.' : 'Turn thinking off for this conversation'}
              onClick={() => conversationsApi.thinking(bot.id, !bot.thinkingOff).catch((e) => setError(e.message))}
            >
              {bot.thinkingOff ? 'Thinking off' : 'Thinking on'}
            </button>
          )}
          <button
            type="button"
            className={`composer__btn${dictation.state === 'recording' ? ' is-recording' : dictation.state === 'transcribing' ? ' is-transcribing' : ''}`}
            aria-label={dictation.state === 'recording' ? 'Stop dictation' : 'Dictate'}
            aria-pressed={dictation.state === 'recording'}
            title={dictation.state === 'recording' ? 'Release or click to stop · Esc cancels' : dictation.state === 'transcribing' ? 'Transcribing…' : 'Hold to dictate, or click to start'}
            disabled={dictation.state === 'transcribing'}
            onPointerDown={dictation.onPointerDown}
            onPointerUp={dictation.onPointerUp}
            onKeyDown={dictation.onKeyDown}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Icon name="mic" opacity={0.56} />
          </button>
          {inCall && !hasText ? (
            <button type="button" className="composer__cta is-in-call" onClick={endCall} aria-label="End voice call" title="End voice call">
              <Icon name="voice_a" size={16} />
            </button>
          ) : running && !hasText ? (
            <button type="button" className="composer__cta" onClick={stop} aria-label="Stop" title="Stop">
              <Icon name="stop" size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="composer__cta"
              onClick={hasText ? send : () => startCall(bot.id)}
              disabled={hasText && sending}
              aria-label={hasText ? 'Send' : `Start voice chat with ${bot.name}`}
              title={hasText ? 'Send (Enter)' : 'Speak aloud'}
            >
              <Icon name={hasText ? 'arrow_up' : 'voice_a'} size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
