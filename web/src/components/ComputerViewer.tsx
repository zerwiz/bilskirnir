import { WAKING_NOTE } from '../voice/connect-wait';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type RFBType from '@novnc/novnc';
import type { Bot } from '@shared/types';
import { BotAvatarFor } from '../avatar/BotAvatar';
import { api } from '../lib/api';
import { botVars } from '../lib/colors';
import { computerStatusText, screenSize, screensFull } from '../lib/computer';
import { FOCUS_ASK_DELAY_MS, SENTINEL, pressesFor, specialKeysym } from '../lib/computer-keys';
import { configApi } from '../lib/configApi';
import { useSelectedBot, useStore, type SkydiveMark } from '../store';
import { Icon } from './Icon';
import { endCall, isCallActive, startCall, toggleMute, togglePause, useVoice } from '../voice/call';

export type ScreenMode = 'watch' | 'control';
type Conn = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';
type Phase = 'live' | 'switching' | 'waking' | 'asleep' | 'idle' | 'paused' | 'error';

interface ScreenProps {
  bot: Bot;
  /** 'panel' is the small live view in the details panel; 'stage' is the large view. */
  variant: 'panel' | 'stage';
  initialMode?: ScreenMode;
  /** Replaces "You have control" under the frame, e.g. a sign-in the person has to finish. */
  hint?: string | null;
  /** Stop streaming and show a placeholder (the large view has this screen). */
  paused?: boolean;
  /** Panel only: the person asked for the large view, in this mode (and, when `full`, filling the whole screen). */
  onExpand?: (mode: ScreenMode, full?: boolean) => void;
  /** Large view only: the screen fills the whole phone and a small bar floats over it (the voice stays on). */
  full?: boolean;
  onFull?: (on: boolean) => void;
  /** Full screen only: the voice controls, which the floating bar carries so the call stays in reach. */
  voice?: ReactNode;
  onModeChange?: (mode: ScreenMode) => void;
}

/**
 * A bot's screen on the shared computer: noVNC over our relay inside a rounded frame that keeps the
 * screen's aspect ratio. Watching is view-only. Taking control reconnects with mode=control: taps, drags and
 * scrolls reach the screen through noVNC's touch handling, and a keyboard button raises the phone's own keyboard
 * (a remote screen cannot), whose keys are sent on. A bar says who has control and holds the way back.
 */
export function ComputerScreen({ bot, variant, initialMode = 'watch', hint, paused = false, onExpand, onModeChange, full = false, onFull, voice }: ScreenProps) {
  const computer = useStore((s) => s.computer);
  const sky = useStore((s) => s.skydive[bot.id]);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFBType | null>(null);
  const kbdRef = useRef<HTMLTextAreaElement>(null);
  const hadFrame = useRef(false);
  const autoWoke = useRef(false);
  const downAt = useRef<{ x: number; y: number } | null>(null);

  const [mode, setMode] = useState<ScreenMode>(initialMode);
  const [conn, setConn] = useState<Conn>('idle');
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  const [opened, setOpened] = useState(variant === 'stage');
  const [waking, setWaking] = useState(false);
  const [wakeError, setWakeError] = useState<string | null>(null);
  const [resetAsk, setResetAsk] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [kbd, setKbd] = useState(false);

  const status = computer?.status;
  const running = status === 'running';
  const busy = status === 'creating' || status === 'starting' || status === 'resuming';
  const hasScreen = !!computer?.screens.some((s) => s.botId === bot.id);
  const { width, height } = screenSize(computer, bot.id, bot.isPrimary);
  const driving = mode === 'control';
  const large = variant === 'stage';
  // The small panel view only streams a screen that already exists, so browsing bots never uses up screens.
  const wantLive = running && !paused && (variant === 'stage' || visible) && (opened || hasScreen);

  const wake = useCallback(() => {
    setWaking(true); setWakeError(null);
    api.ensureComputer()
      .then(() => useStore.getState().loadComputer())
      .catch((e: Error) => setWakeError(e.message || 'The computer did not wake.'))
      .finally(() => setWaking(false));
  }, []);

  // Opening the large view is a request to see the computer, so wake it without another click.
  useEffect(() => {
    if (variant !== 'stage' || autoWoke.current || !computer) return;
    if (status === 'suspended' || status === 'stopped' || status === 'absent') { autoWoke.current = true; wake(); }
  }, [variant, computer, status, wake]);

  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  useEffect(() => {
    if (!wantLive || !canvasRef.current) { setConn('idle'); return; }
    let disposed = false;
    let rfb: RFBType | null = null;
    setConn('connecting');
    (async () => {
      const { default: RFB } = await import('@novnc/novnc');
      if (disposed || !canvasRef.current) return;
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${proto}://${location.host}/api/bots/${bot.id}/screen?mode=${mode}`;
      rfb = new RFB(canvasRef.current, url, { shared: true });
      rfb.viewOnly = mode === 'watch';
      rfb.showDotCursor = true;       // her pointer is always visible, so he can watch it move
      rfb.scaleViewport = true;
      rfb.resizeSession = false;
      rfb.background = 'transparent';
      // On a touch screen the keyboard field keeps the focus (noVNC taking it would drop the phone keyboard, and the
      // page would change size between a finger going down and coming up); a mouse and keyboard focus the canvas.
      rfb.focusOnClick = mode === 'control' && !matchMedia('(pointer: coarse)').matches;
      rfb.addEventListener('connect', () => { if (!disposed) { hadFrame.current = true; setConn('connected'); if (mode === 'control' && !matchMedia('(pointer: coarse)').matches) rfb?.focus(); } });
      rfb.addEventListener('disconnect', (e) => { if (!disposed) setConn((e as CustomEvent<{ clean: boolean }>).detail?.clean ? 'disconnected' : 'error'); });
      rfb.addEventListener('securityfailure', () => { if (!disposed) setConn('error'); });
      rfbRef.current = rfb;
    })().catch(() => { if (!disposed) setConn('error'); });
    const el = canvasRef.current;
    return () => {
      disposed = true;
      try { rfb?.disconnect(); } catch { /* already closed */ }
      rfbRef.current = null;
      el.innerHTML = '';
    };
  }, [bot.id, wantLive, mode, attempt]);

  useEffect(() => { onModeChange?.(mode); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handBack = useCallback(() => {
    kbdRef.current?.blur();
    setKbd(false);
    setMode('watch');
    // The bot carries on either way; this only tells it sooner.
    configApi.handback(bot.id).catch(() => {});
  }, [bot.id]);

  // The panel view is too small to drive: control there only exists in the large view, and ends with it.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (variant === 'panel' && modeRef.current === 'control') handBack();
  }, [variant, handBack]);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    if (!resetAsk) return;
    const t = setTimeout(() => setResetAsk(false), 6000);
    return () => clearTimeout(t);
  }, [resetAsk]);

  // ---------- the phone's keyboard, sent on to the screen ----------
  const reseat = useCallback(() => {
    const t = kbdRef.current;
    if (!t) return;
    t.value = SENTINEL;
    t.setSelectionRange(SENTINEL.length, SENTINEL.length);
  }, []);
  const press = useCallback((keysym: number) => { rfbRef.current?.sendKey(keysym, null); }, []);
  const openKeyboard = useCallback(() => {
    const t = kbdRef.current;
    if (!t || modeRef.current !== 'control') return;
    reseat();
    t.focus({ preventScroll: true });
  }, [reseat]);
  const closeKeyboard = useCallback(() => {
    const t = kbdRef.current;
    if (!t) return;
    // a read-only field cannot hold the phone keyboard, so blurring it puts the keyboard away on every Android
    t.readOnly = true;
    t.blur();
    window.setTimeout(() => { t.readOnly = false; }, 150);
  }, []);

  useEffect(() => {
    const t = kbdRef.current;
    if (!t) return;
    let composing = false;
    const onBefore = (e: InputEvent) => {
      if (composing) return;
      const presses = pressesFor(e.inputType, e.data ?? (e.dataTransfer?.getData('text/plain') ?? null));
      if (!presses.length && !/^(insert|delete)/.test(e.inputType)) return;
      if (e.cancelable) e.preventDefault();
      for (const p of presses) press(p.keysym);
      queueMicrotask(reseat);
    };
    const onStart = () => { composing = true; };
    const onEnd = (e: CompositionEvent) => {
      composing = false;
      for (const p of pressesFor('insertText', e.data)) press(p.keysym);
      reseat();
    };
    const onKey = (e: KeyboardEvent) => {
      // letters arrive through beforeinput; the keys that are not letters arrive here
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const sym = e.key.length > 1 ? specialKeysym(e.key) : null;
      if (sym === null) return;
      e.preventDefault();
      press(sym);
    };
    const onFocus = () => setKbd(true);
    const onBlur = () => setKbd(false);
    t.addEventListener('beforeinput', onBefore as EventListener);
    t.addEventListener('compositionstart', onStart);
    t.addEventListener('compositionend', onEnd as EventListener);
    t.addEventListener('keydown', onKey);
    t.addEventListener('focus', onFocus);
    t.addEventListener('blur', onBlur);
    return () => {
      t.removeEventListener('beforeinput', onBefore as EventListener);
      t.removeEventListener('compositionstart', onStart);
      t.removeEventListener('compositionend', onEnd as EventListener);
      t.removeEventListener('keydown', onKey);
      t.removeEventListener('focus', onFocus);
      t.removeEventListener('blur', onBlur);
    };
  }, [press, reseat]);

  // While the phone keyboard is up, a finger on the picture must not make the browser drop it: the page would change size
  // between the finger going down and coming up, and the tap would land somewhere else. Cancelling the touch's own
  // default stops that; noVNC still sees the touch and sends the tap.
  useEffect(() => {
    const view = frameRef.current?.querySelector('.screen__view');
    if (!view) return;
    const hold = (e: Event) => { if (document.activeElement === kbdRef.current && e.cancelable) e.preventDefault(); };
    view.addEventListener('touchstart', hold, { passive: false });
    return () => view.removeEventListener('touchstart', hold);
  }, []);

  // A tap on the screen that lands in a text field raises the keyboard, as it would on any phone.
  const onViewDown = (e: ReactPointerEvent) => {
    downAt.current = { x: e.clientX, y: e.clientY };
    // A finger on the picture must not take the focus from the keyboard field: that would hide the phone keyboard
    // and move the page under the finger. (The touch itself still reaches noVNC, which works from touch events.)
    if (e.pointerType === 'touch' && kbdRef.current === document.activeElement) e.preventDefault();
  };
  const onViewUp = (e: ReactPointerEvent) => {
    const from = downAt.current;
    downAt.current = null;
    if (mode !== 'control' || !from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) return;
    window.setTimeout(() => {
      api.screenEditable(bot.id).then((r) => {
        if (modeRef.current !== 'control') return;
        if (r.editable) openKeyboard(); else closeKeyboard();   // a tap on a link or a button puts the keyboard away
      }).catch(() => {});
    }, FOCUS_ASK_DELAY_MS);
  };

  let phase: Phase;
  if (paused) phase = 'paused';
  else if (status === 'error' || wakeError) phase = 'error';
  else if (!running) phase = busy || waking ? 'waking' : 'asleep';
  else if (!opened && !hasScreen) phase = 'idle';
  else if (conn === 'error' || conn === 'disconnected') phase = 'error';
  else if (conn === 'connected') phase = 'live';
  else phase = hadFrame.current ? 'switching' : 'waking';

  const takeControl = () => {
    if (variant === 'panel') onExpand?.('control');
    else setMode('control');
  };
  const retry = () => {
    setWakeError(null);
    if (running) setAttempt((n) => n + 1);
    else wake();
  };
  const reset = async () => {
    setResetting(true);
    try { await configApi.resetScreen(bot.id); setAttempt((n) => n + 1); }
    catch { setNote('Couldn’t reset the screen.'); }
    finally { setResetting(false); setResetAsk(false); }
  };

  const expandable = variant === 'panel' && phase === 'live';
  const mascot = large ? 64 : 40;
  const style = { ...botVars(bot.avatarColor), ['--screen-ratio' as string]: String(width / height) } as CSSProperties;
  const vigil = sky?.busy ? `${bot.name} is working` : 'Live';
  const holder = driving ? 'You have control' : sky?.busy ? `${bot.name} has control` : 'Watching';

  const fullBtn = onFull && (
    <button type="button" className="screen__chin-icon" onClick={() => onFull(!full)} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen' : 'Full screen'}>
      <Icon name={full ? 'shrink' : 'expand'} size={16} />
    </button>
  );
  const keysBtn = driving && (
    <button type="button" className={`screen__chin-icon screen__kbd-btn${kbd ? ' is-on' : ''}`} onClick={() => (kbd ? closeKeyboard() : openKeyboard())} aria-pressed={kbd} aria-label={kbd ? 'Close the keyboard' : 'Open the keyboard'} title="Keyboard">
      <Icon name="keyboard" size={18} />
    </button>
  );
  const asking = !!sky?.asking && large;

  return (
    <div
      ref={frameRef}
      className={`screen screen--${variant} is-${phase}${driving ? ' is-driving' : ''}${full ? ' is-full' : ''}${kbd ? ' has-kbd' : ''}`}
      style={style}
    >
      <div className="screen__body">
        <div className="screen__view" style={{ aspectRatio: `${width} / ${height}` }} onPointerDown={driving ? onViewDown : undefined} onPointerUp={driving ? onViewUp : undefined}>
          <div ref={canvasRef} className="screen__canvas" />
          {/* noVNC swallows clicks on its canvas, so the way into the large view is a button laid over it. */}
          {expandable && <button type="button" className="screen__expand" onClick={() => onExpand?.('watch')} aria-label={`Open ${bot.name}’s computer in the large view`} title="Open the large view" />}

          {phase === 'live' && !!sky?.marks?.length && <MarksLayer marks={sky.marks} />}

          {phase === 'live' && !driving && (
            <span className="screen__badge" aria-hidden>
              <BotAvatarFor bot={bot} size={16} />
              <span>{vigil}</span>
              <i className="screen__live-dot" />
            </span>
          )}

          {phase === 'waking' && (
            <div className="screen__state is-waking" role="status">
              <span className="screen__sweep" aria-hidden />
              <span className="screen__mascot is-bobbing"><BotAvatarFor bot={bot} size={mascot} /></span>
              <span className="screen__label">Waking {bot.name}’s computer…</span>
            </div>
          )}
          {phase === 'switching' && (
            <div className="screen__state" role="status">
              <span className="screen__text">One moment…</span>
            </div>
          )}
          {phase === 'asleep' && (
            <div className="screen__state">
              <span className="screen__mascot is-asleep"><BotAvatarFor bot={bot} size={mascot} /></span>
              <span className="screen__text">{status === 'suspending' ? 'Going to sleep…' : `${bot.name}’s computer is asleep`}</span>
              {status !== 'suspending' && <button type="button" className="screen__action" onClick={wake}>Wake it up</button>}
            </div>
          )}
          {phase === 'idle' && (
            <div className="screen__state">
              <span className="screen__mascot"><BotAvatarFor bot={bot} size={mascot} /></span>
              <span className="screen__text">{bot.name} hasn’t opened a screen yet</span>
              {screensFull(computer, bot.id)
                ? <span className="screen__sub">All {computer?.maxScreens} screens are in use. Reset one in Settings to free it.</span>
                : <button type="button" className="screen__action" onClick={() => setOpened(true)}>Open its screen</button>}
            </div>
          )}
          {phase === 'paused' && (
            <div className="screen__state">
              <span className="screen__text">Open in the large view</span>
            </div>
          )}
          {phase === 'error' && (
            <div className="screen__state" role="alert">
              <span className="screen__text">
                {!running ? `Couldn’t wake ${bot.name}’s computer` : conn === 'disconnected' ? 'The screen disconnected' : `Couldn’t reach ${bot.name}’s screen`}
              </span>
              {(wakeError || (status === 'error' && computer?.error)) && <span className="screen__sub">{wakeError ?? computer?.error}</span>}
              {running && screensFull(computer, bot.id) && <span className="screen__sub">All {computer?.maxScreens} screens are in use. Reset one in Settings to free it.</span>}
              <button type="button" className="screen__action" onClick={retry}>Retry</button>
            </div>
          )}

          {phase === 'live' && !driving && variant === 'panel' && (
            <div className={`screen__pill${resetAsk || note ? ' is-pinned' : ''}`} role="toolbar" aria-label="Screen controls">
              {note ? <span className="screen__pill-text" role="status">{note}</span> : resetAsk ? (
                <>
                  <span className="screen__pill-text">Close all windows?</span>
                  <button type="button" className="screen__pill-btn is-danger" onClick={reset} disabled={resetting}>{resetting ? 'Resetting…' : 'Reset'}</button>
                  <button type="button" className="screen__pill-btn" onClick={() => setResetAsk(false)} disabled={resetting}>Cancel</button>
                </>
              ) : (
                <>
                  <div className="screen__seg" role="group" aria-label="Who is using the screen">
                    <button type="button" className="screen__seg-btn is-active" aria-pressed="true">Watch</button>
                    <button type="button" className="screen__seg-btn" aria-pressed="false" onClick={takeControl}>Take control</button>
                  </div>
                  <span className="screen__pill-rule" aria-hidden />
                  <button type="button" className="screen__pill-icon" onClick={() => onExpand?.('watch', true)} aria-label="Full screen" title="Full screen">
                    <Icon name="expand" size={15} />
                  </button>
                  <button type="button" className="screen__pill-icon" onClick={() => setResetAsk(true)} aria-label="Reset screen" title="Reset: close everything on this screen">
                    <Icon name="refresh" size={15} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {asking && (
          <div className="screen__ask" role="alertdialog" aria-label={`${bot.name} is asking`}>
            <span className="screen__ask-text">{bot.name} wants to: {sky?.ask}</span>
            <span className="screen__ask-actions">
              <button type="button" className="screen__ask-yes" onClick={() => api.skydiveAnswer(bot.id, true).catch(() => setNote('Couldn’t send your yes.'))}>Yes, do it</button>
              <button type="button" className="screen__ask-no" onClick={() => api.skydiveAnswer(bot.id, false).catch(() => {})}>No, don’t</button>
            </span>
          </div>
        )}

        {large && phase === 'live' && (
          <div className={`screen__chin${driving ? ' is-driving' : ''}`}>
            <span className="screen__chin-text" role="status">
              <i className={`screen__ping${driving ? '' : ' is-calm'}`} aria-hidden />
              <span>{driving ? (hint || holder) : holder}</span>
            </span>
            <span className="screen__chin-actions">
              {full && voice}
              {keysBtn}
              {sky?.busy && !driving && (
                <button type="button" className="screen__chin-btn" onClick={() => api.skydiveStop(bot.id).catch(() => {})}>Stop {bot.name}</button>
              )}
              {fullBtn}
              {driving ? (
                <button type="button" className="screen__handback" onClick={handBack}>
                  <BotAvatarFor bot={bot} size={18} />
                  <span>Hand back</span>
                </button>
              ) : (
                <button type="button" className="screen__takeover" onClick={takeControl}>
                  <Icon name="pointer" size={14} />
                  <span>Take control</span>
                </button>
              )}
            </span>
          </div>
        )}

        {large && driving && kbd && (
          <div className="screen__keys" role="toolbar" aria-label="Keys">
            {(['Escape', 'Tab', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'] as const).map((k) => (
              <button key={k} type="button" className="screen__key" onMouseDown={(e) => e.preventDefault()} onClick={() => { const s = specialKeysym(k); if (s) press(s); }}>
                {k === 'Escape' ? 'Esc' : k === 'Tab' ? 'Tab' : ({ ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', ArrowRight: '→' } as const)[k]}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* what is typed here goes to the screen; it holds two invisible characters so Backspace has something to delete */}
      <textarea
        ref={kbdRef}
        className="screen__capture"
        defaultValue={SENTINEL}
        aria-label={`Type to ${bot.name}’s screen`}
        autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
        enterKeyHint="enter" tabIndex={-1}
        data-gramm="false"
      />
    </div>
  );
}

/** What Vár draws on her screen (a box, an arrow, a label). Coordinates are 0..1000 of the picture; it takes no clicks. */
function MarksLayer({ marks }: { marks: SkydiveMark[] }) {
  return (
    <svg className="screen__marks" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
      <defs>
        <marker id="skyhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 10 5 0 10Z" className="screen__mark-head" /></marker>
      </defs>
      {marks.map((m, i) => {
        if (m.type === 'box') return (
          <g key={i}>
            <rect x={Math.min(m.x1, m.x2)} y={Math.min(m.y1, m.y2)} width={Math.abs(m.x2 - m.x1)} height={Math.abs(m.y2 - m.y1)} rx="8" className="screen__mark-box" />
            {m.label && <text x={Math.min(m.x1, m.x2)} y={Math.max(24, Math.min(m.y1, m.y2) - 10)} className="screen__mark-text">{m.label}</text>}
          </g>
        );
        if (m.type === 'arrow') return (
          <g key={i}>
            <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} className="screen__mark-line" markerEnd="url(#skyhead)" />
            {m.label && <text x={m.x1} y={Math.max(24, m.y1 - 10)} className="screen__mark-text">{m.label}</text>}
          </g>
        );
        return <text key={i} x={m.x} y={m.y} className="screen__mark-text">{m.text}</text>;
      })}
    </svg>
  );
}

/** The large computer view: the bot's screen as a real page (never a card over the chat), opened from the chat menu or the details panel. */
export function ComputerViewer() {
  const bot = useSelectedBot();
  const computer = useStore((s) => s.computer);
  const initialMode = useStore((s) => s.viewerMode);
  const hint = useStore((s) => s.viewerHint);
  const userFull = useStore((s) => s.viewerFull);
  const set = useStore((s) => s.set);
  const [mode, setMode] = useState<ScreenMode>(initialMode);
  // A phone turned on its side has no room for a header: the screen fills it, as if full screen had been tapped.
  const [landscape, setLandscape] = useState(() => matchMedia('(orientation: landscape) and (max-height: 520px)').matches);
  const [leftLandscape, setLeftLandscape] = useState(false);
  const botId = bot?.id;
  const full = userFull || (landscape && !leftLandscape);

  useEffect(() => {
    const q = matchMedia('(orientation: landscape) and (max-height: 520px)');
    const on = () => { setLandscape(q.matches); setLeftLandscape(false); };
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);

  // The phone keyboard must never move the picture: a finger that goes down on it and comes up after the keyboard has
  // gone would land somewhere else. So the page keeps the height it had with no keyboard, the picture stays at the top,
  // and only the bar is lifted above the keyboard (a WebView that resizes its window already does that; a browser that
  // only covers the page is lifted by how much of it the keyboard covers).
  const [base, setBase] = useState(() => window.innerHeight);
  const [seen, setSeen] = useState(() => window.innerHeight);   // where the visible page ends, from the top
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => {
      const bottom = Math.round(vv ? vv.height + vv.offsetTop : window.innerHeight);
      setSeen(bottom);
      setBase((h) => (!document.querySelector('.screen.has-kbd') ? Math.max(window.innerHeight, bottom) : Math.max(h, window.innerHeight)));
    };
    on();
    window.addEventListener('resize', on);
    vv?.addEventListener('resize', on);
    vv?.addEventListener('scroll', on);
    return () => { window.removeEventListener('resize', on); vv?.removeEventListener('resize', on); vv?.removeEventListener('scroll', on); };
  }, []);

  const setFull = useCallback((on: boolean) => {
    set({ viewerFull: on });
    if (!on) setLeftLandscape(true);
    // the browser's own full screen where there is one; the phone's WebView has none, and the page's own fill is what counts
    if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, [set]);

  const close = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (mode === 'control' && botId) configApi.handback(botId).catch(() => {});
    set({ viewerOpen: false, viewerMode: 'watch', viewerHint: null, viewerFull: false });
  }, [mode, botId, set]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || mode !== 'watch') return;
      // While driving, Escape belongs to the remote desktop. Watching, it steps back: out of full screen, then out.
      e.preventDefault();
      if (full) setFull(false); else close();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [mode, close, full, setFull]);

  useEffect(() => {
    const on = () => { if (!document.fullscreenElement && useStore.getState().viewerFull && document.fullscreenEnabled) set({ viewerFull: false }); };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, [set]);

  const onModeChange = useCallback((m: ScreenMode) => {
    setMode(m);
    // A hint belongs to one stretch of driving; it goes once the person hands back.
    set(m === 'watch' ? { viewerMode: m, viewerHint: null } : { viewerMode: m });
  }, [set]);

  if (!bot) return null;

  const rootStyle = { ...botVars(bot.avatarColor), height: `${base}px`, ['--kbd-lift' as string]: `${Math.max(0, base - seen)}px` } as CSSProperties;

  return (
    <div className={`viewer${full ? ' is-full' : ''}`} role="dialog" aria-modal="true" aria-label={`${bot.name}’s computer`} style={rootStyle}>
      <header className="viewer__top">
        <button type="button" className="viewer__close" onClick={close} aria-label="Close computer" title="Close"><Icon name="close" color="#FFFFFF" /></button>
        <div className="viewer__title">
          <BotAvatarFor bot={bot} size={24} />
          <span className="viewer__name">{bot.name}’s computer</span>
          <span className="viewer__status">{computerStatusText(computer)}</span>
        </div>
        <button type="button" className="viewer__full" onClick={() => setFull(true)} aria-label="Full screen" title="Full screen: the screen fills the phone and the voice stays on">
          <Icon name="expand" size={16} /><span>Full screen</span>
        </button>
        <ViewerVoice bot={bot} />
      </header>
      <div className="viewer__stage">
        <ComputerScreen key={bot.id} bot={bot} variant="stage" initialMode={initialMode} hint={hint} onModeChange={onModeChange} full={full} onFull={setFull} voice={<VoiceMini bot={bot} />} />
      </div>
    </div>
  );
}

/** Full screen: the voice in the floating bar — how the call is going, mute, and end (or start one). */
function VoiceMini({ bot }: { bot: Bot }) {
  const v = useVoice();
  const mine = v.botId === bot.id && isCallActive(v);
  if (!mine) {
    return <button type="button" className="screen__chin-btn is-start" onClick={() => startCall(bot.id)} aria-label={`Talk to ${bot.name}`}><Icon name="mic" size={15} /><span>Talk</span></button>;
  }
  return (
    <>
      <span className="screen__voice-state" role="status">{voiceLabel(v, bot)}</span>
      <button type="button" className="screen__chin-btn" onClick={toggleMute} aria-pressed={v.muted} disabled={v.paused} aria-label={v.muted ? 'Unmute the microphone' : 'Mute the microphone'}>
        <Icon name="mic" size={15} /><span>{v.muted ? 'Unmute' : 'Mute'}</span>
      </button>
      <button type="button" className="screen__chin-btn is-stop" onClick={endCall} aria-label="End the call"><Icon name="stop" size={13} /><span>End</span></button>
    </>
  );
}

type VoiceState = ReturnType<typeof useVoice.getState>;
function voiceLabel(v: VoiceState, bot: Bot) {
  return v.reconnecting ? 'reconnecting…' : v.status === 'connecting' ? (v.waking ? WAKING_NOTE : 'connecting…') : v.paused ? 'paused' : v.muted ? 'you are muted' : v.speaking ? `${bot.name} speaks` : v.thinking ? 'thinking…' : 'listening';
}

/** Talk to the agent while watching her computer: start, pause and stop the live voice from the viewer (2026-11-22).
 *  The call hands real work to her turn queue, and that work runs on her own computer — the screen above. */
function ViewerVoice({ bot }: { bot: Bot }) {
  const v = useVoice();
  const mine = v.botId === bot.id && isCallActive(v);
  if (!mine) {
    return <button type="button" className="viewer__voice is-start" onClick={() => startCall(bot.id)} title={`Talk to ${bot.name}`}>● Talk</button>;
  }
  return (
    <div className="viewer__voice-group" role="group" aria-label="Voice">
      <span className="viewer__voice-state">{voiceLabel(v, bot)}</span>
      <button type="button" className="viewer__voice" onClick={toggleMute} aria-pressed={v.muted} disabled={v.paused} title={v.muted ? 'Your microphone is off — she cannot hear you' : 'Turn your microphone off'}>{v.muted ? '🎙 Unmute' : '🔇 Mute'}</button>
      <button type="button" className="viewer__voice" onClick={togglePause} aria-pressed={v.paused}>{v.paused ? '▶ Resume' : '❚❚ Pause'}</button>
      <button type="button" className="viewer__voice is-stop" onClick={endCall}>■ Stop</button>
    </div>
  );
}
