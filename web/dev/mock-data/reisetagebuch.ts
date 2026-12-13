/** Invented trips of the demo Reisetagebuch (`mockReisetagebuch.ts`). */
import { PRINCIPAL } from '../mockAuth';
import type {
  ReiseBeitrag,
  ReiseFoto,
  ReiseGastStatus,
  ReiseOrt,
  ReisePerson,
} from '../../../api/lib/reisetagebuch-model';

export const ICH = PRINCIPAL.userDetails.toLowerCase();
export const ICH_NAME = 'Demo Leitung';

export interface MockFoto extends ReiseFoto {
  tagebuchId: number;
  beitragId: number | null;
  farbe: string;
  von: string;
  bytes?: Uint8Array;
  typ?: string;
  /** An uploaded video and its still image. */
  videoBytes?: Uint8Array;
  standbild?: Uint8Array;
}

export interface MockBeitrag extends Omit<
  ReiseBeitrag,
  'fotos' | 'gesehen' | 'etag' | 'reaktionen' | 'kommentare'
> {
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
  /** Secret of the invitation link; `null` without link. */
  gastLink: string | null;
  autoFreigabe: boolean;
}

/** A guest without account, with the secrets of the links. */
export interface MockGast {
  id: number;
  tagebuchId: number;
  name: string;
  email: string;
  token: string;
  bild: string;
  status: ReiseGastStatus;
  zuletztDa: string | null;
}

/** A secret of the demo in the form of the real ones (43 characters). */
export function demoToken(name: string): string {
  return name.padEnd(43, 'x');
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
    gastLink: null,
    autoFreigabe: false,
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
    gastLink: null,
    autoFreigabe: false,
  },
];
export const beitraege: MockBeitrag[] = [
  {
    id: 1,
    tagebuchId: 1,
    version: 1,
    art: 'ort',
    datum: '2026-07-24',
    reihenfolge: 2048,
    titel: 'Angekommen in Karlstad',
    text: 'Nach 18 Stunden Fahrt sind alle müde, aber glücklich.',
    ort: 'Karlstad, Schweden',
    lat: 59.3793,
    lon: 13.5036,
    land: 'SE',
    kategorie: 'unterkunft',
    verkehrsmittel: null,
    wegpunkte: [],
    autor: ICH,
    autorName: ICH_NAME,
    autoren: [{ login: ICH, name: ICH_NAME }],
    gesehen: [{ login: 'anna@example.test', name: 'Anna Beispiel', am: '2026-07-24T20:15:00Z' }],
  },
  {
    id: 2,
    tagebuchId: 1,
    version: 1,
    art: 'ort',
    datum: '2026-07-26',
    reihenfolge: 2048,
    titel: 'Kanutour auf dem Klarälven',
    text: 'Drei Kanus, ein Biber und viel Regen.\n\nAbends gab es Stockbrot am Feuer.',
    ort: 'Klarälven, Schweden',
    lat: 60.0412,
    lon: 13.2167,
    land: 'SE',
    kategorie: 'zeltplatz',
    verkehrsmittel: null,
    wegpunkte: [],
    autor: 'anna@example.test',
    autorName: 'Anna Beispiel',
    // The demo login changed Anna's post, so both are its authors
    autoren: [
      { login: 'anna@example.test', name: 'Anna Beispiel' },
      { login: ICH, name: ICH_NAME },
    ],
    gesehen: [],
  },
  {
    id: 3,
    tagebuchId: 2,
    version: 1,
    art: 'ort',
    datum: '2026-05-23',
    reihenfolge: 2048,
    titel: 'Lagerplatz aufgebaut',
    text: 'Die Jurte steht.',
    ort: 'Westernohe',
    lat: 50.6111,
    lon: 8.0333,
    land: 'DE',
    kategorie: 'zeltplatz',
    verkehrsmittel: null,
    wegpunkte: [],
    autor: 'anna@example.test',
    autorName: 'Anna Beispiel',
    autoren: [{ login: 'anna@example.test', name: 'Anna Beispiel' }],
    gesehen: [],
  },
  {
    id: 4,
    tagebuchId: 1,
    version: 1,
    art: 'unterwegs',
    datum: '2026-07-26',
    reihenfolge: 1024,
    titel: 'Mit dem Bus zum Fluss',
    text: '',
    ort: '',
    lat: null,
    lon: null,
    land: null,
    kategorie: null,
    verkehrsmittel: 'bus',
    wegpunkte: [[59.75, 13.2]],
    autor: 'anna@example.test',
    autorName: 'Anna Beispiel',
    autoren: [{ login: 'anna@example.test', name: 'Anna Beispiel' }],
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
  { name: 'Uppsala, Uppsala län, Schweden', lat: 59.8586, lon: 17.6389, land: 'SE' },
  { name: 'Karlstad, Värmlands län, Schweden', lat: 59.3793, lon: 13.5036, land: 'SE' },
  { name: 'Westernohe, Rheinland-Pfalz, Deutschland', lat: 50.6111, lon: 8.0333, land: 'DE' },
  { name: 'Colombo, Sri Lanka', lat: 6.9271, lon: 79.8612, land: 'LK' },
  { name: 'Kandy, Sri Lanka', lat: 7.2906, lon: 80.6337, land: 'LK' },
];

export const gaeste: MockGast[] = [
  {
    id: 1,
    tagebuchId: 1,
    name: 'Oma Erika',
    email: 'erika@example.test',
    token: demoToken('demo-erika'),
    bild: demoToken('demo-erika-bild'),
    status: 'freigegeben',
    zuletztDa: '2026-07-25T19:30:00Z',
  },
  {
    id: 2,
    tagebuchId: 1,
    name: 'Opa Kurt',
    email: 'kurt@example.test',
    token: demoToken('demo-kurt'),
    bild: demoToken('demo-kurt-bild'),
    status: 'angefragt',
    zuletztDa: null,
  },
];
// The first diary has an invitation link
tagebuecher[0].gastLink = demoToken('demo-einladung');

/** One reaction as stored; `wer` is a login or `gast:<id>`. */
export interface MockReaktion {
  beitragId: number;
  fotoId: number | null;
  wer: string;
  name: string;
  emoji: string;
}

export interface MockKommentar {
  id: number;
  beitragId: number;
  fotoId: number | null;
  wer: string;
  name: string;
  text: string;
  am: string;
}

export const reaktionen: MockReaktion[] = [
  { beitragId: 1, fotoId: null, wer: 'anna@example.test', name: 'Anna Beispiel', emoji: '❤️' },
  { beitragId: 1, fotoId: null, wer: 'gast:1', name: 'Oma Erika', emoji: '❤️' },
  { beitragId: 2, fotoId: 3, wer: 'gast:1', name: 'Oma Erika', emoji: '😮' },
];

export const kommentare: MockKommentar[] = [
  {
    id: 1,
    beitragId: 1,
    fotoId: null,
    wer: 'gast:1',
    name: 'Oma Erika',
    text: 'Wie schön, gute Reise euch allen!',
    am: '2026-07-24T21:02:00Z',
  },
];
