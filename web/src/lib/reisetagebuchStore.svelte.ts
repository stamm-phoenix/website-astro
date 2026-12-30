import { createResource } from './resource.svelte';
import type { ReiseTagebuch, ReiseTagebuchKarte } from '../../../api/lib/reisetagebuch-model';

/** The diaries of the person and the open diary of the Reisetagebuch. */
export const reiseTagebuecher = createResource<
  ReiseTagebuchKarte[],
  void,
  { tagebuecher: ReiseTagebuchKarte[] }
>('/intern/reisetagebuch', {
  transform: (answer) => answer.tagebuecher,
  loadError:
    'Die Reisetagebücher konnten nicht geladen werden. Prüfe deine Verbindung und lade die Seite neu.',
});

export const reiseTagebuch = createResource<ReiseTagebuch, number>(
  (id) => `/intern/reisetagebuch/${id}`,
  {
    initialUrl: /^\/api\/intern\/reisetagebuch\/\d+$/,
    loadError:
      'Das Reisetagebuch konnte nicht geladen werden. Prüfe deine Verbindung und lade die Seite neu.',
  }
);
