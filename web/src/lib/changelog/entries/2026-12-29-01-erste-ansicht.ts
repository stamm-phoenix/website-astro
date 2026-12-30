import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-29-01-erste-ansicht',
  date: '2026-12-29',
  title: 'Seiten zeigen ihre Daten sofort',
  changes: [
    {
      text: 'Die Übersicht und die meisten Seiten im Leitendenbereich zeigen ihre Daten schon beim Öffnen, statt sie erst danach zu laden. Das gilt auch für einzelne Aktionen, Abstimmungen, Reisetagebücher und Sammelbestellungen.',
      href: '/leitendenbereich',
    },
    {
      text: 'Läuft in der iPhone-App die Anmeldung ab, findest du deinen Text im Blog-Editor nach der Anmeldung mit demselben Konto wieder. Auch eine ungesendete Rückmeldung bleibt lesbar, wenn der Beitrag inzwischen freigegeben wurde.',
      href: '/leitendenbereich/blog',
    },
    'Dasselbe gilt jetzt auch für neue Protokolle, Checklisten und Sammelbestellungen, für Hinweise zu Protokollen und Artikeln, für Mails an Fahrende und beim Bearbeiten von Downloads.',
    'Links zu einer bestimmten Ansicht im Leitendenbereich zeigen direkt die passende Liste, zum Beispiel archivierte Sammelbestellungen oder die Aufgaben einer Aktion.',
    'Fehlt zu einer Aktion das Aufgabenprojekt, zeigt der Link einen Hinweis. Bestellungen und sonstige Einträge zeigen während des Ladens einen Ladestatus.',
    'Auch die Nachricht an die Familie beim Verlegen, Absagen oder Eintragen eines Nikolaus-Termins und die Eingaben zur nächsten Leitendenrunde bleiben beim neuen Anmelden erhalten.',
    'Beim erneuten Versand nach einer Anmeldung gehen Fahrtmails nur an die noch offenen Empfänger.',
    'Deine persönlichen Eingaben für eine Abrechnung bleiben auch bei einem Update während der erneuten Anmeldung verfügbar.',
    'Wenn die App deine Anmeldung vorübergehend nicht prüfen kann, bleiben deine gesicherten Eingaben bis zum Ablauf im Fenster.',
  ],
} satisfies ChangelogEntry;
