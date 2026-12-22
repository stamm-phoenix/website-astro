import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPreparedRelease,
  newsletterEntryIds,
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

test('legacy releases can still be verified during a rollback', () => {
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

test('historic SWA entries are never published again', () => {
  const all = [...entries, entry('2026-12-07-01-dispo-dauer')];
  const first = createPreparedRelease([], all.slice(1), '2026-12-12')!;
  assert.deepEqual(first.entryIds, [entries[1]!.id]);
  const second = createPreparedRelease([first], all, '2026-12-12')!;
  assert.deepEqual(second.entryIds, [entries[0]!.id]);
});

test('the release shows only the selected highlights and links to the original module', () => {
  const change = { text: 'Ausführlicher Ausgangstext.', href: '/leitendenbereich/aufgaben' };
  const source = { ...entries[0]!, changes: [change] };
  const release = {
    version: '2026.12.20.1',
    date: '2026-12-20',
    entryIds: [source.id],
    highlights: [{ text: 'Du kannst Aufgaben kopieren.', href: change.href }],
  };
  const notes = releaseNotes(release.version, [release], [source]);
  assert.match(notes, /Du kannst Aufgaben kopieren\./);
  assert.match(notes, /\/leitendenbereich\/aufgaben/);
  assert.doesNotMatch(notes, /Ausführlicher Ausgangstext/);
});

test('GitHub notes show the highlights and fold the pull requests below', () => {
  const release = {
    version: '2026.12.20.1',
    date: '2026-12-20',
    entryIds: [],
    highlights: [
      {
        title: 'Belege teilen',
        text: 'Du kannst Belege teilen.',
        href: '/leitendenbereich/belege',
      },
    ],
  };
  const pull = (title: string, login: string, number: number): string =>
    `* ${title} by @${login} in https://github.com/example/site/pull/${number}`;
  const generated = [
    "## What's Changed",
    pull('Belege', 'a', 1),
    pull('Website-Release vorbereiten', 'a', 2),
    pull('Pakete', 'dependabot[bot]', 3),
    '',
    '**Full Changelog**: https://github.com/example/site/compare/1...2',
  ].join('\n');
  assert.equal(
    releaseNotes(release.version, [release], [], generated),
    [
      '**2026.12.20.1** · 2 Änderungen',
      '- **[Belege teilen](https://www.stamm-phoenix.de/leitendenbereich/belege).** Du kannst Belege teilen.',
      '### Dazu weitere Verbesserungen und Fehlerbehebungen.',
      [
        '<details>\n<summary>Vollständiges Changelog</summary>',
        `## Was sich geändert hat\n${pull('Belege', 'a', 1)}\n${pull('Pakete', 'dependabot[bot]', 3)}`,
        '**Alle Commits**: https://github.com/example/site/compare/1...2',
        '</details>',
      ].join('\n\n'),
    ].join('\n\n')
  );
});

test('a technical release has highlights but no changes for the newsletter', () => {
  const technical = createPreparedRelease([], [], '2026-12-20', true);
  assert.deepEqual(technical?.entryIds, []);
  assert.ok(technical);
  assert.deepEqual(
    releaseProblems([{ ...technical, highlights: [{ text: 'Der Build läuft schneller.' }] }], []),
    []
  );
  assert.equal(createPreparedRelease([], [], '2026-12-20', false), null);
});

test('the mail combines all live releases, omitting legacy and technical-only changes', () => {
  const highlights = [{ text: 'Neu.' }];
  const releases = [
    { version: '2026.12.14.1', date: '2026-12-14', entryIds: ['archive'] },
    { version: '2026.12.15.1', date: '2026-12-15', entryIds: ['task'], highlights },
    { version: '2026.12.16.1', date: '2026-12-16', entryIds: [], highlights },
    { version: '2026.12.20.1', date: '2026-12-20', entryIds: ['trip'], highlights },
  ];
  assert.deepEqual([...newsletterEntryIds(releases)], ['task', 'trip']);
  assert.deepEqual([...newsletterEntryIds(releases, '2026.12.16.1')], ['task']);
  assert.deepEqual([...newsletterEntryIds(releases, 'none')], []);
});
