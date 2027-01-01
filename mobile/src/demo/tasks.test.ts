import { expect, test } from 'bun:test';
import { createTasks, filterTasks, toggleTask } from './tasks';

test('completes and reopens a task without changing the source list', () => {
  const tasks = createTasks();
  const id = 'zeltplan';

  const completed = toggleTask(tasks, id);
  expect(completed).not.toBe(tasks);
  expect(completed).toEqual(tasks.map((task) => (task.id === id ? { ...task, done: true } : task)));
  expect(tasks.find((task) => task.id === id)?.done).toBe(false);

  expect(toggleTask(completed, id)).toEqual(tasks);
  expect(completed.find((task) => task.id === id)?.done).toBe(true);
});

test('filters open, completed and all tasks after a status change', () => {
  const tasks = toggleTask(createTasks(), 'zeltplan');

  expect(filterTasks(tasks, 'open').map((task) => task.id)).toEqual(['gruppenstunde', 'material']);
  expect(filterTasks(tasks, 'done').map((task) => task.id)).toEqual(['zeltplan', 'lagerplatz', 'packliste']);
  expect(filterTasks(tasks, 'all')).toEqual(tasks);
});

test('resets to a fresh list and fresh task objects', () => {
  const tasks = createTasks();
  const original = createTasks();
  for (const task of tasks) task.done = !task.done;
  tasks.pop();

  const reset = createTasks();
  expect(reset).not.toBe(tasks);
  expect(reset[0]).not.toBe(tasks[0]);
  expect(reset).toEqual(original);
});
