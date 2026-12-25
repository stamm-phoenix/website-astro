<script lang="ts">
  import { page } from '$app/state';
  import AbrechnungDetail from '../../../../../../web/src/components/abrechnung/AbrechnungDetail.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The page reads the Aktion from the path once when it opens; another one opens it anew -->
{#key page.url.pathname}
  <ClientOnly><AbrechnungDetail /></ClientOnly>
{/key}
