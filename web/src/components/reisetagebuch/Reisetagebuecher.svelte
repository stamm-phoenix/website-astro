<script lang="ts">
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import { onMount, tick } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import TagebuchDialog from './TagebuchDialog.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { reiseTagebuecher } from '../../lib/reisetagebuchStore.svelte';
  import { umfangText, zeitraumText } from '../../lib/reisetagebuch';
  import { REISE_ROLLE_NAMEN, reiseFotoUrl } from '../../../../api/lib/reisetagebuch-model';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));

  const store = reiseTagebuecher.state;
  const sichtbar = $derived(
    (store.data ?? []).filter((t) => passt(`${t.titel} ${zeitraumText(t.von, t.bis)}`))
  );
  let neu = $state(false);
  let message = $state<string | null>(null);

  onMount(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('geloescht')) {
      message = 'Reisetagebuch gelöscht.';
      url.searchParams.delete('geloescht');
      history.replaceState(history.state, '', url);
    }
    void reiseTagebuecher.load({ maxAge: 30_000 });
  });

  async function oeffne(id: number): Promise<void> {
    // Close first, so the guard against leaving with unsaved input is gone
    neu = false;
    reiseTagebuecher.invalidate();
    await tick();
    window.location.href = `/leitendenbereich/reisetagebuch/tagebuch?id=${id}`;
  }
</script>

<div class="space-y-6">
  <div class="flex flex-wrap items-center justify-end gap-3">
    <ActionButton variant="primary" class="w-full sm:w-auto" onclick={() => (neu = true)}>
      Neues Reisetagebuch
    </ActionButton>
  </div>

  <StatusNotice {message} />

  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Reisetagebücher werden geladen …"
    onretry={() => void reiseTagebuecher.load({ force: true })}
    isEmpty={(liste) => liste.length === 0}
  >
    {#snippet empty()}
      <p class="surface-muted rounded-lg p-6 text-neutral-800">
        Du hast noch kein Reisetagebuch. Leg eins an oder lass dich zu einem einladen.
      </p>
    {/snippet}
    {#snippet children(liste)}
      {#if liste.length > 3 || suche}
        <Listensuche
          label="Reisetagebuch suchen"
          placeholder="Titel oder Jahr"
          bind:suche
          count={sichtbar.length}
        />
      {/if}
      <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Deine Reisetagebücher">
        {#each sichtbar as tagebuch (tagebuch.id)}
          <li>
            <a
              href={`/leitendenbereich/reisetagebuch/tagebuch?id=${tagebuch.id}`}
              class="card group block h-full overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <div class="surface-muted h-32 sm:aspect-[3/2] sm:h-auto">
                {#if tagebuch.titelFoto}
                  <img
                    src={reiseFotoUrl(tagebuch.id, tagebuch.titelFoto, 'klein')}
                    alt=""
                    aria-hidden="true"
                    width="640"
                    height="427"
                    loading="lazy"
                    class="h-full w-full object-cover"
                  />
                {:else}
                  <div
                    class="flex h-full items-center justify-center text-neutral-600"
                    aria-hidden="true"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="40"
                      height="40"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    >
                      <path
                        d="M4 5h11l5 5v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 14l3-3 3 3 2-2 3 3"
                      />
                    </svg>
                  </div>
                {/if}
              </div>
              <div class="space-y-1 p-4">
                <h2
                  class="wrap-anywhere font-serif text-lg font-semibold text-brand-900 [overflow-wrap:anywhere] group-hover:underline"
                >
                  {tagebuch.titel}
                </h2>
                <p class="text-sm text-neutral-700">
                  {zeitraumText(tagebuch.von, tagebuch.bis) || 'Noch keine Beiträge'}
                </p>
                <p class="flex flex-wrap items-center gap-2 text-sm text-neutral-700">
                  <StatusLabel label={REISE_ROLLE_NAMEN[tagebuch.rolle]} />
                  {#if tagebuch.beitraege > 0}
                    <span>{umfangText(tagebuch.beitraege, tagebuch.fotos)}</span>
                  {/if}
                </p>
              </div>
            </a>
          </li>
        {/each}
      </ul>
    {/snippet}
  </LoadState>
</div>

<TagebuchDialog
  open={neu}
  tagebuch={null}
  onclose={() => (neu = false)}
  onsaved={(id) => void oeffne(id)}
/>
