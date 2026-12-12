import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readReiseToken,
  validateReiseAnfrage,
  validateReiseGastAktion,
  validateReiseGastLinkAenderung,
} from '../lib/validation/reisetagebuch-gaeste';
import { ValidationError } from '../lib/validation/errors';
import { anfrageMailContent, gastLinkMailContent } from '../lib/reisetagebuch-mails';

function fields(run: () => unknown): Record<string, string> {
  try {
    run();
  } catch (error: unknown) {
    assert.ok(error instanceof ValidationError);
    return error.fields;
  }
  assert.fail('expected a ValidationError');
}

const TOKEN = 'a'.repeat(43);

test('secrets of links are read only in their exact form', () => {
  assert.equal(readReiseToken({ link: TOKEN }, 'link'), TOKEN);
  assert.equal(readReiseToken({ link: `${TOKEN}=` }, 'link'), undefined);
  assert.equal(readReiseToken({ link: 'kurz' }, 'link'), undefined);
  assert.equal(readReiseToken(null, 'link'), undefined);
});

test('a request needs a name and a valid address, the address in lower case', () => {
  assert.deepEqual(validateReiseAnfrage({ name: ' Oma  Erika ', email: ' Erika@Example.TEST ' }), {
    name: 'Oma Erika',
    email: 'erika@example.test',
  });
  const fehler = fields(() => validateReiseAnfrage({ name: '', email: 'x' }));
  assert.equal(fehler.name, 'Bitte deinen Namen angeben.');
  assert.equal(fehler.email, 'Bitte gib eine gültige E-Mail-Adresse ein.');
});

test('changes of the guest link and actions on guests are checked', () => {
  assert.deepEqual(validateReiseGastLinkAenderung({ link: 'neu' }), { link: 'neu' });
  assert.deepEqual(validateReiseGastLinkAenderung({ autoFreigabe: true }), { autoFreigabe: true });
  assert.ok(fields(() => validateReiseGastLinkAenderung({ link: 'alt' })).link);
  assert.equal(validateReiseGastAktion({ aktion: 'erneut-senden' }), 'erneut-senden');
  assert.ok(fields(() => validateReiseGastAktion({ aktion: 'loeschen' })).aktion);
});

test('the mails carry the personal link and escape what people typed', () => {
  const link = gastLinkMailContent({
    name: 'Oma <Erika>',
    titel: 'Schweden & Norwegen',
    token: TOKEN,
    siteUrl: 'https://example.test',
  });
  assert.equal(link.subject, 'Reisetagebuch: Schweden & Norwegen');
  assert.ok(link.html.includes(`https://example.test/reisetagebuch#t=${TOKEN}`));
  assert.ok(link.html.includes('Oma'));
  assert.ok(!link.html.includes('<Erika>'));
  const anfrage = anfrageMailContent({
    tagebuchId: 7,
    titel: 'Schweden',
    name: 'Opa',
    email: 'opa@example.test',
    siteUrl: 'https://example.test',
  });
  assert.ok(
    anfrage.html.includes('https://example.test/leitendenbereich/reisetagebuch/tagebuch?id=7')
  );
});
