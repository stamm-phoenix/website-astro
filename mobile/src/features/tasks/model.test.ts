import { expect, test } from 'bun:test';
import { deadlineLabel, matchingPeople, parseDate, selectTasks, taskUpdate, type Task } from './model';

function task(id: number, values: Partial<Task> = {}): Task {
  return {
    id, etag: '"version-1"', state: 'offen', title: `Aufgabe ${id}`, description: '',
    assignee: '', dueDate: null, projectId: null, ...values,
  };
}

test('persönlicher Filter berücksichtigt weitere und ältere Zuweisungen', () => {
  const overview = {
    login: 'kaethe.muster@stamm-phoenix.de',
    projects: [],
    tasks: [
      task(1, { assignee: 'Käthe Muster' }),
      task(2, { assignees: [{ name: 'Ali', login: '' }, { name: 'Käthe', login: 'KAETHE.MUSTER@stamm-phoenix.de' }] }),
      task(3, { assignee: 'Käthe' }),
      task(4, { assignee: 'Käthe Muster', state: 'vorschlag' }),
      task(5, { assignee: 'Käthe Muster', state: 'erledigt' }),
      task(6, { assignee: 'Käthe Muster', projectId: 7 }),
    ],
  };
  expect(selectTasks(overview, 'offen', null, true).map(({ id }) => id)).toEqual([1, 2]);
  expect(selectTasks(overview, 'alle', 'alle', true).map(({ id }) => id)).toEqual([1, 2, 6, 5]);
});

test('Änderungen versenden die geladene Version und den vollständigen Status', () => {
  const original = task(1, { dueDate: '2027-01-03', projectId: 2, assignee: 'Rover' });
  const result = taskUpdate({ ...original, title: 'Neuer Titel' }, original, true);
  expect(result).toEqual({
    etag: '"version-1"', done: true, title: 'Neuer Titel', description: '',
    dueDate: '2027-01-03', projectId: 2, assignee: 'Rover', assignees: undefined,
  });
});

test('Fristen verwenden gültige Kalenderdaten und den Berliner Kalendertag', () => {
  expect(parseDate(' 9.2.2028 ')).toBe('2028-02-09');
  expect(parseDate('')).toBeNull();
  expect(() => parseDate('29.02.2027')).toThrow();
  expect(deadlineLabel('2027-01-01', false, new Date('2027-01-01T23:30:00Z'))).toBe('1 Tag überfällig');
});

test('Personensuche sucht nach Namen und Login und entfernt gewählte Treffer', () => {
  const users = [
    { name: 'Käthe Muster', login: 'kaethe.muster@stamm-phoenix.de' },
    { name: 'Anja Muster', login: 'anja.muster@stamm-phoenix.de' },
  ];
  expect(matchingPeople(users, [users[0]], ' MUsTer ')).toEqual([users[1]]);
  expect(matchingPeople(users, [], 'kaethe')).toEqual([users[0]]);
});
