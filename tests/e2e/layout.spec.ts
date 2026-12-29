import { test, expect } from './fixtures';
import { gotoWithLang, type Lang } from './helpers';

// Canonical single-URL paths. The home page is checked in both languages —
// English swaps longer strings in client-side, which is exactly where a layout
// overflow would show up (that was the point of the old '/en/' entry).
const pagesToCheck: Array<[string, Lang]> = [
  ['/', 'de'],
  ['/', 'en'],
  ['/club/ueber-uns', 'de'],
  ['/club/saisons', 'de'],
  ['/club/offene-positionen', 'de'],
  ['/volleyball/', 'de'],
  ['/basketball/', 'de'],
  ['/weiteres/kalender', 'de'],
  ['/sponsoren/', 'de'],
  ['/weiteres/mitgliedschaft', 'de'],
  ['/club/kontakt', 'de'],
  ['/club/feedback', 'de'],
];

test.describe('layout - no horizontal overflow', () => {
  for (const [pagePath, lang] of pagesToCheck) {
    test(`no horizontal scrollbar on ${pagePath} [${lang}]`, async ({ page }) => {
      await gotoWithLang(page, pagePath, lang);

      const hasOverflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth;
      });

      expect(hasOverflow, `Horizontal overflow on ${pagePath}`).toBe(false);
    });
  }
});

test.describe('layout - header and footer', () => {
  for (const [pagePath, lang] of pagesToCheck) {
    test(`header and footer visible on ${pagePath} [${lang}]`, async ({ page }) => {
      await gotoWithLang(page, pagePath, lang);
      await expect(page.locator('.site-header')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
    });
  }
});

test.describe('layout - images', () => {
  for (const pagePath of ['/', '/club/ueber-uns', '/sponsoren/']) {
    test(`images have alt text and load on ${pagePath}`, async ({ page }) => {
      await gotoWithLang(page, pagePath);

      // One snapshot of the elements: the live lists on the home page replace their images
      // while this runs, which left a locator waiting for an image that was gone.
      for (const img of await page.locator('img').elementHandles()) {
        const alt = await img.getAttribute('alt');
        const src = await img.getAttribute('src');
        expect(alt, `Image missing alt: ${src}`).not.toBeNull();

        // Skip PocketBase API images (relative /api/files/ URLs don't resolve in test env)
        if (src && src.startsWith('/api/')) continue;
        // Skip external Directus assets (network-dependent, may fail in CI)
        if (src && /directus(-dev)?\.kscw\.ch/.test(src)) continue;

        // Lazy images load when asked for, so ask and wait instead of looking once.
        const loaded = await img.evaluate((el) => {
          const image = el as HTMLImageElement;
          image.loading = 'eager';
          return !image.isConnected || image.decode().then(() => image.naturalWidth > 0, () => false);
        });
        expect(loaded, `Image failed to load: ${src}`).toBe(true);
      }
    });
  }
});
