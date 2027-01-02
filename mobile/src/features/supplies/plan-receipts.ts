import type { PlanungBeleg } from 'api/lib/essen-belege-model';
import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import type { Action, Section } from '../model';
import { dateValue, day, decimal, stringValue, yesNo } from './fields';
import { canEdit, planItemForm, removePlanItem } from './plan-access';

function receiptForm(view: PlanungAnsicht, token: string, receipt?: PlanungBeleg): Action {
  const people = view.mitglieder.filter(
    ({ entzogen, id }) => !entzogen || receipt?.bezahltVonId === id
  );
  return planItemForm(
    token,
    'belege',
    receipt ? 'Beleg bearbeiten' : 'Beleg erfassen',
    [
      { key: 'datum', label: 'Datum (JJJJ-MM-TT)', required: true, initial: receipt?.datum },
      {
        key: 'betrag',
        label: 'Betrag in Euro',
        required: true,
        initial: receipt ? (receipt.betragCent / 100).toFixed(2) : undefined,
      },
      { key: 'haendler', label: 'Händler', initial: receipt?.haendler },
      {
        key: 'mitglied',
        label: 'Bezahlt von',
        initial: (receipt ? receipt.bezahltVonId : view.ichId)?.toString(),
        choices: [
          { label: 'Andere Person', value: '' },
          ...people.map(({ id, name }) => ({ label: name, value: String(id) })),
        ],
      },
      { key: 'name', label: 'Name einer anderen Person', initial: receipt?.bezahltVonText },
      { key: 'notiz', label: 'Notiz', initial: receipt?.notiz, multiline: true },
      {
        key: 'erstattet',
        label: 'Erstattet',
        initial: receipt?.erstattet ? 'yes' : 'no',
        choices: yesNo,
      },
    ],
    (values) => {
      const bezahltVonId = values.mitglied ? Number(values.mitglied) : null;
      const bezahltVonText = stringValue(values.name, 100, 'Name', bezahltVonId === null);
      if (bezahltVonId !== null && bezahltVonText)
        throw new Error('Bitte ein Mitglied auswählen oder einen Namen eingeben.');
      return {
        datum: dateValue(values.datum, 'Datum'),
        betragCent: Math.round(decimal(values.betrag, 0.01, 10_000, 2, 'Betrag') * 100),
        haendler: stringValue(values.haendler, 100, 'Händler'),
        notiz: stringValue(values.notiz, 500, 'Notiz'),
        bezahltVonId,
        bezahltVonText,
        erstattet: values.erstattet === 'yes',
      };
    },
    receipt
  );
}

export function receiptSection(view: PlanungAnsicht, token: string): Section {
  return {
    title: 'Belege',
    empty: 'Noch keine Belege erfasst.',
    actions: canEdit(view) ? [receiptForm(view, token)] : [],
    rows: view.belege.map((receipt) => ({
      title: receipt.haendler || 'Beleg',
      subtitle: [
        day(receipt.datum),
        receipt.bezahltVon,
        receipt.erstattet ? 'Erstattet' : 'Offen',
        receipt.notiz,
      ]
        .filter(Boolean)
        .join(' · '),
      detail: (receipt.betragCent / 100).toLocaleString('de-DE', {
        style: 'currency',
        currency: 'EUR',
      }),
      actions: canEdit(view)
        ? [
            receiptForm(view, token, receipt),
            removePlanItem(
              token,
              `belege/${receipt.id}`,
              receipt.etag,
              'Beleg löschen',
              `Beleg „${receipt.haendler || day(receipt.datum)}“ löschen?`,
              'Beleg gelöscht.'
            ),
          ]
        : [],
    })),
  };
}
