import { describe, expect, test } from 'bun:test';
import type { StaffBeleg } from 'api/lib/beleg-model';
import type { Beitrag } from 'api/lib/beitraege-model';
import type { KostenstelleStatistik } from 'api/lib/kostenstellen-model';
import type { AbrechnungSession } from 'api/lib/abrechnung-session';
import { onlyOwnContributions } from './contributions';
import { sphereShares } from './cost-centres';
import { money } from './index';
import { receiptPatch } from './receipt-form';
import { receiptActions } from './receipts';
import { editedSession } from './settlement-inputs';
import { evidenceAmount } from './settlement-bookings';
import { textPdf } from '../pdf';

const receipt: StaffBeleg = {
  id: '84',
  etag: '"original"',
  art: 'Ausgabe',
  shop: 'Bäckerei',
  date: '2026-02-25',
  amountCent: 123450,
  paidBy: 'Mila Beispiel',
  payout: true,
  aktion: 'Frühlingslager',
  kostenstelle: '',
  kategorie: '',
  note: '',
  status: 'Abgelehnt',
  reviewNote: 'Bitte Zweck ergänzen.',
  submittedBy: 'mila@example.org',
  submittedAt: '2026-02-26T14:00:00Z',
  hasImage: true,
  hasOriginal: false,
  isPdf: false,
  aiCheck: null,
  campflow: null,
  editable: true,
};

const editedReceipt = {
  shop: ' Bäckerei ',
  date: '2026-02-25',
  amount: '1.234,50 €',
  payment: 'auslage',
  paidBy: 'Mila Beispiel',
  kostenstelle: '',
  kategorie: '',
  note: 'Brot für die Gruppe',
};

describe('native Finanzmodule', () => {
  test('registriert alle sechs Module', () => {
    expect(Object.keys(money('account')).sort()).toEqual(
      ['abrechnung', 'beitraege', 'belege', 'eigenbeleg', 'kostenstellen', 'sphaeren']
    );
  });

  test('übernimmt Versionsstand und alte Zuordnung beim erneuten Einreichen', () => {
    expect(receiptPatch(receipt, editedReceipt, 'Eingereicht', '2026-03-01')).toEqual({
      art: 'Ausgabe',
      shop: 'Bäckerei',
      date: '2026-02-25',
      amountCent: 123450,
      paidBy: 'Mila Beispiel',
      payout: true,
      kostenstelle: '',
      kategorie: '',
      note: 'Brot für die Gruppe',
      status: 'Eingereicht',
      reviewNote: receipt.reviewNote,
      etag: '"original"',
    });
  });

  test('weist unmögliche Daten und unvollständige neue Zuordnungen ab', () => {
    expect(() => receiptPatch(receipt, { ...editedReceipt, date: '2026-02-30' }, 'Abgelehnt', '2026-03-01')).toThrow('Belegdatum');
    expect(() => receiptPatch(receipt, { ...editedReceipt, kostenstelle: 'Frühlingslager' }, 'Abgelehnt', '2026-03-01')).toThrow('Kostenstelle und Kategorie');
  });

  test('braucht eine ausdrückliche Zahlungsart und erfasst bei Einnahmen keine Auslage', () => {
    expect(() => receiptPatch(receipt, { ...editedReceipt, payment: '' }, 'Abgelehnt', '2026-03-01')).toThrow('wie bezahlt');
    expect(receiptPatch({ ...receipt, art: 'Einnahme' }, editedReceipt, 'Abgelehnt', '2026-03-01'))
      .toMatchObject({ payout: false, paidBy: '' });
  });

  test('bietet bei schreibgeschützten oder angenommenen Belegen keine Änderungen an', () => {
    expect(receiptActions({ ...receipt, readOnly: true })).toEqual([]);
    expect(receiptActions({ ...receipt, status: 'Angenommen' })).toEqual([]);
    expect(receiptActions({ ...receipt, editable: false })).toEqual([]);
    expect(receiptActions(receipt).map(({ label }) => label)).toContain('Erneut einreichen');
  });

  test('zählt bei identischen Zahlernamen nur die vom Server bestätigten eigenen Beiträge', () => {
    const fee: Beitrag = {
      id: 'a', reference: '', description: 'Lager', batchId: null, costUnit: null,
      category: null, payer: 'Mila Beispiel', payerId: null, paymentMethod: null,
      date: '2026-01-03', amountCent: 500, dueCent: 500, paidCent: 0, openCent: 500,
      status: 'unpaid', paidAt: null,
    };
    const data = {
      loadedAt: '2026-01-03T11:00:00Z',
      batches: [],
      fees: [fee, { ...fee, id: 'b' }, { ...fee, id: 'c' }],
    };
    expect(onlyOwnContributions({ ...data, ich: { a: true, b: false } })).toEqual([fee]);
    expect(onlyOwnContributions({ ...data, ich: null })).toEqual([]);
  });

  test('rechnet Sphären aus den zugehörigen Kategorien und behält negative Ausgaben', () => {
    const sums = { incomeCent: 1000, expensesCent: -300, balanceCent: 700, openIncomeCent: 100, openExpensesCent: 0, bookings: 2 };
    const centre: KostenstelleStatistik = {
      id: 'cun_1', name: 'Lager', color: null, archived: false, years: [2026], yearTotals: [],
      ...sums,
      categories: [
        { ...sums, id: 'cat_1', name: 'Verpflegung', sphere: 'purpose', yearTotals: [] },
        { ...sums, id: 'cat_2', name: '', sphere: null, yearTotals: [] },
      ],
    };
    expect(sphereShares([centre], 'purpose').map(({ sums: subtotal }) => subtotal)).toEqual([sums]);
    expect(sphereShares([centre], 'ohne')[0]?.categories).toEqual([centre.categories[1]]);
    expect(sphereShares([centre], 'assets')).toEqual([]);
  });

  test('behält Eingaben anderer Ansichten bei einer Änderung der persönlichen Abrechnung', () => {
    const session: AbrechnungSession = {
      zusatztag: true, excluded: { abc: true }, extra: [], betreuer: {}, plz: {}, leihgebuehren: {},
      kjr: { ort: 'München', plz: '80331', beginn: '11:00', ende: '12:00' },
      deckblatt: { vorkalkulation: 'Mila', kalkulation: 'Toni' },
      betraege: { beleg: 50 },
      kurzbeschreibung: { einleitung: 'Altes Ziel', tage: [{ datum: '2026-02-25', bloecke: [] }] },
    };
    expect(editedSession(session, { ort: 'Rosenheim', einleitung: 'Neues Ziel', kalkulation: '' }, true)).toEqual({
      ...session,
      kjr: { ...session.kjr, ort: 'Rosenheim' },
      deckblatt: { ...session.deckblatt, kalkulation: '' },
      kurzbeschreibung: { ...session.kurzbeschreibung, einleitung: 'Neues Ziel' },
    });
    expect(editedSession(session, { einleitung: 'Neues Ziel' }, false)).toEqual(session);
  });
});

describe('Belegprüfung und Abrechnung', () => {
  test('zeigt Annahme und Ablehnung nur der Kasse', () => {
    const submitted = { ...receipt, status: 'Eingereicht' } satisfies StaffBeleg;
    expect(receiptActions(submitted).map(({ label }) => label)).not.toContain('Beleg annehmen');
    expect(receiptActions(submitted, true).slice(0, 2).map(({ label }) => label))
      .toEqual(['Beleg annehmen', 'Beleg ablehnen']);
    expect(receiptActions(submitted, true)[1]?.fields?.[0]?.required).toBe(true);
    expect(receiptActions({ ...submitted, readOnly: true }, true)).toEqual([]);
  });

  test('bietet bei angenommenen Belegen nur der Kasse die Übertragung an', () => {
    const accepted = { ...receipt, status: 'Angenommen', editable: false,
      kostenstelle: 'Frühlingslager', kategorie: 'Verpflegung' } satisfies StaffBeleg;
    expect(receiptActions(accepted)).toEqual([]);
    expect(receiptActions(accepted, true).map(({ label }) => label))
      .toEqual(['Annahme zurücknehmen', 'Nach CampFlow übertragen', 'Beleg löschen']);
    expect(receiptActions({ ...accepted, kategorie: '' }, true).map(({ label }) => label))
      .not.toContain('Nach CampFlow übertragen');
  });

  test('behält beim Überschreiben des Buchungsbetrags die Art der Buchung', () => {
    expect(evidenceAmount('12,50', -99)).toBe(-1250);
    expect(evidenceAmount('12,50', 99)).toBe(1250);
    expect(evidenceAmount('0,00', -99)).toBe(0);
    expect(() => evidenceAmount('keine Angabe', 99)).toThrow('Betrag');
  });

  test('erzeugt ein durchsuchbares PDF mit korrekten Objektpositionen', () => {
    const pdf = textPdf('Belege', ['Bäckerei (Original) · 1,20 €', ...Array(49).fill('weiter')]);
    expect(pdf).toContain('/Count 2');
    expect(pdf).toContain('B\\344ckerei \\(Original\\) \\267 1,20 \\200');
    const startxref = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
    expect(pdf.slice(startxref, startxref + 4)).toBe('xref');
    const objectOffsets = pdf.slice(startxref).split('\n').slice(3, 10);
    for (const [index, entry] of objectOffsets.entries()) {
      expect(pdf.slice(Number(entry.slice(0, 10)))).toStartWith(`${index + 1} 0 obj`);
    }
  });
});
