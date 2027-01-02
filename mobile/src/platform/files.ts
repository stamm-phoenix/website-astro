import { fromByteArray, toByteArray } from 'base64-js';
import { fileBytes, putPhoto } from '../connection/api';

// Load the native picker only for an explicit file action.
export async function pickImage(): Promise<string | null> {
  const { PhoenixFiles } = await import('app-phoenixlogin');
  return await new PhoenixFiles().pickImage() || null;
}

export async function pickFile(): Promise<{ name: string; bytes: Uint8Array } | null> {
  const { PhoenixFiles } = await import('app-phoenixlogin');
  const result = await new PhoenixFiles().pickFile();
  if (!result) return null;

  const document: unknown = JSON.parse(result);
  if (
    !document || typeof document !== 'object' ||
    !('fileName' in document) || typeof document.fileName !== 'string' ||
    !('base64' in document) || typeof document.base64 !== 'string'
  ) {
    throw new Error('Die Dateidaten sind ungültig.');
  }
  return { name: document.fileName, bytes: toByteArray(document.base64) };
}

export async function saveFile(name: string, mime: string, base64: string): Promise<boolean> {
  const { PhoenixFiles } = await import('app-phoenixlogin');
  return new PhoenixFiles().saveFile(name.replace(/[/\\]/g, '_'), mime, base64);
}

export async function downloadFile(path: string, name: string, mime: string, body?: object): Promise<boolean> {
  const bytes = await fileBytes(path, body);
  return saveFile(name, mime, fromByteArray(new Uint8Array(bytes)));
}

export async function uploadPhoto<T>(path: string, base64: string, etag?: string): Promise<T> {
  return putPhoto<T>(path, toByteArray(base64), etag);
}
