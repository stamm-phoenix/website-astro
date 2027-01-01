import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import {
  createBottomTabNavigator,
  NavigationContainer,
  type TabNavigationOptions,
} from 'nitro-ui-navigation';
import modulesIcon from './icons/modules.svg';
import overviewIcon from './icons/overview.svg';
import { ModulesScreen } from './ModulesScreen';
import type { Routes } from './routes';
import { StartScreen } from './StartScreen';
import { useTheme, type Theme } from './theme';

const Tab = createBottomTabNavigator<Routes>();

const startOptions = {
  title: 'Start',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' } as const, android: overviewIcon }),
};
const modulesOptions = {
  title: 'Bereiche',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'square.grid.2x2' } as const, android: modulesIcon }),
};

// Auf iOS bleibt die Fläche der Leiste beim System. Nur so zeigt iOS 26 dort Liquid Glass.
function tabBarColors(theme: Theme): TabNavigationOptions {
  return Platform.select<TabNavigationOptions, TabNavigationOptions>({
    ios: { tabBarActiveTintColor: theme.tint },
    android: {
      tabBarActiveTintColor: theme.tint,
      tabBarInactiveTintColor: theme.muted,
      tabBarBackgroundColor: theme.card,
      tabBarActiveIndicatorColor: theme.indicator,
    },
  });
}

export function App(): ReactNode {
  const theme = useTheme();
  return (
    <NavigationContainer>
      <Tab.Navigator screenOptions={tabBarColors(theme)}>
        <Tab.Screen name="Start" component={StartScreen} options={startOptions} />
        <Tab.Screen name="Modules" component={ModulesScreen} options={modulesOptions} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
