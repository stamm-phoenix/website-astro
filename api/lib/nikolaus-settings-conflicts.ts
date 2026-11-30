/**
 * The check of the Steuerung against what is already booked and planned: which bookings, Dispo
 * routes and Einteilung posts from today on would no longer fit new days, times or teams.
 */
import type { Db } from './db';
import { toDateString } from './db';
import type { ClearUp, NikolausSettings } from './nikolaus-config';
import {
  dateToLocalParts,
  formatNikolausDate,
  getNikolausSlots,
  getNikolausTeams,
} from './nikolaus-config';

/**
 * Pending bookings keep blocking their slot for this long after `reserved_until`, so a
 * confirmation arriving right at the expiry can never race with a new booking.
 */
export const EXPIRY_GRACE_MS = 5 * 60_000;

/**
 * A booking or plan that would no longer fit the new days, times or teams. Open conflicts can
 * be cleared up afterwards (move the bookings after talking to the family, plan the Dispo and
 * the Einteilung again), so they may be saved deliberately; blocking ones cannot.
 */
interface SettingsConflict {
  /** What the conflict is about, to recognize it under other settings. */
  key: string;
  /** How bad it is, e.g. bookings beyond the capacity; a higher number is worse. */
  severity: number;
  text: string;
  blocking: boolean;
}

async function findConflicts(
  db: Db,
  next: NikolausSettings,
  now: Date
): Promise<SettingsConflict[]> {
  const today = dateToLocalParts(now).date;
  const slots = new Map(getNikolausSlots(next).map((slot) => [slot.key, slot]));
  const teamsOf = (date: string): Set<string> =>
    new Set(getNikolausTeams(date, next).map((team) => team.name));
  const conflicts: SettingsConflict[] = [];

  // Past seasons are kept until they are deleted; only what is still ahead must fit
  const booked = await db
    .selectFrom('nikolaus.booking')
    .select((eb) => ['slot_key', eb.fn.countAll<number>().as('count')])
    .where('visit_date', '>=', today)
    .where((eb) =>
      eb.or([
        eb('status', '=', 'Bestaetigt'),
        eb.and([
          eb('status', '=', 'Ausstehend'),
          eb('reserved_until', '>', new Date(now.getTime() - EXPIRY_GRACE_MS)),
        ]),
      ])
    )
    .groupBy('slot_key')
    .execute();
  for (const { slot_key: key, count: raw } of booked) {
    const count = Number(raw);
    const slot = slots.get(key);
    const [date, time] = key.split('T');
    const label = `${formatNikolausDate(date)}, ${time} Uhr`;
    if (!slot) {
      conflicts.push({
        key: `slot|${key}`,
        severity: count,
        text: `${label}: ${count} Anmeldung(en), den Termin gäbe es nicht mehr.`,
        blocking: false,
      });
    } else if (count > slot.capacity) {
      conflicts.push({
        key: `slot|${key}`,
        severity: count - slot.capacity,
        text: `${label}: ${count} Anmeldungen, aber nur ${slot.capacity} Team(s).`,
        blocking: false,
      });
    }
  }

  const dispo = await db
    .selectFrom('nikolaus.dispo_visit')
    .select(['date', 'team', 'visited_at'])
    .where('date', '>=', today)
    .execute();
  const planned: { date: Date | string; team: string; dispo: boolean; visited: boolean }[] = [
    ...dispo.map((row) => ({
      date: row.date,
      team: row.team,
      dispo: true,
      visited: row.visited_at !== null,
    })),
    ...(
      await db
        .selectFrom('nikolaus.assignment')
        .select(['date', 'team'])
        .distinct()
        .where('date', '>=', today)
        .where('team', '<>', 'Küche')
        .execute()
    ).map((row) => ({ ...row, dispo: false, visited: false })),
  ];
  // On its visit day a team of the Dispo may already be on its way, maybe offline with check-offs
  // that are not synced yet. Its route is planned anew in the Dispo first; then it can go.
  const STATE_RANK = { planned: 0, onTheWay: 1, visited: 2 } as const;
  const missing = new Map<string, keyof typeof STATE_RANK>();
  for (const row of planned) {
    const date = toDateString(row.date);
    if (teamsOf(date).has(row.team)) continue;
    const entry = `${date}|${row.team}`;
    const state = row.visited ? 'visited' : row.dispo && date === today ? 'onTheWay' : 'planned';
    const previous = missing.get(entry);
    if (!previous || STATE_RANK[state] > STATE_RANK[previous]) missing.set(entry, state);
  }
  for (const [entry, state] of [...missing].sort(([a], [b]) => a.localeCompare(b))) {
    const [date, team] = entry.split('|');
    const day = formatNikolausDate(date);
    conflicts.push({
      key: `team|${entry}`,
      severity: state === 'planned' ? 1 : 2,
      text: {
        planned: `${day}: Dispo oder Einteilung nutzen Team ${team}, das es nicht mehr gäbe.`,
        visited: `${day}: Team ${team} hat schon Besuche abgehakt und muss bleiben.`,
        onTheWay: `${day}: Team ${team} hat heute eine Route in der Dispo. Plane die Dispo erst ohne Team ${team}.`,
      }[state],
      blocking: state !== 'planned',
    });
  }
  return conflicts;
}

/** Texts of the conflicts, split by whether they may be accepted. */
export interface SettingsConflicts {
  open: string[];
  blocking: string[];
  /** What the open conflicts leave to clear up: bookings to move, Dispo and Einteilung to plan. */
  clearUp: ClearUp;
}

/**
 * The conflicts `next` adds to those of `current`. Conflicts accepted with an earlier save stay
 * until they are cleared up; only new ones count, or ones that got worse (a slot reduced further).
 */
export async function findNewConflicts(
  db: Db,
  current: NikolausSettings,
  next: NikolausSettings,
  now: Date
): Promise<SettingsConflicts> {
  const before = await findConflicts(db, current, now);
  const known = new Map(before.map((conflict) => [conflict.key, conflict.severity]));
  const added = (await findConflicts(db, next, now)).filter(
    (conflict) => conflict.severity > (known.get(conflict.key) ?? 0)
  );
  const open = added.filter((conflict) => !conflict.blocking);
  return {
    open: open.map((conflict) => conflict.text),
    blocking: added.filter((conflict) => conflict.blocking).map((conflict) => conflict.text),
    clearUp: {
      bookings: open.some((conflict) => conflict.key.startsWith('slot|')),
      plans: open.some((conflict) => conflict.key.startsWith('team|')),
    },
  };
}

/**
 * Removes the Dispo visits from today on that are planned for a team or day the new settings no
 * longer have and are not checked off yet. Such a team no longer sees a route to drive; the Dispo
 * gives the families to the other teams when it is opened and saved. Checked-off visits stay:
 * the Steuerung refuses to remove their team.
 */
export async function dropRemovedRoutes(db: Db, next: NikolausSettings, now: Date): Promise<void> {
  const today = dateToLocalParts(now).date;
  const rows = await db
    .selectFrom('nikolaus.dispo_visit')
    .select(['date', 'team'])
    .distinct()
    .where('date', '>=', today)
    .where('visited_at', 'is', null)
    .execute();
  for (const row of rows) {
    const date = toDateString(row.date);
    if (getNikolausTeams(date, next).some((team) => team.name === row.team)) continue;
    await db
      .deleteFrom('nikolaus.dispo_visit')
      .where('date', '=', date)
      .where('team', '=', row.team)
      .where('visited_at', 'is', null)
      .execute();
  }
}
