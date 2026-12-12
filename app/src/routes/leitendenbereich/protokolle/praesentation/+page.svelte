<script lang="ts">
  // Port of pages/leitendenbereich/protokolle/praesentation.astro of website-astro
  import { page } from '$app/state';
  import ProtokollPraesentation from '../../../../../../web/src/components/protokolle/ProtokollPraesentation.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

{#key page.url.search}
  <ClientOnly><ProtokollPraesentation /></ClientOnly>
{/key}
