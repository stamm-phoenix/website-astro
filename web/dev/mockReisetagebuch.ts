/** In-memory Reisetagebuch with invented trips; photos are drawn as SVG, uploads kept in memory. */
import { route, json, error, notFound, noContent, svg } from './mockCore';
import { PRINCIPAL } from './mockAuth';
import {
  validateReiseBeitrag,
  validateReiseGesehen,
  validateReisePerson,
  validateReiseRolle,
  validateReiseTagebuch,
} from '../../api/lib/validation/reisetagebuch';
import {
  darfBeitragAendern,
  darfSchreiben,
  darfVerwalten,
  siehtGesehen,
  sortiereBeitraege,
  type ReiseBeitrag,
  type ReiseFoto,
  type ReiseOrt,
  type ReisePerson,
  type ReiseTagebuch,
  type ReiseTagebuchKarte,
} from '../../api/lib/reisetagebuch-model';

const ICH = PRINCIPAL.userDetails.toLowerCase();
const ICH_NAME = 'Demo Leitung';

interface MockFoto extends ReiseFoto {
  tagebuchId: number;
  beitragId: number | null;
  farbe: string;
  von: string;
  bytes?: Uint8Array;
  typ?: string;
}

interface MockBeitrag extends Omit<ReiseBeitrag, 'fotos' | 'gesehen' | 'etag'> {
  tagebuchId: number;
  version: number;
  gesehen: { login: string; name: string; am: string }[];
}

interface MockTagebuch {
  id: number;
  version: number;
  titel: string;
  beschreibung: string;
  personen: ReisePerson[];
}

let naechsteId = 100;
const tagebuecher: MockTagebuch[] = [
  {
    id: 1,
    version: 1,
    titel: 'Sommerlager Schweden',
    beschreibung: 'Zwei Wochen mit der Pfadistufe in Värmland.',
    personen: [
      { id: 1, login: ICH, name: ICH_NAME, rolle: 'besitzer' },
      { id: 2, login: 'anna@example.test', name: 'Anna Beispiel', rolle: 'autor' },
      { id: 3, login: 'ben@example.test', name: 'Ben Muster', rolle: 'besucher' },
    ],
  },
  {
    id: 2,
    version: 1,
    titel: 'Pfingstlager Westernohe',
    beschreibung: '',
    personen: [
      { id: 4, login: 'anna@example.test', name: 'Anna Beispiel', rolle: 'besitzer' },
      { id: 5, login: ICH, name: ICH_NAME, rolle: 'besucher' },
    ],
  },
];
const beitraege: MockBeitrag[] = [
  {
    id: 1,
    tagebuchId: 1,
    version: 1,
    datum: '2026-07-24',
    titel: 'Angekommen in Karlstad',
    text: 'Nach 18 Stunden Fahrt sind alle müde, aber glücklich.',
    ort: 'Karlstad, Schweden',
    lat: 59.3793,
    lon: 13.5036,
    autor: ICH,
    autorName: ICH_NAME,
    gesehen: [{ login: 'anna@example.test', name: 'Anna Beispiel', am: '2026-07-24T20:15:00Z' }],
  },
  {
    id: 2,
    tagebuchId: 1,
    version: 1,
    datum: '2026-07-26',
    titel: 'Kanutour auf dem Klarälven',
    text: 'Drei Kanus, ein Biber und viel Regen.\n\nAbends gab es Stockbrot am Feuer.',
    ort: 'Klarälven, Schweden',
    lat: 60.0412,
    lon: 13.2167,
    autor: 'anna@example.test',
    autorName: 'Anna Beispiel',
    gesehen: [],
  },
  {
    id: 3,
    tagebuchId: 2,
    version: 1,
    datum: '2026-05-23',
    titel: 'Lagerplatz aufgebaut',
    text: 'Die Jurte steht.',
    ort: 'Westernohe',
    lat: 50.6111,
    lon: 8.0333,
    autor: 'anna@example.test',
    autorName: 'Anna Beispiel',
    gesehen: [],
  },
];
const fotos: MockFoto[] = [
  [1, 1, 1, '#003056', 59.3793, 13.5036],
  [2, 1, 2, '#2f6b3a', 60.0412, 13.2167],
  [3, 1, 2, '#810a1a', 60.043, 13.219],
  [4, 1, 2, '#c46a00', null, null],
  [5, 2, 3, '#4b6cb7', 50.6111, 8.0333],
].map(([id, tagebuchId, beitragId, farbe, lat, lon]) => ({
  id: id as number,
  tagebuchId: tagebuchId as number,
  beitragId: beitragId as number,
  farbe: farbe as string,
  breite: 1600,
  hoehe: 1067,
  aufgenommenAm: null,
  lat: lat as number | null,
  lon: lon as number | null,
  von: ICH,
}));

const KONTEN = [
  { login: ICH, name: ICH_NAME },
  { login: 'anna@example.test', name: 'Anna Beispiel' },
  { login: 'ben@example.test', name: 'Ben Muster' },
  { login: 'carla@example.test', name: 'Carla Probe' },
];

const ORTE: ReiseOrt[] = [
  { name: 'Uppsala, Uppsala län, Schweden', lat: 59.8586, lon: 17.6389 },
  { name: 'Karlstad, Värmlands län, Schweden', lat: 59.3793, lon: 13.5036 },
  { name: 'Westernohe, Rheinland-Pfalz, Deutschland', lat: 50.6111, lon: 8.0333 },
];

function rolle(t: MockTagebuch) {
  return t.personen.find((p) => p.login === ICH)?.rolle;
}

function zuFoto(f: MockFoto): ReiseFoto {
  return {
    id: f.id,
    breite: f.breite,
    hoehe: f.hoehe,
    aufgenommenAm: f.aufgenommenAm,
    lat: f.lat,
    lon: f.lon,
  };
}

function ansicht(t: MockTagebuch): ReiseTagebuch {
  const r = rolle(t)!;
  return {
    id: t.id,
    etag: `"reise-${t.id}-${t.version}"`,
    titel: t.titel,
    beschreibung: t.beschreibung,
    rolle: r,
    login: ICH,
    personen: t.personen,
    beitraege: sortiereBeitraege(
      beitraege
        .filter((b) => b.tagebuchId === t.id)
        .map(
          (b): ReiseBeitrag => ({
            id: b.id,
            etag: `"beitrag-${b.id}-${b.version}"`,
            datum: b.datum,
            titel: b.titel,
            text: b.text,
            ort: b.ort,
            lat: b.lat,
            lon: b.lon,
            autor: b.autor,
            autorName: b.autorName,
            fotos: fotos.filter((f) => f.beitragId === b.id).map(zuFoto),
            ...(siehtGesehen(r)
              ? { gesehen: b.gesehen.map(({ name, am }) => ({ name, am })) }
              : {}),
          })
        )
    ),
  };
}

function karte(t: MockTagebuch): ReiseTagebuchKarte {
  const eigene = sortiereBeitraege(beitraege.filter((b) => b.tagebuchId === t.id));
  const erstes = eigene.flatMap((b) => fotos.filter((f) => f.beitragId === b.id))[0];
  return {
    id: t.id,
    titel: t.titel,
    rolle: rolle(t)!,
    von: eigene[0]?.datum ?? null,
    bis: eigene.at(-1)?.datum ?? null,
    beitraege: eigene.length,
    fotos: fotos.filter((f) => f.tagebuchId === t.id && f.beitragId !== null).length,
    titelFoto: erstes?.id ?? null,
  };
}

/** Gives the post its photos; moving them to the end keeps the chosen order. */
function ordneZu(tagebuchId: number, beitragId: number, ids: number[]): void {
  for (const fotoId of ids) {
    const f = fotos.find((x) => x.id === fotoId && x.tagebuchId === tagebuchId);
    if (!f) continue;
    f.beitragId = beitragId;
    fotos.splice(fotos.indexOf(f), 1);
    fotos.push(f);
  }
}

function finde(id: string) {
  const t = tagebuecher.find((x) => x.id === Number(id));
  return t && rolle(t) ? t : undefined;
}

const VERBOTEN = () =>
  error(403, 'FORBIDDEN', 'Das darfst du in diesem Reisetagebuch nicht. Es wurde nichts gespeichert.');

function pruefe<T>(work: () => T): T | ReturnType<typeof error> {
  try {
    return work();
  } catch (caught) {
    const fields = (caught as { fields?: Record<string, string> }).fields;
    if (fields) return error(400, 'INVALID', 'Die Eingaben sind unvollständig oder ungültig.', fields);
    throw caught;
  }
}

route(['GET', 'POST'], '/api/intern/reisetagebuch', (req) => {
  if (req.method === 'GET') {
    return json({ tagebuecher: tagebuecher.filter((t) => rolle(t)).map(karte) });
  }
  return pruefe(() => {
    const input = validateReiseTagebuch(req.json);
    const id = naechsteId++;
    tagebuecher.push({
      id,
      version: 1,
      ...input,
      personen: [{ id: naechsteId++, login: ICH, name: ICH_NAME, rolle: 'besitzer' }],
    });
    return json({ id }, 201);
  });
});

route('GET', '/api/intern/reisetagebuch/orte', (req) => {
  const suche = (req.query.get('suche') ?? '').toLowerCase();
  if (suche) return json({ orte: ORTE.filter((o) => o.name.toLowerCase().includes(suche)) });
  return json({
    ort: { name: 'Uppsala, Schweden', lat: Number(req.query.get('lat')), lon: Number(req.query.get('lon')) },
  });
});

route(['GET', 'PATCH', 'DELETE'], '/api/intern/reisetagebuch/:id', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  if (req.method === 'GET') return json(ansicht(t));
  if (!darfVerwalten(rolle(t)!)) return VERBOTEN();
  if (req.method === 'DELETE') {
    tagebuecher.splice(tagebuecher.indexOf(t), 1);
    return json({ geloescht: true });
  }
  return pruefe(() => {
    Object.assign(t, validateReiseTagebuch(req.json));
    t.version++;
    return json(ansicht(t));
  });
});

route(['GET', 'POST'], '/api/intern/reisetagebuch/:id/personen', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  if (!darfVerwalten(rolle(t)!)) return VERBOTEN();
  if (req.method === 'GET') return json({ konten: KONTEN });
  return pruefe(() => {
    const input = validateReisePerson(req.json);
    if (t.personen.some((p) => p.login === input.login)) {
      return error(409, 'RULE', `${input.name} hat schon Zugang zu diesem Reisetagebuch.`);
    }
    t.personen.push({ id: naechsteId++, ...input });
    return json(ansicht(t), 201);
  });
});

route(['PATCH', 'DELETE'], '/api/intern/reisetagebuch/:id/personen/:personId', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  const person = t.personen.find((p) => p.id === Number(req.params.personId));
  if (!person) return notFound();
  const eigene = person.login === ICH;
  if (!darfVerwalten(rolle(t)!) && !(eigene && req.method === 'DELETE')) return VERBOTEN();
  const neueRolle = req.method === 'PATCH' ? validateReiseRolle(req.json) : null;
  const besitzer = t.personen.filter((p) => p.rolle === 'besitzer' && p !== person).length;
  if (person.rolle === 'besitzer' && neueRolle !== 'besitzer' && besitzer === 0) {
    return error(
      409,
      'RULE',
      'Ein Reisetagebuch braucht immer mindestens eine Person mit der Rolle Besitzer:in. Gib zuerst einer anderen Person diese Rolle.'
    );
  }
  if (neueRolle) person.rolle = neueRolle;
  else t.personen.splice(t.personen.indexOf(person), 1);
  return json(eigene && !neueRolle ? { verlassen: true } : ansicht(t));
});

route('POST', '/api/intern/reisetagebuch/:id/beitraege', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  if (!darfSchreiben(rolle(t)!)) return VERBOTEN();
  return pruefe(() => {
    const input = validateReiseBeitrag(req.json);
    const id = naechsteId++;
    const { fotos: ids, ...werte } = input;
    beitraege.push({
      id,
      tagebuchId: t.id,
      version: 1,
      ...werte,
      autor: ICH,
      autorName: ICH_NAME,
      gesehen: [],
    });
    ordneZu(t.id, id, ids);
    return json({ id, tagebuch: ansicht(t) }, 201);
  });
});

route(['PATCH', 'DELETE'], '/api/intern/reisetagebuch/:id/beitraege/:beitragId', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  const b = beitraege.find((x) => x.id === Number(req.params.beitragId) && x.tagebuchId === t.id);
  if (!b) return notFound();
  if (!darfBeitragAendern(rolle(t)!, b, ICH)) return VERBOTEN();
  if (req.method === 'DELETE') {
    beitraege.splice(beitraege.indexOf(b), 1);
    for (const f of fotos.filter((x) => x.beitragId === b.id)) fotos.splice(fotos.indexOf(f), 1);
    return json(ansicht(t));
  }
  return pruefe(() => {
    const { fotos: ids, ...werte } = validateReiseBeitrag(req.json);
    Object.assign(b, werte);
    b.version++;
    for (const f of fotos.filter((x) => x.beitragId === b.id && !ids.includes(x.id))) {
      fotos.splice(fotos.indexOf(f), 1);
    }
    ordneZu(t.id, b.id, ids);
    return json(ansicht(t));
  });
});

route('POST', '/api/intern/reisetagebuch/:id/fotos', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  if (!darfSchreiben(rolle(t)!)) return VERBOTEN();
  if (req.raw.length === 0) return error(415, 'INVALID', 'Bitte ein Foto im Format JPEG, PNG oder WebP hochladen.');
  const lat = req.query.has('lat') ? Number(req.query.get('lat')) : null;
  const lon = req.query.has('lon') ? Number(req.query.get('lon')) : null;
  const foto: MockFoto = {
    id: naechsteId++,
    tagebuchId: t.id,
    beitragId: null,
    farbe: '#666666',
    breite: 1600,
    hoehe: 1200,
    aufgenommenAm: req.query.get('aufgenommen'),
    lat,
    lon,
    von: ICH,
    bytes: new Uint8Array(req.raw),
    typ: String(req.headers['content-type'] ?? 'image/jpeg'),
  };
  fotos.push(foto);
  return json(zuFoto(foto), 201);
});

route(['GET', 'DELETE'], '/api/intern/reisetagebuch/:id/fotos/:fotoId', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  const f = fotos.find((x) => x.id === Number(req.params.fotoId) && x.tagebuchId === t.id);
  if (!f || (f.beitragId === null && f.von !== ICH)) return notFound();
  if (req.method === 'DELETE') {
    if (f.beitragId !== null) return notFound();
    fotos.splice(fotos.indexOf(f), 1);
    return noContent();
  }
  if (f.bytes) {
    return { kind: 'raw', status: 200, contentType: f.typ ?? 'image/jpeg', body: f.bytes };
  }
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f.breite}" height="${f.hoehe}" viewBox="0 0 ${f.breite} ${f.hoehe}">` +
      `<rect width="100%" height="100%" fill="${f.farbe}"/>` +
      `<text x="50%" y="50%" font-size="120" font-family="sans-serif" text-anchor="middle" fill="#fff">Foto ${f.id}</text></svg>`
  );
});

route('POST', '/api/intern/reisetagebuch/:id/gesehen', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  return pruefe(() => {
    for (const id of validateReiseGesehen(req.json)) {
      const b = beitraege.find((x) => x.id === id && x.tagebuchId === t.id);
      if (b && b.autor !== ICH && !b.gesehen.some((g) => g.login === ICH)) {
        b.gesehen.push({ login: ICH, name: ICH_NAME, am: new Date().toISOString() });
      }
    }
    return noContent();
  });
});
