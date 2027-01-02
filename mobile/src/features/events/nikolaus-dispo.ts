import type { StaffNikolausDispoData, StaffNikolausDispoRow } from '../../modules/generated/web/src/lib/types/nikolausStaff';
import { request } from '../../connection/api';
import type { Action, Row, Section } from '../model';
import { count, day, join, teamLabel } from './labels';
import { detailRow, nikolausRoot, nikolausStatus, visitDays } from './nikolaus-bookings';

function getDispo(date: string): Promise<StaffNikolausDispoData> {
  return request<StaffNikolausDispoData>(`${nikolausRoot}/dispo?date=${encodeURIComponent(date)}`);
}

function lockAction(data: StaffNikolausDispoData): Action {
  const locked = !data.lock;
  return {
    label: locked ? 'Besuchstag sperren' : 'Besuchstag entsperren',
    confirm: locked
      ? `${day(data.date)} sperren? Für diesen Tag sind dann keine Buchungs- und Planänderungen möglich.`
      : `${day(data.date)} wieder für Buchungs- und Planänderungen öffnen?`,
    run: async () => {
      await request(`/api/intern/pflege/nikolaus-dispo/sperre?date=${encodeURIComponent(data.date)}`, {
        method: 'PUT',
        body: { locked, version: data.version },
      });
      return locked ? 'Besuchstag gesperrt.' : 'Besuchstag entsperrt.';
    },
  };
}

function teamVisits(data: StaffNikolausDispoData, rows: StaffNikolausDispoRow[]): Row[] {
  const bookings = new Map(data.stops.map((booking) => [booking.id, booking]));
  return [...rows].sort((a, b) => a.order - b.order).map((row): Row => {
    const booking = bookings.get(row.bookingId);
    return {
      title: booking?.familyName || row.familyName || 'Entfallener Besuch',
      subtitle: join([
        row.plannedArrival ? `${row.plannedArrival} Uhr` : '',
        !booking ? 'Entfallen' : booking.slotKey !== row.slotKey ? 'Termin verlegt' : '',
        row.visited ? 'Besucht' : '',
        row.fixed ? 'Fixiert' : '',
      ]),
      open: booking ? async () => ({
        title: booking.familyName,
        rows: [
          ...detailRow('Adresse', [booking.street, `${booking.postalCode} ${booking.city}`.trim()].filter(Boolean).join('\n')),
          { title: count(booking.childrenCount, 'Kind', 'Kinder') },
          ...detailRow('Hinweise zur Adresse', booking.addressNotes),
        ],
      }) : undefined,
    };
  });
}

async function teamDispo(date: string, name: string): Promise<Section> {
  const [data, status] = await Promise.all([getDispo(date), nikolausStatus()]);
  const team = data.teams.find((item) => item.name === name);
  if (!team) throw new Error('Dieses Team ist nicht mehr eingerichtet.');
  return {
    title: teamLabel(team),
    description: day(date),
    rows: [
      ...(data.members[name] ?? []).map(({ name: member, role }) => ({ title: member, subtitle: role })),
      ...teamVisits(data, data.rows.filter((row) => row.team === name)),
    ],
    actions: status.staffActive && !status.maintenance ? [{
      label: 'Teamname ändern',
      fields: [{ key: 'name', label: 'Teamname', initial: team.label ?? '' }],
      run: async (values) => {
        await request(`/api/intern/pflege/nikolaus-teamname?date=${encodeURIComponent(date)}`, {
          method: 'PUT', body: { team: name, name: values.name?.trim() ?? '' },
        });
        return 'Teamname gespeichert.';
      },
    }] : undefined,
    empty: 'Keine Besuche eingeplant',
  };
}

async function dispoDay(date: string): Promise<Section> {
  const [data, status] = await Promise.all([getDispo(date), nikolausStatus()]);
  const teams = new Set(data.teams.map(({ name }) => name));
  const planned = new Map(data.rows.filter(({ team }) => teams.has(team)).map((row) => [row.bookingId, row]));
  const unplanned = data.stops.filter((booking) => !planned.has(booking.id));
  const allCurrent = data.rows.length > 0 && data.stops.length === data.rows.length &&
    data.stops.every((stop) => planned.get(stop.id)?.slotKey === stop.slotKey);
  return {
    title: day(date),
    description: join([
      data.lock ? `Gesperrt von ${data.lock.by}` : '',
      count(data.pendingCount, 'Reservierung offen', 'Reservierungen offen'),
    ]),
    rows: [
      ...data.teams.map((team) => ({
        title: teamLabel(team),
        subtitle: count(data.rows.filter((row) => row.team === team.name).length, 'geplanter Besuch', 'geplante Besuche'),
        open: () => teamDispo(date, team.name),
      })),
      ...(unplanned.length ? [{
        title: count(unplanned.length, 'Besuch ohne Team', 'Besuche ohne Team'),
        detail: unplanned.map(({ familyName, slotKey }) => `${slotKey.slice(11, 16)} · ${familyName}`).join('\n'),
      }] : []),
      ...teamVisits(data, data.rows.filter(({ team }) => !teams.has(team))),
    ],
    actions: status.staffActive && !status.maintenance && (data.lock || allCurrent)
      ? [lockAction(data)] : undefined,
    empty: 'Keine Besuchsplanung',
  };
}

export const nikolausDispo = visitDays((date) => () => dispoDay(date));
