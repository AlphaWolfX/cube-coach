import type { ReadonlySignal } from '@preact/signals';
import { type ArrowStyle, CubeView, REACH } from '../view3d';
import { type DrawnCube, Picture } from './picture';

/** Three sides about equally, so that every layer shows. */
const LOOK = { turn: 40, height: 32 };

function draw(host: HTMLElement, arrow?: ReadonlySignal<ArrowStyle>): DrawnCube {
  // Pages lie over the cube, so a finger never reaches it.
  const view = new CubeView(host, { drag: false });
  view.setLook(LOOK, true);
  arrow?.subscribe((style) => view.setArrow(style));
  return {
    show: (state) => view.show(state),
    turn: (turn, ms) => view.turn(turn, ms),
    setTurn: (face, progress) => view.setTurn(face, progress),
    hold: (orientation) => view.hold(orientation),
    setHold: (hold) => view.setHold(hold),
    next: (turn, wrong) => view.showNext(turn, { wrong }),
    highlight: (highlight) => view.highlight(highlight),
    lookAt(pieces, colour) {
      if (pieces) return view.bringIntoView(pieces, colour);
      view.setLook(LOOK);
      return true;
    },
    peek: (pieces) => view.peek(pieces),
    rest: (resting) => view.rest(resting),
  };
}

/** The app's one cube, looking the same on every page, moving or still. `arrow` is how the next turn is shown. */
export const createPicture = (arrow?: ReadonlySignal<ArrowStyle>): Picture => new Picture((host) => draw(host, arrow), REACH);
