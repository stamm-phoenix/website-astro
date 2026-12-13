import { lockResource } from './db';
import { REIHENFOLGE_ABSTAND, reihenfolgeZwischen } from './reisetagebuch-model';

/** The order of the posts within a day of a diary (docs/reisetagebuch.md). */

/**
 * Takes the lock of the order of the diary. Writes of posts take it before their first change,
 * so a renumbering never waits for a row another save holds while that save waits for the lock.
 */
export async function sperreReihenfolge(
  trx: Parameters<typeof lockResource>[0],
  tagebuchId: number
): Promise<void> {
  await lockResource(trx, `reise.reihenfolge.${tagebuchId}`);
}

/**
 * Puts the post at its place within its day: after the post `nach` of the same day (`null`:
 * first), else at the end of the day, unless `behalten` keeps a changed post where it is.
 * Other posts of the day are numbered anew only when there is no gap left between the two.
 * Runs under the lock of the diary, so two posts never get the same place.
 */
export async function platziere(
  trx: Parameters<typeof lockResource>[0],
  tagebuchId: number,
  beitragId: number,
  datum: string,
  nach: number | null | undefined,
  behalten: boolean
): Promise<void> {
  if (nach === undefined && behalten) return;
  // Held already when the write took it first; the lock counts up within the transaction
  await sperreReihenfolge(trx, tagebuchId);
  const tag = await trx
    .selectFrom('reise.beitrag')
    .select(['id', 'reihenfolge'])
    .where('tagebuch_id', '=', tagebuchId)
    .where('datum', '=', datum)
    .where('id', '<>', beitragId)
    .orderBy('reihenfolge')
    .orderBy('id')
    .execute();
  // After a post of another day (moved meanwhile) or an unknown one: the end of the day
  const index = tag.findIndex((b) => b.id === nach);
  const stelle = nach === null ? 0 : index < 0 ? tag.length : index + 1;
  const wert = reihenfolgeZwischen(tag[stelle - 1]?.reihenfolge, tag[stelle]?.reihenfolge);
  if (wert !== null) {
    await trx
      .updateTable('reise.beitrag')
      .set({ reihenfolge: wert })
      .where('id', '=', beitragId)
      .execute();
    return;
  }
  const neu = [...tag.slice(0, stelle), { id: beitragId, reihenfolge: NaN }, ...tag.slice(stelle)];
  for (const [i, b] of neu.entries()) {
    const reihenfolge = (i + 1) * REIHENFOLGE_ABSTAND;
    if (b.reihenfolge === reihenfolge) continue;
    await trx.updateTable('reise.beitrag').set({ reihenfolge }).where('id', '=', b.id).execute();
  }
}
