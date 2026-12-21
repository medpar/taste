import { Icon } from '../icons';
import { setMotion, useMotion } from '../motion';
import { COMMENTS } from './comments';
import type { Review } from './use-review';

/** Taste's comment panel, holding the review of this page. Each comment is a button that plays its fix. */
export function Rail({ review, ref }: { review: Review; ref: React.Ref<HTMLElement> }) {
  const { step, seen, now, playing, replay, finish, show, resume } = review;
  const motion = useMotion();
  const current = now?.i ?? (step ? step - 1 : 0);
  return (
    <aside className="rail" ref={ref} aria-label="The review of this page">
      <header>
        <strong>Comments</strong>
        <span>{step === COMMENTS.length ? 'All fixed' : `${COMMENTS.length - step} open`}</span>
      </header>
      <p className="rail-intro">This page opened as a generated template. Six comments fixed it. Pick one to watch it land.</p>
      <ol>
        {COMMENTS.map((comment, i) => {
          const working = now?.i === i && now.phase !== 'done' && step <= i;
          const state = working ? 'work' : step > i ? 'done' : 'open';
          return (
            <li key={comment.on} data-seen={i < seen} data-state={state} data-current={i === current}>
              <button type="button" onClick={() => show(i)}>
                <span className="pin" data-state={state}>{state === 'done' ? <Icon name="check" size={12} /> : i + 1}</span>
                <span className="rail-say">{comment.say}</span>
                <span className="rail-on">{working && now?.phase === 'work' ? 'Agent is on it' : comment.on}</span>
              </button>
              <ul data-on={step > i}>
                {comment.did.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </li>
          );
        })}
      </ol>
      <footer>
        {playing
          ? <button type="button" className="btn btn-small" onClick={finish}>Skip to the end</button>
          : motion === 'still'
            ? <button type="button" className="btn btn-small" onClick={() => { setMotion(true); replay(); }}>Play it with motion</button>
            : <button type="button" className="btn btn-small" onClick={replay}>Play it again</button>}
        {!playing && step === COMMENTS.length && motion === 'chosen' && <button type="button" className="btn btn-small" onClick={() => setMotion(false)}>Motion off</button>}
        {!playing && step < COMMENTS.length && <button type="button" className="btn btn-small" onClick={resume}>Fix the rest</button>}
      </footer>
    </aside>
  );
}
