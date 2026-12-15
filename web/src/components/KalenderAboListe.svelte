<script lang="ts">
  import ActionButton from './ui/ActionButton.svelte';

  interface Feed {
    key: string;
    label: string;
    /** `webcal://` address that opens the calendar app on iPhone and iPad. */
    subscribe: string;
    url: string;
  }
  interface Props {
    feeds: Feed[];
  }
  let { feeds }: Props = $props();

  /** Feed of the last copy attempt and its result, shown under its button. */
  let result = $state<{ key: string; ok: boolean } | null>(null);

  async function copy(feed: Feed): Promise<void> {
    try {
      await navigator.clipboard.writeText(feed.url);
      result = { key: feed.key, ok: true };
    } catch {
      result = { key: feed.key, ok: false };
    }
  }
</script>

<ul class="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
  {#each feeds as feed (feed.key)}
    <li class="py-3">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1">
        <span class="min-w-40 font-semibold text-brand-900">{feed.label}</span>
        <a
          href={feed.subscribe}
          class="inline-flex min-h-11 items-center font-semibold text-link underline hover:text-brand-900"
        >
          Abonnieren<span class="sr-only"> ({feed.label})</span>
        </a>
        <ActionButton type="button" onclick={() => copy(feed)}>
          Link kopieren<span class="sr-only"> ({feed.label})</span>
        </ActionButton>
      </div>
      <code class="mt-1 block break-all text-sm text-neutral-800">{feed.url}</code>
      <p
        role="status"
        class="text-sm {result?.ok ? 'text-success' : 'text-danger'}"
        class:mt-1={result?.key === feed.key}
      >
        {#if result?.key === feed.key}
          {result.ok ? 'Link kopiert.' : 'Kopieren ging nicht. Markiere den Link und kopiere ihn.'}
        {/if}
      </p>
    </li>
  {/each}
</ul>
