// Browser smoke test. Requires Playwright with clock support and Chrome.
// Run: node tests/robi/play.mjs (Playwright may also be on NODE_PATH).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const index = new URL(process.env.ROBI_PAGE || '../../public/robi/index.html', import.meta.url).href;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function play(touch, test) {
  const context = await browser.newContext({
    offline: true,
    reducedMotion: 'reduce',
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    viewport: touch ? { width: 375, height: 667 } : { width: 1366, height: 900 },
    hasTouch: touch,
    isMobile: touch,
  });
  const page = await context.newPage();
  const issues = [];
  page.setDefaultTimeout(4000);
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('requestfailed', (r) => issues.push(r.url().slice(0, 120)));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) issues.push(r.url());
  });
  const el = (selector) => page.locator(selector);
  const screen = async (id) => {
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
    return (text.match(/\d+/g) || []).map(Number);
  };
  const check = async (selector, number) => assert.equal((await digits(selector))[0], number, selector);
  const scores = (mode) => page.evaluate((mode) => window.RobiSocial.scores(mode), mode);
  try {
    const start = Date.UTC(2027, 0, 1, 9);
    await page.clock.install({ time: start });
    await page.goto(index);
    await page.clock.pauseAt(start + 60_000);
    await page.evaluate(() => document.fonts.ready);
    await screen('home');
    assert.equal(await el('html').getAttribute('dir'), 'rtl');
    assert.equal(await el('html').getAttribute('lang'), 'fa');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await act('#home [data-do="sound"]');
    await test({ page, el, screen, act, station, hit, check, scores, advance });
    assert.deepEqual(issues, [], 'Page errors, unexpected network requests or broken resources');
  } catch (err) {
    console.error(await el('.screen:visible, #modal[open]').allInnerTexts(), issues);
    throw err;
  } finally {
    await context.close();
  }
}

async function quick({ page, el, screen, act, station, hit, check, scores, advance }) {
  const join = '#home [data-do="join"]';
  for (let i = 0; i < 10 && !(await el(join + ':focus').count()); i++) await page.keyboard.press('Tab');
  assert.ok(await el(join + ':focus').count(), 'Challenge entry is reachable by keyboard');
  await page.keyboard.press('Enter');
  await el('#code').fill('G0000-0CRPX');
  assert.ok(await el('#join-start').isDisabled());
  assert.ok(await el('#modal').isVisible(), 'A typo must not start a run');

  // Paste-equivalent insertion keeps the OS clipboard untouched. Seed 12, three waves, 22 cans.
  await el('#code').fill('');
  await page.keyboard.insertText(
    'تو کارخونهٔ رُبی ۲۲ قوطی رب فرستادم و ۳ دور رو بردم! 🍅\nکد چالش\ng۰۰۰۰-۰crpn',
  );
  assert.match(await el('#target').innerText(), /۳ دور و ۲۲ قوطی/);
  await el('#join-start').press('Enter');
  await screen('play');
  assert.deepEqual(await scores('quick'), []);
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
      await page.keyboard.press('Escape');
      assert.ok(await el('#modal').isHidden());
    }
    await advance(seconds * 1000 - 2000 + 120);
  }

  async function buyTime(amount, funds, balance) {
    await screen('shop');
    await check('#funds', funds);
    // A press immediately after the shift must not purchase anything.
    const b = await el('#plus').boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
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
  const [record] = await scores('quick');
  assert.deepEqual([record.seed, record.waves, record.orders, record.money], [12, 3, 24, 67]);
  assert.match(await el('#numbers').innerText(), /۲۴/);
  assert.match(await el('#final-title').innerText(), /رکورد دوستت رو زدی/);
  await act('#result [data-do="invite"]');
  assert.equal(await el('#token').innerText(), 'G0000-0CRR9');
  const invitation = await el('#message').inputValue();
  assert.ok(invitation.endsWith('G0000-0CRR9'));
  assert.doesNotMatch(invitation, /file:|https?:/i);
  await page.keyboard.press('Escape');
  await act('#result [data-do="board"]');
  assert.ok(await el('#modal').isVisible());
  await act('#modal [data-period="today"]');
  assert.match(await el('.ranks').innerText(), /۲۴ قوطی/);
  await act('#modal [data-do="close"]');
  await screen('result');

  await act('#replay');
  await screen('play');
  await shift(20);
  await screen('shop');
  assert.equal(await el('#offers').innerText(), firstShop, 'Replay changed the shop');
  await advance(1600);
  await el('#offers button').first().click();
  await act('#plus');
  await check('#balance', 23);
  await act('#buy');
  await screen('play');
  await check('#money', 23);
  await check('#time', 21);
  await el(station(1)).press('Space');
  await power(1, true);
  await el(station(1)).press('Enter');
  await power(1, false);
  await page.keyboard.press('p');
  await act('#modal [data-do="leave"]');
  await act('#modal [data-do="home"]');
  await screen('home');
  assert.equal((await scores('quick')).length, 1, 'Abandoned replay should not be scored');
  await act('#home [data-do="quick"]');
  await screen('play');
  await check('#time', 20);
  console.log(
    'PASS desktop: keyboard, invitation, pause, both shops, 24-can victory, local score and replay',
  );
}

async function survival({ el, screen, act, hit, check, scores, advance }) {
  await act('#home [data-do="survival"]');
  for (const wave of [1, 2]) {
    await screen('play');
    await check('#time', 20);
    await hit(3);
    await advance(80);
    await hit(3);
    await advance(20_100);
    if (wave === 1) {
      await screen('shop');
      await advance(1600);
      await act('#skip');
    }
  }
  await screen('result');
  const [record] = await scores('survival');
  assert.deepEqual([record.waves, record.orders, record.money], [1, 10, 80]);
  assert.deepEqual(await scores('quick'), []);
  assert.ok(await el('#result [data-do="invite"]').isHidden());
  await act('#result [data-do="home"]');
  await screen('home');
  await act('#home [data-do="board"]');
  assert.ok(await el('#modal').isVisible());
  await act('#modal [data-mode="survival"]');
  assert.match(await el('.ranks').innerText(), /۸۰ سکه/);
  await act('#modal [data-do="close"]');
  await screen('home');
  console.log('PASS phone: touch controls, skip, survival loss, home, records and back');
}

try {
  await play(false, quick);
  await play(true, survival);
} finally {
  await browser.close();
}
