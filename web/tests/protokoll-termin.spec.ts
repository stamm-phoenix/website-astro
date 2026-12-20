import type { Page } from '@playwright/test';
import type { StaffProtokoll } from '../../api/lib/protokolle-model';
import type { StaffProtokolleData } from '../src/lib/types/protokolle';
import { test, expect, expectNoHorizontalOverflow } from './fixtures';

test.beforeEach(async ({ page }, testInfo) => {
  // Other files of the worker may have sent or approved the demo minutes
  const reset = await page.request.post('/api/__mock/protokolle/reset');
  if (!reset.ok()) throw new Error('Protocol mock reset failed');
  await page.emulateMedia({ colorScheme: testInfo.project.name === 'mobile' ? 'dark' : 'light' });
});

const initialOverrides = new WeakMap<Page, Map<string, Partial<StaffProtokoll>>>();

/** Change only the initial display state; writes still use the actual mock endpoint. */
async function initialItem(
  page: Page,
  id: string,
  values: Partial<StaffProtokoll>,
  terminConfigured = true
): Promise<void> {
  const existing = initialOverrides.get(page);
  if (existing) {
    existing.set(id, values);
    return;
  }
  const overrides = new Map([[id, values]]);
  initialOverrides.set(page, overrides);
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    const match = new URL(request.url()).pathname.match(/\/protokolle\/([^/]+)\/termin$/);
    if (match) overrides.delete(match[1]);
  });
  await page.route('**/api/intern/pflege/protokolle', async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as StaffProtokolleData;
    data.terminConfigured = terminConfigured;
    for (const [itemId, fields] of overrides) {
      const item = data.items.find((item) => item.id === itemId);
      if (!item) throw new Error(`Missing mock protocol ${itemId}`);
      Object.assign(item, fields);
    }
    await route.fulfill({ response, json: data });
  });
}

test('recognition consumes the backend response envelope and reports success', async ({ page }) => {
  await initialItem(page, 'prot-7', { termin: null, terminStale: false });
  await page.goto('/leitendenbereich/protokolle#protokoll-prot-7');
  const block = page.locator('#protokoll-prot-7');
  await block.getByRole('button', { name: 'Termin erkennen', exact: true }).click();
  await expect(
    page.getByText(/Termin in „Leitendenrunde Sommerlager“ erkannt\. Bitte prüfen/).first()
  ).toBeVisible();
  await expect(block.getByText('Vorschlag:', { exact: false })).toBeVisible();
  await expect(
    block.getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ })
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('a rejected metadata write keeps the date unresolved', async ({ page }) => {
  await initialItem(page, 'prot-7', { termin: null, terminStale: false });
  const message = 'Der Termin konnte nicht gespeichert werden. Bitte später erneut versuchen.';
  await page.route('**/api/intern/pflege/protokolle/prot-7/termin', async (route) => {
    await route.fulfill({
      status: 502,
      json: { error: 'TERMIN_STORAGE_REJECTED', code: 'TERMIN_STORAGE_REJECTED', message },
    });
  });
  await page.goto('/leitendenbereich/protokolle#protokoll-prot-7');
  const block = page.locator('#protokoll-prot-7');
  await block.getByRole('button', { name: 'Termin erkennen', exact: true }).click();
  await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
  await expect(block.getByText('Noch kein Termin erkannt oder eingetragen.')).toBeVisible();
  await expect(block.getByRole('button', { name: 'Termin erkennen', exact: true })).toBeEnabled();
  await expectNoHorizontalOverflow(page);
});

test('a stale confirmed archive can be read again and its decision is reset', async ({ page }) => {
  await initialItem(page, 'prot-4', {
    terminStale: true,
    termin: {
      sourceVersion: 'older-version',
      extraction: 'gefunden',
      suggestion: { date: '2026-11-04', time: null, place: null, quote: 'Nächste LR am 4.11.' },
      decision: 'bestaetigt',
      confirmed: { date: '2026-11-04', time: null, place: null },
      decidedBy: 'reviewer@example.test',
      decidedAt: '2026-10-01T12:00:00Z',
      extractedAt: '2026-10-01T12:00:00Z',
    },
  });
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: /^Erledigt/ }).click();
  const block = page.locator('#protokoll-prot-4');
  await expect(block.getByText(/älteren Fassung/)).toBeVisible();
  await expect(block.getByRole('button', { name: /Ändern/ })).toHaveCount(0);
  await block.getByRole('button', { name: 'Erneut erkennen', exact: true }).click();
  await expect(
    page.getByText(/Termin in „Protokoll LR“ erkannt\. Bitte prüfen/).first()
  ).toBeVisible();
  await expect(block.getByText(/älteren Fassung/)).toHaveCount(0);
  await expect(
    block.getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ })
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('manual archive entry works before recognition and needs no model call', async ({ page }) => {
  await initialItem(page, 'prot-4', { termin: null, terminStale: false });
  const actions: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/prot-4/termin') && request.method() === 'POST') {
      actions.push(request.postDataJSON().action);
    }
  });
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: /^Erledigt/ }).click();
  const block = page.locator('#protokoll-prot-4');
  await block.getByRole('button', { name: 'Termin eintragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Datum', { exact: true }).fill('2026-11-05');
  await dialog.getByLabel(/Uhrzeit/).fill('18:00');
  await dialog.getByLabel(/Ort/).fill('online');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(block.getByText(/5\. November 2026, 18:00 Uhr, online/)).toBeVisible();
  expect(actions).toEqual(['bestaetigen']);
  await block.getByRole('button', { name: 'Kein Termin', exact: true }).click();
  await expect(block.getByText('Kein nächster Termin eingetragen.')).toBeVisible();
  await expect(block.getByRole('button', { name: /Neu eintragen/ })).toBeVisible();
  expect(actions).toEqual(['bestaetigen', 'ablehnen']);
  await expectNoHorizontalOverflow(page);
});

test('sent minutes edited after approval expose no date decision or recognition actions', async ({
  page,
}) => {
  await initialItem(page, 'prot-3', { changedSinceApproval: true, terminStale: true });
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: /^Erledigt/ }).click();
  const block = page.locator('#protokoll-prot-3 section[aria-labelledby^="protokoll-termin-"]');
  await expect(block.getByText(/Nach dem Versand geändert/)).toBeVisible();
  await expect(block.getByRole('button')).toHaveCount(0);
});

test('a reviewer can correct a suggestion and reject an unresolved date', async ({ page }) => {
  await initialItem(page, 'prot-5', {
    terminStale: false,
    termin: {
      sourceVersion: 'mock-1',
      extraction: 'unklar',
      suggestion: {
        date: '2026-11-04',
        time: '19:30',
        place: 'Pfarrheim',
        quote: 'Nächste LR am 4.11.',
      },
      decision: 'offen',
      confirmed: null,
      decidedBy: '',
      decidedAt: '',
      extractedAt: '2026-10-01T12:00:00Z',
    },
  });
  await initialItem(page, 'prot-6', { termin: null, terminStale: false });
  await page.goto('/leitendenbereich/protokolle');
  const block = page.locator('#protokoll-prot-5');
  await block.getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Datum', { exact: true })).toHaveValue('2026-11-04');
  await expect(dialog.getByLabel(/Uhrzeit/)).toHaveValue('19:30');
  await dialog.getByLabel('Datum', { exact: true }).fill('2026-11-06');
  await dialog.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(block.getByText(/6\. November 2026, 19:30 Uhr, Pfarrheim/)).toBeVisible();
  const unresolved = page.locator('#protokoll-prot-6');
  await unresolved.getByRole('button', { name: 'Kein Termin', exact: true }).click();
  await expect(
    unresolved.getByText('Kein nächster Termin eingetragen.', { exact: true })
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('an unclear quote without a date remains visible for manual correction', async ({ page }) => {
  const quote = 'Die nächste Leitendenrunde ist Anfang November; wir stimmen den Tag noch ab.';
  await initialItem(page, 'prot-6', {
    terminStale: false,
    termin: {
      sourceVersion: 'mock-1',
      extraction: 'unklar',
      suggestion: { date: null, time: null, place: null, quote },
      decision: 'offen',
      confirmed: null,
      decidedBy: '',
      decidedAt: '',
      extractedAt: '2026-10-01T12:00:00Z',
    },
  });
  await page.goto('/leitendenbereich/protokolle');
  const block = page.locator('#protokoll-prot-6');
  await expect(block.locator('blockquote')).toHaveText(quote);
  await block.getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('blockquote')).toHaveText(quote);
  await expect(dialog.getByLabel('Datum', { exact: true })).toHaveValue('');
  await dialog.getByLabel('Datum', { exact: true }).fill('2026-11-07');
  await dialog.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(block.getByText(/7\. November 2026/)).toBeVisible();
});

test('a rejected suggestion can be recognized again without a file change', async ({ page }) => {
  await page.goto('/leitendenbereich/protokolle#protokoll-prot-7');
  const block = page.locator('#protokoll-prot-7');
  await block.getByRole('button', { name: 'Kein Termin', exact: true }).click();
  await expect(block.getByText('Kein nächster Termin eingetragen.', { exact: true })).toBeVisible();
  await block.getByRole('button', { name: 'Erneut erkennen', exact: true }).click();
  await expect(block.getByText('Vorschlag:', { exact: false })).toBeVisible();
  await expect(block.getByText('Kein nächster Termin eingetragen.', { exact: true })).toHaveCount(
    0
  );
  await expect(
    block.getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ })
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

for (const configured of [true, false]) {
  test(`previously unconfigured recognition follows the current deployment: ${configured}`, async ({
    page,
  }) => {
    await initialItem(
      page,
      'prot-6',
      {
        terminStale: false,
        termin: {
          sourceVersion: 'mock-1',
          extraction: 'nicht eingerichtet',
          suggestion: { date: null, time: null, place: null, quote: null },
          decision: 'offen',
          confirmed: null,
          decidedBy: '',
          decidedAt: '',
          extractedAt: '2026-10-01T12:00:00Z',
        },
      },
      configured
    );
    await page.goto('/leitendenbereich/protokolle');
    const block = page.locator('#protokoll-prot-6');
    await expect(
      block.getByRole('button', { name: 'Termin eintragen', exact: true })
    ).toBeVisible();
    const retry = block.getByRole('button', { name: 'Erneut erkennen', exact: true });
    if (configured) {
      await retry.click();
      await expect(block.getByText('Vorschlag:', { exact: false })).toBeVisible();
    } else {
      await expect(retry).toHaveCount(0);
      await expect(block.getByText('Noch kein Termin eingetragen.')).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
  });
}

test('a stale archive can be reset and entered manually with recognition disabled', async ({
  page,
}) => {
  let stale = true;
  let stored: StaffProtokoll['termin'] = {
    sourceVersion: 'older-version',
    extraction: 'nicht gefunden',
    suggestion: { date: null, time: null, place: null, quote: null },
    decision: 'offen',
    confirmed: null,
    decidedBy: '',
    decidedAt: '',
    extractedAt: '',
  };
  await page.route('**/api/intern/pflege/protokolle', async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as StaffProtokolleData;
    data.terminConfigured = false;
    const item = data.items.find((item) => item.id === 'prot-4')!;
    item.termin = stored;
    item.terminStale = stale;
    await route.fulfill({ response, json: data });
  });
  await page.route('**/api/intern/pflege/protokolle/prot-4/termin', async (route) => {
    if (route.request().postDataJSON().action === 'erkennen') {
      stored = { ...stored!, sourceVersion: 'current-version', extraction: 'nicht eingerichtet' };
      stale = false;
      await route.fulfill({ json: { termin: stored } });
    } else {
      const response = await route.fetch();
      stored = (await response.json()).termin;
      await route.fulfill({ response });
    }
  });
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: /^Erledigt/ }).click();
  const block = page.locator('#protokoll-prot-4');
  await expect(block.getByRole('button', { name: 'Termin eintragen', exact: true })).toHaveCount(0);
  await block.getByRole('button', { name: 'Termin zurücksetzen', exact: true }).click();
  await expect(block.getByText(/älteren Fassung/)).toHaveCount(0);
  await block.getByRole('button', { name: 'Termin eintragen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Datum', { exact: true }).fill('2026-11-04');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(block.getByText(/4\. November 2026/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('a confirmation conflict preserves input until the current version is explicitly loaded @dark', async ({
  page,
}) => {
  let conflicted = false;
  let posts = 0;
  let loads = 0;
  const freshEtag = '"conflict-reloaded,2"';
  let releaseLoad: () => void = () => {};
  const pendingLoad = new Promise<void>((resolve) => {
    releaseLoad = resolve;
  });
  let loadStarted: () => void = () => {};
  const waitingForLoad = new Promise<void>((resolve) => {
    loadStarted = resolve;
  });
  await page.route('**/api/intern/pflege/protokolle', async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as StaffProtokolleData;
    const item = data.items.find((entry) => entry.id === 'prot-5');
    if (!item?.termin) throw new Error('Missing mock protocol suggestion prot-5');
    item.termin.decision = 'offen';
    item.termin.confirmed = null;
    if (conflicted) {
      item.etag = freshEtag;
      item.termin.decision = 'bestaetigt';
      item.termin.confirmed = { date: '2026-11-20', time: '19:00', place: 'Aktueller Ort' };
      loadStarted();
      await pendingLoad;
    }
    await route.fulfill({ response, json: data });
    loads++;
  });
  await page.route('**/api/intern/pflege/protokolle/prot-5/termin', async (route) => {
    const body = route.request().postDataJSON();
    if (++posts === 1) {
      conflicted = true;
      await route.fulfill({
        status: 409,
        json: {
          code: 'CONFLICT',
          message: 'Der Eintrag wurde inzwischen geändert. Bitte neu laden.',
        },
      });
      return;
    }
    expect(body.etag).toBe(freshEtag);
    expect(body.date).toBe('2026-11-19');
    expect(body.place).toBe('Korrigierter Ort');
    await route.fulfill({
      json: {
        termin: {
          sourceVersion: 'mock-1',
          extraction: 'gefunden',
          suggestion: { date: null, time: null, place: null, quote: null },
          decision: 'bestaetigt',
          confirmed: { date: body.date, time: null, place: body.place },
          decidedBy: 'reviewer@example.test',
          decidedAt: '2026-10-01T12:00:00Z',
          extractedAt: '',
        },
      },
    });
  });
  await page.goto('/leitendenbereich/protokolle');
  await page
    .locator('#protokoll-prot-5')
    .getByRole('button', { name: /Bestätigen.*nächste Leitendenrunde/ })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole('dialog', {
    name: 'Nächste Leitendenrunde bestätigen',
    exact: true,
  });
  await dialog.getByLabel('Datum', { exact: true }).fill('2026-11-19');
  await dialog.getByLabel(/Ort/).fill('Korrigierter Ort');
  await dialog.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(dialog.getByText(/Der Eintrag wurde inzwischen geändert/)).toBeVisible();
  await expect(dialog.getByLabel('Datum', { exact: true })).toHaveValue('2026-11-19');
  await expect(dialog.getByLabel(/Ort/)).toHaveValue('Korrigierter Ort');
  await expect(dialog.getByRole('button', { name: 'Bestätigen', exact: true })).toBeDisabled();
  expect(loads).toBe(1);
  await dialog.getByRole('button', { name: 'Aktuelle Fassung laden', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Aktuelle Fassung laden?', exact: true });
  await confirmation.getByRole('button', { name: 'Weiter bearbeiten', exact: true }).click();
  await expect(dialog.getByLabel(/Ort/)).toHaveValue('Korrigierter Ort');
  await dialog.getByRole('button', { name: 'Aktuelle Fassung laden', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Neu laden', exact: true }).click();
  await waitingForLoad;
  try {
    await expect(dialog.getByRole('button', { name: 'Schließen', exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('Datum', { exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  } finally {
    releaseLoad();
  }
  const reloaded = page.getByRole('dialog', { name: 'Nächste Leitendenrunde ändern', exact: true });
  await expect(reloaded.getByLabel(/Ort/)).toHaveValue('Aktueller Ort');
  await expect(reloaded.getByLabel('Datum', { exact: true })).toHaveValue('2026-11-20');
  await reloaded.getByLabel('Datum', { exact: true }).fill('2026-11-19');
  await reloaded.getByLabel(/Ort/).fill('Korrigierter Ort');
  await page.screenshot({ path: `/tmp/278-protocol-conflict-${test.info().project.name}.png` });
  await reloaded.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(reloaded).not.toBeVisible();
  await expect.poll(() => loads).toBe(3);
  expect(posts).toBe(2);
  await expectNoHorizontalOverflow(page);
});

test('PDF and TXT protocols have format-appropriate actions and safe text previews', async ({
  page,
}) => {
  await initialItem(page, 'prot-7', { fileName: '2026-10-13_Leitendenrunde.txt' });
  await initialItem(page, 'prot-6', { fileName: '2026-10-12_Leitendenrunde.pdf' });
  const quote = 'Nächste Runde: 04.11.2026\n<script>window.protocolInjected = true</script>';
  await page.route('**/api/intern/pflege/protokolle/prot-7/vorschau', (route) =>
    route.fulfill({ json: { text: quote } })
  );
  await page.goto('/leitendenbereich/protokolle/#protokoll-prot-7');
  const block = page.locator('#protokoll-prot-7');
  await expect(block.getByRole('link', { name: /Datei öffnen/ })).toBeVisible();
  await expect(block.getByRole('link', { name: /In Word/ })).toHaveCount(0);
  await block.getByRole('button', { name: /^Vorschau/ }).click();
  await expect(block.locator('pre')).toContainText(quote);
  await expect(block.locator('script')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('a rejected meeting date explains the correction at the date field @dark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const message = 'Der nächste Termin darf nicht vor dem Sitzungsdatum liegen.';
  await initialItem(page, 'prot-7', { termin: null, terminStale: false });
  await page.route('**/api/intern/pflege/protokolle/prot-7/termin', (route) =>
    route.fulfill({
      status: 400,
      json: {
        code: 'VALIDATION_ERROR',
        message: 'Die Eingaben sind unvollständig oder ungültig.',
        fields: { date: message },
      },
    })
  );
  await page.goto('/leitendenbereich/protokolle#protokoll-prot-7');
  await page
    .locator('#protokoll-prot-7')
    .getByRole('button', { name: 'Termin eintragen', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const date = dialog.getByLabel('Datum', { exact: true });
  await date.fill('2026-01-01');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(date).toHaveAttribute('aria-invalid', 'true');
  await expect(date).toHaveAccessibleDescription(message);
  await expect(dialog.getByText(message, { exact: true })).toBeVisible();
  await expect(date).toHaveValue('2026-01-01');
  await page.screenshot({ path: `/tmp/278-protocol-date-error-${test.info().project.name}.png` });
  await expectNoHorizontalOverflow(page);
});
