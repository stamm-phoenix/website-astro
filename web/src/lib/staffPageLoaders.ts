import { abrechnungen } from './abrechnungStore.svelte';
import { abstimmungenStore, abstimmungStore } from './abstimmungen';
import { prefetchTaskProtocols, prefetchTasks, prefetchTaskUsers } from './aufgabenStore.svelte';
import { kassenRolle } from './belegeRolle.svelte';
import {
  aktionBeitraegeStore,
  prefetchCampflowEvent,
  prefetchCampflowEvents,
} from './campflowStore.svelte';
import { contentReviews } from './contentReviewStore.svelte';
import { prefetchFotoFolder } from './fotoOrdnerStore.svelte';
import { inventurPflege } from './inventurStore.svelte';
import {
  aktionenPflege,
  anwesenheitOverview,
  beitraegeStore,
  belegePflege,
  blogPflege,
  campflowBelegeStore,
  downloadsPflege,
  essensplanungMeine,
  essensplanungSteuerung,
  faqPflege,
  gruppenstundenPflege,
  kostenstellenStore,
  leitendePflege,
  mitgliederStore,
  namiAbgleichStore,
  offeneBeitraegeStore,
  personenPflege,
  problemmeldungenPflege,
  protokollEditorOverview,
  protokollePflege,
  sammelCampaigns,
} from './pflegeStore.svelte';
import { postfachListe, postfachStart } from './postfachStore.svelte';
import { protokollAufgaben } from './protokollAufgabenStore.svelte';
import { prefetchPersonen } from './protokollEditorPersonen.svelte';
import { reiseTagebuch, reiseTagebuecher } from './reisetagebuchStore.svelte';
import { schnupperPflege } from './schnupperStore.svelte';
import type { StaffRequest, StaffSource } from './staffPageRequests';
import { staffUsage } from './staffUsageStore.svelte';
import { prefetchVorstand } from './vorstandStore.svelte';

type Loader = (param: string) => Promise<unknown>;

/**
 * How each source of a page is loaded into its store before the page opens. Loaded on the first
 * link pointed at, because it brings the stores of all pages.
 *
 * `null`: the page keeps this data itself (an editor or a form that takes the answer over once),
 * or the header and the menu hold it already.
 */
const LOADERS: Record<StaffSource, Loader | null> = {
  anmeldung: null,
  nikolausStatus: null,
  favoriten: null,
  zuletzt: null,
  ich: null,
  einstellungen: null,
  protokollInhalt: null,
  abrechnungEingaben: null,
  sammelbestellung: null,
  blogBeitrag: null,
  haeufig: () => staffUsage.prefetch(),
  aufgaben: () => prefetchTasks(),
  aufgabenBenutzer: () => prefetchTaskUsers(),
  // The Protokolle and the Vorschläge of the Aufgaben keep a copy each
  protokolle: () => protokollePflege.prefetch(),
  aufgabenProtokolle: () => prefetchTaskProtocols(),
  protokollEditor: () => protokollEditorOverview.prefetch(),
  protokollPersonen: () => prefetchPersonen(),
  protokollAufgaben: () => protokollAufgaben.prefetch(),
  abstimmungen: () => abstimmungenStore.prefetch(),
  abstimmung: (id) => abstimmungStore.prefetch(Number(id)),
  personen: () => personenPflege.prefetch(),
  postfachStart: () => postfachStart.prefetch(),
  postfach: (id) => postfachListe.prefetch(id),
  anwesenheit: () => anwesenheitOverview.prefetch(),
  mitglieder: () => mitgliederStore.prefetch(),
  namiAbgleich: () => namiAbgleichStore.prefetch(),
  schnupperanfragen: () => schnupperPflege.prefetch(),
  aktionen: () => prefetchCampflowEvents(),
  aktion: (id) => prefetchCampflowEvent(id),
  aktionBeitraege: (id) => aktionBeitraegeStore.prefetch(id),
  aktionenKalender: () => aktionenPflege.prefetch(),
  fotos: () => prefetchFotoFolder(''),
  reisetagebuecher: () => reiseTagebuecher.prefetch(),
  reisetagebuch: (id) => reiseTagebuch.prefetch(Number(id)),
  essensplanungMeine: () => essensplanungMeine.prefetch(),
  essensplanungSteuerung: () => essensplanungSteuerung.prefetch(),
  belege: () => belegePflege.prefetch(),
  belegeCampflow: () => campflowBelegeStore.prefetch(),
  belegeRolle: () => kassenRolle.prefetch(),
  vorstand: () => prefetchVorstand(),
  abrechnung: (param) => {
    const [id, kostenstelle = ''] = param.split('|');
    return abrechnungen.prefetch({ id, kostenstelle });
  },
  beitraege: () => beitraegeStore.prefetch(),
  beitraegeMeine: () => offeneBeitraegeStore.prefetch(),
  kostenstellen: () => kostenstellenStore.prefetch(),
  sammelbestellungen: () => sammelCampaigns.prefetch(),
  inventur: () => inventurPflege.prefetch(),
  redaktion: () => contentReviews.prefetch(),
  gruppenstunden: () => gruppenstundenPflege.prefetch(),
  leitende: () => leitendePflege.prefetch(),
  downloads: () => downloadsPflege.prefetch(),
  problemmeldungen: () => problemmeldungenPflege.prefetch(),
  fragen: () => faqPflege.prefetch(),
  blog: () => blogPflege.prefetch(),
};

/** Loads what a page needs into its store, unless that is there or on its way already. */
export function loadAhead({ source, param }: StaffRequest): Promise<unknown> | null {
  return LOADERS[source]?.(param) ?? null;
}
