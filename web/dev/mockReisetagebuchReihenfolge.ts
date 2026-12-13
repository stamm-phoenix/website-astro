/** The order of the posts within a day in the demo API, as `platziere` does it on the server. */
import {
  REIHENFOLGE_ABSTAND,
  reihenfolgeZwischen,
  sortiereBeitraege,
} from '../../api/lib/reisetagebuch-model';
import type { MockBeitrag } from './mock-data/reisetagebuch';

export function platziere(
  beitraege: MockBeitrag[],
  beitragId: number,
  nach: number | null | undefined,
  behalten: boolean
): void {
  if (nach === undefined && behalten) return;
  const b = beitraege.find((x) => x.id === beitragId);
  if (!b) return;
  const tag = sortiereBeitraege(
    beitraege.filter((x) => x.tagebuchId === b.tagebuchId && x.datum === b.datum && x.id !== b.id)
  );
  const index = tag.findIndex((x) => x.id === nach);
  const stelle = nach === null ? 0 : index < 0 ? tag.length : index + 1;
  const wert = reihenfolgeZwischen(tag[stelle - 1]?.reihenfolge, tag[stelle]?.reihenfolge);
  if (wert !== null) {
    b.reihenfolge = wert;
    return;
  }
  [...tag.slice(0, stelle), b, ...tag.slice(stelle)].forEach((x, i) => {
    x.reihenfolge = (i + 1) * REIHENFOLGE_ABSTAND;
  });
}
