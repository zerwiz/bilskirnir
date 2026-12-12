import { useEffect, useState } from 'react';
import type { CardBody, Row } from '@shared/types';
import { api, openPopup } from '../../lib/api';
import { useStore } from '../../store';
import { Icon } from '../Icon';
import { ToolkitLogo } from '../ToolkitLogo';

type Card<K extends CardBody['card']> = Extract<CardBody, { card: K }>;

function useBusy() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message || 'Something broke'); } finally { setBusy(null); }
  };
  return { busy, error, run };
}

const prettyTool = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const KNOWN: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', hubspot: 'HubSpot', linkedin: 'LinkedIn', youtube: 'YouTube', clickup: 'ClickUp', googledocs: 'Google Docs', googledrive: 'Google Drive', googlesheets: 'Google Sheets', googlecalendar: 'Google Calendar', googletasks: 'Google Tasks', googlemeet: 'Google Meet' };
/** "googlecalendar" → "Google Calendar", "slack" → "Slack". */
export const humanizeToolkit = (slug: string) => KNOWN[slug.toLowerCase()] ?? slug.replace(/^(google|microsoft)(?=\w)/i, '$1 ').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// ---------------- approval ----------------

const APPROVAL_OUTCOME: Record<string, string> = { allowed: 'Allowed once', always: 'Always allowed', denied: 'Not allowed', expired: 'Expired' };

/** On the desktop handover card, once allowed: the same "Take back my desktop" the Preview tab has. */
function TakeBackDesktop({ botId }: { botId: string }) {
  const { busy, error, run } = useBusy();
  const [said, setSaid] = useState<string | null>(null);
  return (
    <div className="card__actions card__actions--take-back">
      {said ? <div className="card__outcome" role="status">{said}</div> : (
        <button type="button" className="btn btn--secondary card__take-back" disabled={!!busy}
          onClick={() => run('take', async () => setSaid((await api.handsTakeBackDesktop(botId)).said))}>Take back my desktop</button>
      )}
      {error && <div className="card__error">{error}</div>}
    </div>
  );
}

export function ApprovalCard({ body, botId }: { body: Card<'approval'>; botId?: string }) {
  const { busy, error, run } = useBusy();
  const pending = body.status === 'pending';
  const decide = (d: 'allow' | 'always' | 'deny') => run(d, () => api.approve(body.approvalId, d));
  const name = body.toolkit ? humanizeToolkit(body.toolkit) : prettyTool(body.tool);
  return (
    <div className={`card approval-card${pending ? '' : ' is-resolved'}`}>
      <div className="card__head">
        <ToolkitLogo name={name} logo={body.toolkit ? `https://logos.composio.dev/api/${body.toolkit.toLowerCase()}` : undefined} size={44} />
        <div className="card__titles">
          <div className="card__title">{body.title}</div>
          <div className="card__sub">{name}</div>
        </div>
      </div>
      {body.detail && <div className="card__body">{body.detail}</div>}
      {pending ? (
        <>
          <div className="card__actions">
            <button type="button" className="btn btn--secondary" disabled={!!busy} onClick={() => decide('deny')}>Don't allow</button>
            {!body.once && <button type="button" className="btn btn--secondary" disabled={!!busy} onClick={() => decide('always')}>Always allow</button>}
            <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => decide('allow')}>Allow</button>
          </div>
          {error && <div className="card__error">{error}</div>}
        </>
      ) : (
        <div className={`card__outcome is-${body.status}`}>
          <Icon name={body.status === 'denied' || body.status === 'expired' ? 'close' : 'check'} size={12} opacity={0.7} />
          {APPROVAL_OUTCOME[body.status] ?? body.status}
        </div>
      )}
      {!pending && body.status === 'allowed' && body.tool === 'desktop_handover' && botId && <TakeBackDesktop botId={botId} />}
    </div>
  );
}

// ---------------- question ----------------

export function QuestionCard({ row, body }: { row: Row; body: Card<'question'> }) {
  const { busy, error, run } = useBusy();
  const pending = body.status === 'pending';
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return (
    <div className={`card question-card${pending ? '' : ' is-resolved'}`}>
      <div className="question-card__head">
        <div className="question-card__q">{body.question}</div>
        <div className="question-card__hint">{pending ? 'Pick an option or reply in your own words' : body.status === 'dismissed' ? 'Skipped' : 'Answered'}</div>
      </div>
      <div className="question-card__options">
        {body.options.map((opt, i) => {
          const chosen = body.answer === opt;
          return (
            <button
              key={i}
              type="button"
              className={`question-option${chosen ? ' is-chosen' : ''}`}
              disabled={!pending || !!busy}
              onClick={() => run(String(i), () => api.answer(row.botId, row.seq, opt))}
            >
              <span className="question-option__key">{letters[i] ?? i + 1}</span>
              <span className="question-option__label">{opt}</span>
              {chosen && <Icon name="check" size={12} opacity={0.6} style={{ marginLeft: 'auto', marginTop: 6 }} />}
            </button>
          );
        })}
      </div>
      {pending && (
        <div className="question-card__foot">
          <button type="button" className="link-btn" disabled={!!busy} onClick={() => run('dismiss', () => api.dismiss(row.botId, row.seq))}>Skip</button>
        </div>
      )}
      {error && <div className="card__error">{error}</div>}
    </div>
  );
}

// ---------------- connect ----------------

export function ConnectCard({ row, body }: { row: Row; body: Card<'connect'> }) {
  const { busy, error, run } = useBusy();
  const [waiting, setWaiting] = useState(false);
  const connectionsVersion = useStore((s) => s.connectionsVersion);
  const pending = body.status === 'pending';

  // Leave the "waiting" state once the server reports a connection change or the card resolves.
  useEffect(() => { setWaiting(false); }, [connectionsVersion, body.status]);

  const connect = () => run('connect', async () => {
    const popup = openPopup('about:blank');
    try {
      const { redirectUrl } = await api.connect(body.toolkit, row.botId, row.seq);
      if (popup) popup.location.href = redirectUrl; else window.open(redirectUrl, '_blank');
      setWaiting(true);
    } catch (e) { popup?.close(); throw e; }
  });

  return (
    <div className={`card connect-card${pending ? '' : ' is-resolved'}`}>
      <div className="card__head">
        <ToolkitLogo name={body.toolkitName} logo={body.logo} size={44} />
        <div className="card__titles">
          <div className="card__title">Connect {body.toolkitName}</div>
          <div className="card__sub">{body.reason}</div>
        </div>
      </div>
      {pending ? (
        <>
          <div className="card__actions">
            <button type="button" className="btn btn--secondary" disabled={!!busy} onClick={() => run('skip', () => api.dismiss(row.botId, row.seq))}>Skip</button>
            <button type="button" className="btn btn--primary" disabled={!!busy} onClick={connect}>{waiting ? 'Waiting for sign-in…' : 'Connect'}</button>
          </div>
          {error && <div className="card__error">{error}</div>}
        </>
      ) : (
        <div className={`card__outcome is-${body.status}`}>
          <Icon name={body.status === 'connected' ? 'check' : 'close'} size={12} opacity={0.7} />
          {body.status === 'connected' ? `${body.toolkitName} connected` : 'Skipped'}
        </div>
      )}
    </div>
  );
}

// ---------------- draft (screen 02) ----------------

const CHANNEL_LABEL: Record<string, string> = { email: 'Email', slack: 'Slack', message: 'Chat' };

const DRAFT_LABEL: Record<string, string> = { email: 'Email', post: 'Post', message: 'Message', slack: 'Slack' };

/**
 * The house's draft block (plan 259 track D, item 4): the agent's draft, editable in place. "Send my edits" gives his
 * words back to the agent as his own; an email is handed to the letters gate, which shows him the exact letter and
 * sends it only on his yes. Nothing here sends.
 */
export function HouseDraftCard({ row, body }: { row: Row; body: Card<'draft'> }) {
  const { busy, error, run } = useBusy();
  const botName = useStore((s) => s.bots.find((b) => b.id === row.botId)?.name) ?? 'the agent';
  const open = body.status === 'pending' || body.status === 'edited';
  const [to, setTo] = useState(body.to);
  const [subject, setSubject] = useState(body.subject ?? '');
  const [text, setText] = useState(body.text);
  useEffect(() => { setTo(body.to); setSubject(body.subject ?? ''); setText(body.text); }, [body.to, body.subject, body.text]);
  const changed = text !== body.text || to !== body.to || subject !== (body.subject ?? '');
  const email = body.channel === 'email';
  const draft = { text, to, subject: email ? subject : body.subject };
  const id = `draft-${row.botId}-${row.seq}`;
  return (
    <section className={`card draft-block${open ? '' : ' is-resolved'}`} aria-labelledby={`${id}-head`}>
      <div className="draft-block__head">
        <span id={`${id}-head`} className="draft-block__kind">{DRAFT_LABEL[body.channel] ?? 'Draft'} · draft</span>
        <span className="draft-block__note">Nothing is sent from here</span>
      </div>
      <div className="draft-block__fields">
        <label className="draft-block__field">
          <span>{email ? 'To' : 'For'}</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} disabled={!open || !!busy} />
        </label>
        {email && (
          <label className="draft-block__field">
            <span>Subject</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!open || !!busy} />
          </label>
        )}
        <label className="draft-block__field draft-block__field--text">
          <textarea aria-label="The words of the draft" value={text} onChange={(e) => setText(e.target.value)} disabled={!open || !!busy} rows={Math.min(16, Math.max(4, text.split('\n').length + 1))} />
        </label>
      </div>
      {open ? (
        <div className="draft-block__actions">
          <button type="button" className="btn btn--secondary" disabled={!!busy} onClick={() => run('discard', () => api.draftDiscard(row.botId, row.seq))}>Close the draft unsent</button>
          <button type="button" className="btn btn--secondary" disabled={!!busy || !changed} onClick={() => run('edit', () => api.draftEdit(row.botId, row.seq, draft))}>Send my edits to {botName}</button>
          {email && (
            <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => run('hand', () => api.draftHand(row.botId, row.seq, draft))}>
              {busy === 'hand' ? 'Handing to the letters gate…' : 'Hand to the letters gate for my yes'}
            </button>
          )}
        </div>
      ) : (
        <div className={`draft-block__outcome is-${body.status}`}>
          {body.status === 'handed' ? 'Handed to the letters gate. It is sent only when you say yes there.'
            : body.status === 'discarded' ? 'Closed unsent.'
            // the hall never sends: only the letters gate can, and only it can say so
            : body.status === 'sent' ? 'Sent by the letters gate.'
            : `Status: ${body.status}`}
        </div>
      )}
      {body.status === 'edited' && open && <p className="draft-block__said">Your edits went to {botName}.</p>}
      {body.gate && <p className={`draft-block__said${body.status === 'handed' ? '' : ' is-refused'}`} role="status">{body.gate}</p>}
      {error && <p className="draft-block__said is-refused" role="alert">{error}</p>}
    </section>
  );
}

export function DraftCard({ body }: { body: Card<'draft'> }) {
  const { busy, error, run } = useBusy();
  const user = useStore((s) => s.user);
  const pending = body.status === 'pending';
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(body.text); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* ignore */ } };
  const handle = user?.email ? `@${user.email.split('@')[0]}` : '';
  return (
    <div className={`card draft-card${pending ? '' : ' is-resolved'}`}>
      <div className="draft-card__head">
        <span className="draft-card__tile"><Icon name="chat_filled" size={18} color="#FFFFFF" /></span>
        <div className="draft-card__titles">
          <div className="draft-card__channel">{CHANNEL_LABEL[body.channel] ?? 'Message'}</div>
          <div className="draft-card__from">{handle}</div>
        </div>
        <button type="button" className="draft-card__copy" onClick={copy} aria-label="Copy draft" title={copied ? 'Copied' : 'Copy'}>
          <Icon name={copied ? 'check' : 'copy'} size={12} opacity={0.66} />
        </button>
      </div>
      <div className="draft-card__content">
        <div className="draft-card__to">
          <span className="draft-card__to-label">To</span>
          <span className="draft-card__to-avatar">{(body.to.trim()[0] ?? '?').toUpperCase()}</span>
          <span className="draft-card__to-name">{body.to}</span>
        </div>
        {body.subject && <div className="draft-card__subject">{body.subject}</div>}
        <div className="draft-card__text">{body.text}</div>
      </div>
      {pending ? (
        <div className="draft-card__actions">
          <button type="button" className="btn btn--secondary btn--grow" disabled={!!busy} onClick={() => run('discard', () => api.approve(body.approvalId, 'deny'))}>Discard</button>
          <button type="button" className="btn btn--primary btn--grow" disabled={!!busy} onClick={() => run('send', () => api.approve(body.approvalId, 'allow'))}>Send</button>
        </div>
      ) : (
        <div className={`card__outcome is-${body.status}`} style={{ padding: '0 16px 16px' }}>
          <Icon name={body.status === 'sent' ? 'check' : 'close'} size={12} opacity={0.7} />
          {body.status === 'sent' ? 'Sent' : 'Discarded'}
        </div>
      )}
      {error && <div className="card__error" style={{ padding: '0 16px 12px' }}>{error}</div>}
    </div>
  );
}

export function CardRow({ row }: { row: Row }) {
  const b = row.body;
  if (b.type !== 'card') return null;
  switch (b.card) {
    case 'approval': return <ApprovalCard body={b} botId={row.botId} />;
    case 'question': return <QuestionCard row={row} body={b} />;
    case 'connect': return <ConnectCard row={row} body={b} />;
    case 'draft': return b.house ? <HouseDraftCard row={row} body={b} /> : <DraftCard body={b} />;
    default: return null;
  }
}
