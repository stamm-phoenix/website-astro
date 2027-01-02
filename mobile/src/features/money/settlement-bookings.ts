import type { Abrechnung } from 'api/lib/abrechnung';
import {
  bilanzMitBetraegen, bilanzMitLeihgebuehren, leihgebuehren, nachweiseMitBetraegen, nachweiseMitLeihgebuehren,
} from '../../modules/generated/web/src/lib/abrechnungRechnung';
import type { NachweisZeile } from '../../modules/generated/web/src/lib/abrechnungRechnung';
import { countNights } from '../../modules/generated/web/src/lib/kjrZuschuss';
import { parseEuroToCent } from '../../modules/generated/web/src/lib/belege';
import type { Row, Section } from '../model';
import { date, euro, join, today } from './format';
import { pdfAction } from '../pdf';
import { campflowImage } from './receipt-files';
import { natural, sessionEditor } from './settlement-session';
import type { SessionEditor } from './settlement-session';

export function settlementAmounts(data: Abrechnung, editor: SessionEditor): {
  balance: ReturnType<typeof bilanzMitLeihgebuehren>;
  fees: ReturnType<typeof leihgebuehren>;
  days: number;
  entries: NachweisZeile[];
} {
  const { event } = data;
  const { session } = editor.saved;
  const days = Math.max(1, countNights(event.start_date, event.end_date) +
    Number(event.zuschussfaehig && session.zusatztag));
  const fees = leihgebuehren(data.leihgebuehren, session.leihgebuehren, days);
  const booked = nachweiseMitBetraegen(data.nachweise, session.betraege);
  return {
    days, fees,
    balance: bilanzMitLeihgebuehren(bilanzMitBetraegen(data.bilanz, booked), fees.totalCent),
    entries: nachweiseMitLeihgebuehren(booked, fees.totalCent, today()),
  };
}

export async function feeSection(path: string, data: Abrechnung): Promise<Section> {
  const editor = await sessionEditor(path);
  const { session } = editor.saved;
  const { fees, days } = settlementAmounts(data, editor);
  return {
    title: 'Leihgebühren',
    reload: () => feeSection(path, data),
    rows: [
      ...fees.positions.map((position): Row => ({
        title: position.name,
        subtitle: `${position.count} × ${position.days} Tage · ${euro(position.priceCent)} pro Tag`,
        detail: euro(position.cent),
        actions: !editor.editable ? [] : [{
          label: 'Anzahl und Tage bearbeiten',
          fields: [
            { key: 'count', label: 'Anzahl', initial: String(position.count) },
            { key: 'days', label: 'Tage', initial: session.leihgebuehren[position.id]?.days?.toString(),
              placeholder: String(days) },
          ],
          run: (values) => editor.save({
            ...session,
            leihgebuehren: {
              ...session.leihgebuehren,
              [position.id]: { count: natural(values.count, 9999, 'Die Anzahl') ?? 0, days: natural(values.days, 9999, 'Die Anzahl der Tage') },
            },
          }),
        }],
      })),
      { title: 'Summe', detail: euro(fees.totalCent) },
    ],
    actions: [
      ...(editor.editable && Object.keys(session.leihgebuehren).length ? [{
        label: 'Leihgebühren zurücksetzen',
        confirm: 'Alle Mengen und Tage zurücksetzen?',
        run: () => editor.save({ ...session, leihgebuehren: {} }),
      }] : []),
      pdfAction('Leihgebühren als PDF', 'Materialleihgebühren', `Leihgebühren-${data.event.title}`,
        [data.event.title, '', ...fees.positions.filter(({ count }) => count > 0).map((position) =>
          `${position.name}  ${position.count} × ${position.days} Tage à ${euro(position.priceCent)}  ${euro(position.cent)}`),
        '', `Summe: ${euro(fees.totalCent)}`, 'Kategorie: Unterkunft · Ausgelegt von: Sparbuch']),
    ],
  };
}

export function evidenceAmount(text: string, previous: number): number {
  const trimmed = text.trim();
  if (/^0+(?:[,.]0{1,2})?$/.test(trimmed)) return 0;
  const value = parseEuroToCent(trimmed);
  if (value === null) throw new Error('Bitte gib einen Betrag wie 12,30 ein.');
  return previous < 0 ? -value : value;
}

function evidenceDetail(path: string, data: Abrechnung, editor: SessionEditor, entry: NachweisZeile): Section {
  const { session } = editor.saved;
  const title = entry.description || entry.category || 'Buchung';
  const original = entry.originalCent ?? entry.cent;
  return {
    title,
    description: join(date(entry.date), entry.type),
    reload: async () => {
      const current = await sessionEditor(path);
      const fresh = settlementAmounts(data, current).entries.find(({ key }) => key === entry.key);
      return fresh ? evidenceDetail(path, data, current, fresh) : evidenceSection(path, data);
    },
    rows: [
      { title: 'Betrag', detail: euro(entry.cent) },
      ...(entry.originalCent !== undefined ? [{ title: 'Betrag in CampFlow', detail: euro(original) }] : []),
      { title: 'Kategorie', subtitle: entry.category },
      ...(entry.receiptNumber ? [{
        title: 'Belegnummer', detail: entry.receiptNumber,
        imagePath: `/api/intern/abrechnung/belege/${encodeURIComponent(entry.receiptNumber)}/bild`,
      }] : []),
      ...(entry.paidBy ? [{ title: 'Ausgelegt von', subtitle: entry.paidBy }] : []),
    ],
    actions: [
      ...(editor.editable && !entry.virtual ? [{
        label: 'Betrag bearbeiten',
        fields: [{ key: 'amount', label: original < 0 ? 'Ausgabe in €' : 'Einnahme in €',
          required: true, initial: (Math.abs(entry.cent) / 100).toFixed(2).replace('.', ',') }],
        run: ({ amount }: Record<string, string>) => {
          const cent = evidenceAmount(amount ?? '', original);
          const betraege = { ...session.betraege };
          if (cent === original) delete betraege[entry.key];
          else betraege[entry.key] = cent;
          return editor.save({ ...session, betraege });
        },
      }] : []),
      ...(entry.receiptNumber ? [campflowImage(entry.receiptNumber)] : []),
    ],
  };
}

export async function evidenceSection(path: string, data: Abrechnung, type = ''): Promise<Section> {
  const editor = await sessionEditor(path);
  const { session } = editor.saved;
  const { entries } = settlementAmounts(data, editor);
  const visible = entries.filter((entry) => type === 'income' ? entry.cent > 0 : type === 'expenses' ? entry.cent < 0 : true);
  return {
    title: 'Einzelnachweise',
    reload: () => evidenceSection(path, data, type),
    rows: visible.map((entry) => ({
      title: entry.description || entry.category || 'Buchung',
      detail: euro(entry.cent),
      subtitle: join(date(entry.date), entry.receiptNumber, entry.category),
      open: async () => {
        const current = await sessionEditor(path);
        const fresh = settlementAmounts(data, current).entries.find(({ key }) => key === entry.key);
        return evidenceDetail(path, data, current, fresh ?? entry);
      },
    })),
    empty: 'Keine Buchungen vorhanden.',
    actions: [
      {
        label: 'Einnahmen oder Ausgaben wählen',
        fields: [{ key: 'type', label: 'Buchungen', initial: type, choices: [
          { value: '', label: 'Alle' }, { value: 'income', label: 'Einnahmen' }, { value: 'expenses', label: 'Ausgaben' },
        ] }],
        run: ({ type }) => evidenceSection(path, data, type),
      },
      ...(editor.editable && Object.keys(session.betraege).length ? [{
        label: 'Beträge zurücksetzen',
        confirm: 'Alle geänderten Beträge auf die Beträge aus CampFlow zurücksetzen?',
        run: () => editor.save({ ...session, betraege: {} }),
      }] : []),
      pdfAction('Liste als PDF', 'Einzelnachweise', `Einzelnachweise-${data.event.title}`,
        [data.event.title, '', ...visible.map((entry) => join(date(entry.date), entry.receiptNumber,
          entry.category, entry.description, euro(entry.cent)))]),
    ],
  };
}
