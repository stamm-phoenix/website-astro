import { PRODUCTION_SITE_URL } from '../../../api/lib/public-site';
import { validHighlights, type Highlight } from '../../../api/lib/newsletter-model';
import { changeText, sortedNewestFirst } from './changelog';
import type { ChangelogEntry } from './changelog';

/** A published website release and the changelog items it contains. */
export interface Release {
  /** Also used verbatim as the Git tag: YYYY.MM.DD.N, where N starts at 1 per day. */
  version: string;
  date: string;
  /** Includes changes omitted from the short summary. */
  entryIds: string[];
  highlights?: Highlight[];
}

/** Deployed releases before the first newsletter have no summary and stay in the archive. */
export function newsletterEntryIds(releases: readonly Release[], cutoff?: string): Set<string> {
  if (cutoff) {
    const index = releases.findIndex((release) => release.version === cutoff);
    releases = releases.slice(0, index + 1);
  }
  return new Set(releases.flatMap((release) => (release.highlights ? release.entryIds : [])));
}

// Last changelog ID published on the unversioned Static Web App.
export function isHistoricEntry(entry: ChangelogEntry): boolean {
  return entry.id <= '2026-12-07-01-dispo-dauer';
}

/** Title of the pull request that adds a release to the manifest (prepare-release.yml). */
const RELEASE_PR_TITLE = 'Website-Release vorbereiten';

const VERSION_PATTERN = /^(\d{4})\.(\d{2})\.(\d{2})\.([1-9]\d*)$/;

/** Accepts an exact release tag and rejects impossible dates and counters with leading zeroes. */
export function validReleaseVersion(version: string): boolean {
  const match = VERSION_PATTERN.exec(version);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yearText, monthText, dayText] = value.split('-');
  if (!yearText || !monthText || !dayText) return false;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function releaseDate(version: string): string {
  return version.slice(0, 10).replaceAll('.', '-');
}

/** Creates the next release from all changelog entries not yet assigned to a release. */
export function createPreparedRelease(
  releases: readonly Release[],
  entries: readonly ChangelogEntry[],
  date: string,
  hasCodeChanges = false
): Release | null {
  if (!isCalendarDate(date)) throw new Error(`Ungültiges Datum: ${date}`);
  const assigned = new Set(releases.flatMap((release) => release.entryIds));
  const entryIds = sortedNewestFirst(entries)
    .filter((entry) => !isHistoricEntry(entry) && !assigned.has(entry.id))
    .map((entry) => entry.id);
  if (!hasCodeChanges && entryIds.length === 0) return null;

  const datePrefix = date.replaceAll('-', '.');
  const latestCounter = releases.reduce((latest, release) => {
    if (!release.version.startsWith(`${datePrefix}.`)) return latest;
    const counter = Number(release.version.slice(datePrefix.length + 1));
    return Number.isInteger(counter) ? Math.max(latest, counter) : latest;
  }, 0);
  return { version: `${datePrefix}.${latestCounter + 1}`, date, entryIds };
}

/** Checks the release index before either the web build or a release-note workflow consumes it. */
export function releaseProblems(
  releases: readonly Release[],
  entries: readonly ChangelogEntry[]
): string[] {
  const problems: string[] = [];
  const entryIds = new Set(entries.map((entry) => entry.id));
  const seenVersions = new Set<string>();
  const seenEntries = new Set<string>();
  let previousVersion: string | null = null;

  for (const release of releases) {
    if (!release.entryIds.length && !release.highlights)
      problems.push(`${release.version}: keine Änderungen`);
    if (release.highlights !== undefined) {
      const links = new Set(
        entries
          .filter((entry) => release.entryIds.includes(entry.id))
          .flatMap((entry) =>
            entry.changes.flatMap((change) => (typeof change === 'string' ? [] : [change.href]))
          )
      );
      if (
        !validHighlights(release.highlights) ||
        release.highlights.some((item) => item.href && !links.has(item.href))
      )
        problems.push(`${release.version}: ungültige Highlights`);
    }
    if (!validReleaseVersion(release.version))
      problems.push(`${release.version}: ungültige Version`);
    if (!isCalendarDate(release.date)) problems.push(`${release.version}: ungültiges Datum`);
    if (validReleaseVersion(release.version) && release.date !== releaseDate(release.version)) {
      problems.push(`${release.version}: Datum passt nicht zur Version`);
    }
    if (seenVersions.has(release.version))
      problems.push(`${release.version}: Version mehrfach vergeben`);
    if (
      validReleaseVersion(release.version) &&
      release.version !== previousVersion &&
      previousVersion &&
      release.version.localeCompare(previousVersion, undefined, { numeric: true }) <= 0
    ) {
      problems.push(`${release.version}: Versionen sind nicht aufsteigend sortiert`);
    }
    if (validReleaseVersion(release.version)) previousVersion = release.version;
    seenVersions.add(release.version);
    for (const id of release.entryIds) {
      if (!entryIds.has(id)) problems.push(`${release.version}: Neuigkeit ${id} fehlt`);
      if (seenEntries.has(id)) {
        problems.push(`${release.date}: Neuigkeit ${id} ist mehreren Releases zugeordnet`);
      }
      seenEntries.add(id);
    }
  }
  return problems;
}

const PULL_REQUEST_LINE = /^\* .+ by @(\S+) in https:\/\/\S+\/pull\/\d+$/;

/** Highlights first, GitHub's generated list of pull requests folded below. */
function highlightNotes(version: string, highlights: Highlight[], generated: string): string {
  const lines = generated
    .trim()
    .split('\n')
    .filter((line) => !line.startsWith(`* ${RELEASE_PR_TITLE} by @`));
  const authors = lines.flatMap((line) => PULL_REQUEST_LINE.exec(line)?.[1] ?? []);
  const people = new Set(authors.filter((login) => !login.endsWith('[bot]'))).size;
  const count = `${authors.length} ${authors.length === 1 ? 'Änderung' : 'Änderungen'}`;
  const header = [
    `**${version}**`,
    ...(authors.length ? [people > 1 ? `${count} von ${people} Personen` : count] : []),
  ].join(' · ');
  const bullets = highlights.map(({ title, text, href }) => {
    const link = (label: string): string =>
      href ? `[${label}](${PRODUCTION_SITE_URL}${href})` : label;
    return title ? `- **${link(title)}.** ${text}` : `- ${link(text)}`;
  });
  const changelog = lines
    .join('\n')
    .replace("## What's Changed", '## Was sich geändert hat')
    .replace('**Full Changelog**', '**Alle Commits**');
  return [
    header,
    bullets.join('\n'),
    ...(authors.length > highlights.length
      ? ['### Dazu weitere Verbesserungen und Fehlerbehebungen.']
      : []),
    `<details>\n<summary>Vollständiges Changelog</summary>\n\n${changelog}\n\n</details>`,
  ].join('\n\n');
}

/** Markdown body for a GitHub Release; older releases preserve their original notes. */
export function releaseNotes(
  tag: string,
  releases: readonly Release[],
  entries: readonly ChangelogEntry[],
  /** Body of GitHub's „generate release notes“ for the same range. */
  generated = ''
): string {
  if (!validReleaseVersion(tag)) throw new Error(`Ungültiger Release-Tag: ${tag}`);
  const release = releases.find((item) => item.version === tag);
  if (!release) throw new Error(`Release ${tag} fehlt in web/src/lib/releases.json`);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const selected = release.entryIds.map((id) => {
    const entry = byId.get(id);
    if (!entry) throw new Error(`Neuigkeit ${id} für ${tag} fehlt`);
    return entry;
  });
  if (release.highlights) {
    if (!validHighlights(release.highlights)) throw new Error('Ungültige Highlights');
    return highlightNotes(tag, release.highlights, generated);
  }
  const date = new Intl.DateTimeFormat('de-DE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${release.date}T12:00:00Z`));
  const body = sortedNewestFirst(selected)
    .map(
      (entry) =>
        `### ${entry.title}\n\n${entry.changes.map((change) => `- ${changeText(change)}`).join('\n')}`
    )
    .join('\n\n');
  return `# Website ${release.version}\n\n## ${date}\n\n${body}`;
}
