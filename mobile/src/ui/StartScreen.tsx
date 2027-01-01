import { useMemo, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import {
  ScrollView,
  ScrollViewContent,
  useSafeAreaInsets,
  View,
  type ImageProps,
} from 'nitro-ui-renderer';
import { searchModules, type StaffLink } from '../modules/catalog';
import { useAccount } from './account';
import { useAppearanceLabel } from './AppearanceScreen';
import { Button, Column, Copy, ErrorNotice } from './controls';
import { useDesign } from './design';
import { GroupItem, ListRow, SectionHeading } from './Group';
import { Hero } from './Hero';
import eventsIcon from './icons/events.svg';
import minutesIcon from './icons/minutes.svg';
import receiptsIcon from './icons/receipts.svg';
import tasksIcon from './icons/tasks.svg';
import { ModuleRow } from './ModuleRow';
import type { StackRoutes } from './routes';
import { useTheme } from './theme';
import { useOpenFeature } from './useOpenFeature';

interface Shortcut {
  path: string;
  icon: ImageProps['image'];
}

const shortcuts: Shortcut[] = [
  {
    path: '/leitendenbereich/aufgaben',
    icon: Platform.select({ ios: { sfSymbol: 'checklist' } as const, android: tasksIcon }),
  },
  {
    path: '/leitendenbereich/aktionen',
    icon: Platform.select({ ios: { sfSymbol: 'calendar' } as const, android: eventsIcon }),
  },
  {
    path: '/leitendenbereich/belege',
    icon: Platform.select({ ios: { sfSymbol: 'eurosign.circle' } as const, android: receiptsIcon }),
  },
  {
    path: '/leitendenbereich/protokolle',
    icon: Platform.select({ ios: { sfSymbol: 'doc.text' } as const, android: minutesIcon }),
  },
];

interface QuickLink {
  link: StaffLink;
  icon: Shortcut['icon'];
}

// Titel, Beschreibung und Sichtbarkeit kommen aus dem Katalog für die aktuellen Rollen.
function quickLinks(roles: string[]): QuickLink[] {
  const catalog = searchModules('', roles);
  return shortcuts.flatMap(({ path, icon }) => {
    const link = catalog.find((entry) => entry.url === path);
    return link === undefined ? [] : [{ link, icon }];
  });
}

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
  return (
    <View>
      <SectionHeading>Einstellungen</SectionHeading>
      <ListRow
        title="Darstellung"
        description={label}
        isFirst
        isLast
        onPress={() => navigation.navigate('Appearance')}
      />
    </View>
  );
}

export function StartScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const { roles } = useAccount().user;
  const openFeature = useOpenFeature();
  const links = useMemo(() => quickLinks(roles), [roles]);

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
            {links.map(({ link, icon }, index) => (
              <ModuleRow
                key={link.url}
                link={link}
                icon={icon}
                isFirst={index === 0}
                isLast={index === links.length - 1}
                onOpen={openFeature}
              />
            ))}
            {Platform.OS === 'android' && <SettingsSection />}
            <AccountSection />
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
