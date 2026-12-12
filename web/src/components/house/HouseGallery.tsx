/** HouseGallery — every shared piece (HouseParts.tsx) in each of its states, for the screenshots at 1440 and 390 px
 *  and the accessibility pass (plan 259 §15.15). Open the web face with `?gallery`. Nothing here reads the hall. */
import { useState } from 'react';
import {
  ActButton, EmptyState, ErrorState, LeftSidebar, LoadingState, Panel, SideTabs, StatusChip, ThreadRow, tabPanelId, tabId,
  type ChipState,
} from './HouseParts';

const later = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 1200));
const CHIPS: ChipState[] = ['live', 'ok', 'working', 'needs', 'idle', 'cached', 'down', 'failed', 'unset', 'off', 'unknown'];
const TABS = [
  { key: 'files', text: 'Files' }, { key: 'changes', text: 'Changes' }, { key: 'terminal', text: 'Terminal' },
  { key: 'pr', text: 'PR' }, { key: 'screen', text: 'Screen' }, { key: 'preview', text: 'Preview' },
];

export function HouseGallery() {
  const [tab, setTab] = useState('changes');
  return (
    <div className="hp-gallery">
      <a className="hp-skip" href="#hp-gallery-main">Skip to the parts</a>
      <div className="hp-shell">
        <LeftSidebar needs={3} onNeeds={() => {}} onSearch={() => {}}
          sections={[
            { heading: 'ymir', items: [{ key: 'r1', text: 'News room', current: true, onOpen: () => {} }, { key: 'r2', text: 'Review room', onOpen: () => {} }] },
            { heading: 'gimle', items: [{ key: 'r3', text: 'Rooms surface', onOpen: () => {} }] },
          ]} />
        <main id="hp-gallery-main" className="hp-main">
          <h1 className="hp-h1">The shared parts</h1>
          <p className="hp-lede">Every piece the screens repeat, in each of its states. Each reads the house cloth's tokens only.</p>

          <h2 className="hp-h2">Status chips</h2>
          <p className="hp-chips">{CHIPS.map((s) => <StatusChip key={s} state={s} />)}</p>

          <h2 className="hp-h2">Panels: live, cached, down, not set, off</h2>
          <div className="hp-grid">
            <Panel title="The board" state="live" ageS={12}><p>Three cards are assigned to you.</p></Panel>
            <Panel title="The fleet" state="cached" ageS={300} road="the heart's door timed out after 4 s"><p>Four seats answered at the last read.</p></Panel>
            <Panel title="The plane" state="down" road="BILSKIRNIR_PLANE_URL (127.0.0.1) refused the connection" how="Start the plane, then read this page again." />
            <Panel title="Mail" state="unset" value="GIMLE_MAIL_ACCOUNT" how="Set it in the hall's environment file." />
            <Panel title="The news loop" state="off" how="It was paused. Turn it on from the Nornir page." />
          </div>

          <h2 className="hp-h2">Threads</h2>
          <ul className="hp-rows">
            <ThreadRow title="Gather the AI news" purpose="Listing the sources, 40 % done" state="working" activityS={30} progress={40} current onOpen={() => {}} />
            <ThreadRow title="Fix the login page" purpose="Waiting for your answer on the colour" state="needs" activityS={240} reason="a question is open" onOpen={() => {}} />
            <ThreadRow title="Move the news loop in" purpose="Seven days in shadow, day 3" state="idle" activityS={7200} onOpen={() => {}} />
            <ThreadRow title="Read the plane" purpose="The plane did not answer" state="down" activityS={null} onOpen={() => {}} />
          </ul>

          <h2 className="hp-h2">The right sidebar's tabs</h2>
          <SideTabs tabs={TABS} current={tab} onSelect={setTab} />
          <div className="hp-tabpanel" role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
            <p>The {TABS.find((t) => t.key === tab)?.text} panel. Arrow keys, Home and End move between the tabs.</p>
          </div>

          <h2 className="hp-h2">Buttons, with their busy and done words</h2>
          <div className="hp-acts">
            <ActButton label="Archive this thread" busy="Archiving the thread…" done="Archived" kind="quiet" onAct={() => later({ ok: true })} />
            <ActButton label="Queue this message" busy="Queueing the message…" done="Queued" onAct={() => later({ ok: true })} />
            <ActButton label="Stop this turn" busy="Stopping the turn…" done="Stopped" kind="danger"
              onAct={() => later({ ok: false, message: 'The turn did not stop: the runner did not answer. Try again.' })} />
          </div>

          <h2 className="hp-h2">Empty, loading and error</h2>
          <div className="hp-grid">
            <EmptyState what="No thread is open in this room." next="Write to the agent below to start one." />
            <LoadingState what="Reading the rooms…" />
            <ErrorState what="The room could not be read." why="The plane answered 503: it is starting." how="Read the page again in a minute." />
          </div>
        </main>
      </div>
    </div>
  );
}
