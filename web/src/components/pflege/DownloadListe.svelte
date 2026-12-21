<script lang="ts">
  import { formatDay } from '../../lib/format';
  import ActionButton from '../ui/ActionButton.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import { confirmAction } from '../../lib/confirm';
  import { downloadsPflege } from '../../lib/pflegeStore.svelte';
  import { formatFileSize, getDownloadPreviewUrl } from '../../lib/downloadsStore.svelte';
  import type { StaffDownload } from '../../lib/types/staff';
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));
  interface Props {
    busy: boolean;
    startRename: (file: StaffDownload) => void;
    remove: (file: StaffDownload) => Promise<void>;
  }
  let { busy, startRename, remove }: Props = $props();
  const store = downloadsPflege.state;
  const files = $derived(
    (store.data ?? []).toSorted((a, b) => b.lastModifiedAt.localeCompare(a.lastModifiedAt))
  );

  const visible = $derived(files.filter((file) => passt(`${file.fileName} ${file.category}`)));
</script>

{#if files.length || suche}
  <Listensuche
    label="Downloads suchen"
    placeholder="Dateiname oder Kategorie"
    bind:suche
    count={visible.length}
  />
{/if}
<LoadState
  data={store.data}
  loading={store.loading}
  error={store.error}
  loadingText="Downloads werden geladen …"
  onretry={() => void downloadsPflege.load({ force: true })}
  isEmpty={() => files.length === 0}
>
  {#snippet skeleton()}
    <div class="space-y-2">
      {#each [1, 2, 3] as n (n)}
        <div class="skeleton-element h-16 rounded-[var(--radius-lg)]"></div>
      {/each}
    </div>
  {/snippet}
  {#snippet empty()}
    <p class="border-t border-neutral-200 py-4 text-sm text-neutral-700">
      Noch keine Downloads vorhanden.
    </p>
  {/snippet}
  <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
    {#each visible as file (file.id)}
      <li class="flex flex-wrap items-center gap-3 py-3">
        {#if file.hasPreview}
          <img
            src={getDownloadPreviewUrl(file.id, 'small')}
            alt=""
            aria-hidden="true"
            width="48"
            height="48"
            class="size-12 shrink-0 rounded-sm border border-neutral-200 object-cover object-top"
          />
        {:else}
          <span
            aria-hidden="true"
            class="w-12 shrink-0 text-center text-xs font-semibold text-neutral-700"
          >
            {file.fileName.split('.').pop()}
          </span>
        {/if}
        <span class="min-w-0 flex-1 basis-48">
          <span class="block font-semibold break-words text-brand-900">{file.fileName}</span>
          <span class="block text-sm text-neutral-700 [overflow-wrap:anywhere]">
            {file.category} · {formatFileSize(file.size)} · {formatDay(file.lastModifiedAt)} · {file.lastModifiedBy}
          </span>
        </span>
        <span class="grid grid-cols-2 gap-2 max-sm:w-full">
          <ActionButton variant="secondary" type="button" onclick={() => startRename(file)}>
            Bearbeiten<span class="sr-only"> ({file.fileName})</span>
          </ActionButton>
          <ActionButton
            variant="danger"
            type="button"
            disabled={busy}
            onclick={async () => {
              if (
                await confirmAction({
                  title: `„${file.fileName}“ löschen?`,
                  message: 'Die Datei verschwindet auch von der Website.',
                })
              )
                await remove(file);
            }}
          >
            Löschen<span class="sr-only"> ({file.fileName})</span>
          </ActionButton>
        </span>
      </li>
    {/each}
  </ul>
</LoadState>
