import type { FotoFile, FotoFileDetail, FotoFolderContent } from 'api/lib/fotos-model';
import { request } from '../../connection/api';
import type { Row, Section } from '../model';
import { count, day, join } from './labels';

const path = '/api/intern/fotos';

function httpsImage(url: string | null): string | undefined {
  return url?.startsWith('https://') ? url : undefined;
}

const kinds: Record<FotoFile['kind'], string> = { photo: 'Foto', video: 'Video', file: 'Datei' };

function metadata(file: FotoFile): string {
  return join([
    kinds[file.kind],
    day(file.takenAt ?? file.modifiedAt),
    file.width && file.height ? `${file.width} × ${file.height}` : undefined,
  ]);
}

function fileRow(file: FotoFile): Row {
  return {
    title: file.name,
    subtitle: metadata(file),
    imageUrl: httpsImage(file.thumbnailUrl),
    open: async () => {
      const current = await request<FotoFileDetail>(`${path}/dateien/${encodeURIComponent(file.id)}`);
      const imageUrl = httpsImage(current.imageUrl) ?? httpsImage(file.thumbnailUrl);
      return {
        title: current.name,
        description: metadata(file),
        rows: imageUrl ? [{ title: current.name, imageUrl }] : [],
        empty: 'Keine Vorschau verfügbar',
      };
    },
  };
}

export async function fotos(folder = ''): Promise<Section> {
  const data = await request<FotoFolderContent>(`${path}/ordner?pfad=${encodeURIComponent(folder)}`);
  return {
    title: folder ? data.name : 'Fotos',
    rows: [
      ...data.folders.map((child) => ({
        title: child.name,
        subtitle: child.childCount === null ? 'Ordner' : count(child.childCount, 'Eintrag', 'Einträge'),
        open: () => fotos(child.path),
      })),
      ...data.files.map(fileRow),
    ],
    empty: 'Dieser Ordner ist leer',
  };
}
