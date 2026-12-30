import './SimulatorPad.css';
import { useState } from 'preact/hooks';
import { useApp } from './context';
import { ARROW_STYLES } from '../view3d';
import { ARROW_NAMES } from './settings';
import type { Simulator } from './pretend';

const TURNS = ['U', "U'", 'R', "R'", 'F', "F'", 'D', "D'", 'L', "L'", 'B', "B'"];

/** A drawer of buttons that stand in for a real cube, only with `?simulate`. Closed, it's three dots at the top. */
export function SimulatorPad({ simulator }: { simulator: Simulator }) {
  const { link, settings: { arrow } } = useApp();
  const [open, setOpen] = useState(false);
  const button = (text: string, action: () => unknown) => <button key={text} type="button" onClick={() => void action()}>{text}</button>;
  return (
    <>
      <button type="button" class="simulator-handle" aria-label="Pretend cube" aria-expanded={open} onClick={() => setOpen(!open)}>•••</button>
      {open && (
        <div class="simulator small">
          <div>
            {link.status.value === 'on' ? button('Drop out', () => simulator.dropOut()) : button('Connect', () => simulator.connect())}
            {button('Use my real cube', () => location.assign(location.pathname))}
            {button('Scramble', () => simulator.scramble())}
            {button('Wrong turn', () => simulator.wrongTurn())}
            {button('Wrong way', () => simulator.wrongTurn(true))}
            {button('Follow turns', () => simulator.follow())}
            {button('Best way', () => simulator.step())}
            {button('Long way', () => simulator.step(true))}
            {button('From memory', () => simulator.recall())}
            {button('Next part', () => simulator.nextPart())}
            {button('Solve in 50 s', () => simulator.solve(50))}
            {button('Solve in 15 s', () => simulator.solve(15))}
            {button('Clumsily in 50 s', () => simulator.solveClumsily(50))}
            {button('Clumsily in 15 s', () => simulator.solveClumsily(15))}
            {button('Stop halfway', () => simulator.solve(15, 7))}
            {button('Add 60 solves', () => simulator.fill())}
          </div>
          <div>
            {button('Drop for 3 s', () => simulator.dropOut(3_000))}
            {button('Can’t find it next', () => { simulator.trouble = 'missing'; })}
            {button('Ask for the address next', () => { simulator.trouble = 'address'; })}
            {button(simulator.savingFails.value ? 'Save again' : 'Fail to save', () => { simulator.savingFails.value = !simulator.savingFails.peek(); })}
            {button('Low battery', () => { simulator.cube.battery = 9; simulator.cube.sendBattery(); })}
            {button('Lose next turn', () => { simulator.cube.dropNext = 1; })}
            {button('Tilt', () => simulator.tilt())}
            {button('Tip over and back', () => simulator.tipOver())}
            {button(`Arrow: ${ARROW_NAMES[arrow.value]}`, () => { arrow.value = ARROW_STYLES[(ARROW_STYLES.indexOf(arrow.peek()) + 1) % ARROW_STYLES.length]; })}
          </div>
          <div class="simulator-turns">{TURNS.map((turn) => button(turn, () => simulator.turn(turn)))}</div>
        </div>
      )}
    </>
  );
}
