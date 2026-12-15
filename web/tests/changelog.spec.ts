import { test, expect } from './fixtures';
import { loadChangelog } from '../test/changelogFiles';

const CHANGELOG = await loadChangelog();
const SEEN_ALL = CHANGELOG[0].id;
const SEEN_OLDER = CHANGELOG[2].id;

test.afterEach(async ({ page }) => {
  // Other files of the worker expect an account that has read everything
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_ALL } });
});

test('unread news show a count at the menu and need explicit confirmation', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_OLDER } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/leitendenbereich');

  const menu = page
    .getByRole('navigation', { name: 'Schnellzugriff' })
    .getByRole('button', { name: 'Menü', exact: true });
  await expect(menu.getByTestId('changelog-badge')).toHaveText('2');
  await expect(menu).toHaveAccessibleDescription('2 neue Neuigkeiten');

  const notice = page.getByRole('status').filter({ hasText: '2 neue Neuigkeiten' });
  await notice.getByRole('link', { name: 'Neuigkeiten lesen' }).click();
  await expect(page.getByRole('heading', { level: 3, name: CHANGELOG[0].title })).toBeVisible();
  await expect(page.getByText('2 Neuigkeiten für dich.')).toBeVisible();
  await expect(page.getByText('Neu', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Alle als gelesen markieren' })).toBeVisible();

  // Opening the page alone does not save the read state
  await page.goto('/leitendenbereich');
  await expect(page.getByRole('link', { name: 'Neuigkeiten lesen' })).toBeVisible();
  await expect(menu).toHaveAccessibleDescription('2 neue Neuigkeiten');

  await page.getByRole('link', { name: 'Neuigkeiten lesen' }).click();
  await page.getByRole('button', { name: 'Alle als gelesen markieren' }).click();
  await expect(page.getByText('Alle Neuigkeiten sind als gelesen gespeichert.')).toBeVisible();
  await page.goto('/leitendenbereich');
  await expect(page.getByRole('link', { name: 'Neuigkeiten lesen' })).toHaveCount(0);
  await expect(menu).toHaveAccessibleDescription('');
  await expect(page.getByTestId('changelog-badge')).toHaveCount(0);
});

test('a new account gets a recent notice without saving historic entries', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: null } });
  let writes = 0;
  await page.route('**/api/intern/neuigkeiten', (route) => {
    if (route.request().method() === 'PUT') writes++;
    return route.continue();
  });
  await page.goto('/leitendenbereich');
  await expect(page.getByTestId('changelog-badge').first()).toHaveText('3');
  await page.getByRole('link', { name: 'Neuigkeiten lesen' }).click();
  await expect(page.getByText('Neu', { exact: true })).toHaveCount(3);
  expect(writes).toBe(0);
});

test('a person who has read everything is told so', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_ALL } });
  await page.goto('/leitendenbereich/neuigkeiten');
  await expect(page.getByText('Du bist auf dem neuesten Stand.')).toBeVisible();
  await expect(page.getByText('Neu', { exact: true })).toHaveCount(0);
  // Older entries are folded away at first
  await page.getByRole('button', { name: /^Ältere Neuigkeiten anzeigen/ }).click();
  // A change about a specific page links to it; several changes may link the same page
  await expect(page.getByRole('link', { name: '„Fotos“ öffnen' }).first()).toHaveAttribute(
    'href',
    '/leitendenbereich/fotos'
  );
});

test('a failed load of the read state marks nothing as new or read and offers a retry', async ({
  page,
}) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_ALL } });
  let writes = 0;
  let failing = true;
  await page.route('**/api/intern/neuigkeiten', (route) => {
    if (route.request().method() === 'PUT') writes++;
    if (failing && route.request().method() === 'GET') {
      return route.fulfill({ status: 503, json: { error: 'unavailable' } });
    }
    return route.continue();
  });
  await page.goto('/leitendenbereich/neuigkeiten');
  await expect(page.getByText('Dein Lesestand konnte nicht geladen werden.')).toBeVisible();
  await expect(page.getByText('Neu', { exact: true })).toHaveCount(0);
  expect(writes).toBe(0);

  failing = false;
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByText('Du bist auf dem neuesten Stand.')).toBeVisible();
});

test('the page confirms the read state only after it was saved', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_OLDER } });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/intern/neuigkeiten', async (route) => {
    if (route.request().method() === 'PUT') await gate;
    await route.continue();
  });
  await page.goto('/leitendenbereich/neuigkeiten');
  await page.getByRole('button', { name: 'Alle als gelesen markieren' }).click();
  await expect(page.getByText('Gelesen wird gespeichert …')).toBeVisible();
  await expect(page.getByText('Alle Neuigkeiten sind als gelesen gespeichert.')).toHaveCount(0);
  release();
  await expect(page.getByText('Alle Neuigkeiten sind als gelesen gespeichert.')).toBeVisible();
});

test('an expired login is named and offers a new login instead of a connection check', async ({
  page,
}) => {
  await page.route('**/api/intern/neuigkeiten', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 401, json: { error: 'Unauthorized' } })
      : route.continue()
  );
  await page.goto('/leitendenbereich/neuigkeiten');
  await expect(page.getByText('Deine Anmeldung ist abgelaufen.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Neu anmelden (öffnet neues Fenster)' })).toBeVisible();
  await expect(page.getByText('Prüfe deine Internetverbindung')).toHaveCount(0);
});

test('the news link in the menu is described by the number of unread entries', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_OLDER } });
  await page.setViewportSize({ width: 390, height: 844 });
  const unread = page.waitForResponse('**/api/intern/neuigkeiten');
  await page.goto('/leitendenbereich');
  await unread;
  await page
    .getByRole('navigation', { name: 'Schnellzugriff' })
    .getByRole('button', { name: 'Menü', exact: true })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Alle Bereiche' });
  await expect(sheet.getByRole('link', { name: /^Neuigkeiten/ })).toHaveAccessibleDescription(
    '2 neue Neuigkeiten'
  );
});

test('nothing is saved when everything was read already', async ({ page }) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_ALL } });
  let writes = 0;
  await page.route('**/api/intern/neuigkeiten', (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    writes++;
    return route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await page.goto('/leitendenbereich/neuigkeiten');
  await expect(page.getByText('Du bist auf dem neuesten Stand.')).toBeVisible();
  await expect(page.getByText('Nicht als gelesen gespeichert.')).toHaveCount(0);
  expect(writes).toBe(0);
});

test('the count in the folded sidebar sits on the icon and keeps the link wide', async ({
  page,
}) => {
  await page.request.post('/api/__mock/neuigkeiten/reset', { data: { lastSeenId: SEEN_OLDER } });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/leitendenbereich/belege');
  const sidebar = page.getByRole('navigation', { name: 'Bereiche des Leitendenbereichs' });
  const news = sidebar.getByRole('link', { name: /^Neuigkeiten/ });
  const belege = sidebar.getByRole('link', { name: 'Belege', exact: true });
  await expect(sidebar.getByTestId('changelog-badge')).toHaveText('2');
  const expandedWidth = (await news.boundingBox())?.width ?? 0;
  await sidebar.getByRole('button', { name: 'Seitenleiste einklappen' }).click();
  await expect(sidebar.getByRole('button', { name: 'Seitenleiste ausklappen' })).toBeVisible();
  await expect.poll(async () => (await sidebar.boundingBox())?.width).toBeLessThan(80);
  // The link keeps the width of its neighbours, so the badge takes none of it
  await expect
    .poll(
      async () =>
        ((await news.boundingBox())?.width ?? 0) - ((await belege.boundingBox())?.width ?? 0)
    )
    .toBe(0);
  expect(expandedWidth).toBeGreaterThan(0);
  // The count lies over the corner of the icon, inside the folded sidebar
  const badge = await sidebar.getByTestId('changelog-badge').boundingBox();
  const bar = await sidebar.boundingBox();
  expect(badge && bar && badge.x + badge.width <= bar.x + bar.width).toBe(true);
});
