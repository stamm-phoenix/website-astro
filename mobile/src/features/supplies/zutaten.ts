import type {
  EssenKategorie,
  EssenSteuerungView,
  EssenUnvertraeglichkeit,
  EssenZutat,
} from 'api/lib/essen-validation';
import type { EssenEinheitenart, ZutatInput } from 'api/lib/essen-schema';
import type { DoppelteZutaten, KiDoppelte, PlanungsZutat } from 'api/lib/essen-zutat-zentral-model';
import {
  EINHEITENART_LABELS,
  ernaehrungLabel,
} from '../../modules/generated/web/src/lib/essensplanungSteuerung';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { choices, stringValue, yesNo } from './fields';
import { essenPflege, steuerungPath } from './steuerung';

const centralPath = '/api/intern/pflege/essensplanung-zutaten';
const sourcePath = '/api/intern/essensplanung/planungs-zutaten';
const flags = { yes: 'Ja', no: 'Nein', unknown: 'Unbekannt' };

function flag(value: boolean | null | undefined): string {
  return value == null ? 'unknown' : value ? 'yes' : 'no';
}

function diet(value: string | undefined): boolean | null {
  return value === 'yes' ? true : value === 'no' ? false : null;
}

function mass(value: string | undefined, maximum: number, label: string): number | null {
  const text = value?.trim().replace(',', '.') ?? '';
  if (!text) return null;
  const amount = Number(text);
  if (!/^\d+(?:\.\d{1,2})?$/.test(text) || amount < 0.01 || amount > maximum) {
    throw new Error(
      `${label}: Bitte 0,01 bis ${maximum} Gramm eingeben oder das Feld leer lassen.`
    );
  }
  return amount;
}

function ingredientInput(
  view: EssenSteuerungView,
  values: Record<string, string>,
  existing?: EssenZutat
): ZutatInput {
  const kategorieId = Number(values.kategorie);
  if (!view.kategorien.some(({ id }) => id === kategorieId))
    throw new Error('Bitte eine Kategorie auswählen.');
  const einheitenart = values.einheit as EssenEinheitenart;
  if (!Object.hasOwn(EINHEITENART_LABELS, einheitenart))
    throw new Error('Bitte eine Einheitenart auswählen.');
  const lebensmittel = values.lebensmittel === 'yes';
  const vegan = lebensmittel ? diet(values.vegan) : null;
  const vegetarisch = lebensmittel ? diet(values.vegetarisch) : null;
  if (vegan && !vegetarisch) throw new Error('Eine vegane Zutat ist auch vegetarisch.');
  const abtropfgewicht = values.abtropfgewicht === 'yes';
  if (abtropfgewicht && einheitenart !== 'masse')
    throw new Error('Abtropfgewicht ist nur bei Gewicht möglich.');
  return {
    name: stringValue(values.name, 150, 'Name', true),
    kategorieId,
    einheitenart,
    lebensmittel,
    vegetarisch,
    vegan,
    abtropfgewicht,
    hinweis: stringValue(values.hinweis, 200, 'Hinweis'),
    grammProTl: mass(values.grammProTl, 1000, 'Gramm pro Teelöffel'),
    grammProEl: mass(values.grammProEl, 1000, 'Gramm pro Esslöffel'),
    grammProStueck: mass(values.grammProStueck, 100_000, 'Gramm pro Stück'),
    allergene: lebensmittel ? (existing?.allergene ?? []) : [],
  };
}

function editIngredient(view: EssenSteuerungView, zutat?: EssenZutat, categoryId?: number): Action {
  const category = zutat?.kategorieId ?? categoryId;
  return {
    label: zutat ? 'Zutat bearbeiten' : 'Zutat anlegen',
    fields: [
      { key: 'name', label: 'Name', initial: zutat?.name, required: true },
      {
        key: 'kategorie',
        label: 'Kategorie',
        required: true,
        initial: category === undefined ? undefined : String(category),
        choices: view.kategorien.map(({ id, name }) => ({ label: name, value: String(id) })),
      },
      {
        key: 'einheit',
        label: 'Einheitenart',
        initial: zutat?.einheitenart ?? 'masse',
        choices: choices(EINHEITENART_LABELS),
      },
      {
        key: 'abtropfgewicht',
        label: 'Abtropfgewicht',
        initial: zutat?.abtropfgewicht ? 'yes' : 'no',
        choices: yesNo,
      },
      {
        key: 'lebensmittel',
        label: 'Lebensmittel',
        initial: zutat?.lebensmittel === false ? 'no' : 'yes',
        choices: yesNo,
      },
      {
        key: 'vegetarisch',
        label: 'Vegetarisch',
        initial: flag(zutat?.vegetarisch),
        choices: choices(flags),
      },
      { key: 'vegan', label: 'Vegan', initial: flag(zutat?.vegan), choices: choices(flags) },
      { key: 'hinweis', label: 'Hinweis', initial: zutat?.hinweis },
      { key: 'grammProTl', label: 'Gramm pro Teelöffel', initial: zutat?.grammProTl?.toString() },
      { key: 'grammProEl', label: 'Gramm pro Esslöffel', initial: zutat?.grammProEl?.toString() },
      {
        key: 'grammProStueck',
        label: 'Gramm pro Stück',
        initial: zutat?.grammProStueck?.toString(),
      },
    ],
    async run(values) {
      const body = ingredientInput(view, values, zutat);
      if (zutat) {
        await request(`${essenPflege}/zutaten/${zutat.id}`, {
          method: 'PATCH',
          body: { ...body, etag: zutat.etag },
        });
        return 'Zutat gespeichert.';
      }
      await request(`${essenPflege}/zutaten`, { method: 'POST', body });
      return 'Zutat angelegt.';
    },
  };
}

export function ingredientRow(zutat: EssenZutat): Row {
  return {
    title: zutat.name,
    subtitle: `${EINHEITENART_LABELS[zutat.einheitenart]} · ${zutat.lebensmittel ? ernaehrungLabel(zutat) : 'Kein Lebensmittel'}`,
    open: () => ingredientSection(zutat.id, zutat.name),
  };
}

function allergenAction(zutat: EssenZutat, allergen: EssenUnvertraeglichkeit): Action {
  const present = zutat.allergene.includes(allergen.id);
  return {
    label: present ? 'Allergen entfernen' : 'Allergen hinzufügen',
    confirm: present ? `„${allergen.name}“ aus den Allergenen dieser Zutat entfernen?` : undefined,
    async run() {
      const allergene = present
        ? zutat.allergene.filter((id) => id !== allergen.id)
        : [...zutat.allergene, allergen.id];
      const { id, etag, geaendertAm: _geaendertAm, geaendertVon: _geaendertVon, ...input } = zutat;
      await request(`${essenPflege}/zutaten/${id}`, {
        method: 'PATCH',
        body: { ...input, etag, allergene },
      });
      return 'Allergene gespeichert.';
    },
  };
}

async function allergensFor(id: number): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const zutat = view.zutaten.find((item) => item.id === id);
  if (!zutat?.lebensmittel) throw new Error('Diese Zutat hat keine Allergene.');
  return {
    title: `Allergene · ${zutat.name}`,
    empty: 'Keine Allergene angelegt.',
    rows: view.unvertraeglichkeiten.map((allergen) => ({
      title: allergen.name,
      detail: zutat.allergene.includes(allergen.id) ? 'Enthalten' : undefined,
      actions: [allergenAction(zutat, allergen)],
    })),
  };
}

async function ingredientSection(id: number, title?: string): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const zutat = view.zutaten.find((item) => item.id === id);
  if (!zutat) return { title, rows: [], empty: 'Diese Zutat wurde gelöscht.' };
  return {
    title: zutat.name,
    rows: [
      {
        title: 'Kategorie',
        subtitle: view.kategorien.find((item) => item.id === zutat.kategorieId)?.name,
      },
      {
        title: 'Einheitenart',
        subtitle:
          EINHEITENART_LABELS[zutat.einheitenart] +
          (zutat.abtropfgewicht ? ' · Abtropfgewicht' : ''),
      },
      ...(zutat.lebensmittel
        ? [
            { title: 'Ernährung', subtitle: ernaehrungLabel(zutat) },
            {
              title: 'Allergene',
              subtitle:
                view.unvertraeglichkeiten
                  .filter((item) => zutat.allergene.includes(item.id))
                  .map(({ name }) => name)
                  .join(', ') || 'Keine eingetragen',
              open: () => allergensFor(id),
            },
          ]
        : [{ title: 'Kein Lebensmittel' }]),
      ...(zutat.hinweis ? [{ title: 'Hinweis', subtitle: zutat.hinweis }] : []),
      ...[
        { title: 'Gramm pro Teelöffel', amount: zutat.grammProTl },
        { title: 'Gramm pro Esslöffel', amount: zutat.grammProEl },
        { title: 'Gramm pro Stück', amount: zutat.grammProStueck },
      ].flatMap(({ title, amount }) =>
        amount === null ? [] : [{ title, subtitle: amount.toLocaleString('de-DE') }]
      ),
    ],
    actions: [editIngredient(view, zutat), deleteEntry('zutaten', 'Zutat', zutat)],
  };
}

type NameList = 'kategorien' | 'unvertraeglichkeiten';

function editName(
  list: NameList,
  label: string,
  item?: EssenKategorie | EssenUnvertraeglichkeit
): Action {
  return {
    label: item ? `${label} umbenennen` : `${label} anlegen`,
    fields: [{ key: 'name', label: 'Name', initial: item?.name, required: true }],
    async run(values) {
      const name = stringValue(values.name, 100, 'Name', true);
      if (item) {
        await request(`${essenPflege}/${list}/${item.id}`, {
          method: 'PATCH',
          body: { name, etag: item.etag },
        });
      } else {
        await request(`${essenPflege}/${list}`, { method: 'POST', body: { name } });
      }
      return `${label} gespeichert.`;
    },
  };
}

function deleteEntry(list: NameList | 'zutaten', label: string, entry: { id: number; etag: string; name: string }): Action {
  return {
    label: `${label} löschen`,
    confirm: `„${entry.name}“ löschen?`,
    async run() {
      await request(`${essenPflege}/${list}/${entry.id}`, { method: 'DELETE', etag: entry.etag });
      return `${label} gelöscht.`;
    },
  };
}

async function category(id: number, title: string): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const entry = view.kategorien.find((item) => item.id === id);
  if (!entry) return { title, rows: [], empty: 'Diese Kategorie wurde gelöscht.' };
  return {
    title: entry.name,
    empty: 'In dieser Kategorie gibt es noch keine Zutaten.',
    rows: view.zutaten.filter((item) => item.kategorieId === id).map(ingredientRow),
    actions: [
      editIngredient(view, undefined, id),
      editName('kategorien', 'Kategorie', entry),
      ...(entry.zutaten === 0 ? [deleteEntry('kategorien', 'Kategorie', entry)] : []),
    ],
  };
}

async function allergens(): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  return {
    title: 'Allergene und Unverträglichkeiten',
    empty: 'Es gibt noch keine Allergene.',
    rows: view.unvertraeglichkeiten.map((entry) => ({
      title: entry.name,
      detail: `${entry.zutaten} Zutaten`,
      actions: [
        editName('unvertraeglichkeiten', 'Allergen', entry),
        ...(entry.schluessel === null ? [deleteEntry('unvertraeglichkeiten', 'Allergen', entry)] : []),
      ],
    })),
    actions: [editName('unvertraeglichkeiten', 'Allergen')],
  };
}

function adoptIngredient(view: EssenSteuerungView, item: PlanungsZutat): Action {
  const guessedCategory = item.angabenOffen
    && view.kategorien.find(({ id }) => id === item.kategorieId)?.name === 'Sonstiges';
  const fields: Field[] = [
    { key: 'name', label: 'Name', initial: item.name, required: true },
    { key: 'kategorie', label: 'Kategorie', initial: guessedCategory ? undefined : String(item.kategorieId), required: true, choices: view.kategorien.map(({ id, name }) => ({ label: name, value: String(id) })) },
    { key: 'einheit', label: 'Einheitenart', initial: item.einheitenart, choices: choices(EINHEITENART_LABELS) },
  ];
  if (item.lebensmittel) fields.push(
    { key: 'vegetarisch', label: 'Vegetarisch', initial: flag(item.vegetarisch), choices: choices(flags) },
    { key: 'vegan', label: 'Vegan', initial: flag(item.vegan), choices: choices(flags) }
  );
  return {
    label: 'Als neue Zutat übernehmen',
    fields,
    confirm: `Alle Planungen mit „${item.name}“ auf die neue zentrale Zutat umstellen?`,
    async run(values) {
      const zutat = ingredientInput(view, { ...values, lebensmittel: item.lebensmittel ? 'yes' : 'no' });
      await request(`${centralPath}/uebernehmen`, {
        method: 'POST',
        body: { name: item.name, zutat: { ...zutat, allergene: item.lebensmittel ? item.allergene : [] } },
      });
      return 'Zutat übernommen.';
    },
  };
}

function linkIngredient(view: EssenSteuerungView, item: PlanungsZutat): Action {
  return {
    label: 'Einer vorhandenen Zutat zuordnen',
    fields: [{
      key: 'ziel',
      label: 'Zentrale Zutat',
      required: true,
      initial: item.zentralId ? String(item.zentralId) : undefined,
      choices: view.zutaten.map(({ id, name }) => ({ label: name, value: String(id) })),
    }],
    confirm: `Alle Planungen mit „${item.name}“ auf die ausgewählte Zutat umstellen?`,
    async run(values) {
      const zielId = Number(values.ziel);
      if (!view.zutaten.some(({ id }) => id === zielId)) throw new Error('Bitte eine zentrale Zutat auswählen.');
      await request(`${centralPath}/uebernehmen`, { method: 'POST', body: { name: item.name, zielId } });
      return 'Zutat übernommen.';
    },
  };
}

async function planningIngredients(): Promise<Section> {
  const [view, { zutaten }] = await Promise.all([
    request<EssenSteuerungView>(steuerungPath),
    request<{ zutaten: PlanungsZutat[] }>(sourcePath),
  ]);
  return {
    title: 'Zutaten aus Planungen',
    empty: 'Es gibt keine eigenen Zutaten in den Planungen.',
    rows: zutaten.map((item) => ({
      title: item.name,
      subtitle: item.planungen.join(' · '),
      detail: item.angabenOffen ? 'Angaben offen' : EINHEITENART_LABELS[item.einheitenart],
      actions: [...(view.zutaten.length ? [linkIngredient(view, item)] : []), adoptIngredient(view, item)],
    })),
  };
}

async function duplicateResults(groups: DoppelteZutaten[]): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const reload = (): Promise<Section> => duplicateResults(groups);
  const rows = groups.flatMap((group) => {
    const ingredients = view.zutaten.filter(({ id }) => group.ids.includes(id));
    if (ingredients.length < 2) return [];
    return [{
      title: ingredients.map(({ name }) => name).join(' · '),
      subtitle: group.grund,
      actions: [{
        label: 'Zutaten zusammenlegen',
        fields: [{
          key: 'ziel',
          label: 'Zutat behalten',
          required: true,
          initial: String(group.behalten),
          choices: ingredients.map(({ id, name }) => ({ label: name, value: String(id) })),
        }],
        confirm: 'Die übrigen Zutaten aus der zentralen Liste durch die ausgewählte Zutat ersetzen?',
        async run(values: Record<string, string>) {
          const nach = Number(values.ziel);
          if (!ingredients.some(({ id }) => id === nach)) throw new Error('Bitte eine Zutat auswählen.');
          for (const { id: von } of ingredients) {
            if (von !== nach) await request(`${centralPath}/zusammenlegen`, { method: 'POST', body: { von, nach } });
          }
          return 'Zutaten zusammengelegt.';
        },
      }],
    }];
  });
  return { title: 'Doppelte Zutaten', empty: 'Keine doppelten Zutaten gefunden.', reload, rows };
}

export async function essensplanungZutaten(): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  return {
    actions: [
      editName('kategorien', 'Kategorie'),
      {
        label: 'Doppelte Zutaten suchen',
        async run() {
          const { gruppen } = await request<KiDoppelte>('/api/intern/essensplanung/ki/doppelte', { method: 'POST' });
          return duplicateResults(gruppen);
        },
      },
    ],
    rows: [
      ...view.kategorien.map((entry) => ({
        title: entry.name,
        detail: `${entry.zutaten} Zutaten`,
        open: () => category(entry.id, entry.name),
      })),
      { title: 'Allergene und Unverträglichkeiten', open: allergens },
      { title: 'Zutaten aus Planungen', open: planningIngredients },
    ],
  };
}
