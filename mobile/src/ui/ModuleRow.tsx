import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { Image, type ImageProps } from 'nitro-ui-renderer';
import type { StaffLink } from '../modules/catalog';
import { ListRow } from './Group';
import type { FeatureTarget } from './routes';
import { useTheme } from './theme';

interface ModuleRowProps {
  link: StaffLink;
  isFirst: boolean;
  isLast: boolean;
  onOpen: (target: FeatureTarget) => void;
  icon?: ImageProps['image'];
}

/** Ein Bereich als Eintrag einer gruppierten Liste. */
export function ModuleRow({ link, isFirst, isLast, onOpen, icon }: ModuleRowProps): ReactNode {
  const theme = useTheme();
  return (
    <ListRow
      title={link.title}
      description={link.description}
      isFirst={isFirst}
      isLast={isLast}
      onPress={() => onOpen({ title: link.title, path: link.url })}
      leading={icon === undefined ? undefined : (
        <Image
          image={icon}
          resizeMode="contain"
          layout={{ width: 24, height: 24 }}
          style={{ tintColor: theme.tint }}
        />
      )}
      trailing={Platform.OS === 'ios' && (
        <Image
          image={{ sfSymbol: 'chevron.right', weight: 'semibold' }}
          resizeMode="contain"
          layout={{ width: 8, height: 14, flexShrink: 0 }}
          style={{ tintColor: theme.muted }}
        />
      )}
    />
  );
}
