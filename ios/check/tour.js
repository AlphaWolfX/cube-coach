/**
 * Goes through the finished app the way its owner would, with a pretend cube. .github/workflows/iphone.yml puts it
 * into a copy of the app and runs that in a simulated iPhone. It writes down each place it got to in tour.txt, among
 * the app's documents, and "Finished" at the end. In a browser the lines are in `tour`.
 */
(async () => {
  if (!location.search.includes('simulate')) return location.replace('index.html?simulate#/solve');

  const lines = window.tour = [];
  const note = async (line) => {
    lines.push(line);
    await window.Capacitor?.nativePromise?.('Filesystem', 'writeFile', { path: 'tour.txt', directory: 'DOCUMENTS', encoding: 'utf8', data: `${lines.join('\n')}\n` });
  };
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  /** Something that can be pressed on the page in front, or in the tabs, by what's said aloud. */
  const button = (name) => [...document.querySelectorAll('button')].find((one) => !one.closest('[inert]') && !one.disabled
    && name.test(one.ariaLabel ?? one.innerText.trim()) && one.getClientRects().length);
  const until = async (what, find, patience = 20_000) => {
    for (const end = Date.now() + patience; Date.now() < end; await wait(100)) {
      const found = find();
      if (found) return found;
    }
    throw new Error(`waited for ${what}`);
  };
  const press = async (name) => {
    (await until(`a button that says ${name}`, () => button(name))).click();
    await wait(800);
  };
  const backTo = async (tab) => {
    while (!button(tab)) await press(/^Back$/);
    await press(tab);
  };
  const at = (path) => until(`the page ${path}`, () => location.hash.startsWith(`#/${path}`));
  /** Lets the page come to rest, and leaves time for a picture of it. */
  const seen = async (place) => { await wait(700); await note(place); await wait(2_500); };

  /** The longest time without a new picture since it was last written down. Something that holds up the whole app shows here. */
  let [longest, drawnAt] = [0, performance.now()];
  requestAnimationFrame(function draw(now) {
    [longest, drawnAt] = [Math.max(longest, now - drawnAt), now];
    requestAnimationFrame(draw);
  });
  const standstill = async (when) => {
    await note(`Longest standstill ${when} ${Math.round(longest)} ms`);
    longest = 0;
  };

  let failed = '';
  addEventListener('error', ({ message }) => { failed ||= message; });
  addEventListener('unhandledrejection', ({ reason }) => { failed ||= String(reason); });
  try {
    await until('a cube to connect', () => button(/^Connect cube$/));
    await standstill('while opening');
    await press(/^Connect cube$/);
    // Also the first tap, which makes the voice ready.
    await until('a scramble', () => document.querySelector('.turn-strip')).finally(() => standstill('after the first tap'));
    await simulate.fill(30);
    await seen('Scramble');
    await simulate.scramble(120);
    const solving = simulate.solveClumsily(9);
    await wait(4_000);
    await seen('Solving');
    await solving;
    await until('the result', () => button(/^Review$/));
    await seen('Result');
    await press(/^Review$/);
    await at('review/');
    await wait(1_000);
    await seen('Review');
    const { hash } = location;
    location.hash = `${hash.split(':')[0]}:0`;
    await wait(1_500);
    await seen('Review of the cross');

    await backTo(/^Train$/);
    await seen('Train');
    for (const step of ['Cross', 'F2L']) {
      await press(new RegExp(`^${step}`));
      await at(`train/${step.toLowerCase()}`);
      await wait(1_500);
      // Practice goes on for as long as they like, so only a few of its turns.
      for (const end = Date.now() + 6_000; Date.now() < end && await simulate.next() !== null;) await wait(200);
      await seen(step);
      await press(/^Back$/);
    }
    await press(/^PLL/);
    await at('train/pll');
    await seen('PLL');
    await until('a case', () => document.querySelector('.page-frame:not([inert]) .cases button')).then((one) => one.click());
    await at('train/case/');
    await wait(3_000);
    await seen('A case');

    await backTo(/^Progress$/);
    await seen('Progress');
    await press(/^Solve$/);
    location.hash = '#/settings';
    await at('settings');
    await wait(800);
    await seen('Settings');
    // Which voices it has. The simulated phone may have nothing to play it on, so it's only written down.
    const speech = (name, options) => Promise.race([window.Capacitor?.nativePromise?.('Speech', name, options), wait(12_000).then(() => 'no answer')]).catch((error) => String(error.message ?? error));
    const plain = (answer) => JSON.stringify(answer ?? 'none').replace(/\W+/g, ' ').trim();
    await note(`Voice ${plain(await speech('voices', {}))}`);
    // Worked out before it's played, as every line should be, and the way it goes if that gives nothing. Each says which one it was.
    await note(`Speech ${plain(await speech('say', { words: 'U B perm. M two, U.' }))}`);
    await note(`Speech by iOS itself ${plain(await speech('say', { words: 'M two, U two.', direct: true }))}`);
    await standstill('from there to the voice');
    await backTo(/^Solve$/);
    // Last, because the question about the microphone lies on top of everything from then on, and nobody answers it here.
    await note(`Listening ${plain(await speech('listen', { id: 1, language: 'en-US' }))}`);
    await speech('deafen', {});
    if (failed) throw new Error(failed);
    await note('Finished');
  } catch (error) {
    await note(`FAILED: ${error.message}, on ${location.hash}. Buttons: ${[...document.querySelectorAll('button')].filter((one) => !one.closest('[inert]')).map((one) => one.ariaLabel ?? one.innerText.trim()).join(' | ')}`);
  }
})();
