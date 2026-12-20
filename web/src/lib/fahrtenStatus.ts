import { fahrtPersonen, guessSeatColumn, planFahrt } from './fahrtenPlan';
import type { CampflowEventDetail } from './types/aktionen';

/**
 * Cars of the automatic plan per direction, as the planner opens it. The plan is not stored; it
 * follows from who offered seats in the guessed seat columns.
 */
export function autosGeplant(detail: CampflowEventDetail): { hin: number; rueck: number } {
  const seatColumns = {
    hin: guessSeatColumn(detail.columns, 'hin'),
    rueck: guessSeatColumn(detail.columns, 'rueck'),
  };
  const personen = fahrtPersonen(detail.persons, detail.columns, seatColumns);
  return {
    hin: planFahrt(personen, 'hin').autos.length,
    rueck: planFahrt(personen, 'rueck').autos.length,
  };
}

function autos(count: number): string {
  return count === 1 ? '1 Auto' : `${count} Autos`;
}

/** The line of the Fahrten list; `null` while the participants are not loaded. */
export function autosText(detail: CampflowEventDetail | null | undefined): string | null {
  if (!detail) return null;
  if (!guessSeatColumn(detail.columns, 'hin') && !guessSeatColumn(detail.columns, 'rueck'))
    return 'Plätze nicht erkannt';
  const { hin, rueck } = autosGeplant(detail);
  if (hin === 0 && rueck === 0) return 'Noch keine Autos';
  if (hin === rueck) return `Vorschlag: ${autos(hin)}`;
  return `Vorschlag: hin ${autos(hin)}, zurück ${autos(rueck)}`;
}
