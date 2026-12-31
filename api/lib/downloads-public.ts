import { sql } from 'kysely';
import { getDb } from './db';
import type { StoredDownload } from './downloads';
import type { PublicDownload } from './downloads-model';
export type { PublicDownload } from './downloads-model';

export function toPublicDownload(file: StoredDownload): PublicDownload {
  return {
    id: file.id,
    fileName: file.fileName,
    size: file.size,
    mimeType: file.mimeType,
    hasPreview: file.hasPreview,
    category: file.category,
    createdAt: file.createdAt,
    lastModifiedAt: file.lastModifiedAt,
  };
}

/** Selected public metadata; deleted files are omitted. */
export async function getPublicDownloads(ids: readonly string[]): Promise<PublicDownload[]> {
  if (!ids.length) return [];
  const uniqueIds = [...new Set(ids)];
  // Use one parameter even when the entries reference more than 2,100 distinct documents.
  const rows = await getDb()
    .selectFrom('content.download')
    .select([
      'id',
      'file_name',
      'size',
      'mime_type',
      'has_preview',
      'category',
      'created_at',
      'updated_at',
    ])
    .where(
      'id',
      'in',
      sql<string>`(
      SELECT id COLLATE Latin1_General_100_BIN2 FROM OPENJSON(${JSON.stringify(uniqueIds)})
      WITH (id varchar(64) '$')
    )`
    )
    .execute();
  const files = new Map(rows.map((row) => [row.id, row]));
  return uniqueIds.flatMap((id) => {
    const file = files.get(id);
    if (!file) return [];
    return [
      {
        id: file.id,
        fileName: file.file_name,
        size: Number(file.size),
        mimeType: file.mime_type,
        hasPreview: file.has_preview,
        category: file.category,
        createdAt: file.created_at.toISOString(),
        lastModifiedAt: file.updated_at.toISOString(),
      },
    ];
  });
}
