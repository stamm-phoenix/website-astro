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

await Bun.write(new URL('../src/modules/links.json', import.meta.url), JSON.stringify(groups));
