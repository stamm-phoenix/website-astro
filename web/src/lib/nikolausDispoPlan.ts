import { NIKOLAUS_SLOT_MINUTES } from './nikolausConfig';
import { conflictingTags } from './nikolausEinteilung';
import {
  blockedTeams,
  blocksEveryTeam,
  timeToMinutes,
  visitMinutes,
  moveStop,
  evaluateDispo,
  minutesToTime,
} from './nikolausDispo';
import type { DispoProblem, DispoAssignment, DispoDone } from './nikolausDispo';
import type { StaffNikolausBooking } from './types/nikolaus';
import type { StaffNikolausDispoData } from './types/nikolausStaff';

/** Negative tags of a team's helpers that match a family's tags. */
export function tagConflicts(
  source: StaffNikolausDispoData,
  booking: StaffNikolausBooking,
  team: string
): { name: string; tags: string[] }[] {
  return (source.members[team] ?? []).flatMap((member) => {
    const tags = conflictingTags(member, [booking.internalTags], member.role);
    return tags.length > 0 ? [{ name: member.name, tags }] : [];
  });
}

export function toProblem(source: StaffNikolausDispoData): DispoProblem {
  // Families must not go to a team with a helper who has a matching negative tag
  // (if every team has one, the team with the fewest such helpers)
  const forbidden: Record<string, string[]> = {};
  const conflicts: Record<string, Record<string, number>> = {};
  for (const booking of source.stops) {
    for (const { name } of source.teams) {
      const count = tagConflicts(source, booking, name).length;
      if (count === 0) continue;
      (forbidden[booking.id] ??= []).push(name);
      (conflicts[booking.id] ??= {})[name] = count;
    }
  }
  // Visits checked off on the visit day stay with their team and are not planned again
  const done: Record<string, DispoDone> = {};
  for (const row of source.rows) {
    if (!row.visited) continue;
    const checkedOffAt = Date.parse(row.checkedOffAt ?? '');
    done[row.bookingId] = {
      team: row.team,
      leftAt: row.visitedAt ? timeToMinutes(row.visitedAt) : undefined,
      checkedOffAt: Number.isFinite(checkedOffAt) ? checkedOffAt : undefined,
    };
  }
  return {
    forbidden,
    conflicts,
    done,
    stops: source.stops.map((booking) => {
      const slotStart = timeToMinutes(booking.slotKey.split('T')[1] ?? '00:00');
      return {
        id: booking.id,
        slotStart,
        slotEnd: slotStart + NIKOLAUS_SLOT_MINUTES,
        duration: visitMinutes(booking.childrenCount),
      };
    }),
    teams: source.teams.map((team) => team.name),
    travel: source.travel,
  };
}

/** Puts a stop into the team where it adds the least cost, never into a blocked one. */
export function insertCheapest(
  target: DispoProblem,
  current: DispoAssignment,
  id: string
): DispoAssignment {
  let best = current;
  let bestCost = Infinity;
  const blocked = blockedTeams(target, id);
  for (const team of target.teams) {
    if (blocked.includes(team)) continue;
    const candidate = moveStop(target, current, id, team);
    const cost = evaluateDispo(target, candidate).cost;
    if (cost < bestCost) {
      best = candidate;
      bestCost = cost;
    }
  }
  return best;
}

interface DispoDraft {
  assignment: DispoAssignment;
  fixed: Record<string, string>;
  changes: string[];
}
/** Reconcile saved rows with today's bookings, inserting new stops at the cheapest position. */
export function restoreDispoDraft(source: StaffNikolausDispoData): DispoDraft {
  const target = toProblem(source);
  const bookings = new Map(source.stops.map((stop) => [stop.id, stop]));
  const next: DispoAssignment = Object.fromEntries(target.teams.map((team) => [team, []]));
  const nextFixed: Record<string, string> = {};
  const hints: string[] = [];
  const sorted = [...source.rows].sort((a, b) => a.order - b.order);
  for (const row of sorted) {
    const booking = bookings.get(row.bookingId);
    if (!booking) {
      hints.push(
        row.familyName
          ? `Familie ${row.familyName}: nicht mehr bestätigt oder an einem anderen Tag – wird beim Speichern entfernt.`
          : 'Ein gespeicherter Termin wurde gelöscht – wird beim Speichern entfernt.'
      );
      continue;
    }
    if (!next[row.team]) {
      hints.push(
        `Familie ${booking.familyName}: Team ${row.team} gibt es an diesem Tag nicht mehr.`
      );
      continue;
    }
    next[row.team].push(row.bookingId);
    if (row.fixed) nextFixed[row.bookingId] = row.team;
    if (row.slotKey !== booking.slotKey) {
      hints.push(
        `Familie ${booking.familyName}: auf ${booking.slotKey.split('T')[1]} Uhr verlegt – am besten neu berechnen.`
      );
    }
  }

  let merged = next;
  for (const stop of source.stops) {
    if (!Object.values(merged).some((ids) => ids.includes(stop.id))) {
      merged = insertCheapest(target, merged, stop.id);
      const team = Object.keys(merged).find((name) => merged[name].includes(stop.id));
      hints.push(`Neu: Familie ${stop.familyName} → Team ${team}.`);
    }
  }

  // Checked-off visits come first in the order of their check-offs; list, map and the saved
  // order must all follow that. From the check-offs on, the times are calculated anew.
  const assignment: DispoAssignment = {};
  const saved = new Map(source.rows.map((row) => [row.bookingId, row.plannedArrival]));
  const done = new Set(Object.keys(target.done ?? {}));
  for (const route of evaluateDispo(target, merged).routes) {
    assignment[route.team] = route.stops.map((stop) => stop.id);
    if (assignment[route.team].join() !== (merged[route.team] ?? []).join()) {
      hints.push(
        `Team ${route.team}: Die abgehakten Besuche stehen jetzt vorn, in der Reihenfolge des Abhakens.`
      );
    } else if (
      route.stops.some((stop) => done.has(stop.id)) &&
      route.stops.some((stop) => saved.get(stop.id) !== minutesToTime(stop.start))
    ) {
      hints.push(`Team ${route.team}: Die Zeiten sind ab dem letzten Abhaken neu gerechnet.`);
    }
  }

  return { assignment, fixed: nextFixed, changes: hints };
}

/**
 * Families planned for a team their tags rule out, e.g. after the Einteilung changed. Checked-off
 * visits are left out: they stay where they are.
 */
export function blockedHints(
  source: StaffNikolausDispoData,
  target: DispoProblem,
  assignment: DispoAssignment
): string[] {
  const names = new Map(source.stops.map((stop) => [stop.id, stop.familyName]));
  return Object.entries(assignment).flatMap(([team, ids]) =>
    ids
      .filter((id) => !target.done?.[id])
      .flatMap((id) => {
        const family = `Familie ${names.get(id) ?? id}`;
        if (blockedTeams(target, id).includes(team)) {
          return [
            `${family}: passt wegen der Merkmale nicht zu Team ${team} – am besten neu berechnen.`,
          ];
        }
        if (blocksEveryTeam(target, id)) {
          return [
            `${family}: passt wegen der Merkmale zu keinem Team und ist bei Team ${team}. Ändere die Einteilung oder sprich mit dem Team.`,
          ];
        }
        return [];
      })
  );
}

/**
 * Lets go of the teams held for families that the team must not visit because of the tags, so
 * recalculating moves them. Returns the remaining held teams and a hint per family.
 */
export function releaseBlockedPins(
  source: StaffNikolausDispoData,
  target: DispoProblem,
  fixed: Record<string, string>
): { fixed: Record<string, string>; hints: string[] } {
  const names = new Map(source.stops.map((stop) => [stop.id, stop.familyName]));
  const kept: Record<string, string> = {};
  const hints: string[] = [];
  for (const [id, team] of Object.entries(fixed)) {
    // A checked-off visit stays with its team anyway
    if (!target.done?.[id] && blockedTeams(target, id).includes(team)) {
      hints.push(
        `Familie ${names.get(id) ?? id}: war bei Team ${team} festgehalten, passt dort aber wegen der Merkmale nicht – jetzt bei einem anderen Team.`
      );
    } else {
      kept[id] = team;
    }
  }
  return { fixed: kept, hints };
}
