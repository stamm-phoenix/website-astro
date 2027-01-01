import { STAFF_MODULE_SECTIONS } from '../../web/src/lib/staffSections';
import { NIKOLAUS_CONTROL_MODULE } from '../../web/src/lib/staffModulesNikolaus';

// Only the build sees the full registry, including mailbox addresses and team roles.
// Seasonal links need live availability, so leave those to the signed-in overview.
const groups = [
  ...STAFF_MODULE_SECTIONS,
  { id: 'nikolaus', title: 'Nikolausdienst', modules: [NIKOLAUS_CONTROL_MODULE] },
].map(({ id, title, modules }) => ({
  id,
  title,
  modules: modules
    .filter((module) => !module.roles?.length && /^\/leitendenbereich(?:\/[a-z0-9-]+)+$/.test(module.href))
    .map(({ href, title, heading, description, keywords }) => ({
      href,
      title: heading ?? title,
      description,
      keywords,
      icon: '',
    })),
}));

// NitroUI resolves tsconfig for every source directory. Keep the shared search
// under the mobile config so native builds need no Astro installation.
const generated = new URL('../src/modules/generated/', import.meta.url);
await Bun.write(new URL('links.json', generated), JSON.stringify(groups));
for (const name of ['staffSearch.ts', 'staffModuleTypes.ts', 'listenFilter.ts']) {
  const source = new URL(`../../web/src/lib/${name}`, import.meta.url);
  await Bun.write(new URL(name, generated), Bun.file(source));
}
