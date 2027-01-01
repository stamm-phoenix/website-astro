import type { ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation';
import modulesIcon from './icons/modules.svg';
import overviewIcon from './icons/overview.svg';
import tasksIcon from './icons/tasks.svg';
import { ModulesScreen } from './ModulesScreen';
import { OverviewScreen } from './OverviewScreen';
import type { Routes } from './routes';
import { TaskProvider } from './TaskStore';
import { TasksScreen } from './TasksScreen';
import { useTheme } from './theme';

const Tab = createBottomTabNavigator<Routes>();

const overviewOptions = {
  title: 'Übersicht',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' } as const, android: overviewIcon }),
};
const tasksOptions = {
  title: 'Aufgaben',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'checkmark.square' } as const, android: tasksIcon }),
};
const modulesOptions = {
  title: 'Bereiche',
  tabBarIcon: Platform.select({ ios: { sfSymbol: 'square.grid.2x2' } as const, android: modulesIcon }),
};

export function App(): ReactNode {
  const theme = useTheme();
  return (
    <TaskProvider>
      <NavigationContainer>
        <Tab.Navigator
          screenOptions={{
            tabBarActiveTintColor: theme.heading,
            tabBarInactiveTintColor: theme.muted,
            tabBarBackgroundColor: theme.surface,
            tabBarActiveIndicatorColor: theme.line,
          }}
        >
          <Tab.Screen name="Overview" component={OverviewScreen} options={overviewOptions} />
          <Tab.Screen name="Tasks" component={TasksScreen} options={tasksOptions} />
          <Tab.Screen name="Modules" component={ModulesScreen} options={modulesOptions} />
        </Tab.Navigator>
      </NavigationContainer>
    </TaskProvider>
  );
}
