import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ImageProps,
} from 'nitro-ui-renderer';
import { searchModules } from '../modules/catalog';
import { Button, Column, Copy, OpenFailure } from './controls';
import eventsIcon from './icons/events.svg';
import minutesIcon from './icons/minutes.svg';
import receiptsIcon from './icons/receipts.svg';
import tasksIcon from './icons/tasks.svg';
import lily from './images/lilie.png';
import { ModuleRow } from './ModuleRow';
import { useTheme } from './theme';
import { useOpenStaff, type StaffOpener, type StaffTarget } from './useOpenStaff';

const overview: StaffTarget = { title: 'Leitendenbereich' };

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

const catalog = searchModules('');
// Titel und Beschreibung kommen aus dem Katalog. Ein dort entfernter Bereich verschwindet auch hier.
const quickAccess = shortcuts.flatMap(({ path, icon }) => {
  const link = catalog.find((entry) => entry.url === path);
  return link === undefined ? [] : [{ link, icon }];
});

function Hero({ opener }: { opener: StaffOpener }): ReactNode {
  const theme = useTheme();
  const isOpening = opener.opening === overview;
  return (
    <View
      layout={{ paddingHorizontal: 24, paddingTop: 28, paddingBottom: 24 }}
      style={{ background: theme.hero, cornerRadius: 36, cornerCurve: 'continuous' }}
    >
      <Image image={lily} resizeMode="contain" layout={{ width: 87, height: 112 }} />
      <Text
        fontSize={32}
        fontWeight="bold"
        color={theme.onHero}
        iosRenderer="label"
        layout={{ marginTop: 24 }}
      >
        Leitendenbereich
      </Text>
      <Text
        fontSize={17}
        color={theme.onHeroMuted}
        iosRenderer="label"
        layout={{ marginTop: 4, marginBottom: 28 }}
      >
        Stamm Phoenix
      </Text>
      <Button
        label={isOpening ? 'Wird geöffnet …' : 'Anmelden oder fortfahren'}
        variant="hero"
        onPress={() => opener.open(overview)}
      />
    </View>
  );
}

export function StartScreen(): ReactNode {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const opener = useOpenStaff();

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            paddingTop: 12,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          }}
        >
          <Column>
            <Hero opener={opener} />
            <OpenFailure opener={opener} />
            <View layout={{ paddingHorizontal: 20, marginTop: 28, marginBottom: 12 }}>
              <Copy kind="heading">Schnellzugriff</Copy>
            </View>
            {quickAccess.map(({ link, icon }, index) => (
              <ModuleRow
                key={link.url}
                link={link}
                icon={icon}
                isFirst={index === 0}
                isLast={index === quickAccess.length - 1}
                onOpen={opener.open}
              />
            ))}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
