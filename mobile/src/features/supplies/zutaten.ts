import type {
  EssenKategorie,
  EssenSteuerungView,
  EssenUnvertraeglichkeit,
  EssenZutat,
} from 'api/lib/essen-validation';
import type { EssenEinheitenart, ZutatInput } from 'api/lib/essen-schema';
import type { PlanungsZutat } from 'api/lib/essen-zutat-zentral-model';
import {
  EINHEITENART_LABELS,
  ernaehrungLabel,
} from '../../modules/generated/web/src/lib/essensplanungSteuerung';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { choices, stringValue, yesNo } from './fields';
import { essenPflege, steuerungPath } from './steuerung';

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
    open: () => ingredientSection(zutat.id),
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

async function ingredientSection(id: number): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const zutat = view.zutaten.find((item) => item.id === id);
  if (!zutat) throw new Error('Diese Zutat gibt es nicht mehr.');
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
    actions: [editIngredient(view, zutat)],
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

async function category(id: number): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  const entry = view.kategorien.find((item) => item.id === id);
  if (!entry) throw new Error('Diese Kategorie gibt es nicht mehr.');
  return {
    title: entry.name,
    empty: 'In dieser Kategorie gibt es noch keine Zutaten.',
    rows: view.zutaten.filter((item) => item.kategorieId === id).map(ingredientRow),
    actions: [editIngredient(view, undefined, id), editName('kategorien', 'Kategorie', entry)],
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
      actions: [editName('unvertraeglichkeiten', 'Allergen', entry)],
    })),
    actions: [editName('unvertraeglichkeiten', 'Allergen')],
  };
}

async function planningIngredients(): Promise<Section> {
  const { zutaten } = await request<{ zutaten: PlanungsZutat[] }>(sourcePath);
  return {
    title: 'Zutaten aus Planungen',
    empty: 'Es gibt keine eigenen Zutaten in den Planungen.',
    rows: zutaten.map((item) => ({
      title: item.name,
      subtitle: item.planungen.join(' · '),
      detail: item.angabenOffen ? 'Angaben offen' : EINHEITENART_LABELS[item.einheitenart],
    })),
  };
}

export async function essensplanungZutaten(): Promise<Section> {
  const view = await request<EssenSteuerungView>(steuerungPath);
  return {
    actions: [editName('kategorien', 'Kategorie')],
    rows: [
      ...view.kategorien.map((entry) => ({
        title: entry.name,
        detail: `${entry.zutaten} Zutaten`,
        open: () => category(entry.id),
      })),
      { title: 'Allergene und Unverträglichkeiten', open: allergens },
      { title: 'Zutaten aus Planungen', open: planningIngredients },
    ],
  };
}
