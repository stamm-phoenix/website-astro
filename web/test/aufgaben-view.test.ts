import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Task } from '../../api/lib/aufgaben-model';
import { dueLabel, protocolLabel } from '../src/lib/aufgabenView';

const task: Task = {
  id: 1,
  etag: 'e',
  title: 'Zelte zählen',
  description: '',
  assignee: '',
  dueDate: null,
  projectId: null,
  state: 'offen',
  sourceId: '',
  sourceVersion: '',
  quote: '',
};

test('formats protocol calendar dates in German and preserves unparseable labels', () => {
  assert.equal(protocolLabel('2024-02-29'), '29.02.2024');
  assert.equal(protocolLabel('2026-01-03'), '03.01.2026');
  assert.equal(protocolLabel('unbekannt'), 'unbekannt');
});

test('formats task deadlines with the same calendar dates as protocols', () => {
  assert.equal(dueLabel({ ...task, dueDate: '2099-01-03' }), 'Fällig: 03.01.2099');
  assert.equal(
    dueLabel({ ...task, state: 'erledigt', dueDate: '2024-02-29' }),
    'Fällig: 29.02.2024'
  );
  assert.equal(dueLabel(task), 'Ohne Frist');
});
