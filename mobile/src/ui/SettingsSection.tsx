import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import { View } from 'nitro-ui-renderer';
import { useFavorites } from './favorites';
import { useAccount } from './account';
import { useAppearanceLabel } from './AppearanceScreen';
import { Button, Copy, ErrorNotice } from './controls';
import { useDesign } from './design';
import { GroupItem, ListRow, SectionHeading } from './Group';
import type { StackRoutes } from './routes';

export function AccountSection(): ReactNode {
  const design = useDesign();
  const { user, busy, error, signOut } = useAccount();
  return (
    <View>
      <SectionHeading>Konto</SectionHeading>
      <GroupItem isFirst isLast>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: design.rowMinHeight,
            paddingLeft: design.rowInset,
            paddingRight: 8,
            paddingVertical: 8,
          }}
        >
          <View layout={{ flex: 1 }}>
            <Copy kind="strong">{user.name}</Copy>
            {busy && <Copy kind="meta" marginTop={2}>Wird abgemeldet …</Copy>}
          </View>
          {!busy && <Button label="Abmelden" variant="text" onPress={signOut} />}
        </View>
      </GroupItem>
      {error !== null && <ErrorNotice message={error} />}
    </View>
  );
}

export function SettingsSection(): ReactNode {
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Root'>>();
  const label = useAppearanceLabel();
  const { status, tabs } = useFavorites();
  return (
    <View>
      <SectionHeading>Einstellungen</SectionHeading>
      <ListRow title="Favoriten" isFirst isLast={Platform.OS !== 'android'}
        description={status === 'error' ? 'Favoriten neu laden' : tabs.map((tab) => tab.label).join(' · ')}
        onPress={() => navigation.navigate('Favorites')} />
      {Platform.OS === 'android' && (
        <ListRow title="Darstellung" description={label} isFirst={false} isLast
          onPress={() => navigation.navigate('Appearance')} />
      )}
    </View>
  );
}
