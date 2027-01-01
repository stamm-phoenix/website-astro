import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createTasks, toggleTask, type Task } from '../demo/tasks';

interface TaskState {
  tasks: Task[];
  /** Die letzte Änderung und der Stand davor. */
  lastChange?: { message: string; before: Task[] };
}

interface TaskStore extends TaskState {
  toggle: (id: string) => void;
  reset: () => void;
  undo: () => void;
}

const TaskContext = createContext<TaskStore | undefined>(undefined);

/** Hält die Beispielaufgaben im Speicher, damit Übersicht und Aufgaben denselben Stand zeigen. */
export function TaskProvider({ children }: { children: ReactNode }): ReactNode {
  const [state, setState] = useState<TaskState>(() => ({ tasks: createTasks() }));

  const toggle = useCallback((id: string) => {
    setState((current) => {
      const task = current.tasks.find((candidate) => candidate.id === id);
      if (task === undefined) return current;
      return {
        tasks: toggleTask(current.tasks, id),
        lastChange: {
          message: task.done ? `„${task.title}“ ist wieder offen.` : `„${task.title}“ ist erledigt.`,
          before: current.tasks,
        },
      };
    });
  }, []);

  const reset = useCallback(() => {
    setState((current) => ({
      tasks: createTasks(),
      lastChange: { message: 'Beispiele sind zurückgesetzt.', before: current.tasks },
    }));
  }, []);

  const undo = useCallback(() => {
    setState((current) => (current.lastChange === undefined ? current : { tasks: current.lastChange.before }));
  }, []);

  const store = useMemo(() => ({ ...state, toggle, reset, undo }), [state, toggle, reset, undo]);
  return <TaskContext.Provider value={store}>{children}</TaskContext.Provider>;
}

export function useTasks(): TaskStore {
  const store = useContext(TaskContext);
  if (store === undefined) throw new Error('useTasks braucht einen TaskProvider.');
  return store;
}
