import { test, expect, expectNoHorizontalOverflow } from './fixtures';
import type { PostfachAnsicht } from '../../api/lib/postfach-model';

test('a Leitende:r reads a mail of the Kontakt-Postfach, hands it on and finds the mails on the start page', async ({
  page,
}) => {
  // Take the mail over first: the projects share the demo server and an earlier run handed it on.
  // The old address of the mailbox (links in older mails) leads on to the module
  await page.goto('/leitendenbereich/email/kontakt');
  await expect(page).toHaveURL(/\/leitendenbereich\/email\?postfach=kontakt$/);
  const inbox = page.getByRole('region', { name: 'Posteingang' });
  const search = inbox.getByRole('searchbox', { name: 'Posteingang durchsuchen' });
  await search.fill('Mia Erika');
  await expect(inbox.getByRole('link', { name: /Schnupperstunde für Mia/ })).toBeVisible();
  await expect(inbox.getByRole('link', { name: /Frage zum Nikolausdienst/ })).toHaveCount(0);
  await inbox.getByRole('button', { name: 'Suche löschen' }).click();
  await expect(search).toBeFocused();
  await page
    .getByRole('region', { name: 'Posteingang' })
    .getByRole('link', { name: /Frage zum Nikolausdienst/ })
    .click();
  const uebernehmen = page.getByRole('button', { name: 'Ich kümmere mich' });
  await expect(page.getByRole('article', { name: 'Frage zum Nikolausdienst' })).toBeVisible();
  if (await uebernehmen.isVisible()) await uebernehmen.click();
  await expect(page.getByText('Du bist zuständig')).toBeVisible();

  await page.goto('/leitendenbereich/');
  const karte = page.getByRole('region', { name: 'E-Mails' });
  await expect(karte.getByRole('link', { name: /Frage zum Nikolausdienst/ })).toContainText(
    'Dir zugewiesen'
  );

  await karte.getByRole('link', { name: /Frage zum Nikolausdienst/ }).click();
  await expect(page).toHaveURL(/\/leitendenbereich\/email\?postfach=kontakt#konversation=/);
  const mail = page.getByRole('article', { name: 'Frage zum Nikolausdienst' });
  await expect(mail.getByText('Du bist zuständig')).toBeVisible();
  // The answer from Outlook is part of the conversation
  await expect(mail.getByText('(aus dem Postfach gesendet)')).toBeVisible();
  await expect(mail.getByRole('link', { name: /In Outlook öffnen/ })).toHaveAttribute(
    'href',
    /^https:\/\/outlook\.office\.com\/mail\/kontakt%40stamm-phoenix\.de\/inbox\/id\//
  );

  await mail.getByRole('button', { name: 'Anderen zuweisen' }).click();
  await mail.getByLabel('Wer soll sich kümmern?').fill('Tom');
  await page.getByRole('option', { name: /Tom Test/ }).click();
  await expect(
    mail.getByText('Tom Test ist jetzt zuständig und hat eine Mail bekommen.')
  ).toBeVisible();
  await expect(mail.getByText('Zuständig: Tom Test')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // The list shows the new person; the filter of own mails no longer has it
  const liste = page.getByRole('region', { name: 'Posteingang' });
  if (!(await liste.isVisible())) await page.getByRole('button', { name: /Zur Liste/ }).click();
  await expect(liste.getByRole('link', { name: /Frage zum Nikolausdienst/ })).toContainText(
    'Tom Test'
  );
  await liste
    .getByRole('group', { name: 'Zuständig' })
    .getByRole('button', { name: /^Ich/ })
    .click();
  await expect(
    liste.getByRole('group', { name: 'Zuständig' }).getByRole('button', { name: /^Ich/ })
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(liste.getByRole('link', { name: /Frage zum Nikolausdienst/ })).toHaveCount(0);
});

test('„Neu laden“ also reads the open conversation again', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    'the reload button sits next to the open mail on desktop'
  );
  await page.goto('/leitendenbereich/email');
  await page
    .getByRole('region', { name: 'Posteingang' })
    .getByRole('link', { name: /Frage zum Nikolausdienst/ })
    .click();
  await expect(page.getByRole('article', { name: 'Frage zum Nikolausdienst' })).toBeVisible();
  const reread = page.waitForRequest((request) =>
    request.url().includes('/api/intern/postfach/kontakt/konversation?id=')
  );
  await page.getByRole('button', { name: 'Neu laden' }).click();
  await reread;
  await expect(page.getByRole('article', { name: 'Frage zum Nikolausdienst' })).toBeVisible();
});

test('a mail marked done is ticked off for everyone and leaves the start page', async ({
  page,
}) => {
  await page.goto('/leitendenbereich/email');
  const liste = page.getByRole('region', { name: 'Posteingang' });
  // Retries on the same demo server find it done already
  await liste.getByRole('group', { name: 'Stand' }).getByRole('button', { name: /^Alle/ }).click();
  await liste.getByRole('link', { name: /Schnupperstunde für Mia/ }).click();
  const mail = page.getByRole('article', { name: 'Schnupperstunde für Mia' });
  const stand = mail.getByRole('group', { name: 'Stand' });
  await expect(stand).toBeVisible();
  if ((await stand.getByRole('button', { name: 'Neu' }).getAttribute('aria-pressed')) !== 'true') {
    await stand.getByRole('button', { name: 'Neu' }).click();
    await expect(mail.getByText('Wieder als neu markiert.')).toBeVisible();
  }
  const uebernehmen = mail.getByRole('button', { name: 'Ich kümmere mich' });
  if (await uebernehmen.isVisible()) {
    await uebernehmen.click();
    await expect(mail.getByText('Du bist jetzt zuständig.')).toBeVisible();
  }

  await page.goto('/leitendenbereich/');
  const karte = page.getByRole('region', { name: 'E-Mails' });
  await expect(karte.getByRole('link', { name: /Schnupperstunde für Mia/ })).toBeVisible();
  await karte.getByRole('link', { name: /Schnupperstunde für Mia/ }).click();

  await mail
    .getByRole('group', { name: 'Stand' })
    .getByRole('button', { name: 'Erledigt' })
    .click();
  await expect(mail.getByText('Erledigt und archiviert.')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  if (await page.getByRole('button', { name: /Zur Liste/ }).isVisible())
    await page.getByRole('button', { name: /Zur Liste/ }).click();
  // Under „Neu“ it is gone, under „Erledigt“ it is ticked off
  await liste.getByRole('group', { name: 'Stand' }).getByRole('button', { name: /^Neu/ }).click();
  await expect(liste.getByRole('link', { name: /Schnupperstunde für Mia/ })).toHaveCount(0);
  await liste
    .getByRole('group', { name: 'Stand' })
    .getByRole('button', { name: /^Erledigt/ })
    .click();
  await expect(liste.getByRole('link', { name: /Schnupperstunde für Mia/ })).toContainText(
    'Erledigt'
  );
  await expect(liste.getByRole('link', { name: /Danke für das Sommerlager/ })).toContainText(
    'Erledigt'
  );

  await page.goto('/leitendenbereich/');
  await expect(
    page.getByRole('region', { name: 'E-Mails' }).or(page.getByTestId('nothing-open')).first()
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Schnupperstunde für Mia/ })).toHaveCount(0);

  // Open again, so the next run starts the same way
  await page.goto('/leitendenbereich/email');
  await liste
    .getByRole('group', { name: 'Stand' })
    .getByRole('button', { name: /^Erledigt/ })
    .click();
  await liste.getByRole('link', { name: /Schnupperstunde für Mia/ }).click();
  await mail.getByRole('group', { name: 'Stand' }).getByRole('button', { name: 'Neu' }).click();
  await expect(mail.getByText('Wieder als neu markiert.')).toBeVisible();
});

test('opening a mail with the keyboard moves the focus to its subject', async ({ page }) => {
  await page.goto('/leitendenbereich/email');
  const link = page
    .getByRole('region', { name: 'Posteingang' })
    .getByRole('link', { name: /Frage zum Nikolausdienst/ });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Frage zum Nikolausdienst' })).toBeFocused();
});

test('marking done after a newer message arrived says so and saves nothing', async ({ page }) => {
  await page.goto('/leitendenbereich/email');
  const liste = page.getByRole('region', { name: 'Posteingang' });
  await liste.getByRole('group', { name: 'Stand' }).getByRole('button', { name: /^Alle/ }).click();
  await liste.getByRole('link', { name: /Frage zum Nikolausdienst/ }).click();
  const mail = page.getByRole('article', { name: 'Frage zum Nikolausdienst' });
  const stand = mail.getByRole('group', { name: 'Stand' });
  await expect(stand).toBeVisible();
  if ((await stand.getByRole('button', { name: 'Neu' }).getAttribute('aria-pressed')) !== 'true') {
    await stand.getByRole('button', { name: 'Neu' }).click();
    await expect(mail.getByText('Wieder als neu markiert.')).toBeVisible();
  }
  // As if the page still showed an older state of the conversation
  await page.route('**/api/intern/postfach/kontakt/status', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    await route.continue({
      postData: JSON.stringify({ ...body, bis: '2020-01-01T00:00:00.000Z' }),
    });
  });
  await stand.getByRole('button', { name: 'Erledigt' }).click();
  await expect(mail.getByText(/ist eine neue Nachricht gekommen/)).toBeVisible();
  await expect(stand.getByRole('button', { name: 'Neu' })).toHaveAttribute('aria-pressed', 'true');
});

test('a full inbox says that older mails are in Outlook instead of claiming all is done', async ({
  page,
}) => {
  await page.route(/\/api\/intern\/postfach\/kontakt$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { ...body, begrenzt: true, konversationen: body.konversationen.slice(0, 1) },
    });
  });
  await page.goto('/leitendenbereich/email');
  const liste = page.getByRole('region', { name: 'Posteingang' });
  await expect(liste.getByText('Hier stehen die neuesten 100 E-Mails.')).toBeVisible();
  await expect(liste.getByRole('link', { name: /Ältere in Outlook ansehen/ })).toHaveAttribute(
    'href',
    /^https:\/\/outlook\.office\.com\/mail\/kontakt%40stamm-phoenix\.de\//
  );
  await liste
    .getByRole('group', { name: 'Stand' })
    .getByRole('button', { name: /^Erledigt/ })
    .click();
  await expect(
    liste.getByText(
      'Unter den neuesten 100 E-Mails passt keine zu den Filtern. Ältere siehst du in Outlook.'
    )
  ).toBeVisible();
  // One step back to everything
  await liste.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(
    liste.getByRole('group', { name: 'Stand' }).getByRole('button', { name: /^Alle/ })
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(liste.getByRole('button', { name: 'Filter zurücksetzen' })).toHaveCount(0);
});

test('a mailbox that failed on the start page offers a retry or names whom to tell', async ({
  page,
}) => {
  let gesperrt = false;
  await page.route(/\/api\/intern\/postfach$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: {
        ...body,
        fuerMich: [],
        postfaecher: body.postfaecher.map((postfach: Record<string, unknown>, index: number) =>
          index === 0 ? { ...postfach, fehler: true, gesperrt } : postfach
        ),
      },
    });
  });
  await page.goto('/leitendenbereich/');
  const karte = page.getByRole('region', { name: 'E-Mails' });
  await expect(karte.getByText('Kontakt-Postfach konnte nicht geladen werden.')).toBeVisible();
  await expect(karte.getByRole('link', { name: 'Zum Postfach' }).first()).toHaveAttribute(
    'href',
    '/leitendenbereich/email?postfach=kontakt'
  );
  gesperrt = true;
  await karte.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(
    karte.getByText(/Die Website darf das Kontakt-Postfach gerade nicht lesen/)
  ).toBeVisible();
  await expect(karte.getByRole('link', { name: 'admin@stamm-phoenix.de' })).toBeVisible();
});

test('a long attachment name wraps on a phone instead of being cut off', async ({ page }) => {
  const lang = 'RechnungSommerlager2026TeilnehmerlisteUndZeltplatzkostenMitAnlagen.pdf';
  await page.route('**/api/intern/postfach/kontakt/konversation?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const nachricht of body.nachrichten)
      for (const anhang of nachricht.anhaenge) anhang.name = lang;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/leitendenbereich/email');
  const liste = page.getByRole('region', { name: 'Posteingang' });
  await liste.getByRole('group', { name: 'Stand' }).getByRole('button', { name: /^Alle/ }).click();
  await liste.getByRole('link', { name: /Rechnung Zeltplatz Sommerlager/ }).click();
  const links = page.getByRole('list', { name: 'Anhänge' }).getByRole('link');
  await expect(links.first()).toContainText(lang);
  for (const link of await links.all()) {
    const [box, liste] = await Promise.all([
      link.boundingBox(),
      page.getByRole('list', { name: 'Anhänge' }).boundingBox(),
    ]);
    expect(box!.x + box!.width).toBeLessThanOrEqual(liste!.x + liste!.width + 1);
  }
});

test('mailbox scrolling and list navigation across screen sizes', async ({ page }, testInfo) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
    { width: 1180, height: 820 },
    { width: 1280, height: 600 },
    { width: 1536, height: 960 },
  ]) {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.unroute('**/api/intern/postfach/kontakt');
    await page.route('**/api/intern/postfach/kontakt', async (route) => {
      const response = await route.fetch();
      const data: PostfachAnsicht = await response.json();
      const original = data.konversationen.find(
        (mail) => mail.betreff === 'Frage zum Nikolausdienst'
      );
      if (!original) throw new Error('Demo mail missing');
      data.konversationen = Array.from({ length: 93 }, (_, index) => ({
        ...original,
        id: index === 0 ? original.id : `layout-${index}`,
        betreff: index === 0 ? original.betreff : `Testnachricht ${index}`,
      }));
      await route.fulfill({ response, json: data });
    });
    await page.goto('/leitendenbereich/email/kontakt');
    const inbox = page.getByRole('region', { name: 'Posteingang' });
    const mail = inbox.getByRole('link', { name: /Frage zum Nikolausdienst/ });
    await expect(mail).toBeVisible();
    await expect(inbox.getByRole('link')).toHaveCount(93);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`posteingang-${viewport.width}.png`) });
    // Side by side the list scrolls on its own; one after the other it scrolls with the page
    const nebeneinander = viewport.width >= 1280;
    const niedrig = viewport.height < 688;
    const listenEnde = await page.getByTestId('postfach-liste').evaluate((element) => {
      const rahmen = element.parentElement!;
      const rollt =
        getComputedStyle(rahmen).overflowY === 'auto' && rahmen.scrollHeight > rahmen.clientHeight;
      return rollt ? rahmen.getBoundingClientRect().bottom : null;
    });
    if (niedrig) {
      // Too low for the columns: the list keeps a usable height, its end hands on to the page
      const rahmen = page.getByTestId('postfach-liste').locator('..');
      expect((await rahmen.boundingBox())!.height).toBeGreaterThan(200);
      await rahmen.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await rahmen.hover({ position: { x: 100, y: 20 } });
      await page.mouse.wheel(0, 2000);
      await expect(page.locator('footer')).toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, 0));
    } else if (nebeneinander) {
      expect(listenEnde).not.toBeNull();
      expect(listenEnde!).toBeLessThanOrEqual(viewport.height);
      expect(listenEnde!).toBeGreaterThan(viewport.height - 40);
    } else {
      expect(listenEnde).toBeNull();
    }
    await mail.click();
    await expect(page.getByRole('article', { name: 'Frage zum Nikolausdienst' })).toBeVisible();
    if (!nebeneinander) {
      await expect(inbox).toBeHidden();
      await page.getByRole('button', { name: /Zur Liste/ }).click();
      await expect(inbox).toBeVisible();
    } else {
      // At the end of the list the filters and the open mail are still in view
      await inbox.getByRole('link').last().scrollIntoViewIfNeeded();
      await expect(inbox.getByRole('link').last()).toBeInViewport();
      await expect(inbox.getByRole('group', { name: 'Stand' })).toBeInViewport();
      await expect(
        page.getByRole('heading', { name: 'Frage zum Nikolausdienst' })
      ).toBeInViewport();
      if (!niedrig) expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const gap = await page
      .locator('footer')
      .evaluate(
        (footer) =>
          document.documentElement.scrollHeight -
          (footer.getBoundingClientRect().bottom + window.scrollY)
      );
    expect(gap).toBeLessThan(100);
  }
});
