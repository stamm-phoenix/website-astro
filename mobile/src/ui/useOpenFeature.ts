import { useCallback } from 'react';
import { Keyboard } from 'nitro-ui-renderer';
import { useNavigation, type StackNavigationProp, type TabNavigationProp } from 'nitro-ui-navigation';
import { useFavorites } from './favorites';
import type { FeatureTarget, StackRoutes, TabRoutes } from './routes';

/** Öffnet einen Bereich im Stapel des aktuellen Tabs. */
export function useOpenFeature(): (target: FeatureTarget) => void {
  const { tabs } = useFavorites();
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Root'>>();
  return useCallback(
    (target: FeatureTarget) => {
      void Keyboard.dismiss();
      const parent = navigation.getParent<TabNavigationProp<TabRoutes>>();
      if (parent && tabs.some((tab) => tab.url === target.path)) {
        parent.navigate(`Quick:${target.path}`);
        return;
      }
      // navigate legt bei doppeltem Tippen keinen zweiten Bereich auf den Stapel.
      navigation.navigate('Feature', target);
    },
    [navigation, tabs],
  );
}
