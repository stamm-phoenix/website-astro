import { useLayoutEffect } from 'react';
import { PhoenixAppearance } from 'app-phoenixappearance';
import { Platform } from 'nitro-ui-core';
import { useAppearance } from './appearance';
import { useTheme } from './theme';

const native = Platform.OS === 'android' ? new PhoenixAppearance() : null;

/** One UI bekommt die schwebende Leiste, Material die angedockte. Meldet, ob sie schwebt. */
export function useFloatingTabBar(): boolean {
  const floating = useAppearance().style === 'one-ui';
  const { page } = useTheme();
  const background = floating ? page : undefined;
  useLayoutEffect(() => {
    if (native) native.floatingTabBarPage = background;
  }, [background]);
  return floating;
}
