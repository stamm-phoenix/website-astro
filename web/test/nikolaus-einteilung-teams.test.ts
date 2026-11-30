import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strandedAhead, strandedRows } from '../src/lib/nikolausEinteilungTeams';

test('posts in teams or on days the Steuerung no longer offers are stranded', () => {
  const days = [
    { date: '2026-12-05', teams: ['A'] },
    { date: '2026-12-06', teams: ['A', 'B'] },
  ];
  const rows = [
    { personId: '1', date: '2026-12-05', team: 'A' },
    // Team B was removed on 5 December
    { personId: '2', date: '2026-12-05', team: 'B' },
    { personId: '3', date: '2026-12-05', team: 'Küche' },
    { personId: '4', date: '2026-12-06', team: 'B' },
    // The day was removed
    { personId: '5', date: '2026-12-07', team: 'A' },
    { personId: '6', date: '2026-12-07', team: 'Küche' },
    // Last season
    { personId: '7', date: '2025-12-06', team: 'C' },
  ];
  const stranded = strandedRows(rows, days);
  // All of them leave the draft, also once their day is over
  assert.deepEqual(
    stranded.map((row) => row.personId),
    ['2', '5', '6', '7']
  );
  // Only those still ahead are listed to be told
  assert.deepEqual(
    strandedAhead(stranded, '2026-11-30').map((row) => row.personId),
    ['2', '5', '6']
  );
  assert.deepEqual(
    strandedAhead(stranded, '2026-12-06').map((row) => row.personId),
    ['5', '6']
  );
});
