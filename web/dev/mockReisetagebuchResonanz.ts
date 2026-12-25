/** Reactions and comments of the demo Reisetagebuch, for the demo login and for guests. */
import { route, json, error, notFound } from './mockCore';
import { ansicht, finde } from './mockReisetagebuch';
import {
  ICH,
  ICH_NAME,
  beitraege,
  fotos,
  gaeste,
  kommentare,
  neueId,
  reaktionen,
  tagebuecher,
  type MockTagebuch,
} from './mock-data/reisetagebuch';
import { REISE_REAKTIONEN_JE_PERSON, darfVerwalten } from '../../api/lib/reisetagebuch-model';
import { ValidationError } from '../../api/lib/validation/errors';
import type { ReiseKommentarInput, ReiseReaktionInput } from '../../api/lib/reisetagebuch-model';
import {
  validateReiseKommentar,
  validateReiseReaktion,
} from '../../api/lib/validation/reisetagebuch-reaktionen';
import { readReiseToken } from '../../api/lib/validation/reisetagebuch-gaeste';

interface Absender {
  wer: string;
  name: string;
}

function zielGibtEs(t: MockTagebuch, ziel: { beitragId: number; fotoId: number | null }): boolean {
  const b = beitraege.find((x) => x.id === ziel.beitragId && x.tagebuchId === t.id);
  return (
    !!b && (ziel.fotoId === null || fotos.some((f) => f.id === ziel.fotoId && f.beitragId === b.id))
  );
}

function reagiere(input: ReiseReaktionInput, von: Absender): void {
  const index = reaktionen.findIndex(
    (r) =>
      r.beitragId === input.beitragId &&
      r.fotoId === input.fotoId &&
      r.wer === von.wer &&
      r.emoji === input.emoji
  );
  if (index >= 0) {
    reaktionen.splice(index, 1);
    return;
  }
  const eigene = reaktionen.filter(
    (r) => r.beitragId === input.beitragId && r.fotoId === input.fotoId && r.wer === von.wer
  );
  if (eigene.length >= REISE_REAKTIONEN_JE_PERSON) {
    throw new ValidationError({
      emoji: `Du hast hier schon ${REISE_REAKTIONEN_JE_PERSON} Emojis vergeben. Nimm eins zurück, um ein anderes zu wählen.`,
    });
  }
  reaktionen.push({ ...input, ...von });
}

function kommentiere(input: ReiseKommentarInput, von: Absender): void {
  kommentare.push({ id: neueId(), ...input, ...von, am: new Date().toISOString() });
}

/** Runs a validator and answers its field errors like the API. */
function mitPruefung<T>(work: () => T) {
  try {
    return work();
  } catch (caught) {
    const fields = (caught as { fields?: Record<string, string> }).fields;
    if (fields) return error(400, 'INVALID', 'Bitte prüf deine Eingabe.', fields);
    throw caught;
  }
}

const ICH_ALS = { wer: ICH, name: ICH_NAME };

route('POST', '/api/intern/reisetagebuch/:id/reaktionen', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  return mitPruefung(() => {
    const input = validateReiseReaktion(req.json);
    if (!zielGibtEs(t, input)) return notFound();
    reagiere(input, ICH_ALS);
    return json(ansicht(t));
  });
});

route('POST', '/api/intern/reisetagebuch/:id/kommentare', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  return mitPruefung(() => {
    const input = validateReiseKommentar(req.json);
    if (!zielGibtEs(t, input)) return notFound();
    kommentiere(input, ICH_ALS);
    return json(ansicht(t), 201);
  });
});

route('DELETE', '/api/intern/reisetagebuch/:id/kommentare/:kommentarId', (req) => {
  const t = finde(req.params.id);
  const k = kommentare.find((x) => x.id === Number(req.params.kommentarId));
  if (!t || !k || (k.wer !== ICH && !darfVerwalten(ansicht(t).rolle))) return notFound();
  kommentare.splice(kommentare.indexOf(k), 1);
  return json(ansicht(t));
});

/** The guest of the personal link in the body and the diary. */
function gastZu(body: Record<string, unknown> | null) {
  const token = readReiseToken(body, 'token');
  const gast = gaeste.find((g) => g.token === token && g.status === 'freigegeben');
  const t = tagebuecher.find((x) => x.id === gast?.tagebuchId);
  return gast && t ? { gast, t, von: { wer: `gast:${gast.id}`, name: gast.name } } : undefined;
}

function gastAntwort(z: NonNullable<ReturnType<typeof gastZu>>) {
  return json({ tagebuch: ansicht(z.t, z.gast), name: z.gast.name, bild: z.gast.bild });
}

route('POST', '/api/reisetagebuch/reaktion', (req) => {
  const z = gastZu(req.json);
  if (!z) return notFound();
  return mitPruefung(() => {
    const input = validateReiseReaktion(req.json);
    if (!zielGibtEs(z.t, input)) return notFound();
    reagiere(input, z.von);
    return gastAntwort(z);
  });
});

route('POST', '/api/reisetagebuch/kommentar', (req) => {
  const z = gastZu(req.json);
  if (!z) return notFound();
  return mitPruefung(() => {
    const input = validateReiseKommentar(req.json);
    if (!zielGibtEs(z.t, input)) return notFound();
    kommentiere(input, z.von);
    return gastAntwort(z);
  });
});

route('POST', '/api/reisetagebuch/kommentar-loeschen', (req) => {
  const z = gastZu(req.json);
  const k = kommentare.find((x) => x.id === req.json?.kommentarId);
  if (!z || !k || k.wer !== z.von.wer) return notFound();
  kommentare.splice(kommentare.indexOf(k), 1);
  return gastAntwort(z);
});
