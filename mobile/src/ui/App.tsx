import { useMemo, type ComponentType, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import {
  createBottomTabNavigator,
  createStackNavigator,
  NavigationContainer,
  type TabNavigationOptions,
} from 'nitro-ui-navigation';
import tabIcons from '../modules/generated/tabIcons';
import { FavoritesProvider, useFavorites } from './favorites';
import { FavoritesScreen } from './FavoritesScreen';
import { useSession } from '../connection/session';
import { FeatureScreen } from '../features/FeatureScreen';
import { AccountContext, useAccount, type Account } from './account';
import { AppearanceScreen } from './AppearanceScreen';
import modulesIcon from './icons/modules.svg';
import overviewIcon from './icons/overview.svg';
import { LoginScreen, type LoginScreenProps } from './LoginScreen';
import { ModulesScreen } from './ModulesScreen';
import type { FeatureTarget, LoginRoutes, StackRoutes, TabRoutes } from './routes';
import { StartScreen } from './StartScreen';
import { useFloatingTabBar } from './tabBar';
import { useTheme, type Theme } from './theme';

const Tab = createBottomTabNavigator<TabRoutes>();
const Stack = createStackNavigator<StackRoutes>();
const LoginStack = createStackNavigator<LoginRoutes>();
const appearanceOptions = { title: 'Darstellung' };

const startOptions = {
  title: 'Übersicht',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' } as const, android: overviewIcon }),
};
const modulesOptions = {
  title: 'Menü',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'line.3.horizontal' } as const, android: modulesIcon }),
};

// Auf iOS bleibt die Fläche der Leiste beim System. Nur so zeigt iOS 26 dort Liquid Glass.
function tabBarColors(theme: Theme, floating: boolean): TabNavigationOptions {
  return Platform.select<TabNavigationOptions, TabNavigationOptions>({
    ios: { tabBarActiveTintColor: theme.tint },
    android: {
      tabBarActiveTintColor: floating ? theme.text : theme.tint,
      tabBarInactiveTintColor: theme.muted,
      tabBarBackgroundColor: theme.bar,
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
  const theme = useTheme();
  const headerTintColor = Platform.select({ ios: undefined, android: theme.text });
  return (
    <Stack.Navigator screenOptions={{ headerTintColor }}>
      <Stack.Screen name="Root" component={root} options={{ title, headerShown: false }} />
      <Stack.Screen
        name="Feature"
        component={FeatureRoute}
        options={({ route }) => ({ title: route.params.title })}
      />
      <Stack.Screen name="Favorites" component={FavoritesScreen} options={{ title: 'Favoriten' }} />
      <Stack.Screen name="Appearance" component={AppearanceScreen} options={appearanceOptions} />
    </Stack.Navigator>
  );
}

function StartTab(): ReactNode {
  return <StaffStack title={startOptions.title} root={StartScreen} />;
}

function ModulesTab(): ReactNode {
  return <StaffStack title={modulesOptions.title} root={ModulesScreen} />;
}

function QuickStack({ title, path }: FeatureTarget): ReactNode {
  const theme = useTheme();
  return (
    <Stack.Navigator screenOptions={{ headerTintColor: Platform.OS === 'android' ? theme.text : undefined }}>
      <Stack.Screen name="Feature" component={FeatureRoute} initialParams={{ title, path }} options={{ title }} />
    </Stack.Navigator>
  );
}

function StaffTabs(): ReactNode {
  const { tabs } = useFavorites();
  const theme = useTheme();
  const floating = useFloatingTabBar();
  return (
    <NavigationContainer>
      <Tab.Navigator screenOptions={tabBarColors(theme, floating)}>
        <Tab.Screen name="StartTab" component={StartTab} options={startOptions} />
        {tabs.map(({ url, title, label }) => (
          <Tab.Screen key={url} name={`Quick:${url}`} options={{ title: label, tabBarIcon: tabIcons[url] }}>
            {() => <QuickStack title={title} path={url} />}
          </Tab.Screen>
        ))}
        <Tab.Screen name="ModulesTab" component={ModulesTab} options={modulesOptions} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

/** Auf Android ist die Gestaltung schon vor der Anmeldung wählbar, mit nativem Zurück. */
function SignedOut(props: LoginScreenProps): ReactNode {
  const theme = useTheme();
  if (Platform.OS !== 'android') return <LoginScreen {...props} />;
  return (
    <NavigationContainer>
      <LoginStack.Navigator screenOptions={{ headerTintColor: theme.text }}>
        <LoginStack.Screen name="Root" options={{
          title: 'Anmelden', headerShown: false,
          onAndroidBackPress: props.phase !== 'idle' || props.error ? props.cancel : undefined,
        }}>
          {({ navigation }) => (
            <LoginScreen {...props} openAppearance={() => navigation.navigate('Appearance')} />
          )}
        </LoginStack.Screen>
        <LoginStack.Screen name="Appearance" component={AppearanceScreen} options={appearanceOptions} />
      </LoginStack.Navigator>
    </NavigationContainer>
  );
}

export function App(): ReactNode {
  const { user, busy, phase, error, signIn, signOut, cancel } = useSession();
  const account = useMemo<Account | null>(
    () => (user === null ? null : { user, busy, error, signOut }),
    [user, busy, error, signOut],
  );
  if (account === null) {
    return <SignedOut phase={phase} error={error} signIn={signIn} cancel={cancel} />;
  }
  return (
    <AccountContext.Provider value={account}>
      {/* Ein anderes Konto beginnt ohne die geöffneten Bereiche des vorherigen. */}
      <FavoritesProvider key={account.user.userId}><StaffTabs /></FavoritesProvider>
    </AccountContext.Provider>
  );
}
