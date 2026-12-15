import { useMemo, useState } from 'react';
import type { Bot, Row } from '@shared/types';
import { BotAvatarFor } from '../avatar/BotAvatar';
import { api } from '../lib/api';
import { botVars } from '../lib/colors';
import { displayName, sortedRows, useSelectedBot, useStore } from '../store';
import { useConfigUI } from '../configStore';
import { Composer } from './Composer';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { Transcript } from './Transcript';
import { VoiceCallBar } from './VoiceCallBar';
import { RoomsButton } from './Sidebar';
import { useDocs } from '../docs/docsStore';

/** The conversation's messages as plain text (who, then what), copied to the clipboard; the sentence says what happened. */
export async function copyChat(bot: Pick<Bot, 'name' | 'label'>, rows: Row[], clip: Pick<Clipboard, 'writeText'> | undefined = navigator.clipboard): Promise<string> {
  const text = chatText(bot, rows);
  if (!text) return 'There is nothing in this conversation to copy yet.';
  try { await clip!.writeText(text); return 'Copied the conversation as text.'; }
  catch { return 'This browser would not let the page copy. Select the text and copy it by hand.'; }
}

export function chatText(bot: Pick<Bot, 'name' | 'label'>, rows: Row[]): string {
  const name = displayName(bot);
  return rows
    .filter((r) => r.body.type === 'message' && r.body.text.trim())
    .map((r) => {
      const m = r.body as Extract<Row['body'], { type: 'message' }>;
      return `${m.role === 'user' ? (m.from?.name ?? 'You') : name}:\n${m.text.trim()}`;
    })
    .join('\n\n');
}

export function ChatView() {
  const bot = useSelectedBot();
  const transcript = useStore((s) => (bot ? s.transcripts[bot.id] : undefined));
  const live = useStore((s) => (bot ? s.live[bot.id] : undefined));
  const detailsOpen = useStore((s) => s.detailsOpen);
  const set = useStore((s) => s.set);
  const docsOpen = useDocs((s) => s.open);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const rows = useMemo(() => sortedRows(transcript), [transcript]);

  if (!bot) {
    return (
      <main className="chat chat--empty">
        <RoomsButton />
        <div className="empty-chat"><div className="empty-chat__sub">Choose a room.</div></div>
      </main>
    );
  }

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2000); };

  return (
    <main className="chat" style={botVars(bot.avatarColor)}>
      <Transcript bot={bot} rows={rows} live={live} loaded={!!transcript?.loaded} />
      <VoiceCallBar />
      <Composer bot={bot} running={!!live?.isRunning} />
      <header className="chat__header">
        <RoomsButton />
        <span className="chat__pill-anchor">
          <button type="button" className="chat__pill" onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu}>
            <BotAvatarFor bot={bot} size={24} />
            <span className="chat__pill-name">{displayName(bot)}</span>
          </button>
          {menu && (
            <Menu
              align="center"
              onClose={() => setMenu(false)}
              items={[
                { label: detailsOpen ? 'Hide details' : 'Show details', hint: '⇧⌘,', onSelect: () => set({ detailsOpen: !detailsOpen }) },
                { label: 'Open computer', onSelect: () => set({ viewerOpen: true, viewerMode: 'watch', viewerHint: null, viewerFull: false }) },
                { label: 'New conversation', onSelect: () => api.fresh(bot.id).then(() => flash('Started a new conversation')).catch((e) => flash(e.message)) },
                { label: 'Past conversations', onSelect: () => useStore.getState().setModal('conversations') },
                { label: 'Agent settings', onSelect: () => useConfigUI.getState().openBotSettings(bot.id) },
              ]}
            />
          )}
        </span>
        <div className="chat__header-right">
          <button type="button" className="docs-open" aria-pressed={docsOpen} onClick={() => useDocs.getState().setOpen(!docsOpen)} title="Open the Docs panel: documents and artifacts you and your agent make together">Docs</button>
          {!detailsOpen && (
            <button type="button" className="icon-btn icon-btn--bordered chat__details-btn" onClick={() => set({ detailsOpen: true })} aria-label="Show details" title="Show details">
              <Icon name="sidebar" opacity={0.66} style={{ transform: 'scaleX(-1)' }} />
            </button>
          )}
          {/* Share copies the conversation as text: a chat has no address of its own yet to send (audit row 11, brief item 4) */}
          <button type="button" className="share-btn" onClick={() => copyChat(bot, rows).then(flash)} title="Copy this conversation as text, to paste anywhere">Copy chat</button>
        </div>
      </header>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
