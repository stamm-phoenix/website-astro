import { aktionInStufeFeed, isStufeKey, STUFE_KEYS } from '../../../api/lib/aktion-stufen';
import { buildIcs as buildCalendar } from '../../../api/lib/ics-builder';
import type { Aktion } from '../../src/lib/types/oeffentlich';
import { publicAktionen } from './content';
import { MOCK_NOW } from './util';

export function buildIcs(list: Aktion[], calendarName: string): string {
  return buildCalendar(list, calendarName, MOCK_NOW);
}

/** The calendar feed of a Stufe for `/api/aktionen/<stufe>.ics`, or `null` for an unknown Stufe. */
export function stufeFeed(stufe: string): { body: string; fileName: string } | null {
  if (!isStufeKey(stufe)) return null;
  return {
    body: buildIcs(
      publicAktionen().filter((aktion) => aktionInStufeFeed(aktion, stufe)),
      `DPSG Stamm Phoenix - ${STUFE_KEYS[stufe]}`
    ),
    fileName: `aktionen-${stufe}.ics`,
  };
}
