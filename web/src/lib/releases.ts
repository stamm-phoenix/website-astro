import { changeText, sortedNewestFirst } from './changelog';
import type { ChangelogEntry } from './changelog';

/** A published website release and the changelog items it contains. */
export interface Release {
  /** Also used verbatim as the Git tag: YYYY.MM.DD.N, where N starts at 1 per day. */
  version: string;
  date: string;
  /** Stable IDs keep unread tracking independent of release grouping. */
  entryIds: string[];
}

// Last changelog ID published on the unversioned Static Web App.
export function isHistoricEntry(entry: ChangelogEntry): boolean {
  return entry.id <= '2026-12-07-01-dispo-dauer';
}

export interface ReleaseGroup {
  historic?: boolean;
  version: string | null;
  date: string | null;
  entries: ChangelogEntry[];
}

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
  date: string
): Release | null {
  if (!isCalendarDate(date)) throw new Error(`Ungültiges Datum: ${date}`);
  const assigned = new Set(releases.flatMap((release) => release.entryIds));
  const entryIds = sortedNewestFirst(entries)
    .filter((entry) => !isHistoricEntry(entry) && !assigned.has(entry.id))
    .map((entry) => entry.id);
  if (entryIds.length === 0) return null;

  const datePrefix = date.replaceAll('-', '.');
  const latestCounter = releases.reduce((latest, release) => {
    if (!release.version.startsWith(`${datePrefix}.`)) return latest;
    const counter = Number(release.version.slice(datePrefix.length + 1));
    return Number.isInteger(counter) ? Math.max(latest, counter) : latest;
  }, 0);
  return { version: `${datePrefix}.${latestCounter + 1}`, date, entryIds };
}

/** Groups entries without changing their IDs or the order used by unread tracking. */
export function groupChangelogByRelease(
  entries: readonly ChangelogEntry[],
  releases: readonly Release[]
): ReleaseGroup[] {
  const assigned = new Set<string>();
  const groups: ReleaseGroup[] = [...releases].reverse().map((release) => {
    const ids = new Set(release.entryIds);
    for (const id of ids) assigned.add(id);
    return {
      version: release.version,
      date: release.date,
      entries: sortedNewestFirst(entries).filter((entry) => ids.has(entry.id)),
    };
  });
  const unassigned = sortedNewestFirst(entries).filter(
    (entry) => !isHistoricEntry(entry) && !assigned.has(entry.id)
  );
  if (unassigned.length > 0) groups.unshift({ version: null, date: null, entries: unassigned });
  const historic = sortedNewestFirst(entries).filter(
    (entry) => isHistoricEntry(entry) && !assigned.has(entry.id)
  );
  if (historic.length)
    groups.push({ version: null, date: null, historic: true, entries: historic });
  return groups.filter((group) => group.entries.length > 0);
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

/** Markdown body for a GitHub Release; uses the same IDs and text rendered by Neuigkeiten. */
export function releaseNotes(
  tag: string,
  releases: readonly Release[],
  entries: readonly ChangelogEntry[]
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
