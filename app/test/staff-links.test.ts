import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { CHANGELOG } from '../../web/src/lib/changelogEntries';
import { NIKOLAUS_CONTROL_MODULE, NIKOLAUS_MODULES } from '../../web/src/lib/staffModulesNikolaus';
import { STAFF_DEFAULT_QUICK, STAFF_FAVORITE_PATHS } from '../../web/src/lib/staffModules';
import { STAFF_HOME, STAFF_SUBPAGES } from '../../web/src/lib/staffSubpages';
import { STAFF_MODULES } from '../../web/src/lib/staffModuleList';

import { POSTFAECHER } from '../../api/lib/postfach-liste';
import { staffRegistryPath } from '../src/lib/staffPages';

const ROOT = join(import.meta.dir, '..');
const LEGACY_COMPONENTS = '../web/src/components';

/** Components of the start page, the menu and the sidebar with links written into them. */
const NAVIGATION_SOURCES = [
  'StaffDashboard.svelte',
  'StaffGreeting.svelte',
  'StaffModuleSection.svelte',
  'StaffModuleSearch.svelte',
  'StaffCommonTasks.svelte',
  'StaffNav.svelte',
  'StaffNavPanel.svelte',
  'StaffSidebar.svelte',
  'NikolausStaffSection.svelte',
  'NikolausStaffNotice.svelte',
  'changelog/ChangelogNotice.svelte',
  'changelog/ChangelogBadge.svelte',
].map((file) => `${LEGACY_COMPONENTS}/${file}`);
const OWN_SOURCES = [
  'src/routes/leitendenbereich/+page.svelte',
  'src/routes/leitendenbereich/+layout.svelte',
  'src/lib/components/StaffHeader.svelte',
];

/** Paths of the Leitendenbereich written into a component, up to an ID, query or anchor. */
function writtenPaths(file: string): string[] {
  const source = readFileSync(join(ROOT, file), 'utf8');
  return (
    [...source.matchAll(/\/leitendenbereich[^"'`{}?#\s<]*/g)]
      .map((match) => match[0])
      // Comments name the Astro pages a component was taken from
      .filter((path) => !path.endsWith('.astro') && path !== '/leitendenbereich.webmanifest')
  );
}

/** Every page the start page, the menu, the sidebar, favorites and Neuigkeiten link to. */
function linkedPages(): string[] {
  const changelogLinks = CHANGELOG.flatMap((entry) =>
    entry.changes.flatMap((change) => (typeof change === 'string' ? [] : [change.href]))
  );
  return [
    STAFF_HOME.href,
    ...STAFF_MODULES.map((module) => module.href),
    NIKOLAUS_CONTROL_MODULE.href,
    ...NIKOLAUS_MODULES.map((module) => module.href),
    ...STAFF_SUBPAGES.map((page) => page.href),
    ...STAFF_FAVORITE_PATHS,
    ...STAFF_DEFAULT_QUICK,
    ...changelogLinks,
    ...[...NAVIGATION_SOURCES, ...OWN_SOURCES].flatMap(writtenPaths),
  ];
}

test('every link of the start page, the menu and Neuigkeiten leads to a page', () => {
  const pages = linkedPages();
  expect(pages.length).toBeGreaterThan(80);
  const available = new Set(websitePages());
  expect([...new Set(pages)].filter((path) => !available.has(staffRegistryPath(path)))).toEqual([]);
});

/** The pages of the Leitendenbereich on the website, as paths (index pages without `index`). */
function websitePages(): string[] {
  const pages = join(ROOT, '../web/src/pages');
  return readdirSync(join(pages, 'leitendenbereich'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.astro'))
    .map((file) => `/leitendenbereich/${file.replace(/\.astro$/, '')}`.replace(/\/index$/, ''))
    .flatMap((path) =>
      // One page per shared mailbox, as getStaticPaths of email/[postfach].astro
      path.endsWith('/[postfach]')
        ? POSTFAECHER.map((box) => '/leitendenbereich/email/' + box.id)
        : [path]
    );
}
