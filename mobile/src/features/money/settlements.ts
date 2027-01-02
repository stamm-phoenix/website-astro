import type { Abrechnung } from 'api/lib/abrechnung';
import type { Kostenstelle } from 'api/lib/kostenstellen-model';
import { request } from '../../connection/api';
import { abrechnungGroups } from '../../modules/generated/web/src/lib/abrechnungList';
import type { CampflowEvent as Event } from '../../modules/generated/web/src/lib/types/aktionen';
import { kjrFristStand } from '../../modules/generated/web/src/lib/kjrFristen';
import { countKjrPersons, countNights, kjrZuschuss } from '../../modules/generated/web/src/lib/kjrZuschuss';
import type { Row, Section } from '../model';
import { campflowStand, date, euro, join, today } from './format';
import { pdfAction } from '../pdf';
import { evidenceSection, feeSection, settlementAmounts } from './settlement-bookings';
import { settlementInputs } from './settlement-inputs';
import { participants, peopleSection } from './settlement-people';
import { scheduleSection } from './settlement-schedule';
import { sessionEditor } from './settlement-session';

async function selectCostUnit(path: string): Promise<Section> {
  const units = await request<Kostenstelle[]>('/api/intern/kostenstellen');
  return {
    title: 'Kostenstelle wählen',
    rows: [...units].sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, 'de')).map((unit) => ({
      title: unit.name,
      subtitle: unit.archived ? 'Archiviert' : undefined,
      open: () => report(path, unit.id),
    })),
    empty: 'Keine Kostenstellen gefunden.',
  };
}

async function report(path: string, unit = '', refresh = false): Promise<Section> {
  const query = [unit ? `kostenstelle=${encodeURIComponent(unit)}` : '', refresh ? 'refresh=true' : ''].filter(Boolean).join('&');
  const [data, editor] = await Promise.all([
    request<Abrechnung>(query ? `${path}?${query}` : path),
    sessionEditor(path),
  ]);
  const { event } = data;
  const deadline = event.zuschussfaehig ? kjrFristStand(event, today()) : null;
  const { session } = editor.saved;
  const { balance, fees, entries } = settlementAmounts(data, editor);
  const count = countKjrPersons(participants(data, session).filter(({ id }) => !session.excluded[id]));
  const nights = countNights(event.start_date, event.end_date);
  const grant = event.zuschussfaehig
    ? kjrZuschuss({ persons: count.subsidised, nights, zusatztag: session.zusatztag, resultCent: balance.resultCent })
    : null;
  const sums: Row[] = [
    { title: 'Einnahmen', detail: euro(balance.incomeCent),
      open: async () => ({ title: 'Einnahmen', rows: balance.income.map(({ category, cent }) => ({ title: category, detail: euro(cent) })) }) },
    { title: 'Ausgaben', detail: euro(balance.expenseCent),
      open: async () => ({ title: 'Ausgaben', rows: balance.expenses.map(({ category, cent }) => ({ title: category, detail: euro(cent) })) }) },
    { title: 'Saldo', detail: euro(balance.resultCent) },
    ...(grant ? [
      { title: 'KJR-Zuschuss', detail: euro(grant.eligibleCent), subtitle: `${count.subsidised} bezuschusste Personen an ${grant.days} Tagen` },
      { title: 'Ergebnis mit Zuschuss', detail: euro(grant.resultAfterCent) },
    ] : []),
  ];
  return {
    title: event.title,
    reload: () => report(path, unit),
    description: join(data.costUnit.name, campflowStand(data.exportedAt), deadline
      ? (deadline.tage < 0 ? `KJR-Abgabefrist am ${date(deadline.frist)} abgelaufen` : `KJR-Abgabe bis ${date(deadline.frist)}`)
      : undefined),
    rows: [
      ...sums,
      { title: 'Einzelnachweise', detail: String(entries.length), open: () => evidenceSection(path, data) },
      ...(!event.keineAktion ? [{ title: 'Teilnehmende', detail: String(count.total), open: () => peopleSection(path, data) }] : []),
      { title: 'Leihgebühren', detail: euro(fees.totalCent), open: () => feeSection(path, data) },
      ...(event.zuschussfaehig ? [{ title: 'Kurzbeschreibung', open: () => scheduleSection(path, data) }] : []),
      { title: 'Meine Eingaben', open: () => settlementInputs(path, event.zuschussfaehig && !event.keineAktion) },
      { title: 'Andere Kostenstelle', open: () => selectCostUnit(path) },
    ],
    actions: [
      { label: 'Aus CampFlow neu laden', run: () => report(path, unit, true) },
      ...(!event.keineAktion ? [{
        label: event.zuschussfaehig ? 'KJR-Zuschuss ausschalten' : 'KJR-Zuschuss einschalten',
        run: async () => {
          await request(`/api/intern/pflege/aktionen-zuschuss/${encodeURIComponent(event.id)}`, {
            method: 'PUT', body: { zuschussfaehig: !event.zuschussfaehig },
          });
          return 'KJR-Einstellung gespeichert.';
        },
      }] : []),
      ...(editor.editable && grant && nights > 0 ? [{
        label: session.zusatztag ? 'Zusatztag entfernen' : 'Zusatztag anrechnen',
        run: () => editor.save({ ...session, zusatztag: !session.zusatztag }),
      }] : []),
      pdfAction('Deckblatt als PDF', 'Abrechnung', `Deckblatt-${event.title}`, [
        event.title, data.costUnit.name, join(date(event.start_date), date(event.end_date)), '',
        ...sums.map(({ title, detail }) => `${title}: ${detail}`),
        '', `Vorkalkulation durch: ${session.deckblatt.vorkalkulation}`,
        `Abrechnung durch: ${session.deckblatt.kalkulation}`,
      ]),
    ],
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
  const groups = [
    ...abrechnungGroups(events.filter((event) => !event.archived), today(), false),
    ...abrechnungGroups(events.filter((event) => event.archived), today(), true),
  ];
  return {
    reload: settlements,
    rows: groups.map((group) => ({
      title: group.title, detail: String(group.events.length),
      open: async () => ({ title: group.title, rows: group.events.map(eventRow) }),
    })),
    empty: 'Keine Aktionen zur Abrechnung vorhanden.',
  };
}
