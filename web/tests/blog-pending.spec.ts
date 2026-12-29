import { test, expect } from './fixtures';

for (const status of [500, 401]) {
  test(`failed workflow (${status}) preserves feedback and navigation protection`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    if (status === 401) {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { value: true });
      });
    }
    let approved = false;
    let publishRequest: unknown;
    let release = (): void => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/intern/pflege/blog/700', async (route) => {
      if (route.request().method() === 'PATCH') {
        if (approved) {
          publishRequest = route.request().postDataJSON();
          await route.fulfill({ json: { etag: '3', workflow: { state: 'published' } } });
        } else {
          await pending;
          await route.fulfill({ status, json: {} });
        }
      } else {
        await route.fulfill({
          json: {
            id: '700',
            etag: approved ? '2' : '1',
            title: 'Prüfung',
            date: '2026-08-14',
            content: '<p>Bericht</p>',
            images: [],
            published: false,
            workflow: { state: approved ? 'approved' : 'review' },
          },
        });
      }
    });
    await page.goto('/leitendenbereich/blog/beitrag?id=700');
    await page.getByLabel('Was fehlt noch?').fill('Bitte Datum prüfen.');
    await page.getByRole('button', { name: 'Zurückgeben', exact: true }).click();
    await expect(page.getByText('Wird geändert …', { exact: true })).toBeVisible();
    expect(await page.locator('#blog-title').evaluate((node) => !!node.closest('[inert]'))).toBe(
      true
    );
    expect(
      await page.locator('input[type="file"]').evaluate((node) => !!node.closest('[inert]'))
    ).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Als Entwurf speichern', exact: true })
    ).toBeDisabled();
    expect(
      await page
        .getByRole('status')
        .filter({ hasText: 'Wird geändert' })
        .evaluate((node) => !!node.closest('[inert]'))
    ).toBe(false);
    release();
    if (status === 401)
      await expect(
        page.getByRole('alert').getByRole('link', { name: 'Neu anmelden' })
      ).toBeVisible();
    else await expect(page.getByRole('alert')).toContainText('Der Stand wurde nicht geändert.');
    await expect(page.getByLabel('Was fehlt noch?')).toHaveValue('Bitte Datum prüfen.');
    expect(
      await page.evaluate(
        () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      )
    ).toBe(true);
    await page
      .locator('a[href="/leitendenbereich/blog"]')
      .filter({ visible: true })
      .first()
      .click({ noWaitAfter: true });
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Weiter bearbeiten', exact: true }).click();
    await expect(page.getByLabel('Was fehlt noch?')).toHaveValue('Bitte Datum prüfen.');

    if (status === 401) {
      // Another reviewer approved the post before the login completed.
      approved = true;
      await page.getByRole('alert').getByRole('link', { name: 'Neu anmelden' }).click();
      await expect(page.getByText('Freigegeben', { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      const reply = page.getByRole('textbox', { name: 'Ungesendete Rückmeldung' });
      await expect(reply).toHaveValue('Bitte Datum prüfen.');
      await expect(reply).toHaveAttribute('readonly', '');
      await expect(page.getByRole('button', { name: 'Zurückgeben', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
      await expect(page.getByText('Beitrag veröffentlicht.', { exact: true })).toBeVisible();
      expect(publishRequest).toEqual({ action: 'publish', etag: '2' });
    }
  });
}
