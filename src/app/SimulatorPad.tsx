import './SimulatorPad.css';
import { useEffect, useState } from 'preact/hooks';
import { useApp, useRouter } from './context';
import { turnText } from '../ui';
import type { Simulator } from './pretend';

const SIDES = ['U', 'R', 'F', 'D', 'L', 'B', "U'", "R'", "F'", "D'", "L'", "B'"];
/** Two layers at once, the middle ones, and the whole cube. */
const OTHERS = ['r', 'l', 'f', 'u', 'M', 'S', 'x', 'y', 'z', "r'", "l'", "f'", "u'", "M'", "S'", "x'", "y'", "z'"];
const STUCK = { cross: 'Stop at the cross', f2l: 'Stop at a pair', oll: 'Stop at an OLL', pll: 'Stop at a PLL' } as const;
/** Beside the phone there's room for it. */
const ROOMY = '(min-width: 1000px)';

/**
 * A drawer of buttons that stand in for a real cube, only with `?simulate`. Every button does what has to come
 * first by itself. The letters are meant as the cube is drawn, like all the others on screen. Closed, it's three
 * dots at the top. On a keyboard, the letters turn the sides, and with shift the other way round.
 */
export function SimulatorPad({ simulator }: { simulator: Simulator }) {
  const { link, settings } = useApp();
  const router = useRouter();
  const [open, setOpen] = useState(() => matchMedia(ROOMY).matches);
  const [more, setMore] = useState(false);
  /** On a phone there's only room for some of it, below the page. */
  const [part, setPart] = useState<'actions' | 'sides' | 'others'>('actions');
  const { path } = router.current.value;
  const press = (name: string, action: () => unknown) => {
    if (part === 'actions') setPart('sides');
    void simulator.press(name, action);
  };
  const button = (name: string, action: () => unknown) => (
    <button key={name} type="button" aria-pressed={simulator.doing.value === name} onClick={() => press(name, action)}>{name}</button>
  );
  /** Needs no cube. */
  const plain = (name: string, action: () => unknown) => <button key={name} type="button" onClick={() => void action()}>{name}</button>;
  /** Solves happen on the first tab. */
  const solving = (action: () => unknown) => () => {
    if (path !== 'solve') router.tab('solve');
    return action();
  };
  const turn = (text: string) => press(text, () => {
    if (!link.isFollowed) router.tab('solve');
    return simulator.turnLikeHands(text);
  });

  useEffect(() => {
    const typed = (event: KeyboardEvent) => {
      const face = /^[xyz]$/i.test(event.key) ? event.key.toLowerCase() : event.key.toUpperCase();
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !/^[URFDLBMxyz]$/.test(face) || (event.target as Element).closest('input, textarea')) return;
      turn(event.shiftKey ? `${face}'` : face);
    };
    addEventListener('keydown', typed);
    return () => removeEventListener('keydown', typed);
  });

  return (
    <>
      <button type="button" class="simulator-handle" aria-label="Pretend cube" aria-expanded={open} onClick={() => setOpen(!open)}>•••</button>
      {open && (
        <div class="simulator small" data-part={part}>
          <div class="simulator-main">
            {button('Scramble', solving(() => simulator.scramble(150)))}
            {button('Solve', solving(() => simulator.whole(15)))}
            {button('Clumsy solve', solving(() => simulator.whole(20, 'clumsily')))}
            {button('Solve with a slip', solving(() => simulator.whole(25, 'with a slip')))}
            {(['cross', 'f2l', 'oll', 'pll'] as const).map((step) => (
              <button key={step} type="button" aria-pressed={simulator.doing.value === STUCK[step]} onClick={() => {
                // In the tap itself, or some phones wouldn't let it speak.
                settings.cues.value = { ...settings.cues.peek(), voice: true };
                press(STUCK[step], solving(() => simulator.getStuck(step)));
              }}>{STUCK[step]}</button>
            ))}
            {button('Do what it asks', () => simulator.follow())}
            {plain('Add 60 solves', () => simulator.fill())}
            {plain('Use my real cube', () => location.assign(location.pathname))}
          </div>
          <div class="simulator-pad">
            {[SIDES, OTHERS].map((keys, i) => (
              <div key={i} class={`simulator-turns simulator-${i ? 'others' : 'sides'}`} style={{ '--keys': keys.length / 2 }}>
                {keys.map((text) => <button key={text} type="button" data-prime={text.endsWith("'") || undefined} onClick={() => turn(text)}>{turnText(text)}</button>)}
              </div>
            ))}
            <div class="simulator-bar">
              {button('Next turn', () => simulator.next())}
              <button type="button" class="simulator-switch" onClick={() => setPart(part === 'others' ? 'sides' : 'others')}>{part === 'others' ? 'U R F' : 'r M x'}</button>
              <button type="button" class="simulator-switch" onClick={() => setPart('actions')}>More</button>
            </div>
          </div>
          <button type="button" class="simulator-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button>
          {more && (
            <div>
              {button('Wrong turn', () => simulator.wrongTurn())}
              {button('Wrong way', () => simulator.wrongTurn(true))}
              {button('Best way', () => simulator.step())}
              {button('Long way', () => simulator.step(true))}
              {button('From memory', () => simulator.recall())}
              {button('Next part', () => simulator.nextPart())}
              {button('Solve in 50 s', solving(() => simulator.whole(50)))}
              {button('Stop halfway', solving(async () => { await simulator.scramble(90); await simulator.solve(15, 7); }))}
              {button('My own scramble', solving(() => simulator.ownScramble()))}
              {button('Solve it as it is', solving(() => simulator.asItIs()))}
              {button('Tilt', () => simulator.tilt())}
              {button('Drop out', () => simulator.dropOut())}
              {button('Drop for 3 s', () => simulator.dropOut(3_000))}
              {plain('Can’t find it next', () => { simulator.trouble = 'missing'; })}
              {plain('Ask for the address next', () => { simulator.trouble = 'address'; })}
              {plain(simulator.savingFails.value ? 'Save again' : 'Fail to save', () => { simulator.savingFails.value = !simulator.savingFails.peek(); })}
              {button('Low battery', () => { simulator.cube.battery = 9; simulator.cube.sendBattery(); })}
              {button('Lose next turn', () => { simulator.cube.dropNext = 1; })}
            </div>
          )}
        </div>
      )}
    </>
  );
}
