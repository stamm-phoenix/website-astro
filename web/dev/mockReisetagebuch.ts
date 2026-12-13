/** In-memory Reisetagebuch with invented trips; photos are drawn as SVG, uploads kept in memory. */
import { route, json, error, notFound, noContent, svg } from './mockCore';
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
  reiseGastLink,
  reisePersoenlicherLink,
  type ReiseFoto,
  type ReiseGast,
  type ReiseReaktion,
  type ReiseTagebuch,
  type ReiseTagebuchKarte,
} from '../../api/lib/reisetagebuch-model';
import {
  ICH,
  ICH_NAME,
  KONTEN,
  ORTE,
  beitraege,
  fotos,
  neueId,
  tagebuecher,
  gaeste,
  kommentare,
  reaktionen,
  type MockFoto,
  type MockGast,
  type MockTagebuch,
} from './mock-data/reisetagebuch';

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
    ...(f.video ? { video: f.video } : {}),
  };
}

/** The diary as the demo login sees it, or as `gast` sees it with the personal link. */
export function ansicht(t: MockTagebuch, gast?: MockGast): ReiseTagebuch {
  const r = gast ? 'besucher' : rolle(t)!;
  const verwaltet = !gast && darfVerwalten(r);
  return {
    id: t.id,
    etag: `"reise-${t.id}-${t.version}"`,
    titel: t.titel,
    beschreibung: t.beschreibung,
    rolle: r,
    login: gast ? `gast:${gast.id}` : ICH,
    personen: gast
      ? t.personen.filter((p) => darfSchreiben(p.rolle)).map((p) => ({ ...p, login: '' }))
      : t.personen,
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
            land: b.land,
            kategorie: b.kategorie,
            verkehrsmittel: b.verkehrsmittel,
            autor: gast ? '' : b.autor,
            autorName: b.autorName,
            autoren: gast ? b.autoren.map((a) => ({ ...a, login: '' })) : b.autoren,
            fotos: fotos
              .filter((f) => f.beitragId === b.id)
              .map(zuFoto)
              .map((f) => (gast ? { ...f, aufgenommenAm: null, lat: null, lon: null } : f)),
            ...(siehtGesehen(r)
              ? { gesehen: b.gesehen.map(({ name, am }) => ({ name, am })) }
              : {}),
            ...resonanzVon(b.id, gast ? `gast:${gast.id}` : ICH, verwaltet),
          })
        )
    ),
    gaeste: gaeste
      // Guests do not learn who else reads
      .filter((g) => !gast && g.tagebuchId === t.id && (verwaltet || g.status === 'freigegeben'))
      .map((g): ReiseGast =>
        verwaltet
          ? {
              id: g.id,
              name: g.name,
              status: g.status,
              email: g.email,
              link: reisePersoenlicherLink(g.token),
              zuletztDa: g.zuletztDa,
            }
          : { id: g.id, name: g.name, status: g.status }
      ),
    ...(verwaltet
      ? {
          gastLink: {
            link: t.gastLink ? reiseGastLink(t.gastLink) : null,
            autoFreigabe: t.autoFreigabe,
          },
        }
      : {}),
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

/** Reactions and comments of a post as `wer` sees them. */
function resonanzVon(
  beitragId: number,
  wer: string,
  verwaltet: boolean
): Pick<ReiseBeitrag, 'reaktionen' | 'kommentare'> {
  const liste: ReiseReaktion[] = [];
  for (const r of reaktionen.filter((x) => x.beitragId === beitragId)) {
    let eintrag = liste.find((e) => e.fotoId === r.fotoId && e.emoji === r.emoji);
    if (!eintrag) {
      eintrag = { fotoId: r.fotoId, emoji: r.emoji, anzahl: 0, ich: false, namen: [] };
      liste.push(eintrag);
    }
    eintrag.anzahl++;
    eintrag.namen.push(r.wer.startsWith('gast:') ? `${r.name} (Gast)` : r.name);
    if (r.wer === wer) eintrag.ich = true;
  }
  return {
    reaktionen: liste,
    kommentare: kommentare
      .filter((k) => k.beitragId === beitragId)
      .map(({ id, fotoId, name, text, am, wer: von }) => ({
        id,
        fotoId,
        name,
        gast: von.startsWith('gast:'),
        text,
        am,
        darfLoeschen: von === wer || verwaltet,
      })),
  };
}

export function finde(id: string) {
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
    const id = neueId();
    tagebuecher.push({
      id,
      version: 1,
      ...input,
      personen: [{ id: neueId(), login: ICH, name: ICH_NAME, rolle: 'besitzer' }],
      gastLink: null,
      autoFreigabe: false,
    });
    return json({ id }, 201);
  });
});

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
    t.personen.push({ id: neueId(), ...input });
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
    const id = neueId();
    const { fotos: ids, ...werte } = input;
    beitraege.push({
      id,
      tagebuchId: t.id,
      version: 1,
      ...werte,
      autor: ICH,
      autorName: ICH_NAME,
      autoren: [{ login: ICH, name: ICH_NAME }],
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
    if (!b.autoren.some((a) => a.login === ICH)) b.autoren.push({ login: ICH, name: ICH_NAME });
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
    id: neueId(),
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
  if (f.videoBytes && req.query.get('groesse') === 'video') {
    return { kind: 'raw', status: 200, contentType: f.typ ?? 'video/mp4', body: f.videoBytes };
  }
  if (f.standbild) return { kind: 'raw', status: 200, contentType: 'image/jpeg', body: f.standbild };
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
      if (b && !b.autoren.some((a) => a.login === ICH) && !b.gesehen.some((g) => g.login === ICH)) {
        b.gesehen.push({ login: ICH, name: ICH_NAME, am: new Date().toISOString() });
      }
    }
    return noContent();
  });
});


// Files for the export as ZIP, in the order of the timeline
route('GET', '/api/intern/reisetagebuch/:id/export', (req) => {
  const t = finde(req.params.id);
  if (!t) return notFound();
  const dateien = ansicht(t).beitraege.flatMap((b) =>
    b.fotos.map((f) => ({ fotoId: f.id, beitragId: b.id, typ: 'jpg', bytes: 2000, originalName: '' }))
  );
  return json({ dateien });
});
