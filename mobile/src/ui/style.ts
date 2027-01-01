import type { AppearancePreference } from '../platform/appearance';

/** Die Gestaltung, die tatsächlich gezeichnet wird. */
export type DesignStyle = 'ios' | 'material' | 'one-ui';

/** Automatisch heißt One UI auf Samsung-Geräten und Material auf allen anderen. */
export function resolveAndroidStyle(
  preference: AppearancePreference,
  manufacturer: string,
): Exclude<DesignStyle, 'ios'> {
  if (preference !== 'auto') return preference;
  return manufacturer.trim().toLowerCase() === 'samsung' ? 'one-ui' : 'material';
}
