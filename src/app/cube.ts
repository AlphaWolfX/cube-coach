import { CubeView, REACH } from '../view3d';
import { type DrawnCube, Picture } from './picture';

/** Three sides about equally, so that every layer shows. */
const LOOK = { turn: 40, height: 32 };

function draw(host: HTMLElement): DrawnCube {
  // Pages lie over the cube, so a finger never reaches it.
  const view = new CubeView(host, { drag: false });
  view.setLook(LOOK, true);
  return {
    show: (state) => view.show(state),
    turn: (turn, ms) => view.turn(turn, ms),
    setTurn: (face, progress) => view.setTurn(face, progress),
    hold: (orientation) => view.hold(orientation),
    setHold: (hold) => view.setHold(hold),
    next: (turn, wrong) => view.showNext(turn, { wrong }),
    highlight: (highlight) => view.highlight(highlight),
    lookAt(pieces, colour, keep) {
      if (pieces && keep) { view.keepInView(pieces, colour); return true; }
      if (pieces) return view.bringIntoView(pieces, colour);
      view.setLook(LOOK);
      return true;
    },
    peek: (pieces) => view.peek(pieces),
    rest: (resting) => view.rest(resting),
  };
}

/** The app's one cube, looking the same on every page, moving or still. */
export const createPicture = (): Picture => new Picture(draw, REACH);
