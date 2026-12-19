import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staffPage } from '../src/lib/staffModules';
import { changelogProblems, duplicateNumbers } from '../src/lib/changelog';
import type { ChangelogEntry } from '../src/lib/changelog';
import { loadChangelog, loadChangelogFiles } from './changelogFiles';

const CHANGELOG = await loadChangelog();

function entry(id: string): ChangelogEntry {
  return { id, date: id.slice(0, 10), title: id, changes: ['Etwas ist neu.'] };
}

/** Today in Berlin as `YYYY-MM-DD`. */
function berlinToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
}

test('the written changelog has valid, unique IDs, newest first, no empty text and no future date', () => {
  assert.deepEqual(changelogProblems(CHANGELOG, berlinToday()), []);
});

test('every entry file is named after the ID of its entry', async () => {
  const files = await loadChangelogFiles();
  assert.ok(files.length > 0);
  assert.deepEqual(
    files.filter(({ file, entry }) => file !== `${entry.id}.ts`).map(({ file }) => file),
    []
  );
});

test('a day number is used by one entry only', () => {
  assert.deepEqual(duplicateNumbers(CHANGELOG), []);
});

test('two entries with the same day number are reported, whatever their slug', () => {
  assert.deepEqual(duplicateNumbers([entry('2026-10-20-01-a'), entry('2026-10-20-01-b')]), [
    '2026-10-20-01: mehrfach vergeben (2026-10-20-01-a, 2026-10-20-01-b)',
  ]);
  assert.deepEqual(duplicateNumbers([entry('2026-10-20-01-a'), entry('2026-10-20-02-a')]), []);
});

test('several entries of one day are ordered by their number', () => {
  const sameDay = [entry('2026-10-20-02-b'), entry('2026-10-20-01-a')];
  assert.deepEqual(changelogProblems(sameDay), []);
  assert.deepEqual(changelogProblems([...sameDay].reverse()), [
    '2026-10-20-02-b: nicht absteigend sortiert',
  ]);
});

test('an entry dated after today is reported', () => {
  assert.deepEqual(changelogProblems([entry('2026-10-21-01-a')], '2026-10-20'), [
    '2026-10-21-01-a: Datum liegt nach heute',
  ]);
});

test('an entry that is not newer than the one before it is reported', () => {
  const problems = changelogProblems([entry('2026-10-18-01-a'), entry('2026-10-19-01-b')]);
  assert.deepEqual(problems, ['2026-10-19-01-b: nicht absteigend sortiert']);
});

test('every link of the changelog leads to a registered page of the Leitendenbereich', () => {
  const hrefs = CHANGELOG.flatMap((e) =>
    e.changes.flatMap((change) => (typeof change === 'string' ? [] : [change.href]))
  );
  assert.ok(hrefs.length > 0);
  const redirects: Record<string, string> = {
    '/leitendenbereich/neuigkeiten': '/leitendenbereich',
  };
  for (const href of hrefs) assert.doesNotThrow(() => staffPage(redirects[href] ?? href), href);
});
