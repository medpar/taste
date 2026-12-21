/**
 * Tidewater, the fictional harbour app of examples/demo, redrawn small. Every size is in em and
 * `.tw` sets its em from the width of its container, so one screen fits any board. A screen inside
 * something with `data-after` shows the version an agent left behind (see css/tidewater-after.css).
 */
const BOATS = [
  ['Marisol', 'North 4', 'I. Okafor', 'ok', 'On time', '09:40'],
  ['Grey Heron', 'North 2', 'Unassigned', '', 'Waiting for a pilot', '10:15'],
  ['Calder', 'East 1', 'R. Lindqvist', 'late', 'Late by 25 min', '11:05'],
  ['Petrel II', 'East 3', 'A. Baptiste', 'ok', 'On time', '12:30'],
  ['Windrose', 'South 6', 'Unassigned', '', 'Waiting for a pilot', '13:50'],
];

function Shell({ at, children }: { at: string; children: React.ReactNode }) {
  return (
    <div className="tw tw-shell">
      <div className="tw-nav">
        <b>Tidewater</b>
        {['Departures', 'Berths', 'Crews', 'Tides', 'Settings'].map((name) => (
          <span key={name} data-on={name === at || undefined}>{name}</span>
        ))}
      </div>
      <div className="tw-main">{children}</div>
    </div>
  );
}

function Head({ title, note, action }: { title: string; note: string; action?: string }) {
  return (
    <div className="tw-head">
      <div>
        <strong>{title}</strong>
        <span>{note}</span>
      </div>
      {action && <i className="tw-btn">{action}</i>}
    </div>
  );
}

export function Departures() {
  return (
    <Shell at="Departures">
      <Head title="Departures" note="Thursday 19 December, tide turns at 14:20" action="Schedule a departure" />
      <div className="tw-stats">
        <div><b>12</b><span>leaving today</span></div>
        <div><b>3</b><span>waiting for a pilot</span></div>
        <div><b>41 min</b><span>average turnaround</span></div>
      </div>
      <div className="tw-table">
        <div className="tw-row tw-th"><span>Vessel</span><span>Berth</span><span>Pilot</span><span>Status</span><span>Leaves</span></div>
        {BOATS.map(([name, berth, pilot, state, label, time]) => (
          <div className="tw-row" key={name} data-boat={state === 'late' ? 'late' : undefined}>
            <span>{name}</span><span>{berth}</span><span>{pilot}</span>
            <span className="tw-state" data-state={state}>{label}</span><span>{time}</span>
          </div>
        ))}
      </div>
    </Shell>
  );
}

const BERTHS = [['North 1', ''], ['North 2', 'Grey Heron'], ['North 4', 'Marisol'], ['East 1', 'Calder'], ['East 3', 'Petrel II'], ['South 6', 'Windrose']];

export function Berths() {
  return (
    <Shell at="Berths">
      <Head title="Berths" note="Five of six in use" />
      <div className="tw-swap">
        <div className="tw-old tw-table">
          {BERTHS.map(([berth, boat]) => (
            <div className="tw-row tw-row-3" key={berth}><span>{berth}</span><span>{boat || 'Free'}</span><span>9.5 m</span></div>
          ))}
        </div>
        <div className="tw-new tw-map">
          <i className="tw-quay" />
          {BERTHS.map(([berth, boat], i) => (
            <div key={berth} className="tw-slip" data-free={!boat || undefined} style={{ '--i': i } as React.CSSProperties}>
              <span>{berth}</span>
              <svg viewBox="0 0 30 74" aria-hidden="true"><path d="M15 2c8 9 12 20 12 34v32a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V36C3 22 7 11 15 2Z" /></svg>
              <span>{boat || 'Free'}</span>
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

const CREW = [['IO', 'I. Okafor', 1], ['RL', 'R. Lindqvist', 0], ['AB', 'A. Baptiste', 0], ['MS', 'M. Sato', 1], ['JV', 'J. Varga', 0], ['TN', 'T. Nkemelu', 1], ['EH', 'E. Hallam', 0], ['PC', 'P. Costa', 1]] as const;

export function Crews() {
  return (
    <Shell at="Crews">
      <Head title="Crews" note="Eight pilots on shift until 18:00" />
      <div className="tw-crew">
        {CREW.map(([short, name, free]) => (
          <div key={name} data-free={free ? '' : undefined}><i>{short}</i><b>{name}</b><span>{free ? 'Free now' : 'On a vessel'}</span></div>
        ))}
      </div>
    </Shell>
  );
}

const TIDES = [['02:10', 'Low', '0.8 m'], ['08:05', 'High', '4.1 m'], ['14:20', 'Low', '1.1 m'], ['20:35', 'High', '3.9 m']];

export function Tides() {
  return (
    <Shell at="Tides">
      <Head title="Tides" note="Thursday 19 December" />
      <div className="tw-swap">
        <div className="tw-old tw-table">
          <div className="tw-row tw-row-3 tw-th"><span>Time</span><span>Tide</span><span>Height</span></div>
          {TIDES.map(([time, kind, height]) => (
            <div className="tw-row tw-row-3" key={time}><span>{time}</span><span>{kind}</span><span>{height}</span></div>
          ))}
        </div>
        <div className="tw-new tw-tide">
          <svg viewBox="0 0 360 150" preserveAspectRatio="none" aria-hidden="true">
            <path className="tw-sea" d="M0 84C16 112 24 118 34 118c36 0 50-92 88-92s54 84 92 84 54-78 92-78c22 0 38 26 54 52v66H0Z" />
            <path className="tw-line" pathLength="1" d="M0 84C16 112 24 118 34 118c36 0 50-92 88-92s54 84 92 84 54-78 92-78c22 0 38 26 54 52" />
          </svg>
          {TIDES.map(([time, , height], i) => (
            <span key={time} style={{ left: `${[9.5, 34, 59.5, 85][i]}%`, top: i % 2 ? '0%' : '82%' }}><b>{time}</b> {height}</span>
          ))}
        </div>
      </div>
    </Shell>
  );
}

export function Phone() {
  return (
    <div className="tw tw-phone">
      <strong>Departures</strong>
      <span>Tide turns at 14:20</span>
      {BOATS.map(([name, berth, , state, label, time]) => (
        <div className="tw-prow" key={name}>
          <div><b>{name}</b><span className="tw-state" data-state={state}>{berth}, {label.toLowerCase()}</span></div>
          <em>{time}</em>
        </div>
      ))}
    </div>
  );
}
