import type { ReactNode } from 'react';
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass';
import { View, type ViewProps } from 'nitro-ui-renderer';

/** Erst ab iOS 26. Auf Android und älterem iOS immer false. */
export const hasGlass = isLiquidGlassSupported;

interface GlassSurfaceProps extends Pick<ViewProps, 'layout' | 'gestureRecognizers'> {
  cornerRadius: number;
  /** Deckende Farbe für Geräte ohne Liquid Glass. Text darauf muss auch dort lesbar sein. */
  fallback: number;
  /** Färbt das Glas für eine hervorgehobene Aktion. */
  tint?: number;
  /** Das Glas reagiert selbst auf Berührung. */
  interactive?: boolean;
  children?: ReactNode;
}

/**
 * Fläche für Bedienelemente wie Knöpfe und Suchfelder. Listen, Karten und Text bleiben ohne Glas,
 * ebenso Knöpfe, die bereits auf einer Glasfläche liegen.
 */
export function GlassSurface({
  cornerRadius,
  fallback,
  tint,
  interactive = false,
  layout,
  gestureRecognizers,
  children,
}: GlassSurfaceProps): ReactNode {
  if (hasGlass) {
    return (
      <LiquidGlassView
        interactive={interactive}
        tintColor={tint}
        gestureRecognizers={gestureRecognizers}
        layout={layout}
        style={{ cornerRadius, cornerCurve: 'continuous' }}
      >
        {children}
      </LiquidGlassView>
    );
  }
  return (
    <View
      gestureRecognizers={gestureRecognizers}
      layout={layout}
      style={{ background: fallback, cornerRadius, cornerCurve: 'continuous' }}
    >
      {children}
    </View>
  );
}
