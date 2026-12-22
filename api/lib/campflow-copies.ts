/**
 * What the pages read through the Playwright API, kept in memory (`external-copy.ts`): that
 * service scales to zero and then takes up to half a minute. Only checked answers are kept, never
 * errors. `refresh` makes the Playwright API read CampFlow again and replaces the copy. Callers
 * must not change a result.
 *
 * Whatever changes these data in CampFlow calls the `forget…` function for it, also when its
 * result is unclear. A check before a financial write asks the service itself (`playwright-api.ts`).
 */
import { readAktionBeitraege, readBeitraege } from './beitraege';
import type { AktionBeitraege, Beitraege } from './beitraege-model';
import { checkCampflowBelege } from './campflow-belege';
import type { CampflowBelegListe } from './campflow-belege';
import { createExternalCopies, createExternalCopy } from './external-copy';
import type { ExternalCopy } from './external-copy';
import { readKostenstellenSummen } from './kostenstellen';
import type { KostenstellenUebersicht } from './kostenstellen';
import type { Kostenstelle } from './kostenstellen-model';
import {
  getAktionBeitraege,
  getBeitraege,
  getCampflowBelege,
  getEinzelnachweise,
  getKostenstellen,
  getKostenstellenSummen,
  PlaywrightApiError,
} from './playwright-api';
import type { EinzelnachweiseResponse } from './playwright-api';

interface ReadOptions {
  refresh?: boolean;
}

/**
 * The pages show when the data were read and offer a refresh, so a day-old copy is no surprise.
 * Fresh only for a minute, because `forget…` reaches only this replica of the server.
 */
const KEPT = { freshMs: 60_000, keepMs: 24 * 60 * 60_000 };
/** Answers per Aktion or Kostenstelle; more than there are current ones. */
const MAX_KEYS = 50;

type Load<T> = (options: ReadOptions) => Promise<T>;

function readCopy<T>(copy: ExternalCopy<T>, load: Load<T>, refresh = false): Promise<T> {
  return refresh ? copy.refresh(() => load({ refresh: true })) : copy.read();
}

const readers = {
  beitraege: async (options: ReadOptions) => readBeitraege(await getBeitraege(options)),
  belege: async (options: ReadOptions) => checkCampflowBelege(await getCampflowBelege(options)),
  kostenstellen: (options: ReadOptions) => getKostenstellen(options),
  summen: async (options: ReadOptions) =>
    readKostenstellenSummen(await getKostenstellenSummen(options)),
  async aktionBeitraege(eventId: string, options: ReadOptions): Promise<AktionBeitraege> {
    const answer = readAktionBeitraege(await getAktionBeitraege(eventId, options));
    // Never the Beiträge of another Aktion under this one's name
    if (answer.eventId !== eventId) throw new PlaywrightApiError(502, 'Beiträge of another event');
    return answer;
  },
  einzelnachweise: (costUnit: string, options: ReadOptions) =>
    getEinzelnachweise(costUnit, options),
};

const beitraege = createExternalCopy(() => readers.beitraege({}), KEPT);
const belege = createExternalCopy(() => readers.belege({}), KEPT);
const kostenstellen = createExternalCopy(() => readers.kostenstellen({}), KEPT);
const summen = createExternalCopy(() => readers.summen({}), KEPT);
const aktionBeitraege = createExternalCopies((id: string) => readers.aktionBeitraege(id, {}), {
  ...KEPT,
  maxKeys: MAX_KEYS,
});
const einzelnachweise = createExternalCopies((unit: string) => readers.einzelnachweise(unit, {}), {
  ...KEPT,
  maxKeys: MAX_KEYS,
});

/** All Sammlungen and Beiträge. */
export function loadBeitraege({ refresh }: ReadOptions = {}): Promise<Beitraege> {
  return readCopy(beitraege, readers.beitraege, refresh);
}

/** The Beiträge of the participants of an Aktion (`evt_…`). */
export function loadAktionBeitraege(
  eventId: string,
  { refresh }: ReadOptions = {}
): Promise<AktionBeitraege> {
  const load: Load<AktionBeitraege> = (options) => readers.aktionBeitraege(eventId, options);
  return readCopy(aktionBeitraege.of(eventId), load, refresh);
}

/** All receipts in CampFlow, without the marks for the user (`markCampflowBelege`). */
export function loadCampflowBelege({ refresh }: ReadOptions = {}): Promise<CampflowBelegListe> {
  return readCopy(belege, readers.belege, refresh);
}

/** All Kostenstellen with their Kategorien, archived ones included. */
export function loadKostenstellen({ refresh }: ReadOptions = {}): Promise<Kostenstelle[]> {
  return readCopy(kostenstellen, readers.kostenstellen, refresh);
}

/** Income and expenses of every Kostenstelle, only the sums. */
export function loadKostenstellenSummen({
  refresh,
}: ReadOptions = {}): Promise<KostenstellenUebersicht> {
  return readCopy(summen, readers.summen, refresh);
}

/** All income and expenses of a Kostenstelle, by its name or `cun_…` ID. */
export function loadEinzelnachweise(
  costUnit: string,
  { refresh }: ReadOptions = {}
): Promise<EinzelnachweiseResponse> {
  const load: Load<EinzelnachweiseResponse> = (options) =>
    readers.einzelnachweise(costUnit, options);
  return readCopy(einzelnachweise.of(costUnit), load, refresh);
}

/** Starts reading what most pages need, if its copy is missing or outdated. */
export function warmPlaywrightCopies(): void {
  beitraege.warm();
  belege.warm();
  kostenstellen.warm();
}

/** After a receipt was uploaded and booked. */
export function forgetBelegCopies(): void {
  belege.forget();
  summen.forget();
  einzelnachweise.forget();
}

/** After a Kostenstelle or Kategorie was added; the receipts and the sums list them too. */
export function forgetKostenstellenCopies(): void {
  kostenstellen.forget();
  belege.forget();
  summen.forget();
}

/** After a Beitrag was created, which is also an open income of its Kostenstelle. */
export function forgetBeitraegeCopies(): void {
  beitraege.forget();
  aktionBeitraege.forget();
  summen.forget();
  einzelnachweise.forget();
}

/** Forgets every copy (for tests). */
export function resetPlaywrightCopies(): void {
  forgetBelegCopies();
  forgetKostenstellenCopies();
  forgetBeitraegeCopies();
}
