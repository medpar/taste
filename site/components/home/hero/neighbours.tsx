import { Board } from '../board';
import { Departures, Phone } from '../tidewater';
import { Slop } from './slop';

/** One take on the home page, in em so it fits any board. */
function Take({ kind, children }: { kind: string; children?: React.ReactNode }) {
  return (
    <div className="take-box">
      <div className="take" data-kind={kind}>
        <b>The design canvas your coding agent can use</b>
        <span>Comment on any element. Your agent edits the file.</span>
        <i>Get started</i>
        {children}
      </div>
    </div>
  );
}

/** What else is on the canvas when the camera pulls back. Placed in shares of the main board (css/canvas.css). */
export function Neighbours() {
  return (
    <div className="around" aria-hidden="true">
      <p className="world-text">Pull back, and this page is one screen on a canvas.</p>
      <div className="postit" data-at="1">Say what it does in the first line. No adjectives.</div>
      <div className="postit" data-at="2" data-tone="pink">Read it on a phone before you call it done</div>
      <Board className="at-slop" name="Home, as generated"><Slop /></Board>
      <Board className="at-big" name="Home, big type"><Take kind="big" /></Board>
      <Board className="at-dark" name="Home, dark"><Take kind="dark"><div className="tw-box"><Departures /></div></Take></Board>
      <Board className="at-phone" name="Home phone"><Take kind="phone"><div className="tw-box"><Phone /></div></Take></Board>
      <Board className="at-phone2" name="Home phone, dark"><Take kind="phone-dark"><div className="tw-box"><Phone /></div></Take></Board>
      <Board className="at-tokens" name="Tokens">
        <div className="take-box">
          <div className="swatches">
            {['surface', 'ink', 'accent', 'line', 'open', 'done'].map((name) => <div key={name}><i data-c={name} />{name}</div>)}
            <p><b>Aa</b><b>Aa</b><b>Aa</b></p>
          </div>
        </div>
      </Board>
    </div>
  );
}
