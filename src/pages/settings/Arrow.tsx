import { useApp } from '../../app/context';
import { ARROW_NAMES } from '../../app/settings';
import { SCRAMBLE_HOLD } from '../../cube/hold';
import { SOLVED } from '../../cube/state';
import { ARROW_STYLES } from '../../view3d';
import { StillCube } from '../StillCube';

const SIZE = 104;
/** As the big cube is seen. */
const LOOK = { turn: 40, height: 32 };

/** Every look the arrow for the next turn can have, on a cube. */
export function ArrowChoices() {
  const { arrow } = useApp().settings;
  return (
    <div class="arrow-choices" role="radiogroup" aria-label="Arrow">
      {ARROW_STYLES.map((style) => (
        <button key={style} type="button" role="radio" aria-checked={arrow.value === style} onClick={() => { arrow.value = style; }}>
          <StillCube of={{ state: SOLVED, hold: SCRAMBLE_HOLD, look: LOOK, next: { face: 'U', quarters: 1 }, arrow: style, size: SIZE }} />
          <span class="small">{ARROW_NAMES[style]}</span>
        </button>
      ))}
    </div>
  );
}
