import { POSTFAECHER } from '../../../api/lib/postfach-liste';
import { POSTFACH_PATH } from './postfaecher';
import type { StaffPage } from './staffModuleTypes';

/** The start page of the Leitendenbereich. */
export const STAFF_HOME: StaffPage = {
  href: '/leitendenbereich',
  title: 'Leitendenbereich',
  description: 'Interner Bereich für die Leitenden des DPSG Stamm Phoenix.',
};

/** Pages below a module that have no tile of their own. */
export const STAFF_SUBPAGES: StaffPage[] = [
  {
    href: '/leitendenbereich/aufgaben/projekte',
    title: 'Projekte',
    description: 'Projekte bündeln Aufgaben für Aktionen und andere Vorhaben.',
    parent: '/leitendenbereich/aufgaben',
  },
  {
    href: '/leitendenbereich/aufgaben/vorlagen',
    title: 'Vorlagen',
    description: 'Wiederverwendbare Vorlagen für die Aufgaben einer Aktion.',
    parent: '/leitendenbereich/aufgaben',
  },
  {
    href: '/leitendenbereich/aufgaben/vorschlaege',
    title: 'Aufgabenvorschläge',
    description: 'Aufgabenvorschläge aus Protokollen prüfen und übernehmen.',
    parent: '/leitendenbereich/aufgaben',
  },
  {
    href: '/leitendenbereich/abstimmungen/abstimmung',
    title: 'Abstimmung',
    description: 'Bei einer Abstimmung mitmachen, das Ergebnis ansehen und dazu einladen.',
    parent: '/leitendenbereich/abstimmungen',
  },
  {
    href: '/leitendenbereich/reisetagebuch/tagebuch',
    title: 'Reisetagebuch',
    description:
      'Ein Reisetagebuch mit Zeitstrahl, Karte und Fotos ansehen und Beiträge schreiben.',
    parent: '/leitendenbereich/reisetagebuch',
  },
  {
    href: '/leitendenbereich/reisetagebuch/praesentation',
    title: 'Präsentation',
    heading: 'Präsentation des Reisetagebuchs',
    description: 'Ein Reisetagebuch als Diashow für Vorstellabende und Versammlungen.',
    parent: '/leitendenbereich/reisetagebuch/tagebuch',
  },
  {
    href: '/leitendenbereich/aktionen/aktion',
    title: 'Aktion',
    description: 'Teilnehmende einer Aktion aus CampFlow.',
    parent: '/leitendenbereich/aktionen',
  },
  {
    href: '/leitendenbereich/abrechnung/detail',
    title: 'Aktion',
    heading: 'Abrechnung einer Aktion',
    description:
      'Teilnehmende, Einnahmen und Ausgaben, KJR-Zuschuss und Kurzbeschreibung einer Aktion.',
    parent: '/leitendenbereich/abrechnung',
  },
  {
    href: '/leitendenbereich/blog/beitrag',
    title: 'Beitrag',
    description: 'Einen Blogbeitrag schreiben, bebildern und veröffentlichen.',
    parent: '/leitendenbereich/blog',
  },
  {
    href: '/leitendenbereich/protokolle/protokoll',
    title: 'Protokoll',
    description: 'Ein Protokoll der Leitendenrunde schreiben oder live mitlesen.',
    parent: '/leitendenbereich/protokolle',
  },
  {
    href: '/leitendenbereich/protokolle/praesentation',
    title: 'Präsentation',
    heading: 'Präsentation des Protokolls',
    description:
      'Ein Protokoll der Leitendenrunde live und gut lesbar für Fernseher und Bildschirmfreigabe.',
    parent: '/leitendenbereich/protokolle/protokoll',
  },
  {
    href: '/leitendenbereich/sammelbestellungen/detail',
    title: 'Sammelbestellung',
    description:
      'Bestellliste, Nachrichten, Zahlung und Auslieferung einer Sammelbestellung verwalten.',
    parent: '/leitendenbereich/sammelbestellungen',
  },
  {
    href: '/leitendenbereich/wieder-angemeldet',
    title: 'Wieder angemeldet',
    description: 'Nach einer abgelaufenen Anmeldung zurück zum Speichern im anderen Fenster.',
    intro:
      'Du bist wieder angemeldet. Schließe dieses Fenster und tippe im anderen Fenster noch einmal auf „Speichern“.',
    introOpen: true,
  },
  // Old addresses of single mailboxes: they only lead on to the module „Postfächer“
  ...POSTFAECHER.map((postfach) => ({
    href: `${POSTFACH_PATH}/${postfach.id}`,
    title: postfach.name,
    description: `E-Mails an ${postfach.address}.`,
    parent: POSTFACH_PATH,
  })),
];
