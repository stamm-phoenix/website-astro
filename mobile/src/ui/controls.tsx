import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { Text, View, type FontWeight, type LayoutLength } from 'nitro-ui-renderer';
import { useTheme, type Theme } from './theme';
import { useTap } from './useTap';

// iOS setzt Titel fett, Material und One UI groß und in normaler Stärke.
const titleStyle = Platform.select({
  ios: { fontSize: 34, fontWeight: 'bold', color: 'text' } as const,
  android: { fontSize: 32, fontWeight: 'regular', color: 'text' } as const,
});

const copyStyles = {
  title: titleStyle,
  heading: { fontSize: 20, fontWeight: 'semibold', color: 'text' },
  strong: { fontSize: 17, fontWeight: 'medium', color: 'text' },
  body: { fontSize: 17, fontWeight: 'regular', color: 'text' },
  meta: { fontSize: 15, fontWeight: 'regular', color: 'muted' },
} satisfies Record<string, { fontSize: number; fontWeight: FontWeight; color: keyof Theme }>;

interface CopyProps {
  children: string;
  kind?: keyof typeof copyStyles;
  color?: keyof Theme;
  marginTop?: LayoutLength;
}

/** Text, der bei schmalen Displays und großer Schrift umbricht. */
export function Copy({ children, kind = 'body', color, marginTop }: CopyProps): ReactNode {
  const theme = useTheme();
  const style = copyStyles[kind];
  return (
    <Text
      fontSize={style.fontSize}
      fontWeight={style.fontWeight}
      color={theme[color ?? style.color]}
      iosRenderer="label"
      layout={{ marginTop }}
    >
      {children}
    </Text>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'hero' | 'heroText' | 'filled' | 'text';
}

export function Button({ label, onPress, variant = 'filled' }: ButtonProps): ReactNode {
  const theme = useTheme();
  const gestures = useTap(onPress);
  const colors = {
    hero: { background: theme.heroAction, text: theme.onHeroAction },
    heroText: { background: undefined, text: theme.onHero },
    filled: { background: theme.action, text: theme.onAction },
    text: { background: undefined, text: theme.tint },
  }[variant];
  return (
    <View
      gestureRecognizers={gestures}
      layout={{
        minHeight: variant === 'hero' ? 56 : 48,
        minWidth: 48,
        paddingHorizontal: variant === 'text' ? 12 : 24,
        paddingVertical: 12,
        justifyContent: 'center',
        alignItems: 'center',
      }}
      style={{ background: colors.background, cornerRadius: variant === 'hero' ? 28 : 24 }}
    >
      <Text
        fontSize={17}
        fontWeight="semibold"
        textAlign="center"
        color={colors.text}
        iosRenderer="label"
      >
        {label}
      </Text>
    </View>
  );
}

interface ColumnProps {
  children: ReactNode;
  fill?: boolean;
}

/** Begrenzt die Zeilenlänge auf Tablets und im Querformat. */
export function Column({ children, fill = false }: ColumnProps): ReactNode {
  return (
    <View layout={{ width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: fill ? 1 : 0 }}>
      {children}
    </View>
  );
}

export function ErrorNotice({ message }: { message: string }): ReactNode {
  const theme = useTheme();
  return (
    <View
      layout={{ marginTop: 16, padding: 16 }}
      style={{ background: theme.dangerSoft, cornerRadius: 24, cornerCurve: 'continuous' }}
    >
      <Copy kind="strong" color="danger">{message}</Copy>
    </View>
  );
}
