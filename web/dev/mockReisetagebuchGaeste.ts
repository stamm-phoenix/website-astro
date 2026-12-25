/**
 * Guests without account of the demo Reisetagebuch: invitation link, requests, the personal
 * view, and the owners' approval. No mail is sent; links are e.g.
 * `/reisetagebuch#link=demo-einladungxxx…` and `/reisetagebuch#t=demo-erikaxxx…`.
 */
import { route, json, error, notFound, noContent, svg } from './mockCore';
import { ansicht, finde } from './mockReisetagebuch';
import {
  beitraege,
  demoToken,
  fotos,
  gaeste,
  neueId,
  tagebuecher,
  type MockGast,
} from './mock-data/reisetagebuch';
import { darfVerwalten } from '../../api/lib/reisetagebuch-model';
import { validateReiseGesehen } from '../../api/lib/validation/reisetagebuch';
import {
  readReiseToken,
  validateReiseAnfrage,
  validateReiseGastAktion,
  validateReiseGastLinkAenderung,
} from '../../api/lib/validation/reisetagebuch-gaeste';

const UNGUELTIG = () =>
  error(
    404,
    'NOT_FOUND',
    'Dieser Link gilt nicht mehr. Frag die Person, die ihn dir geschickt hat, nach einem neuen.'
  );

function gastZu(token: string | undefined): MockGast | undefined {
  return gaeste.find((g) => g.token === token && g.status === 'freigegeben');
}

/** The diary of the route if the demo login manages it. */
function verwalteteTagebuch(id: string) {
  const t = finde(id);
  return t && darfVerwalten(ansicht(t).rolle) ? t : undefined;
}

route('PATCH', '/api/intern/reisetagebuch/:id/gastlink', (req) => {
  const t = verwalteteTagebuch(req.params.id);
  if (!t) return notFound();
  const aenderung = validateReiseGastLinkAenderung(req.json);
  if (aenderung.link === 'neu') t.gastLink = demoToken(`demo-link-${neueId()}`);
  if (aenderung.link === 'aus') t.gastLink = null;
  if (aenderung.autoFreigabe !== undefined) t.autoFreigabe = aenderung.autoFreigabe;
  return json(ansicht(t));
});

route(['POST', 'DELETE'], '/api/intern/reisetagebuch/:id/gaeste/:gastId', (req) => {
  const t = verwalteteTagebuch(req.params.id);
  const gast = gaeste.find((g) => g.id === Number(req.params.gastId) && g.tagebuchId === t?.id);
  if (!t || !gast) return notFound();
  if (req.method === 'DELETE') {
    gaeste.splice(gaeste.indexOf(gast), 1);
    return json({ tagebuch: ansicht(t) });
  }
  if (validateReiseGastAktion(req.json) === 'freigeben') gast.status = 'freigegeben';
  return json({ tagebuch: ansicht(t), mailGesendet: true });
});

route('POST', '/api/reisetagebuch/link', (req) => {
  const t = tagebuecher.find((x) => x.gastLink && x.gastLink === readReiseToken(req.json, 'link'));
  return t ? json({ titel: t.titel }) : UNGUELTIG();
});

route('POST', '/api/reisetagebuch/anfrage', (req) => {
  const t = tagebuecher.find((x) => x.gastLink && x.gastLink === readReiseToken(req.json, 'link'));
  if (!t) return UNGUELTIG();
  let input;
  try {
    input = validateReiseAnfrage(req.json);
  } catch (caught) {
    const fields = (caught as { fields?: Record<string, string> }).fields;
    return error(400, 'INVALID', 'Bitte prüf deine Angaben.', fields);
  }
  let gast = gaeste.find((g) => g.tagebuchId === t.id && g.email === input.email);
  if (!gast) {
    const id = neueId();
    gast = {
      id,
      tagebuchId: t.id,
      ...input,
      token: demoToken(`demo-gast-${id}`),
      bild: demoToken(`demo-bild-${id}`),
      status: t.autoFreigabe ? 'freigegeben' : 'angefragt',
      zuletztDa: null,
    };
    gaeste.push(gast);
  }
  return json({ status: gast.status, mailGesendet: true });
});

route('POST', '/api/reisetagebuch/ansehen', (req) => {
  const gast = gastZu(readReiseToken(req.json, 'token'));
  const t = tagebuecher.find((x) => x.id === gast?.tagebuchId);
  if (!gast || !t) return UNGUELTIG();
  gast.zuletztDa = new Date().toISOString();
  return json({ tagebuch: ansicht(t, gast), name: gast.name, bild: gast.bild });
});

route('POST', '/api/reisetagebuch/gesehen', (req) => {
  const gast = gastZu(readReiseToken(req.json, 'token'));
  if (!gast) return UNGUELTIG();
  for (const id of validateReiseGesehen(req.json)) {
    const b = beitraege.find((x) => x.id === id && x.tagebuchId === gast.tagebuchId);
    const login = `gast:${gast.id}`;
    if (b && !b.gesehen.some((g) => g.login === login)) {
      b.gesehen.push({ login, name: gast.name, am: new Date().toISOString() });
    }
  }
  return noContent();
});

function bildGast(query: URLSearchParams): MockGast | undefined {
  return gaeste.find((g) => g.bild === query.get('g') && g.status === 'freigegeben');
}

route('GET', '/api/reisetagebuch/fotos/:fotoId', (req) => {
  const gast = bildGast(req.query);
  const f = fotos.find(
    (x) => x.id === Number(req.params.fotoId) && x.tagebuchId === gast?.tagebuchId
  );
  if (!gast || !f || f.beitragId === null) return UNGUELTIG();
  if (f.bytes)
    return { kind: 'raw', status: 200, contentType: f.typ ?? 'image/jpeg', body: f.bytes };
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f.breite}" height="${f.hoehe}" viewBox="0 0 ${f.breite} ${f.hoehe}">` +
      `<rect width="100%" height="100%" fill="${f.farbe}"/>` +
      `<text x="50%" y="50%" font-size="120" font-family="sans-serif" text-anchor="middle" fill="#fff">Foto ${f.id}</text></svg>`
  );
});

route('GET', '/api/reisetagebuch/karte-quelle/:style/:z', (req) =>
  bildGast(req.query) ? json({ copyrights: ['©2026 TomTom'] }) : notFound()
);

route('GET', '/api/reisetagebuch/karte/:style/:z/:x/:y', (req) =>
  bildGast(req.query)
    ? svg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eef1ea" stroke="#cfd6cc"/></svg>`
      )
    : notFound()
);
