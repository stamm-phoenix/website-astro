<script lang="ts">
  import { onMount } from 'svelte';
  import { CHANGELOG } from '../../lib/changelogEntries';
  import { RELEASES } from '../../lib/releaseIndex';
  import { groupChangelogByRelease } from '../../lib/releases';
  import { changeText, recentUnseenEntries } from '../../lib/changelog';
  import { staffPage } from '../../lib/staffModules';
  import { formatDay } from '../../lib/format';
  import {
    changelogStore,
    INITIAL_UNREAD_LIMIT,
    loadChangelogSeen,
    markChangelogSeen,
  } from '../../lib/staffChangelogStore.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import MessageText from '../ui/MessageText.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';

  /** Entries shown at first; older ones follow on request, unread ones are always shown. */
  const RECENT_LIMIT = 15;

  type Phase = 'loading' | 'loadFailed' | 'ready' | 'saving' | 'saved' | 'saveFailed';

  /** The recent entries shown as new; historic entries remain available in the list below. */
  let newIds = $state<string[]>([]);
  let phase = $state<Phase>('loading');
  let showOlder = $state(false);
  const shown = $derived(
    showOlder ? CHANGELOG : CHANGELOG.slice(0, Math.max(RECENT_LIMIT, newIds.length))
  );
  const groups = $derived(groupChangelogByRelease(shown, RELEASES));

  async function open(): Promise<void> {
    phase = 'loading';
    // Without a fresh state nothing can be called new, and nothing is marked as read
    if (!(await loadChangelogSeen())) {
      phase = 'loadFailed';
      return;
    }
    newIds = recentUnseenEntries(CHANGELOG, changelogStore.lastSeenId, INITIAL_UNREAD_LIMIT).map(
      (entry) => entry.id
    );
    phase = 'ready';
  }

  async function markAllRead(): Promise<void> {
    phase = 'saving';
    if (await markChangelogSeen()) {
      newIds = [];
      phase = 'saved';
    } else {
      phase = 'saveFailed';
    }
  }

  onMount(open);
</script>

<div role="status" aria-live="polite">
  {#if phase === 'loading' || phase === 'saving'}
    <p class="mb-4 text-sm text-neutral-700">
      {phase === 'loading' ? 'Neuigkeiten werden geladen …' : 'Gelesen wird gespeichert …'}
    </p>
  {:else if phase === 'loadFailed'}
    <div class="mb-4 border-l-4 border-danger py-2 pl-4 text-sm text-neutral-800">
      <strong class="text-danger">Neuigkeiten nicht als neu oder gelesen markiert.</strong>
      <MessageText text={changelogStore.loadError ?? ''} />
      Die Neuigkeiten stehen unten, es wurde nichts als gelesen gespeichert.
      <div>
        <ActionButton variant="secondary" type="button" class="mt-3" onclick={open}>
          Erneut versuchen
        </ActionButton>
      </div>
    </div>
  {:else if phase === 'saveFailed'}
    <p class="mb-4 border-l-4 border-warning py-2 pl-4 text-sm text-neutral-800">
      <strong class="text-warning">Nicht als gelesen gespeichert.</strong>
      <MessageText text={changelogStore.saveError ?? ''} />
      Die Zahl am Menü bleibt deshalb stehen.
    </p>
  {:else if phase === 'saved'}
    <p class="mb-4 text-sm text-neutral-700">Alle Neuigkeiten sind als gelesen gespeichert.</p>
  {:else if newIds.length > 0}
    <p class="mb-4 text-sm text-neutral-700">
      {newIds.length === 1 ? 'Eine Neuigkeit' : `${newIds.length} Neuigkeiten`} für dich.
    </p>
  {:else}
    <p class="mb-4 text-sm text-neutral-700">Du bist auf dem neuesten Stand.</p>
  {/if}
  {#if (phase === 'ready' && newIds.length > 0) || phase === 'saveFailed'}
    <ActionButton variant="secondary" type="button" class="mb-4" onclick={markAllRead}>
      Alle als gelesen markieren
    </ActionButton>
  {/if}
</div>

{#each groups as group (group.version ?? (group.historic ? 'historic' : 'unreleased'))}
  {@const key = group.version ?? (group.historic ? 'historic' : 'unreleased')}
  <section class="mb-8" aria-labelledby="release-{key}">
    <h2 id="release-{key}" class="mb-3 font-serif text-xl font-semibold text-brand-900">
      {group.version
        ? `Version ${group.version}`
        : group.historic
          ? 'Frühere Neuigkeiten'
          : 'Seit der letzten Version'}
    </h2>
    <ol class="space-y-4">
      {#each group.entries as entry (entry.id)}
        <li>
          <article class="surface p-4" aria-labelledby="neuigkeit-{entry.id}">
            <div class="flex flex-wrap items-baseline gap-x-3">
              <h3 id="neuigkeit-{entry.id}" class="font-serif text-lg font-semibold text-brand-900">
                {entry.title}
              </h3>
              {#if newIds.includes(entry.id)}<StatusLabel label="Neu" tone="danger" dot />{/if}
            </div>
            <p class="mt-0.5 text-sm text-neutral-700">
              <time datetime={entry.date}>{formatDay(entry.date)}</time>
            </p>
            <ul class="mt-2 list-disc space-y-1.5 pl-5 text-neutral-800">
              {#each entry.changes as change (changeText(change))}
                <li>
                  {changeText(change)}
                  {#if typeof change !== 'string'}
                    <!-- Inline, so the list keeps its spacing; the padding only widens the tap area -->
                    <a href={change.href} class="py-3 font-semibold text-link">
                      „{staffPage(change.href).title}“ öffnen
                    </a>
                  {/if}
                </li>
              {/each}
            </ul>
          </article>
        </li>
      {/each}
    </ol>
  </section>
{/each}
{#if !showOlder && CHANGELOG.length > shown.length}
  <ActionButton variant="secondary" type="button" class="mt-6" onclick={() => (showOlder = true)}>
    Ältere Neuigkeiten anzeigen ({CHANGELOG.length - shown.length})
  </ActionButton>
{/if}
