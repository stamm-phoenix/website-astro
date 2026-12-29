import type { Page } from '@playwright/test';
import { test, expect, navigate, expectNoHorizontalOverflow } from './fixtures';

/**
 * CampFlow's embed script: the built site names the real host, the dev server the demo copy of
 * the mock API. Tests never contact CampFlow, so both get the demo copy.
 */
const CAMPFLOW_EMBED = /\/api\/mock\/campflow-embed|^https:\/\/embed\.campflow\.de\//;

async function serveDemoEmbed(page: Page): Promise<void> {
  await page.route(CAMPFLOW_EMBED, async (route) =>
    route.fulfill({ response: await page.request.get('/api/mock/campflow-embed') })
  );
}

test('navigation and skip link work with a keyboard at both widths', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Zum Inhalt springen' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  const menu = page.getByRole('button', { name: 'Menü öffnen', exact: true });
  if (await menu.isVisible()) {
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#menu-btn')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu-btn')).toHaveAttribute('aria-expanded', 'false');
  }
  await navigate(page, 'Gruppenstunden');
  await expect(page).toHaveURL(/\/gruppenstunden\/?$/);
  await expect(page.getByRole('heading', { name: /Gruppenstunden/, level: 1 })).toBeVisible();
  await expect(page.getByText('Wölflinge', { exact: true }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('membership embed loads on request and again after Astro navigation', async ({ page }) => {
  await serveDemoEmbed(page);
  const campflowRequests: string[] = [];
  page.on('request', (request) => {
    if (CAMPFLOW_EMBED.test(request.url())) campflowRequests.push(request.url());
  });
  await page.goto('/mitmachen');
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(0);
  expect(campflowRequests).toHaveLength(0);
  await page.getByRole('button', { name: 'Mitgliedsantrag hier laden' }).click();
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(1);
  await page.frameLocator('iframe[title^="Mitgliedsantrag"]').getByLabel('Vorname').fill('Demo');
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).navigationMarker = 'same-document';
  });
  await navigate(page, 'Kontakt');
  await expect(page).toHaveURL(/\/kontakt\/?$/);
  await navigate(page, 'Mitmachen');
  await expect(page).toHaveURL(/\/mitmachen\/?$/);
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).navigationMarker)
  ).toBe('same-document');
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(1);
  await expect(
    page.frameLocator('iframe[title^="Mitgliedsantrag"]').getByLabel('Vorname')
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('blocked membership embed shows an error and can be retried', async ({ page }) => {
  await page.route(CAMPFLOW_EMBED, (route) => route.abort());
  await page.goto('/mitmachen');
  const loadButton = page.getByRole('button', { name: 'Mitgliedsantrag hier laden' });
  await loadButton.click();
  await expect(page.getByText('Der Mitgliedsantrag konnte nicht geladen werden.')).toBeVisible();
  await expect(loadButton).toBeEnabled();
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('campflow-embed-confirmed'))).toBeNull();
  await page.unroute(CAMPFLOW_EMBED);
  await serveDemoEmbed(page);
  await loadButton.click();
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(1);
  await expect(page.getByText('Der Mitgliedsantrag konnte nicht geladen werden.')).toBeHidden();
});

interface CspWindow {
  cspViolations: string[];
}

test('built pages enforce the script policy across Astro navigation', async ({ page }) => {
  test.skip(process.env.E2E_SERVER !== 'built', 'The CSP is created by the Astro build');
  await serveDemoEmbed(page);
  await page.addInitScript(() => {
    const state = window as unknown as CspWindow;
    state.cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      if (event.disposition === 'enforce') state.cspViolations.push(event.effectiveDirective);
    });
    if (window === window.top) localStorage.setItem('phoenix-theme', 'dark');
  });
  const violations = () => page.evaluate(() => (window as unknown as CspWindow).cspViolations);

  const response = await page.goto('/');
  const policy = await response?.headerValue('content-security-policy');
  expect(policy).toContain("'sha256-");
  expect(policy).not.toMatch(/'unsafe-inline'|'unsafe-eval'|'nonce-|\bdata:/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await navigate(page, 'Mitmachen');
  await page.getByRole('button', { name: 'Mitgliedsantrag hier laden' }).click();
  await expect(page.getByTitle('Mitgliedsantrag')).toHaveCount(1);
  expect(await violations()).toEqual([]);

  // An unrelated inline script must be rejected even after the document was swapped.
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'document.documentElement.dataset.cspTest = "allowed"';
    document.head.append(script);
  });
  await expect.poll(violations).toEqual(['script-src-elem']);
  await expect(page.locator('html')).not.toHaveAttribute('data-csp-test');
});
