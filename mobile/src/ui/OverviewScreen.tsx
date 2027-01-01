import type { ReactNode } from 'react';
import { useNavigation, type TabNavigationProp } from 'nitro-ui-navigation';
import { Image, ScrollView, ScrollViewContent, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import phoenix from '../assets/phoenix.png';
import { filterTasks } from '../demo/tasks';
import { overviewUrl } from '../modules/catalog';
import { Button, Column, Copy, Screen } from './controls';
import type { Routes } from './routes';
import { useTasks } from './TaskStore';
import { useTheme } from './theme';
import { HandoffFailure, useWebHandoff } from './webHandoff';

const overviewTarget = { title: 'Übersicht', url: overviewUrl };

export function OverviewScreen(): ReactNode {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<TabNavigationProp<Routes>>();
  const handoff = useWebHandoff();
  const open = filterTasks(useTasks().tasks, 'open');
  const openLabel = open.length === 0 ? 'Alles erledigt' : `${open.length} offen`;

  return (
    <Screen title="Leitendenbereich">
      <ScrollView contentInsetAdjustmentBehavior="never" layout={{ marginTop: 12 }}>
        <ScrollViewContent layout={{ paddingBottom: insets.bottom + 24 }}>
          <Column>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Image image={phoenix} resizeMode="contain" layout={{ width: 64, height: 64 }} style={{ cornerRadius: 2 }} />
              <View layout={{ flex: 1 }}>
                <Copy kind="strong">Stamm Phoenix</Copy>
                <Copy kind="meta" marginTop={2}>Leitende Demo</Copy>
              </View>
            </View>

            <View layout={{ marginTop: 20 }}>
              <Button label="Übersicht im Browser öffnen ↗" variant="primary" onPress={() => handoff.open(overviewTarget)} />
              <Copy kind="meta" marginTop={8}>Du meldest dich dort wie gewohnt an.</Copy>
              <HandoffFailure handoff={handoff} />
            </View>

            <View layout={{ marginTop: 28 }}>
              <Copy kind="heading">Beispielaufgaben</Copy>
              <Copy kind="meta" marginTop={2}>{`Demo · ${openLabel}`}</Copy>
              <View layout={{ marginTop: 8 }}>
                {open.slice(0, 3).map((task) => (
                  <View key={task.id}>
                    <View layout={{ height: 1 }} style={{ background: theme.line }} />
                    <View layout={{ paddingVertical: 12 }}>
                      <Copy>{task.title}</Copy>
                      <Copy kind="meta" marginTop={2}>{`Fällig: ${task.due}`}</Copy>
                    </View>
                  </View>
                ))}
              </View>
              <View layout={{ marginTop: 4 }}>
                <Button label="Beispielaufgaben öffnen" onPress={() => navigation.navigate('Tasks')} />
              </View>
            </View>
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </Screen>
  );
}
