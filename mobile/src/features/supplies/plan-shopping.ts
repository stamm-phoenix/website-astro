import type { EssenKatalog } from 'api/lib/essen-gerichte-model';
import type { Geschaeft, PostenArt, ZusatzPosten } from 'api/lib/essen-einkauf-model';
import type { Einkauf } from 'api/lib/essen-einkaeufe-model';
import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import { essensplanungRequest } from '../../connection/api';
import type { Action, Section } from '../model';
import { dateValue, day, decimal, stringValue, yesNo } from './fields';
import { canEdit, planItemForm, planPath, removePlanItem, subpage } from './plan-access';

function shopForm(token: string, shop?: Geschaeft): Action {
  return planItemForm(
    token,
    'geschaefte',
    shop ? 'Geschäft umbenennen' : 'Geschäft anlegen',
    [{ key: 'name', label: 'Name', initial: shop?.name, required: true }],
    (values) => ({ name: stringValue(values.name, 80, 'Name', true) }),
    shop
  );
}

function tripForm(token: string, view: PlanungAnsicht, trip?: Einkauf): Action {
  return planItemForm(
    token,
    'einkaeufe',
    trip ? 'Einkauf bearbeiten' : 'Einkauf anlegen',
    [
      { key: 'name', label: 'Name', initial: trip?.name, required: true },
      { key: 'datum', label: 'Datum (JJJJ-MM-TT)', initial: trip?.datum ?? undefined },
      {
        key: 'geschaeftId',
        label: 'Geschäft',
        initial: trip?.geschaeftId?.toString(),
        choices: [
          { value: '', label: 'Beliebiges Geschäft' },
          ...view.geschaefte.map(({ id, name }) => ({ label: name, value: String(id) })),
        ],
      },
      {
        key: 'bisMahlzeitId',
        label: 'Bedarf bis einschließlich Mahlzeit',
        initial: trip?.bisMahlzeitId?.toString(),
        choices: [
          { value: '', label: 'Bis zum Ende' },
          ...view.tage.flatMap((tag) =>
            tag.mahlzeiten.map((meal) => ({
              label: `${day(tag.datum)} · ${meal.name}`,
              value: String(meal.id),
            }))
          ),
        ],
      },
      ...(trip
        ? [
            {
              key: 'abgeschlossen',
              label: 'Abgeschlossen',
              initial: trip.abgeschlossen ? 'yes' : 'no',
              choices: yesNo,
            },
          ]
        : []),
    ],
    (values) => ({
      name: stringValue(values.name, 80, 'Name', true),
      datum: values.datum?.trim() ? dateValue(values.datum, 'Datum') : null,
      geschaeftId: values.geschaeftId ? Number(values.geschaeftId) : null,
      bisMahlzeitId: values.bisMahlzeitId ? Number(values.bisMahlzeitId) : null,
      abgeschlossen: values.abgeschlossen === 'yes',
    }),
    trip
  );
}

function itemForm(
  token: string,
  view: PlanungAnsicht,
  catalog: EssenKatalog,
  kind: PostenArt,
  item?: ZusatzPosten
): Action {
  const localIds = new Set(view.zutaten.map(({ zutatId }) => zutatId));
  const options = [
    ...view.zutaten.map(({ id, name }) => ({ value: `plan:${id}`, label: name })),
    ...catalog.zutaten
      .filter(({ id }) => !localIds.has(id))
      .map(({ id, name }) => ({ value: `central:${id}`, label: name })),
  ].sort((a, b) => a.label.localeCompare(b.label, 'de'));
  return planItemForm(
    token,
    kind,
    item ? 'Posten bearbeiten' : 'Posten hinzufügen',
    [
      {
        key: 'zutat',
        label: 'Zutat',
        initial: item ? `plan:${item.planungZutatId}` : undefined,
        required: kind === 'bestand',
        choices:
          kind === 'bestand' ? options : [{ label: 'Eigener Posten', value: '' }, ...options],
      },
      ...(kind === 'zusatzbedarf' ? [{ key: 'name', label: 'Name eines eigenen Postens' }] : []),
      {
        key: 'menge',
        label: 'Menge',
        initial: item?.menge?.toString(),
        required: kind === 'bestand',
      },
      {
        key: 'einheit',
        label: 'Einheit',
        initial: item?.einheit ?? undefined,
        required: kind === 'bestand',
      },
      { key: 'hinweis', label: 'Hinweis', initial: item?.hinweis },
    ],
    (values) => {
      const option = options.find(({ value }) => value === values.zutat);
      const name = kind === 'zusatzbedarf' ? stringValue(values.name, 150, 'Name') : '';
      if (option && name)
        throw new Error('Bitte eine Zutat auswählen oder einen eigenen Namen eingeben.');
      if (!option && !name) throw new Error('Bitte eine Zutat auswählen.');
      const [source, id] = option?.value.split(':') ?? [];
      const menge =
        kind === 'bestand' || values.menge?.trim()
          ? decimal(values.menge, 0.001, 1_000_000, 3, 'Menge')
          : null;
      return {
        ...(source === 'plan'
          ? { planungZutatId: Number(id) }
          : source === 'central'
            ? { zutatId: Number(id) }
            : { name }),
        menge,
        einheit: menge === null ? null : stringValue(values.einheit, 20, 'Einheit', true),
        hinweis: stringValue(values.hinweis, 200, 'Hinweis'),
      };
    },
    item
  );
}

async function items(view: PlanungAnsicht, token: string, kind: PostenArt): Promise<Section> {
  const catalog = canEdit(view)
    ? await essensplanungRequest<EssenKatalog>(`${planPath}/katalog`, token)
    : undefined;
  return {
    title: kind === 'bestand' ? 'Lagerbestand' : 'Zusatzbedarf',
    empty: 'Keine Posten eingetragen.',
    actions: catalog ? [itemForm(token, view, catalog, kind)] : [],
    rows: view[kind].map((item) => ({
      title: view.zutaten.find(({ id }) => id === item.planungZutatId)?.name ?? 'Zutat',
      subtitle: item.hinweis || undefined,
      detail:
        item.menge === null
          ? undefined
          : `${item.menge.toLocaleString('de-DE')} ${item.einheit === 'stueck' ? 'Stück' : item.einheit}`,
      actions: catalog
        ? [
            itemForm(token, view, catalog, kind, item),
            removePlanItem(
              token,
              `${kind}/${item.id}`,
              item.etag,
              'Posten entfernen',
              'Diesen Posten entfernen?',
              'Posten entfernt.'
            ),
          ]
        : [],
    })),
  };
}

export function shoppingSection(view: PlanungAnsicht, token: string): Section {
  return {
    title: 'Einkäufe und Lager',
    actions: canEdit(view) ? [tripForm(token, view)] : [],
    rows: [
      {
        title: 'Lagerbestand',
        detail: String(view.bestand.length),
        open: subpage(token, (fresh) => items(fresh, token, 'bestand')),
      },
      {
        title: 'Zusatzbedarf',
        detail: String(view.zusatzbedarf.length),
        open: subpage(token, (fresh) => items(fresh, token, 'zusatzbedarf')),
      },
      {
        title: 'Geschäfte',
        detail: String(view.geschaefte.length),
        open: subpage(token, (fresh) => ({
          title: 'Geschäfte',
          empty: 'Keine Geschäfte eingetragen.',
          actions: canEdit(fresh) ? [shopForm(token)] : [],
          rows: fresh.geschaefte.map((shop) => ({
            title: shop.name,
            actions: canEdit(fresh)
              ? [
                  shopForm(token, shop),
                  removePlanItem(
                    token,
                    `geschaefte/${shop.id}`,
                    shop.etag,
                    'Geschäft löschen',
                    `„${shop.name}“ löschen? Die zugehörigen Zutaten bleiben erhalten.`,
                    'Geschäft gelöscht.'
                  ),
                ]
              : [],
          })),
        })),
      },
      ...view.einkaeufe.map((trip) => ({
        title: trip.name,
        subtitle:
          [
            trip.datum ? day(trip.datum) : '',
            view.geschaefte.find(({ id }) => id === trip.geschaeftId)?.name,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        detail: trip.abgeschlossen ? 'Abgeschlossen' : 'Offen',
        actions: canEdit(view) ? [tripForm(token, view, trip)] : [],
      })),
    ],
  };
}
