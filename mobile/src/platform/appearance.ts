import { PhoenixAppearance } from 'app-phoenixappearance';
import { Platform } from 'nitro-ui-core';

export type AppearancePreference = 'auto' | 'material' | 'one-ui';

interface Appearance {
  preference: AppearancePreference;
  manufacturer: string;
}

const android = Platform.OS === 'android' ? new PhoenixAppearance() : null;

export function readAppearance(): Appearance {
  const value = android?.preference();
  return {
    preference: value === 'one-ui' || value === 'material' ? value : 'auto',
    manufacturer: android?.manufacturer() ?? 'Apple',
  };
}

export function writeAppearance(value: AppearancePreference): void {
  android?.setPreference(value);
}
