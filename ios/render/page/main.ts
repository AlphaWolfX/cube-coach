/** Runs inside the real app in the iPhone simulator and shows one scene after another. page.py takes the pictures. */
import { SOLVED, applyTurns, parseTurns } from '../../../src/cube/state';
import { create, still } from '../../../src/view3d/native';

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const say = (...what: unknown[]) => console.log('cube-check', ...what.map((w) => (typeof w === 'string' ? w : JSON.stringify(w))));

/** Tells page.py that a scene is ready, and leaves time for its picture. */
async function scene(name: string, settle = 600, stay = 4000): Promise<void> {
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
  let frames = 0;
  let counting = true;
  const count = () => { frames++; if (counting) requestAnimationFrame(count); };
  await wait(1000);
  count();
  await wait(2000);
  counting = false;
  say('result', 'the page draws', frames / 2, 'times a second');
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
  say('film', 'page');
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
  await interfaceScenes();
}

interface Place { x: number; y: number; size: number }
const PLACES: Record<'a' | 'b', Place> = { a: { x: 201, y: 290, size: 360 }, b: { x: 130, y: 200, size: 200 } };

/** The cube as the new interface moves it: by script, above opaque pages, with a ring partly behind it and partly in front. */
async function interfaceScenes(): Promise<void> {
  const [app, a, b, layer, rig] = ['#app', '#a', '#b', '.layer', '.rig'].map((one) => $<HTMLElement>(one));
  app.hidden = false;
  const put = ({ x, y, size }: Place, shift = 0) => {
    rig.style.transform = `translate(${x + shift * 402}px, ${y}px) translate(-50%, -50%) scale(${size / 360})`;
  };
  const between = (p: number): Place => ({
    x: PLACES.a.x + (PLACES.b.x - PLACES.a.x) * p, y: PLACES.a.y + (PLACES.b.y - PLACES.a.y) * p, size: PLACES.a.size + (PLACES.b.size - PLACES.a.size) * p,
  });
  /** Page two slides over page one, and the cube glides to its place there. */
  const glide = (p: number) => {
    a.style.cssText = `transform: translateX(${-30 * p}%)`;
    b.style.cssText = `transform: translateX(${100 - 100 * p}%)`;
    layer.style.clipPath = '';
    rig.style.opacity = '';
    put(between(p));
  };
  /** Page two has no cube, and covers the one that belongs to page one. */
  const cover = (p: number) => {
    glide(p);
    put(PLACES.a, -0.3 * p);
    layer.style.clipPath = p ? `inset(0 ${p * 100}% 0 0)` : '';
  };
  /** Pages fade into each other, and the cube fades out and in on the way. */
  const fade = (p: number) => {
    a.style.cssText = '';
    b.style.cssText = `opacity: ${p}`;
    layer.style.clipPath = '';
    put(p < 0.5 ? PLACES.a : PLACES.b);
    rig.style.opacity = String(Math.abs(1 - 2 * p));
  };
  const play = (how: (p: number) => void, from: number, to: number, ms = 700) => new Promise<void>((done) => {
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - begin) / ms);
      how(from + (to - from) * t * t * (3 - 2 * t));
      if (t < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });

  glide(0);
  const cube = await create($<HTMLCanvasElement>('#three'));
  cube.show(scrambled);
  await scene('ring');
  glide(0.5);
  await scene('gliding');
  cover(0.4);
  await scene('covered');
  fade(0.25);
  await scene('fading');
  fade(0);
  rig.style.visibility = 'hidden';
  await scene('hidden');
  rig.style.visibility = '';
  await scene('visible-again');

  say('film', 'glide');
  await wait(1500);
  for (const how of [glide, cover, fade]) {
    for (const [from, to] of [[0, 1], [1, 0]]) {
      cube.turn({ face: 'R', quarters: 1 });
      await play(how, from, to);
      await wait(250);
    }
  }
  // Hidden for a while, as on a page without a cube, and back.
  rig.style.visibility = 'hidden';
  await wait(1500);
  rig.style.visibility = '';
  await wait(1000);
  say('cut');
  cube.dispose();
  await wait(1500);
}

/** Waits for the fingers of ios/render/touch and says what reached the page. */
async function touch(): Promise<void> {
  const [app, a, rig] = ['#app', '#a', '.rig'].map((one) => $<HTMLElement>(one));
  app.hidden = false;
  app.classList.add('touch');
  $<HTMLElement>('#b').hidden = true;
  let touched = 0;
  const tell = () => {
    rig.style.transform = `translate(${PLACES.a.x}px, ${PLACES.a.y - a.scrollTop}px) translate(-50%, -50%)`;
    $('#told').textContent = `Touched ${touched}, scrolled ${Math.round(a.scrollTop)}`;
  };
  $('#press').addEventListener('click', () => { touched++; tell(); });
  a.addEventListener('scroll', tell);
  tell();
  (await create($<HTMLCanvasElement>('#three'))).show(scrambled);
}

(location.search === '?touch' ? touch() : run()).then(() => say('finished'), (error: unknown) => say('failed', String(error)));
