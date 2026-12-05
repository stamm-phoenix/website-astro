import type { Transaction } from 'kysely';
import type { Database } from './db-schema';
import { toDateString } from './db';
import { getNikolausTeams } from './nikolaus-config';
import { getDispoRows, getDispoVersion } from './nikolaus-dispo-list';
import { KITCHEN } from './nikolaus-einteilung';
import { loadNikolausDays } from './nikolaus-settings';

/** A day cannot be locked as it is; the message says what to do first. Answered with 423. */
export class DayNotLockableError extends Error {
  readonly statusCode = 423;

  constructor(message: string) {
    super(message);
    this.name = 'DayNotLockableError';
  }
}

/**
 * Checks, under the locks `setDayLock` takes, that the day can be locked as the leader sees it:
 * the Dispo is still the one loaded (`version`), and the saved Einteilung and Dispo only use
 * teams the Steuerung still offers that day. Otherwise the lock would freeze a plan nobody saw,
 * or one that no save could ever fix while the day is locked.
 */
export async function assertDayLockable(
  trx: Transaction<Database>,
  date: string,
  version: string
): Promise<void> {
  const dispo = await getDispoRows(date, trx);
  if (getDispoVersion(dispo) !== version) {
    throw new DayNotLockableError(
      'Die Dispo wurde inzwischen geändert. Der Tag wurde nicht gesperrt. Lade die Dispo neu, prüf sie und sperre den Tag dann.'
    );
  }
  const teams = new Set(
    getNikolausTeams(date, { days: await loadNikolausDays(trx) }).map((team) => team.name)
  );
  const posts = await trx
    .selectFrom('nikolaus.assignment')
    .select(['date', 'team'])
    .where('date', '=', date)
    .execute();
  const used = [
    ...dispo.map((row) => row.team),
    ...posts.filter((post) => toDateString(post.date) === date).map((post) => post.team),
  ];
  const missing = [...new Set(used)].filter((team) => team !== KITCHEN && !teams.has(team));
  if (missing.length > 0) {
    throw new DayNotLockableError(
      `Der Tag wurde nicht gesperrt: Team ${missing.sort().join(', ')} gibt es an diesem Tag nicht mehr, steht aber noch in der Einteilung oder Dispo. Speichere zuerst Einteilung und Dispo neu.`
    );
  }
}
