import { elOf } from '../canvas/stage.js';
import { S, on } from '../store.js';
import { workOn } from './at-work.js';

/** On the canvas, the label of a screen an agent works on says what it is doing there. */
export function initLive() {
  const draw = () => {
    for (const id of S.working) {
      const name = elOf(id)?._name;
      const step = workOn(id);
      if (name && name.dataset.step !== step) name.dataset.step = step;
    }
  };
  on('working agent agent-step tasks task-step state', draw);
}
