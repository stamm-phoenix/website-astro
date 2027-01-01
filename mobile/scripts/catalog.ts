import { PREVIEW_DOMAIN, previewNumber } from '../../api/lib/preview-config';
import { STAFF_MODULE_SECTIONS } from '../../web/src/lib/staffSections';
import { NIKOLAUS_CONTROL_MODULE, NIKOLAUS_MODULES } from '../../web/src/lib/staffModulesNikolaus';

const groups = [
  ...STAFF_MODULE_SECTIONS,
  { id: 'nikolaus', title: 'Nikolausdienst', modules: [NIKOLAUS_CONTROL_MODULE, ...NIKOLAUS_MODULES] },
].map(({ id, title, modules }) => ({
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
for (const name of ['staffSearch', 'staffModuleTypes', 'listenFilter']) {
  await Bun.write(new URL(name + '.ts', generated), Bun.file(`../web/src/lib/${name}.ts`));
}

// Bundle only the shared client logic. Server dependencies remain type-only
// declarations (contracts.json), so no credentials or Node runtime ship.
const shared = ['fahrtenPlan', 'campflowFields', 'eigenbeleg', 'belege', 'kostenstellen', 'essensplanungSteuerung',
  'essensplanungPackliste', 'sammelbestellung', 'sammelKatalog'];
await Bun.build({
  entrypoints: shared.map((name) => `../web/src/lib/${name}.ts`),
  target: 'browser',
  splitting: true,
  naming: { entry: '[name].[ext]' },
  outdir: new URL('web/src/lib/', generated).pathname,
});
