<script lang="ts">
  // Port of StaffFooter.astro of website-astro
  import { page } from '$app/state';
  import { RELEASES } from '../../../../web/src/lib/releaseIndex';

  const year = new Date().getFullYear();
  const commit = __BUILD_COMMIT__;
  const problemLink = $derived(
    `/problem-melden?quelle=footer&seite=${encodeURIComponent(page.url.pathname)}`
  );
</script>

<div
  class="container flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-sm text-neutral-700"
>
  <span>&copy; {year} Stamm Phoenix</span>
  <nav aria-label="Fußnavigation" class="flex flex-wrap gap-x-4">
    <a class="inline-flex min-h-11 items-center text-link" href={problemLink}>Problem melden</a>
    <a class="inline-flex min-h-11 items-center text-link" href="/impressum">Impressum</a>
    <a class="inline-flex min-h-11 items-center text-link" href="/datenschutz"> Datenschutz </a>
  </nav>
  {#if commit}
    <a
      href="https://github.com/stamm-phoenix/website-astro/commit/{commit}"
      class="inline-flex min-h-11 items-center text-xs"
    >
      Version {RELEASES.at(-1)?.version ?? commit.slice(0, 7)}
    </a>
  {/if}
</div>
