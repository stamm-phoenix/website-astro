<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { navigate } from 'astro:transitions/client';
  import { fetchNikolausStatus, nikolausStatusStore } from '../lib/nikolausStatusStore.svelte';
  import { searchStaffModules, type StaffModuleGroup } from '../lib/staffSearch';
  import { type StaffModule } from '../lib/staffModuleTypes';
  import { canOpenModule } from '../lib/staffAccess.svelte';
  import { favoriteToggle } from '../lib/staffFavoritesStore.svelte';
  import { longPress } from '../lib/longPress';
  import { isMealPlanningPage } from '../lib/staffSections';
  import StaffTopic from './StaffTopic.svelte';
  import FavoriteStar from './FavoriteStar.svelte';

  interface Props {
    groups: StaffModuleGroup[];
    /** `sidebar`: narrow list for the desktop; `sheet`: with descriptions; `start`: results only. */
    variant: 'sidebar' | 'sheet' | 'start';
    /** The current page and the pages above it, marked in the list. */
    current?: string;
    ancestors?: string[];
    /** Called when a module is chosen, e.g. to close the sheet. */
    onnavigate?: () => void;
    /** The search field, so the place can focus it (Strg+K). */
    input?: HTMLInputElement;
    /**
     * Modules of the Nikolausdienst, added to the group `nikolaus` while they are switched on;
     * for places whose groups are fixed at build time (the start page).
     */
    nikolausModules?: StaffModule[];
    /** Sidebar reduced to its icons: a search button instead of the field, no group names. */
    collapsed?: boolean;
    /** Called by the search button of the collapsed sidebar, which opens it for typing. */
    onexpand?: () => void;
    /** Sidebar: controls above the field that stay in view with it while the list scrolls. */
    top?: Snippet;
  }

  let {
    top,
    groups,
    variant,
    current = '',
    ancestors = [],
    onnavigate,
    input = $bindable(),
    nikolausModules = [],
    collapsed = false,
    onexpand,
  }: Props = $props();

  const searchable = $derived(
    (nikolausModules.length > 0 && nikolausStatusStore.data?.staffActive
      ? groups.map((group) =>
          group.id === 'nikolaus'
            ? { ...group, modules: [...nikolausModules, ...group.modules] }
            : group
        )
      : groups
    )
      .map((group) => ({ ...group, modules: group.modules.filter(canOpenModule) }))
      .filter((group) => group.modules.length > 0)
  );
  onMount(() => {
    if (nikolausModules.length > 0) void fetchNikolausStatus();
  });

  const id = $props.id();
  const enhanced = $derived(!isMealPlanningPage(current));
  let container: HTMLDivElement;
  let controlsHeight = $state(0);

  function clearSearch(): void {
    query = '';
    input?.focus();
  }

  function moveFocus(event: KeyboardEvent): void {
    if (
      !enhanced ||
      !searching ||
      event.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    if (event.key === 'Escape' && event.target !== input) {
      event.preventDefault();
      event.stopPropagation();
      input?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('.staff-search-link'));
    const index = links.findIndex((link) => link === event.target);
    if (!links.length || (index < 0 && event.target !== input)) return;
    event.preventDefault();
    const next = index + (event.key === 'ArrowDown' ? 1 : -1);
    const target = links[next] ?? input;
    target?.focus();
    target?.scrollIntoView({ block: 'nearest' });
  }
  let query = $state('');
  // The folded sidebar has no field, so no search may keep filtering its icons
  $effect(() => {
    if (collapsed) query = '';
  });
  const searching = $derived(query.trim().length > 0);
  const results = $derived(searchStaffModules(query, searchable));
  const count = $derived(results.reduce((sum, group) => sum + group.modules.length, 0));
  // The start page lists every area further down, so it only shows what matches
  const shown = $derived(variant === 'start' && !searching ? [] : results);

  function currentState(href: string): 'page' | 'true' | undefined {
    if (href === current) return 'page';
    return ancestors.includes(href) ? 'true' : undefined;
  }

  function open(module: StaffModule): void {
    onnavigate?.();
    query = '';
    if (module.reload) window.location.assign(module.href);
    else void navigate(module.href);
  }

  function onkeydown(event: KeyboardEvent): void {
    if (enhanced && event.isComposing) return;
    if (event.key === 'Enter') {
      const best = results[0]?.modules[0];
      if (searching && best) {
        event.preventDefault();
        open(best);
      }
    } else if (event.key === 'Escape' && query) {
      // The first Escape empties the field; the next one closes the sheet
      event.preventDefault();
      event.stopPropagation();
      query = '';
    }
  }
</script>

<div class="staff-search" bind:this={container} data-variant={variant}>
  <!-- In the sidebar the controls stay visible when the list scrolls to the current area -->
  <div
    bind:clientHeight={controlsHeight}
    class={variant === 'sidebar' ? 'sticky top-0 z-10 bg-neutral-50 pb-1' : undefined}
  >
    {@render top?.()}
    {#if collapsed}
      <button
        type="button"
        class="flex min-h-11 w-full items-center gap-3 px-2 text-brand-900 hover:bg-[var(--color-brand-50)] pointer-fine:min-h-10"
        aria-label="Bereich finden"
        data-flyout="Bereich finden · Strg K"
        data-flyout-icon="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5"
        onclick={onexpand}
      >
        <svg
          aria-hidden="true"
          class="size-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" />
        </svg>
      </button>
    {:else}
      <label for="{id}-input" class="sr-only">Bereich finden</label>
      <div
        class="staff-fold flex items-center gap-2 border-[1.5px] border-[var(--field-border)] bg-[var(--color-field)] px-3 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[var(--color-focus)] {variant ===
        'sidebar'
          ? 'min-h-11 pointer-fine:min-h-10'
          : 'min-h-12'}"
      >
        <svg
          aria-hidden="true"
          class="size-5 shrink-0 text-neutral-700"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5" />
        </svg>
        <input
          bind:this={input}
          bind:value={query}
          id="{id}-input"
          type="search"
          autocomplete="off"
          enterkeyhint="go"
          aria-describedby="{id}-status"
          placeholder={variant === 'sidebar' ? 'Bereich finden' : 'Bereich finden, z. B. Belege'}
          class="min-w-0 flex-1 border-0 bg-transparent py-2 text-base text-neutral-900 outline-none placeholder:text-neutral-700 {variant ===
          'sidebar'
            ? ''
            : 'min-h-11'}"
          onkeydown={(event) => {
            moveFocus(event);
            onkeydown(event);
          }}
          class:custom-clear={enhanced}
        />
        {#if enhanced && query}
          <button
            type="button"
            class="-mr-3 size-11 shrink-0 text-xl text-brand-900"
            aria-label="Suche löschen"
            onkeydown={moveFocus}
            onclick={clearSearch}
          >
            <span aria-hidden="true">×</span>
          </button>
        {/if}
        {#if variant === 'sidebar' && !searching}
          <kbd
            class="hidden shrink-0 border border-neutral-300 px-1.5 text-xs text-neutral-700 pointer-fine:inline"
          >
            Strg K
          </kbd>
        {/if}
      </div>
    {/if}
  </div>
  <p
    id="{id}-status"
    role="status"
    aria-live="polite"
    class:wrap-anywhere={enhanced}
    class="text-sm text-neutral-700 {searching ? 'mt-1.5' : 'sr-only'} {variant === 'sidebar'
      ? 'px-2'
      : ''}"
  >
    {#if searching && count === 0}
      Kein Bereich passt zu „{query.trim()}“.
    {:else if searching}
      {count === 1 ? '1 Bereich gefunden' : `${count} Bereiche gefunden`}
    {/if}
  </p>

  {#if shown.length > 0}
    <div
      class="mt-3"
      class:space-y-3={searching || collapsed}
      class:sidebar-results={enhanced && variant === 'sidebar'}
      style:--controls-height={controlsHeight + 'px'}
    >
      {#each shown as group (group.id)}
        {#snippet links()}
          <ul class={variant === 'start' ? 'surface mt-1 divide-y divide-neutral-200' : 'mt-1'}>
            {#each group.modules as module (module.href)}
              <li
                class="group relative flex items-center {variant === 'sheet'
                  ? 'border-b border-neutral-200'
                  : ''}"
              >
                <a
                  use:longPress={favoriteToggle(module)}
                  href={module.href}
                  data-astro-reload={module.reload || undefined}
                  aria-current={currentState(module.href)}
                  onkeydown={moveFocus}
                  data-flyout={variant === 'sidebar' ? module.title : undefined}
                  data-flyout-icon={variant === 'sidebar' ? module.icon : undefined}
                  onclick={() => {
                    onnavigate?.();
                    query = '';
                  }}
                  class="staff-search-link flex min-w-0 flex-1 items-center gap-3 text-brand-900 no-underline hover:underline {variant ===
                  'sidebar'
                    ? 'min-h-11 px-2 text-[0.95rem] pointer-fine:min-h-9'
                    : variant === 'sheet'
                      ? 'min-h-13 px-3 py-1.5'
                      : 'min-h-13 px-3 py-2'}"
                >
                  <svg
                    aria-hidden="true"
                    class="shrink-0 {variant === 'sidebar' ? 'size-4' : 'size-5'}"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d={module.icon} />
                  </svg>
                  {#if variant === 'sidebar'}
                    <span
                      class="staff-fold min-w-0 {collapsed
                        ? 'whitespace-nowrap'
                        : 'break-words hyphens-auto'} transition-opacity motion-reduce:transition-none {collapsed
                        ? 'opacity-0'
                        : ''}"
                    >
                      {module.title}
                    </span>
                  {:else}
                    <span class="min-w-0 flex-1">
                      <span class="block font-semibold">{module.title}</span>
                      <span class="block whitespace-normal text-sm text-neutral-700">
                        {module.description}
                      </span>
                    </span>
                  {/if}
                </a>
                {#if !collapsed}<FavoriteStar {module} compact={variant === 'sidebar'} />{/if}
              </li>
            {/each}
          </ul>
        {/snippet}
        {#if searching || collapsed}
          <section aria-labelledby="{id}-{group.id}">
            <h3
              id="{id}-{group.id}"
              class="staff-fold m-0 text-xs font-semibold tracking-wide whitespace-nowrap text-neutral-700 uppercase transition-opacity motion-reduce:transition-none {variant ===
              'sidebar'
                ? 'px-2'
                : ''} {collapsed ? 'opacity-0' : ''}"
            >
              {group.title}
            </h3>
            {@render links()}
          </section>
        {:else if group.id === 'neues'}
          {@render links()}
        {:else}
          <StaffTopic
            {group}
            preview={enhanced && group.id !== 'essensplanung' && group.id !== 'nikolaus'}
            active={group.modules.some((module) => currentState(module.href))}
          >
            {@render links()}
          </StaffTopic>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  /* A focused link, topic or favourite must clear the sticky search, including on Shift+Tab. */
  .sidebar-results :global(:is(a, button)) {
    scroll-margin-top: calc(var(--controls-height) + 4px);
  }
  input.custom-clear::-webkit-search-cancel-button {
    display: none;
  }
  /* The sidebar marks the current area in bold; elsewhere the titles are bold anyway */
  [data-variant='sidebar'] .staff-search-link[aria-current] {
    font-weight: 600;
  }
  .staff-search-link[aria-current] {
    background: var(--color-brand-50);
    box-shadow: inset 3px 0 0 var(--color-accent-500);
  }
  /* The frame around field and icon shows the focus, not the field inside it */
  input:focus-visible {
    outline: none;
  }
  input[type='search']::-webkit-search-cancel-button {
    cursor: pointer;
  }
</style>
