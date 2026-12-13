import type { ColumnType, Generated } from 'kysely';
import type {
  ReiseBeitragArt,
  ReiseFotoTyp,
  ReiseGastStatus,
  ReiseRolle,
} from './reisetagebuch-model';
import type { ReiseKategorie, ReiseVerkehrsmittel } from './reisetagebuch-karte';

/** Tables of the schema `reise` (Reisetagebuch, `migrations/0093_reisetagebuch.sql`). */

type Coordinate = ColumnType<number | null, number | null | undefined, number | null>;

export interface ReiseTagebuchTable {
  id: Generated<number>;
  version: ColumnType<Buffer, never, never>;
  titel: string;
  beschreibung: Generated<string>;
  erstellt_von: string;
  erstellt_am: Generated<Date>;
  gast_link: Generated<string | null>;
  gast_auto_freigabe: Generated<boolean>;
}

export interface ReiseMitgliedTable {
  id: Generated<number>;
  tagebuch_id: number;
  login: string;
  name: string;
  rolle: ReiseRolle;
  hinzugefuegt_von: string;
  hinzugefuegt_am: Generated<Date>;
}

export interface ReiseBeitragTable {
  id: Generated<number>;
  version: ColumnType<Buffer, never, never>;
  tagebuch_id: number;
  autor: string;
  autor_name: string;
  art: Generated<ReiseBeitragArt>;
  datum: string;
  reihenfolge: Generated<number>;
  titel: Generated<string>;
  text: Generated<string>;
  ort: Generated<string>;
  lat: Coordinate;
  lon: Coordinate;
  kategorie: Generated<ReiseKategorie | null>;
  verkehrsmittel: Generated<ReiseVerkehrsmittel | null>;
  land: Generated<string | null>;
  /** JSON `[[lat, lon], …]` of the points a leg `unterwegs` was pulled through. */
  wegpunkte: Generated<string | null>;
  erstellt_am: Generated<Date>;
  geaendert_am: Generated<Date>;
}

export interface ReiseFotoTable {
  id: Generated<number>;
  tagebuch_id: number;
  beitrag_id: number | null;
  datei: string;
  original_typ: ReiseFotoTyp;
  original_name: Generated<string>;
  bytes: number;
  dauer_ms: Generated<number | null>;
  breite: number;
  hoehe: number;
  aufgenommen_am: string | null;
  lat: Coordinate;
  lon: Coordinate;
  position: Generated<number>;
  hochgeladen_von: string;
  hochgeladen_am: Generated<Date>;
}

export interface ReiseBeitragAutorTable {
  beitrag_id: number;
  login: string;
  name: string;
  seit: Generated<Date>;
}

export interface ReiseGesehenTable {
  beitrag_id: number;
  login: string;
  name: string;
  am: Generated<Date>;
}

export interface ReiseGastTable {
  id: Generated<number>;
  tagebuch_id: number;
  name: string;
  email: string;
  token: string;
  bild_token: string;
  status: ReiseGastStatus;
  angefragt_am: Generated<Date>;
  freigegeben_von: string | null;
  freigegeben_am: Date | null;
  zuletzt_da: Date | null;
  link_gesendet_am: Generated<Date | null>;
}

export interface ReiseReaktionTable {
  id: Generated<number>;
  beitrag_id: number;
  foto_id: number | null;
  wer: string;
  name: string;
  emoji: string;
  am: Generated<Date>;
}

export interface ReiseKommentarTable {
  id: Generated<number>;
  beitrag_id: number;
  foto_id: number | null;
  wer: string;
  name: string;
  text: string;
  am: Generated<Date>;
}
