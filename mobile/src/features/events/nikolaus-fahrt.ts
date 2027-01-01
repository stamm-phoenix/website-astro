import type { DispoVisitInput } from 'api/lib/validation/nikolaus-dispo';
import type {
  StaffNikolausFahrtData,
  StaffNikolausFahrtStop,
  StaffNikolausFahrtVisit,
} from '../../modules/generated/web/src/lib/types/nikolausStaff';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { count, day, join, teamLabel } from './labels';
import { detailRow, nikolausRoot, nikolausStatus, visitDays } from './nikolaus-bookings';

function getRoute(date: string): Promise<StaffNikolausFahrtData> {
  return request<StaffNikolausFahrtData>(`${nikolausRoot}/fahrt?date=${encodeURIComponent(date)}`);
}

// The identifier is a replay key for this action, with no role in authentication.
export function visitOperationId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const nibble = Math.floor(Math.random() * 16);
    return (character === 'x' ? nibble : (nibble & 3) | 8).toString(16);
  });
}

export function visitMutation(stop: StaffNikolausFahrtStop, operationId: string): DispoVisitInput {
  return {
    bookingId: stop.bookingId,
    slotKey: stop.slotKey,
    version: stop.visitVersion,
    visited: !stop.visited,
    operationId,
  };
}

function visitAction(date: string, stop: StaffNikolausFahrtStop): Action {
  let operation: DispoVisitInput | undefined;
  return {
    label: stop.visited ? 'Besucht-Markierung zurücknehmen' : 'Besuch abhaken',
    confirm: stop.visited ? `Besuch bei ${stop.familyName} wieder als offen markieren?` : undefined,
    run: async () => {
      operation ??= visitMutation(stop, visitOperationId());
      const saved = await request<StaffNikolausFahrtVisit>(
        `/api/intern/pflege/nikolaus-fahrt?date=${encodeURIComponent(date)}`,
        { method: 'POST', body: operation },
      );
      return saved.visited ? 'Besuch abgehakt.' : 'Besuch wieder offen.';
    },
  };
}

function visitStatus(stop: StaffNikolausFahrtStop): string {
  if (!stop.visited) return 'Offen';
  return stop.visitedAt ? `Besucht um ${stop.visitedAt} Uhr` : 'Besucht';
}

function visitDetail(date: string, stop: StaffNikolausFahrtStop, writable: boolean): Section {
  return {
    title: stop.familyName,
    description: join([
      visitStatus(stop),
      stop.moved ? `Verlegt auf ${stop.slotKey.slice(11, 16)} Uhr` : `Ankunft ${stop.plannedArrival} Uhr`,
    ]),
    rows: [
      ...detailRow('Adresse', [stop.street, [stop.postalCode, stop.city].filter(Boolean).join(' ')].filter(Boolean).join('\n')),
      ...detailRow('Telefon', stop.phone),
      { title: count(stop.childrenCount, 'Kind', 'Kinder'), subtitle: stop.withKrampus ? 'Mit Krampus' : 'Ohne Krampus' },
      ...detailRow('Hinweise zur Adresse', stop.addressNotes),
      ...detailRow('Versteck', stop.hidingPlace),
      ...detailRow('Anmerkungen der Familie', stop.notes),
      ...(stop.driveToNextMinutes == null ? [] : [{
        title: 'Weiterfahrt', subtitle: `${stop.driveEstimated ? 'ca. ' : ''}${stop.driveToNextMinutes} Min.`,
      }]),
    ],
    actions: writable ? [visitAction(date, stop)] : undefined,
  };
}

async function stopLoader(date: string, team: string, id: string): Promise<Section> {
  const [route, status] = await Promise.all([getRoute(date), nikolausStatus()]);
  const stop = route.routes[team]?.find(({ bookingId }) => bookingId === id);
  if (!stop) throw new Error('Dieser Besuch ist nicht mehr auf der Route.');
  return visitDetail(date, stop, status.staffActive && !status.maintenance);
}

async function teamRoute(date: string, teamName: string): Promise<Section> {
  const route = await getRoute(date);
  const team = route.teams.find((candidate) => candidate.name === teamName);
  if (!team) throw new Error('Dieses Team ist für den Besuchstag nicht mehr eingerichtet.');
  const stops = route.routes[team.name] ?? [];
  const next = stops.find((stop) => !stop.visited);
  const members = route.members[team.name] ?? [];
  return {
    title: teamLabel(team),
    description: join([day(date), `${stops.filter((stop) => stop.visited).length} von ${stops.length} besucht`]),
    rows: [
      ...(members.length ? [{ title: 'Teambesetzung', detail: members.map(({ name, role }) => `${role} · ${name}`).join('\n') }] : []),
      ...stops.map((stop): Row => ({
        title: stop.familyName,
        subtitle: join([
          stop === next ? 'Nächster Besuch' : '', stop.plannedArrival, visitStatus(stop),
          stop.moved ? 'Verlegt' : '',
        ]),
        open: () => stopLoader(date, team.name, stop.bookingId),
      })),
    ],
    empty: 'Keine Besuche für dieses Team geplant',
  };
}

async function routeDay(date: string): Promise<Section> {
  const route = await getRoute(date);
  return {
    title: day(date),
    description: route.dispoSaved
      ? join([
        route.unplannedCount ? `${route.unplannedCount} ohne Route` : '',
        route.droppedCount ? count(route.droppedCount, 'Besuch entfallen', 'Besuche entfallen') : '',
      ]) || undefined
      : 'Für diesen Tag ist noch keine Dispo gespeichert.',
    rows: route.teams.map((team) => ({
      title: teamLabel(team),
      subtitle: count(route.routes[team.name]?.length ?? 0, 'Besuch', 'Besuche'),
      open: () => teamRoute(date, team.name),
    })),
    empty: 'Keine Teams eingerichtet',
  };
}

export const nikolausFahrt = visitDays((date) => () => routeDay(date));
