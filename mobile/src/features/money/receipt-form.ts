import type { BelegArt, StaffBeleg, BelegStatus } from 'api/lib/beleg-model';
import type { BelegInput } from 'api/lib/validation/beleg';
import { parseEuroToCent } from '../../modules/generated/web/src/lib/belege';
import type { Field } from '../model';
import { today, validDay } from './format';

const paymentChoices = [
  { label: 'Der Stamm hat bezahlt', value: 'stamm' },
  { label: 'Auslage erstatten', value: 'auslage' },
  { label: 'Umbuchung aufs Sparbuch', value: 'sparbuch' },
];

export type ReceiptDetails = Pick<StaffBeleg, 'art' | 'shop' | 'date' | 'amountCent' |
  'paidBy' | 'payout' | 'aktion' | 'kostenstelle' | 'kategorie' | 'note' | 'reviewNote' | 'etag'>;

export function emptyReceipt(art: BelegArt): ReceiptDetails {
  return {
    art, etag: '', shop: '', date: today(), amountCent: 0, paidBy: '', payout: false,
    aktion: '', kostenstelle: '', kategorie: '', note: '', reviewNote: '',
  };
}

export function receiptFields(receipt: ReceiptDetails, create = false): Field[] {
  return [
    { key: 'shop', label: receipt.art === 'Einnahme' ? 'Geld erhalten von' : 'Geschäft', initial: receipt.shop, required: true },
    { key: 'date', label: 'Belegdatum', placeholder: 'JJJJ-MM-TT', initial: receipt.date, required: true },
    { key: 'amount', label: 'Betrag in €', initial: receipt.amountCent ? (receipt.amountCent / 100).toFixed(2).replace('.', ',') : '', required: true },
    ...(receipt.art === 'Ausgabe' ? [
      {
        key: 'payment',
        label: 'Wie wurde bezahlt?',
        choices: paymentChoices,
        required: true,
        initial: create ? '' : receipt.payout ? (receipt.paidBy.trim() === 'Sparbuch' ? 'sparbuch' : 'auslage') : 'stamm',
      },
      { key: 'paidBy', label: 'Ausgelegt von', initial: receipt.paidBy === 'Sparbuch' ? '' : receipt.paidBy },
    ] : []),
    { key: 'kostenstelle', label: 'Kostenstelle', initial: receipt.kostenstelle, required: !receipt.aktion },
    { key: 'kategorie', label: 'Kategorie', initial: receipt.kategorie, required: !receipt.aktion },
    { key: 'note', label: 'Bemerkung', initial: receipt.note, multiline: true },
  ];
}

function field(value: string | undefined, label: string, maxLength: number): string {
  const text = value?.trim().replace(/\s+/g, ' ') ?? '';
  if (text.length > maxLength) throw new Error(`${label} darf höchstens ${maxLength} Zeichen lang sein.`);
  return text;
}

export function receiptPatch(
  receipt: ReceiptDetails,
  values: Record<string, string>,
  status: BelegStatus,
  lastDay: string = today()
): Omit<BelegInput, 'aktion'> & { etag: string } {
  const shop = field(values.shop, 'Der Name', 100);
  if (!shop) throw new Error('Bitte gib an, von wem der Beleg stammt.');
  const day = values.date?.trim() ?? '';
  if (!validDay(day, lastDay)) throw new Error('Bitte gib ein gültiges Belegdatum im Format JJJJ-MM-TT an.');
  const amountCent = parseEuroToCent(values.amount ?? '');
  if (amountCent === null || amountCent > 1_000_000) {
    throw new Error('Bitte gib einen Betrag über 0 € und bis 10.000 € an.');
  }
  const kostenstelle = field(values.kostenstelle, 'Die Kostenstelle', 120);
  const kategorie = field(values.kategorie, 'Die Kategorie', 120);
  if ((!receipt.aktion || kostenstelle || kategorie) && (!kostenstelle || !kategorie)) {
    throw new Error('Bitte ergänze Kostenstelle und Kategorie.');
  }
  const payout = receipt.art === 'Ausgabe' && (values.payment === 'auslage' || values.payment === 'sparbuch');
  if (receipt.art === 'Ausgabe' && !paymentChoices.some(({ value }) => value === values.payment)) {
    throw new Error('Bitte wähle, wie bezahlt wurde.');
  }
  const paidBy = payout ? (values.payment === 'sparbuch' ? 'Sparbuch' : field(values.paidBy, 'Der Name', 100)) : '';
  if (payout && !paidBy) throw new Error('Bitte gib an, wer das Geld ausgelegt hat.');

  const reviewNote = field(values.reviewNote ?? receipt.reviewNote, 'Die Bemerkung der Kasse', 1000);
  if (status === 'Abgelehnt' && !reviewNote) throw new Error('Bitte begründe, warum der Beleg abgelehnt wird.');
  return {
    art: receipt.art,
    shop,
    date: day,
    amountCent,
    paidBy,
    payout,
    kostenstelle,
    kategorie,
    note: field(values.note, 'Die Bemerkung', 1000),
    status,
    reviewNote,
    etag: receipt.etag,
  };
}
