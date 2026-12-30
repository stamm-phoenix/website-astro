import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { keepDialogInput, openedDialog } from '../src/lib/dialogRettung';
import {
  fahrtenMailBody,
  fahrtenMailRescueKey,
  mailFahrer,
  mailRecipientRescueField,
  rescuedMailRecipients,
} from '../src/lib/fahrtenMail';
import { planFahrt } from '../src/lib/fahrtenPlan';
import type { FahrtPerson } from '../src/lib/fahrtenPlan';
import { form, installDom, reset, signIn, textarea } from './fixtures/rettungDom';

let removeDom: () => void = () => {};
before(() => (removeDom = installDom()));
after(() => removeDom());
beforeEach(() => reset('/leitendenbereich/anmeldungen/fahrten'));

function driver(id: string): FahrtPerson {
  return {
    id,
    name: id,
    nachname: id,
    gruppe: 'Leitende / Ehemalige / Externe',
    plaetze: { hin: 1, rueck: 1 },
    hatEmail: true,
  };
}

test('reopening after login keeps the failed recipients in both directions', () => {
  const opening = openedDialog(fahrtenMailRescueKey('lager'), 'Fahrende informieren', '', []);
  const field = mailRecipientRescueField(
    () => ['fehlgeschlagen'],
    () => {}
  );
  assert.equal(
    keepDialogInput(form(textarea('Nachricht', 'Treffpunkt 9 Uhr')), opening, [], [], [field], []),
    true
  );

  signIn('andere-person');
  assert.equal(rescuedMailRecipients('lager', Date.now()), undefined);
  signIn('user-1');
  const failed = rescuedMailRecipients('lager', Date.now());
  assert.deepEqual(failed, ['fehlgeschlagen']);
  assert.equal(rescuedMailRecipients('andere-aktion', Date.now()), undefined);

  const drivers = ['gesendet', 'fehlgeschlagen', 'neu'].map(driver);
  const plans = { hin: planFahrt(drivers, 'hin'), rueck: planFahrt(drivers, 'rueck') };
  assert.deepEqual(
    mailFahrer(plans)
      .map(({ person }) => person.id)
      .sort(),
    ['fehlgeschlagen', 'gesendet', 'neu']
  );
  assert.deepEqual(fahrtenMailBody(plans, 'Treffpunkt 9 Uhr', new Set(failed)), {
    fahrten: {
      hin: [{ fahrer: 'fehlgeschlagen', mitfahrende: [] }],
      rueck: [{ fahrer: 'fehlgeschlagen', mitfahrende: [] }],
    },
    nachricht: 'Treffpunkt 9 Uhr',
  });
});

test('missing retry data in a kept message cannot expand its recipients', () => {
  const opening = openedDialog(fahrtenMailRescueKey('lager'), 'Fahrende informieren', '', []);
  assert.equal(
    keepDialogInput(form(textarea('Nachricht', 'Treffpunkt 9 Uhr')), opening, [], [], [], []),
    true
  );
  assert.deepEqual(rescuedMailRecipients('lager', Date.now()), []);
});
