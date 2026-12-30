/** CampFlow events, Aktionen of the Leitendenbereich and Beiträge. */
import type { AktionArt } from '../../../../api/lib/aktionen-model';
import type {
  CampflowColumn,
  CampflowEvent as ApiCampflowEvent,
  CampflowPerson,
} from '../../../../api/lib/campflow';
import type { StaffAktion } from '../../../../api/lib/aktionen-model';
import type { AktionBeitrag, Beitrag, BeitragSammlung } from '../../../../api/lib/beitraege-model';

/** A CampFlow event (Aktion) as seen in the Leitendenbereich: the event plus its marks (`lib/aktionArt.ts`). */
export interface CampflowEvent
  extends
    Pick<
      ApiCampflowEvent,
      | 'id'
      | 'title'
      | 'published'
      | 'start_date'
      | 'end_date'
      | 'max_persons'
      | 'archived'
      | 'url'
      | 'collection'
    >,
    AktionArt {}

/** The CampFlow member list, read-only (`/api/intern/mitglieder`, without payment details). */
export interface MitgliederData {
  loadedAt: string;
  columns: CampflowColumn[];
  persons: CampflowPerson[];
}

export interface CampflowEventDetail {
  event: CampflowEvent;
  columns: CampflowColumn[];
  persons: CampflowPerson[];
  /**
   * IDs of the own registrations, matched on the server by address (`docs/personen.md`); `null`
   * when it could not compare, then the names decide.
   */
  ich?: string[] | null;
  /** The login `ich` is for, so a page never marks them for another account. */
  login?: string;
}

/**
 * What the Aktionen dialog edits: a CampFlow event (`event`) with or without its calendar entry
 * (`entry`), or a calendar entry without CampFlow event; both `null` creates a free entry.
 */
export interface AktionTarget {
  event: CampflowEvent | null;
  entry: StaffAktion | null;
  /** An entry without CampFlow that probably is this event; the dialog offers it first. */
  vermutet?: StaffAktion | null;
}

/** Something shown in the month grid (`MonthGrid.svelte`). */
export interface CalendarItem {
  key: string;
  title: string;
  /** `YYYY-MM-DD` */
  start: string | null;
  end: string | null;
}

/** A CampFlow event with its calendar entry, or a calendar entry without CampFlow event. */
export interface AktionRow extends CalendarItem {
  event: CampflowEvent | null;
  entry: StaffAktion | null;
  /** For an event without entry: the entry without CampFlow that probably is the same. */
  vermutet: StaffAktion | null;
}

export interface StaffAktionenData {
  stufen: string[];
  items: StaffAktion[];
}

/** The Beiträge of every participant of an Aktion, by CampFlow person ID. */
export interface AktionBeitraegeData {
  /** The CampFlow event (`evt_…`) these Beiträge belong to. */
  eventId: string;
  /** When the Beiträge were read from CampFlow (ISO 8601). */
  loadedAt: string;
  /** A person without Beitrag has an empty list; one missing here was not in CampFlow yet. */
  persons: Record<string, AktionBeitrag[]>;
}

/** A read-only copy of CampFlow's page „Beiträge“. */
export interface BeitraegeData {
  /** When the Beiträge were read from CampFlow (ISO 8601). */
  loadedAt: string;
  batches: BeitragSammlung[];
  fees: Beitrag[];
}

/**
 * The Beiträge with something left to do (open or paid too much), for „Meine Beiträge“ on the
 * start page (`GET /api/intern/beitraege/meine`).
 */
export interface OffeneBeitraegeData extends BeitraegeData {
  /**
   * Per Beitrag ID whether it is the logged-in person's own, as far as the server could check it
   * (`docs/personen.md`); a missing Beitrag, or `null` without a link, is decided by the payer.
   */
  ich: Record<string, boolean> | null;
}
