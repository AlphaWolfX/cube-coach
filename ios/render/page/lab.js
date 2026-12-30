/** Added to the comparison page in the simulator: presses its buttons as a person would, and says what comes out. */
const $ = (selector) => document.querySelector(selector);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (...what) => console.log('cube-check', ...what);
const scene = async (name) => { say('scene', name); await wait(4000); };

async function choose(name) {
  $(`[data-entry=${name}]`).click();
  await wait(5000);
  say('result', name, 'pressed:', $(`[data-entry=${name}]`).getAttribute('aria-pressed'), '|', $('#note').textContent, '|', $('#readout').textContent);
}

/** A finger across the cube. */
async function drag(dx, dy) {
  const { left, top, width, height } = $('#stage').getBoundingClientRect();
  const at = (type, k) => $('#stage').dispatchEvent(new PointerEvent(type, {
    bubbles: true, isPrimary: true, pointerId: 7, clientX: left + width / 2 + dx * k, clientY: top + height / 2 + dy * k,
  }));
  at('pointerdown', 0);
  for (let i = 1; i <= 20; i++) { at('pointermove', i / 20); await wait(16); }
  at('pointerup', 1);
}

async function test(button, longest) {
  $(button).click();
  await wait(1000);
  for (const end = performance.now() + longest; !$('#stop').hidden && performance.now() < end;) await wait(500);
  for (const line of $('#results pre').textContent.split('\n')) say('result', line);
  say('result', $('#stop').hidden ? 'ended' : 'still running', '|', $('#note').textContent);
}

async function run() {
  await choose('D');
  await scene('D');
  await choose('C');
  await scene('C');
  await drag(70, -40);
  await wait(500);
  await scene('C-tilted');
  await choose('D');
  await scene('D-tilted');
  $('#coach').click();
  await wait(1000);
  await scene('D-black');
  $('#coach').click();
  await test('#test', 40_000);
  await test('#test-all', 150_000);
  await scene('results');
}
if (location.search.includes('seconds')) addEventListener('load', () => run().then(() => say('finished'), (error) => say('failed', String(error))));
