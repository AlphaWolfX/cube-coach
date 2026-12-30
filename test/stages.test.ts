import { describe, expect, it } from 'vitest';
import { Stages } from '../src/ui/CubeStage';

const at = (x: number, y: number, size: number) => ({ ring: null, place: () => ({ x, y, size }) });

describe('where the cube goes between pages', () => {
  it('glides from one page’s place to the next', () => {
    const stages = new Stages();
    stages.put('a', at(200, 200, 380));
    stages.put('b', at(200, 100, 180));
    stages.show('a', 'b', 0.5, 0.28);
    expect(stages.now).toMatchObject({ place: { x: 200, y: 150, size: 280 }, opacity: 1, shift: 0, cut: 0 });
  });

  it('moves with its own page when the other has no cube', () => {
    const stages = new Stages();
    stages.put('cube', at(200, 200, 380));
    // The page with the cube is closing to the right.
    stages.show('list', 'cube', 0.25, 0.28);
    expect(stages.now).toMatchObject({ opacity: 1, shift: 0.75, cut: 0 });
    // Another page slides over it, and hides it from the right.
    stages.show('cube', 'list', 0.25, 0.28);
    expect(stages.now).toMatchObject({ opacity: 1, shift: -0.07, cut: 0.25 });
    stages.show('cube', 'list', 1, 0.28);
    expect(stages.now.opacity).toBe(0);
  });

  it('is gone before another tab’s text arrives', () => {
    const stages = new Stages();
    stages.put('cube', at(200, 200, 380));
    stages.show('cube', 'list', 0.5);
    expect(stages.now).toMatchObject({ opacity: 0, shift: 0, cut: 0 });
  });

  it('goes on from where it was when it’s sent elsewhere midway', () => {
    const stages = new Stages();
    stages.put('a', at(200, 200, 380));
    stages.put('c', at(200, 100, 380));
    stages.show('a', 'list', 0.3);
    const { opacity } = stages.now;
    stages.show('list', 'c', 0);
    expect(stages.now).toMatchObject({ place: { y: 200 }, opacity });
    stages.show('list', 'c', 1);
    expect(stages.now).toMatchObject({ place: { y: 100 }, opacity: 1 });
    // After that, everything is as usual.
    stages.show('c', 'c', 1);
    stages.show('c', 'list', 0);
    expect(stages.now.opacity).toBe(1);
  });
});
