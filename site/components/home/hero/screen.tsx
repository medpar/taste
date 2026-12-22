import type { NoteId } from './notes';

/** A boat on the board: its berth in the table is also its place in the harbour (css/screen.css). */
const BOATS = [
  ['marisol', 'Marisol', 'North 4', 'I. Okafor', 'ok', 'On time', '09:40'],
  ['heron', 'Grey Heron', 'North 2', 'Unassigned', 'wait', 'Waiting for a pilot', '10:15'],
  ['calder', 'Calder', 'East 1', 'R. Lindqvist', 'late', 'Late by 25 min', '11:05'],
  ['petrel', 'Petrel II', 'East 3', 'A. Baptiste', 'ok', 'On time', '12:30'],
  ['windrose', 'Windrose', 'South 6', 'Unassigned', 'wait', 'Waiting for a pilot', '13:50'],
];

/** The departures screen of Tidewater. Each comment that lands sets one attribute, and the CSS does the rest. */
export function Screen({ on, near, ref }: { on: Partial<Record<NoteId, boolean>>; near: NoteId | null; ref: React.Ref<HTMLDivElement> }) {
  const flag = (id: NoteId) => (on[id] ? '' : undefined);
  return (
    <div className="live" ref={ref} data-near={near ?? undefined} data-late={flag('late')} data-count={flag('count')} data-loud={flag('loud')} data-harbour={flag('harbour')} data-night={flag('night')}>
      <div className="live-nav">
        <b>Tidewater</b>
        <span data-on="">Departures</span><span>Berths</span><span>Crews</span><span>Tides</span><span>Settings</span>
      </div>
      <div className="live-main">
        <div className="live-head">
          <div><strong>Departures</strong><span>Thursday 19 December</span></div>
          <i className="live-btn" data-about="loud">Schedule a departure</i>
        </div>
        <div className="live-stats">
          <div><b data-move="size">12</b><span data-move="">leaving today</span></div>
          <div data-about="count"><b data-move="size">3</b><span data-move="">waiting for a pilot</span></div>
          <div><b data-move="size">41 min</b><span data-move="">average turnaround</span></div>
        </div>
        <div className="boats" data-about="harbour">
          <div className="quays"><i>North quay</i><i>East quay</i><i>South quay</i></div>
          <div className="boats-head"><span>Vessel</span><span>Berth</span><span>Pilot</span><span>Status</span><span>Leaves</span></div>
          {BOATS.map(([id, name, berth, pilot, state, label, time]) => (
            <div className="boat" key={id} data-boat={id} data-state={state} data-about={id === 'calder' ? 'late' : undefined}>
              <span className="hull"><svg viewBox="0 0 40 100" data-move=""><path d="M20 2c10 15 16 32 16 52v34a9 9 0 0 1-9 9H13a9 9 0 0 1-9-9V54C4 34 10 17 20 2Z" /><rect x="11" y="56" width="18" height="26" rx="3" /></svg></span>
              <span className="boat-name" data-move="">{name}</span>
              <span className="boat-berth" data-move="">{berth}</span>
              <span className="boat-pilot" data-move="">{pilot}</span>
              <span className="boat-state" data-move="">{label}</span>
              <span className="boat-time" data-move="">{time}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
