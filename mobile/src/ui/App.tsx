import { useMemo, type ComponentType, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import {
  createBottomTabNavigator,
  createStackNavigator,
  NavigationContainer,
  type TabNavigationOptions,
} from 'nitro-ui-navigation';
import { useSession } from '../connection/session';
import { FeatureScreen } from '../features/FeatureScreen';
import { AccountContext, useAccount, type Account } from './account';
import modulesIcon from './icons/modules.svg';
import overviewIcon from './icons/overview.svg';
import { LoginScreen } from './LoginScreen';
import { ModulesScreen } from './ModulesScreen';
import type { FeatureTarget, StackRoutes, TabRoutes } from './routes';
import { StartScreen } from './StartScreen';
import { useTheme, type Theme } from './theme';

const Tab = createBottomTabNavigator<TabRoutes>();
const Stack = createStackNavigator<StackRoutes>();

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

function FeatureRoute({ route }: { route: { params: FeatureTarget } }): ReactNode {
  const { user } = useAccount();
  return <FeatureScreen path={route.params.path} userId={user.userId} />;
}

interface StaffStackProps {
  /** Steht auf iOS auch am nativen Zurück-Button. */
  title: string;
  root: ComponentType;
}

function StaffStack({ title, root }: StaffStackProps): ReactNode {
  return (
    <Stack.Navigator>
      <Stack.Screen name="Root" component={root} options={{ title, headerShown: false }} />
      <Stack.Screen
        name="Feature"
        component={FeatureRoute}
        options={({ route }) => ({ title: route.params.title })}
      />
    </Stack.Navigator>
  );
}

function StartTab(): ReactNode {
  return <StaffStack title={startOptions.title} root={StartScreen} />;
}

function ModulesTab(): ReactNode {
  return <StaffStack title={modulesOptions.title} root={ModulesScreen} />;
}

function StaffTabs(): ReactNode {
  const theme = useTheme();
  return (
    <NavigationContainer>
      <Tab.Navigator screenOptions={tabBarColors(theme)}>
        <Tab.Screen name="StartTab" component={StartTab} options={startOptions} />
        <Tab.Screen name="ModulesTab" component={ModulesTab} options={modulesOptions} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

export function App(): ReactNode {
  const { user, busy, error, signIn, signOut, cancel } = useSession();
  const account = useMemo<Account | null>(
    () => (user === null ? null : { user, busy, error, signOut }),
    [user, busy, error, signOut],
  );
  if (account === null) {
    return <LoginScreen busy={busy} error={error} signIn={signIn} cancel={cancel} />;
  }
  return (
    <AccountContext.Provider value={account}>
      {/* Ein anderes Konto beginnt ohne die geöffneten Bereiche des vorherigen. */}
      <StaffTabs key={account.user.userId} />
    </AccountContext.Provider>
  );
}
