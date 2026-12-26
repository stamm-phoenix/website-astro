import { createHash } from 'node:crypto';

/** The SHA-256 of a management token, as stored in `nikolaus.booking.token_hash`. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
