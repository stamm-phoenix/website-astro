import { test, expect, expectNoHorizontalOverflow } from './fixtures';
import type { Page } from '@playwright/test';
import { editorBereit, protokollVorbereiten } from './protokoll-vorbereitung';
import { liveVerbindung, settle } from './settle';

/**
 * Creates minutes over the list page and returns the URL of their page. The other tests
 * create them over the API (`protokollVorbereiten`); this one keeps the creation itself covered.
 */
async function createProtokoll(page: Page, title: string): Promise<string> {
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: 'Neues Protokoll schreiben' }).click();
  await page.getByLabel('Titel').fill(title);
  await page.getByRole('button', { name: 'Anlegen und schreiben' }).click();
  await editorBereit(page);
  return page.url();
}

test('the writer types, autosave keeps it and a reload continues writing', async ({ page }) => {
  await createProtokoll(page, 'Leitendenrunde Autosave');
  await expectNoHorizontalOverflow(page);

  await expect(page.getByRole('list', { name: 'Sitzungsleitung' })).toHaveText(
    /Vera Vorstand\s*Volker Vorstand/
  );
  // The start of the meeting is set when the minutes are created
  await expect(page.getByLabel('Sitzungsbeginn', { exact: true })).toHaveValue(/^\d\d:\d\d$/);
  await page
    .getByRole('group', { name: 'Anwesenheit Lea Leiterin' })
    .getByRole('button', { name: 'da' })
    .click();

  await page.getByLabel('Text zu Punkt 1a.').fill('Erste Hilfe geübt\n- Pflaster\n- Verbände');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  await page.reload();
  // The tab wrote before the reload, so it writes on
  await expect(page.getByLabel('Text zu Punkt 1a.')).toHaveValue(
    'Erste Hilfe geübt\n- Pflaster\n- Verbände'
  );
  // Without an end the editor asks whether the meeting ends now
  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  const frage = page.getByRole('dialog', { name: 'Sitzungsende eintragen?' });
  await frage.getByRole('button', { name: 'Ja, Ende auf jetzt setzen' }).click();
  await expect(page.getByText(/Sitzungsende \d\d:\d\d Uhr eingetragen/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();
  const ansicht = page.getByRole('article', { name: 'Protokoll' });
  await expect(ansicht.locator('header')).toContainText(/\d\d:\d\d–\d\d:\d\d Uhr/);
  await expect(ansicht.getByRole('listitem').filter({ hasText: 'Verbände' })).toBeVisible();
  await expect(ansicht.getByText('Lea Leiterin')).toBeVisible();
});

test('an agenda item comes from an Aktion with its dates below the title', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Aktion');
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planungskapitel aus einer Aktion' });
  // Aktionen over before the meeting are hidden unless asked for
  await dialog.getByLabel('Aktion suchen').fill('Stammesversammlung');
  await expect(dialog.getByText('Keine passende Aktion gefunden.')).toBeVisible();
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();
  await expect(page.getByLabel('Titel von Punkt 5.')).toHaveValue(
    'Planung Pfadi-Winterlager auf der Hütte'
  );
  await expect(
    page.getByRole('region', { name: /^5\. Planung Pfadi-Winterlager/ }).getByText(/^Aktion, \d/)
  ).toBeVisible();
  await expect(page.getByLabel('Text zu Punkt 5.')).toBeFocused();
});

test('others read along live and can take over after asking', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = await protokollVorbereiten(page, 'Leitendenrunde Live');
  await page.getByLabel('Text zu Punkt 2.').fill('Stammestag war super.');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  const readerContext = await browser.newContext({ baseURL });
  const reader = await readerContext.newPage();
  const verbunden = liveVerbindung(reader);
  await reader.goto(url.replace(/&bearbeiten=1$/, ''));
  await verbunden;
  await expect(reader.getByRole('status').filter({ hasText: 'schreibt gerade' })).toContainText(
    'Demo Leitung'
  );
  await expect(reader.getByText('Stammestag war super.')).toBeVisible();

  // Whoever shares their screen instead of the writer can open the same presentation
  const [readerPraesentation] = await Promise.all([
    readerContext.waitForEvent('page'),
    reader.getByRole('button', { name: 'Präsentation', exact: true }).click(),
  ]);
  await expect(
    readerPraesentation
      .getByRole('article', { name: 'Protokoll' })
      .getByText('Stammestag war super.')
  ).toBeVisible();
  await readerPraesentation.close();

  // A change of the writer reaches the reader without reloading
  await page.getByLabel('Text zu Punkt 3.').fill('Pfingstlager planen.');
  await expect(reader.getByText('Pfingstlager planen.')).toBeVisible({ timeout: 10_000 });

  await reader.getByRole('button', { name: 'Bearbeitung übernehmen' }).click();
  const confirm = reader.getByRole('dialog', { name: 'Bearbeitung übernehmen?' });
  await expect(confirm).toContainText('Demo Leitung schreibt gerade');
  await confirm.getByRole('button', { name: 'Übernehmen' }).click();
  await reader.getByText(/^Sitzungsdaten und Teilnehmende bearbeiten/).click();
  await expect(reader.getByRole('heading', { name: 'Kopfdaten' })).toBeVisible();

  // The former writer cannot save any more and is told so
  await page.getByLabel('Text zu Punkt 4.').fill('Nach der Übernahme getippt.');
  await expect(page.getByText(/hat die Bearbeitung übernommen/).first()).toBeVisible();
  await expect(page.getByText(/nicht gespeicherte Fassung/)).toBeVisible();
  await readerContext.close();
});

test('without a connection the changes stay on the device and are saved later', async ({
  page,
}) => {
  await protokollVorbereiten(page, 'Leitendenrunde Offline');
  await page.route('**/api/intern/pflege/protokoll-editor/*', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue()
  );
  await page.getByLabel('Text zu Punkt 4.').fill('Getippt ohne Verbindung.');
  await expect(
    page.getByText(/^Offline – Änderungen sind auf diesem Gerät gesichert/)
  ).toBeVisible();

  await page.unroute('**/api/intern/pflege/protokoll-editor/*');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByLabel('Text zu Punkt 4.')).toHaveValue('Getippt ohne Verbindung.');
});

test('in the iPhone app the presentation window logs in first and shows the saved minutes', async ({
  page,
  context,
}) => {
  // The window opens in Safari there, which does not share the login of the app
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
  });
  await protokollVorbereiten(page, 'Leitendenrunde iPhone');
  const [praesentation, login] = await Promise.all([
    context.waitForEvent('page'),
    context.waitForEvent('request', (request) => request.url().includes('/.auth/login/aad')),
    page.getByRole('button', { name: 'Präsentation', exact: true }).click(),
  ]);
  expect(new URL(login.url()).searchParams.get('post_login_redirect_uri')).toMatch(
    /^\/leitendenbereich\/protokolle\/praesentation\?id=\d+$/
  );
  await expect(praesentation).toHaveURL(/\/leitendenbereich\/protokolle\/praesentation\?id=\d+$/);
  await expect(
    praesentation
      .getByRole('article', { name: 'Protokoll' })
      .getByRole('heading', { name: /Leitendenrunde iPhone am/ })
  ).toBeVisible();
});

test('the presentation opens in a window of its own and follows every change', async ({
  page,
  context,
}) => {
  await protokollVorbereiten(page, 'Leitendenrunde Präsentation');
  const [praesentation] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Präsentation', exact: true }).click(),
  ]);
  await expect(praesentation).toHaveURL(/\/leitendenbereich\/protokolle\/praesentation\?id=\d+$/);
  const ansicht = praesentation.getByRole('article', { name: 'Protokoll' });
  await expect(
    ansicht.getByRole('heading', { name: /Leitendenrunde Präsentation am/ })
  ).toBeVisible();
  // Only the minutes and a bar to leave: no site header, no fields, no editing buttons
  await expect(praesentation.getByRole('textbox')).toHaveCount(0);
  await expect(praesentation.getByRole('link', { name: 'Leitendenbereich' })).toHaveCount(0);
  await expect(praesentation.getByRole('link', { name: 'Zurück' })).toBeVisible();
  await expect(praesentation.getByRole('button')).toHaveCount(3);
  await expect(praesentation.getByRole('button', { name: 'Nächster Punkt' })).toBeVisible();
  await expect(praesentation.getByRole('button', { name: 'Vollbild' })).toBeVisible();

  // Typing in the editor shows up right away, without waiting for the server
  await page.getByLabel('Text zu Punkt 4.').fill('Termin für den Stammestag steht.');
  const sonstiges = praesentation.locator('section', { hasText: '4. Sonstiges' });
  await expect(sonstiges).toContainText('Termin für den Stammestag steht.', { timeout: 2000 });
  await expect(sonstiges).toBeInViewport();

  await page.getByLabel('Titel von Punkt 2.').fill('Rückblick Stammestag');
  await expect(ansicht.getByRole('heading', { name: '2. Rückblick Stammestag' })).toBeVisible({
    timeout: 2000,
  });
});

test('a late answer of the server never replaces newer text from the editor', async ({
  page,
  context,
}) => {
  await protokollVorbereiten(page, 'Leitendenrunde Reihenfolge');
  await page.getByLabel('Text zu Punkt 3.').fill('Alter Stand.');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  // The window loads without a tab token: hold its first answer back until the editor has
  // sent a newer version directly
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route(/\/api\/intern\/protokoll-editor\/\d+$/, async (route) => {
    if (route.request().headers()['x-protokoll-tab']) return route.continue();
    await held;
    await route.continue();
  });

  const [praesentation] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Präsentation', exact: true }).click(),
  ]);
  const planung = praesentation.locator('section', { hasText: '3. Aktionsvorschau' });
  await expect(planung).toContainText('Alter Stand.');
  await page.getByLabel('Text zu Punkt 3.').fill('Neuer Stand, noch nicht gespeichert.');
  await expect(planung).toContainText('Neuer Stand, noch nicht gespeichert.');

  release();
  await praesentation.waitForResponse(/\/api\/intern\/protokoll-editor\/\d+$/);
  await settle(praesentation);
  await expect(planung).toContainText('Neuer Stand, noch nicht gespeichert.');
});

test('the presentation recovers when its first load fails', async ({ page, browser, baseURL }) => {
  const url = await protokollVorbereiten(page, 'Leitendenrunde Wiederholung');
  await page.getByLabel('Text zu Punkt 2.').fill('Steht schon auf dem Server.');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  await page.getByRole('button', { name: 'Nein, Ende leer lassen' }).click();
  await expect(page.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();

  // A reader on another device: no writing tab in its browser, only the server
  const readerContext = await browser.newContext({ baseURL });
  const reader = await readerContext.newPage();
  // The first request and its automatic second try both fail
  let failures = 0;
  await readerContext.route(/\/api\/intern\/protokoll-editor\/\d+$/, async (route) => {
    if (failures >= 2) return route.continue();
    failures++;
    await route.abort();
  });
  await reader.goto(url.replace(/&bearbeiten=1$/, '').replace('/protokoll?', '/praesentation?'));
  await expect(reader.getByRole('alert')).toContainText('erneut versucht');
  await expect(
    reader.getByRole('article', { name: 'Protokoll' }).getByText('Steht schon auf dem Server.')
  ).toBeVisible({ timeout: 10_000 });
  await expect(reader.getByRole('alert')).toHaveCount(0);

  // Opened again: the answer to the first request is late and older than what the live
  // connection brought
  await readerContext.unrouteAll();
  const alt = Promise.withResolvers<void>();
  let anfragen = 0;
  await readerContext.route(/\/api\/intern\/protokoll-editor\/\d+$/, async (route) => {
    if (++anfragen > 1) return route.continue();
    const antwort = await route.fetch();
    await alt.promise;
    await route.fulfill({ response: antwort });
  });
  const verbunden = liveVerbindung(reader);
  await reader.reload();
  await verbunden;
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await editorBereit(page);
  await page.getByLabel('Text zu Punkt 2.').fill('Danach geändert.');
  const artikel = reader.getByRole('article', { name: 'Protokoll' });
  await expect(artikel.getByText('Danach geändert.')).toBeVisible({ timeout: 10_000 });
  const spaet = reader.waitForResponse(/\/api\/intern\/protokoll-editor\/\d+$/);
  alt.resolve();
  await spaet;
  await settle(reader);
  await expect(artikel.getByText('Danach geändert.')).toBeVisible();
  await readerContext.close();
});

test('names are picked from Leitende and Altleitende or typed for guests', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Namen');
  await expect(page.getByRole('list', { name: 'Protokoll' })).toHaveText('Demo Leitung');

  // One person writes the minutes: picking another replaces them
  const protokoll = page.getByRole('combobox', { name: 'Protokoll' });
  await protokoll.fill('anna');
  await expect(protokoll).toHaveAttribute('aria-expanded', 'true');
  const altleitende = page.getByRole('group', { name: 'Altleitende' });
  await expect(altleitende.getByRole('option', { name: 'Anna Altleiterin' })).toBeVisible();
  await protokoll.press('ArrowDown');
  await expect(protokoll).toHaveAttribute('aria-activedescendant', /option-0$/);
  await protokoll.press('Enter');
  await expect(page.getByRole('list', { name: 'Protokoll' })).toHaveText('Anna Altleiterin');

  // Further people present: from the list, or typed by hand
  const weitere = page.getByRole('combobox', { name: 'Weitere Person' });
  await weitere.fill('Ingo');
  await expect(page.getByRole('option', { name: 'Ingo Inaktiv' })).toHaveCount(0);
  await weitere.fill('Otto');
  await page.getByRole('option', { name: 'Otto Ehemalig' }).click();
  await expect(
    page
      .getByRole('group', { name: 'Anwesenheit Otto Ehemalig' })
      .getByRole('button', { name: 'da' })
  ).toHaveAttribute('aria-pressed', 'true');
  await weitere.fill('Gustav Gast');
  await weitere.press('Enter');
  await expect(
    page.getByRole('group', { name: 'Anwesenheit Gustav Gast' }).getByRole('button', { name: 'da' })
  ).toHaveAttribute('aria-pressed', 'true');

  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  await page.getByRole('button', { name: 'Nein, Ende leer lassen' }).click();
  const kopf = page.getByRole('article', { name: 'Protokoll' }).locator('header');
  await expect(kopf).toContainText('Anna Altleiterin');
  await expect(kopf.getByRole('list', { name: 'Anwesend' })).toContainText('Otto Ehemalig');
  await expect(kopf.getByRole('list', { name: 'Anwesend' })).toContainText('Gustav Gast');
});

test('a Termin is added per item like an Aufgabe and shown in the minutes', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Termine');
  const planung = page.getByRole('region', { name: '3. Aktionsvorschau' });
  await planung.getByRole('button', { name: '+ Hinzufügen' }).click();
  await page
    .getByRole('dialog', { name: /hinzufügen/ })
    .getByRole('button', { name: 'Termin', exact: true })
    .click();
  await expect(planung.getByLabel('Termin', { exact: true })).toBeFocused();
  await planung.getByLabel('Termin', { exact: true }).fill('Vortreffen Pfingstlager');
  await planung.getByLabel('Datum', { exact: true }).fill('2026-11-02');
  await planung.getByLabel('Uhrzeit', { exact: true }).fill('18:00');
  await planung.getByLabel('Ort', { exact: true }).fill('Stammesheim');
  const zustaendig = planung.getByRole('combobox', { name: 'Zuständig' });
  await zustaendig.fill('Lea');
  await zustaendig.press('Enter');
  await expect(planung.getByRole('button', { name: 'Lea Leiterin entfernen' })).toBeVisible();
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  await page.reload();
  await expect(planung.getByLabel('Termin', { exact: true })).toHaveValue(
    'Vortreffen Pfingstlager'
  );

  await page.getByRole('button', { name: 'Leseansicht' }).click();
  const vorschau = page.getByRole('dialog', { name: 'Leseansicht' });
  const termine = vorschau.getByRole('table', { name: 'Termine zu Punkt 3.' });
  await expect(termine).toContainText('Vortreffen Pfingstlager');
  await expect(termine).toContainText('Mo., 02.11.2026, 18:00 Uhr');
  await expect(termine).toContainText('Lea Leiterin');
  await expect(vorschau.getByRole('table', { name: 'Alle Termine' })).toContainText(
    'Vortreffen Pfingstlager'
  );
  await vorschau.getByRole('button', { name: /Schließen/ }).click();

  // An item with a Termin has content: deleting it asks first
  await planung.getByRole('button', { name: 'Punkt 3. löschen' }).click();
  await expect(page.getByRole('dialog', { name: /^Punkt 3\. „.+“ löschen\?$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await planung.getByRole('button', { name: 'Termin Vortreffen Pfingstlager entfernen' }).click();
  await expect(planung.getByLabel('Termin', { exact: true })).toHaveCount(0);
});

test('the text understands Markdown and never runs HTML', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Markdown');
  const text = page.getByLabel('Text zu Punkt 2.');
  await text.fill(
    [
      'Mit *kursiv*, ~~alt~~ und `Code`.',
      '',
      '1. eins',
      '2. zwei',
      '',
      '- [x] erledigt',
      '- [ ] offen',
      '',
      '| Was | Wer |',
      '| --- | --- |',
      '| Zelte | Lea |',
      '',
      '> Zitat',
      '',
      'Siehe https://dpsg.de und [böse](javascript:window.__xss=1)',
      '',
      '<img src="x" onerror="window.__xss=1"> <script>window.__xss=1</script>',
    ].join('\n')
  );
  // Enter continues a numbered list
  await page.getByLabel('Text zu Punkt 4.').fill('1. erster');
  await page.getByLabel('Text zu Punkt 4.').press('End');
  await page.getByLabel('Text zu Punkt 4.').press('Enter');
  await expect(page.getByLabel('Text zu Punkt 4.')).toHaveValue('1. erster\n2. ');

  await page.getByRole('button', { name: 'Leseansicht' }).click();
  const punkt = page.getByRole('dialog', { name: 'Leseansicht' }).getByRole('region', {
    name: '2. Aktionsrückblick',
  });
  await expect(punkt.locator('em')).toHaveText('kursiv');
  await expect(punkt.locator('del')).toHaveText('alt');
  await expect(punkt.locator('ol > li')).toHaveText(['eins', 'zwei']);
  await expect(punkt.getByText('Erledigt:')).toHaveCount(1);
  await expect(punkt.getByRole('cell', { name: 'Zelte' })).toBeVisible();
  await expect(punkt.locator('blockquote')).toHaveText('Zitat');
  await expect(punkt.getByRole('link', { name: 'https://dpsg.de' })).toHaveAttribute(
    'href',
    'https://dpsg.de'
  );
  // Unsafe links and HTML stay text and never run
  await expect(punkt.getByRole('link', { name: 'böse' })).toHaveCount(0);
  await expect(punkt).toContainText('<script>window.__xss=1</script>');
  await expect(punkt.locator('img, script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
});

test('the formatting editor writes Markdown that the minutes render the same', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Formatiert');
  const modus = page.getByRole('group', { name: 'Texte schreiben als' });
  await modus.getByRole('button', { name: 'Formatiert' }).click();
  const region = page.getByRole('region', { name: /^2\. / });
  const text = region.locator('.punkt-text');
  const tools = page.getByRole('toolbar', { name: 'Formatierung' });
  await expectNoHorizontalOverflow(page);

  await text.click();
  await page.keyboard.type('Stammestag war ');
  await tools.getByRole('button', { name: 'Fett' }).click();
  await expect(tools.getByRole('button', { name: 'Fett' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('super');
  await tools.getByRole('button', { name: 'Fett' }).click();
  await page.keyboard.type(' und <3, Tag <b>x</b>');
  await page.keyboard.press('Enter');
  await tools.getByRole('button', { name: 'Checkliste' }).click();
  await page.keyboard.type('Fotos sortieren');
  await expect(text.locator('strong')).toHaveText('super');
  await expect(text.getByRole('checkbox')).toHaveCount(1);
  // The box has a touch target of 44 px
  const box = (await text.getByRole('checkbox').locator('..').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();

  // The Markdown field shows what is stored, and the editor reads it back; HTML typed as
  // text stays text, as the minutes show it
  await modus.getByRole('button', { name: 'Mit Kürzeln je Punkt' }).click();
  await expect(page.getByLabel('Text zu Punkt 2.')).toHaveValue(
    'Stammestag war **super** und <3, Tag <b>x</b>\n\n- [ ] Fotos sortieren'
  );
  await modus.getByRole('button', { name: 'Formatiert' }).click();
  await expect(text.locator('strong')).toHaveText('super');
  await expect(text).toContainText('Tag <b>x</b>');
  await expect(text.getByRole('checkbox')).toHaveCount(1);

  await page.getByRole('button', { name: 'Leseansicht' }).click();
  const punkt = page.getByRole('dialog', { name: 'Leseansicht' }).getByRole('region', {
    name: '2. Aktionsrückblick',
  });
  await expect(punkt.locator('strong')).toHaveText('super');
  await expect(punkt).toContainText('und <3, Tag <b>x</b>');
  await expect(punkt.getByText('Offen:')).toHaveCount(1);
});

test('a new item from an Aktion gets the focus while the formatting editor still loads', async ({
  page,
}) => {
  await protokollVorbereiten(page, 'Leitendenrunde Fokus');
  // The editor arrives slowly, as on a phone with a weak connection
  await page.route('**/ProtokollDokument*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page
    .getByRole('group', { name: 'Texte schreiben als' })
    .getByRole('button', { name: 'Formatiert' })
    .click();
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planungskapitel aus einer Aktion' });
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();
  await expect(page.getByRole('textbox', { name: 'Tagesordnung' })).toBeFocused();
  await expect.poll(aktiverPunkt(page)).toMatch(/^5\. Planung Pfadi-Winterlager/);
});

/** The item the cursor of the document is in, by its label. */
function aktiverPunkt(page: Page): () => Promise<string | null> {
  return () =>
    page.evaluate(() => {
      const node = document.getSelection()?.anchorNode;
      const element = node instanceof Element ? node : node?.parentElement;
      return element?.closest('[data-punkt]')?.getAttribute('aria-label') ?? null;
    });
}

test('the loading editor does not take the focus from a field the person chose', async ({
  page,
}) => {
  await protokollVorbereiten(page, 'Leitendenrunde Fokus bleibt');
  await page.route('**/ProtokollDokument*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page
    .getByRole('group', { name: 'Texte schreiben als' })
    .getByRole('button', { name: 'Formatiert' })
    .click();
  await page.getByRole('button', { name: '+ Planungskapitel aus Aktion' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planungskapitel aus einer Aktion' });
  await dialog.getByLabel('Aktion suchen').fill('Winterlager');
  await dialog.getByRole('button', { name: /Pfadi-Winterlager/ }).click();
  // While the editor still loads, the person writes the guests
  const externe = page.getByLabel('Externe (optional)');
  await externe.click();
  await page.keyboard.type('Pfarrer Huber');
  await expect(page.getByRole('textbox', { name: 'Tagesordnung' })).toBeVisible();
  await settle(page);
  await expect(externe).toBeFocused();
  await expect(externe).toHaveValue('Pfarrer Huber');
  await expect(page.getByRole('region', { name: /^5\. Planung Pfadi-Winterlager/ })).toBeVisible();
});

test('a table wider than the screen says to swipe sideways @mobile', async ({ page, isMobile }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Tabelle');
  await page
    .getByRole('group', { name: 'Texte schreiben als' })
    .getByRole('button', { name: 'Formatiert' })
    .click();
  const region = page.getByRole('region', { name: /^2\. / });
  await expect(region).toBeVisible({ timeout: 15000 });
  await region.locator('.punkt-text').click();
  await page
    .getByRole('toolbar', { name: 'Formatierung' })
    .getByRole('button', { name: 'Tabelle' })
    .click();
  const tableTools = page.getByRole('toolbar', { name: 'Tabelle' });
  const hint = page.getByText('Die Tabelle ist breiter als der Bildschirm');
  await expect(tableTools).toBeVisible();
  await expect(hint).toBeHidden();
  for (let column = 0; column < 7; column++) {
    await tableTools.getByRole('button', { name: 'Spalte rechts' }).click();
  }
  // Eight narrow columns overflow a phone, not a desktop window
  if (isMobile) await expect(hint).toBeVisible();
  else await expect(hint).toBeHidden();
  await expectNoHorizontalOverflow(page);
});

test('when the formatting editor cannot be loaded, the Markdown field stays', async ({ page }) => {
  // The person has not chosen Markdown, so the editor is tried (other tests may have chosen it)
  await page.request.post('/api/__mock/einstellungen/reset');
  // The download of the editor fails, e.g. without a connection or after a deploy
  await page.route('**/ProtokollDokument*', (route) => route.abort());
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: 'Neues Protokoll schreiben' }).click();
  await page.getByLabel('Titel').fill('Leitendenrunde Ladefehler');
  await page.getByRole('button', { name: 'Anlegen und schreiben' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Editor konnte nicht geladen werden' }).first()
  ).toBeVisible();
  // Writing goes on in the Markdown field
  await page.getByLabel('Text zu Punkt 2.').fill('Bleibt erhalten');
  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
  await expect(page.getByLabel('Text zu Punkt 2.')).toHaveValue('Bleibt erhalten');
});

test('Altleitende are kept in their own module and offered in the minutes', async ({ page }) => {
  await page.goto('/leitendenbereich/personen');
  await expect(page.getByRole('region', { name: 'Altleitende' })).toContainText('Anna Altleiterin');
  await page.getByRole('button', { name: 'Person hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Person hinzufügen' });
  await dialog.getByLabel('Name').fill('Berta Beispiel');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'Altleitende' })).toContainText('Berta Beispiel');
  await expectNoHorizontalOverflow(page);

  await protokollVorbereiten(page, 'Leitendenrunde Berta');
  const leitung = page.getByRole('combobox', { name: 'Sitzungsleitung' });
  await leitung.fill('Berta');
  await page
    .getByRole('group', { name: 'Altleitende' })
    .getByRole('option', { name: 'Berta Beispiel' })
    .click();
  await expect(page.getByRole('list', { name: 'Sitzungsleitung' })).toContainText('Berta Beispiel');
});

test('the start can stay empty and leaving without an end keeps it empty', async ({ page }) => {
  await page.goto('/leitendenbereich/protokolle');
  await page.getByRole('button', { name: 'Neues Protokoll schreiben' }).click();
  await page.getByLabel('Titel').fill('Leitendenrunde ohne Zeiten');
  const jetzt = page.getByLabel('Sitzungsbeginn auf jetzt setzen');
  await expect(jetzt).toBeChecked();
  await jetzt.uncheck();
  await page.getByRole('button', { name: 'Anlegen und schreiben' }).click();
  await page.getByText(/^Sitzungsdaten und Teilnehmende bearbeiten/).click({ timeout: 15_000 });
  await expect(page.getByLabel('Sitzungsbeginn', { exact: true })).toHaveValue('');

  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  const frage = page.getByRole('dialog', { name: 'Sitzungsende eintragen?' });
  // Closing the question keeps writing
  await frage.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(page.getByLabel('Sitzungsende', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  await frage.getByRole('button', { name: 'Nein, Ende leer lassen' }).click();
  await expect(page.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();
  await expect(
    page.getByRole('article', { name: 'Protokoll' }).locator('header')
  ).not.toContainText('Uhr');
});

test('agenda items are dragged into a new order and between the levels', async ({ page }) => {
  await protokollVorbereiten(page, 'Leitendenrunde Reihenfolge');
  /** Number and title of every item, in the order of the editor. */
  const reihenfolge = (): Promise<string[]> =>
    page
      .locator('[data-punkt-kopf]')
      .evaluateAll((rows) =>
        rows.map(
          (row) =>
            `${row.querySelector('.nummer')?.textContent?.trim()} ${(row.querySelector('input') as HTMLInputElement).value}`
        )
      );
  await expect
    .poll(reihenfolge)
    .toEqual([
      '1. Stufenberichte',
      '1a. Wölflinge',
      '1b. Jungpfadfinder',
      '1c. Pfadfinder',
      '1d. Rover',
      '1e. StaVos',
      '2. Aktionsrückblick',
      '3. Aktionsvorschau',
      '4. Sonstiges',
    ]);

  // A move that is not possible says why
  await page.getByRole('button', { name: /^1\. Stufenberichte verschieben/ }).press('ArrowUp');
  await expect(
    page.getByRole('status').filter({ hasText: '„Stufenberichte“ steht schon ganz oben.' })
  ).toBeVisible();

  // The keyboard on the handle: left makes a sub-item an item, right the other way round
  await page.getByRole('button', { name: /^1e\. StaVos verschieben/ }).press('ArrowLeft');
  await expect(
    page.getByRole('status').filter({ hasText: '„StaVos“ ist jetzt Punkt 2.' })
  ).toBeVisible();
  await page.getByRole('button', { name: /^3\. Aktionsrückblick verschieben/ }).press('ArrowRight');
  await expect(page.getByLabel('Titel von Punkt 2a.')).toHaveValue('Aktionsrückblick');

  // Dragging „Sonstiges“ up and to the right below „Aktionsrückblick“ makes it a sub-item of „StaVos“
  const griff = page.getByRole('button', { name: /^4\. Sonstiges verschieben/ });
  // The positions below are measured without the bar at the bottom of a phone, which would
  // cover the handle; dragging itself scrolls above that bar (data-sticky-bottom)
  await page.addStyleTag({
    content:
      '[data-sticky-bottom] { display: none !important; } html { scroll-padding-bottom: 0 !important; }',
  });
  await griff.scrollIntoViewIfNeeded();
  const start = (await griff.boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 12);
  // While dragging, the items shrink to their title rows
  await expect(page.getByLabel('Text zu Punkt 1a.')).toBeHidden();
  const ziel = (await page.locator('[data-punkt-kopf]').nth(7).boundingBox())!;
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(x + step * 6, y - 12 + ((ziel.y + 4 - y + 12) * step) / 10);
  }
  await expect(page.getByText('als Unterpunkt von 2. StaVos')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByLabel('Text zu Punkt 1a.')).toBeVisible();
  await expect
    .poll(reihenfolge)
    .toEqual([
      '1. Stufenberichte',
      '1a. Wölflinge',
      '1b. Jungpfadfinder',
      '1c. Pfadfinder',
      '1d. Rover',
      '2. StaVos',
      '2a. Aktionsrückblick',
      '2b. Sonstiges',
      '3. Aktionsvorschau',
    ]);

  // A click on the handle without moving changes nothing
  await page.getByRole('button', { name: /^3\. Aktionsvorschau verschieben/ }).click();
  await expect(page.getByLabel('Titel von Punkt 3.')).toHaveValue('Aktionsvorschau');
  await expectNoHorizontalOverflow(page);

  await expect(page.getByText(/^Gespeichert um/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Titel von Punkt 2b.')).toHaveValue('Sonstiges');
});

test('deleting minutes names the protocol and cancellation keeps it @dark', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: info.project.name === 'mobile' ? 'dark' : 'light' });
  const title = `Leitendenrunde Löschfrage ${info.project.name}`;
  await protokollVorbereiten(page, title);
  await page.getByRole('button', { name: 'Protokoll löschen', exact: true }).click();
  const confirmation = page.getByRole('dialog', {
    name: `Protokoll „${title}“ löschen?`,
    exact: true,
  });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(page.getByLabel('Titel', { exact: true })).toHaveValue(title);
  await expectNoHorizontalOverflow(page);
});

test('„Bearbeiten“ before the login check answers keeps the unsaved copy of this device', async ({
  page,
}) => {
  const url = await protokollVorbereiten(page, 'Leitendenrunde Handy');
  await page.getByRole('button', { name: 'Bearbeitung beenden' }).click();
  await page
    .getByRole('dialog', { name: 'Sitzungsende eintragen?' })
    .getByRole('button', { name: 'Ja, Ende auf jetzt setzen' })
    .click();
  await expect(page.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();
  const id = new URL(url).searchParams.get('id');
  const detail = (await (await page.request.get(`/api/intern/protokoll-editor/${id}`)).json()) as {
    date: string;
    inhalt: unknown;
    etag: string;
  };
  await page.addInitScript(
    ([key, draft]) => localStorage.setItem(key, draft),
    [
      `phoenix:protokoll-entwurf:v1:${id}`,
      JSON.stringify({
        title: 'Leitendenrunde vom Handy',
        date: detail.date,
        inhalt: detail.inhalt,
        baseEtag: detail.etag,
        changedAt: '2026-10-21T08:00:00.000Z',
        login: 'leitung@example.test',
      }),
    ]
  );
  // The minutes arrive while the login check still runs
  let answerLogin = (): void => undefined;
  const loginAnswered = new Promise<void>((resolve) => (answerLogin = resolve));
  await page.route('**/.auth/me', async (route) => {
    await loginAnswered;
    await route.continue();
  });

  await page.goto(url);
  const locked = page.waitForResponse((response) => response.url().endsWith('/sperre'));
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  // Without waiting for the login, the editor would now open the saved version and drop the copy
  await locked;
  await settle(page);
  answerLogin();

  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Nicht gespeicherte Änderungen von .* wiederhergestellt/ })
  ).toBeVisible();
  await page.getByText(/^Sitzungsdaten und Teilnehmende bearbeiten/).click();
  await expect(page.getByLabel('Titel', { exact: true })).toHaveValue('Leitendenrunde vom Handy');
});

test('a new Protokoll opened while the list of the last visit is shown gets the date of today', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-21T10:00:00+02:00'));
  await page.goto('/leitendenbereich/protokolle');
  await expect(page.getByRole('link', { name: 'Stavo-Sitzung', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Zurück' }).getByRole('link').click();
  await expect(page).toHaveURL(/\/leitendenbereich\/?$/);

  // The list of the last visit is shown again while it loads; it was loaded on another day
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/intern/protokoll-editor', async (route) => {
    const response = await route.fetch();
    const overview = (await response.json()) as { today: string };
    await held;
    await route.fulfill({ response, json: { ...overview, today: '2026-10-14' } });
  });
  await page.goBack();
  await page.getByRole('button', { name: 'Neues Protokoll schreiben' }).click();
  await expect(page.getByLabel('Datum der Sitzung')).toHaveValue('2026-10-21');
  release();
});
