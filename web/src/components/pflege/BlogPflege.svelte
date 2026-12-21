<script lang="ts">
  import FilterTabs from '../ui/FilterTabs.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import ReloadButton from './ReloadButton.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import { onMount } from 'svelte';
  import StatusNotice from './StatusNotice.svelte';
  import { blogPflege } from '../../lib/pflegeStore.svelte';
  import { getBlogPostUrl, getStaffBlogImageUrl } from '../../lib/blog';
  import { formatDay } from '../../lib/format';

  const formatBlogDate = (date: string): string =>
    formatDay(date, { day: '2-digit', month: '2-digit', year: 'numeric' });

  const EDITOR_URL = '/leitendenbereich/blog/beitrag';
  const LIST_MAX_AGE_MS = 60_000;
  const store = blogPflege.state;

  let status = $state('alle');
  let search = $state('');
  let deleted = $state(false);
  onMount(() => {
    const url = new URL(location.href);
    deleted = url.searchParams.get('geloescht') === '1';
    if (deleted) {
      url.searchParams.delete('geloescht');
      history.replaceState(history.state, '', url);
    }
  });

  const visible = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return (store.data ?? []).filter(
      (post) =>
        (!query || post.title.toLowerCase().includes(query)) &&
        (status === 'alle' || (status === 'online' ? post.published : !post.published))
    );
  });

  // The editor marks the list as outdated after a change; posts others changed show once the
  // list is older than a minute (or with „Neu laden“). The last list stays shown meanwhile.
  onMount(() => {
    blogPflege.load({ maxAge: LIST_MAX_AGE_MS });
  });
</script>

<div class="space-y-6">
  <StatusNotice message={deleted ? 'Beitrag gelöscht.' : null} popup />
  <form
    class="grid gap-4 border-b border-neutral-200 pb-5 sm:grid-cols-[1fr_auto] sm:items-end"
    role="search"
    aria-label="Beiträge durchsuchen"
    onsubmit={(event) => event.preventDefault()}
  >
    <label class="block text-sm">
      <span class="form-label">Nach Titel suchen</span>
      <input type="search" class="form-input" bind:value={search} />
    </label>
    <div class="flex gap-2">
      <ReloadButton resource={blogPflege} />
      <a href={EDITOR_URL} class="btn-primary">Neuer Beitrag</a>
    </div>
  </form>

  <FilterTabs
    label="Veröffentlichung"
    options={[
      { value: 'alle', label: 'Alle' },
      { value: 'offen', label: 'Unveröffentlicht' },
      { value: 'online', label: 'Veröffentlicht' },
    ]}
    value={status}
    onselect={(value) => (status = value)}
  />
  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Beiträge werden geladen …"
    onretry={() => void blogPflege.load({ force: true })}
    isEmpty={() => visible.length === 0}
  >
    {#snippet skeleton()}
      <div class="space-y-3">
        {#each [1, 2, 3] as n (n)}
          <div class="skeleton-element h-20 rounded-[var(--radius-lg)]"></div>
        {/each}
      </div>
    {/snippet}
    {#snippet empty()}
      <p role="status" class="py-4 text-sm text-neutral-700">
        {store.data?.length === 0
          ? 'Noch keine Beiträge.'
          : status === 'alle'
            ? 'Keine Beiträge für diese Suche.'
            : 'Keine passenden Beiträge in dieser Ansicht.'}
      </p>
    {/snippet}
    <ul class="divide-y divide-neutral-200 border-b border-neutral-200">
      {#each visible as post (post.id)}
        <li
          class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
        >
          {#if post.cover}
            <img
              src={getStaffBlogImageUrl(post.id, post.cover)}
              alt=""
              aria-hidden="true"
              width="96"
              height="64"
              loading="lazy"
              class="h-16 w-24 shrink-0 rounded-sm object-cover"
            />
          {:else}
            <span
              aria-hidden="true"
              class="h-16 w-24 shrink-0 rounded-sm border border-dashed border-neutral-300"
            ></span>
          {/if}
          <div class="min-w-0 flex-1">
            <a
              href="{EDITOR_URL}?id={post.id}"
              class="block min-h-11 content-center break-words font-semibold text-brand-900 hover:underline"
            >
              {post.title || 'Ohne Titel'}
            </a>
            <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-700">
              <StatusLabel
                label={post.workflow?.state === 'review'
                  ? 'Zur Prüfung'
                  : post.workflow?.state === 'approved'
                    ? 'Freigegeben'
                    : post.published
                      ? 'Veröffentlicht'
                      : 'Entwurf'}
                tone={post.published ? 'success' : 'neutral'}
                dot
              />
              <span class="whitespace-nowrap">{formatBlogDate(post.date)}</span>
              <span>{post.imageCount} {post.imageCount === 1 ? 'Bild' : 'Bilder'}</span>
            </p>
          </div>
          <div class="col-span-2 flex flex-wrap gap-2 sm:col-span-1">
            {#if post.published}
              <a href={getBlogPostUrl(post.id)} class="btn-secondary">
                Ansehen<span class="sr-only">: {post.title}</span>
              </a>
            {/if}
            <a href="{EDITOR_URL}?id={post.id}" class="btn-secondary">
              Bearbeiten<span class="sr-only">: {post.title}</span>
            </a>
          </div>
        </li>
      {/each}
    </ul>
  </LoadState>
</div>
