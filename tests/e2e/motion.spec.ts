import { test, expect } from './fixtures';
import { gotoWithLang } from './helpers';

// The CSS minifier once merged animation-timeline into the animation shorthand, which
// browsers drop: the scroll reveal silently did nothing. Check the animation attaches.
test('scroll-driven reveal is attached in the built CSS', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'animation-timeline: Chromium only');
  await gotoWithLang(page, '/', 'de');
  const supported = await page.evaluate(() => CSS.supports('animation-timeline: view()'));
  test.skip(!supported, 'no scroll-driven animations');
  const name = await page.locator('.fade-in:not(tr)').first().evaluate((el) => getComputedStyle(el).animationName);
  expect(name).not.toBe('none');
});
