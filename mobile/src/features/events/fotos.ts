import { fromByteArray, toByteArray } from 'base64-js';
import type { FotoFile, FotoFileDetail, FotoFolderContent, FotoUploadSession } from 'api/lib/fotos-model';
import { request } from '../../connection/api';
import { pickImage, saveFile } from '../../platform/files';
import type { Action, Row, Section } from '../model';
import { count, day, join } from './labels';

const path = '/api/intern/fotos';

function httpsUrl(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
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
    imageUrl: httpsUrl(file.thumbnailUrl),
    open: async () => {
      const current = await request<FotoFileDetail>(`${path}/dateien/${encodeURIComponent(file.id)}`);
      const imageUrl = httpsUrl(current.imageUrl) ?? httpsUrl(file.thumbnailUrl);
      return {
        title: current.name,
        description: metadata(file),
        rows: imageUrl ? [{ title: current.name, imageUrl }] : [],
        empty: 'Keine Vorschau verfügbar',
        actions: current.downloadUrl ? [{
          label: 'Datei speichern',
          run: async () => {
            const url = httpsUrl(current.downloadUrl);
            if (!url) throw new Error('Die Datei ist nicht verfügbar.');
            const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
            if (!response.ok) throw new Error('Die Datei konnte nicht geladen werden.');
            const mime = response.headers.get('Content-Type') ?? 'application/octet-stream';
            const saved = await saveFile(current.name, mime, fromByteArray(new Uint8Array(await response.arrayBuffer())));
            return saved ? 'Datei gespeichert.' : 'Speichern abgebrochen.';
          },
        }] : undefined,
      };
    },
  };
}

function uploadAction(folder: string): Action {
  return {
    label: 'Foto hochladen',
    fields: [{ key: 'name', label: 'Dateiname', placeholder: 'z. B. Sommerlager', required: true }],
    run: async ({ name }) => {
      const stem = name?.trim().replace(/\.jpe?g$/i, '') ?? '';
      if (!stem || /["*:<>?/\\|]/.test(stem)) throw new Error('Gib einen gültigen Dateinamen ein.');
      const image = await pickImage();
      if (!image) return 'Fotoauswahl abgebrochen.';
      const bytes = toByteArray(image);
      const upload = await request<FotoUploadSession>(`${path}/upload`, {
        method: 'POST', body: { pfad: folder, name: `${stem}.jpg`, size: bytes.length, neu: true },
      });
      if (upload.exists) throw new Error('Der Dateiname ist belegt.');
      const url = httpsUrl(upload.uploadUrl);
      if (!url) throw new Error('Die Upload-Adresse ist ungültig.');
      const response = await fetch(url, {
        method: 'PUT', credentials: 'omit', body: bytes,
        signal: AbortSignal.timeout(60000),
        headers: { 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}` },
      });
      if (response.status !== 200 && response.status !== 201) throw new Error('Das Foto wurde nicht hochgeladen.');
      return `„${upload.name}“ hochgeladen.`;
    },
  };
}

export async function fotos(folder = ''): Promise<Section> {
  const data = await request<FotoFolderContent>(`${path}/ordner?pfad=${encodeURIComponent(folder)}`);
  return {
    title: folder ? data.name : 'Fotos',
    actions: [...(data.path ? [uploadAction(data.path)] : []), {
      label: 'Ordner erstellen',
      fields: [{ key: 'name', label: 'Ordnername', required: true }],
      run: async ({ name }) => {
        const unterordner = name?.trim() ?? '';
        if (!unterordner) throw new Error('Gib einen Ordnernamen ein.');
        await request(`${path}/ziel`, { method: 'POST', body: { pfad: data.path, unterordner } });
        return `Ordner „${unterordner}“ erstellt.`;
      },
    }],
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
