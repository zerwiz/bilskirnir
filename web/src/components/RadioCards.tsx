import { useRef } from 'react';

export interface RadioCard<T extends string> { value: T; label: string; hint: string }

/**
 * A row of choice cards that is a real radio group (WAI-ARIA radio group pattern): one tab stop (the chosen card, or
 * the first when none is), and the arrow keys, Home and End move the choice. A click chooses too.
 */
export function RadioCards<T extends string>({ label, value, options, onPick, busy, busyLabel, className }: {
  label: string; value: T | ''; options: RadioCard<T>[]; onPick: (v: T) => void;
  /** While set, the group is shown as working and a choice is not taken; the card with this value says busyLabel. */
  busy?: T | null; busyLabel?: string; className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((o) => o.value === value);
  const take = (i: number) => {
    const n = (i + options.length) % options.length;
    refs.current[n]?.focus();
    if (!busy && options[n].value !== value) onPick(options[n].value);
  };
  return (
    <div className={`engine__where${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={label} aria-busy={!!busy || undefined}
      onKeyDown={(e) => {
        const at = refs.current.findIndex((r) => r === document.activeElement);
        if (at < 0) return;
        const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? at - 1
          : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : null;
        if (to === null) return;
        e.preventDefault();
        take(to);
      }}>
      {options.map((o, i) => (
        <button key={o.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={o.value === value}
          aria-disabled={busy ? true : undefined} tabIndex={(chosen < 0 ? i === 0 : i === chosen) ? 0 : -1}
          className={`engine__where-btn${o.value === value ? ' is-on' : ''}`} onClick={() => take(i)}>
          {busy === o.value && busyLabel ? busyLabel : o.label}
          <span>{o.hint}</span>
        </button>
      ))}
    </div>
  );
}
