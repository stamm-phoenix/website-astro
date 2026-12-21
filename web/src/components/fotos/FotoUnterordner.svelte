<script lang="ts">
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import type { FotoFolder } from '../../../../api/lib/fotos-model';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));

  interface Props {
    folders: FotoFolder[];
    onnavigate: (path: string) => void;
  }
  let { folders, onnavigate }: Props = $props();
  const visible = $derived(folders.filter((f) => passt(f.name)));
</script>

<section aria-labelledby="foto-ordner-heading">
  <h2 id="foto-ordner-heading" class="mb-2 font-sans text-base font-semibold text-brand-900">
    Ordner
  </h2>
  {#if folders.length > 4 || suche}
    <div class="mb-3">
      <Listensuche label="Unterordner suchen" bind:suche count={visible.length} />
    </div>
  {/if}
  <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {#each visible as folder (folder.path)}
      <li>
        <button
          type="button"
          class="surface flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:border-[var(--color-brand-500)]"
          onclick={() => onnavigate(folder.path)}
        >
          <svg
            aria-hidden="true"
            class="size-6 shrink-0 text-brand-700"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
          </svg>
          <span class="min-w-0 flex-1">
            <span class="block wrap-anywhere font-semibold text-brand-900">{folder.name}</span>
            {#if folder.childCount !== null}
              <span class="block text-xs text-neutral-700">
                {folder.childCount === 1 ? '1 Eintrag' : `${folder.childCount} Einträge`}
              </span>
            {/if}
          </span>
        </button>
      </li>
    {/each}
  </ul>
</section>
