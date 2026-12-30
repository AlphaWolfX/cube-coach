export interface TimedTurn {
  /** This device's clock when Bluetooth delivered the turn; null if it was lost and recovered later. */
  localTime: number | null;
  /** The cube's own clock; null if recovered. */
  cubeTime: number | null;
  /** This device's clock when the app learned of the turn, recovered or not. */
  arrived: number;
}

/**
 * Milliseconds from the first turn to each turn.
 *
 * The cube's clock isn't disturbed by Bluetooth delays but can run slightly fast
 * or slow, so over a long enough solve its speed is checked against this device's.
 */
export function turnTimes(turns: readonly TimedTurn[]): number[] {
  const known = turns.flatMap((turn, i) =>
    turn.cubeTime === null || turn.localTime === null ? [] : [{ i, cube: turn.cubeTime, local: turn.localTime }]);
  if (known.length === 0) return turns.map((turn) => Math.round(turn.arrived - turns[0].arrived));

  const [first] = known;
  const last = known[known.length - 1];
  const forwards = known.every((turn, k) => k === 0 || turn.cube >= known[k - 1].cube);
  const speed = forwards ? clockSpeed(known) : null;
  const time = (turn: { cube: number; local: number }) =>
    speed === null ? turn.local - first.local : (turn.cube - first.cube) * speed;

  const times = new Array<number>(turns.length).fill(0);
  known.forEach((turn, k) => {
    times[turn.i] = time(turn);
    // Recovered turns sit evenly between the ones around them.
    const before = known[k - 1];
    if (before) for (let i = before.i + 1; i < turn.i; i++) {
      times[i] = times[before.i] + ((times[turn.i] - times[before.i]) * (i - before.i)) / (turn.i - before.i);
    }
  });
  for (let i = last.i + 1; i < turns.length; i++) times[i] = time(last) + Math.max(0, turns[i].arrived - last.local);
  return times.map(Math.round);
}

/** How many of our milliseconds pass in one of the cube's; null if its clock can't be trusted. */
function clockSpeed(turns: { cube: number; local: number }[]): number | null {
  const span = turns[turns.length - 1].cube - turns[0].cube;
  if (turns.length < 8 || span < 3_000) return 1;
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const cube = mean(turns.map((t) => t.cube));
  const local = mean(turns.map((t) => t.local));
  const speed = turns.reduce((sum, t) => sum + (t.cube - cube) * (t.local - local), 0)
    / turns.reduce((sum, t) => sum + (t.cube - cube) ** 2, 0);
  return speed > 0.8 && speed < 1.25 ? speed : null;
}
