import type { Page } from '@playwright/test';
import { test, expect, expectNoHorizontalOverflow, answerConfirm } from './fixtures';
import { anlegen } from './essensplanung-helpers';

/** The numbers of a meal in „Esser je Mahlzeit“: persons, then by diet. */
async function esser(page: Page, kennung: string): Promise<string[]> {
  const zeile = page.locator(`[data-esser="${kennung}"]`).filter({ visible: true });
  return zeile.locator('[data-zahl]').allInnerTexts();
}

test('groups and participants give the eaters per meal', async ({ page }) => {
  // Many steps with two reloads: more than the usual time
  test.slow();
  await anlegen(page, 'E2E Teilnehmende');
  await page.getByRole('tab', { name: 'Teilnehmende' }).click();
  const dialog = page.getByRole('dialog');
  const gruppen = page.getByRole('list', { name: 'Gruppen' });

  // The groups of the template are there; a new one needs a sensible factor
  await expect(gruppen.getByRole('listitem')).toHaveCount(5);
  await expect(gruppen).toContainText('Faktor 0,7');
  await page.getByRole('button', { name: 'Gruppe hinzufügen' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Gäste');
  await dialog.getByLabel('Faktor', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(dialog.getByText(/Bitte einen Faktor von 0,01 bis 5/)).toBeVisible();
  await dialog.getByLabel('Faktor', { exact: true }).fill('0,5');
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(gruppen.getByRole('listitem')).toHaveCount(6);
  await expect(gruppen).toContainText('Faktor 0,5');

  // Ten Wölflinge all the time, four vegetarian Pfadis from lunch on the first day
  await page.getByRole('button', { name: 'Teilnehmende hinzufügen' }).click();
  await dialog.getByLabel('Gruppe', { exact: true }).selectOption({ label: 'Wö' });
  await dialog.getByLabel('Anzahl').fill('10');
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByText('10 Wö gespeichert.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Teilnehmende hinzufügen' }).click();
  await dialog.getByLabel('Gruppe', { exact: true }).selectOption({ label: 'Pfadi' });
  await dialog.getByLabel('Anzahl').fill('4');
  await dialog.getByLabel('Ernährung').selectOption('vegetarisch');
  await dialog.getByLabel('Gluten').check();
  await dialog.getByLabel('Ab', { exact: true }).selectOption({ label: 'Tag 2, Abendessen' });
  await dialog.getByLabel('Bis', { exact: true }).selectOption({ label: 'Tag 1, Mittagessen' });
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(dialog.getByText('Bis liegt vor Von.')).toBeVisible();
  await dialog.getByLabel('Ab', { exact: true }).selectOption({ label: 'Tag 1, Mittagessen' });
  await dialog.getByLabel('Bis', { exact: true }).selectOption({ label: 'Tag 2, Abendessen' });
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(dialog).toBeHidden();
  const pfadis = page.getByRole('list', { name: 'Teilnehmende Pfadi' });
  await expect(pfadis).toContainText(
    'vegetarisch · Unverträglichkeiten: Gluten · ab Tag 1, Mittagessen bis Tag 2, Abendessen'
  );
  await expect(page.getByText('Insgesamt 14 Personen')).toBeVisible();

  // Without the central list the row still says that it has an intolerance
  await page.route('**/api/essensplanung/planung/katalog', (route) => route.abort());
  await page.reload();
  await page.getByRole('tab', { name: 'Teilnehmende' }).click();
  await expect(pfadis).toContainText('Unverträglichkeiten: 1 (Liste nicht geladen)');
  // The dialog says so too and loads the list again on request
  await pfadis.getByRole('button', { name: '4 Pfadi vegetarisch ändern' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/essensplanung/planung/katalog');
  await dialog.getByRole('button', { name: 'Noch einmal versuchen' }).click();
  await expect(dialog.getByLabel('Gluten')).toBeChecked();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();

  // Moving day 1 behind day 2 would end the Pfadis before they start: refused, and said why
  await page.getByRole('tab', { name: 'Plan' }).click();
  await page.getByLabel('Datum von Tag 1').fill('2027-08-03');
  await expect(
    page.getByText('Dann wären 4 Pfadi erst nach ihrem Ende da.', { exact: false }).first()
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Tag 1 · So\., 01\.08\.2027/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Teilnehmende' }).click();

  expect(await esser(page, '1_1')).toEqual(['10', '10', '0', '0']);
  expect(await esser(page, '1_2')).toEqual(['14', '10', '4', '0']);
  expect(await esser(page, '2_5')).toEqual(['10', '10', '0', '0']);
  await expectNoHorizontalOverflow(page);

  // A group with participants cannot be deleted, an empty one can
  await expect(gruppen.getByRole('button', { name: 'Gruppe Wö löschen' })).toHaveCount(0);
  await gruppen.getByRole('button', { name: 'Gruppe Gäste löschen' }).click();
  await answerConfirm(page, 'Gruppe Gäste löschen?', 'Löschen');
  await expect(gruppen.getByRole('listitem')).toHaveCount(5);

  // The Wölflinge skip breakfast on the first day
  await page.getByRole('tab', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Wer isst mit bei 1_1 ändern' }).click();
  await dialog.getByLabel('Wö').uncheck();
  await expect(page.getByText('Wö isst nicht bei Tag 1, Frühstück mit.').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByText('alle außer Wö').first()).toBeVisible();

  // Deleting the first lunch moves the start of the Pfadis to the next meal
  await page.getByRole('button', { name: 'Mittagessen löschen' }).first().click();
  await answerConfirm(page, 'Tag 1, Mittagessen löschen?', 'Mahlzeit löschen');
  await page.getByRole('tab', { name: 'Teilnehmende' }).click();
  await expect(pfadis).toContainText('ab Tag 1, Kaffee & Kuchen bis Tag 2, Abendessen');
  expect(await esser(page, '1_1')).toEqual(['0', '0', '0', '0']);
  expect(await esser(page, '1_2')).toEqual(['14', '10', '4', '0']);

  // Changing and removing a row
  await pfadis.getByRole('button', { name: '4 Pfadi vegetarisch ändern' }).click();
  await dialog.getByLabel('Anzahl').fill('6');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Insgesamt 16 Personen')).toBeVisible();
  await pfadis.getByRole('button', { name: '6 Pfadi vegetarisch entfernen' }).click();
  await answerConfirm(page, '6 Pfadi entfernen?', 'Entfernen');
  await expect(page.getByText('Insgesamt 10 Personen')).toBeVisible();
});

test('the calendar of eaters says when more days are to the side and can be scrolled by keyboard', async ({
  page,
}) => {
  await anlegen(page, 'E2E Esser Kalender');
  // Days are added in the plan; the calendar notices that it got wider
  await page.getByRole('button', { name: 'Tag danach hinzufügen' }).click();
  await expect(page.getByText(/Tag .* hinzugefügt\./).first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Teilnehmende' }).click();
  const bereich = page.getByRole('region', { name: 'Kalender der Esser' });
  await expect(
    page.getByText('Weitere Tage siehst du, wenn du seitlich wischst oder scrollst.')
  ).toBeVisible();
  await expect(bereich).toHaveAttribute('tabindex', '0');
  await bereich.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => bereich.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expectNoHorizontalOverflow(page);

  // Wide enough for all days: no hint, nothing to reach by keyboard
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(
    page.getByText('Weitere Tage siehst du, wenn du seitlich wischst oder scrollst.')
  ).toHaveCount(0);
  await expect(bereich).not.toHaveAttribute('tabindex', '0');
});
