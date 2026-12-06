/** Texts of the map of one visit in the Route, kept free of Leaflet so they can be tested. */

/**
 * Distance as the crow flies, rounded so it reads well while walking or driving. When only the
 * town of the address is known, the distance leads to the town and never says „Du bist da“.
 */
export function entfernungText(meters: number, approximate = false): string {
  if (approximate) {
    if (meters < 1000) return 'Du bist im Ort – das genaue Haus ist nicht bekannt';
    return `Noch ca. ${Math.round(meters / 1000).toLocaleString('de-DE')} km bis zum Ort – das genaue Haus ist nicht bekannt`;
  }
  if (meters < 20) return 'Du bist da';
  if (meters < 995) return `Noch ca. ${Math.round(meters / 10) * 10} m Luftlinie`;
  const km = Math.round(meters / 100) / 10;
  return `Noch ca. ${km.toLocaleString('de-DE')} km Luftlinie`;
}

/** Accuracy above which the own position is called rough. */
export const UNGENAU_AB_METER = 100;

/** Note on a rough position, or `null` when it is precise enough. */
export function genauigkeitText(accuracy: number): string | null {
  if (accuracy <= UNGENAU_AB_METER) return null;
  return `Dein Standort ist ungenau (± ${Math.round(accuracy / 10) * 10} m)`;
}

/** Codes of `GeolocationPositionError`. */
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

/** What went wrong when the browser did not give the own position, and what to do. */
export function standortFehlerText(code: number | null): string {
  if (code === null) {
    return 'Dein Browser kann deinen Standort nicht zeigen. Die Adresse siehst du trotzdem auf der Karte.';
  }
  if (code === PERMISSION_DENIED) {
    return 'Dein Standort ist nicht freigegeben. Erlaube ihn in den Einstellungen deines Browsers für diese Seite und öffne die Karte neu.';
  }
  if (code === TIMEOUT) {
    return 'Dein Standort wurde noch nicht gefunden. Geh kurz ins Freie oder schalte die Ortung am Handy ein.';
  }
  return 'Dein Standort wurde nicht gefunden. Schalte die Ortung am Handy ein und öffne die Karte neu.';
}
