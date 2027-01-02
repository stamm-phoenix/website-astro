import { memo, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { Image, type ImageProps } from 'nitro-ui-renderer';
import type { StaffModule } from '../modules/generated/staffModuleTypes';
import { ListRow } from './Group';
import type { FeatureTarget } from './routes';
import { useTheme } from './theme';

interface ModuleRowProps {
  item: StaffModule;
  isFirst: boolean;
  isLast: boolean;
  onOpen: (target: FeatureTarget) => void;
  icon?: ImageProps['image'];
}

/** Ein Bereich als Eintrag einer gruppierten Liste. Bei der Suche rendern nur geänderte Einträge neu. */
export const ModuleRow = memo(function ModuleRow({ item, isFirst, isLast, onOpen, icon }: ModuleRowProps): ReactNode {
  const theme = useTheme();
  return (
    <ListRow
      title={item.title}
      description={item.description}
      isFirst={isFirst}
      isLast={isLast}
      onPress={() => onOpen({ title: item.title, path: item.href })}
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
});
