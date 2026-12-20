/** Lists of the Leitendenbereich: Gruppenstunden, Leitende, downloads and the photo library. */
import type { StaffGruppenstunde as ApiStaffGruppenstunde } from '../../../../api/lib/gruppenstunden-model';
import type { StaffLeitende } from '../../../../api/lib/leitende-model';
import type { Gruppenstunde } from './oeffentlich';

/** A Gruppenstunde as edited in the Leitendenbereich; `etag` is sent back on save to detect concurrent changes. */
export interface StaffGruppenstunde extends Gruppenstunde, Pick<ApiStaffGruppenstunde, 'etag'> {}

export interface StaffGruppenstundenData {
  items: StaffGruppenstunde[];
  /** Stufen a Gruppenstunde can belong to (Team values of the Leitende list). */
  stufen: string[];
  weekdays: string[];
}

export interface StaffLeitendeData {
  items: StaffLeitende[];
  teams: string[];
}

export interface StaffDownload {
  id: string;
  fileName: string;
  size: number;
  mimeType: string;
  lastModifiedAt: string;
  lastModifiedBy: string;
  hasPreview: boolean;
  category: string;
  /** Version for renaming and deleting. */
  etag: string;
}

/** Folder an upload goes to, created by the API if missing. */
export interface FotoTarget {
  path: string;
  webUrl: string;
}
