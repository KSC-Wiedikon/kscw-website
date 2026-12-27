import { expect, test } from '@playwright/test';
import { gotoWithLang } from './helpers';

const game = (id: string, over = {}) => ({
  game_id: id, season: '2030/31', date: '2030-10-01', home_team: 'KSC Wiedikon H1', away_team: 'Volley S9 2',
  home_score: 3, away_score: 1, sets_json: [{ home: 25, away: 20 }], league: 'Männer 3. Liga', status: 'completed', ...over,
});

test('a new season appears by itself, and opening a season lists its games', async ({ page }) => {
  await page.route('**/items/games?*', (r) => r.fulfill({ json: { data: [game('vb_1'), game('vb_2', { status: 'scheduled', home_score: 0, away_score: 0 })] } }));
  await gotoWithLang(page, '/club/saisons', 'de');
  const live = page.getByRole('button', { name: '2030/31' });
  await expect(live).toBeVisible();
  await live.click();
  await expect(page.locator('#games-2030 li')).toHaveCount(1);
  await expect(page.locator('#games-2030')).toContainText('Sieg');
  await page.getByRole('button', { name: '2010/11' }).click();
  await expect(page.locator('#games-2010 li')).toHaveCount(139);
});
