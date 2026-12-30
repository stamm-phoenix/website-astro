import { readFile } from 'node:fs/promises';
import { test, expect, answerConfirm } from './fixtures';
import type { Page } from '@playwright/test';
import { formatName, personStatus } from '../src/lib/campflowFields';
import type { CampflowEventDetail } from '../src/lib/types/aktionen';

const EVENT = 'evt_HikeMangfall';

/** Names of everyone in the plan of the shown direction, drivers and passengers, with and without seat. */
async function plannedNames(page: Page): Promise<string[]> {
  const plan = page.getByRole('region', { name: 'Planung' });
  return plan
    .getByRole('button', { name: /ändern$/ })
    .evaluateAll((buttons) =>
      buttons.map((button) => button.querySelector('span:nth-child(2)')?.textContent?.trim() ?? '')
    );
}

test('the Fahrten plan seats everyone once and keeps changes in the link', async ({
  page,
  request,
}) => {
  const detail = (await (
    await request.get(`/api/intern/aktionen/${EVENT}`)
  ).json()) as CampflowEventDetail;
  // Names of everyone who has not cancelled, sorted, to compare with the plan
  const active = detail.persons
    .filter((person) => personStatus(person) !== 'cancelled')
    .map(formatName)
    .sort();

  await page.goto(`/leitendenbereich/aktionen/fahrten?id=${EVENT}`);
  await expect(
    page.getByRole('heading', { name: 'Fahrten: Hike durchs Mangfalltal' })
  ).toBeVisible();
  await expect(page.getByLabel('Angebotene Plätze Hinfahrt')).toHaveValue('col_plaetze_hin');

  // Every participant who has not cancelled appears exactly once: as driver, passenger or without seat
  expect((await plannedNames(page)).sort()).toEqual(active);

  const cars = page.getByRole('region', { name: 'Planung' }).locator('ol > li');
  const passenger = cars.locator('ul button').first();
  const passengerName = (await passenger.locator('span').nth(1).textContent())?.trim() ?? '';
  await passenger.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ohne Platz' }).click();
  const withoutSeat = page.getByRole('region', { name: /Ohne Platz/ });
  await expect(withoutSeat.getByRole('button', { name: new RegExp(passengerName) })).toBeVisible();

  // The plan lives in the URL, so a reload (or a shared link) shows the same plan
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: /Ohne Platz/ })
      .getByRole('button', { name: new RegExp(passengerName) })
  ).toBeVisible();

  // A driver who does not want to drive is planned as passenger or without seat instead
  const driver = cars.first().locator(':scope > button');
  const driverName = (await driver.locator('span').nth(1).textContent())?.trim() ?? '';
  await driver.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Fährt nicht' }).click();
  await expect(cars.locator(':scope > button', { hasText: driverName })).toHaveCount(0);
  expect((await plannedNames(page)).sort()).toEqual(active);

  // The Rückfahrt is planned on its own; there, too, everyone appears once
  await page
    .getByRole('group', { name: 'Fahrt' })
    .getByRole('button', { name: 'Rückfahrt' })
    .click();
  await expect(page.getByRole('button', { name: 'Änderungen verwerfen' })).toBeVisible();
  expect((await plannedNames(page)).sort()).toEqual(active);

  await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
  await answerConfirm(page, 'Änderungen verwerfen?', 'Änderungen verwerfen');
  await expect(page.getByRole('button', { name: 'Änderungen verwerfen' })).toHaveCount(0);
  await page
    .getByRole('group', { name: 'Fahrt' })
    .getByRole('button', { name: 'Hinfahrt' })
    .click();
  await expect(cars.first().locator(':scope > button')).toContainText(driverName);

  // Another seat field counts as a change too, and discarding brings back the guessed one
  const hinColumn = page.getByLabel('Angebotene Plätze Hinfahrt');
  await hinColumn.selectOption('col_plaetze_rueck');
  await page.getByRole('button', { name: 'Änderungen verwerfen' }).click();
  await answerConfirm(page, 'Änderungen verwerfen?', 'Änderungen verwerfen');
  await expect(hinColumn).toHaveValue('col_plaetze_hin');

  // Driver mail uses the same plan. Intercept every send and simulate a partial failure.
  await checkMailDiscard(page, detail);
});

test('the Fahrten plan downloads as a PDF', async ({ page }) => {
  await page.goto(`/leitendenbereich/aktionen/fahrten?id=${EVENT}`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF herunterladen', exact: true }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/^Fahrten .+\.pdf$/);
  const content = await readFile(await pdf.path());
  expect(content.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByText('PDF heruntergeladen.')).toBeVisible();
});

async function checkMailDiscard(page: Page, detail: CampflowEventDetail): Promise<void> {
  const people = ['Ada', 'Ben', 'Cleo'].map((name) => ({
    id: 'driver-' + name,
    name: { first_name: name, last_name: 'Testperson' },
    group_names: ['Leitende / Ehemalige / Externe'],
    primary_email: name + '@example.test',
    col_plaetze_hin: 2,
    col_plaetze_rueck: 2,
  }));
  await page.route(`**/api/intern/aktionen/${EVENT}`, (route) =>
    route.fulfill({ json: { ...detail, persons: people } })
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  const sends: unknown[] = [];
  await page.route(`**/api/intern/aktionen/${EVENT}/fahrten-mail`, (route) => {
    sends.push(route.request().postDataJSON());
    if (sends.length === 3) return route.fulfill({ status: 401 });
    if (sends.length === 4) {
      return route.fulfill({
        json: { gesendet: ['Cleo'], ohneAdresse: [], fehlgeschlagen: [], vorschau: true },
      });
    }
    return route.fulfill({
      json: {
        gesendet: ['Ada', 'Ben'],
        ohneAdresse: [],
        fehlgeschlagen: [{ name: 'Cleo', id: 'driver-Cleo' }],
        vorschau: true,
      },
    });
  });
  await page.reload();
  const openMail = page.getByRole('button', { name: 'Fahrende per Mail informieren' });
  const mail = page.getByRole('dialog', { name: 'Fahrende per Mail informieren' });
  const message = mail.getByRole('textbox', { name: 'Nachricht an alle Fahrenden' });
  await openMail.click();
  await message.fill('Testnachricht');
  await mail.getByRole('button', { name: 'Mail an 3 senden' }).click();
  const retry = mail.getByRole('button', { name: 'Noch einmal an 1 senden' });
  await expect(retry).toBeEnabled();

  await mail.getByRole('button', { name: 'Abbrechen' }).click();
  const discard = page.getByRole('dialog', { name: 'Änderungen verwerfen?' });
  await discard.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(retry).toBeEnabled();
  await expect(message).toHaveValue('Testnachricht');

  await mail.getByRole('button', { name: 'Abbrechen' }).click();
  await answerConfirm(page, 'Änderungen verwerfen?', 'Änderungen verwerfen');
  await openMail.click();
  await expect(mail.getByRole('button', { name: 'Mail an 3 senden' })).toBeEnabled();
  await expect(message).toHaveValue('');
  expect(sends).toHaveLength(1);

  const text = 'Treffpunkt um 9 Uhr am blauen Tor';
  await message.fill(text);
  await mail.getByRole('button', { name: 'Mail an 3 senden' }).click();
  await retry.click();
  await mail.getByRole('link', { name: 'Neu anmelden' }).click();
  await openMail.click();
  await expect(message).toHaveValue(text);
  await retry.click();
  await expect(mail).toBeHidden();
  expect(sends.slice(2)).toEqual([
    {
      nachricht: text,
      fahrten: {
        hin: [{ fahrer: 'driver-Cleo', mitfahrende: [] }],
        rueck: [{ fahrer: 'driver-Cleo', mitfahrende: [] }],
      },
    },
    {
      nachricht: text,
      fahrten: {
        hin: [{ fahrer: 'driver-Cleo', mitfahrende: [] }],
        rueck: [{ fahrer: 'driver-Cleo', mitfahrende: [] }],
      },
    },
  ]);
}
