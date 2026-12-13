import { sql } from 'kysely';
import { getDb, toVersion, type Db } from './db';
import { ladeReiseResonanz } from './reisetagebuch-reaktionen';
import { listeReiseGaeste, reiseGastLogin, type ReiseGastSicht } from './reisetagebuch-gaeste';
import {
  istReiseVideo,
  REISE_ROLLEN,
  darfSchreiben,
  darfVerwalten,
  reiseGastLink,
  siehtGesehen,
  sortiereBeitraege,
  type ReiseAutor,
  type ReiseBeitrag,
  type ReiseFoto,
  type ReiseFotoTyp,
  type ReiseGesehen,
  type ReiseRolle,
  type ReiseTagebuch,
  type ReiseTagebuchKarte,
} from './reisetagebuch-model';
import type { ReiseWegpunkt } from './reisetagebuch-karte';

/** Reads the diaries; access is decided by a row in `reise.mitglied`. See docs/reisetagebuch.md. */

export interface ReiseMitgliedschaft {
  rolle: ReiseRolle;
  name: string;
}

/** The role of `login` in the diary, or `undefined` without access (or without the diary). */
export async function leseMitgliedschaft(
  tagebuchId: number,
  login: string,
  db: Db = getDb()
): Promise<ReiseMitgliedschaft | undefined> {
  return db
    .selectFrom('reise.mitglied')
    .select(['rolle', 'name'])
    .where('tagebuch_id', '=', tagebuchId)
    .where('login', '=', login.toLowerCase())
    .executeTakeFirst();
}

/** The diaries `login` has access to, the most recent trip first. */
export async function listeReiseTagebuecher(login: string): Promise<ReiseTagebuchKarte[]> {
  const db = getDb();
  const tagebuecher = await db
    .selectFrom('reise.mitglied as m')
    .innerJoin('reise.tagebuch as t', 't.id', 'm.tagebuch_id')
    .select(['t.id', 't.titel', 'm.rolle'])
    .where('m.login', '=', login.toLowerCase())
    .execute();
  if (tagebuecher.length === 0) return [];
  const ids = tagebuecher.map((t) => t.id);
  const [beitraege, fotos, titelFotos] = await Promise.all([
    db
      .selectFrom('reise.beitrag')
      .select((eb) => [
        'tagebuch_id',
        eb.fn.countAll<number>().as('anzahl'),
        eb.fn.min('datum').as('von'),
        eb.fn.max('datum').as('bis'),
      ])
      .where('tagebuch_id', 'in', ids)
      .groupBy('tagebuch_id')
      .execute(),
    db
      .selectFrom('reise.foto')
      .select((eb) => ['tagebuch_id', eb.fn.countAll<number>().as('anzahl')])
      .where('tagebuch_id', 'in', ids)
      .where('beitrag_id', 'is not', null)
      .groupBy('tagebuch_id')
      .execute(),
    sql<{ tagebuch_id: number; id: number }>`
      SELECT tagebuch_id, id FROM (
        SELECT f.tagebuch_id, f.id, ROW_NUMBER() OVER (
          PARTITION BY f.tagebuch_id ORDER BY b.datum, b.reihenfolge, b.id, f.position, f.id
        ) AS nr
        FROM reise.foto f INNER JOIN reise.beitrag b ON b.id = f.beitrag_id
        WHERE f.tagebuch_id IN (${sql.join(ids)})
      ) erste WHERE nr = 1
    `.execute(db),
  ]);
  const karten = tagebuecher.map((t): ReiseTagebuchKarte => {
    const b = beitraege.find((row) => row.tagebuch_id === t.id);
    return {
      id: t.id,
      titel: t.titel,
      rolle: t.rolle,
      von: b?.von ?? null,
      bis: b?.bis ?? null,
      beitraege: Number(b?.anzahl ?? 0),
      fotos: Number(fotos.find((row) => row.tagebuch_id === t.id)?.anzahl ?? 0),
      titelFoto: titelFotos.rows.find((row) => row.tagebuch_id === t.id)?.id ?? null,
    };
  });
  // Diaries without posts are new and come first; then the most recent trip
  return karten.sort((a, b) => (b.bis ?? '9999').localeCompare(a.bis ?? '9999') || b.id - a.id);
}

function zahl(value: number | string | null): number | null {
  return value === null ? null : Number(value);
}

/** A diary with its people, posts and photos as `login` may see it; `undefined` without access. */
export async function leseReiseTagebuch(
  tagebuchId: number,
  login: string
): Promise<ReiseTagebuch | undefined> {
  const eigeneLogin = login.toLowerCase();
  const mitgliedschaft = await leseMitgliedschaft(tagebuchId, eigeneLogin);
  if (!mitgliedschaft) return undefined;
  return ladeTagebuch(
    tagebuchId,
    mitgliedschaft.rolle,
    eigeneLogin,
    darfVerwalten(mitgliedschaft.rolle) ? 'verwalten' : 'mitglied'
  );
}

/** The diary as a guest without account sees it: read only, without logins. */
export async function leseGastTagebuch(
  tagebuchId: number,
  gastId: number
): Promise<ReiseTagebuch | undefined> {
  return ladeTagebuch(tagebuchId, 'besucher', reiseGastLogin(gastId), 'gast');
}

async function ladeTagebuch(
  tagebuchId: number,
  rolle: ReiseRolle,
  eigeneLogin: string,
  sicht: ReiseGastSicht
): Promise<ReiseTagebuch | undefined> {
  const db = getDb();
  const [tagebuch, personen, beitraege, fotos, gesehen, gaeste, resonanz, autoren] =
    await Promise.all([
      db
        .selectFrom('reise.tagebuch')
        .select(['id', 'version', 'titel', 'beschreibung', 'gast_link', 'gast_auto_freigabe'])
        .where('id', '=', tagebuchId)
        .executeTakeFirst(),
      db
        .selectFrom('reise.mitglied')
        .select(['id', 'login', 'name', 'rolle'])
        .where('tagebuch_id', '=', tagebuchId)
        .execute(),
      db
        .selectFrom('reise.beitrag')
        .select([
          'id',
          'version',
          'art',
          'datum',
          'reihenfolge',
          'titel',
          'text',
          'ort',
          'lat',
          'lon',
          'land',
          'kategorie',
          'verkehrsmittel',
          'wegpunkte',
          'autor',
          'autor_name',
        ])
        .where('tagebuch_id', '=', tagebuchId)
        .execute(),
      db
        .selectFrom('reise.foto')
        .select([
          'id',
          'beitrag_id',
          'breite',
          'hoehe',
          'aufgenommen_am',
          'lat',
          'lon',
          'original_typ',
          'dauer_ms',
        ])
        .where('tagebuch_id', '=', tagebuchId)
        .where('beitrag_id', 'is not', null)
        .orderBy('position')
        .orderBy('id')
        .execute(),
      siehtGesehen(rolle)
        ? db
            .selectFrom('reise.gesehen as g')
            .innerJoin('reise.beitrag as b', 'b.id', 'g.beitrag_id')
            .select(['g.beitrag_id', 'g.login', 'g.name', 'g.am'])
            .where('b.tagebuch_id', '=', tagebuchId)
            .orderBy('g.am')
            .execute()
        : Promise.resolve(undefined),
      // Guests do not learn who else may read the diary
      sicht === 'gast' ? Promise.resolve([]) : listeReiseGaeste(db, tagebuchId, sicht),
      ladeReiseResonanz(db, tagebuchId, eigeneLogin, sicht === 'verwalten'),
      db
        .selectFrom('reise.beitrag_autor as a')
        .innerJoin('reise.beitrag as b', 'b.id', 'a.beitrag_id')
        .select(['a.beitrag_id', 'a.login', 'a.name'])
        .where('b.tagebuch_id', '=', tagebuchId)
        .orderBy('a.seit')
        .orderBy('a.login')
        .execute(),
    ]);
  if (!tagebuch) return undefined;
  const fotosJeBeitrag = new Map<number, ReiseFoto[]>();
  for (const foto of fotos) {
    const liste = fotosJeBeitrag.get(foto.beitrag_id ?? 0) ?? [];
    liste.push({
      id: foto.id,
      breite: foto.breite,
      hoehe: foto.hoehe,
      // Guests get no camera data: the map shows them the places of the posts
      aufgenommenAm: sicht === 'gast' ? null : foto.aufgenommen_am,
      lat: sicht === 'gast' ? null : zahl(foto.lat),
      lon: sicht === 'gast' ? null : zahl(foto.lon),
      ...(istReiseVideo(foto.original_typ) ? { video: { dauerMs: foto.dauer_ms } } : {}),
    });
    fotosJeBeitrag.set(foto.beitrag_id ?? 0, liste);
  }
  const gesehenJeBeitrag = new Map<number, ReiseGesehen[]>();
  for (const eintrag of gesehen ?? []) {
    const liste = gesehenJeBeitrag.get(eintrag.beitrag_id) ?? [];
    // Guests choose their names themselves, so they are marked as in comments and reactions
    const name = eintrag.login.startsWith('gast:') ? `${eintrag.name} (Gast)` : eintrag.name;
    liste.push({ name, am: eintrag.am.toISOString() });
    gesehenJeBeitrag.set(eintrag.beitrag_id, liste);
  }
  const autorenJeBeitrag = new Map<number, ReiseAutor[]>();
  for (const a of autoren) {
    const liste = autorenJeBeitrag.get(a.beitrag_id) ?? [];
    liste.push({ login: a.login, name: a.name });
    autorenJeBeitrag.set(a.beitrag_id, liste);
  }
  const rang = (rolle: ReiseRolle): number => REISE_ROLLEN.indexOf(rolle);
  return {
    id: tagebuch.id,
    etag: toVersion(tagebuch.version),
    titel: tagebuch.titel,
    beschreibung: tagebuch.beschreibung,
    rolle,
    login: eigeneLogin,
    personen: personen
      // Guests see who writes, not who else reads
      .filter((p) => sicht !== 'gast' || darfSchreiben(p.rolle))
      .map((p) => (sicht === 'gast' ? { ...p, login: '' } : p))
      .sort((a, b) => rang(a.rolle) - rang(b.rolle) || a.name.localeCompare(b.name, 'de')),
    beitraege: sortiereBeitraege(
      beitraege.map((b): ReiseBeitrag => ({
        id: b.id,
        etag: toVersion(b.version),
        art: b.art,
        datum: b.datum,
        reihenfolge: b.reihenfolge,
        titel: b.titel,
        text: b.text,
        ort: b.ort,
        lat: zahl(b.lat),
        lon: zahl(b.lon),
        land: b.land,
        kategorie: b.kategorie,
        verkehrsmittel: b.verkehrsmittel,
        wegpunkte: leseWegpunkte(b.wegpunkte),
        // Logins are addresses; guests see only the names
        autor: sicht === 'gast' ? '' : b.autor,
        autorName: b.autor_name,
        autoren: mitErsteller(autorenJeBeitrag.get(b.id) ?? [], b, sicht === 'gast'),
        fotos: fotosJeBeitrag.get(b.id) ?? [],
        reaktionen: resonanz.reaktionen.get(b.id) ?? [],
        kommentare: resonanz.kommentare.get(b.id) ?? [],
        ...(gesehen ? { gesehen: gesehenJeBeitrag.get(b.id) ?? [] } : {}),
      }))
    ),
    gaeste,
    ...(sicht === 'verwalten'
      ? {
          gastLink: {
            link: tagebuch.gast_link ? reiseGastLink(tagebuch.gast_link) : null,
            autoFreigabe: tagebuch.gast_auto_freigabe,
          },
        }
      : {}),
  };
}

/** The stored points of a leg; anything unreadable is left out, so the line stays straight. */
export function leseWegpunkte(json: string | null): ReiseWegpunkt[] {
  if (!json) return [];
  try {
    const wert: unknown = JSON.parse(json);
    if (!Array.isArray(wert)) return [];
    return wert.flatMap((p): ReiseWegpunkt[] =>
      Array.isArray(p) &&
      p.length === 2 &&
      typeof p[0] === 'number' &&
      typeof p[1] === 'number' &&
      Number.isFinite(p[0]) &&
      Number.isFinite(p[1])
        ? [[p[0], p[1]]]
        : []
    );
  } catch {
    return [];
  }
}

/**
 * The authors with the creator first, also for a post written before reise.beitrag_autor existed
 * (deploy window) that has no row for them.
 */
function mitErsteller(
  autoren: ReiseAutor[],
  beitrag: { autor: string; autor_name: string },
  gast: boolean
): ReiseAutor[] {
  const alle = autoren.some((a) => a.login === beitrag.autor)
    ? autoren
    : [{ login: beitrag.autor, name: beitrag.autor_name }, ...autoren];
  // Logins are addresses; guests see only the names
  return gast ? alle.map((a) => ({ ...a, login: '' })) : alle;
}

/** Authors of a post of the diary, or `undefined` if the diary has no such post. */
export async function leseBeitragAutoren(
  tagebuchId: number,
  beitragId: number
): Promise<{ login: string }[] | undefined> {
  const db = getDb();
  const row = await db
    .selectFrom('reise.beitrag')
    .select('autor')
    .where('id', '=', beitragId)
    .where('tagebuch_id', '=', tagebuchId)
    .executeTakeFirst();
  if (!row) return undefined;
  const autoren = await db
    .selectFrom('reise.beitrag_autor')
    .select('login')
    .where('beitrag_id', '=', beitragId)
    .execute();
  return [{ login: row.autor }, ...autoren];
}

export interface ReiseFotoDatei {
  datei: string;
  typ: ReiseFotoTyp;
  originalName: string;
  /** A photo without post is only shown to the person who uploaded it. */
  veroeffentlicht: boolean;
  hochgeladenVon: string;
}

/** Where the files of a photo of the diary are, or `undefined` if the diary has no such photo. */
export async function leseFotoDatei(
  tagebuchId: number,
  fotoId: number
): Promise<ReiseFotoDatei | undefined> {
  const row = await getDb()
    .selectFrom('reise.foto')
    .select(['datei', 'original_typ', 'original_name', 'beitrag_id', 'hochgeladen_von'])
    .where('id', '=', fotoId)
    .where('tagebuch_id', '=', tagebuchId)
    .executeTakeFirst();
  if (!row) return undefined;
  return {
    datei: row.datei,
    typ: row.original_typ,
    originalName: row.original_name,
    veroeffentlicht: row.beitrag_id !== null,
    hochgeladenVon: row.hochgeladen_von,
  };
}
