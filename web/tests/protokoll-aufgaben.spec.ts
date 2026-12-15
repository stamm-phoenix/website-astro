import type { Page } from '@playwright/test';
import { EDITOR_LOAD_TIMEOUT, test, expect, expectNoHorizontalOverflow } from './fixtures';

/**
 * The minutes and the module Aufgaben (#277, step 3): projects at agenda items, tasks created
 * on approval and the open tasks at the top of the next minutes.
 */

// The document editor is the default; other files on this server may have chosen Markdown
test.beforeEach(async ({ page }) => {
  await page.request.post('/api/__mock/einstellungen/reset');
});

// Tasks from approved minutes would put „Offene Aufgaben“ at the top of minutes in other files
test.afterEach(async ({ page }) => {
  await page.request.post('/api/__mock/aufgaben/reset');
});

async function createProtokoll(page: Page, title: string): Promise<void> {
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: 'Neues Protokoll schreiben' }).click();
  await page.getByLabel('Titel').fill(title);
  await page.getByRole('button', { name: 'Anlegen und schreiben' }).click();
  await expect(page.getByRole('textbox', { name: 'Tagesordnung' })).toBeVisible({
    timeout: EDITOR_LOAD_TIMEOUT,
  });
}

async function approveOwn(page: Page, title: string): Promise<void> {
  // Approving without a review is a rare step behind „Mehr“
  await page.getByRole('button', { name: 'Mehr' }).click();
  await page.getByRole('button', { name: 'Ohne Prüfung freigeben' }).click();
  const approve = page.getByRole('dialog', { name: `„${title}“ freigeben?` });
  await expect(approve).toContainText('eine Aufgabe im Modul Aufgaben angelegt');
  await approve.getByRole('checkbox', { name: /ohne zweite Person/ }).check();
  await approve.getByRole('button', { name: 'Freigeben' }).click();
  await expect(approve).toBeHidden();
}

test('tasks of approved minutes become tasks and come back as open tasks', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Aufgaben');
  // Without tasks from earlier minutes the agenda starts as before
  await expect(page.getByRole('region', { name: /^1\. Stufenberichte/ })).toBeVisible();

  const planung = page.getByRole('region', { name: /^3\. Aktionsvorschau/ });
  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Projekt verknüpfen', exact: true })
    .click();
  await planung.getByLabel('Projekt für Punkt 3.').selectOption({ label: 'Herbstlager' });
  await expect(planung.getByText('Projekt: Herbstlager')).toBeVisible();
  // The open task of the project is shown and can be ticked
  const projektAufgaben = planung.getByRole('list', {
    name: 'Offene Aufgaben im Projekt „Herbstlager“',
  });
  await expect(projektAufgaben.getByText('Küche vorbereiten')).toBeVisible();

  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();

  await page

    .getByRole('dialog', { name: /hinzufügen/ })

    .getByRole('button', { name: 'Aufgabe', exact: true })

    .click();
  await planung.getByLabel('Aufgabe', { exact: true }).fill('Zelte zählen');
  await planung.getByLabel('Fällig', { exact: true }).fill('2026-11-03');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  await approveOwn(page, 'Leitendenrunde Aufgaben');
  await expect(page.getByText(/Es wurde eine Aufgabe im Modul Aufgaben angelegt\./).first()).toBeVisible();
  const review = page.getByRole('region', { name: 'Aktionen zum Protokoll' });
  await expect(review).toContainText('Aus diesem Protokoll stammt eine Aufgabe im Modul Aufgaben.');
  // The read view and the PDF show the project of the item
  await expect(page.getByText('Projekt: Herbstlager')).toBeVisible();

  // The task is in the module Aufgaben, in the project, with the item it came from
  await page.goto('/leitendenbereich/aufgaben');
  const card = page.locator('li').filter({
    has: page.getByRole('heading', { name: 'Zelte zählen', exact: true }),
  });
  await expect(card.getByRole('link', { name: 'Protokoll' })).toBeVisible();
  await expect(card).toContainText('Punkt 3. Aktionsvorschau');
  await expect(card).toContainText('Herbstlager');

  // The next minutes start with it
  await createProtokoll(page, 'Leitendenrunde Danach');
  const offene = page.getByRole('region', { name: /^1\. Offene Aufgaben/ });
  const list = offene.getByRole('list', { name: 'Offene Aufgaben aus früheren Protokollen' });
  await expect(list.getByText('Zelte zählen')).toBeVisible();
  await expect(list).not.toContainText('Küche vorbereiten');
  await expectNoHorizontalOverflow(page);

  const box = list.getByRole('checkbox', { name: /Zelte zählen/ });
  await box.click();
  await expect(list.getByText(/^Erledigt/)).toBeVisible();
  await expect(offene.getByText('Wird sofort gespeichert.')).toBeVisible();
  await expect
    .poll(async () => {
      const data = await (await page.request.get('/api/intern/pflege/aufgaben')).json();
      return data.tasks.find((task: { title: string }) => task.title === 'Zelte zählen')?.state;
    })
    .toBe('erledigt');
  // The minutes keep that it was done in this meeting
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
  await page.getByRole('button', { name: 'Leseansicht' }).click();
  await expect(
    page.getByRole('table', { name: 'Offene Aufgaben zu Punkt 1.' }).getByRole('row', {
      name: /Erledigt.*Zelte zählen/,
    })
  ).toBeVisible();
});

test('an item from an Aktion suggests creating its project', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Aktion');
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planungskapitel aus einer Aktion' });
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();

  const punkt = page.getByRole('region', { name: /^5\. Planung Pfadi-Winterlager/ });
  await punkt.getByRole('button', { name: 'Projekt für die Aktion anlegen' }).click();
  await expect(punkt.getByText('Projekt: Pfadi-Winterlager auf der Hütte')).toBeVisible();

  // The next item from the same Aktion is offered the existing project
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();
  const zweiter = page.getByRole('region', { name: /^6\. Planung Pfadi-Winterlager/ });
  await zweiter
    .getByRole('button', { name: 'Mit Projekt „Pfadi-Winterlager auf der Hütte“ verknüpfen' })
    .click();
  await expect(zweiter.getByText('Projekt: Pfadi-Winterlager auf der Hütte')).toBeVisible();
  await zweiter.getByRole('button', { name: 'Projekt lösen' }).click();
  await expect(zweiter.getByText('Projekt: Pfadi-Winterlager auf der Hütte')).toHaveCount(0);
});

test('approving right after a tick waits for it, so the minutes show it as done', async ({
  page,
}) => {
  await createProtokoll(page, 'Leitendenrunde Langsam');
  const planung = page.getByRole('region', { name: /^3\. Aktionsvorschau/ });
  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Projekt verknüpfen', exact: true })
    .click();
  await planung.getByLabel('Projekt für Punkt 3.').selectOption({ label: 'Herbstlager' });
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  // The answer to the tick is slow; the approval starts before it arrives
  await page.route('**/api/intern/pflege/protokoll-editor-aufgaben/*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await planung.getByRole('checkbox', { name: /Küche vorbereiten/ }).click();
  // Approving without a review is a rare step behind „Mehr“
  await page.getByRole('button', { name: 'Mehr' }).click();
  await page.getByRole('button', { name: 'Ohne Prüfung freigeben' }).click();
  const approve = page.getByRole('dialog', { name: '„Leitendenrunde Langsam“ freigeben?' });
  await approve.getByRole('checkbox', { name: /ohne zweite Person/ }).check();
  await approve.getByRole('button', { name: 'Freigeben' }).click();
  await expect(approve).toBeHidden();
  await page.unroute('**/api/intern/pflege/protokoll-editor-aufgaben/*');
  await expect(
    page.getByRole('table', { name: 'Offene Aufgaben zu Punkt 3.' }).getByRole('row', {
      name: /Erledigt.*Küche vorbereiten/,
    })
  ).toBeVisible();
});

test('approving while a project is being created waits for the link', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Projekt langsam');
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planungskapitel aus einer Aktion' });
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();
  const punkt = page.getByRole('region', { name: /^5\. Planung Pfadi-Winterlager/ });
  await punkt.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Aufgabe', exact: true })
    .click();
  await punkt.getByLabel('Aufgabe', { exact: true }).fill('Hütte buchen');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  await page.route('**/api/intern/pflege/aufgaben/projekte', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await punkt.getByRole('button', { name: 'Projekt für die Aktion anlegen' }).click();
  await approveOwn(page, 'Leitendenrunde Projekt langsam');
  await page.unroute('**/api/intern/pflege/aufgaben/projekte');
  await expect(page.getByText('Projekt: Pfadi-Winterlager auf der Hütte')).toBeVisible();

  const data = await (await page.request.get('/api/intern/pflege/aufgaben')).json();
  const project = data.projects.find(
    (p: { title: string }) => p.title === 'Pfadi-Winterlager auf der Hütte'
  );
  const task = data.tasks.find((t: { title: string }) => t.title === 'Hütte buchen');
  expect(task.projectId).toBe(project.id);
});

test('leaving the page while a tick is on its way asks first', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Verlassen');
  const planung = page.getByRole('region', { name: /^3\. Aktionsvorschau/ });
  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Projekt verknüpfen', exact: true })
    .click();
  await planung.getByLabel('Projekt für Punkt 3.').selectOption({ label: 'Herbstlager' });
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  await page.route('**/api/intern/pflege/protokoll-editor-aufgaben/*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await planung.getByRole('checkbox', { name: /Küche vorbereiten/ }).click();
  await page
    .getByRole('navigation', { name: 'Zurück' })
    .getByRole('link', { name: 'Protokolle' })
    .click();
  const leave = page.getByRole('dialog', { name: 'Änderungen verwerfen?' });
  await expect(leave).toBeVisible();
  // Staying lets the tick finish; it lands in the minutes
  await leave.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(planung.getByText(/^Erledigt/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
});

test('a tick that fails leaves the box as it was and says so', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Fehler');
  const planung = page.getByRole('region', { name: /^3\. Aktionsvorschau/ });
  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Projekt verknüpfen', exact: true })
    .click();
  await planung.getByLabel('Projekt für Punkt 3.').selectOption({ label: 'Herbstlager' });

  await page.route('**/api/intern/pflege/protokoll-editor-aufgaben/*', (route) =>
    route.fulfill({ status: 503, body: '' })
  );
  const box = planung.getByRole('checkbox', { name: /Küche vorbereiten/ });
  await box.click();
  await expect(planung.getByRole('alert')).toContainText('wurde nicht abgehakt');
  await expect(box).not.toBeChecked();
  await expect(planung.getByText(/^Noch offen/)).toBeVisible();
  await page.unroute('**/api/intern/pflege/protokoll-editor-aufgaben/*');
});
