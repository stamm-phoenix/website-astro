import { useLayoutEffect, useMemo, useRef } from 'react';
import { AnimationCurve, TapGestureRecognizer } from 'nitro-ui-renderer';

/**
 * Behält den nativen Recognizer über alle Renderings und ruft stets den aktuellen Handler auf.
 * Ohne `dims` bleibt die Deckkraft unverändert, etwa für Glas mit eigener Reaktion.
 */
export function useTap(onPress: () => void, dims = true): TapGestureRecognizer[] {
  const latest = useRef(onPress);
  useLayoutEffect(() => {
    latest.current = onPress;
  });
  return useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = (_, view) => {
      if (dims) {
        view.opacity = 0.5;
        view
          .animate(0.16, AnimationCurve.EaseOut, () => {
            view.opacity = 1;
          })
          .startAnimation();
      }
      latest.current();
    };
    return [tap];
  }, [dims]);
}
