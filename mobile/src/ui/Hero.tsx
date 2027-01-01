import type { ReactNode } from 'react';
import { Image, Text, View } from 'nitro-ui-renderer';
import lily from './images/lilie.png';
import { useDesign } from './design';
import { useTheme } from './theme';

interface HeroProps {
  /** Aktionen am unteren Rand der Fläche. */
  children?: ReactNode;
  /** Füllt die verfügbare Höhe, damit die Aktion in Daumennähe liegt. */
  fill?: boolean;
}

export function Hero({ children, fill = false }: HeroProps): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  return (
    <View
      layout={{
        flexGrow: fill ? 1 : 0,
        minHeight: design.heroMinHeight,
        // Ohne Aktionen steht der Inhalt unten, wenn die Gestaltung eine höhere Fläche vorsieht.
        justifyContent: children === undefined ? 'flex-end' : 'space-between',
        gap: 28,
        paddingHorizontal: 24,
        paddingTop: 28,
        paddingBottom: children === undefined ? 28 : 24,
      }}
      style={{ background: theme.hero, cornerRadius: design.heroRadius, cornerCurve: 'continuous' }}
    >
      <View layout={fill ? { flexGrow: 1, justifyContent: 'center', alignItems: 'center' } : undefined}>
        <Image image={lily} resizeMode="contain" layout={fill ? { width: 134, height: 172 } : { width: 87, height: 112 }} />
        <Text
          textAlign={fill ? 'center' : undefined}
          fontSize={32}
          fontWeight="bold"
          color={theme.onHero}
          iosRenderer="label"
          layout={{ marginTop: 24 }}
        >
          Leitendenbereich
        </Text>
        <Text fontSize={17} color={theme.onHeroMuted} iosRenderer="label" layout={{ marginTop: 4 }}>
          Stamm Phoenix
        </Text>
      </View>
      {children}
    </View>
  );
}
