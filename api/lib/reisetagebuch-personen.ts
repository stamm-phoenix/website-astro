import { getSqlErrorNumber, inTransaction, lockResource, RecordNotFoundError } from './db';
import type { Transaction } from 'kysely';
import type { Database } from './db-schema';
import type { ReisePersonInput, ReiseRolle } from './reisetagebuch-model';

/** Who has access to a diary. Every diary keeps at least one owner. */

/** A rule of the diary refused the change; the message says why. */
export class ReiseRegelError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ReiseRegelError';
  }
}

const LETZTE_BESITZER =
  'Ein Reisetagebuch braucht immer mindestens eine Person mit der Rolle Besitzer:in. Gib zuerst einer anderen Person diese Rolle.';

/** Changes to the people of one diary run one after another, so the last owner stays. */
async function sperre(trx: Transaction<Database>, tagebuchId: number): Promise<void> {
  await lockResource(trx, `reise-personen:${tagebuchId}`);
}

async function person(trx: Transaction<Database>, tagebuchId: number, personId: number) {
  const row = await trx
    .selectFrom('reise.mitglied')
    .select(['id', 'rolle', 'login'])
    .where('id', '=', personId)
    .where('tagebuch_id', '=', tagebuchId)
    .executeTakeFirst();
  if (!row) throw new RecordNotFoundError();
  return row;
}

async function weitereBesitzer(
  trx: Transaction<Database>,
  tagebuchId: number,
  personId: number
): Promise<number> {
  const row = await trx
    .selectFrom('reise.mitglied')
    .select((eb) => eb.fn.countAll<number>().as('anzahl'))
    .where('tagebuch_id', '=', tagebuchId)
    .where('rolle', '=', 'besitzer')
    .where('id', '<>', personId)
    .executeTakeFirstOrThrow();
  return Number(row.anzahl);
}

export async function fuegeReisePersonHinzu(
  tagebuchId: number,
  input: ReisePersonInput,
  actor: string
): Promise<number> {
  try {
    return await inTransaction(async (trx) => {
      await sperre(trx, tagebuchId);
      const { id } = await trx
        .insertInto('reise.mitglied')
        .values({
          tagebuch_id: tagebuchId,
          login: input.login.toLowerCase(),
          name: input.name,
          rolle: input.rolle,
          hinzugefuegt_von: actor.toLowerCase(),
        })
        .output('inserted.id')
        .executeTakeFirstOrThrow();
      return id;
    });
  } catch (error: unknown) {
    if ([2601, 2627].includes(getSqlErrorNumber(error) ?? 0)) {
      throw new ReiseRegelError(`${input.name} hat schon Zugang zu diesem Reisetagebuch.`);
    }
    throw error;
  }
}

export async function aendereReisePersonRolle(
  tagebuchId: number,
  personId: number,
  rolle: ReiseRolle
): Promise<void> {
  await inTransaction(async (trx) => {
    await sperre(trx, tagebuchId);
    const bisher = await person(trx, tagebuchId, personId);
    if (
      bisher.rolle === 'besitzer' &&
      rolle !== 'besitzer' &&
      (await weitereBesitzer(trx, tagebuchId, personId)) === 0
    ) {
      throw new ReiseRegelError(LETZTE_BESITZER);
    }
    await trx.updateTable('reise.mitglied').set({ rolle }).where('id', '=', personId).execute();
  });
}

/** Removes the access of a person; returns the login that lost it. */
export async function entferneReisePerson(tagebuchId: number, personId: number): Promise<string> {
  return inTransaction(async (trx) => {
    await sperre(trx, tagebuchId);
    const bisher = await person(trx, tagebuchId, personId);
    if (bisher.rolle === 'besitzer' && (await weitereBesitzer(trx, tagebuchId, personId)) === 0) {
      throw new ReiseRegelError(LETZTE_BESITZER);
    }
    await trx.deleteFrom('reise.mitglied').where('id', '=', personId).execute();
    return bisher.login;
  });
}
