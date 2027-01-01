import { useLayoutEffect, useRef } from 'react';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import type { StackRoutes } from './routes';

/** A nested form or detail takes one Back step before its module closes. */
export function useBack(active: boolean, back: () => void): void {
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Feature'>>();
  const current = useRef(back);
  useLayoutEffect(() => { current.current = back; });
  useLayoutEffect(() => {
    if (!active) return;
    // A native toolbar pop finishes before React Navigation receives it.
    // Keep the detail's own Back and Cancel controls in sync with Android Back.
    navigation.setOptions({ headerShown: false, onAndroidBackPress: () => current.current() });
    return () => navigation.setOptions({ headerShown: true, onAndroidBackPress: undefined });
  }, [navigation, active]);
}
