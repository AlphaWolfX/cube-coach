/** Runs inside the real app in the iPhone simulator and shows one scene after another. page.py takes the pictures. */
import { SOLVED, applyTurns, parseTurns } from '../../../src/cube/state';
import { create, still } from '../../../src/view3d/native';

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const say = (...what: unknown[]) => console.log('cube-check', ...what.map((w) => (typeof w === 'string' ? w : JSON.stringify(w))));

/** Tells page.py that a scene is ready, and leaves time for its picture. */
async function scene(name: string, settle = 700, stay = 6000): Promise<void> {
  $('header').textContent = name;
  await wait(settle);
  const place = (selector: string) => {
    const { x, y, width } = $(selector).getBoundingClientRect();
    return [x, y, width].map((v) => v * devicePixelRatio);
  };
  say('scene', name, { one: place('#one canvas'), two: place('#two canvas'), still: place('#still'), list: place('#list img') });
  await wait(stay);
}

const SCRAMBLE = "R2 F' U2 L D2 B' R U' F2 D L2 B";
const scrambled = applyTurns(SOLVED, SCRAMBLE);
const main = $<HTMLElement>('main');
const screen = $<HTMLElement>('.screen');

async function run(): Promise<void> {
  for (const [i, state] of [scrambled, SOLVED, applyTurns(SOLVED, "R U R' U'"), scrambled].entries()) {
    const img = new Image();
    img.src = await still({ state, size: 64, highlight: i === 3 ? ['UF', 'UR', 'UB', 'UL', 'U', 'R', 'F', 'L', 'B'] : null });
    $('#list').append(img);
  }
  let start = performance.now();
  const cube = await create($<HTMLCanvasElement>('#one canvas')).catch(async (error: unknown) => {
    // Tried again with other kinds of boxes beside it, to learn what iOS makes of them.
    say('result', 'not placed after', Math.round(performance.now() - start), 'ms', String(error));
    for (const [i, css] of ['', 'scrollbar-width: none', 'pointer-events: none', 'background: #123'].entries()) {
      const box = document.createElement('div');
      box.style.cssText = `position: absolute; top: ${i * 40}px; left: 0; width: 30px; height: 30px; overflow: scroll; ${css}`;
      box.innerHTML = `<div style="width: ${1000 + i * 100}px; height: 1000px"></div>`;
      $('#one').append(box);
    }
    await scene('not-placed');
    start = performance.now();
    return create($<HTMLCanvasElement>('#one canvas'));
  });
  say('result', 'placed after', Math.round(performance.now() - start), 'ms');
  cube.setHold({ up: 'U', front: 'F' });
  cube.show(scrambled);
  $<HTMLImageElement>('#still').src = await still({ state: scrambled, size: 300 });
  await scene('live');

  cube.stats();
  await wait(1500);
  cube.stats();
  await wait(300);
  say('result', 'frames drawn in a second of rest:', cube.stats().fps);

  cube.show(SOLVED);
  for (const turn of parseTurns(SCRAMBLE)) { cube.turn(turn); await wait(60); }
  await wait(100);
  cube.stats();
  await wait(100);
  say('result', 'while turning:', cube.stats());
  await scene('turned');

  cube.setTurn('U', 0.4);
  $<HTMLImageElement>('#still').src = await still({ state: scrambled, size: 300, turn: { face: 'U', progress: 0.4 } });
  await scene('halfway');
  cube.setTurn('U', 0);

  const cross = ['UF', 'UR', 'UB', 'UL', 'U', 'R', 'F', 'L', 'B'];
  cube.highlight(cross);
  $<HTMLImageElement>('#still').src = await still({ state: scrambled, size: 300, highlight: cross });
  await scene('black');
  cube.highlight(null);

  $('#sheet').classList.add('up');
  await scene('sheet');
  $('#sheet').classList.remove('up');

  main.scrollTop = 137;
  await scene('scrolled');
  main.scrollTop = 0;

  screen.style.cssText = 'transform: translateX(-80px) scale(.9); opacity: .5';
  await scene('page-moving');
  screen.style.cssText = 'display: none';
  await wait(1200);
  screen.style.cssText = '';
  await scene('shown-again');

  const second = await create($<HTMLCanvasElement>('#two canvas'));
  second.show(SOLVED);
  second.setHold({ up: 'D', front: 'F' });
  main.scrollTop = 420;
  await scene('two-cubes');
  second.dispose();
  main.scrollTop = 0;
  $<HTMLElement>('#one').style.width = $<HTMLElement>('#one').style.height = '200px';
  await scene('smaller');
  $<HTMLElement>('#one').style.cssText = '';

  // For the film: does the cube stay inside its frame while the page moves?
  $('#one').classList.add('framed');
  await wait(500);
  say('film');
  await wait(1500);
  start = performance.now();
  for (let i = 0; i < 3; i++) {
    main.scrollTo({ top: 90, behavior: 'smooth' });
    await wait(700);
    main.scrollTo({ top: 0, behavior: 'smooth' });
    await wait(700);
  }
  screen.style.transition = 'transform .5s';
  for (const x of [-220, 0, 120, 0]) {
    screen.style.transform = `translateX(${x}px)`;
    cube.turn({ face: 'R', quarters: 1 });
    await wait(650);
  }
  say('cut');
  cube.dispose();
  await scene('removed');
}

run().then(() => say('finished'), (error: unknown) => say('failed', String(error)));
