<script lang="ts">
  import type { Snippet } from 'svelte';
  import { staffIntro } from '../lib/staffSections';
  import StaffIntro from './StaffIntro.svelte';
  import { staffPage } from '../lib/staffModules';

  interface Props {
    href: string;
    actions?: Snippet;
  }
  let { href, actions }: Props = $props();
  const page = $derived(staffPage(href));
  const intro = $derived(staffIntro(page));
</script>

<header class="ui-pagehead mb-4 flex flex-wrap items-end gap-x-8 gap-y-4 pb-4">
  <div class="min-w-0 max-w-3xl flex-1 basis-96">
    <div class="flex items-start gap-2">
      <h1
        class="ui-h ui-h--section underline-accent mb-0 font-serif text-2xl font-semibold text-brand-900 md:text-3xl"
      >
        {page.heading ?? page.title}
      </h1>
      {#if intro && !page.introOpen}
        <StaffIntro heading={page.heading ?? page.title} {intro} />
      {/if}
    </div>
    {#if intro && page.introOpen}
      <StaffIntro heading={page.heading ?? page.title} {intro} open class="mt-2" />
    {/if}
  </div>
  {#if actions}<div class="page-head-actions flex w-full flex-wrap items-center gap-2 lg:w-auto">
      {@render actions()}
    </div>{/if}
</header>
