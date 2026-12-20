import type { Db } from './db';
import type { NikolausBooking } from './nikolaus-booking-rows';
import { getChangeDeadline } from './nikolaus-config';
import type { NikolausConfig } from './nikolaus-config';
import { getNikolausSettings } from './nikolaus-settings';

/** The online change deadline passed, as the settings read under the lock show. */
export class ChangeDeadlinePassedError extends Error {
  constructor(readonly config: NikolausConfig) {
    super('Die Frist für Änderungen ist abgelaufen.');
    this.name = 'ChangeDeadlinePassedError';
  }
}

/** Options of the changes a family makes itself: the team is not bound by the deadline. */
export interface FamilyChange {
  enforceDeadline?: boolean;
}

/**
 * Checks the deadline again inside the transaction under `CAPACITY_LOCK`, which the Steuerung
 * takes when it saves the settings: a deadline moved after the early check of the request is
 * honoured, and nothing is written past it.
 */
export async function assertBeforeChangeDeadline(
  db: Db,
  booking: NikolausBooking,
  now?: Date
): Promise<void> {
  const config = await getNikolausSettings(db);
  // The time is taken here, after waiting for the lock, unless a test passes one
  const at = now ?? new Date();
  if (getChangeDeadline(booking.slotKey, config).getTime() <= at.getTime())
    throw new ChangeDeadlinePassedError(config);
}
