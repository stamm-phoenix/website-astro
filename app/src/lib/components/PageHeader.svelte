<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    /** Next to the heading, e.g. the „(i)“ with the intro of a page. */
    besideTitle?: Snippet;
    children?: Snippet;
  }

  let { title, besideTitle, children }: Props = $props();
  const heading =
    'ui-h ui-h--section text-2xl md:text-3xl font-serif font-semibold text-brand-900 underline-accent';
</script>

<header class="ui-pagehead flex flex-wrap items-end gap-x-8 gap-y-4 pb-4">
  <div class="prose max-w-3xl min-w-0 flex-1 basis-96">
    {#if besideTitle}
      <div class="mb-2 flex items-start gap-2">
        <h1 class="{heading} mb-0!">{title}</h1>
        {@render besideTitle()}
      </div>
    {:else}
      <h1 class="{heading} mb-8">{title}</h1>
    {/if}
    {@render children?.()}
  </div>
</header>
