/** Legs of the demo Reisetagebuch along roads: a winding invented course instead of Azure Maps. */
import { route, json, error, notFound } from './mockCore';
import { ansicht, finde } from './mockReisetagebuch';
import { gaeste, tagebuecher } from './mock-data/reisetagebuch';
import { readReiseToken } from '../../api/lib/validation/reisetagebuch-gaeste';
import {
  reiseStrecken,
  reiseVerkehrsmittel,
  type ReiseStreckenVerlauf,
} from '../../api/lib/reisetagebuch-karte';
import type { ReiseBeitrag } from '../../api/lib/reisetagebuch-model';

function verlaeufe(beitraege: ReiseBeitrag[]): ReiseStreckenVerlauf[] {
  return reiseStrecken(beitraege).flatMap((s) => {
    const art = reiseVerkehrsmittel(s.verkehrsmittel)?.art;
    if (art !== 'strasse' && art !== 'weg') return [];
    const punkte = Array.from({ length: 21 }, (_, i): [number, number] => {
      const f = i / 20;
      const welle = Math.sin(f * Math.PI * 4) * 0.03 * (i % 20 === 0 ? 0 : 1);
      return [
        s.von.lat + (s.nach.lat - s.von.lat) * f + welle,
        s.von.lon + (s.nach.lon - s.von.lon) * f,
      ];
    });
    return [{ beitragId: s.beitragId, von: s.von, nach: s.nach, punkte }];
  });
}

route('GET', '/api/intern/reisetagebuch/:id/strecken', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  return json({ strecken: verlaeufe(ansicht(t).beitraege) });
});

route('POST', '/api/reisetagebuch/strecken', (req) => {
  const token = readReiseToken(req.json, 'token');
  const gast = gaeste.find((g) => g.token === token && g.status === 'freigegeben');
  const t = tagebuecher.find((x) => x.id === gast?.tagebuchId);
  if (!gast || !t) {
    return error(
      404,
      'NOT_FOUND',
      'Dieser Link gilt nicht mehr. Frag die Person, die ihn dir geschickt hat, nach einem neuen.'
    );
  }
  return json({ strecken: verlaeufe(ansicht(t, gast).beitraege) });
});
