import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import { fuerText, packliste } from '../../modules/generated/web/src/lib/essensplanungPackliste';
import { essensplanungRequest } from '../../connection/api';
import type { Action, Section } from '../model';
import { stringValue } from './fields';

const base = '/api/essensplanung/planung/packliste';

function packedAction(gepackt: boolean, save: () => Promise<unknown>): Action {
  return {
    label: gepackt ? 'Wieder offen markieren' : 'Als gepackt markieren',
    async run() {
      await save();
      return gepackt ? 'Wieder offen.' : 'Als gepackt markiert.';
    },
  };
}

export function packingSection(view: PlanungAnsicht, token: string): Section {
  const editable = view.zugang !== 'lesen' && !view.wartung;
  return {
    title: 'Packliste',
    empty: 'Auf der Packliste steht noch nichts.',
    rows: packliste(view).map((item) => {
      const row = {
        title: item.name,
        subtitle: fuerText(item) || undefined,
        detail: item.gepackt ? 'Gepackt' : 'Offen',
      };
      if (item.personen.length) {
        return {
          ...row,
          open: () => currentPeople(token, item.key),
        };
      }
      const entry = item.eintrag;
      const actions = editable
        ? [
            packedAction(item.gepackt, async () => {
              if (item.werkzeug !== null) {
                return essensplanungRequest(`${base}/werkzeug`, token, {
                  method: 'PUT',
                  body: {
                    werkzeug: item.werkzeug,
                    etag: entry?.etag ?? null,
                    gepackt: !item.gepackt,
                  },
                });
              }
              if (!entry) throw new Error('Diesen Eintrag gibt es nicht mehr.');
              return essensplanungRequest(`${base}/${entry.id}`, token, {
                method: 'PATCH',
                body: { etag: entry.etag, gepackt: !item.gepackt },
              });
            }),
          ]
        : undefined;
      return { ...row, actions };
    }),
    actions: editable
      ? [
          {
            label: 'Packliste ergänzen',
            fields: [{ key: 'name', label: 'Was wird eingepackt?', required: true }],
            async run(values) {
              await essensplanungRequest(base, token, {
                method: 'POST',
                body: { name: stringValue(values.name, 100, 'Name', true) },
              });
              return 'Eintrag ergänzt.';
            },
          },
        ]
      : [],
  };
}

async function currentPeople(token: string, key: string): Promise<Section> {
  const view = await essensplanungRequest<PlanungAnsicht>('/api/essensplanung/planung', token);
  return packingPeople(view, token, key);
}

function packingPeople(view: PlanungAnsicht, token: string, key: string): Section {
  const item = packliste(view).find((row) => row.key === key);
  if (!item) throw new Error('Diesen Eintrag gibt es nicht mehr.');
  const editable = view.zugang !== 'lesen' && !view.wartung;
  return {
    reload: () => currentPeople(token, key),
    title: item.name,
    empty: 'Niemand eingeteilt.',
    rows: item.personen.map((person) => ({
      title: person.name,
      detail: person.gepackt ? 'Gepackt' : 'Offen',
      actions: editable
        ? [
            packedAction(person.gepackt, () =>
              essensplanungRequest(`${base}/zuteilung/${person.id}`, token, {
                method: 'PATCH',
                body: { etag: person.etag, gepackt: !person.gepackt },
              })
            ),
          ]
        : undefined,
    })),
  };
}
