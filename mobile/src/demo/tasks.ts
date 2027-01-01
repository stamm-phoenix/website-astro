export interface Task {
  id: string;
  title: string;
  due: string;
  done: boolean;
}

export function createTasks(): Task[] {
  return [
    { id: 'zeltplan', title: 'Zeltplan fürs Sommerlager erstellen', due: 'Heute', done: false },
    { id: 'gruppenstunde', title: 'Geländespiel vorbereiten', due: 'Morgen', done: false },
    { id: 'material', title: 'Kocher und Heringe prüfen', due: 'Freitag', done: false },
    { id: 'lagerplatz', title: 'Lagerplatz reservieren', due: 'Gestern', done: true },
    { id: 'packliste', title: 'Packliste aktualisieren', due: 'Heute', done: true },
  ];
}

export function toggleTask(tasks: Task[], id: string): Task[] {
  return tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task));
}

export function filterTasks(tasks: Task[], filter: 'open' | 'done' | 'all'): Task[] {
  if (filter === 'all') return tasks.slice();
  return tasks.filter((task) => task.done === (filter === 'done'));
}
