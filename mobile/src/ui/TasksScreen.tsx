import { memo, useState, type ReactNode } from 'react';
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import { createTasks, filterTasks, type Task } from '../demo/tasks';
import { Button, Column, Copy, Screen } from './controls';
import { DemoNotice } from './DemoNotice';
import { useTasks } from './TaskStore';
import { useTheme } from './theme';
import { useTap } from './useTap';

type Filter = Parameters<typeof filterTasks>[1];

const filters: { value: Filter; label: string; heading: string; empty: string }[] = [
  { value: 'open', label: 'Offen', heading: 'Offene Aufgaben', empty: 'Keine offenen Aufgaben.' },
  { value: 'done', label: 'Erledigt', heading: 'Erledigte Aufgaben', empty: 'Noch keine erledigten Aufgaben.' },
  { value: 'all', label: 'Alle', heading: 'Alle Aufgaben', empty: 'Keine Aufgaben.' },
];

const initialDone = new Map(createTasks().map((task) => [task.id, task.done]));

function FilterButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }): ReactNode {
  const theme = useTheme();
  const gestures = useTap(onPress);
  return (
    <View gestureRecognizers={gestures} layout={{ flex: 1 }}>
      <View layout={{ minHeight: 45, justifyContent: 'center', paddingVertical: 8 }}>
        <Text
          fontSize={16}
          fontWeight={selected ? 'bold' : 'regular'}
          color={selected ? theme.heading : theme.muted}
          textAlign="center"
          iosRenderer="label"
        >
          {label}
        </Text>
      </View>
      <View layout={{ height: 3 }} style={{ background: selected ? theme.accent : theme.line }} />
    </View>
  );
}

const TaskRow = memo(function TaskRow({ task, onToggle }: { task: Task; onToggle: (id: string) => void }): ReactNode {
  const theme = useTheme();
  const gestures = useTap(() => onToggle(task.id));
  return (
    <View gestureRecognizers={gestures}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12 }}>
        <View
          layout={{ width: 24, height: 24, borderWidth: 2, justifyContent: 'center', alignItems: 'center' }}
          style={{ borderColor: theme.action, background: task.done ? theme.action : theme.surface, cornerRadius: 2 }}
        >
          {task.done && (
            <Text fontSize={15} fontWeight="bold" color={theme.onAction} numberOfLines={1} iosRenderer="core-text">✓</Text>
          )}
        </View>
        <View layout={{ flex: 1 }}>
          <Copy color={task.done ? 'muted' : 'text'}>{task.title}</Copy>
          <Copy kind="meta" marginTop={2}>{task.done ? 'Erledigt' : `Fällig: ${task.due}`}</Copy>
        </View>
        <Copy kind="meta" color="link">{task.done ? 'Wieder öffnen' : 'Erledigen'}</Copy>
      </View>
      <View layout={{ height: 1 }} style={{ background: theme.line }} />
    </View>
  );
});

export function TasksScreen(): ReactNode {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { tasks, lastChange, toggle, reset, undo } = useTasks();
  const [filter, setFilter] = useState<Filter>('open');
  const visible = filterTasks(tasks, filter);
  const active = filters.find((option) => option.value === filter);
  const changed = tasks.some((task) => task.done !== initialDone.get(task.id));

  return (
    <Screen title="Aufgaben">
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingBottom: lastChange === undefined ? insets.bottom + 24 : 24 }}>
          <Column>
            <DemoNotice />
            <View layout={{ flexDirection: 'row', marginTop: 8, marginBottom: 16 }}>
              {filters.map((option) => (
                <FilterButton
                  key={option.value}
                  label={option.label}
                  selected={option.value === filter}
                  onPress={() => setFilter(option.value)}
                />
              ))}
            </View>
            <Copy kind="strong">{`${active?.heading ?? ''}: ${visible.length}`}</Copy>
            {visible.length === 0 ? (
              <Copy marginTop={16}>{active?.empty ?? ''}</Copy>
            ) : (
              visible.map((task) => <TaskRow key={task.id} task={task} onToggle={toggle} />)
            )}
            {changed && (
              <View layout={{ marginTop: 16 }}>
                <Button label="Beispiele zurücksetzen" onPress={reset} />
              </View>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>

      {lastChange !== undefined && (
        <View layout={{ paddingBottom: insets.bottom + 8 }}>
          <View layout={{ height: 1 }} style={{ background: theme.line }} />
          <Column>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 }}>
              <View layout={{ flex: 1 }}>
                <Copy>{lastChange.message}</Copy>
              </View>
              <Button label="Rückgängig" variant="text" onPress={undo} />
            </View>
          </Column>
        </View>
      )}
    </Screen>
  );
}
