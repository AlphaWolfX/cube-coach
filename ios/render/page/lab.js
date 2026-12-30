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

async function looks() {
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
  await choose('C');
  await test('#test', 40_000);
  await scene('results');
}

/** Whether the cube in the app survives its page being left and opened again, reloaded and even ended by iOS. */
async function run() {
  const round = Number(localStorage.round ?? 0);
  localStorage.round = round + 1;
  if (round === 0) await looks();
  else {
    await wait(2500);
    for (let i = 0; i < 4; i++) { $('#turn').click(); await wait(120); }
    await wait(500);
    say('result', 'round', round, '|', $('#note').textContent, '|', $('#readout').textContent, '|', document.querySelectorAll('.view.native.shown canvas').length, 'cube');
  }
  // Left while it's still turning.
  $('#turn').click();
  if (round < 6) {
    if (round % 2) location.reload(); else location.href = '../index.html';
  } else if (round < 8) {
    await wait(1000);
    say('kill', 'com.apple.WebKit.WebContent');
  } else {
    await scene('after-ending-the-page');
    say('kill', 'com.apple.WebKit.GPU');
    await wait(6000);
    $('#scramble').click();
    await wait(1000);
    say('result', 'still there |', $('#note').textContent, '|', $('#readout').textContent);
    await scene('after-ending-the-graphics');
    say('finished');
  }
}
/** Every cube after another, which can be too much for the simulator: then iOS ends the page, and the app has to carry on. */
async function everything() {
  if (!localStorage.all) {
    localStorage.all = 1;
    await choose('D');
    await test('#test-all', 150_000);
    await wait(15_000);
  } else {
    say('result', 'the page came back');
    await choose('D');
    $('#turn').click();
    await wait(1000);
    say('result', 'and its cube |', $('#note').textContent, '|', $('#readout').textContent);
    await scene('after-everything');
  }
  say('finished');
}
if (location.search.includes('seconds')) addEventListener('load', () => (location.search.includes('all') ? everything() : run()).catch((error) => say('failed', String(error))));
