// Leitendenbereich → Sphären: the sums of the Kostenstellen split by the gemeinnützige Sphäre of
// their Kategorien. Built in the browser from the same CampFlow report as the Kostenstellen.
import { CAMPFLOW_SPHERES } from '../../../api/lib/kostenstellen-model';
import type {
  KostenstelleStatistik,
  KostenstellenSphaere,
  KostenstellenSummen,
} from '../../../api/lib/kostenstellen-model';
import { gesamt, kategorieName, SPHAEREN, sortiere } from './kostenstellen';
import type { KostenstellenSortierung } from './kostenstellen';

/** A Sphäre, or `ohne` for Kategorien without one in CampFlow (and bookings without Kategorie). */
export type SphaereSchluessel = KostenstellenSphaere | 'ohne';

/** The part of one Kostenstelle in a Sphäre. */
export interface SphaerenAnteil extends KostenstellenSummen {
  key: string;
  name: string;
  color: string | null;
  archived: boolean;
  /** Names on screen of the Kategorien of the Kostenstelle in this Sphäre. */
  kategorien: string[];
}

export interface SphaereStatistik extends KostenstellenSummen {
  sphere: SphaereSchluessel;
  name: string;
  kostenstellen: SphaerenAnteil[];
}

export function sphaerenName(sphere: SphaereSchluessel): string {
  return sphere === 'ohne' ? 'Ohne Sphäre' : SPHAEREN[sphere];
}

const leer = (summen: KostenstellenSummen): boolean =>
  summen.bookings === 0 &&
  summen.incomeCent === 0 &&
  summen.expensesCent === 0 &&
  summen.openIncomeCent === 0 &&
  summen.openExpensesCent === 0;

/**
 * The Sphären in CampFlow's order, each with the Kostenstellen that have bookings in it, sorted
 * as chosen. Expects the Kostenstellen as shown (filtered and with the sums of the chosen year).
 * The four Sphären are always listed, „Ohne Sphäre“ only when something has none.
 */
export function sphaeren(
  kostenstellen: readonly KostenstelleStatistik[],
  sortierung: KostenstellenSortierung
): SphaereStatistik[] {
  const schluessel: SphaereSchluessel[] = [...CAMPFLOW_SPHERES, 'ohne'];
  return schluessel
    .map((sphere): SphaereStatistik => {
      const anteile = kostenstellen.flatMap((kostenstelle): SphaerenAnteil[] => {
        const teile = kostenstelle.categories.filter(
          (kategorie) => (kategorie.sphere ?? 'ohne') === sphere && !leer(kategorie)
        );
        if (teile.length === 0) return [];
        return [
          {
            ...gesamt(teile),
            key: kostenstelle.id ?? `name:${kostenstelle.name}`,
            name: kostenstelle.name,
            color: kostenstelle.color,
            archived: kostenstelle.archived,
            kategorien: teile.map(kategorieName).sort((a, b) => a.localeCompare(b, 'de')),
          },
        ];
      });
      return {
        ...gesamt(anteile),
        sphere,
        name: sphaerenName(sphere),
        kostenstellen: sortiere(anteile, sortierung),
      };
    })
    .filter((sphaere) => sphaere.sphere !== 'ohne' || sphaere.kostenstellen.length > 0);
}
