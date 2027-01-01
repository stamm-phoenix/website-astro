import type { Abrechnung, Nachweis } from 'api/lib/abrechnung';
import type { AktionArt } from 'api/lib/aktionen-model';
import type { CampflowEvent } from 'api/lib/campflow';
import type { Kostenstelle } from 'api/lib/kostenstellen-model';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { campflowStand, date, euro, join } from './format';
import { settlementInputs } from './settlement-inputs';

type Event = CampflowEvent & AktionArt;

function evidenceRow(entry: Nachweis): Row {
  const title = entry.description || entry.category || 'Buchung';
  return {
    title,
    detail: euro(entry.cent),
    subtitle: join(date(entry.date), entry.receiptNumber),
    open: async () => ({
      title,
      description: join(date(entry.date), entry.type),
      rows: [
        { title: 'Betrag', detail: euro(entry.cent) },
        { title: 'Kategorie', subtitle: entry.category },
        ...(entry.receiptNumber ? [{ title: 'Belegnummer', detail: entry.receiptNumber }] : []),
        ...(entry.paidBy ? [{ title: 'Ausgelegt von', subtitle: entry.paidBy }] : []),
      ],
    }),
  };
}

async function selectCostUnit(path: string): Promise<Section> {
  const units = await request<Kostenstelle[]>('/api/intern/kostenstellen');
  return {
    title: 'Kostenstelle wählen',
    rows: units.map((unit) => ({
      title: unit.name,
      subtitle: unit.archived ? 'Archiviert' : undefined,
      open: () => report(path, unit.id),
    })),
    empty: 'Keine Kostenstellen gefunden.',
  };
}

async function report(path: string, unit = '', refresh = false): Promise<Section> {
  const query = [unit ? `kostenstelle=${encodeURIComponent(unit)}` : '', refresh ? 'refresh=true' : ''].filter(Boolean).join('&');
  const data = await request<Abrechnung>(query ? `${path}?${query}` : path);
  const { bilanz } = data;
  return {
    title: 'Abrechnungsübersicht',
    description: join(data.costUnit.name, campflowStand(data.exportedAt)),
    rows: [
      { title: 'Einnahmen', detail: euro(bilanz.incomeCent) },
      { title: 'Ausgaben', detail: euro(bilanz.expenseCent) },
      { title: 'Saldo', detail: euro(bilanz.resultCent) },
      {
        title: 'Einzelnachweise',
        detail: String(bilanz.entryCount),
        open: async () => ({
          title: 'Einzelnachweise',
          rows: data.nachweise.map(evidenceRow),
          empty: 'Keine Buchungen vorhanden.',
        }),
      },
      ...(!data.event.keineAktion ? [{
        title: 'Teilnehmende',
        detail: String(data.persons.length),
        open: async () => ({
          title: 'Teilnehmende',
          rows: data.persons.map((person) => ({
            title: `${person.firstName} ${person.lastName}`.trim(),
            subtitle: join(data.event.zuschussfaehig && person.betreuer ? 'Betreuung' : undefined, data.ich?.includes(person.id) ? 'Ich' : undefined),
          })),
          empty: 'Keine bestätigten Teilnehmenden.',
        }),
      }] : []),
    ],
    actions: [{ label: 'Aus CampFlow neu laden', run: () => report(path, unit, true) }],
  };
}

function eventRow(event: Event): Row {
  const period = date(event.start_date) === date(event.end_date)
    ? date(event.start_date)
    : [date(event.start_date), date(event.end_date)].filter(Boolean).join(' – ');
  const path = `/api/intern/abrechnung/${encodeURIComponent(event.id)}`;
  return {
    title: event.title,
    subtitle: period,
    open: async () => ({
      title: event.title,
      description: period,
      rows: [
        { title: 'Abrechnungsübersicht', open: () => report(path) },
        { title: 'Andere Kostenstelle abrechnen', open: () => selectCostUnit(path) },
        { title: 'Meine Eingaben', open: () => settlementInputs(path, event.zuschussfaehig && !event.keineAktion) },
      ],
    }),
  };
}

export async function settlements(): Promise<Section> {
  const events = await request<Event[]>('/api/intern/aktionen');
  const ordered = [...events].sort((a, b) =>
    (b.start_date ?? '').localeCompare(a.start_date ?? '') || a.title.localeCompare(b.title, 'de')
  );
  const archived = ordered.filter((event) => event.archived);
  return {
    rows: [
      ...ordered.filter((event) => !event.archived).map(eventRow),
      ...(archived.length ? [{
        title: 'Archivierte Aktionen',
        open: async () => ({ title: 'Archivierte Aktionen', rows: archived.map(eventRow) }),
      }] : []),
    ],
    empty: 'Keine Aktionen zur Abrechnung vorhanden.',
  };
}
