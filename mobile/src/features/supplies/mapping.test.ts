import { describe, expect, test } from 'bun:test';
import type { EssenPlanungUebersicht } from 'api/lib/essen-validation';
import type { InventarArtikel } from 'api/lib/inventur-model';
import type { SammelAktion, SammelBestellung } from 'api/lib/sammelbestellung-model';
import type { VerleihVorgang } from 'api/lib/verleih-model';
import { supplies } from './index';
import { dateValue } from './fields';
import { articleInput, countedStock, matchesArticle } from './inventur';
import { campaignStatus, euroCents, orderSection, statusUpdate } from './orders';
import { managedPlanSection } from './steuerung';
import { returnActions } from './verleih';

const article: InventarArtikel = {
  id: 8,
  etag: '"8"',
  bezeichnung: 'Kluft',
  kategorie: 'kleidung',
  einheit: 'Stück',
  lagerort: 'Regal 2',
  zustand: 'gut',
  zubehoer: '',
  fehlend: '',
  notizen: '',
  varianten: [
    { id: 9, bezeichnung: 'M', bestand: 12, gezaehltAm: null, gezaehltVon: null },
    { id: 10, bezeichnung: 'L', bestand: 3, gezaehltAm: null, gezaehltVon: null },
  ],
  bestand: 15,
  updatedAt: '2026-01-01T10:00:00Z',
  updatedBy: 'Beispiel',
};

const order: SammelBestellung = {
  id: 'order',
  etag: '"2"',
  campaignId: 'campaign',
  name: 'Beispiel',
  email: 'example@example.com',
  items: [{ name: 'Kluft', reference: 'stamm-kluft', quantity: 2, variant: 'M' }],
  notes: '',
  status: 'Bestellt',
  submitted: true,
  paid: true,
  delivered: false,
  totalCents: 5399,
};
const campaign: SammelAktion = {
  id: 'campaign',
  etag: '"1"',
  title: 'Winterbestellung',
  description: '',
  startsAt: '2026-01-01T12:00:00.000Z',
  endsAt: '2026-01-02T12:00:00.000Z',
  catalog: [],
  archived: false,
};

test('supplies registers each staff module', () => {
  expect(Object.keys(supplies('staff')).sort()).toEqual([
    'essensplanung-steuerung',
    'essensplanung-zutaten',
    'essensplanungen',
    'inventur',
    'sammelbestellungen',
    'verleih',
  ]);
});

test('calendar input rejects an impossible date', () => {
  expect(dateValue('2028-02-29', 'Datum')).toBe('2028-02-29');
  expect(() => dateValue('2027-02-29', 'Datum')).toThrow('gültiges Datum');
});

describe('Inventur', () => {
  test('counts every existing variant including a stock of zero', () => {
    expect(countedStock(article, { 'bestand-9': '0', 'bestand-10': '4' })).toEqual({
      varianten: [
        { id: 9, bestand: 0 },
        { id: 10, bestand: 4 },
      ],
    });
    expect(() => countedStock(article, { 'bestand-9': ' ' })).toThrow();
    expect(() => countedStock(article, { 'bestand-9': '1,5', 'bestand-10': '4' })).toThrow();
  });

  test('searches variant names and can filter for missing parts', () => {
    expect(matchesArticle(article, { suche: ' m ', kategorie: 'kleidung' })).toBe(true);
    expect(matchesArticle(article, { zustand: 'fehlt' })).toBe(false);
    expect(matchesArticle({ ...article, fehlend: 'Knopf' }, { zustand: 'fehlt' })).toBe(true);
  });

  test('article edits preserve stock and existing variant IDs', () => {
    const values = {
      bezeichnung: 'Kluft',
      einheit: 'Stück',
      kategorie: 'kleidung',
      zustand: 'gut',
      'variante-9': 'M',
      'variante-10': 'L',
      varianten: 'S',
    };
    expect(articleInput(article, values).varianten).toEqual([
      { id: 9, bezeichnung: 'M', bestand: 12 },
      { id: 10, bezeichnung: 'L', bestand: 3 },
      { id: null, bezeichnung: 'S', bestand: 0 },
    ]);
    expect(articleInput(article, { ...values, entfernen: 'L', 'edit-bestand-9': '0' }).varianten).toEqual([
      { id: 9, bezeichnung: 'M', bestand: 0 },
      { id: null, bezeichnung: 'S', bestand: 0 },
    ]);
    expect(() => articleInput(article, { ...values, varianten: 'm' })).toThrow(
      'eigene Bezeichnung'
    );
  });
});

describe('Sammelbestellungen', () => {
  test('campaign accepts orders from its start up to its deadline', () => {
    expect(campaignStatus(campaign, new Date(campaign.startsAt))).toBe('Offen');
    expect(campaignStatus(campaign, new Date(campaign.endsAt))).toBe('Geschlossen');
    expect(campaignStatus({ ...campaign, archived: true }, new Date(campaign.startsAt))).toBe(
      'Archiviert'
    );
  });

  test('uses the exact number of cents and accepts explicitly free orders', () => {
    expect(euroCents('53,99')).toBe(5399);
    expect(euroCents('0')).toBe(0);
    expect(euroCents('')).toBeNull();
    expect(() => euroCents('1,005')).toThrow();
    expect(() => euroCents('100000,01')).toThrow();
  });

  test('a locked CampFlow order preserves amount and a payment with an unclear status', () => {
    const locked: SammelBestellung = {
      ...order,
      payment: {
        locked: true,
        state: 'uncertain',
        reference: null,
        requestSentAt: null,
        paymentMarkedAt: null,
      },
    };
    expect(
      statusUpdate(locked, { status: 'Eingetroffen', paid: 'no', total: '12', delivered: 'yes' })
    ).toEqual({
      etag: order.etag,
      status: 'Eingetroffen',
      paid: true,
      totalCents: 5399,
      delivered: true,
    });
    expect(() => statusUpdate(locked, { status: 'Storniert' })).toThrow();
    expect(() => statusUpdate(locked, { status: 'Bestellt', delivered: 'yes' })).toThrow();
    expect(orderSection(locked).rows.every((row) => row.actions === undefined)).toBe(true);
    expect(JSON.stringify(orderSection(locked))).not.toContain(order.email);
  });

  test('unsubmitted orders offer no status edits', () => {
    expect(orderSection({ ...order, submitted: false }).actions).toEqual([]);
  });
});

test('a material loan with partial returns stays returnable until closed', () => {
  const loan: VerleihVorgang = {
    id: 9,
    etag: '"9"',
    status: 'ausgegeben',
    entleiher: 'Wölflinge',
    kontakt: '',
    verantwortlich: '',
    von: '2026-04-14',
    bis: '2026-04-16',
    notizen: '',
    eingetragenVon: 'Beispiel',
    verlauf: [],
    mailOffen: 0,
    positionen: [
      { id: 41, artikelId: 8, varianteId: 9, bezeichnung: 'Kluft M', menge: 3, zurueck: 1 },
    ],
  };
  expect(returnActions(loan).map(({ label }) => label)).toEqual(['Rückgabe erfassen']);
  expect(returnActions({ ...loan, status: 'abgeschlossen' })).toEqual([]);
  expect(
    returnActions({ ...loan, positionen: [{ ...loan.positionen[0], zurueck: 0 }] }).map(
      ({ label }) => label
    )
  ).toContain('Ausleihe absagen');
});

test('the admin plan summary uses owner names without publishing their addresses or versions', () => {
  const plan: EssenPlanungUebersicht = {
    id: 1,
    etag: '"version"',
    name: 'Lager',
    ersterTag: '2026-07-14',
    letzterTag: '2026-07-16',
    erstelltAm: '2026-02-01T10:00:00Z',
    geaendertAm: '2026-03-01T10:00:00Z',
    besitzer: [{ name: 'Beispiel', email: 'example@example.com' }],
    mitglieder: 1,
    loeschtAm: null,
  };
  const rendered = JSON.stringify(managedPlanSection(plan));
  expect(rendered).toContain('Beispiel');
  expect(rendered).not.toContain(plan.besitzer[0].email!);
  expect(rendered).not.toContain('version');
});
