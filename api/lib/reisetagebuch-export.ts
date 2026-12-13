import { getDb } from './db';
import type { ReiseExportDatei } from './reisetagebuch-model';

/**
 * The files of a diary for the export (docs/reisetagebuch.md): every photo and video on a post,
 * in the order of the timeline, with type and size, so the browser can name them and check the
 * size before it downloads the originals.
 */
export async function leseReiseExport(tagebuchId: number): Promise<ReiseExportDatei[]> {
  const rows = await getDb()
    .selectFrom('reise.foto as f')
    .innerJoin('reise.beitrag as b', 'b.id', 'f.beitrag_id')
    .select(['f.id', 'f.beitrag_id', 'f.original_typ', 'f.bytes', 'f.original_name'])
    .where('f.tagebuch_id', '=', tagebuchId)
    .orderBy('b.datum')
    .orderBy('b.reihenfolge')
    .orderBy('b.id')
    .orderBy('f.position')
    .orderBy('f.id')
    .execute();
  return rows.map((row) => ({
    fotoId: row.id,
    beitragId: row.beitrag_id ?? 0,
    typ: row.original_typ,
    bytes: row.bytes,
    originalName: row.original_name,
  }));
}
