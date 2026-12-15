<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteDate, SvelteSet } from 'svelte/reactivity';
  import ReloadButton from './ReloadButton.svelte';
  import { contentReviewDue } from '../../lib/contentReviewDue';
  import ActionButton from '../ui/ActionButton.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import MessageText from '../ui/MessageText.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { contentReviews as resource } from '../../lib/contentReviewStore.svelte';
  import { sendApi, errorMessage } from '../../lib/api';
  import { formatDateTime } from '../../lib/format';
  import type { ContentReviewItem } from '../../../../api/lib/content-review-model';

  const id = $props.id();
  const labels = {
    blog: 'Blog',
    faq: 'Fragen & Antworten',
    gruppenstunde: 'Gruppenstunden',
    leitende: 'Leitende',
    aktion: 'Aktionen',
    download: 'Downloads',
  };
  const links = {
    blog: 'blog',
    faq: 'fragen-und-antworten',
    gruppenstunde: 'gruppenstunden',
    leitende: 'leitende',
    aktion: 'aktionen',
    download: 'downloads',
  };
  let filter = $state('all');
  let kind = $state('all');
  let busy = $state<string | null>(null);
  let messages = $state<Record<string, { text: string; error: boolean }>>({});
  /** Items marked as checked stay in the list until the filter changes, so the list does not jump. */
  const justReviewed = new SvelteSet<string>();
  const options = [
    { value: 'all', label: 'Alle' },
    { value: 'never', label: 'Ungeprüft' },
    { value: 'stale', label: 'Prüfung fällig' },
  ];
  const now = new SvelteDate();
  function due(item: ContentReviewItem): boolean {
    return contentReviewDue(item, now);
  }
  const key = (item: ContentReviewItem): string => `${item.kind}/${item.id}`;
  const visible = $derived(
    (resource.state.data ?? []).filter(
      (item) =>
        (kind === 'all' || item.kind === kind) &&
        (filter === 'all' ||
          justReviewed.has(key(item)) ||
          (filter === 'never' ? !item.reviewedAt : due(item)))
    )
  );
  const date = formatDateTime;
  /** Only an item that was never checked, changed since or is due again needs the button. */
  const needsReview = (item: ContentReviewItem): boolean =>
    !item.reviewedAt || item.changedSinceReview || due(item);
  async function review(item: ContentReviewItem): Promise<void> {
    const id = key(item);
    busy = id;
    delete messages[id];
    try {
      const updated = await sendApi<ContentReviewItem>(
        'POST',
        `/intern/pflege/content-review/${id}`,
        { etag: item.etag }
      );
      resource.set((resource.state.data ?? []).map((row) => (key(row) === id ? updated : row)));
      justReviewed.add(id);
      messages[id] = { text: 'Als geprüft markiert.', error: false };
    } catch (error) {
      messages[id] = {
        text: errorMessage(
          error,
          'Die Prüfung wurde nicht gespeichert. Lade die Übersicht neu und versuche es erneut.'
        ),
        error: true,
      };
    } finally {
      busy = null;
    }
  }
  onMount(() => {
    resource.load({ force: true });
  });
</script>

<div class="mb-6 space-y-4">
  <div class="flex items-center gap-2">
    <FilterTabs
      label="Prüfstatus"
      {options}
      value={filter}
      onselect={(value) => {
        filter = value;
        justReviewed.clear();
      }}
    />
    <InfoHint
      label="Prüfung fällig"
      text="Ungeprüfte, seit der Prüfung geänderte und seit mindestens sechs Monaten nicht geprüfte Inhalte."
    />
  </div>
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
    <div class="w-full sm:max-w-xs">
      <label for={`${id}-kind`} class="form-label">Bereich</label>
      <select
        id={`${id}-kind`}
        class="form-input"
        bind:value={kind}
        onchange={() => justReviewed.clear()}
      >
        <option value="all">Alle Bereiche</option>
        {#each Object.entries(labels) as [value, label] (value)}<option {value}>
            {label}
          </option>{/each}
      </select>
    </div>
    <ReloadButton {resource} />
  </div>
</div>
<LoadState {...resource.state} onretry={() => resource.load({ force: true })}>
  <p class="mb-3 text-sm" role="status">{visible.length} Einträge</p>
  {#if visible.length === 0}<p>Keine passenden Inhalte.</p>{/if}
  <ul class="grid gap-4 lg:grid-cols-2">
    {#each visible as item (key(item))}
      <li class="surface min-w-0 rounded-lg p-4">
        <p class="text-sm text-neutral-700">{labels[item.kind]}</p>
        <h2 class="mb-2 break-words text-lg font-semibold">{item.title}</h2>
        <a
          class="mb-3 mr-3 inline-flex min-h-11 items-center text-link underline"
          href={`/leitendenbereich/${links[item.kind]}`}
        >
          {labels[item.kind]} öffnen
        </a>
        <StatusLabel
          label={!item.reviewedAt
            ? 'Ungeprüft'
            : item.changedSinceReview
              ? 'Seit Prüfung geändert'
              : due(item)
                ? 'Prüfung fällig'
                : 'Geprüft'}
          tone={due(item) ? 'warning' : 'success'}
        />
        {#if item.campflowOwned}<InfoHint
            label="Website-Inhalte der Aktion"
            text="Der Prüfvermerk gilt für die auf der Website bearbeiteten Inhalte, insbesondere Stufen und Beschreibung. Titel und Termine aus CampFlow sind davon ausgenommen."
          />{/if}
        <dl class="my-4 space-y-2 text-sm">
          <div>
            <dt class="font-semibold">Zuletzt geändert</dt>
            <dd class="break-words">
              {date(item.updatedAt)} · {item.updatedBy || 'Person nicht hinterlegt'}
            </dd>
          </div>
          <div>
            <dt class="font-semibold">Zuletzt geprüft</dt>
            <dd class="break-words">
              {item.reviewedAt
                ? `${date(item.reviewedAt)} · ${item.reviewedBy || 'Person nicht hinterlegt'}`
                : 'Noch nicht geprüft'}
            </dd>
          </div>
        </dl>
        <div class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
          {#if needsReview(item)}
            <ActionButton type="button" disabled={busy !== null} onclick={() => review(item)}>
              {busy === key(item) ? 'Wird markiert …' : 'Als geprüft markieren'}
            </ActionButton>
          {/if}
          <p
            class="text-sm {messages[key(item)]?.error ? 'text-danger' : ''}"
            role={messages[key(item)]?.error ? 'alert' : 'status'}
          >
            {#if messages[key(item)]}<MessageText text={messages[key(item)].text} />{/if}
          </p>
        </div>
      </li>
    {/each}
  </ul>
</LoadState>
