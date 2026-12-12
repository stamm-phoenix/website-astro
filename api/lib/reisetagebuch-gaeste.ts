import { randomBytes } from 'node:crypto';
import { getDb, inTransaction, lockResource, RecordNotFoundError, type Db } from './db';
import { ReiseRegelError } from './reisetagebuch-personen';
import { loescheResonanzVon } from './reisetagebuch-reaktionen';
import {
  reisePersoenlicherLink,
  type ReiseGast,
  type ReiseGastStatus,
} from './reisetagebuch-model';
import type { ReiseAnfrageInput, ReiseGastLinkAenderung } from './validation/reisetagebuch-gaeste';

/**
 * Guests without account (docs/reisetagebuch.md): who has the secret link of a diary asks with
 * name and address; after an owner approved (or at once with `gast_auto_freigabe`) the personal
 * link goes out by mail. Rejecting and removing delete the row, so the links stop working.
 */

/** Most guests and open requests per diary, so a leaked link cannot flood it. */
export const MAX_GAESTE = 300;
export const MAX_OFFENE_ANFRAGEN = 50;

/** How the people of the diary see its guests. */
export type ReiseGastSicht = 'verwalten' | 'mitglied' | 'gast';

/** Who a guest is in `reise.gesehen`. */
export function reiseGastLogin(gastId: number): string {
  return `gast:${gastId}`;
}

/** A secret for a link: 32 random bytes, base64url without padding (43 characters). */
export function neuerReiseToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Owners see requests, addresses and links; everyone else only who has access. */
export async function listeReiseGaeste(
  db: Db,
  tagebuchId: number,
  sicht: ReiseGastSicht
): Promise<ReiseGast[]> {
  const rows = await db
    .selectFrom('reise.gast')
    .select(['id', 'name', 'email', 'token', 'status', 'zuletzt_da'])
    .where('tagebuch_id', '=', tagebuchId)
    .$if(sicht !== 'verwalten', (q) => q.where('status', '=', 'freigegeben'))
    .orderBy('angefragt_am')
    .execute();
  return rows.map((row) =>
    sicht === 'verwalten'
      ? {
          id: row.id,
          name: row.name,
          status: row.status,
          email: row.email,
          link: reisePersoenlicherLink(row.token),
          zuletztDa: row.zuletzt_da?.toISOString() ?? null,
        }
      : { id: row.id, name: row.name, status: row.status }
  );
}

export async function aendereReiseGastLink(
  tagebuchId: number,
  aenderung: ReiseGastLinkAenderung
): Promise<void> {
  const werte: { gast_link?: string | null; gast_auto_freigabe?: boolean } = {};
  if (aenderung.link === 'neu') werte.gast_link = neuerReiseToken();
  if (aenderung.link === 'aus') werte.gast_link = null;
  if (aenderung.autoFreigabe !== undefined) werte.gast_auto_freigabe = aenderung.autoFreigabe;
  if (Object.keys(werte).length === 0) return;
  const result = await getDb()
    .updateTable('reise.tagebuch')
    .set(werte)
    .where('id', '=', tagebuchId)
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) === 0) throw new RecordNotFoundError();
}

export interface ReiseLinkZiel {
  tagebuchId: number;
  titel: string;
  autoFreigabe: boolean;
}

/** The diary of a secret link, or `undefined` if the link is unknown or switched off. */
export async function findeReiseLink(link: string): Promise<ReiseLinkZiel | undefined> {
  const row = await getDb()
    .selectFrom('reise.tagebuch')
    .select(['id', 'titel', 'gast_auto_freigabe'])
    .where('gast_link', '=', link)
    .executeTakeFirst();
  return row
    ? { tagebuchId: row.id, titel: row.titel, autoFreigabe: row.gast_auto_freigabe }
    : undefined;
}

export interface ReiseGastZeile {
  id: number;
  tagebuchId: number;
  name: string;
  email: string;
  token: string;
  status: ReiseGastStatus;
}

export interface ReiseAnfrage {
  gast: ReiseGastZeile;
  /** False if the address had asked before. */
  neu: boolean;
  /** The personal link is to be sent now; reserved, so repeated requests send it rarely. */
  linkSenden: boolean;
}

/** A guest who asks again gets the link again at most this often. */
export const LINK_ERNEUT_MS = 10 * 60 * 1000;

/**
 * Stores a request. An address that asked before keeps its row (and its links); with
 * `autoFreigabe` a request has access at once, also one that waited from before. Asking again
 * with access sends the link again, at most every `LINK_ERNEUT_MS`.
 */
export async function frageReiseZugangAn(
  ziel: ReiseLinkZiel,
  input: ReiseAnfrageInput
): Promise<ReiseAnfrage> {
  return inTransaction(async (trx) => {
    await lockResource(trx, `reise-gaeste:${ziel.tagebuchId}`);
    const bisher = await trx
      .selectFrom('reise.gast')
      .select(['id', 'name', 'email', 'token', 'status', 'link_gesendet_am'])
      .where('tagebuch_id', '=', ziel.tagebuchId)
      .where('email', '=', input.email)
      .executeTakeFirst();
    if (bisher) {
      const { link_gesendet_am: gesendet, ...gast } = bisher;
      const frei = gast.status === 'freigegeben' || ziel.autoFreigabe;
      const linkSenden = frei && (!gesendet || Date.now() - gesendet.getTime() >= LINK_ERNEUT_MS);
      if (linkSenden) {
        await trx
          .updateTable('reise.gast')
          .set({
            link_gesendet_am: new Date(),
            ...(gast.status === 'angefragt'
              ? {
                  status: 'freigegeben',
                  freigegeben_von: 'automatisch',
                  freigegeben_am: new Date(),
                }
              : {}),
          })
          .where('id', '=', gast.id)
          .execute();
      }
      const status: ReiseGastStatus = frei ? 'freigegeben' : gast.status;
      return { gast: { ...gast, status, tagebuchId: ziel.tagebuchId }, neu: false, linkSenden };
    }
    const zahlen = await trx
      .selectFrom('reise.gast')
      .select((eb) => [
        eb.fn.countAll<number>().as('alle'),
        eb.fn
          .sum<number>(eb.case().when('status', '=', 'angefragt').then(1).else(0).end())
          .as('offen'),
      ])
      .where('tagebuch_id', '=', ziel.tagebuchId)
      .executeTakeFirstOrThrow();
    if (Number(zahlen.alle) >= MAX_GAESTE || Number(zahlen.offen ?? 0) >= MAX_OFFENE_ANFRAGEN) {
      throw new ReiseRegelError(
        'Zu diesem Reisetagebuch liegen gerade zu viele Anfragen vor. Bitte frag die Person, die dir den Link geschickt hat.'
      );
    }
    const status: ReiseGastStatus = ziel.autoFreigabe ? 'freigegeben' : 'angefragt';
    const token = neuerReiseToken();
    const { id } = await trx
      .insertInto('reise.gast')
      .values({
        tagebuch_id: ziel.tagebuchId,
        name: input.name,
        email: input.email,
        token,
        bild_token: neuerReiseToken(),
        status,
        freigegeben_von: ziel.autoFreigabe ? 'automatisch' : null,
        freigegeben_am: ziel.autoFreigabe ? new Date() : null,
        link_gesendet_am: ziel.autoFreigabe ? new Date() : null,
      })
      .output('inserted.id')
      .executeTakeFirstOrThrow();
    return {
      gast: {
        id,
        tagebuchId: ziel.tagebuchId,
        name: input.name,
        email: input.email,
        token,
        status,
      },
      neu: true,
      linkSenden: ziel.autoFreigabe,
    };
  });
}

/** Forgets a reserved send of the link that failed, so asking again sends it at once. */
export async function vergissReiseLinkVersand(gastId: number): Promise<void> {
  await getDb()
    .updateTable('reise.gast')
    .set({ link_gesendet_am: null })
    .where('id', '=', gastId)
    .execute();
}

export async function leseReiseGast(
  tagebuchId: number,
  gastId: number
): Promise<ReiseGastZeile | undefined> {
  const row = await getDb()
    .selectFrom('reise.gast')
    .select(['id', 'tagebuch_id', 'name', 'email', 'token', 'status'])
    .where('id', '=', gastId)
    .where('tagebuch_id', '=', tagebuchId)
    .executeTakeFirst();
  if (!row) return undefined;
  const { tagebuch_id, ...rest } = row;
  return { ...rest, tagebuchId: tagebuch_id };
}

/** Gives a requesting guest access; an approved guest stays as is. */
export async function gibReiseGastFrei(
  tagebuchId: number,
  gastId: number,
  actor: string
): Promise<ReiseGastZeile> {
  await getDb()
    .updateTable('reise.gast')
    .set({
      status: 'freigegeben',
      freigegeben_von: actor.toLowerCase(),
      freigegeben_am: new Date(),
    })
    .where('id', '=', gastId)
    .where('tagebuch_id', '=', tagebuchId)
    .where('status', '=', 'angefragt')
    .execute();
  const gast = await leseReiseGast(tagebuchId, gastId);
  if (!gast) throw new RecordNotFoundError();
  return gast;
}

/** Rejects a request or removes the access of a guest; both links stop working. */
export async function entferneReiseGast(tagebuchId: number, gastId: number): Promise<void> {
  await inTransaction(async (trx) => {
    const result = await trx
      .deleteFrom('reise.gast')
      .where('id', '=', gastId)
      .where('tagebuch_id', '=', tagebuchId)
      .executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) throw new RecordNotFoundError();
    // What the guest has seen, written and reacted goes with the guest
    await loescheResonanzVon(trx, tagebuchId, reiseGastLogin(gastId));
    await trx
      .deleteFrom('reise.gesehen')
      .where('login', '=', reiseGastLogin(gastId))
      .where('beitrag_id', 'in', (eb) =>
        eb.selectFrom('reise.beitrag').select('id').where('tagebuch_id', '=', tagebuchId)
      )
      .execute();
  });
}

export interface ReiseGastZugang {
  gastId: number;
  tagebuchId: number;
  name: string;
  bild: string;
}

/** Visits are noted at most once an hour. */
const BESUCH_MS = 60 * 60 * 1000;

/** The approved guest of a personal link, or `undefined`; notes the visit. */
export async function reiseGastZuToken(token: string): Promise<ReiseGastZugang | undefined> {
  const db = getDb();
  const row = await db
    .selectFrom('reise.gast')
    .select(['id', 'tagebuch_id', 'name', 'bild_token', 'zuletzt_da'])
    .where('token', '=', token)
    .where('status', '=', 'freigegeben')
    .executeTakeFirst();
  if (!row) return undefined;
  if (!row.zuletzt_da || Date.now() - row.zuletzt_da.getTime() > BESUCH_MS) {
    await db
      .updateTable('reise.gast')
      .set({ zuletzt_da: new Date() })
      .where('id', '=', row.id)
      .execute();
  }
  return { gastId: row.id, tagebuchId: row.tagebuch_id, name: row.name, bild: row.bild_token };
}

/** The diary whose photos an approved guest's key opens, or `undefined`. */
export async function reiseTagebuchZuBild(bild: string): Promise<number | undefined> {
  const row = await getDb()
    .selectFrom('reise.gast')
    .select('tagebuch_id')
    .where('bild_token', '=', bild)
    .where('status', '=', 'freigegeben')
    .executeTakeFirst();
  return row?.tagebuch_id;
}

/** Logins of the owners, who decide about requests. */
export async function reiseBesitzer(tagebuchId: number): Promise<string[]> {
  const rows = await getDb()
    .selectFrom('reise.mitglied')
    .select('login')
    .where('tagebuch_id', '=', tagebuchId)
    .where('rolle', '=', 'besitzer')
    .execute();
  return rows.map((row) => row.login);
}
