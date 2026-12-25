<script lang="ts">
  import { page } from '$app/state';
  import AbstimmungDetailSeite from '../../../../../../web/src/components/abstimmungen/AbstimmungDetailSeite.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The page reads ?id= once when it opens; another query opens it anew, as on the website -->
{#key page.url.search}
  <ClientOnly><AbstimmungDetailSeite /></ClientOnly>
{/key}
