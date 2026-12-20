/** Abrechnung of an Aktion, the sums of the Kostenstellen and the Belege. */
import type { CampflowBeleg } from '../../../../api/lib/campflow-belege-model';
import type { KostenstelleStatistik } from '../../../../api/lib/kostenstellen-model';
export type { Abrechnung } from '../../../../api/lib/abrechnung';
export type { LeihgebuehrenConfig as LeihgebuehrenTarif } from '../../../../api/lib/config-types';

export interface CampflowBelegeData {
  /** When the receipts were read from CampFlow (ISO 8601). */
  loadedAt: string;
  costUnits: {
    id: string;
    name: string;
    archived: boolean;
    categories: { id: string; name: string }[];
  }[];
  belege: CampflowBeleg[];
}

/** Sums per CampFlow Kostenstelle and Kategorie (`GET /api/intern/kostenstellen/summen`). */
export interface KostenstellenData {
  /** When CampFlow's report was exported (ISO 8601). */
  loadedAt: string;
  costUnits: KostenstelleStatistik[];
}
