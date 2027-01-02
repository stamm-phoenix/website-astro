import type {
  InventarArtikel,
  InventarArtikelInput,
  InventarKategorie,
  InventarZaehlungInput,
  InventarZustand,
} from 'api/lib/inventur-model';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { choices, dateTime, stringValue, whole } from './fields';

export const inventurPath = '/api/intern/pflege/inventur';
const categories: Record<InventarKategorie, string> = {
  kleidung: 'Kleidung',
  aufnaeher: 'Aufnäher',
  zelt: 'Zeltmaterial',
  lager: 'Lagermaterial',
};
const states: Record<InventarZustand, string> = {
  gut: 'Gut',
  gebrauchsspuren: 'Gebrauchsspuren',
  reparatur: 'Reparatur nötig',
  defekt: 'Defekt',
};

export function countedStock(
  article: InventarArtikel,
  values: Record<string, string>
): InventarZaehlungInput {
  return {
    varianten: article.varianten.map(({ id, bezeichnung }) => ({
      id,
      bestand: whole(values[`bestand-${id}`], 0, 1_000_000, bezeichnung || 'Bestand'),
    })),
  };
}

function count(article: InventarArtikel): Action {
  return {
    label: 'Bestand zählen',
    fields: article.varianten.map(({ id, bezeichnung }) => ({
      key: `bestand-${id}`,
      label: bezeichnung ? `${bezeichnung} · gezählte Menge` : 'Gezählte Menge',
      required: true,
    })),
    async run(values) {
      await request(`${inventurPath}/${article.id}/zaehlung`, {
        method: 'POST',
        body: { ...countedStock(article, values), etag: article.etag },
      });
      return 'Zählung gespeichert.';
    },
  };
}

const infoFields = [
  { key: 'bezeichnung', label: 'Bezeichnung', max: 200, required: true },
  { key: 'einheit', label: 'Einheit', max: 30, required: true },
  { key: 'lagerort', label: 'Lagerort', max: 100 },
  { key: 'zubehoer', label: 'Zubehör', max: 1000 },
  { key: 'fehlend', label: 'Fehlende oder beschädigte Teile', max: 1000 },
  { key: 'notizen', label: 'Notizen', max: 2000 },
] as const;

export function articleInput(
  article: InventarArtikel | undefined,
  values: Record<string, string>
): InventarArtikelInput {
  const kategorie = values.kategorie as InventarKategorie;
  const zustand = values.zustand as InventarZustand;
  if (!Object.hasOwn(categories, kategorie) || !Object.hasOwn(states, zustand)) {
    throw new Error('Bitte Kategorie und Zustand auswählen.');
  }
  const removed = new Set((values.entfernen ?? '').split(',').map((name) => name.trim().toLocaleLowerCase('de')).filter(Boolean));
  const varianten: InventarArtikelInput['varianten'] = article
    ? article.varianten.filter(({ bezeichnung }) => !removed.has(bezeichnung.toLocaleLowerCase('de'))).map(({ id, bestand }) => ({
        id,
        bestand: values[`edit-bestand-${id}`] === undefined
          ? bestand
          : whole(values[`edit-bestand-${id}`], 0, 1_000_000, 'Bestand'),
        bezeichnung: stringValue(values[`variante-${id}`], 100, 'Größe oder Motiv'),
      }))
    : [];
  const newNames = (values.varianten ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  for (const name of newNames) {
    varianten.push({
      id: null,
      bezeichnung: stringValue(name, 100, 'Größe oder Motiv'),
      bestand: 0,
    });
  }
  if (article && !varianten.length) throw new Error('Bitte behalte mindestens eine Variante.');
  if (!varianten.length) {
    varianten.push({
      id: null,
      bezeichnung: '',
      bestand: whole(values.bestand, 0, 1_000_000, 'Bestand'),
    });
  } else if (!article && values.bestand?.trim()) {
    throw new Error(
      'Lass den Gesamtbestand leer und zähle die einzelnen Varianten nach dem Anlegen.'
    );
  }
  if (varianten.length > 60) throw new Error('Höchstens 60 Varianten pro Artikel.');
  const names = varianten.map(({ bezeichnung }) => bezeichnung.toLocaleLowerCase('de'));
  if (names.length > 1 && (names.includes('') || new Set(names).size !== names.length)) {
    throw new Error('Bitte gib jeder Variante eine eigene Bezeichnung.');
  }
  return {
    bezeichnung: stringValue(values.bezeichnung, 200, 'Bezeichnung', true),
    einheit: stringValue(values.einheit, 30, 'Einheit', true),
    lagerort: stringValue(values.lagerort, 100, 'Lagerort'),
    zubehoer: stringValue(values.zubehoer, 1000, 'Zubehör'),
    fehlend: stringValue(values.fehlend, 1000, 'Fehlende oder beschädigte Teile'),
    notizen: stringValue(values.notizen, 2000, 'Notizen'),
    kategorie,
    zustand,
    varianten,
  };
}

function edit(article?: InventarArtikel): Action {
  const fields: Field[] = [
    {
      key: 'kategorie',
      label: 'Kategorie',
      required: true,
      initial: article?.kategorie,
      choices: choices(categories),
    },
    {
      key: 'zustand',
      label: 'Zustand',
      required: true,
      initial: article?.zustand ?? 'gut',
      choices: choices(states),
    },
    ...infoFields.map(({ key, label, ...options }) => ({
      key,
      label,
      required: 'required' in options,
      initial: article?.[key],
    })),
    ...(article?.varianten.flatMap(({ id, bezeichnung, bestand }) => [
      {
        key: `variante-${id}`,
        label: bezeichnung ? `Variante „${bezeichnung}“` : 'Größe oder Motiv',
        initial: bezeichnung,
      },
      {
        key: `edit-bestand-${id}`,
        label: bezeichnung ? `Bestand · ${bezeichnung}` : 'Bestand',
        initial: String(bestand),
      },
    ]) ?? [{ key: 'bestand', label: 'Bestand ohne Varianten', placeholder: 'z. B. 0' }]),
    ...(article?.varianten.some(({ bezeichnung }) => bezeichnung)
      ? [{ key: 'entfernen', label: 'Varianten entfernen (Namen mit Komma trennen)' }] : []),
    { key: 'varianten', label: 'Neue Größen oder Motive (mit Komma trennen)' },
  ];
  return {
    label: article ? 'Artikel bearbeiten' : 'Artikel anlegen',
    fields,
    async run(values) {
      const body = articleInput(article, values);
      if (article) {
        await request(`${inventurPath}/${article.id}`, {
          method: 'PATCH',
          body: { ...body, etag: article.etag },
        });
        return 'Artikel gespeichert.';
      }
      await request(inventurPath, { method: 'POST', body });
      return 'Artikel angelegt.';
    },
  };
}

function stock(article: InventarArtikel, count = article.bestand): string {
  return `${count} ${article.einheit}`;
}

export function articleSection(article: InventarArtikel): Section {
  const notes: Row[] = infoFields
    .filter(({ key }) => !['bezeichnung', 'einheit'].includes(key) && article[key])
    .map(({ key, label }) => ({ title: label, subtitle: article[key] }));
  return {
    title: article.bezeichnung,
    description: `${categories[article.kategorie]} · ${stock(article)}`,
    rows: [
      { title: 'Zustand', subtitle: states[article.zustand] },
      ...article.varianten.map((variant) => ({
        title: variant.bezeichnung || 'Bestand',
        subtitle: variant.gezaehltAm
          ? `Gezählt am ${dateTime(variant.gezaehltAm)}`
          : 'Noch nicht gezählt',
        detail: stock(article, variant.bestand),
      })),
      ...notes,
    ],
    actions: [
      count(article),
      edit(article),
      {
        label: 'Artikel löschen',
        confirm: `„${article.bezeichnung}“ mit allen Varianten löschen?`,
        async run() {
          await request(`${inventurPath}/${article.id}`, { method: 'DELETE', etag: article.etag });
          return 'Artikel gelöscht.';
        },
      },
    ],
  };
}

interface InventoryFilter {
  suche?: string;
  kategorie?: string;
  lagerort?: string;
  zustand?: string;
}

export function matchesArticle(article: InventarArtikel, filter: InventoryFilter): boolean {
  const needle = filter.suche?.trim().toLocaleLowerCase('de') ?? '';
  const conditionMatches = filter.zustand === 'fehlt' ? Boolean(article.fehlend) : !filter.zustand || article.zustand === filter.zustand;
  return (!filter.kategorie || article.kategorie === filter.kategorie)
    && (!filter.lagerort || article.lagerort === filter.lagerort)
    && conditionMatches
    && [article.bezeichnung, article.lagerort, article.zubehoer, article.fehlend,
      article.notizen, ...article.varianten.map(({ bezeichnung }) => bezeichnung)]
      .join(' ').toLocaleLowerCase('de').includes(needle);
}

async function inventory(filter?: InventoryFilter): Promise<Section> {
  const articles = await request<InventarArtikel[]>(inventurPath);
  const all = { label: 'Alle', value: '' };
  const filterAction: Action = {
    label: 'Material suchen und filtern',
    fields: [
      { key: 'suche', label: 'Suche', initial: filter?.suche },
      { key: 'kategorie', label: 'Kategorie', initial: filter?.kategorie, choices: [all, ...choices(categories)] },
      { key: 'lagerort', label: 'Lagerort', initial: filter?.lagerort, choices: [all, ...Array.from(new Set(articles.map(({ lagerort }) => lagerort).filter(Boolean))).sort().map((value) => ({ label: value, value }))] },
      { key: 'zustand', label: 'Zustand', initial: filter?.zustand, choices: [all, ...choices(states), { label: 'Fehlende Teile', value: 'fehlt' }] },
    ],
    async run(values) {
      return inventory(values);
    },
  };
  return {
    title: filter ? 'Materialsuche' : undefined,
    reload: () => inventory(filter),
    empty: filter ? 'Kein Material gefunden.' : 'Noch kein Material eingetragen.',
    actions: filter ? [] : [edit(), filterAction],
    rows: articles.filter((article) => !filter || matchesArticle(article, filter)).map((article) => ({
      title: article.bezeichnung,
      subtitle: [categories[article.kategorie], article.lagerort, states[article.zustand]]
        .filter(Boolean)
        .join(' · '),
      detail: stock(article),
      async open() {
        const current = (await request<InventarArtikel[]>(inventurPath)).find(
          ({ id }) => id === article.id
        );
        return current ? articleSection(current) : { title: article.bezeichnung, rows: [], empty: 'Dieser Artikel wurde gelöscht.' };
      },
    })),
  };
}

export async function inventur(): Promise<Section> {
  return inventory();
}
