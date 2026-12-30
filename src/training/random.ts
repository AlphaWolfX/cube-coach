/** The same numbers, from 0 up to 1, for the same seed, so asking for a plan twice gives the same one. */
export function dice(seed: number): () => number {
  let x = (Math.abs(Math.floor(seed)) % 2_147_483_646) + 1;
  const roll = () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647;
  // Seeds that are close together start with numbers that are too.
  for (let i = 0; i < 3; i++) roll();
  return roll;
}

export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const left = [...list];
  return list.map(() => left.splice(Math.floor(random() * left.length), 1)[0]);
}
