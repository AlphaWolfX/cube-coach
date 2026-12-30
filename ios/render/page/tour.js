/** Added to the finished app in the simulator: opens the comparison page and uses both cubes as a person would. */
(async () => {
  const $ = (selector) => document.querySelector(selector);
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  if (!location.pathname.includes('/lab/')) {
    if (localStorage.toured) return;
    localStorage.toured = 1;
    await wait(6000);
    location.href = 'lab/index.html?entry=C&seconds=4';
    return;
  }
  await wait(5000);
  for (const name of ['D', 'C', 'D']) {
    $(`[data-entry=${name}]`).click();
    await wait(4000);
    for (let i = 0; i < 6; i++) { $('#turn').click(); await wait(250); }
    await wait(1500);
  }
  $('#coach').click();
  await wait(3000);
  $('#coach').click();
  $('#test-all').click();
  await wait(1000);
  while (!$('#stop').hidden) await wait(500);
  await wait(4000);
  $('#back').click();
})();
