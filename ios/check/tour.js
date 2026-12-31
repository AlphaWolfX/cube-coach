/**
 * Goes through the finished app the way its owner would, with a pretend cube. .github/workflows/iphone.yml puts it
 * into a copy of the app and runs that in a simulated iPhone. It writes down each place it got to in tour.txt, among
 * the app's documents, and "Finished" at the end. In a browser the lines are in `tour`. Towards the end the app starts
 * the page anew several times, for newer versions of its web part: the tour goes on from where it was.
 */
(async () => {
  if (!location.search.includes('simulate')) return location.replace('index.html?simulate#/solve');

  /** What outlasts a page that starts anew: the lines so far, and where the newer versions had got to. */
  const kept = JSON.parse(sessionStorage.getItem('tour') ?? 'null') ?? { lines: [] };
  const keep = (more) => sessionStorage.setItem('tour', JSON.stringify(Object.assign(kept, more)));
  const lines = window.tour = kept.lines;
  const note = async (line) => {
    lines.push(line);
    keep();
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

  const app = (plugin, name, options = {}) => window.Capacitor.nativePromise(plugin, name, options);
  const speech = (name, options) => Promise.race([window.Capacitor?.nativePromise?.('Speech', name, options), wait(12_000).then(() => 'no answer')]).catch((error) => String(error.message ?? error));
  const plain = (answer) => JSON.stringify(answer ?? 'none').replace(/\W+/g, ' ').trim();

  // Newer versions of the web part, which the app fetches from its own site (src/updates, and WebPart in
  // MainViewController.swift). Here they're made on the spot, so nothing depends on a network.
  const SHELF = 'NoCloud/updates';
  const bytesOf = (text) => new TextEncoder().encode(text).buffer;
  const fetched = async (path) => (await fetch(path)).arrayBuffer();
  const hashOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const base64 = (bytes) => {
    let text = '';
    for (let all = new Uint8Array(bytes), at = 0; at < all.length; at += 0x8000) text += String.fromCharCode(...all.subarray(at, at + 0x8000));
    return btoa(text);
  };
  /** Puts a web part where downloaded ones are kept, and gives its name. `wrong` is a file its list is mistaken about. */
  const shelve = async (made, files, wrong) => {
    const listed = [];
    for (const [path, bytes] of Object.entries(files)) {
      listed.push({ path, size: bytes.byteLength, sha256: path === wrong ? '0'.repeat(64) : await hashOf(bytes) });
      await app('Filesystem', 'writeFile', { path: `${SHELF}/v${made}/${path}`, directory: 'LIBRARY', data: base64(bytes), recursive: true });
    }
    await app('Filesystem', 'writeFile', { path: `${SHELF}/v${made}/update.json`, directory: 'LIBRARY', encoding: 'utf8', data: JSON.stringify({ made, shell: 1, files: listed }), recursive: true });
    return `v${made}`;
  };
  const refused = async (what, name) => {
    const why = await app('Updates', 'use', { name }).then(() => '', (error) => String(error.message ?? error));
    if (!why) throw new Error(`${what} was taken`);
    await note(`${what} is refused ${plain(why)}`);
  };
  /** The page starts anew from the version that waits, and the tour with it: `at` is where it goes on. */
  const startAnew = async (at, name) => {
    keep({ at, name });
    await app('Updates', 'restart');
    await wait(20_000);
    throw new Error('the page didn’t start anew');
  };
  const newerVersions = async () => {
    const own = await (await fetch('update.json')).json();
    const page = { 'index.html': await fetched('index.html'), 'tour.js': await fetched('tour.js') };
    if (!kept.at) {
      const state = await app('Updates', 'state');
      await note(`Updates ${plain(state)}`);
      if (state.started || state.shell !== own.shell) throw new Error('it didn’t start from the app’s own web part');
      keep({ made: own.made });
      await refused('A changed file', await shelve(own.made + 1_000, page, 'tour.js'));
      await refused('The same version', await shelve(own.made, page));
      // The app's own files as a newer version.
      const all = { ...page };
      for (const { path } of own.files) all[path] ??= await fetched(path);
      const name = await shelve(own.made + 2_000, all);
      await app('Updates', 'use', { name });
      await startAnew('newer', name);
    }
    if (kept.at === 'newer') {
      // The page says by itself that it drew.
      let state = await app('Updates', 'state');
      for (let tries = 0; tries < 50 && !state.drawn; tries++) {
        await wait(200);
        state = await app('Updates', 'state');
      }
      if (state.started !== kept.name || !state.drawn) throw new Error(`the newer version didn’t start and draw: ${plain(state)}`);
      await seen('A newer version');
      const name = await shelve(kept.made + 3_000, { 'index.html': bytesOf('<!doctype html><meta name="color-scheme" content="dark"><script src="tour.js"></script>'), 'tour.js': page['tour.js'] });
      await app('Updates', 'use', { name });
      await startAnew('empty', name);
    }
    if (kept.at === 'empty') {
      const state = await app('Updates', 'state');
      if (state.started !== kept.name || state.drawn) throw new Error(`the version that draws nothing didn’t start: ${plain(state)}`);
      await note('A version that draws nothing');
      keep({ at: 'back' });
      // Nothing is done about it here: the app has to notice, and bring back the web part it came with.
      await wait(30_000);
      throw new Error('the app stayed with a version that draws nothing');
    }
    const state = await app('Updates', 'state');
    if (state.started || state.failed !== kept.name) throw new Error(`it isn’t back at the app’s own web part: ${plain(state)}`);
    await app('Filesystem', 'rmdir', { path: SHELF, directory: 'LIBRARY', recursive: true });
    await seen('Back at its own web part');
  };

  let failed = '';
  addEventListener('error', ({ message }) => { failed ||= message; });
  addEventListener('unhandledrejection', ({ reason }) => { failed ||= String(reason); });
  try {
    if (!kept.at) await pages();
    if (window.Capacitor?.isNativePlatform?.()) await newerVersions();
    // Last, because the question about the microphone lies on top of everything from then on, and nobody answers it here.
    await note(`Listening ${plain(await speech('listen', { id: 1, language: 'en-US' }))}`);
    await speech('deafen', {});
    if (failed) throw new Error(failed);
    await note('Finished');
  } catch (error) {
    await note(`FAILED: ${error.message}, on ${location.hash}. Buttons: ${[...document.querySelectorAll('button')].filter((one) => !one.closest('[inert]')).map((one) => one.ariaLabel ?? one.innerText.trim()).join(' | ')}`);
  }

  async function pages() {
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
    await note(`Voice ${plain(await speech('voices', {}))}`);
    // Worked out before it's played, as every line should be, and the way it goes if that gives nothing. Each says which one it was.
    await note(`Speech ${plain(await speech('say', { words: 'U B perm. M two, U.' }))}`);
    await note(`Speech by iOS itself ${plain(await speech('say', { words: 'M two, U two.', direct: true }))}`);
    await standstill('from there to the voice');
    await backTo(/^Solve$/);
  }
})();
