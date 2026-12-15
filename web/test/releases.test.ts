import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPreparedRelease,
  groupChangelogByRelease,
  releaseNotes,
  releaseProblems,
  validReleaseVersion,
} from '../src/lib/releases';
import type { Release } from '../src/lib/releases';
import type { ChangelogEntry } from '../src/lib/changelog';

const entry = (id: string, title = id): ChangelogEntry => ({
  id,
  date: id.slice(0, 10),
  title,
  changes: ['Eine Änderung.'],
});
const entries = [entry('2026-12-12-02-z', 'Zweite'), entry('2026-12-12-01-a', 'Erste')];

test('release tags use a valid Berlin date and a positive per-day counter', () => {
  assert.equal(validReleaseVersion('2026.12.12.1'), true);
  assert.equal(validReleaseVersion('2026.02.29.1'), false);
  assert.equal(validReleaseVersion('2026.12.12.0'), false);
  assert.equal(validReleaseVersion('v2026.12.12.1'), false);
});

test('preparing bundles only unassigned entries and increments the same-day counter', () => {
  const previous: Release[] = [
    { version: '2026.12.12.1', date: '2026-12-12', entryIds: [entries[1]!.id] },
  ];
  assert.deepEqual(createPreparedRelease(previous, entries, '2026-12-12'), {
    version: '2026.12.12.2',
    date: '2026-12-12',
    entryIds: [entries[0]!.id],
  });
  assert.equal(createPreparedRelease(previous, [entries[1]!], '2026-12-12'), null);
  assert.throws(() => createPreparedRelease([], entries, '2026-02-29'), /Ungültiges Datum/);
});

test('news groups entries by release but keeps unread IDs unchanged', () => {
  const releases: Release[] = [
    { version: '2026.12.12.1', date: '2026-12-12', entryIds: [entries[1]!.id] },
  ];
  assert.deepEqual(
    groupChangelogByRelease(entries, releases).map(({ version, entries: grouped }) => [
      version,
      grouped.map(({ id }) => id),
    ]),
    [
      [null, [entries[0]!.id]],
      ['2026.12.12.1', [entries[1]!.id]],
    ]
  );
});

test('release notes use the same entries as the website grouping', () => {
  const releases: Release[] = [
    { version: '2026.12.12.1', date: '2026-12-12', entryIds: [entries[1]!.id] },
  ];
  assert.equal(
    releaseNotes('2026.12.12.1', releases, entries),
    '# Website 2026.12.12.1\n\n## 12. Dezember 2026\n\n### Erste\n\n- Eine Änderung.'
  );
});

test('release metadata rejects unknown and duplicate changelog IDs', () => {
  assert.deepEqual(
    releaseProblems(
      [
        { version: '2026.12.12.1', date: '2026-12-12', entryIds: [entries[0]!.id, 'missing'] },
        { version: '2026.12.12.1', date: '2026-12-12', entryIds: [entries[0]!.id] },
      ],
      entries
    ),
    [
      '2026.12.12.1: Neuigkeit missing fehlt',
      '2026.12.12.1: Version mehrfach vergeben',
      '2026-12-12: Neuigkeit 2026-12-12-02-z ist mehreren Releases zugeordnet',
    ]
  );
});

test('historic SWA entries stay at the end and are never published again', () => {
  const all = [...entries, entry('2026-12-07-01-dispo-dauer')];
  const first = createPreparedRelease([], all.slice(1), '2026-12-12')!;
  assert.deepEqual(first.entryIds, [entries[1]!.id]);
  const second = createPreparedRelease([first], all, '2026-12-12')!;
  const groups = groupChangelogByRelease(all, [first, second]);
  assert.deepEqual(
    groups.map((group) => group.version),
    [second.version, first.version, null]
  );
  assert.equal(groups.at(-1)?.historic, true);
});
