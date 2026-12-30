import type { SimulatedCube } from '../bluetooth/simulated';
import { formatTurn, invertTurns } from '../cube/state';
import type { SolveFlow } from '../solve/flow';
import { $, button } from './dom';

/** Buttons that stand in for a real cube, on ?simulate pages only. */
export function addSimulatorButtons(cube: SimulatedCube, flow: SolveFlow): void {
  const pad = $('simulator');
  pad.hidden = false;
  const later = (turns: string[], gap: number) => turns.forEach((turn, i) => setTimeout(() => cube.turn(turn), i * gap));

  pad.append(
    button('Do the scramble', () => later(flow.guide.todo.map(formatTurn), 40)),
    button('Solve it', () => later(invertTurns(flow.scramble).split(' '), 150)));
  for (const turn of ['U', "U'", 'R', "R'", 'F', "F'", 'D', "D'", 'L', "L'", 'B', "B'"]) {
    pad.append(button(turn, () => cube.turn(turn)));
  }
  let angle = 0;
  const tilt = () => cube.tilt({ w: Math.cos(angle / 2), x: 0, y: 0, z: Math.sin(angle / 2) });
  pad.append(
    button('Tilt', () => { angle += Math.PI / 4; tilt(); }),
    button('Lose next turn', () => { cube.dropNext = 1; }));
  tilt();
}
