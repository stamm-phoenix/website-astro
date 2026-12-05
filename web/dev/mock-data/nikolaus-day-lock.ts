import type { DayLock } from '../../../api/lib/nikolaus-day-lock';

/** Locked visit days of the demo (date → who locked it). */
export const dayLocks = new Map<string, DayLock>();
