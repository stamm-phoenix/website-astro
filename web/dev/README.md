# Lokale Demo-Daten

`bun run dev:mock` lädt die Middleware nur im Astro-Devserver. Sie beantwortet alle
`/api/*`- und `/.auth/*`-Anfragen lokal. Unbekannte API-Pfade liefern 404, statt an
einen echten Dienst weitergeleitet zu werden. Das Mitgliedsformular nutzt einen
lokalen Embed-Ersatz, dessen Eingaben nicht versendet werden. Schreiben ändert nur
den Arbeitsspeicher dieses Prozesses. Ein Neustart setzt die Daten zurück.

Die Demo rechnet mit dem heutigen Datum (`MOCK_CLOCK=today`, Standard von `dev:mock` und
`start:mock`). Die Browserprüfungen setzen `MOCK_CLOCK=fixed`: dann ist das Demodatum der

1. Oktober 2026, und sie verwenden dasselbe
   Datum, während ihre Timer normal weiterlaufen. Demo-Login und Beispieladressen
   gewähren keine Berechtigung in Azure oder SharePoint. Der Demo-Login hat die Rollen Leitende,
   Kasse und Vorstand; `/.auth/login/aad?mock_admin=1` meldet zusätzlich mit der Rolle Admin an.

Die Mock-Dateien stammen aus PR #108. Aus der Browserprüfung in PR #103 wurden die
Ideen für simulierte Antworten und Prüfungen bei schmalen Viewports übernommen.
Die Zahlungsfunktion aus diesem PR gehört nicht zur Demo oder Testsuite.

Die Middleware ist vereinfacht. Beispielsweise simuliert sie keine konkurrierende
Kapazitätsreservierung oder Erkennung doppelter Nikolausbuchungen. Pflege-Endpunkte
prüfen ETags nicht durchgehend. Die Sammelbestellungs-Endpunkte prüfen ETags, damit
Browserprüfungen echte 409-Antworten und das Erhalten ungespeicherter Eingaben testen
können. Die API-Tests prüfen die tatsächlichen Buchungs- und Speicherregeln.

Die Playwright-Suite blockiert sämtliche externen HTTP-Anfragen, prüft beide
Viewportgrößen und schlägt bei nicht abgefangenen Browserfehlern fehl. Sie testet
die lokale Einbindung des Mitgliedsantrags, nicht den Code des externen Anbieters.

## Eingebackene Inhalte

Die öffentlichen Seiten backen ihre Inhalte beim Build ein (siehe
`docs/eingebackene-inhalte.md`). Standard ist `CONTENT_SOURCE=mock`: `bun run build` und der
Devserver nehmen dafür die Antworten dieser Mock-API (`handleMockGet`), ohne Server und ohne
Verzögerung. Der Devserver fragt bei jedem Seitenaufruf neu, Änderungen über die Mock-Pflege
erscheinen also nach dem Neuladen auch im HTML. `CONTENT_SOURCE=live bun run build` baut mit
den Daten der Produktion, `CONTENT_SOURCE=none` ohne eingebackene Inhalte.
