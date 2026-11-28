import { useConfigUI, type View } from '../../configStore';
import { Glyph } from './glyphs';

/** A sidebar entry that opens one of the hall's pages, and closes it again. */
export function Island({ view, label, glyph }: { view: View; label: string; glyph: Parameters<typeof Glyph>[0]['name'] }) {
  const on = useConfigUI((s) => s.view === view);
  return (
    <button type="button" className={`sidebar-island${on ? ' is-active' : ''}`} onClick={() => useConfigUI.getState().setView(on ? 'chat' : view)} title={label} aria-pressed={on}>
      <span className="sidebar-island__icon"><Glyph name={glyph} size={18} /></span>
      <span className="sidebar-island__label">{label}</span>
    </button>
  );
}
