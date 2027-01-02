import { afterEach, expect, test } from 'bun:test';
import { bindSession } from '../connection/api';
import type { Task } from '../features/tasks/model';
import { dashboardCards, greeting, taskSummary } from './cards';

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  bindSession(null, null);
});

test('begrüßt nach Berliner Ortszeit einschließlich Sommerzeit', () => {
  expect(greeting('alex.beispiel@example.org', new Date('2026-01-01T09:30Z'))).toBe('Guten Morgen, Alex!');
  expect(greeting('Alex Beispiel', new Date('2026-07-01T09:30Z'))).toBe('Guten Tag, Alex!');
  expect(greeting('', new Date('2026-07-01T16:00Z'))).toBe('Guten Abend!');
});

test('zeigt eigene offene Aufgaben und die Zahl der zu prüfenden Vorschläge', () => {
  const task: Task = {
    title: 'Packliste', description: '', state: 'offen', id: 1, etag: 'a',
    assignee: 'A@example.org', projectId: null, dueDate: null,
  };
  expect(taskSummary({
    login: 'a@example.org', projects: [], templates: [], extractionConfigured: false,
    tasks: [task, { ...task, assignee: '' }, { ...task, state: 'erledigt' }, { ...task, state: 'vorschlag' }],
  })).toEqual(['1 dir zugewiesen · 2 offen', '1 Vorschlag prüfen', 'Packliste']);
});

test('lädt nur sichtbare Bereiche und teilt die Aktionen je Aktualisierung', async () => {
  bindSession('demo', null);
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(new URL(String(input)).pathname);
    return Response.json([]);
  };
  for (let i = 0; i < 2; i++) {
    const cards = dashboardCards('Alex', new Set(['/leitendenbereich/aktionen', '/leitendenbereich/abrechnung']));
    expect(cards.map((c) => c.slug)).toEqual(['abrechnung', 'aktionen']);
    await Promise.all(cards.map((c) => c.load()));
  }
  expect(calls).toEqual(['/api/intern/aktionen', '/api/intern/aktionen']);
});
