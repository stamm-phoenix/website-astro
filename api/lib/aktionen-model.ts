import type { PublicDownload } from './downloads-model';

/** A calendar entry as the edit module loads it. */
export interface StaffAktion {
  id: string;
  etag: string;
  campflowId: string | null;
  title: string;
  stufen: string[];
  start: string;
  end: string;
  link: string;
  description: string;
  meetingPoint?: string;
  packingList?: string[];
  downloadIds?: string[];
}

export interface Aktion {
  id: string;
  stufen: string[];
  title: string;
  campflow_link?: string | undefined;
  description?: string | undefined;
  start: string;
  end: string;
  meetingPoint?: string;
  packingList?: string[];
  downloads?: PublicDownload[];
  /** CampFlow event the entry was published from; its title, dates and link win. */
  campflowId?: string | undefined;
}

/** The marks of a CampFlow event as the Leitendenbereich sees them. */
export interface AktionArt {
  /** Whether the KJR grant is applied for; never for an event that is no Aktion. */
  zuschussfaehig: boolean;
  /** Whether the event is no real Aktion, e.g. an order of jumpers. */
  keineAktion: boolean;
}
