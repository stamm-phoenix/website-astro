import { test, expect } from './fixtures';
test('campaign titles are touch targets and open the details', async ({ page }) => {
  await page.goto('/leitendenbereich/sammelbestellungen');
  const title = page.locator('main h3 a').first();
  await expect(title).toBeVisible();
  const touchTarget = await title.boundingBox();
  expect(touchTarget!.width).toBeGreaterThanOrEqual(44);
  expect(touchTarget!.height).toBeGreaterThanOrEqual(44);
  const heading = await page
    .getByRole('heading', { name: 'Aktuelle Sammelbestellungen', exact: true })
    .boundingBox();
  expect(heading!.height).toBeLessThanOrEqual(1);
  const url = await title.getAttribute('href');
  await title.click();
  await expect(page).toHaveURL(new RegExp(url! + '/?$'));
});
