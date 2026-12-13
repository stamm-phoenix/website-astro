import sharp from 'sharp';
import { CONFIG } from './config';
import { getDb } from './db';
import { neueFotoDatei, speichereReiseFoto } from './reisetagebuch-fotos';
import {
  erstelleReiseBeitrag,
  erstelleReiseTagebuch,
  merkeGesehen,
} from './reisetagebuch-schreiben';
import { speichereFotoZeile } from './reisetagebuch-foto-zeilen';
import { fuegeReisePersonHinzu } from './reisetagebuch-personen';
import { neuerReiseToken } from './reisetagebuch-gaeste';

/**
 * An invented diary for PR previews: the preview test account as owner, an invented co-author
 * and two days with photos (drawn here, stored in the preview's blob container).
 */

const SCHWEDENFAHRT = 'Schwedenfahrt (Test)';
const AUTORIN = { login: 'reise-test@example.invalid', name: 'Anna Beispiel' };

async function bild(farbe: string, text: string): Promise<Uint8Array> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067">` +
    `<rect width="100%" height="100%" fill="${farbe}"/>` +
    `<text x="50%" y="50%" font-size="96" text-anchor="middle" fill="#ffffff">${text}</text></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).jpeg().toBuffer());
}

async function foto(
  tagebuchId: number,
  login: string,
  farbe: string,
  text: string,
  lat: number,
  lon: number
): Promise<number> {
  const bytes = await bild(farbe, text);
  const datei = neueFotoDatei();
  const groesse = await speichereReiseFoto(tagebuchId, datei, 'jpg', bytes);
  if (!groesse) throw new Error('Preview photo could not be stored');
  const gespeichert = await speichereFotoZeile(
    tagebuchId,
    {
      datei,
      typ: 'jpg',
      originalName: `${text}.jpg`,
      bytes: bytes.length,
      ...groesse,
      aufgenommenAm: null,
      lat,
      lon,
    },
    login
  );
  return gespeichert.id;
}

export async function seedPreviewReisetagebuch(): Promise<void> {
  const vorhanden = await getDb()
    .selectFrom('reise.tagebuch')
    .select('id')
    .top(1)
    .executeTakeFirst();
  if (vorhanden) return;
  const besitzer = {
    login: (CONFIG.staff.previewOnlyLogins[0] ?? 'preview@example.invalid').toLowerCase(),
    name: 'Vorschau Leitung',
  };
  const id = await erstelleReiseTagebuch(
    { titel: SCHWEDENFAHRT, beschreibung: 'Erfundene Fahrt für die Vorschau.' },
    besitzer
  );
  await fuegeReisePersonHinzu(id, { ...AUTORIN, rolle: 'autor' }, besitzer.login);
  const ankunft = await foto(id, besitzer.login, '#003056', 'Ankunft', 59.3293, 18.0686);
  await erstelleReiseBeitrag(
    id,
    {
      art: 'ort',
      datum: '2026-07-24',
      titel: 'Angekommen in Stockholm',
      text: 'Nach der langen Fahrt sind alle müde, aber glücklich.',
      ort: 'Stockholm, Schweden',
      lat: 59.3293,
      lon: 18.0686,
      land: 'SE',
      kategorie: 'sehenswert',
      verkehrsmittel: null,
      wegpunkte: [],
      fotos: [ankunft],
    },
    besitzer
  );
  const see = await foto(id, AUTORIN.login, '#2f6b3a', 'Am See', 59.8586, 17.6389);
  const zelte = await foto(id, AUTORIN.login, '#810a1a', 'Zeltplatz', 59.8601, 17.6412);
  const beitrag = await erstelleReiseBeitrag(
    id,
    {
      art: 'ort',
      datum: '2026-07-25',
      titel: 'Zeltplatz am See',
      text: 'Die Kohten stehen, das Wasser ist kalt.\n\nAbends gab es Stockbrot.',
      ort: 'Uppsala, Schweden',
      lat: 59.8586,
      lon: 17.6389,
      land: 'SE',
      kategorie: 'zeltplatz',
      verkehrsmittel: null,
      wegpunkte: [],
      fotos: [see, zelte],
    },
    AUTORIN
  );
  await merkeGesehen(id, [beitrag], besitzer);
}

/** A guest link, an approved guest and an open request for the invented diary (invented addresses). */
export async function seedPreviewReisetagebuchGaeste(): Promise<void> {
  const db = getDb();
  if (await db.selectFrom('reise.gast').select('id').top(1).executeTakeFirst()) return;
  const tagebuch = await db.selectFrom('reise.tagebuch').select('id').top(1).executeTakeFirst();
  if (!tagebuch) return;
  await db
    .updateTable('reise.tagebuch')
    .set({ gast_link: neuerReiseToken() })
    .where('id', '=', tagebuch.id)
    .execute();
  await db
    .insertInto('reise.gast')
    .values([
      {
        tagebuch_id: tagebuch.id,
        name: 'Oma Erika (Test)',
        email: 'erika-test@example.invalid',
        token: neuerReiseToken(),
        bild_token: neuerReiseToken(),
        status: 'freigegeben',
        freigegeben_von: 'preview',
        freigegeben_am: new Date(),
      },
      {
        tagebuch_id: tagebuch.id,
        name: 'Opa Kurt (Test)',
        email: 'kurt-test@example.invalid',
        token: neuerReiseToken(),
        bild_token: neuerReiseToken(),
        status: 'angefragt',
        freigegeben_von: null,
        freigegeben_am: null,
      },
    ])
    .execute();
}

/** Invented reactions and a comment on the first post of the invented diary. */
export async function seedPreviewReisetagebuchResonanz(): Promise<void> {
  const db = getDb();
  if (await db.selectFrom('reise.reaktion').select('id').top(1).executeTakeFirst()) return;
  const beitrag = await db
    .selectFrom('reise.beitrag')
    .select('id')
    .orderBy('id')
    .top(1)
    .executeTakeFirst();
  if (!beitrag) return;
  await db
    .insertInto('reise.reaktion')
    .values([
      {
        beitrag_id: beitrag.id,
        foto_id: null,
        wer: AUTORIN.login,
        name: AUTORIN.name,
        emoji: '❤️',
      },
      {
        beitrag_id: beitrag.id,
        foto_id: null,
        wer: AUTORIN.login,
        name: AUTORIN.name,
        emoji: '🔥',
      },
    ])
    .execute();
  await db
    .insertInto('reise.kommentar')
    .values({
      beitrag_id: beitrag.id,
      foto_id: null,
      wer: AUTORIN.login,
      name: AUTORIN.name,
      text: 'Was für eine Fahrt! (Test)',
    })
    .execute();
}

/**
 * Kind of place, country and means of travel for the posts of the invented diary seeded before
 * these existed; only posts that have none of them get them.
 */
export async function seedPreviewReisetagebuchKarte(): Promise<void> {
  const db = getDb();
  const ohne = await db
    .selectFrom('reise.beitrag as b')
    .innerJoin('reise.tagebuch as t', 't.id', 'b.tagebuch_id')
    .select(['b.id'])
    // Only the invented diary; posts testers wrote stay as they are
    .where('t.titel', '=', SCHWEDENFAHRT)
    .where('b.kategorie', 'is', null)
    .where('b.verkehrsmittel', 'is', null)
    .where('b.land', 'is', null)
    .where('b.lat', 'is not', null)
    .orderBy('b.datum')
    .orderBy('b.id')
    .execute();
  for (const [index, beitrag] of ohne.entries()) {
    await db
      .updateTable('reise.beitrag')
      .set({
        land: 'SE',
        kategorie: index === 0 ? 'sehenswert' : 'zeltplatz',
      })
      .where('id', '=', beitrag.id)
      .execute();
  }
}

/**
 * The owner of the invented diary as second author of the post of the co-author, as if they had
 * changed it; only when that post has a single author.
 */
export async function seedPreviewReisetagebuchAutoren(): Promise<void> {
  const db = getDb();
  const beitrag = await db
    .selectFrom('reise.beitrag')
    .select('id')
    .where('autor', '=', AUTORIN.login)
    .orderBy('id')
    .top(1)
    .executeTakeFirst();
  if (!beitrag) return;
  const autoren = await db
    .selectFrom('reise.beitrag_autor')
    .select('login')
    .where('beitrag_id', '=', beitrag.id)
    .execute();
  if (autoren.length !== 1) return;
  await db
    .insertInto('reise.beitrag_autor')
    .values({
      beitrag_id: beitrag.id,
      login: (CONFIG.staff.previewOnlyLogins[0] ?? 'preview@example.invalid').toLowerCase(),
      name: 'Vorschau Leitung',
    })
    .execute();
}

/**
 * A post „Unterwegs“ by bus from Stockholm to Uppsala, pulled through Sigtuna, first on the day of
 * the arrival in Uppsala; only when the invented diary has none yet.
 */
export async function seedPreviewReisetagebuchUnterwegs(): Promise<void> {
  const db = getDb();
  const tagebuch = await db
    .selectFrom('reise.tagebuch')
    .select('id')
    .where('titel', '=', SCHWEDENFAHRT)
    .executeTakeFirst();
  if (!tagebuch) return;
  const da = await db
    .selectFrom('reise.beitrag')
    .select('id')
    .where('tagebuch_id', '=', tagebuch.id)
    .where('art', '=', 'unterwegs')
    .executeTakeFirst();
  if (da) return;
  await erstelleReiseBeitrag(
    tagebuch.id,
    {
      art: 'unterwegs',
      datum: '2026-07-25',
      nach: null,
      titel: 'Mit dem Bus nach Uppsala',
      text: 'Kurzer Halt in Sigtuna.',
      ort: '',
      lat: null,
      lon: null,
      land: null,
      kategorie: null,
      verkehrsmittel: 'bus',
      wegpunkte: [[59.6173, 17.7236]],
      fotos: [],
    },
    AUTORIN
  );
}
