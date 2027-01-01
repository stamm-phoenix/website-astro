import { useMemo, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import {
  ScrollView,
  ScrollViewContent,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer';
import tabIcons from '../modules/generated/tabIcons';
import { useFavorites } from './favorites';
import { useAccount } from './account';
import { useAppearanceLabel } from './AppearanceScreen';
import { Button, Column, Copy, ErrorNotice } from './controls';
import { useDesign } from './design';
import { GroupItem, ListRow, SectionHeading } from './Group';
import { Hero } from './Hero';
import { ModuleRow } from './ModuleRow';
import type { StackRoutes } from './routes';
import { useTheme } from './theme';
import { useOpenFeature } from './useOpenFeature';

function AccountSection(): ReactNode {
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

function SettingsSection(): ReactNode {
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

export function StartScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const { choices, selected, tabs } = useFavorites();
  const openFeature = useOpenFeature();
  const links = useMemo(() => {
    const favorites = choices.filter((link) => selected.includes(link.url));
    return favorites.length ? favorites : tabs;
  }, [choices, selected, tabs]);

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            paddingTop: 12,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + design.gutter,
            paddingRight: insets.right + design.gutter,
          }}
        >
          <Column>
            <Hero />
            {links.length > 0 && <SectionHeading>Schnellzugriff</SectionHeading>}
            {links.map((link, index) => (
              <ModuleRow
                key={link.url}
                link={link}
                icon={tabIcons[link.url]}
                isFirst={index === 0}
                isLast={index === links.length - 1}
                onOpen={openFeature}
              />
            ))}
            <SettingsSection />
            <AccountSection />
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
