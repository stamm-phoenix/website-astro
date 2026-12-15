import type { StaffAktion } from '../../../api/lib/aktionen-model';
import { isAktion } from './aktionArt';
import { dateDistance, isLikelyMatch } from './aktionMatch';
import type { AktionRow, CampflowEvent } from './types/aktionen';

/**
 * The rows of the Aktionen list: one per CampFlow event, with its calendar entry, and one per
 * calendar entry without CampFlow event. An entry that probably belongs to an event without
 * entry is not a row of its own but the `vermutet` entry of that event, so the same Veranstaltung
 * never stands twice. Each entry goes to the nearest likely event by date, each event gets one.
 *
 * `matchable` is false while the CampFlow events are missing; linked entries then show on their
 * own and nothing is merged.
 */
export function buildAktionRows(
  events: CampflowEvent[],
  entries: StaffAktion[],
  matchable: boolean
): AktionRow[] {
  const byEvent = new Map(entries.flatMap((e) => (e.campflowId ? [[e.campflowId, e]] : [])));
  const eventIds = new Set(events.map((e) => e.id));
  const alone = entries.filter((e) => !e.campflowId || !matchable || !eventIds.has(e.campflowId));

  const guessed = new Map<string, StaffAktion>();
  if (matchable) {
    for (const entry of alone.filter((e) => !e.campflowId)) {
      const best = events
        .filter(
          (event) =>
            isAktion(event) &&
            !byEvent.has(event.id) &&
            !guessed.has(event.id) &&
            isLikelyMatch(event, entry)
        )
        .sort(
          (a, b) =>
            dateDistance(a.start_date, entry.start) - dateDistance(b.start_date, entry.start)
        )[0];
      if (best) guessed.set(best.id, entry);
    }
  }
  const claimed = new Set([...guessed.values()].map((entry) => entry.id));

  const eventRows = events.map((event): AktionRow => ({
    key: event.id,
    event,
    entry: byEvent.get(event.id) ?? null,
    vermutet: guessed.get(event.id) ?? null,
    title: event.title,
    start: event.start_date,
    end: event.end_date,
  }));
  const entryRows = alone
    .filter((entry) => !claimed.has(entry.id))
    .map((entry): AktionRow => ({
      key: `sp-${entry.id}`,
      event: null,
      entry,
      vermutet: null,
      title: entry.title,
      start: entry.start || null,
      end: entry.end || null,
    }));
  return [...eventRows, ...entryRows];
}
