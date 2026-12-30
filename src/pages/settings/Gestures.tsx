import './Gestures.css';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { useActive, useCube } from '../../app/hooks';
import type { CubeListener } from '../../app/link';
import { Page } from '../../app/Pages';
import { type Command, HINTS, degreesBetween } from '../../cues';
import { SCRAMBLE_HOLD, algTurns, rotateHold } from '../../cube/hold';
import { SOLVED } from '../../cube/state';
import type { Quat } from '../../solve/tilt';
import { Button, CubeStage, Icon } from '../../ui';

const NAMES: Record<Command, string> = { next: 'Next', again: 'Again', more: 'Why' };
const COMMANDS = Object.keys(NAMES) as Command[];

/** Between two turns of the example, before it's turned back up, and before it begins again. */
const [TURN_MS, FLIP_MS, AGAIN_MS] = [420, 800, 1_500];
/** The next gesture comes once they've seen that this one worked. */
const SEEN_MS = 1_100;
/** If nothing was recognised this long after the last turn, it wasn't the gesture. */
const OVER_MS = 1_800;
/** Tipped further than this, they're trying it and not only holding the cube. */
const TRYING_DEGREES = 60;

/** Working the app with the cube: the picture shows each gesture, and they do it on their own. All three, and it's on. */
export function GesturesPage() {
  const { settings, cues, link, picture } = useApp();
  const router = useRouter();
  const active = useActive().value;
  const isOn = settings.cues.value.control;
  const [learned, setLearned] = useState<readonly Command[]>(isOn ? COMMANDS : []);
  const [current, setCurrent] = useState<Command>('next');
  /** While they try it, the picture is their own cube. */
  const [phase, setPhase] = useState<'showing' | 'trying' | 'worked'>('showing');

  const turnOn = (control: boolean) => { settings.cues.value = { ...settings.cues.peek(), control }; };
  const show = (command: Command) => { setCurrent(command); setPhase('showing'); };

  useCube(useMemo((): CubeListener => {
    let state = SOLVED;
    let still: Quat | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      still = null;
      cues.openControl(state, { [current]: () => { clearTimeout(timer); setPhase('worked'); } }, { learning: true });
    };
    const tried = () => {
      setPhase('trying');
      clearTimeout(timer);
      timer = setTimeout(() => { listen(); setPhase('showing'); }, OVER_MS);
    };
    return {
      cubeState(now) { state = now; listen(); },
      cubeTurn(move) { state = move.state; tried(); },
      cubeTilt(q) {
        still ??= q;
        if (current === 'more' && degreesBetween(still, q) > TRYING_DEGREES) tried();
      },
      cubeGone() { clearTimeout(timer); cues.closeControl(); },
    };
  }, [cues, current]));

  useEffect(() => {
    if (phase !== 'worked') return;
    const now = learned.includes(current) ? learned : [...learned, current];
    setLearned(now);
    const timer = setTimeout(() => {
      if (now.length === COMMANDS.length) turnOn(true);
      show(COMMANDS.find((command) => !now.includes(command)) ?? current);
    }, SEEN_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (!active || phase !== 'showing') return;
    const example = picture.borrow();
    const hold = link.hold.peek() ?? SCRAMBLE_HOLD;
    const acts = current === 'more' ? [() => example.setHold(rotateHold(hold, 'x', 2)), () => example.setHold(hold)]
      : algTurns(current === 'next' ? 'R R R R' : "R R' R R'", hold).map((turn) => () => example.turn(turn));
    const pause = current === 'more' ? FLIP_MS : TURN_MS;
    let done = 0;
    let timer = setTimeout(function act() {
      acts[done++ % acts.length]();
      timer = setTimeout(act, done % acts.length ? pause : AGAIN_MS);
    }, TURN_MS);
    return () => { clearTimeout(timer); example.release(); };
  }, [active, phase, current, picture]);

  const { status } = link;
  const connecting = status.value === 'connecting';
  const action = status.value !== 'on' ? <Button busy={connecting} onPress={() => void link.connect()}>{connecting ? 'Connecting' : 'Connect cube'}</Button>
    : isOn && <Button onPress={() => router.back()}>Done</Button>;
  return (
    <Page back action={action}>
      <CubeStage label="A cube showing the gesture" />
      <div class="gestures">
        <div class="gestures-names small" role="group" aria-label="Gestures">
          {COMMANDS.map((command) => (
            <button key={command} type="button" aria-pressed={command === current} onClick={() => show(command)}>
              {NAMES[command]}{learned.includes(command) && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
        <p class="body centre" role="status">{HINTS[current]}</p>
        {isOn && <Button kind="quiet" onPress={() => { turnOn(false); setLearned([]); show('next'); }}>Turn off</Button>}
      </div>
    </Page>
  );
}
