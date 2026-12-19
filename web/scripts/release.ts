#!/usr/bin/env bun
import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  createPreparedRelease,
  isHistoricEntry,
  releaseNotes,
  releaseProblems,
} from '../src/lib/releases';
import type { Release } from '../src/lib/releases';
import type { ChangelogEntry } from '../src/lib/changelog';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const webDir = dirname(scriptDir);
const entriesDir = join(webDir, 'src/lib/changelog/entries');
const indexPath = join(webDir, 'src/lib/releases.json');

async function loadEntries(): Promise<ChangelogEntry[]> {
  const files = (await readdir(entriesDir)).filter((file) => file.endsWith('.ts')).sort();
  const entries = await Promise.all(
    files.map(async (file) => {
      const module = await import(join(entriesDir, file));
      return module.default as ChangelogEntry;
    })
  );
  return entries;
}

async function loadReleases(): Promise<Release[]> {
  return JSON.parse(await readFile(indexPath, 'utf8')) as Release[];
}

function berlinDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function fail(message: string): never {
  console.error(message);
  process.exitCode = 1;
  throw new Error(message);
}

async function main(args: string[]): Promise<void> {
  const [command, ...options] = args;
  const releases = await loadReleases();
  const entries = (await loadEntries()).filter((entry) => !isHistoricEntry(entry));
  const problems = releaseProblems(releases, entries);
  if (problems.length) fail(problems.join('\n'));

  if (command === 'prepare') {
    const dateIndex = options.indexOf('--date');
    const date = dateIndex >= 0 ? options[dateIndex + 1] : berlinDate();
    if (!date) fail('Verwendung: bun scripts/release.ts prepare [--date YYYY-MM-DD]');
    // A manually prepared manifest may have merged without a tag. Rebuild that
    // pending release against the last published version, including later changes.
    const publishedIndex = options.indexOf('--published');
    if (publishedIndex >= 0) {
      const published = releases.findIndex((item) => item.version === options[publishedIndex + 1]);
      if (published < 0) fail('Veröffentlichtes Release fehlt im Index.');
      releases.splice(published + 1);
    }
    const previous = releases.at(-1)?.version;
    const paths = [
      '--',
      '..',
      ':(exclude)src/lib/changelog/entries',
      ':(exclude)src/lib/releases.json',
    ];
    const changed =
      previous &&
      execFileSync('git', ['diff', '--name-only', `refs/tags/${previous}`, 'HEAD', ...paths], {
        cwd: webDir,
        encoding: 'utf8',
      }).trim();
    const technical = changed
      ? execFileSync('git', ['log', '--format=%s', `refs/tags/${previous}..HEAD`, ...paths], {
          cwd: webDir,
          encoding: 'utf8',
        })
          .trim()
          .split('\n')
          .filter(Boolean)
      : [];
    const release = createPreparedRelease(releases, entries, date, technical.length > 0);
    if (!release) {
      console.log('Keine Änderungen seit dem letzten Release.');
      return;
    }
    const included = new Set(releases.flatMap((item) => item.entryIds));
    const pending = entries.filter((entry) => !included.has(entry.id)).map((entry) => entry.id);
    if (
      pending.length !== release.entryIds.length ||
      pending.some((id) => !release.entryIds.includes(id))
    ) {
      fail('Nicht alle neuen Neuigkeiten wurden dem vorbereiteten Release zugeordnet.');
    }
    // The web checks run without the Azure SDK. Load it only in the preparation job.
    const {
      summarize,
    }: {
      summarize: (
        changes: ChangelogEntry[],
        technical: string[]
      ) => Promise<NonNullable<Release['highlights']>>;
    } = await import(new URL('../../api/lib/newsletter-highlights.ts', import.meta.url).href);
    release.highlights = await summarize(
      entries.filter((entry) => release.entryIds.includes(entry.id)),
      technical
    );
    if (options.includes('--automatic')) release.automatic = true;
    const invalid = releaseProblems([...releases, release], entries);
    if (invalid.length) fail(invalid.join('\n'));
    await writeFile(indexPath, `${JSON.stringify([...releases, release], null, 2)}\n`);
    console.log(`Release ${release.version} vorbereitet (${release.entryIds.length} Neuigkeiten).`);
    return;
  }

  if (command === 'notes') {
    const tagIndex = options.indexOf('--tag');
    const tag = tagIndex >= 0 ? options[tagIndex + 1] : undefined;
    if (!tag) fail('Verwendung: bun scripts/release.ts notes --tag YYYY.MM.DD.N');
    const latest = releases.at(-1)?.version;
    if (tag !== latest)
      fail(`Tag ${tag} ist nicht die neueste vorbereitete Website-Version (${latest ?? 'keine'}).`);
    const release = releases.find((item) => item.version === tag);
    if (!release) fail(`Release ${tag} fehlt im Index.`);
    const assigned = new Set(releases.flatMap((item) => item.entryIds));
    const pending = entries.filter((entry) => !assigned.has(entry.id));
    if (pending.length)
      fail(`Nicht alle Neuigkeiten sind vorbereitet: ${pending.map(({ id }) => id).join(', ')}`);
    console.log(releaseNotes(tag, releases, entries));
    return;
  }

  fail('Verwendung: bun scripts/release.ts prepare [--date YYYY-MM-DD] | notes --tag YYYY.MM.DD.N');
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (process.exitCode !== 1) console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
