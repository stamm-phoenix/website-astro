import type { EssenKatalog, Gericht, GerichtZutat } from 'api/lib/essen-gerichte-model';
import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import { essensplanungRequest } from '../../connection/api';
import type { Action, Field, Load } from '../model';
import { decimal, stringValue, whole, yesNo } from './fields';
import { canEdit, planItemForm, planPath, removePlanItem, subpage } from './plan-access';

const lineFlags = {
  fest: 'Feste Menge',
  fuerAlles: 'Für alle, die alles essen',
  fuerVegetarisch: 'Für vegetarisch Essende',
  fuerVegan: 'Für vegan Essende',
};

function editDish(token: string, dish: Gericht): Action {
  return planItemForm(
    token,
    'gerichte',
    'Gericht bearbeiten',
    [
      { key: 'name', label: 'Name', initial: dish.name, required: true },
      { key: 'personen', label: 'Grundrezept für Personen', initial: dish.personen?.toString() },
      { key: 'anleitung', label: 'Zubereitung', initial: dish.anleitung, multiline: true },
      { key: 'notiz', label: 'Notiz', initial: dish.notiz, multiline: true },
      {
        key: 'werkzeuge',
        label: 'Werkzeuge (eins je Zeile)',
        initial: dish.werkzeuge.join('\n'),
        multiline: true,
      },
      {
        key: 'links',
        label: 'Rezeptlinks (Titel | URL je Zeile)',
        initial: dish.links.map(({ titel, url }) => `${titel} | ${url}`).join('\n'),
        multiline: true,
      },
    ],
    (values) => ({
      name: stringValue(values.name, 150, 'Name', true),
      personen: values.personen?.trim() ? whole(values.personen, 1, 2000, 'Personen') : null,
      anleitung: stringValue(values.anleitung, 20_000, 'Zubereitung'),
      notiz: stringValue(values.notiz, 1000, 'Notiz'),
      werkzeuge: (values.werkzeuge ?? '')
        .split('\n')
        .map((text) => stringValue(text, 100, 'Werkzeug'))
        .filter(Boolean),
      links: (values.links ?? '')
        .split('\n')
        .filter((text) => text.trim())
        .map((text) => {
          const divider = text.indexOf('|');
          if (divider < 0) throw new Error('Links bitte im Format Titel | URL eingeben.');
          return { titel: text.slice(0, divider).trim(), url: text.slice(divider + 1).trim() };
        }),
    }),
    dish
  );
}

function lineForm(
  view: PlanungAnsicht,
  catalog: EssenKatalog,
  token: string,
  dish: Gericht,
  line?: GerichtZutat
): Action {
  const localIds = new Set(view.zutaten.map(({ zutatId }) => zutatId));
  const options = [
    ...view.zutaten.map(({ id, name }) => ({ label: name, value: `plan:${id}` })),
    ...catalog.zutaten
      .filter(({ id }) => !localIds.has(id))
      .map(({ id, name }) => ({ label: name, value: `central:${id}` })),
  ].sort((a, b) => a.label.localeCompare(b.label, 'de'));
  const flags = Object.keys(lineFlags) as (keyof typeof lineFlags)[];
  const allergenIds = new Set(catalog.unvertraeglichkeiten.map(({ id }) => id));
  const fields: Field[] = [
    {
      key: 'zutat',
      label: 'Zutat',
      initial: line ? `plan:${line.planungZutatId}` : '',
      choices: [{ value: '', label: 'Eigene Zutat' }, ...options],
    },
    { key: 'neueZutat', label: 'Name einer eigenen Zutat' },
    { key: 'menge', label: 'Menge', initial: line?.menge?.toString() },
    { key: 'einheit', label: 'Einheit', initial: line?.einheit ?? undefined },
    { key: 'hinweis', label: 'Hinweis', initial: line?.hinweis },
    ...flags.map((key) => ({
      key,
      label: lineFlags[key],
      initial: (line?.[key] ?? key !== 'fest') ? 'yes' : 'no',
      choices: yesNo,
    })),
    ...catalog.unvertraeglichkeiten.map(({ id, name }) => ({
      key: `allergen-${id}`,
      label: name,
      initial: line?.ohne.includes(id) ? 'ohne' : line?.nur.includes(id) ? 'nur' : '',
      choices: [
        { value: '', label: 'Keine Einschränkung' },
        { value: 'ohne', label: 'Nicht für' },
        { value: 'nur', label: 'Nur für' },
      ],
    })),
  ];
  return planItemForm(
    token,
    line ? 'gericht-zutaten' : `gerichte/${dish.id}/zutaten`,
    line ? 'Zutat im Gericht bearbeiten' : 'Zutat zum Gericht hinzufügen',
    fields,
    (values) => {
      const selected = options.find(({ value }) => value === values.zutat);
      const name = stringValue(values.neueZutat, 150, 'Eigene Zutat');
      if (selected && name)
        throw new Error('Bitte eine Zutat auswählen oder einen eigenen Namen eingeben.');
      if (!selected && !name) throw new Error('Bitte eine Zutat auswählen.');
      const [source, id] = selected?.value.split(':') ?? [];
      const menge = values.menge?.trim()
        ? decimal(values.menge, 0.001, 1_000_000, 3, 'Menge')
        : null;
      const einheit = stringValue(values.einheit, 20, 'Einheit', menge !== null) || null;
      const restriction = (kind: 'ohne' | 'nur'): number[] => [
        ...(line?.[kind].filter((id) => !allergenIds.has(id)) ?? []),
        ...catalog.unvertraeglichkeiten
          .filter(({ id }) => values[`allergen-${id}`] === kind)
          .map(({ id }) => id),
      ];
      return {
        ...(source === 'plan'
          ? { planungZutatId: Number(id) }
          : source === 'central'
            ? { zutatId: Number(id) }
            : { neueZutat: name }),
        menge,
        einheit,
        hinweis: stringValue(values.hinweis, 100, 'Hinweis'),
        ...Object.fromEntries(flags.map((key) => [key, values[key] === 'yes'])),
        ohne: restriction('ohne'),
        nur: restriction('nur'),
      };
    },
    line
  );
}

export function dishSection(token: string, dishId: number): Load {
  return subpage(token, async (view) => {
    const dish = view.gerichte.find(({ id }) => id === dishId);
    if (!dish) return { title: 'Gericht', rows: [], empty: 'Dieses Gericht wurde gelöscht.' };
    const catalog = canEdit(view)
      ? await essensplanungRequest<EssenKatalog>(`${planPath}/katalog`, token)
      : undefined;
    const schedules = view.tage.flatMap(({ mahlzeiten }) =>
      mahlzeiten.flatMap(({ einplanungen }) =>
        einplanungen.filter(({ gerichtId }) => gerichtId === dishId)
      )
    );
    const etag =
      [dish.etag, ...dish.zutaten.map((item) => item.etag), ...schedules.map((item) => item.etag)]
        .sort()
        .at(-1) ?? dish.etag;
    return {
      title: dish.name,
      description: dish.personen === null ? undefined : `Grundrezept für ${dish.personen} Personen`,
      rows: [
        ...dish.zutaten.map((item) => ({
          title: view.zutaten.find(({ id }) => id === item.planungZutatId)?.name ?? 'Zutat',
          subtitle: item.hinweis || undefined,
          detail:
            item.menge === null
              ? undefined
              : [
                  item.menge.toLocaleString('de-DE'),
                  item.einheit === 'stueck' ? 'Stück' : item.einheit,
                ]
                  .filter(Boolean)
                  .join(' '),
          actions: catalog
            ? [
                lineForm(view, catalog, token, dish, item),
                removePlanItem(
                  token,
                  `gericht-zutaten/${item.id}`,
                  item.etag,
                  'Zutat entfernen',
                  'Diese Zutat aus dem Gericht entfernen?',
                  'Zutat entfernt.'
                ),
              ]
            : [],
        })),
        ...(dish.anleitung ? [{ title: 'Zubereitung', subtitle: dish.anleitung }] : []),
        ...(dish.notiz ? [{ title: 'Notiz', subtitle: dish.notiz }] : []),
        ...(dish.werkzeuge.length
          ? [{ title: 'Werkzeug', subtitle: dish.werkzeuge.join(' · ') }]
          : []),
        ...dish.links.map(({ titel, url }) => ({ title: titel || 'Rezeptlink', subtitle: url })),
      ],
      actions: catalog
        ? [
            editDish(token, dish),
            lineForm(view, catalog, token, dish),
            removePlanItem(
              token,
              `gerichte/${dish.id}`,
              etag,
              'Gericht löschen',
              `„${dish.name}“ mit seinen Zutaten aus der Planung löschen?`,
              'Gericht gelöscht.'
            ),
          ]
        : [],
      empty: 'Noch keine Rezeptangaben.',
    };
  });
}
