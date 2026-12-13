/**
 * Places and courses of the demo Reisetagebuch instead of Azure Maps. Registered before the
 * routes of a diary, whose `/:id` would take `orte` and `route` as an ID.
 */
import { route, json, error } from './mockCore';
import { ORTE } from './mock-data/reisetagebuch';
import { readReiseRoutenAnfrage } from '../../api/lib/validation/reisetagebuch';
import type { ReisePosition } from '../../api/lib/reisetagebuch-karte';

/** A winding course through the points, like a road. */
export function kurvig(eckpunkte: ReisePosition[]): [number, number][] {
  return eckpunkte.slice(1).flatMap((nach, teil) => {
    const von = eckpunkte[teil];
    return Array.from({ length: 21 }, (_, i): [number, number] => {
      const f = i / 20;
      const welle = Math.sin(f * Math.PI * 4) * 0.03 * (i % 20 === 0 ? 0 : 1);
      return [von.lat + (nach.lat - von.lat) * f + welle, von.lon + (nach.lon - von.lon) * f];
    }).slice(teil === 0 ? 0 : 1);
  });
}

route('GET', '/api/intern/reisetagebuch/orte', (req) => {
  const suche = (req.query.get('suche') ?? '').toLowerCase();
  if (suche) return json({ orte: ORTE.filter((o) => o.name.toLowerCase().includes(suche)) });
  return json({
    ort: {
      name: 'Uppsala, Schweden',
      lat: Number(req.query.get('lat')),
      lon: Number(req.query.get('lon')),
      land: 'SE',
    },
  });
});

route('GET', '/api/intern/reisetagebuch/route', (req) => {
  try {
    const anfrage = readReiseRoutenAnfrage(req.query);
    return json({ punkte: kurvig(anfrage.punkte) });
  } catch {
    return error(400, 'VALIDATION', 'Die Strecke ist ungültig.');
  }
});
