import { ApiError, fetchApi, saveFile } from './api';
import { MAX_ZIP_BYTES, buildZip, crc32, type ZipFile } from './fotoZip';
import { beitraegeCsv, canvaCsv, exportDateiname, exportNamen, rohdaten } from './reiseExport';
import {
  reiseFotoUrl,
  type ReiseExportDatei,
  type ReiseTagebuch,
} from '../../../api/lib/reisetagebuch-model';

/** Builds the export of a diary in the browser and saves it as one ZIP. */

const VIDEOS = new Set(['mp4', 'mov', 'webm']);

export class ExportZuGross extends Error {
  constructor(
    readonly bytes: number,
    readonly mitVideos: boolean
  ) {
    super('Der Export ist zu groß für ein ZIP auf diesem Gerät.');
    this.name = 'ExportZuGross';
  }
}

export interface ExportPlan {
  dateien: ReiseExportDatei[];
  bytes: number;
  /** Size without the videos, to offer an export without them when the whole is too large. */
  bytesOhneVideos: number;
}

export async function planeReiseExport(tagebuchId: number): Promise<ExportPlan> {
  const { dateien } = await fetchApi<{ dateien: ReiseExportDatei[] }>(
    `/intern/reisetagebuch/${tagebuchId}/export`
  );
  const summe = (liste: ReiseExportDatei[]) => liste.reduce((n, d) => n + d.bytes, 0);
  return {
    dateien,
    bytes: summe(dateien),
    bytesOhneVideos: summe(dateien.filter((d) => !VIDEOS.has(d.typ))),
  };
}

/** Downloads one original of our own API (with the login) and computes its CRC-32. */
async function lade(
  url: string,
  onBytes: (bytes: number) => void
): Promise<{ data: Blob; crc: number }> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error(`Download failed: ${response.status}`);
  const reader = response.body.getReader();
  const teile: Uint8Array<ArrayBuffer>[] = [];
  let crc = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    crc = crc32(value, crc);
    teile.push(value);
    onBytes(value.length);
  }
  return { data: new Blob(teile), crc };
}

function textDatei(name: string, text: string, modified: Date): ZipFile {
  const bytes = new TextEncoder().encode(text);
  return { name, data: new Blob([bytes]), crc: crc32(bytes), modified };
}

function dateienPassenZuBeitraegen(tagebuch: ReiseTagebuch, dateien: ReiseExportDatei[]): boolean {
  // The API numbers files in timeline order. The tables use the order shown in the diary.
  const gesehen = new Set<number>();
  let index = 0;
  for (const beitrag of tagebuch.beitraege) {
    for (const foto of beitrag.fotos) {
      const datei = dateien[index++];
      if (datei?.fotoId !== foto.id || datei.beitragId !== beitrag.id || gesehen.has(foto.id)) {
        return false;
      }
      gesehen.add(foto.id);
    }
  }
  return index === dateien.length;
}

/**
 * Packs the originals, `beitraege.csv`, `canva.csv` and `reisetagebuch.json` into one ZIP and
 * saves it. `onFortschritt` gets the share downloaded (0 to 1).
 */
export async function exportiereReisetagebuch(
  tagebuch: ReiseTagebuch,
  plan: ExportPlan,
  mitVideos: boolean,
  onFortschritt: (anteil: number) => void
): Promise<void> {
  if (!dateienPassenZuBeitraegen(tagebuch, plan.dateien)) {
    throw new ApiError(
      409,
      'Die Fotos oder Videos im Reisetagebuch haben sich geändert. Lade die Seite neu und starte den ZIP-Export erneut.'
    );
  }
  const dateien = mitVideos ? plan.dateien : plan.dateien.filter((d) => !VIDEOS.has(d.typ));
  const gesamt = mitVideos ? plan.bytes : plan.bytesOhneVideos;
  if (gesamt > MAX_ZIP_BYTES) throw new ExportZuGross(gesamt, mitVideos);
  const namen = exportNamen(tagebuch, dateien);
  const jetzt = new Date();
  const eintraege: ZipFile[] = [];
  let geladen = 0;
  for (const datei of dateien) {
    const { data, crc } = await lade(
      reiseFotoUrl(tagebuch.id, datei.fotoId, 'original'),
      (bytes) => {
        geladen += bytes;
        onFortschritt(gesamt > 0 ? Math.min(1, geladen / gesamt) : 1);
      }
    );
    eintraege.push({ name: `Dateien/${namen.get(datei.fotoId)}`, data, crc, modified: jetzt });
  }
  eintraege.push(
    textDatei('beitraege.csv', beitraegeCsv(tagebuch, namen), jetzt),
    textDatei('canva.csv', canvaCsv(tagebuch, namen), jetzt),
    textDatei('reisetagebuch.json', rohdaten(tagebuch, namen), jetzt)
  );
  saveFile(buildZip(eintraege), exportDateiname(tagebuch.titel));
}
