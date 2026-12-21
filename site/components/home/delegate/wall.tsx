'use client';

import { useRef, useState } from 'react';
import { JOBS, stepsOf, type Job } from './jobs';
import { useRuns, type Run } from './use-runs';

/** One screen being worked on: the request, what the agent is doing right now, and before or after. */
function Station({ job, run }: { job: Job; run: Run }) {
  const [before, setBefore] = useState(false);
  const done = run.state === 'done';
  const line = run.state === 'run' ? stepsOf(job)[run.step] : done ? job.done : run.state === 'queued' ? 'Waiting for its turn' : 'Ready';
  return (
    <figure className="station" data-id={job.id} data-state={run.state} data-no-pick>
      <div className="board">
        <div className="board-label"><span>{job.name}</span></div>
        <div className="ring" aria-hidden="true"><i /></div>
        <div className="sheet tw-box" data-after={done && !before ? '' : undefined} aria-hidden="true"><job.Screen /></div>
      </div>
      <figcaption>
        <p>{job.ask}</p>
        <div>
          <span className="station-line" key={line}>{run.state === 'run' && <b>{job.agent} </b>}{line}</span>
          {done && (
            <button type="button" aria-pressed={before} onClick={() => setBefore(!before)} aria-label={`${before ? 'Show after' : 'Show before'}: ${job.name}`}>{before ? 'Show after' : 'Show before'}</button>
          )}
        </div>
      </figcaption>
    </figure>
  );
}

export function Wall() {
  const root = useRef<HTMLDivElement>(null);
  const { runs, playing, start } = useRuns(root);
  const busy = runs.filter((run) => run.state === 'run').length;
  const left = runs.filter((run) => run.state !== 'done').length;
  return (
    <div ref={root}>
      <div className="wall">
        {JOBS.map((job, i) => <Station key={job.id} job={job} run={runs[i]} />)}
      </div>
      <div className="wall-foot" data-no-pick>
        <button type="button" className="btn" onClick={start} disabled={playing}>Hand them out again</button>
        <span>{left ? `${busy} running, ${left - busy} waiting` : 'All five done'}</span>
      </div>
    </div>
  );
}
