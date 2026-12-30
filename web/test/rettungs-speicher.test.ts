import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { emptySession } from '../../api/lib/abrechnung-session';
import { neueAblage, stelleEingabenWiederHer } from '../src/lib/abrechnungEingaben';
import {
  findRescue,
  forgetRescue,
  rescueValues,
  rescuedDialog,
} from '../src/lib/geretteteEingaben';
import { rescueNoticeOnPage, readRescueValue } from '../src/lib/rettungsSpeicher';
import { LEGACY_RESCUE_KEY, RESCUE_KEY } from '../src/lib/staffStorageKeys';
import { installDom, reset, signIn, storage, visit } from './fixtures/rettungDom';

const PATH = '/leitendenbereich/abrechnung/evt_Sola26';
const EVENT = 'evt_Sola26';
const RECORD = 'abrechnung:user-1:evt_Sola26';

let removeDom: () => void = () => {};
before(() => (removeDom = installDom()));
after(() => removeDom());
beforeEach(() => reset(PATH));

function save(record: string, value: string): boolean {
  return rescueValues(record, value, '', [{ key: 'Text#0', kind: 'value', value }]);
}

function legacy(
  key: string,
  record: string,
  value: string,
  user?: string,
  savedAt = Date.now()
): void {
  storage.setItem(
    key,
    JSON.stringify({
      owner: user ? JSON.stringify(['aad', user]) : undefined,
      savedAt,
      path: PATH,
      record,
      opening: '',
      dialog: 'Alte Eingaben',
      fields: [{ key: 'Abrechnung#custom', kind: 'custom', value }],
    })
  );
}

function ledger() {
  const session = emptySession();
  return {
    sessions: { [EVENT]: session },
    ablage: { [EVENT]: { ...neueAblage(), loaded: true, etag: 'v1' } },
    storedJson: { [EVENT]: JSON.stringify(session) },
    openDrafts: {},
    zeitplanZeilen: {},
    zeitplanFreitext: {},
  };
}

test('saving and discarding isolate accounts, forms and pages in the same tab', () => {
  save('form:1', 'A, erster Entwurf');
  save('form:2', 'A, zweiter Entwurf');
  visit(PATH, '?andere-ansicht=1');
  save('form:1', 'A, andere Seite');
  visit(PATH);
  signIn('user-2');
  save('form:1', 'B, erster Entwurf');
  assert.equal(findRescue('form:2', null, Date.now()), null);
  signIn('user-1');
  assert.equal(findRescue('form:1', null, Date.now())?.[0].value, 'A, erster Entwurf');
  forgetRescue('form:1');
  assert.equal(rescuedDialog(Date.now()), 'A, zweiter Entwurf');
  visit(PATH, '?andere-ansicht=1');
  assert.equal(rescuedDialog(Date.now()), 'A, andere Seite');
  visit(PATH);
  signIn('user-2');
  assert.equal(rescuedDialog(Date.now()), 'B, erster Entwurf');
});

test('a foreign v2 draft survives and does not block consumption of a verified v1 accounting draft', () => {
  legacy(RESCUE_KEY, RECORD, 'Fremder Inhalt', 'user-2');
  legacy(
    LEGACY_RESCUE_KEY,
    RECORD,
    JSON.stringify({ session: emptySession(), etag: 'v1', freitext: 'Eigene Abrechnung' })
  );
  storage.failing = true;
  const reg = ledger();
  assert.equal(stelleEingabenWiederHer(reg, EVENT, 'user-1'), true);
  assert.deepEqual(reg.zeitplanFreitext, { [EVENT]: 'Eigene Abrechnung' });
  assert.equal(storage.getItem(LEGACY_RESCUE_KEY), null);
  assert.equal(rescuedDialog(Date.now()), null);
  signIn('user-2');
  assert.equal(findRescue(RECORD, null, Date.now())?.[0].value, 'Fremder Inhalt');
});

test('a failed restore keeps the source; a newer accounting draft wins once', () => {
  legacy(LEGACY_RESCUE_KEY, RECORD, '{kaputt', undefined, Date.now() - 1000);
  assert.equal(stelleEingabenWiederHer(ledger(), EVENT, 'user-1'), false);
  assert.ok(storage.getItem(LEGACY_RESCUE_KEY));
  rescueValues(RECORD, 'Neuer Entwurf', 'v1', [
    {
      key: 'Abrechnung#custom',
      kind: 'custom',
      value: JSON.stringify({ session: emptySession(), etag: 'v1', freitext: 'Neuer Text' }),
    },
  ]);
  const reg = ledger();
  assert.equal(stelleEingabenWiederHer(reg, EVENT, 'user-1'), true);
  assert.deepEqual(reg.zeitplanFreitext, { [EVENT]: 'Neuer Text' });
  assert.equal(stelleEingabenWiederHer(reg, EVENT, 'user-1'), false);
  assert.equal(storage.length, 0);
});

test('a confirmation remains bound to the displayed draft across navigation', () => {
  save('form:1', 'A');
  const notice = rescueNoticeOnPage(Date.now());
  assert.equal(notice?.dialog, 'A');
  visit(PATH, '?seite=b');
  save('form:1', 'B');
  assert.equal(rescueNoticeOnPage(Date.now())?.dialog, 'B');
  notice?.dismiss();
  assert.equal(rescuedDialog(Date.now()), 'B');
  visit(PATH);
  assert.equal(rescuedDialog(Date.now()), null);
});

test('a confirmation leaves newer edits and drafts of a different account alone', () => {
  save('form:1', 'Alt');
  const notice = rescueNoticeOnPage(Date.now());
  save('form:1', 'Neu');
  notice?.dismiss();
  assert.equal(rescuedDialog(Date.now()), 'Neu');
  const updated = rescueNoticeOnPage(Date.now());
  signIn('user-2');
  updated?.dismiss();
  signIn('user-1');
  assert.equal(rescuedDialog(Date.now()), 'Neu');
});

test('a newer unreadable accounting copy does not prevent recovery', () => {
  legacy(
    LEGACY_RESCUE_KEY,
    RECORD,
    JSON.stringify({ session: emptySession(), etag: 'v1', freitext: 'Älter' }),
    undefined,
    Date.now() - 1000
  );
  legacy(RESCUE_KEY, RECORD, '{kaputt', 'user-1');
  const reg = ledger();
  assert.equal(stelleEingabenWiederHer(reg, EVENT, 'user-1'), true);
  assert.deepEqual(reg.zeitplanFreitext, { [EVENT]: 'Älter' });
  assert.equal(storage.getItem(LEGACY_RESCUE_KEY), null);
  assert.ok(storage.getItem(RESCUE_KEY));
});

test('a stored form value only disappears after validation and consumption', () => {
  const record = 'form:1';
  legacy(RESCUE_KEY, record, '"Wert"', 'user-1', Date.now() - 1000);
  rescueValues(record, 'Neu', '', [{ key: 'Abrechnung#custom', kind: 'custom', value: '42' }]);
  const kept = readRescueValue(record, '', Date.now(), 'Abrechnung#custom', (raw) => {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'string' ? value : null;
  });
  assert.equal(kept?.value, 'Wert');
  assert.equal(storage.length, 2);
  kept?.consume();
  assert.equal(storage.getItem(RESCUE_KEY), null);
  assert.equal(storage.length, 1);
});
