import type { ReactNode } from 'react';
import { Text, View, type LayoutLength, type ViewProps } from 'nitro-ui-renderer';
import { useDesign, type CopyKind } from './design';
import { GlassSurface, hasGlass } from './GlassSurface';
import { useTheme, type Theme } from './theme';
import { useTap } from './useTap';

interface CopyProps {
  children: string;
  kind?: CopyKind;
  color?: keyof Theme;
  marginTop?: LayoutLength;
}

/** Text, der bei schmalen Displays und großer Schrift umbricht. */
export function Copy({ children, kind = 'body', color, marginTop }: CopyProps): ReactNode {
  const theme = useTheme();
  const style = useDesign().copy[kind];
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
  /** `tonal` ist eine eigenständige Nebenaktion, `text` eine Aktion innerhalb einer Karte oder Glasfläche. */
  variant?: 'hero' | 'heroText' | 'filled' | 'tonal' | 'text';
}

export function Button({ variant = 'filled', ...props }: ButtonProps): ReactNode {
  const isSurface = variant === 'hero' || variant === 'filled' || variant === 'tonal';
  // Beim Wechsel zwischen Glas und reinem Text entsteht eine neue Ansicht mit eigenem Recognizer.
  return <ButtonView key={isSurface ? 'surface' : 'plain'} {...props} variant={variant} />;
}

function ButtonView({ label, onPress, variant }: Required<ButtonProps>): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const colors: { background?: number; text: number } = {
    hero: { background: theme.heroAction, text: theme.onHeroAction },
    heroText: { text: theme.onHero },
    filled: { background: theme.action, text: theme.onAction },
    tonal: { background: theme.field, text: theme.tint },
    text: { text: theme.tint },
  }[variant];
  // Transparenz würde das Glas ausschalten. Es zeigt die Berührung selbst.
  const gestures = useTap(onPress, !(hasGlass && colors.background !== undefined));
  const layout: ViewProps['layout'] = {
    minHeight: variant === 'hero' ? 56 : 48,
    minWidth: 48,
    paddingHorizontal: variant === 'text' ? 12 : 24,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
  };
  const text = (
    <Text
      fontSize={variant === 'hero' ? 17 : design.buttonFontSize}
      fontWeight={design.buttonFontWeight}
      textAlign="center"
      color={colors.text}
      iosRenderer="label"
    >
      {label}
    </Text>
  );
  if (colors.background === undefined) {
    return <View gestureRecognizers={gestures} layout={layout}>{text}</View>;
  }
  return (
    <GlassSurface
      interactive
      cornerRadius={variant === 'hero' ? 28 : design.buttonRadius}
      fallback={colors.background}
      tint={variant === 'tonal' ? undefined : colors.background}
      gestureRecognizers={gestures}
      layout={layout}
    >
      {text}
    </GlassSurface>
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
  const design = useDesign();
  return (
    <View
      layout={{ marginTop: 16, padding: 16 }}
      style={{ background: theme.dangerSoft, cornerRadius: design.cardRadius, cornerCurve: 'continuous' }}
    >
      <Copy kind="strong" color="danger">{message}</Copy>
    </View>
  );
}
