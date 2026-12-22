/** Three ways to draw the same phone screen, so they can be told apart from across the room. */
const BOATS = [['Marisol', 'North 4', '09:40'], ['Grey Heron', 'North 2', '10:15'], ['Calder', 'East 1', '11:05'], ['Petrel II', 'East 3', '12:30'], ['Windrose', 'South 6', '13:50']];

function Times() {
  return (
    <div className="tw tw-phone p-times">
      {BOATS.map(([name, berth, time]) => <div key={name}><b>{time}</b><span>{name}, {berth}</span></div>)}
    </div>
  );
}

function Next() {
  return (
    <div className="tw tw-phone p-next">
      <span>Next out</span>
      <b>Grey Heron</b>
      <strong>35<small>min</small></strong>
      <p>Leaves North 2 at 10:15. Still waiting for a pilot.</p>
      <i className="tw-btn">Call a pilot</i>
      <span>Then Calder at 11:05</span>
    </div>
  );
}

function Day() {
  const at = (time: string) => { const [h, m] = time.split(':').map(Number); return `${((h + m / 60 - 9) / 5.6) * 100}%`; };
  return (
    <div className="tw tw-phone p-day">
      <strong>Today</strong>
      <div>
        {[9, 10, 11, 12, 13, 14].map((h) => <span key={h} style={{ top: at(`${h}:00`) }}>{h}</span>)}
        {BOATS.map(([name, berth, time], i) => <i key={name} data-side={i % 2} style={{ top: at(time) }}><b>{name}</b>{berth}</i>)}
      </div>
    </div>
  );
}

export const WAYS = [
  { id: 'times', say: 'Times first', Phone: Times },
  { id: 'next', say: 'Only the next boat', Phone: Next },
  { id: 'day', say: 'The day as a line', Phone: Day },
];
