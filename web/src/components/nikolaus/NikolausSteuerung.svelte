<script lang="ts">
  import { onMount } from 'svelte';
  import LoadState from '../ui/LoadState.svelte';
  import ReloadButton from '../pflege/ReloadButton.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { nikolausSteuerung } from '../../lib/pflegeStore.svelte';
  import { formatDay } from '../../lib/nikolausSteuerungForm';
  import NikolausSettingsForm from './NikolausSettingsForm.svelte';
  import NikolausCleanup from './NikolausCleanup.svelte';
  import NikolausAuditLog from './NikolausAuditLog.svelte';
  const sections = [
    ['days-heading', 'Besuchstage'],
    ['booking-heading', 'Anmeldung'],
    ['area-heading', 'Einsatzgebiet'],
    ['cleanup-heading', 'Daten löschen'],
    ['log-heading', 'Protokoll'],
  ];
  const store = nikolausSteuerung.state;
  const data = $derived(store.data);
  let message = $state<string | null>(null);
  let messageKind = $state<'success' | 'error'>('success');
  function onnotice(text: string | null, kind: 'success' | 'error'): void {
    message = text;
    messageKind = kind;
  }
  onMount(() => {
    nikolausSteuerung.load();
  });
</script>

<div class="space-y-6 [&_h2]:scroll-mt-24 md:[&_h2]:scroll-mt-44">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <StatusNotice {message} kind={messageKind} class="min-w-0 flex-1" popup />
    <ReloadButton resource={nikolausSteuerung} />
  </div>

  <LoadState
    {data}
    loading={store.loading}
    error={store.error}
    loadingText="Einstellungen werden geladen …"
    onretry={() => void nikolausSteuerung.load({ force: true })}
  >
    {#snippet skeleton()}
      <div class="space-y-4">
        <div class="skeleton-element h-40 rounded-[var(--radius-lg)]"></div>
        <div class="skeleton-element h-64 rounded-[var(--radius-lg)]"></div>
      </div>
    {/snippet}
    {#snippet children(data)}
      {#if data.cleanup.due}
        <section class="surface border-l-4! border-l-danger! p-5" aria-labelledby="due-heading">
          <h2 id="due-heading" class="text-lg font-semibold text-danger">Löschfrist erreicht</h2>
          <p class="mt-1 text-sm text-neutral-800">
            Der letzte Besuch war am {formatDay(data.cleanup.lastVisit)}. Laut Datenschutzerklärung
            müssen die Daten seit dem {formatDay(data.cleanup.deleteBy)} gelöscht sein.
            <a class="font-semibold text-link underline" href="#cleanup-heading">Zum Löschen</a>
          </p>
        </section>
      {/if}

      <nav aria-label="Zu den Einstellungen" class="flex flex-wrap gap-x-5 text-sm font-semibold">
        {#each sections as [target, label] (target)}
          <a class="text-link inline-flex min-h-11 items-center" href="#{target}">{label}</a>
        {/each}
      </nav>
      <NikolausSettingsForm {data} {onnotice} />
      <NikolausCleanup {data} {onnotice} />
      <NikolausAuditLog entries={data.log} />
    {/snippet}
  </LoadState>
</div>
