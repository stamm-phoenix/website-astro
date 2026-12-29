import { sql } from 'kysely';
import type { Transaction } from 'kysely';
import type { Db } from './db';
import { RecordNotFoundError, VersionConflictError, lockResource, requireRowversion } from './db';
import type { Database } from './db-schema';
import { MAX_ZEILEN_PRO_GERICHT, gerichtSperre } from './essen-gerichte-model';
import type { GerichtZutatInput } from './essen-gerichte-model';
import type { GerichtKopfInput } from './essen-gerichte-validation';
import { gerichtDerPlanung } from './essen-gericht';
import { pruefeVerweise } from './essen-gerichte';
import type { Zugang } from './essen-zugang';
import { PlanungError } from './essen-zugang';
import { aendere } from './essen-aendern';
import { zutatDerPlanungFuer } from './essen-planung-zutat';
import { ValidationError } from './validation/errors';

/**
 * The lines of a dish (`docs/essensplanung.md`, „Gerichte“): adding one or several, changing,
 * moving and deleting. Like every change of a Planung they run through `aendere()`.
 */

/** Moves line `zeileId` to `position`; without both it only closes gaps in the order. */
async function sortiereZeilen(
  trx: Transaction<Database>,
  gerichtId: number,
  zeileId: number | null,
  position?: number
): Promise<void> {
  const zeilen = await trx
    .selectFrom('essen.gericht_zutat')
    .select(['id', 'position'])
    .where('gericht_id', '=', gerichtId)
    .orderBy('position')
    .orderBy('id')
    .execute();
  const ids = zeilen.map((zeile) => zeile.id).filter((id) => id !== zeileId);
  if (zeileId !== null && position !== undefined) {
    ids.splice(Math.min(Math.max(position - 1, 0), ids.length), 0, zeileId);
  }
  const aktuell = new Map(zeilen.map((zeile) => [zeile.id, zeile.position]));
  const geaendert = ids
    .map((id, index) => ({ id, position: index + 1 }))
    .filter(({ id, position }) => aktuell.get(id) !== position);
  if (geaendert.length === 0) return;

  await sql`
    UPDATE gz SET position = v.position
    FROM essen.gericht_zutat AS gz
    INNER JOIN OPENJSON(${JSON.stringify(geaendert)})
      WITH (id int '$.id', position smallint '$.position') AS v ON v.id = gz.id
    WHERE gz.gericht_id = ${gerichtId}`.execute(trx);
}

async function setzeUnvertraeglichkeiten(trx: Db, zeileId: number, input: GerichtZutatInput) {
  await pruefeVerweise(trx, null, [...input.ohne, ...input.nur], 'ohne');
  await trx
    .deleteFrom('essen.gericht_zutat_unvertraeglichkeit')
    .where('gericht_zutat_id', '=', zeileId)
    .execute();
  const rows = [
    ...input.ohne.map((id) => ({
      gericht_zutat_id: zeileId,
      unvertraeglichkeit_id: id,
      nur: false,
    })),
    ...input.nur.map((id) => ({ gericht_zutat_id: zeileId, unvertraeglichkeit_id: id, nur: true })),
  ];
  if (rows.length)
    await trx.insertInto('essen.gericht_zutat_unvertraeglichkeit').values(rows).execute();
}

function zeilenWerte(input: GerichtZutatInput, planungZutatId: number) {
  return {
    planung_zutat_id: planungZutatId,
    menge: input.menge,
    einheit: input.einheit,
    fest: input.fest,
    fuer_alles: input.fuerAlles,
    fuer_vegetarisch: input.fuerVegetarisch,
    fuer_vegan: input.fuerVegan,
    hinweis: input.hinweis,
  };
}

/** The number of lines of a dish; refuses `neu` more beyond the limit. */
async function pruefeAnzahl(trx: Db, gerichtId: number, neu: number): Promise<number> {
  const anzahl = await trx
    .selectFrom('essen.gericht_zutat')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('gericht_id', '=', gerichtId)
    .executeTakeFirstOrThrow();
  if (Number(anzahl.count) + neu > MAX_ZEILEN_PRO_GERICHT) {
    throw new ValidationError({
      zutat: `Ein Gericht hat höchstens ${MAX_ZEILEN_PRO_GERICHT} Zutaten.`,
    });
  }
  return Number(anzahl.count);
}

/** Inserts a line at `position` (1-based, at the end of the lines counted); returns its name. */
async function fuegeZeileEin(
  trx: Transaction<Database>,
  zugang: Zugang,
  gerichtId: number,
  input: GerichtZutatInput,
  position: number
): Promise<{ id: number; name: string }> {
  const zutat = await zutatDerPlanungFuer(trx, zugang, input.zutat, {
    lebensmittel: true,
    einheit: input.einheit,
  });
  const { id } = await trx
    .insertInto('essen.gericht_zutat')
    .values({ gericht_id: gerichtId, position, ...zeilenWerte(input, zutat.id) })
    .output('inserted.id')
    .executeTakeFirstOrThrow();
  await setzeUnvertraeglichkeiten(trx, id, input);
  return { id, name: zutat.name };
}

/** Adds a line to a dish, at the end or at `position`. */
export async function gerichtZutatAnlegen(
  zugang: Zugang,
  gerichtId: number,
  input: GerichtZutatInput,
  position?: number
): Promise<void> {
  await aendere(zugang, 'gericht-zutat-neu', async (trx) => {
    const gericht = await gerichtDerPlanung(trx, zugang, gerichtId);
    await lockResource(trx, gerichtSperre(gerichtId));
    const anzahl = await pruefeAnzahl(trx, gerichtId, 1);
    const { id, name } = await fuegeZeileEin(trx, zugang, gerichtId, input, anzahl + 1);
    if (position !== undefined) await sortiereZeilen(trx, gerichtId, id, position);
    return { result: undefined, details: { name, gericht: gericht.name } };
  });
}

/** The amounts were scaled for another number of people than the dish has now. */
export function personenGeaendert(personen: number | null): PlanungError {
  return new PlanungError(
    409,
    'PERSONEN_GEAENDERT',
    personen === null
      ? 'Die Personenzahl des Gerichts wurde inzwischen entfernt. Die Mengen sind für eine Personenzahl gerechnet; bitte prüfen und noch einmal übernehmen.'
      : `Die Personenzahl des Gerichts wurde inzwischen auf ${personen} geändert. Die Mengen sind für die alte Zahl gerechnet; bitte umrechnen und noch einmal übernehmen.`
  );
}

/**
 * The people a change was worked out for (`personen` of the body), e.g. amounts of a recipe or
 * of a hint of the AI; null when it was worked out for a dish without people, undefined when not
 * sent.
 */
export function readPersonen(body: Record<string, unknown> | null): number | null | undefined {
  const personen = body?.personen;
  if (personen === null && body && 'personen' in body) return null;
  return typeof personen === 'number' && Number.isInteger(personen) && personen > 0
    ? personen
    : undefined;
}

/** Refuses a change worked out for `personen` when the dish has another number by now. */
async function pruefePersonen(trx: Db, gerichtId: number, personen: number | null | undefined) {
  if (personen === undefined) return;
  const gericht = await trx
    .selectFrom('essen.gericht')
    .select('personen')
    .where('id', '=', gerichtId)
    .executeTakeFirstOrThrow();
  if (gericht.personen !== personen) throw personenGeaendert(gericht.personen);
}

/**
 * Adds several lines at the end of a dish in one change, e.g. those read from a recipe: all or
 * none. An error of a line names its field as `zeilen.<index>.<field>`. With `personen`, the
 * amounts were scaled for that many people: if the dish has another number by now, nothing is
 * added (409 `PERSONEN_GEAENDERT`). With `personenSetzen` the dish gets that number in the same
 * change, so lines and people are saved together or not at all; so do `kopf`'s instructions and
 * tools, with the version of the dish they replace (409 `CONFLICT` if it changed meanwhile).
 */
export async function gerichtZutatenSammeln(
  zugang: Zugang,
  gerichtId: number,
  inputs: GerichtZutatInput[],
  personen?: number | null,
  /** Sets the people of the dish in the same change, after `personen` was checked. */
  personenSetzen?: number,
  kopf?: GerichtKopfInput
): Promise<void> {
  await aendere(zugang, 'gericht-zutaten-neu', async (trx) => {
    const gericht = await gerichtDerPlanung(trx, zugang, gerichtId);
    await lockResource(trx, gerichtSperre(gerichtId));
    // Read after the Planung is locked by `aendere`, so a change of the people cannot slip in
    await pruefePersonen(trx, gericht.id, personen);
    if (kopf) {
      const result = await trx
        .updateTable('essen.gericht')
        .set({
          ...(kopf.anleitung !== undefined ? { anleitung: kopf.anleitung } : {}),
          ...(kopf.werkzeuge !== undefined ? { werkzeuge: JSON.stringify(kopf.werkzeuge) } : {}),
          ...(personenSetzen !== undefined ? { personen: personenSetzen } : {}),
        })
        .where('id', '=', gericht.id)
        .where('version', '=', requireRowversion(kopf.etag))
        .executeTakeFirst();
      if (Number(result.numUpdatedRows) === 0) throw new VersionConflictError();
    } else if (personenSetzen !== undefined)
      await trx
        .updateTable('essen.gericht')
        .set({ personen: personenSetzen })
        .where('id', '=', gericht.id)
        .execute();
    const anzahl = await pruefeAnzahl(trx, gerichtId, inputs.length);
    const namen: string[] = [];
    for (const [index, input] of inputs.entries()) {
      try {
        namen.push((await fuegeZeileEin(trx, zugang, gerichtId, input, anzahl + index + 1)).name);
      } catch (error: unknown) {
        if (!(error instanceof ValidationError)) throw error;
        throw new ValidationError(
          Object.fromEntries(
            Object.entries(error.fields).map(([feld, text]) => [`zeilen.${index}.${feld}`, text])
          )
        );
      }
    }
    return {
      result: undefined,
      details: {
        gericht: gericht.name,
        anzahl: namen.length,
        namen: namen.slice(0, 10),
        ...(personenSetzen !== undefined ? { personen: personenSetzen } : {}),
        ...(kopf ? { kopf: kopfFelder(kopf) } : {}),
      },
    };
  });
}

/** What a batch set of the dish's fields, for the log: „Anleitung“, „Werkzeuge“. */
function kopfFelder(kopf: GerichtKopfInput): string[] {
  return [
    ...(kopf.anleitung !== undefined ? ['Anleitung'] : []),
    ...(kopf.werkzeuge !== undefined ? ['Werkzeuge'] : []),
  ];
}

async function zeileDerPlanung(trx: Db, zugang: Zugang, id: number) {
  const zeile = await trx
    .selectFrom('essen.gericht_zutat as gz')
    .innerJoin('essen.gericht as g', 'g.id', 'gz.gericht_id')
    .select(['gz.id', 'gz.gericht_id', 'g.name as gericht'])
    .where('gz.id', '=', id)
    .where('g.planung_id', '=', zugang.planungId)
    .executeTakeFirst();
  if (!zeile) throw new RecordNotFoundError();
  return zeile;
}

/** Changes a line, optionally moving it to `position`. */
export async function gerichtZutatAendern(
  zugang: Zugang,
  id: number,
  input: GerichtZutatInput & { position?: number },
  etag: string,
  /** With it (a proposal of the AI), the dish must still have these people. */
  personen?: number | null
): Promise<void> {
  await aendere(zugang, 'gericht-zutat-geaendert', async (trx) => {
    const zeile = await zeileDerPlanung(trx, zugang, id);
    await lockResource(trx, gerichtSperre(zeile.gericht_id));
    await pruefePersonen(trx, zeile.gericht_id, personen);
    const zutat = await zutatDerPlanungFuer(trx, zugang, input.zutat, {
      lebensmittel: true,
      einheit: input.einheit,
    });
    const result = await trx
      .updateTable('essen.gericht_zutat')
      .set(zeilenWerte(input, zutat.id))
      .where('id', '=', id)
      .where('version', '=', requireRowversion(etag))
      .executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) throw new VersionConflictError();
    await setzeUnvertraeglichkeiten(trx, id, input);
    if (input.position !== undefined) {
      await sortiereZeilen(trx, zeile.gericht_id, id, input.position);
    }
    return { result: undefined, details: { name: zutat.name, gericht: zeile.gericht } };
  });
}

/** Deletes a line; the ones after it move up. */
export async function gerichtZutatLoeschen(
  zugang: Zugang,
  id: number,
  etag: string
): Promise<void> {
  await aendere(zugang, 'gericht-zutat-geloescht', async (trx) => {
    const zeile = await zeileDerPlanung(trx, zugang, id);
    await lockResource(trx, gerichtSperre(zeile.gericht_id));
    const name = await trx
      .selectFrom('essen.gericht_zutat as gz')
      .innerJoin('essen.planung_zutat as pz', 'pz.id', 'gz.planung_zutat_id')
      .leftJoin('essen.zutat as z', 'z.id', 'pz.zutat_id')
      .select(['pz.name', 'z.name as z_name'])
      .where('gz.id', '=', id)
      .executeTakeFirst();
    const result = await trx
      .deleteFrom('essen.gericht_zutat')
      .where('id', '=', id)
      .where('version', '=', requireRowversion(etag))
      .executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) throw new VersionConflictError();
    await sortiereZeilen(trx, zeile.gericht_id, null);
    return {
      result: undefined,
      details: { name: name?.name ?? name?.z_name ?? '', gericht: zeile.gericht },
    };
  });
}
