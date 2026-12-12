import path from 'node:path';

// Both Astro and SvelteKit use this hook, with different Vite type versions.
interface ChangelogPlugin {
  name: string;
  enforce: 'pre';
  load(id: string): string | null;
}

/**
 * Answers `changelog/entries/<id>.ts?id` with the ID alone, which is the name of the file (checked
 * by `test/changelog.test.ts`). `src/lib/changelogIds.ts` collects them with `import.meta.glob`, so
 * the menu can count unread entries without loading the texts of all entries.
 */
export default function changelogIds(): ChangelogPlugin {
  return {
    name: 'changelog-ids',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'id' || !/[\\/]changelog[\\/]entries[\\/][^\\/]+\.ts$/.test(file)) return null;
      return `export default ${JSON.stringify(path.basename(file, '.ts'))};`;
    },
  };
}
