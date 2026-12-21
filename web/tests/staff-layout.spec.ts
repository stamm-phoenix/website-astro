import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/__mock/zuletzt/reset');
  await page.request.put('/api/intern/favoriten', { data: { modules: [] } });
});
// Other files of the worker expect an account without favorites
test.afterEach(async ({ page }) => {
  await page.request.put('/api/intern/favoriten', { data: { modules: [] } });
});

test('on a wide screen the sidebar leads to every module and finds one by typing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/leitendenbereich/blog/beitrag');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
  // One step back instead of a breadcrumb
  await expect(
    page.getByRole('navigation', { name: 'Zurück' }).getByRole('link', { name: 'Blog' })
  ).toHaveAttribute('href', '/leitendenbereich/blog');

  const sidebar = page.getByRole('navigation', { name: 'Bereiche des Leitendenbereichs' });
  await expect(sidebar.getByRole('link', { name: 'Blog', exact: true })).toHaveAttribute(
    'aria-current',
    'true'
  );
  const nikolaus = sidebar.getByRole('button', { name: 'Nikolausdienst', exact: true });
  await expect(nikolaus).toHaveAttribute('aria-expanded', 'false');
  await nikolaus.click();
  await expect(sidebar.locator('a[href="/leitendenbereich/nikolaus-steuerung"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Schnellzugriff' })).toBeHidden();

  // Strg+K jumps into the search; Enter opens the best match
  await expect(page.locator('astro-island[component-url*="StaffSidebar"]')).not.toHaveAttribute(
    'ssr'
  );
  // In a text editor Strg+K belongs to the editor (links)
  const editor = page.locator('[contenteditable="true"]').first();
  await editor.click();
  await page.keyboard.press('Control+k');
  const search = sidebar.getByRole('searchbox', { name: 'Bereich finden' });
  await expect(search).not.toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('kassenzettel');
  await search.press('ArrowDown');
  await expect(sidebar.getByRole('link', { name: 'Belege', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sidebar.getByRole('link', { name: 'Eigenbeleg' })).toBeFocused();
  await sidebar.getByRole('button', { name: 'Suche löschen' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await page.setViewportSize({ width: 1280, height: 480 });
  await search.fill('a');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowUp');
  const focused = sidebar.locator('a:focus');
  await expect(focused).toBeInViewport({ ratio: 1 });
  const field = await search.boundingBox();
  expect((await focused.boundingBox())!.y).toBeGreaterThan(field!.y + field!.height);
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await search.fill('gruppenst');
  // The best match first; other modules mention Gruppenstunden in their description
  await expect(sidebar.getByRole('link').nth(1)).toHaveText('Gruppenstunden');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/leitendenbereich\/gruppenstunden$/);
  await expect(
    page
      .getByRole('navigation', { name: 'Bereiche des Leitendenbereichs' })
      .getByRole('link', { name: 'Gruppenstunden', exact: true })
  ).toHaveAttribute('aria-current', 'page');
});

test('on a phone the bar at the bottom and the sheet „Menü“ lead to every module', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/leitendenbereich/protokolle');
  await expect(page.locator('astro-island[component-url*="StaffNav"]')).not.toHaveAttribute('ssr');
  const bar = page.getByRole('navigation', { name: 'Schnellzugriff' });
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole('navigation', { name: 'Bereiche des Leitendenbereichs' })
  ).toBeHidden();
  // Fixed defaults do not move when another module is opened
  await expect(bar.getByRole('link')).toHaveText(['Übersicht', 'Aufgaben', 'Belege', 'Aktionen']);
  await expect(bar.getByRole('button', { name: 'Menü', exact: true })).toHaveAttribute(
    'aria-current',
    'true'
  );

  await bar.getByRole('button', { name: 'Menü', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Alle Bereiche' });
  await expect(sheet.getByRole('button', { name: 'Leitendenrunde & E-Mail' })).toHaveAttribute(
    'aria-expanded',
    'true'
  );
  const material = sheet.getByRole('button', { name: 'Material & Bestellungen' });
  await expect(material).toHaveAttribute('aria-expanded', 'false');
  await material.click();
  await expect(sheet.getByRole('link', { name: /^Verleih/ })).toBeInViewport({ ratio: 1 });
  await expect(sheet.locator('#staff-nav').getByRole('link', { name: /^Belege/ })).toBeHidden();
  await expect(sheet.getByRole('link', { name: 'Abmelden' })).toHaveAttribute('href', '/logout');
  await sheet.getByRole('searchbox', { name: 'Bereich finden' }).fill('kassenzettel');
  // Belege by keyword, Eigenbeleg by its description
  await expect(sheet.locator('#staff-nav').getByRole('status')).toHaveText(/2 Bereiche gefunden/);
  await sheet
    .locator('#staff-nav')
    .getByRole('link', { name: /^Belege/ })
    .click();
  await expect(page).toHaveURL(/\/leitendenbereich\/belege$/);
  await expect(sheet).toBeHidden();

  // The shortcuts keep their positions after navigation
  await expect(bar.getByRole('link')).toHaveText(['Übersicht', 'Aufgaben', 'Belege', 'Aktionen']);
  await expect(bar.getByRole('link', { name: 'Belege' })).toHaveAttribute('aria-current', 'page');
});

test('the start page lists every area and the recently used ones without opening anything', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The demo API saves the visit after a short delay; the start page should see it
  const visited = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/intern/zuletzt') && response.request().method() === 'POST'
  );
  await page.goto('/leitendenbereich/eigenbeleg');
  // The intro waits behind the „(i)“ next to the heading, so the form starts high up
  const intro = page.getByText('Für Ausgaben ohne Originalbeleg, z. B. am Parkautomaten');
  await expect(intro).toBeHidden();
  await page.getByRole('button', { name: 'Erklärung zu Eigenbeleg' }).click();
  await expect(intro).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(intro).toBeHidden();

  await visited;
  await page.goto('/leitendenbereich');
  const yours = page.getByRole('region', { name: 'Deine Bereiche' });
  await expect(yours.getByRole('link', { name: 'Eigenbeleg' })).toBeVisible();
  const all = page.getByRole('region', { name: 'Alle Bereiche' });
  const kasse = all.getByRole('region', { name: 'Kasse & Beiträge' });
  for (const name of ['Belege', 'Eigenbeleg', 'Abrechnung', 'Beiträge']) {
    await expect(kasse.getByRole('link', { name: new RegExp(`^${name}(?:\\s|$)`) })).toBeVisible();
  }

  await expect(
    all
      .getByRole('region', { name: 'Material & Bestellungen' })
      .getByRole('link', { name: /^Sammelbestellungen/ })
  ).toBeVisible();

  await page.getByRole('link', { name: 'Für dich', exact: true }).click();
  await expect(page.locator('#for-you-heading')).toBeFocused();
  await page.getByRole('link', { name: 'Alle Bereiche', exact: true }).click();
  await expect(page.locator('#all-areas-heading')).toBeFocused();

  // The search above finds an area by what it is for
  const search = page.getByRole('main').getByRole('searchbox', { name: 'Bereich finden' });
  await search.filter({ visible: true }).fill('rüsthaus');
  await expect(
    page
      .getByRole('region', { name: 'Begrüßung und Suche' })
      .getByRole('link', { name: /^Sammelbestellungen Rüsthaus/ })
  ).toBeVisible();
});

test('the bar shows the same favorites on the start page and after a full page load', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.request.put('/api/intern/favoriten', {
    data: {
      modules: [
        '/leitendenbereich/aufgaben',
        '/leitendenbereich/belege',
        '/leitendenbereich/protokolle',
        '/leitendenbereich/anwesenheit',
      ],
    },
  });
  const bar = page.getByRole('navigation', { name: 'Schnellzugriff' });
  const favorites = ['Übersicht', 'Aufgaben', 'Belege', 'Protokolle'];
  await page.goto('/leitendenbereich');
  await expect(bar.getByRole('link')).toHaveText(favorites);
  // Aufgaben loads as a full page
  await bar.getByRole('link', { name: 'Aufgaben' }).click();
  await expect(page).toHaveURL(/\/leitendenbereich\/aufgaben$/);
  await expect(bar.getByRole('link')).toHaveText(favorites);
});

test('a notice behind the bar at the bottom is repeated in a popup', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(
    (url) => url.pathname === '/api/intern/pflege/aufgaben',
    (route) =>
      route.request().method() === 'GET' ? route.fulfill({ status: 503 }) : route.fallback()
  );
  await page.goto('/leitendenbereich/aufgaben');
  const problem = page.getByText('Die Aufgaben konnten nicht geladen', { exact: false });
  await expect(problem).toHaveCount(1);
  // In a window that ends where the notice is, the bar covers it
  const notice = await problem.boundingBox();
  const bar = await page.getByRole('navigation', { name: 'Schnellzugriff' }).boundingBox();
  await page.setViewportSize({ width: 390, height: Math.round(notice!.y + bar!.height - 8) });
  await page.reload();
  await expect(problem).toHaveCount(2);
});

test('the sidebar folds down to its icons and stays so on the next page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/leitendenbereich/belege');
  await expect(page.locator('astro-island[component-url*="StaffSidebar"]')).not.toHaveAttribute(
    'ssr'
  );
  const sidebar = page.getByRole('navigation', { name: 'Bereiche des Leitendenbereichs' });
  const fold = sidebar.getByRole('button', { name: 'Seitenleiste einklappen' });
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  // A search does not keep filtering the icons once the field is gone
  await sidebar.getByRole('searchbox', { name: 'Bereich finden' }).fill('belege');
  await fold.click();
  const unfold = sidebar.getByRole('button', { name: 'Seitenleiste ausklappen' });
  await expect(unfold).toHaveAttribute('aria-expanded', 'false');
  // Only the icons are left; their names slide out on hover and with the keyboard focus
  await expect(sidebar.getByRole('searchbox')).toHaveCount(0);
  await expect.poll(async () => (await sidebar.boundingBox())?.width).toBeLessThan(80);
  const flyout = page.getByTestId('staff-flyout');
  // On a touch screen the items are taller and lower ones sit below the fold: scroll the link
  // into view first, because scrolling under a still pointer takes the name away again
  const showAndHover = async (name: string): Promise<void> => {
    const link = sidebar.getByRole('link', { name, exact: true });
    await link.scrollIntoViewIfNeeded();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
    await link.hover();
  };
  await showAndHover('Belege');
  await expect(flyout).toHaveText('Belege');
  await sidebar.getByRole('button', { name: 'Bereich finden' }).focus();
  await page.keyboard.press('Tab');
  const aufgaben = sidebar.getByRole('link', { name: 'Aufgaben', exact: true });
  await expect(aufgaben).toBeFocused();
  await expect(flyout).toHaveText('Aufgaben');
  // Scrolling the sidebar keeps the name of the focused area next to it
  await sidebar.evaluate((element) => {
    element.scrollTop = 40;
    element.dispatchEvent(new Event('scroll'));
  });
  await expect(flyout).toHaveText('Aufgaben');
  await expect
    .poll(async () => {
      const [link, name] = [await aufgaben.boundingBox(), await flyout.boundingBox()];
      return Math.abs((link?.y ?? 0) - (name?.y ?? 999));
    })
    .toBeLessThan(2);
  // So does scrolling the page, while the sidebar moves up to its sticky place
  await page.evaluate(() => window.scrollTo(0, 40));
  await expect
    .poll(async () => {
      const [link, name] = [await aufgaben.boundingBox(), await flyout.boundingBox()];
      return Math.abs((link?.y ?? 0) - (name?.y ?? 999));
    })
    .toBeLessThan(2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(800, 500);
  await page.getByRole('heading', { level: 1 }).click();
  await expect(flyout).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Aufgaben', exact: true })).toBeVisible();

  // Moving to another area keeps the folded sidebar as it is, without unfolding it on the way,
  // and the name under the pointer stays out instead of sliding in and out again
  await sidebar.evaluate((element) => (element.dataset.kept = 'yes'));
  await showAndHover('Eigenbeleg');
  await expect(flyout).toHaveText('Eigenbeleg');
  await flyout.evaluate((element) => (element.dataset.kept = 'yes'));
  // Hovering may scroll the link into view first; the next page keeps what it shows now
  const scrolled = await sidebar.evaluate((element) => element.scrollTop);
  await sidebar.getByRole('link', { name: 'Eigenbeleg', exact: true }).click();
  await expect(page).toHaveURL(/\/leitendenbereich\/eigenbeleg$/);
  await expect(sidebar).toHaveAttribute('data-kept', 'yes');
  await expect(flyout).toHaveAttribute('data-kept', 'yes');
  await expect(flyout).toHaveText('Eigenbeleg');
  await expect(flyout).toHaveClass(/is-current/);
  // It also keeps its scrolling
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBe(scrolled);
  // Clicked, not tabbed to: the name goes with the pointer
  await page.mouse.move(800, 500);
  await expect(flyout).toHaveCount(0);

  // A change stopped for unsaved input leaves the names working
  await page.getByLabel('Bezahlt an').fill('Parkhaus Oberjoch');
  await sidebar.getByRole('link', { name: 'Belege', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Änderungen verwerfen?' })
    .getByRole('button', { name: 'Weiter bearbeiten' })
    .click();
  await expect(page).toHaveURL(/\/leitendenbereich\/eigenbeleg$/);
  // A link that is in view: hovering one at the bottom edge scrolls the sidebar first
  await showAndHover('Belege');
  await expect(flyout).toHaveText('Belege');
  await page.getByLabel('Bezahlt an').fill('');
  await page.mouse.move(800, 500);
  await expect(sidebar.getByRole('link', { name: 'Eigenbeleg', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  );

  // A full page load shows it folded from the start; the choice stays on this device
  await page.reload();
  expect((await sidebar.boundingBox())?.width).toBeLessThan(80);
  await expect(sidebar.getByRole('button', { name: 'Seitenleiste ausklappen' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('phoenix:staff-sidebar:v1'))).toBe(
    'eingeklappt'
  );
  // Strg+K opens it again for typing
  await page.keyboard.press('Control+k');
  await expect(sidebar.getByRole('searchbox', { name: 'Bereich finden' })).toBeFocused();
  await expect(sidebar.getByRole('button', { name: 'Seitenleiste einklappen' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('phoenix:staff-sidebar:v1'))).toBe(
    'ausgeklappt'
  );

  // Dragging it with the mouse folds it to the left and unfolds it to the right, without
  // following the link the drag started on
  const dragFrom = async (name: string, dx: number): Promise<void> => {
    const link = sidebar.getByRole('link', { name, exact: true });
    await link.scrollIntoViewIfNeeded();
    const box = (await link.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 8 });
    await page.mouse.up();
  };
  await dragFrom('Belege', -100);
  await expect(sidebar.getByRole('button', { name: 'Seitenleiste ausklappen' })).toBeVisible();
  await dragFrom('Belege', 100);
  await expect(sidebar.getByRole('button', { name: 'Seitenleiste einklappen' })).toBeVisible();
  await expect(page).toHaveURL(/\/leitendenbereich\/eigenbeleg$/);
});

/**
 * A swipe with one finger on `selector` by `dy` pixels, in steps like a real finger: `step`
 * milliseconds apart, resting `pause` milliseconds before letting go.
 */
async function swipe(
  page: Page,
  selector: string,
  dy: number,
  { step: stepMs = 30, pause = 0 } = {}
): Promise<void> {
  await page.evaluate(
    async ({ selector, dy, stepMs, pause }) => {
      const target = document.querySelector(selector);
      if (!target) throw new Error(`${selector} missing`);
      const box = target.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y0 = box.top + 20;
      const touch = (y: number): Touch =>
        new Touch({ identifier: 1, target, clientX: x, clientY: y });
      const fire = (type: string, y: number): void => {
        const t = touch(y);
        target.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' ? [] : [t],
            changedTouches: [t],
          })
        );
      };
      fire('touchstart', y0);
      for (let step = 1; step <= 10; step++) {
        await new Promise((resolve) => setTimeout(resolve, stepMs));
        fire('touchmove', y0 + (dy * step) / 10);
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
      fire('touchend', y0 + dy);
    },
    { selector, dy, stepMs, pause }
  );
}

test('on a phone the menu follows the finger: up from the bar opens it, down closes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/leitendenbereich/belege');
  await expect(page.locator('astro-island[component-url*="StaffNav"]')).not.toHaveAttribute('ssr');
  const sheet = page.getByRole('dialog', { name: 'Alle Bereiche' });

  await swipe(page, '[aria-label="Schnellzugriff"]', -300);
  await expect(sheet).toBeInViewport();
  await expect(page).toHaveURL(/\/leitendenbereich\/belege$/);

  // A short pull springs back, a long one closes it
  await swipe(page, '#staff-nav-panel', 40);
  await expect(sheet).toBeInViewport({ ratio: 1 });
  // A quick short pull that rests before letting go is no flick either
  await swipe(page, '#staff-nav-panel', 100, { step: 4, pause: 400 });
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await swipe(page, '#staff-nav-panel', 400);
  await expect(sheet).toBeHidden();
});
