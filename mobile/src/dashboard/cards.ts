import type { StaffBeleg } from 'api/lib/beleg-model';
import type { LeitungPlanung } from 'api/lib/essen-leitung-model';
import type { Ich, PersonMerkmale } from 'api/lib/personen-model';
import type { PostfachStart } from 'api/lib/postfach-model';
import { request } from '../connection/api';
import { date, euro, today } from '../features/money/format';
import { deadlineLabel, peopleFor, taskPath, type Overview } from '../features/tasks/model';
import type { CampflowBelegeData } from '../modules/generated/web/src/lib/types/abrechnung';
import type { CampflowEvent, OffeneBeitraegeData } from '../modules/generated/web/src/lib/types/aktionen';

export interface Summary {
  slug: string;
  title: string;
  lines: string[];
}

interface Card extends Omit<Summary, 'lines'> {
  load: () => Promise<string[]>;
}

let clock: Intl.DateTimeFormat | undefined;

export function greeting(name: string, time = new Date()): string {
  clock ??= new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' });
  const hour = Number.parseInt(clock.format(time), 10);
  const hello = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const first = name.trim().split(/[\s@._-]/)[0];
  return first ? hello + ', ' + first.charAt(0).toUpperCase() + first.slice(1) + '!' : hello + '!';
}

export function taskSummary(data: Overview): string[] {
  const open = data.tasks.filter((item) => item.state === 'offen');
  const login = data.login.toLowerCase();
  const own = open.filter((item) => peopleFor(item).some((person) => !!login && person.login.toLowerCase() === login));
  const pending = data.tasks.filter((item) => item.state === 'vorschlag').length;
  if (!open.length && !pending) return [];
  return [
    own.length + ' dir zugewiesen · ' + open.length + ' offen',
    ...(pending ? [pending + (pending === 1 ? ' Vorschlag' : ' Vorschläge') + ' prüfen'] : []),
    ...own.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title, 'de'))
      .slice(0, 3).map((item) => item.title + (item.dueDate ? ' · ' + deadlineLabel(item.dueDate, false) : '')),
  ];
}

/** Share only requests made by the visible cards of this particular account and refresh. */
export function dashboardCards(name: string, visible: Set<string>): Card[] {
  let events: Promise<CampflowEvent[]> | undefined;
  let identity: Promise<Ich> | undefined;
  const actions = () => events ??= request<CampflowEvent[]>('/api/intern/aktionen');
  const isMe = async () => {
    const { campflow } = await (identity ??= request<Ich>('/api/intern/ich'));
    const { istVerknuepftePerson } = await import('../modules/generated/web/src/lib/personen');
    return (person: PersonMerkmale) => istVerknuepftePerson(campflow, person) ??
      (!!person.name && person.name.trim().toLowerCase() === name.trim().toLowerCase());
  };
  const day = today();
  const cards: Card[] = [
    { slug: 'email', title: 'E-Mails', async load() {
      const data = await request<PostfachStart>('/api/intern/postfach');
      const allowed = data.postfaecher.filter((box) => !box.gesperrt);
      const mails = data.fuerMich.filter((item) => allowed.some((box) => box.id === item.postfach));
      return [...mails.slice(0, 3).map((item) => item.betreff || 'Ohne Betreff'),
        ...allowed.filter((box) => box.fehler).map((box) => box.name + ' nicht erreichbar')];
    } },
    { slug: 'aufgaben', title: 'Offene Aufgaben', async load() {
      return taskSummary(await request<Overview>(taskPath));
    } },
    { slug: 'abrechnung', title: 'KJR-Fristen', async load() {
      const { offeneKjrFristen } = await import('../modules/generated/web/src/lib/kjrFristen');
      return offeneKjrFristen(await actions(), day).slice(0, 3).map(({ event, frist }) => event.title + ' · ' + date(frist));
    } },
    { slug: 'aktionen', title: 'Nächste Aktionen', async load() {
      const { nurAktionen } = await import('../modules/generated/web/src/lib/aktionArt');
      return nurAktionen(await actions()).filter((e) => !e.archived && e.start_date && e.start_date.slice(0, 10) >= day)
        .sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? ''))
        .slice(0, 3).map((event) => event.title + ' · ' + date(event.start_date));
    } },
    { slug: 'belege', title: 'Meine Belege', async load() {
      const path = '/api/intern/pflege/belege';
      const [receipts, campflow, mine] = await Promise.all([
        request<StaffBeleg[]>(path), request<CampflowBelegeData>(path + '/campflow'), isMe(),
      ]);
      const { meineBelege } = await import('../modules/generated/web/src/lib/campflowBelege');
      return meineBelege(receipts, campflow, mine, day).slice(0, 3)
        .map((item) => [item.title, euro(item.amountCent), item.label].join(' · '));
    } },
    { slug: 'beitraege', title: 'Meine Beiträge', async load() {
      const [data, mine] = await Promise.all([request<OffeneBeitraegeData>('/api/intern/beitraege/meine'), isMe()]);
      const { meineBeitraege } = await import('../modules/generated/web/src/lib/beitraege');
      return meineBeitraege(data, mine).slice(0, 3).map((item) => item.title + ' · ' + item.label);
    } },
    { slug: 'essensplanungen', title: 'Essensplanung', async load() {
      const data = await request<{ planungen: LeitungPlanung[] }>('/api/intern/essensplanung/meine');
      const { planungenFuerStartseite } = await import('../modules/generated/web/src/lib/essensplanungStartseite');
      return planungenFuerStartseite(data.planungen, day).slice(0, 3).map((plan) => plan.name + (plan.neu ? ' · Neu' : ''));
    } },
  ];
  return cards.filter(({ slug }) => visible.has('/leitendenbereich/' + slug));
}
