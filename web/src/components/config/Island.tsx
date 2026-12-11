import { useConfigUI, type View } from '../../configStore';
import { useStore } from '../../store';
import { Glyph } from './glyphs';

/** A sidebar entry that opens one of the hall's pages, and closes it again. */
export function Island({ view, label, glyph, note }: { view: View; label: string; glyph: Parameters<typeof Glyph>[0]['name']; note?: string }) {
  const on = useConfigUI((s) => s.view === view);
  return (
    <button type="button" className={`sidebar-island${on ? ' is-active' : ''}`} onClick={() => { useConfigUI.getState().setView(on ? 'chat' : view); useStore.getState().set({ drawerOpen: false }); }} title={label} aria-pressed={on}>
      <span className="sidebar-island__icon"><Glyph name={glyph} size={18} /></span>
      {note ? (
        <span className="sidebar-island__label sidebar-island__label--two">{label}<span className="sidebar-island__note">{note}</span></span>
      ) : <span className="sidebar-island__label">{label}</span>}
    </button>
  );
}
