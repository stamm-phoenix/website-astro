/** Invented trips of the demo Reisetagebuch (`mockReisetagebuch.ts`). */
import { PRINCIPAL } from '../mockAuth';
import type { ReiseBeitrag, ReiseFoto, ReiseOrt, ReisePerson } from '../../../api/lib/reisetagebuch-model';

export const ICH = PRINCIPAL.userDetails.toLowerCase();
export const ICH_NAME = 'Demo Leitung';

export interface MockFoto extends ReiseFoto {
  tagebuchId: number;
  beitragId: number | null;
  farbe: string;
  von: string;
  bytes?: Uint8Array;
  typ?: string;
}

export interface MockBeitrag extends Omit<ReiseBeitrag, 'fotos' | 'gesehen' | 'etag'> {
  tagebuchId: number;
  version: number;
  gesehen: { login: string; name: string; am: string }[];
}

export interface MockTagebuch {
  id: number;
  version: number;
  titel: string;
  beschreibung: string;
  personen: ReisePerson[];
}

let naechsteId = 100;

/** A new ID for anything created in the demo. */
export function neueId(): number {
  return naechsteId++;
}
export const tagebuecher: MockTagebuch[] = [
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
export const beitraege: MockBeitrag[] = [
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
export const fotos: MockFoto[] = [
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

export const KONTEN = [
  { login: ICH, name: ICH_NAME },
  { login: 'anna@example.test', name: 'Anna Beispiel' },
  { login: 'ben@example.test', name: 'Ben Muster' },
  { login: 'carla@example.test', name: 'Carla Probe' },
];

export const ORTE: ReiseOrt[] = [
  { name: 'Uppsala, Uppsala län, Schweden', lat: 59.8586, lon: 17.6389 },
  { name: 'Karlstad, Värmlands län, Schweden', lat: 59.3793, lon: 13.5036 },
  { name: 'Westernohe, Rheinland-Pfalz, Deutschland', lat: 50.6111, lon: 8.0333 },
];

