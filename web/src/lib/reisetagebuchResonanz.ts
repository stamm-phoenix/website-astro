import { sendApi } from './api';
import type {
  ReiseGastAnsicht,
  ReiseKommentarInput,
  ReiseReaktionInput,
  ReiseTagebuch,
} from '../../../api/lib/reisetagebuch-model';

/**
 * Reacting and commenting in a diary, for Leitende with their login or for a guest with the
 * personal link. Each action shows the view the API answered with; a failure is thrown.
 */
export interface ResonanzAktionen {
  reagiere(input: ReiseReaktionInput): Promise<void>;
  kommentiere(input: ReiseKommentarInput): Promise<void>;
  loescheKommentar(kommentarId: number): Promise<void>;
}

export function staffResonanz(
  tagebuchId: number,
  zeige: (tagebuch: ReiseTagebuch) => void
): ResonanzAktionen {
  const basis = `/intern/reisetagebuch/${tagebuchId}`;
  return {
    reagiere: async (input) =>
      zeige(await sendApi<ReiseTagebuch>('POST', `${basis}/reaktionen`, input)),
    kommentiere: async (input) =>
      zeige(await sendApi<ReiseTagebuch>('POST', `${basis}/kommentare`, input)),
    loescheKommentar: async (id) =>
      zeige(await sendApi<ReiseTagebuch>('DELETE', `${basis}/kommentare/${id}`)),
  };
}

export function gastResonanz(
  token: string,
  zeige: (ansicht: ReiseGastAnsicht) => void
): ResonanzAktionen {
  const senden = async (pfad: string, body: object) =>
    zeige(await sendApi<ReiseGastAnsicht>('POST', `/reisetagebuch/${pfad}`, { token, ...body }));
  return {
    reagiere: (input) => senden('reaktion', input),
    kommentiere: (input) => senden('kommentar', input),
    loescheKommentar: (kommentarId) => senden('kommentar-loeschen', { kommentarId }),
  };
}

/** „Anna, Ben und 2 weitere“ for the title of a reaction. */
export function reaktionNamen(namen: string[]): string {
  if (namen.length <= 3) return namen.join(', ');
  return `${namen.slice(0, 2).join(', ')} und ${namen.length - 2} weitere`;
}
