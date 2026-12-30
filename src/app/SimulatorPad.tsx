import './SimulatorPad.css';
import { useState } from 'preact/hooks';
import type { Simulator } from './pretend';

const TURNS = ['U', "U'", 'R', "R'", 'F', "F'", 'D', "D'", 'L', "L'", 'B', "B'"];

/** Buttons that stand in for a real cube, only with `?simulate`. Small and out of the way until tapped. */
export function SimulatorPad({ simulator }: { simulator: Simulator }) {
  const [open, setOpen] = useState(false);
  const button = (text: string, action: () => unknown) => <button key={text} type="button" onClick={() => void action()}>{text}</button>;
  return (
    <div class="simulator small">
      {button(open ? 'Hide' : 'Pretend cube', () => setOpen(!open))}
      {open && (
        <>
          {button('Do the scramble', () => simulator.scramble())}
          {button('Solve in 15 s', () => simulator.solve(15))}
          {button('Solve in 50 s', () => simulator.solve(50))}
          {TURNS.map((turn) => button(turn, () => simulator.turn(turn)))}
          {button('Add 60 solves', () => simulator.fill())}
          {button('Tilt', () => simulator.tilt())}
          {button('Lose next turn', () => { simulator.cube.dropNext = 1; })}
          {button('Disconnect', () => simulator.cube.close())}
        </>
      )}
    </div>
  );
}
