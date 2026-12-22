import { STAFF_MODULES } from './staffModuleList';
import type { StaffModule, StaffPage } from './staffModuleTypes';

/** Keep the modules in the order of the category, independent of the favorites catalog. */
const byPath = (...paths: string[]): StaffModule[] =>
  paths.flatMap((path) => STAFF_MODULES.filter((module) => module.href.split('/').at(-1) === path));

/**
 * Sections of the start page of the Leitendenbereich; empty sections are not shown. The
 * section „Nikolausdienst“ is rendered by `NikolausStaffSection.svelte`.
 */
export const STAFF_MODULE_SECTIONS: { id: string; title: string; modules: StaffModule[] }[] = [
  {
    id: 'leitendenrunde',
    title: 'Leitendenrunde & E-Mail',
    modules: byPath('aufgaben', 'protokolle', 'abstimmungen', 'email'),
  },
  {
    id: 'gruppen',
    title: 'Gruppenstunden',
    modules: byPath(
      'anwesenheit',
      'gruppenstunden',
      'gruppenstunden-hinweise',
      'schnupperanfragen'
    ),
  },
  {
    id: 'mitglieder',
    title: 'Mitglieder & Kontakte',
    // Keep permission-dependent links last so they cannot take another link's place on load.
    modules: byPath('mitglieder', 'personen', 'leitende', 'nami-abgleich'),
  },
  {
    id: 'aktionen',
    title: 'Aktionen & Fahrten',
    modules: byPath('aktionen', 'fahrten', 'fotos', 'reisetagebuch'),
  },
  {
    id: 'essensplanung',
    title: 'Essensplanung',
    modules: byPath('essensplanungen', 'essensplanung-steuerung', 'essensplanung-zutaten'),
  },
  {
    id: 'kasse',
    title: 'Kasse & Beiträge',
    modules: byPath('belege', 'eigenbeleg', 'abrechnung', 'beitraege', 'kostenstellen', 'sphaeren'),
  },
  {
    id: 'material',
    title: 'Material & Bestellungen',
    modules: byPath('verleih', 'inventur', 'sammelbestellungen'),
  },
  {
    id: 'website',
    title: 'Website pflegen',
    modules: byPath(
      'redaktion',
      'blog',
      'downloads',
      'fragen-und-antworten',
      'problemmeldungen',
      'qr-code'
    ),
  },
];

/** Keep the navigation of all kitchen pages as it is, including when a page is moved. */
export function isMealPlanningPage(path: string): boolean {
  const href = path.replace(/\/+$/, '');
  return STAFF_MODULE_SECTIONS.some(
    (section) =>
      section.id === 'essensplanung' && section.modules.some((module) => module.href === href)
  );
}

/** Show help only where it adds information. Keep the existing kitchen page headers. */
export function staffIntro(page: StaffPage): string | undefined {
  return (
    page.intro ?? (isMealPlanningPage(page.href) || page.introOpen ? page.description : undefined)
  );
}
