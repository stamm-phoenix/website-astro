import type { AbrechnungEingabe, AbrechnungSession } from 'api/lib/abrechnung-session';
import { request } from '../../connection/api';
import { today } from './format';

export interface SessionEditor {
  saved: AbrechnungEingabe;
  editable: boolean;
  save: (session: AbrechnungSession) => Promise<string>;
}

export async function sessionEditor(eventPath: string): Promise<SessionEditor> {
  const path = `${eventPath}/eingaben`;
  const saved = await request<AbrechnungEingabe>(path);
  return {
    saved,
    editable: saved.deleteAfter !== null && saved.deleteAfter >= today(),
    save: async (session) => {
      if (JSON.stringify(session) === JSON.stringify(saved.session)) return 'Keine Änderungen.';
      await request<AbrechnungEingabe>(path, { method: 'PUT', body: { session, etag: saved.etag } });
      return 'Deine Eingaben wurden gespeichert.';
    },
  };
}

export function natural(value: string | undefined, max: number, label: string): number | null {
  const text = value?.trim() ?? '';
  if (!text) return null;
  if (!/^\d+$/.test(text) || Number(text) > max) {
    throw new Error(`${label} muss eine ganze Zahl zwischen 0 und ${max} sein.`);
  }
  return Number(text);
}

export function postalCode(value: string | undefined): string {
  const text = value?.trim() ?? '';
  if (text && !/^\d{5}$/.test(text)) throw new Error('Die Postleitzahl muss fünfstellig sein.');
  return text;
}

export function time(value: string | undefined): string {
  const text = value?.trim() ?? '';
  if (text && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) throw new Error('Bitte gib die Uhrzeit im Format SS:MM an.');
  return text;
}
