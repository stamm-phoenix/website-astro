import { gruppiereNachTag } from './reisetagebuch';
import { autorenNamen } from './reiseUebersicht';
import { reiseKategorie, reiseVerkehrsmittel } from '../../../api/lib/reisetagebuch-karte';
import type { ReiseExportDatei, ReiseTagebuch } from '../../../api/lib/reisetagebuch-model';

/**
 * The export of a diary as ZIP (docs/reisetagebuch.md, „Export“) without the browser parts:
 * names of the files, the tables and the raw data. Tested in `test/reise-export.test.ts`.
 */

/** Part of a file name from a title: letters and digits, the rest becomes `-`. */
export function dateiTeil(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** File names in the order of the timeline: `001_2026-07-24_Angekommen.jpg`. */
export function exportNamen(
  tagebuch: ReiseTagebuch,
  dateien: ReiseExportDatei[]
): Map<number, string> {
  const beitraege = new Map(tagebuch.beitraege.map((b) => [b.id, b]));
  const breite = Math.max(3, String(dateien.length).length);
  const namen = new Map<number, string>();
  dateien.forEach((datei, index) => {
    const beitrag = beitraege.get(datei.beitragId);
    const teile = [
      String(index + 1).padStart(breite, '0'),
      beitrag?.datum ?? '',
      dateiTeil(beitrag?.titel || beitrag?.ort || ''),
    ].filter(Boolean);
    namen.set(datei.fotoId, `${teile.join('_')}.${datei.typ}`);
  });
  return namen;
}

/**
 * One line of a CSV; fields with the separator, quotes or line breaks are quoted. Text that a
 * spreadsheet would run as a formula (`=`, `+`, `-`, `@`) gets a leading `'`; numbers stay.
 */
export function csvZeile(felder: (string | number | null)[], trenner: string): string {
  return felder
    .map((feld) => {
      const roh = feld === null ? '' : String(feld);
      const text = typeof feld === 'string' && /^[=+\-@\t\r]/.test(roh) ? `'${roh}` : roh;
      return /["\n\r]/.test(text) || text.includes(trenner)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
    })
    .join(trenner);
}

/** Byte order mark, so Excel reads the umlauts. */
const BOM = String.fromCharCode(0xfeff);

/** With BOM, so Excel reads the umlauts. */
function csv(zeilen: (string | number | null)[][], trenner: string): string {
  return `${BOM}${zeilen.map((zeile) => csvZeile(zeile, trenner)).join('\r\n')}\r\n`;
}

function tagNummern(tagebuch: ReiseTagebuch): Map<string, number> {
  return new Map(gruppiereNachTag(tagebuch.beitraege).map((tag) => [tag.datum, tag.nummer]));
}

/** One line per post, separated by `;` for Excel. */
export function beitraegeCsv(tagebuch: ReiseTagebuch, namen: Map<number, string>): string {
  const tage = tagNummern(tagebuch);
  return csv(
    [
      [
        'Datum',
        'Tag',
        'Titel',
        'Text',
        'Ort',
        'Unterwegs mit',
        'Breite',
        'Länge',
        'Von',
        'Dateien',
      ],
      ...tagebuch.beitraege.map((b) => [
        b.datum,
        tage.get(b.datum) ?? null,
        b.titel,
        b.text,
        b.ort,
        reiseVerkehrsmittel(b.verkehrsmittel)?.name ?? '',
        b.lat,
        b.lon,
        autorenNamen(b),
        b.fotos
          .map((f) => namen.get(f.id) ?? '')
          .filter(Boolean)
          .join(', '),
      ]),
    ],
    ';'
  );
}

/** One line per photo or video with its post, separated by `,` as Canva's bulk create reads it. */
export function canvaCsv(tagebuch: ReiseTagebuch, namen: Map<number, string>): string {
  const tage = tagNummern(tagebuch);
  return csv(
    [
      ['Datei', 'Datum', 'Tag', 'Titel', 'Ort', 'Text'],
      ...tagebuch.beitraege.flatMap((b) =>
        // Only the files that are in the archive
        b.fotos
          .filter((f) => namen.has(f.id))
          .map((f) => [
            namen.get(f.id) ?? '',
            b.datum,
            `Tag ${tage.get(b.datum) ?? ''}`,
            b.titel,
            b.ort,
            b.text,
          ])
      ),
    ],
    ','
  );
}

/** The diary as data: posts with their files, without logins. */
export function rohdaten(tagebuch: ReiseTagebuch, namen: Map<number, string>): string {
  const tage = tagNummern(tagebuch);
  return JSON.stringify(
    {
      titel: tagebuch.titel,
      beschreibung: tagebuch.beschreibung,
      beitraege: tagebuch.beitraege.map((b) => ({
        art: b.art === 'unterwegs' ? 'Unterwegs' : 'Ort',
        datum: b.datum,
        tag: tage.get(b.datum) ?? null,
        titel: b.titel,
        text: b.text,
        ort: b.ort,
        lat: b.lat,
        lon: b.lon,
        land: b.land,
        artDesOrtes: reiseKategorie(b.kategorie)?.name ?? null,
        unterwegsMit: reiseVerkehrsmittel(b.verkehrsmittel)?.name ?? null,
        gezogenUeber: b.wegpunkte.map(([lat, lon]) => ({ lat, lon })),
        von: autorenNamen(b),
        dateien: b.fotos.map((f) => ({
          datei: namen.get(f.id) ?? null,
          aufgenommenAm: f.aufgenommenAm,
          lat: f.lat,
          lon: f.lon,
        })),
        kommentare: b.kommentare.map((k) => ({ von: k.name, am: k.am, text: k.text })),
      })),
    },
    null,
    2
  );
}

/** „Reisetagebuch Sommerlager Schweden.zip“ */
export function exportDateiname(titel: string): string {
  const name = titel
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `Reisetagebuch ${name || 'Export'}.zip`;
}
