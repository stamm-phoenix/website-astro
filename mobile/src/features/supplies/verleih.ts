import type { InventarArtikel } from 'api/lib/inventur-model';
import type {
  VerleihInput,
  VerleihStatus,
  VerleihUebersicht,
  VerleihVorgang,
} from 'api/lib/verleih-model';
import { request } from '../../connection/api';
import type { Action, Field, Row, Section } from '../model';
import { choices, dateTime, dateValue, newRequestId, period, stringValue, whole } from './fields';
import { inventurPath } from './inventur';

const path = '/api/intern/pflege/verleih';
const states: Record<VerleihStatus, string> = {
  antrag: 'Abgesagt',
  genehmigt: 'Offen',
  ausgegeben: 'Offen',
  abgeschlossen: 'Abgeschlossen',
  abgelehnt: 'Abgesagt',
  zurueckgezogen: 'Abgesagt',
};
interface VerleihErgebnis {
  mailGesendet: boolean;
}

function returnResult(message: string, result: VerleihErgebnis): string {
  return result.mailGesendet ? message : `${message} Eine E-Mail konnte nicht versandt werden.`;
}

export function returnActions(loan: VerleihVorgang): Action[] {
  if (loan.status !== 'ausgegeben') return [];
  const open = loan.positionen.filter((item) => item.zurueck < item.menge);
  const actions: Action[] = [];
  if (open.length)
    actions.push({
      label: 'Rückgabe erfassen',
      fields: open.flatMap((item) => [
        {
          key: `menge-${item.id}`,
          label: `${item.bezeichnung} · noch offen: ${item.menge - item.zurueck}`,
          placeholder: 'Zurückgegebene Menge',
        },
        { key: `schaden-${item.id}`, label: `Schäden · ${item.bezeichnung}` },
      ]),
      async run(values) {
        const rueckgaben = open.flatMap((item) => {
          const input = values[`menge-${item.id}`]?.trim();
          const schaden = stringValue(values[`schaden-${item.id}`], 1000, 'Schäden');
          const menge = input ? whole(input, 0, item.menge - item.zurueck, item.bezeichnung) : 0;
          if (!menge && schaden)
            throw new Error('Bitte gib für beschädigtes Material die Rückgabemenge an.');
          return menge ? [{ positionId: item.id, menge, schaden }] : [];
        });
        if (!rueckgaben.length) throw new Error('Bitte trage mindestens eine Rückgabemenge ein.');
        const result = await request<VerleihErgebnis>(`${path}/${loan.id}`, {
          method: 'POST',
          body: { aktion: 'rueckgabe', etag: loan.etag, rueckgaben },
        });
        return returnResult('Rückgabe gespeichert.', result);
      },
    });
  if (loan.positionen.every((item) => item.zurueck === 0))
    actions.push({
      label: 'Ausleihe absagen',
      confirm: 'Ausleihe absagen und das Material wieder freigeben?',
      async run() {
        const result = await request<VerleihErgebnis>(`${path}/${loan.id}`, {
          method: 'POST',
          body: { aktion: 'stornieren', etag: loan.etag },
        });
        return returnResult('Ausleihe abgesagt.', result);
      },
    });
  return actions;
}

const metadata = [
  { key: 'entleiher', label: 'Person oder Gruppe', max: 200, required: true },
  { key: 'kontakt', label: 'Kontakt', max: 254 },
  { key: 'verantwortlich', label: 'Verantwortlich', max: 200 },
  { key: 'notizen', label: 'Notizen', max: 2000 },
] as const;

function loanForm(
  loan?: VerleihVorgang,
  material?: NonNullable<Field['choices']>,
  count = 0
): Action {
  let anfrageId: string | undefined;
  const fields: Field[] = [
    ...metadata.map(({ key, label, ...options }) => ({
      key,
      label,
      initial: loan?.[key],
      required: 'required' in options,
    })),
    { key: 'von', label: 'Ausleihe ab (JJJJ-MM-TT)', required: true, initial: loan?.von },
    { key: 'bis', label: 'Rückgabe bis (JJJJ-MM-TT)', required: true, initial: loan?.bis },
  ];
  const slots = Array.from({ length: count }, (_value, index) => index + 1);
  if (material) {
    for (const slot of slots) {
      fields.push(
        { key: `material-${slot}`, label: `Material ${slot}`, required: true, choices: material },
        { key: `menge-${slot}`, label: `Menge für Material ${slot}`, required: true }
      );
    }
  }
  return {
    label: loan ? 'Ausleihdaten bearbeiten' : 'Ausleihe eintragen',
    fields,
    async run(values) {
      const von = dateValue(values.von, 'Ausleihe ab');
      const bis = dateValue(values.bis, 'Rückgabe bis');
      if (bis < von) throw new Error('Die Rückgabe darf nicht vor der Ausleihe liegen.');
      const positionen = loan
        ? loan.positionen.map(({ varianteId, menge }) => ({ varianteId, menge }))
        : slots.map((slot) => {
            const value = values[`material-${slot}`];
            if (!value || !material?.some((choice) => choice.value === value)) {
              throw new Error(`Bitte Material ${slot} auswählen.`);
            }
            return {
              varianteId: Number(value),
              menge: whole(values[`menge-${slot}`], 1, 1_000_000, `Menge ${slot}`),
            };
          });
      if (new Set(positionen.map(({ varianteId }) => varianteId)).size !== positionen.length) {
        throw new Error('Bitte wähle jede Variante nur einmal aus.');
      }
      const body: VerleihInput = {
        von,
        bis,
        positionen,
        entleiher: stringValue(values.entleiher, 200, 'Person oder Gruppe', true),
        kontakt: stringValue(values.kontakt, 254, 'Kontakt'),
        verantwortlich: stringValue(values.verantwortlich, 200, 'Verantwortlich'),
        notizen: stringValue(values.notizen, 2000, 'Notizen'),
      };
      if (loan) {
        const result = await request<VerleihErgebnis>(`${path}/${loan.id}`, {
          method: 'PATCH',
          body: { ...body, etag: loan.etag },
        });
        return returnResult('Ausleihe gespeichert.', result);
      }
      anfrageId ??= newRequestId();
      const result = await request<VerleihErgebnis>(path, {
        method: 'POST',
        body: { ...body, anfrageId },
      });
      anfrageId = undefined;
      return returnResult('Ausleihe eingetragen.', result);
    },
  };
}

function overdue(loan: VerleihVorgang, now = new Date()): boolean {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now);
  return ['ausgegeben', 'genehmigt'].includes(loan.status) && loan.bis < today;
}

function labelFor(loan: VerleihVorgang): string {
  return overdue(loan) ? 'Überfällig' : states[loan.status];
}

function loanSection(loan: VerleihVorgang): Section {
  const actions = returnActions(loan);
  if (loan.status === 'ausgegeben') actions.push(loanForm(loan));
  if (loan.mailOffen)
    actions.push({
      label: 'Offene E-Mails erneut senden',
      confirm: 'Die noch offenen E-Mails jetzt senden?',
      async run() {
        const result = await request<VerleihErgebnis>(`${path}/${loan.id}/versand`, {
          method: 'POST',
          body: {},
        });
        return result.mailGesendet
          ? 'E-Mails versandt.'
          : 'Eine E-Mail konnte weiterhin nicht versandt werden.';
      },
    });
  return {
    title: loan.entleiher,
    description: `${labelFor(loan)} · ${period(loan.von, loan.bis)}`,
    rows: [
      ...loan.positionen.map((item) => ({
        title: item.bezeichnung,
        subtitle: `${item.zurueck} von ${item.menge} zurück`,
      })),
      ...metadata
        .filter(({ key }) => key !== 'entleiher' && loan[key])
        .map(({ key, label }) => ({ title: label, subtitle: loan[key] })),
      ...(loan.verlauf.length
        ? [
            {
              title: 'Verlauf',
              open: async () => ({
                title: 'Verlauf',
                rows: loan.verlauf.map(({ am, von, text }) => ({
                  title: text,
                  subtitle: `${dateTime(am)} · ${von}`,
                })),
              }),
            },
          ]
        : []),
    ],
    actions,
  };
}

interface VerleihEinstellung {
  materialwart: string;
  etag: string;
  konten: { name: string; login: string }[];
}

async function materialwart(): Promise<Section> {
  const url = `${path}/einstellung`;
  const settings = await request<VerleihEinstellung>(url);
  const konten = [
    { label: 'Kein Materialwart', value: '' },
    ...settings.konten.map(({ name, login }) => ({ label: name, value: login })),
  ];
  return {
    title: 'Materialwart',
    rows: [
      {
        title: 'Stammeskonto',
        subtitle:
          konten.find(({ value }) => value === settings.materialwart)?.label ??
          settings.materialwart,
      },
    ],
    actions: [
      {
        label: 'Materialwart festlegen',
        fields: [
          {
            key: 'materialwart',
            label: 'Stammeskonto',
            initial: settings.materialwart,
            choices: konten,
          },
        ],
        async run(values) {
          const value = values.materialwart ?? '';
          if (!konten.some((konto) => konto.value === value))
            throw new Error('Bitte ein Stammeskonto auswählen.');
          await request(url, {
            method: 'PATCH',
            body: { materialwart: value, etag: settings.etag },
          });
          return 'Materialwart gespeichert.';
        },
      },
    ],
  };
}

async function newLoan(): Promise<Section> {
  const inventory = await request<InventarArtikel[]>(inventurPath);
  const material = inventory.flatMap((item) =>
    item.varianten
      .filter(({ bestand }) => bestand > 0)
      .map((variant) => ({
        value: String(variant.id),
        label: [item.bezeichnung, variant.bezeichnung, `${variant.bestand} ${item.einheit}`]
          .filter(Boolean)
          .join(' · '),
      }))
  );
  return {
    title: 'Ausleihe eintragen',
    empty: material.length ? undefined : 'In der Inventur ist kein Bestand erfasst.',
    rows: [],
    actions: material.length
      ? [
          loanForm(undefined, material, 1),
          ...(material.length > 1
            ? [
                {
                  label: 'Mehrere Materialien ausleihen',
                  fields: [
                    {
                      key: 'positionen',
                      label: 'Anzahl der verschiedenen Artikel oder Varianten',
                      required: true,
                    },
                  ],
                  async run(values: Record<string, string>) {
                    const count = whole(
                      values.positionen,
                      2,
                      Math.min(material.length, 60),
                      'Positionen'
                    );
                    return {
                      title: 'Ausleihe mit mehreren Materialien',
                      rows: [],
                      actions: [loanForm(undefined, material, count)],
                    };
                  },
                },
              ]
            : []),
        ]
      : [],
  };
}

const loanFilters = { offen: 'Offen', ueberfaellig: 'Überfällig', verlauf: 'Verlauf', alle: 'Alle' };

export function matchesLoan(
  loan: VerleihVorgang, filter: string, search: string, now = new Date()
): boolean {
  const open = loan.status === 'genehmigt' || loan.status === 'ausgegeben';
  const matchingStatus = filter === 'alle'
    || (filter === 'offen' && open)
    || (filter === 'ueberfaellig' && overdue(loan, now))
    || (filter === 'verlauf' && ['abgeschlossen', 'abgelehnt', 'zurueckgezogen'].includes(loan.status));
  return matchingStatus && [loan.entleiher, loan.verantwortlich, ...loan.positionen.map(({ bezeichnung }) => bezeichnung)]
    .join(' ').toLocaleLowerCase('de').includes(search.trim().toLocaleLowerCase('de'));
}

async function loans(filter = 'offen', search = '', filtered = false): Promise<Section> {
  const { vorgaenge, darfEinrichten } = await request<VerleihUebersicht>(path);
  const rows: Row[] = vorgaenge.filter((loan) => matchesLoan(loan, filter, search)).map((loan) => ({
    title: loan.entleiher,
    subtitle: period(loan.von, loan.bis),
    detail: labelFor(loan),
    async open() {
      const overview = await request<VerleihUebersicht>(path);
      const current = overview.vorgaenge.find(({ id }) => id === loan.id);
      if (!current) throw new Error('Diese Ausleihe gibt es nicht mehr.');
      return loanSection(current);
    },
  }));
  return {
    title: filtered ? 'Ausleihsuche' : undefined,
    reload: () => loans(filter, search, filtered),
    rows: [...(!filtered && darfEinrichten ? [{ title: 'Materialwart', open: materialwart }] : []), ...rows],
    actions: filtered ? [] : [
      { label: 'Ausleihe eintragen', run: newLoan },
      {
        label: 'Ausleihen suchen und filtern',
        fields: [
          { key: 'suche', label: 'Person, Gruppe oder Material' },
          { key: 'status', label: 'Status', initial: filter, choices: choices(loanFilters) },
        ],
        async run(values) {
          return loans(values.status || 'offen', values.suche ?? '', true);
        },
      },
    ],
    empty: 'Keine passenden Ausleihen.',
  };
}

export async function verleih(): Promise<Section> {
  return loans();
}
