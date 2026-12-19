<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import type { StaffModuleGroup } from '../lib/staffSearch';

  interface Props {
    group: StaffModuleGroup;
    active: boolean;
    children: Snippet;
  }

  let { group, active, children }: Props = $props();
  const id = $props.id();
  let expanded = $derived(active);
  let links: HTMLDivElement;

  async function toggle(): Promise<void> {
    expanded = !expanded;
    if (expanded) {
      await tick();
      links.querySelector('a')?.scrollIntoView({ block: 'nearest' });
    }
  }
</script>

<section aria-labelledby={id} class="border-b border-neutral-200">
  <h3 class="m-0">
    <button
      type="button"
      {id}
      aria-expanded={expanded}
      aria-controls="{id}-links"
      class="flex min-h-12 w-full items-center gap-2 px-2 py-2 text-left text-base font-semibold text-brand-900 hover:bg-[var(--color-brand-50)] aria-expanded:bg-[var(--color-brand-50)]"
      onclick={toggle}
    >
      <svg
        aria-hidden="true"
        class="size-5 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d={group.modules[0].icon} />
      </svg>
      {group.title}
      <svg
        aria-hidden="true"
        class="ml-auto size-4 shrink-0"
        class:rotate-180={expanded}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  </h3>
  <div bind:this={links} id="{id}-links" hidden={!expanded}>
    {@render children()}
  </div>
</section>
