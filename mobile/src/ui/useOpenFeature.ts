import { useCallback } from 'react';
import { Keyboard } from 'nitro-ui-renderer';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import type { FeatureTarget, StackRoutes } from './routes';

/** Öffnet einen Bereich im Stapel des aktuellen Tabs. */
export function useOpenFeature(): (target: FeatureTarget) => void {
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Root'>>();
  return useCallback(
    (target: FeatureTarget) => {
      void Keyboard.dismiss();
      // navigate legt bei doppeltem Tippen keinen zweiten Bereich auf den Stapel.
      navigation.navigate('Feature', target);
    },
    [navigation],
  );
}
