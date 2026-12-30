/** A cue that can't be given must never stop a solve. */
export function safely(act: () => void): void {
  try {
    act();
  } catch (error) {
    console.warn('A cue couldn’t be given.', error);
  }
}
