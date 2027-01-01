import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { Image, View, type Corner, type ImageProps } from 'nitro-ui-renderer';
import type { StaffLink } from '../modules/catalog';
import { Copy } from './controls';
import { useTheme } from './theme';
import type { StaffTarget } from './useOpenStaff';
import { useTap } from './useTap';

const isIOS = Platform.OS === 'ios';

function groupCorners(isFirst: boolean, isLast: boolean): Corner[] {
  const top: Corner[] = isFirst ? ['topLeft', 'topRight'] : [];
  const bottom: Corner[] = isLast ? ['bottomLeft', 'bottomRight'] : [];
  return [...top, ...bottom];
}

interface ModuleRowProps {
  link: StaffLink;
  isFirst: boolean;
  isLast: boolean;
  onOpen: (target: StaffTarget) => void;
  icon?: ImageProps['image'];
}

/** Ein Eintrag einer gruppierten Liste. Nur der erste und der letzte Eintrag sind abgerundet. */
export function ModuleRow({ link, isFirst, isLast, onOpen, icon }: ModuleRowProps): ReactNode {
  const theme = useTheme();
  const gestures = useTap(() => onOpen({ title: link.title, path: link.url }));
  return (
    <View
      style={{
        background: theme.card,
        cornerRadius: 26,
        cornerCurve: 'continuous',
        maskedCorners: groupCorners(isFirst, isLast),
      }}
    >
      <View
        gestureRecognizers={gestures}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 16,
          minHeight: isIOS ? 64 : 72,
          paddingHorizontal: 20,
          paddingVertical: 12,
        }}
      >
        {icon !== undefined && (
          <Image
            image={icon}
            resizeMode="contain"
            layout={{ width: 24, height: 24, flexShrink: 0 }}
            style={{ tintColor: theme.tint }}
          />
        )}
        <View layout={{ flex: 1 }}>
          <Copy kind="strong">{link.title}</Copy>
          <Copy kind="meta" marginTop={2}>{link.description}</Copy>
        </View>
        {isIOS && (
          <Image
            image={{ sfSymbol: 'chevron.right', weight: 'semibold' }}
            resizeMode="contain"
            layout={{ width: 8, height: 14, flexShrink: 0 }}
            style={{ tintColor: theme.muted }}
          />
        )}
      </View>
      {!isLast && (
        <View
          layout={{ height: 1, marginLeft: icon === undefined ? 20 : 60, marginRight: 20 }}
          style={{ background: theme.line }}
        />
      )}
    </View>
  );
}
