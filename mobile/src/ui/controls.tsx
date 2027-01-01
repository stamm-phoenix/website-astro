import type { ReactNode } from 'react';
import { Text, useSafeAreaInsets, View, type FontWeight, type LayoutLength } from 'nitro-ui-renderer';
import { useTheme, type Theme } from './theme';
import { useTap } from './useTap';

const copyStyles = {
  title: { fontSize: 28, fontWeight: 'bold', color: 'heading' },
  heading: { fontSize: 20, fontWeight: 'bold', color: 'heading' },
  strong: { fontSize: 17, fontWeight: 'semibold', color: 'text' },
  body: { fontSize: 16, fontWeight: 'regular', color: 'text' },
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
  variant?: 'primary' | 'secondary' | 'text';
}

export function Button({ label, onPress, variant = 'secondary' }: ButtonProps): ReactNode {
  const theme = useTheme();
  const gestures = useTap(onPress);
  const primary = variant === 'primary';
  return (
    <View
      gestureRecognizers={gestures}
      layout={{
        minHeight: 48,
        minWidth: 48,
        paddingHorizontal: variant === 'text' ? 8 : 16,
        paddingVertical: 10,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: variant === 'secondary' ? 1 : 0,
      }}
      style={{
        background: primary ? theme.action : undefined,
        borderColor: theme.action,
        cornerRadius: 2,
      }}
    >
      <Text
        fontSize={16}
        fontWeight="semibold"
        textAlign="center"
        color={primary ? theme.onAction : theme.link}
        iosRenderer="label"
      >
        {label}
      </Text>
    </View>
  );
}

/** Begrenzt die Zeilenlänge auf Tablets und im Querformat. */
export function Column({ children }: { children: ReactNode }): ReactNode {
  return <View layout={{ width: '100%', maxWidth: 640, alignSelf: 'center' }}>{children}</View>;
}

/** Seitenfläche mit festem Kopf. Den unteren Rand berücksichtigt der jeweilige Inhalt. */
export function Screen({ title, children }: { title: string; children: ReactNode }): ReactNode {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      layout={{
        flex: 1,
        paddingTop: insets.top + 12,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
      }}
      style={{ background: theme.page }}
    >
      <Column>
        <Copy kind="title">{title}</Copy>
        <View layout={{ width: 48, height: 3, marginTop: 6 }} style={{ background: theme.accent }} />
      </Column>
      {children}
    </View>
  );
}
