import { useSyncExternalStore } from 'react';
import { Platform } from 'nitro-ui-core';
import { readAppearance, writeAppearance, type AppearancePreference } from '../platform/appearance';
import { resolveAndroidStyle, type DesignStyle } from './style';

interface AppearanceState {
  preference: AppearancePreference;
  style: DesignStyle;
}

const listeners = new Set<() => void>();
let state: AppearanceState | undefined;

// Die Brücke gibt es nur auf Android. Gelesen wird beim ersten Rendern, danach gilt dieser Stand.
function load(): AppearanceState {
  if (Platform.OS !== 'android') return { preference: 'auto', style: 'ios' };
  const { preference, manufacturer } = readAppearance();
  return { preference, style: resolveAndroidStyle(preference, manufacturer) };
}

function getSnapshot(): AppearanceState {
  return (state ??= load());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Speichert die Auswahl auf dem Gerät und zeichnet die geöffneten Bildschirme neu. Nur Android. */
export function setAppearance(preference: AppearancePreference): void {
  writeAppearance(preference);
  state = load();
  for (const listener of [...listeners]) listener();
}

export function useAppearance(): AppearanceState {
  return useSyncExternalStore(subscribe, getSnapshot);
}
