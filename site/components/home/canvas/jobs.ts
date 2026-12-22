import { Berths, Crews, Departures, Phone, Tides } from '../tidewater';

export interface Job { id: string; name: string; Screen: () => React.ReactNode; agent: 'Claude Code' | 'Codex'; ask: string; file: string; steps: string[]; done: string }

/** The requests on the wall. Each one changes its screen in a way you can see from across the room. */
export const JOBS: Job[] = [
  { id: 'departures', name: 'Departures', Screen: Departures, agent: 'Claude Code', ask: 'Put the late boat first and make it obvious', file: '01-departures.html', steps: ['Moving Calder to the top', 'Using the warning colour'], done: 'Late boat first, in amber' },
  { id: 'berths', name: 'Berths', Screen: Berths, agent: 'Codex', ask: 'Show this as a harbour map, not a table', file: '03-berths.html', steps: ['Drawing the quay', 'Placing six berths'], done: 'A map, free berth dashed' },
  { id: 'phone', name: 'Departures phone', Screen: Phone, agent: 'Claude Code', ask: 'Times I can read from the quay', file: '04-phone.html', steps: ['Setting the times larger'], done: 'Almost twice the size' },
  { id: 'crews', name: 'Crews', Screen: Crews, agent: 'Codex', ask: 'Who is free right now?', file: '05-crews.html', steps: ['Quieting pilots on a vessel', 'Marking who is free'], done: 'Four free pilots stand out' },
  { id: 'tides', name: 'Tides', Screen: Tides, agent: 'Claude Code', ask: 'Draw the tide as a curve', file: '06-tides.html', steps: ['Plotting four heights', 'Labelling high and low water'], done: 'One curve in place of the table' },
];

/** How many run at once, as in the app. */
export const AT_ONCE = 3;
export const stepsOf = (job: Job) => [`Reading ${job.file}`, ...job.steps, 'Checking a screenshot'];
