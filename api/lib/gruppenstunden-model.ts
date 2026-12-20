import type { GruppenstundenException } from './gruppenstunden-exception-model';

export interface Gruppenstunde {
  exception: GruppenstundenException | null;
  id: string;
  stufe: string;
  weekday: string;
  time: string;
  location: string;
  ageRange: string;
  description: string;
}

export interface StaffGruppenstunde extends Gruppenstunde {
  etag: string;
}
