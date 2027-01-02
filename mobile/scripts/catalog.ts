import { STAFF_DEFAULT_QUICK, STAFF_FAVORITE_PATHS } from '../../web/src/lib/staffModules';
import { ALTE_POSTFACH_PFADE, POSTFACH_PATH } from '../../web/src/lib/postfaecher';
import { PREVIEW_DOMAIN, previewNumber } from '../../api/lib/preview-config';
import { STAFF_MODULE_SECTIONS } from '../../web/src/lib/staffSections';
import { NIKOLAUS_CONTROL_MODULE, NIKOLAUS_MODULES } from '../../web/src/lib/staffModulesNikolaus';

const sections = [
  ...STAFF_MODULE_SECTIONS,
  { id: 'nikolaus', title: 'Nikolausdienst', modules: [NIKOLAUS_CONTROL_MODULE, ...NIKOLAUS_MODULES] },
];
const groups = sections.map(({ id, title, modules }) => ({
  id,
  title,
  modules: modules.map(({ href, title, heading, description, keywords, roles }) => ({
    href,
    title: heading ?? title,
    description,
    keywords: keywords?.filter((keyword) => !keyword.includes('@')),
    roles: roles ?? [],
    seasonal: NIKOLAUS_MODULES.some((module) => module.href === href),
    icon: '',
  })),
}));

// NitroUI resolves tsconfig for each source directory. Use the same search and
// planner without requiring an Astro installation or importing server code.
const generated = new URL('../src/modules/generated/', import.meta.url);
// PR artifacts must never fall back to the production API when a preview is offline.
const pr = Bun.env.PHOENIX_PREVIEW_PR;
const host = pr === undefined ? 'www.stamm-phoenix.de' : `stamm-phoenix-pr-${pr}.${PREVIEW_DOMAIN}`;
if (pr !== undefined && previewNumber(host) !== pr) throw new Error('Invalid preview number');
await Bun.write(new URL('server.json', generated), JSON.stringify({ origin: 'https://' + host, pr: pr ?? '' }));
await Bun.write(new URL('links.json', generated), JSON.stringify(groups));
// Keep the tab choices, labels and vector paths in sync with StaffNav.
const entries = sections.flatMap(({ modules }) => modules).filter(({ href }) => STAFF_FAVORITE_PATHS.includes(href));
await Bun.write(new URL('favorites.json', generated), JSON.stringify({
  defaults: STAFF_DEFAULT_QUICK,
  paths: STAFF_FAVORITE_PATHS,
  legacyMailboxes: ALTE_POSTFACH_PFADE,
  mailbox: POSTFACH_PATH,
  labels: entries.map(({ href, title, shortcut, wrap }) => [href, (shortcut ?? wrap ?? title).replaceAll('|', '')]),
}));
const imports: string[] = [];
const icons: string[] = [];
for (const [index, { href, icon }] of entries.entries()) {
  const name = 'icon' + index;
  const file = name + '.svg';
  await Bun.write(new URL(file, generated),
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <path d="${icon}" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`);
  imports.push(`import ${name} from './${file}';`);
  icons.push(`  '${href}': ${name},`);
}
await Bun.write(new URL('tabIcons.ts', generated), [
  ...imports, 'const icons: Record<string, typeof icon0> = {', ...icons, '};', 'export default icons;',
].join('\n'));

for (const name of ['staffSearch', 'staffModuleTypes', 'listenFilter', 'staffCommonTasks']) {
  await Bun.write(new URL(name + '.ts', generated), Bun.file(`../web/src/lib/${name}.ts`));
}

// Bundle only the shared client logic. Server dependencies remain type-only
// declarations (contracts.json), so no credentials or Node runtime ship.
const shared = ['fahrtenPlan', 'campflowFields', 'eigenbeleg', 'belege', 'kostenstellen', 'essensplanungSteuerung',
  'essensplanungPackliste', 'sammelbestellung', 'sammelKatalog',
  'namiAbgleich', 'personen', 'personenVorschlaege', 'campflowGroups', 'abrechnungRechnung', 'kjrZuschuss', 'abrechnungList',
  'kurzbeschreibung', 'essensplanungStartseite', 'kjrFristen', 'aktionArt', 'beitraege', 'campflowBelege', 'helpContacts'];
await Bun.build({
  entrypoints: shared.map((name) => `../web/src/lib/${name}.ts`),
  target: 'browser',
  splitting: true,
  naming: { entry: '[name].[ext]' },
  outdir: new URL('web/src/lib/', generated).pathname,
});
