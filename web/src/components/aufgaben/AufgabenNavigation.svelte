<script lang="ts">
  import { aufgabenStore } from '../../lib/aufgabenStore.svelte';
  import { pendingTask } from '../../lib/aufgabenView';
  /** The page the links stand on; it does not link to itself. */
  let { area = 'aufgaben' }: { area?: string } = $props();
  const items = $derived(
    [
      {
        path: 'vorschlaege',
        value: 'vorschlag',
        label: 'Vorschläge',
        singular: 'Vorschlag',
        count: aufgabenStore.data?.tasks.filter(pendingTask).length ?? 0,
      },
      {
        path: 'projekte',
        value: 'projekte',
        label: 'Projekte',
        singular: 'Projekt',
        count: aufgabenStore.data?.projects.length ?? 0,
      },
      {
        path: 'vorlagen',
        value: 'vorlagen',
        label: 'Vorlagen',
        singular: 'Vorlage',
        count: aufgabenStore.data?.templates.length ?? 0,
      },
    ].filter((item) => item.value !== area)
  );
</script>

<nav
  aria-label="Planung und Verwaltung"
  class="mt-8 flex flex-wrap gap-x-6 border-t border-neutral-200 pt-3"
>
  {#each items as item (item.value)}
    <a
      href="/leitendenbereich/aufgaben/{item.path}"
      class="text-link inline-flex min-h-11 items-center font-semibold"
    >
      {item.label}<span aria-hidden="true" class="ml-1 font-normal text-neutral-700">
        ({item.count})
      </span>
      <span class="sr-only">, {item.count} {item.count === 1 ? item.singular : item.label}.</span>
    </a>
  {/each}
</nav>
