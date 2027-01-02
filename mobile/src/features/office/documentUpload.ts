import { ApiError, request, sendBytes } from '../../connection/api';
import { pickFile } from '../../platform/files';
import type { Action, Load } from '../model';

const uploadPath = '/api/intern/pflege/downloads/upload';

interface DownloadUpload {
  file: { name: string; bytes: Uint8Array };
  uploadId?: string;
}

async function uploadDownload(entry: DownloadUpload, replace: boolean): Promise<void> {
  const { name: fileName, bytes } = entry.file;
  const body = { fileName, size: bytes.byteLength, replace };
  if (!entry.uploadId) {
    const { uploadId, partSize } = await request<{ uploadId: string; partSize: number }>(uploadPath, {
      method: 'POST', body,
    });
    if (typeof uploadId !== 'string' || !/^[\w-]+$/.test(uploadId) ||
      !Number.isSafeInteger(partSize) || partSize <= 0) {
      throw new Error('Der Server hat unerwartet geantwortet.');
    }
    for (let start = 0, index = 0; start < bytes.byteLength; start += partSize, index++) {
      const part = bytes.slice(start, start + partSize);
      await sendBytes(`${uploadPath}/${uploadId}/${index}`, 'PUT', part, 'application/octet-stream');
    }
    entry.uploadId = uploadId;
  }
  try {
    await request(`${uploadPath}/${entry.uploadId}`, { method: 'POST', body });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'INCOMPLETE') {
      entry.uploadId = undefined;
      throw new Error('Die Datei ist nicht vollständig angekommen. Lade sie noch einmal hoch.');
    }
    throw error;
  }
}

export function downloadUploadAction(reload: Load, select = pickFile): Action {
  return {
    label: 'Datei hochladen',
    confirm: 'Bis zu 10 MB pro Datei. Nach dem Hochladen erscheint die Datei auf der öffentlichen Website.',
    async run() {
      const file = await select();
      if (!file) return 'Hochladen abgebrochen.';
      if (!file.bytes.byteLength) throw new Error('Die Datei ist leer.');
      const entry: DownloadUpload = { file };
      try {
        await uploadDownload(entry, false);
        return `„${file.name}“ hochgeladen.`;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'EXISTS') throw error;
        return {
          reload,
          title: file.name,
          description: 'Eine Datei mit diesem Namen gibt es bereits.',
          empty: '',
          rows: [],
          actions: [{
            label: 'Datei ersetzen',
            confirm: `„${file.name}“ auf der öffentlichen Website ersetzen?`,
            async run() {
              await uploadDownload(entry, true);
              return `„${file.name}“ ersetzt.`;
            },
          }],
        };
      }
    },
  };
}
