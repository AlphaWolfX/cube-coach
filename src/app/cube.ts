import { CubeView, REACH, type Seen } from '../view3d';
import { type DrawnCube, Picture } from './picture';

/** Three sides about equally, so that every layer shows. */
const LOOK = { turn: 40, height: 32 };

function draw(host: HTMLElement, seen?: (seen: Seen) => void): DrawnCube {
  // Pages lie over the cube, so a finger never reaches it.
  const view = new CubeView(host, { drag: false });
  view.setLook(LOOK, true);
  view.onFrame = seen ?? null;
  return {
    show: (state) => view.show(state),
    turn: (turn, ms) => view.turn(turn, ms),
    setTurn: (face, progress) => view.setTurn(face, progress),
    hold: (orientation) => view.hold(orientation),
    setHold: (hold) => view.setHold(hold),
    next: (turn, wrong, unshown) => view.showNext(turn, { wrong, unshown }),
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

/** The app's one cube, looking the same on every page, moving or still. `seen` hears of every picture that's drawn. */
export const createPicture = (seen?: (seen: Seen) => void): Picture => new Picture((host) => draw(host, seen), REACH);
