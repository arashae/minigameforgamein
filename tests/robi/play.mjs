// From the React project: npm run build && node tests/robi/play.mjs
// Requires Chrome and Playwright with clock support (also resolved via NODE_PATH).
// Serve only the production build. All API responses are in-memory fixtures.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../../', import.meta.url));
assert.ok(existsSync(new URL('../../dist/index.html', import.meta.url)), 'Run npm run build first');
const start = Date.UTC(2027, 0, 1, 9);
const rivalName = 'گروه نارنج';
const playerName = 'گروه آزمایش';
const server = await preview({
  root,
  configFile: false,
  base: process.env.VITE_BASE_PATH || '/',
  preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
  logLevel: 'error',
});
let browser;

async function isolate(context, index, issues) {
  const api = { starts: 0, submissions: [], reads: 0 };
  const scores = [
    {
      id: 'sample-rival',
      name: rivalName,
      money: 204,
      waves: 5,
      orders: 39,
      dateEpochMs: start - 86400000,
      university: 'دانشگاه تهران',
    },
  ];
  const runToken = 'local-smoke-run';
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (url.origin !== index.origin) {
      issues.push('Off-origin request: ' + url.origin);
      return route.abort();
    }
    const endpoint = url.pathname.slice(index.pathname.length);
    if (method === 'GET' && endpoint === 'api/leaderboard') {
      api.reads++;
      return route.fulfill({ json: { scores } });
    }
    if (method === 'POST' && endpoint === 'api/run/start') {
      api.starts++;
      return route.fulfill({ json: { runToken } });
    }
    if (method === 'POST' && endpoint === 'api/scores') {
      const submission = req.postDataJSON();
      api.submissions.push(submission);
      // Keep private profile data, tokens and edit secrets out of the fixture response.
      const { id, name, waves, orders, money, invested } = submission;
      scores.push({ id, name, waves, orders, money, invested, dateEpochMs: start });
      return route.fulfill({ json: { scores } });
    }
    if (method !== 'GET' || url.pathname.includes('/api/')) {
      issues.push('Unexpected request: ' + method + ' ' + url.pathname);
      return route.fulfill({ status: 404, json: {} });
    }
    return route.continue();
  });
  return api;
}

async function play(touch, test) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    viewport: touch ? { width: 375, height: 667 } : { width: 1366, height: 900 },
    hasTouch: touch,
    isMobile: touch,
  });
  const page = await context.newPage();
  const issues = [];
  const index = new URL(server.resolvedUrls.local[0]);
  const api = await isolate(context, index, issues);
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('requestfailed', (r) => issues.push(r.url().slice(0, 120)));
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  const el = (selector) => page.locator(selector);
  const screen = async (id) => {
    await el('#' + id).waitFor();
    assert.deepEqual(await el('.screen:visible').evaluateAll((nodes) => nodes.map((n) => n.id)), [id]);
  };
  // Stay inside the game's 100 ms maximum frame delta. The real frame loop
  // still visits every 1/60 s simulation tick, with fewer intermediate paints.
  const advance = async (ms) => {
    while (ms > 0) {
      const frame = Math.min(100, ms);
      await page.clock.fastForward(frame);
      ms -= frame;
    }
  };
  const act = (selector) => (touch ? el(selector).tap() : el(selector).click());
  const station = (i) => `[data-station="${i}"]`;
  const hit = (i) => act(station(i));
  const digits = async (selector) => {
    const text = (await el(selector).innerText()).replace(/[۰-۹]/g, (c) =>
      String(c.charCodeAt(0) - 0x6f0),
    );
    return (text.replace(/٬/g, '').match(/\d+/g) || []).map(Number);
  };
  const check = async (selector, number) => assert.equal((await digits(selector))[0], number, selector);
  try {
    await page.clock.install({ time: start });
    // Resolve the initial fetch before moving the browser clock past its timeout.
    const [initialBoard] = await Promise.all([
      page.waitForResponse('**/api/leaderboard'),
      page.goto(index.href),
    ]);
    await initialBoard.finished();
    await page.clock.pauseAt(start + 60_000);
    await page.evaluate(() => document.fonts.ready);
    await screen('home');
    assert.equal(await el('iframe').count(), 0, 'Use the native React screens');
    assert.equal(await el('html').getAttribute('dir'), 'rtl');
    assert.equal(await el('html').getAttribute('lang'), 'fa');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await act('#home [data-do="sound"]');
    await test({ page, el, screen, act, station, hit, check, digits, api, advance, touch });
    assert.deepEqual(issues, [], 'Page errors, unexpected network requests or broken resources');
  } catch (err) {
    console.error(await el('.screen:visible, #modal[open]').allInnerTexts(), issues);
    throw err;
  } finally {
    await context.close();
  }
}

async function quick({ page, el, screen, act, station, hit, check, digits, api, advance, touch }) {
  const join = '#home [data-do="join"]';
  const accept = '#join [data-do="accept"]';
  if (touch) await act(join);
  else {
    for (let i = 0; i < 10 && !(await el(join + ':focus').count()); i++)
      await page.keyboard.press('Tab');
    assert.ok(await el(join + ':focus').count(), 'Challenge entry is reachable by keyboard');
    await page.keyboard.press('Enter');
  }
  await el('#code').fill('G0000-0CRPX');
  assert.ok(await el(accept).isDisabled());
  assert.ok(await el('#modal').isVisible(), 'A typo must not start a run');

  // Paste-equivalent insertion keeps the OS clipboard untouched. Seed 12, three waves, 22 cans.
  await el('#code').fill('');
  await page.keyboard.insertText(
    'تو کارخونهٔ رُبی ۳ دور رو رد کردم و ۲۲ قوطی رب فرستادم! 🍅\nکد چالش\ng۰۰۰۰-۰crpn',
  );
  assert.match(await el('#target').innerText(), /۳ دور و ۲۲ قوطی/);
  if (touch) await act(accept);
  else await el(accept).press('Enter');
  await screen('play');
  await advance(3500);
  await check('#time', 20);
  assert.match(await el('#time').innerText(), /۲۰/);
  assert.equal(await el('#plant [data-station]').count(), 4);
  const power = async (i, pressed) =>
    assert.equal(await el(station(i)).getAttribute('aria-pressed'), String(pressed));

  async function shift(seconds, pause = false) {
    await hit(0);
    await power(0, true);
    await advance(2000);
    await hit(3);
    await power(0, false);
    await power(3, true);
    if (pause) {
      await act('#play [data-do="pause"]');
      assert.ok(await el('#modal').isVisible());
      const hud = await el('#play .hud').innerText();
      await advance(7500);
      assert.equal(await el('#play .hud').innerText(), hud, 'Paused game advanced');
      if (touch) await act('#modal .close');
      else await page.keyboard.press('Escape');
      assert.ok(await el('#modal').isHidden());
    }
    await advance(seconds * 1000 - 2000 + 350);
  }

  async function buyTime(amount, funds, balance) {
    await screen('shop');
    await check('#funds', funds);
    assert.ok(await el('#plus').isDisabled(), 'Shop needs a short lock after a wave');
    assert.ok(await el('#skip').isDisabled());
    await check('#balance', funds);
    await advance(1600);
    await act('#plus');
    await act('#minus');
    await check('#balance', funds);
    for (let i = 0; i < amount; i++) await act('#plus');
    await check('#balance', balance);
    await act('#buy');
    await screen('play');
    await check('#money', balance);
  }

  await shift(20, true);
  const firstShop = await el('#offers').innerText();
  await buyTime(3, 68, 13);
  await check('#time', 23);
  await shift(23);
  await buyTime(2, 67, 7);
  await check('#time', 25);
  await shift(25);
  await screen('result');
  assert.deepEqual(await digits('#numbers'), [3, 24, 67]);
  assert.match(await el('#final-title').innerText(), /رکورد دوستت رو زدی/);
  await act('#result [data-do="invite"]');
  assert.equal(await el('#token').innerText(), 'G0000-0CRR9');
  const invitation = await el('#message').inputValue();
  assert.ok(invitation.endsWith('G0000-0CRR9'));
  assert.doesNotMatch(invitation, /file:|https?:/i);
  assert.match(invitation, /۲۴ قوطی/);
  assert.equal(api.starts, 0, 'Quick play should be independent of ranked runs');
  assert.equal(api.submissions.length, 0);
  await act('#modal .close');
  await screen('result');

  if (touch) {
    await act('#result [data-do="new"]');
    await screen('play');
    await check('#time', 20);
    console.log('PASS phone: challenge invitation, tap controls, 24-can victory and new challenge');
    return;
  }
  await act('#result [data-do="replay"]');
  await screen('play');
  await shift(20);
  await screen('shop');
  assert.equal(await el('#offers').innerText(), firstShop, 'Replay changed the shop');
  await advance(1600);
  await el('#offers button.common').first().click();
  await act('#plus');
  await check('#balance', 23);
  await act('#buy');
  await screen('play');
  await check('#money', 23);
  await check('#time', 21);
  await el(station(1)).press('Space');
  await power(1, true);
  await advance(300);
  await el(station(1)).press('Enter');
  await power(1, false);
  await act('#play [data-do="pause"]');
  await act('#modal [data-do="leave"]');
  await screen('home');
  await act('#home [data-do="board"]');
  await el('#modal .periods button').filter({ hasText: 'امروز' }).click();
  assert.match(await el('#modal .ranks').innerText(), /۲۴ قوطی/);
  assert.equal(await el('#modal .ranks > div').count(), 1);
  await act('#modal .close');
  assert.equal(api.submissions.length, 0, 'Abandoned replay should not be scored');
  await act('#home [data-do="quick"]');
  await screen('play');
  await check('#time', 20);
  console.log(
    'PASS desktop: keyboard, invitation, pause, both shops, 24-can victory, local score and replay',
  );
}

async function survival({ page, el, screen, act, hit, check, digits, api, advance }) {
  await act('#home [data-do="survival"]');
  await el('form#register').waitFor();
  await el('#start-player-name').fill(playerName);
  await el('#start-player-phone').press('Enter');
  assert.ok(await el('#register').isVisible(), 'A phone number is required for ranked play');
  assert.equal(await el('#start-player-phone').getAttribute('aria-invalid'), 'true');
  assert.equal(api.starts, 0);
  await el('#start-player-phone').fill('۰۹۰۰۰۰۰۰۰۰۰');
  const [run] = await Promise.all([
    page.waitForResponse('**/api/run/start'),
    act('#register button[type="submit"]'),
  ]);
  await run.finished();
  await screen('play');
  await check('#time', 20);
  assert.equal(api.starts, 1);

  // Use real touch input on the ranked flow. Keep the input guard and its
  // telemetry intact, including the browser's automation flag.
  await hit(3);
  await advance(20_350);
  await screen('shop');
  await check('#funds', 59);
  await advance(1600);
  await act('#skip');
  await screen('play');
  await check('#time', 20);
  await hit(3);
  await advance(300);
  await hit(3);
  const [posted] = await Promise.all([
    page.waitForResponse('**/api/scores', { timeout: 30000 }),
    advance(20_100),
  ]);
  await posted.finished();
  await screen('result');
  assert.equal(api.submissions.length, 1);
  const [record] = api.submissions;
  assert.equal(record.name, playerName);
  assert.equal(record.phone, '09000000000');
  assert.equal(record.runToken, 'local-smoke-run');
  assert.deepEqual([record.waves, record.orders, record.money], [1, 11, 89]);
  assert.equal(record.telemetry.totalClicks, 4);
  assert.equal(record.telemetry.untrustedClicks, 0);
  assert.equal(record.telemetry.webdriver, true);
  assert.deepEqual(await digits('#numbers'), [1, 1145, 11]);
  assert.match(await el('#outcome').innerText(), /یه قوطی/);
  assert.ok(await el('#result [data-do="invite"]').isHidden());
  await el('#result .foot button').filter({ hasText: 'صفحهٔ اول' }).tap();
  await screen('home');
  await act('#home [data-do="board"]');
  assert.equal(await el('#modal .ranks').count(), 0, 'A survival score is not a quick record');
  await act('#modal [data-do="ranked"]');
  await screen('leaderboard');
  const names = el('#leaderboard .entry-name bdi');
  assert.deepEqual(await names.allInnerTexts(), [rivalName, playerName]);
  assert.equal(await el('#leaderboard .own .entry-name bdi').innerText(), playerName);
  assert.ok(api.reads > 0);
  await act('#leaderboard [data-period="today"]');
  assert.deepEqual(await names.allInnerTexts(), [playerName]);
  await act('#leaderboard [data-period="all"]');
  await el('#leaderboard button').filter({ hasText: 'دانشگاه' }).tap();
  await el('#leaderboard select').selectOption('دانشگاه تهران');
  assert.equal(await el('#leaderboard select').inputValue(), 'دانشگاه تهران');
  assert.deepEqual(await names.allInnerTexts(), [rivalName]);
  await act('#leaderboard button[aria-label="برگشت"]');
  await screen('home');
  console.log('PASS phone: registration, survival loss, score submission and leaderboard filters');
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await play(false, quick);
  await play(true, quick);
  await play(true, survival);
} finally {
  await Promise.all([browser?.close(), server.close()]);
}
