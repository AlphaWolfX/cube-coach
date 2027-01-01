/** What's written of a thought on a page: eight words at most, whatever the voice goes on to say. */
import { describe, expect, it } from 'vitest';
import { CASES, HANDLES } from '../src/lastlayer';
import { MOST_WORDS, atAGlance } from '../src/ui/glance';

const words = (text: string) => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

describe('a thought at a glance', () => {
  it('is all of it when it’s short', () => {
    expect(atAGlance('Blue goes in and sets up red.')).toBe('Blue goes in and sets up red.');
    expect(atAGlance('Bar in front. Top to the left.')).toBe('Bar in front. Top to the left.');
    expect(atAGlance('')).toBe('');
  });

  it('is its first sentences when it’s long', () => {
    expect(atAGlance('Top twice, and again. Then a sexy move in the middle.')).toBe('Top twice, and again.');
    expect(atAGlance('Headlights on the left. One block, in front, not touching.')).toBe('Headlights on the left.');
    expect(atAGlance('F first. Two more. Then the rest of it comes after all that.')).toBe('F first. Two more.');
  });

  it('is the start of one long sentence, or nothing', () => {
    expect(atAGlance('Three primes, then the T perm with another ending.')).toBe('Three primes.');
    expect(atAGlance('The front edge goes right so the right side comes to you.')).toBe('');
  });

  it('never has more than eight words, for anything said about a case', () => {
    const said = CASES.flatMap(({ id, look }) => [look, HANDLES[id].idea, ...HANDLES[id].parts.map(([, thought]) => thought)]);
    expect(said.length).toBeGreaterThan(200);
    for (const text of said) expect(words(atAGlance(text)), text).toBeLessThanOrEqual(MOST_WORDS);
  });

  it('always leaves what to look for', () => {
    for (const { look } of CASES) expect(atAGlance(look), look).not.toBe('');
  });
});
