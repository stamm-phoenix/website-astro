import { expect, test } from 'bun:test';
import { taskReport, templateReport } from './reports';
import type { Task } from './model';

test('Aufgaben-PDF führt in der Auswahl nur die sichtbaren Aufgaben auf', () => {
  const task: Task = {
    id: 1, title: 'Packliste', description: 'Zelte und Werkzeug', projectId: 7, dueDate: '2027-01-02',
    assignee: 'Käthe Muster', etag: '"1"', state: 'offen',
  };
  const report = taskReport([task], [{ id: 7, etag: '"1"', title: 'Sommerlager', campflowId: '' }],
    'offen', 7, true, 'Zelte', '2027-01-03');
  expect(report.title).toBe('Aufgaben · Sommerlager');
  expect(report.lines).toContain('Status: Offen · Projekt: Sommerlager · Nur mir zugewiesen · Suche: Zelte');
  expect(report.lines).toContain('Offen · Käthe Muster · Fällig: 02.01.2027 · überfällig');
  expect(report.lines).toContain('Zelte und Werkzeug');
});

test('Vorlagen-PDF ist eine Checkliste in der Reihenfolge der Fristen', () => {
  const report = templateReport({
    id: 1, etag: '"1"', title: 'Sommerlager',
    items: [
      { title: 'Zelte trocknen', description: '', assignee: '', daysBefore: -1 },
      { title: 'Zelte packen', description: '', assignee: '', daysBefore: 2 },
    ],
  });
  expect(report.lines).toEqual([
    'Checkliste · 2 Aufgaben', '', '[ ] Zelte packen', '2 Tage vorher', '',
    '[ ] Zelte trocknen', '1 Tag danach', '',
  ]);
});
