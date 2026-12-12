<script lang="ts">
  // Port of pages/leitendenbereich/reisetagebuch/tagebuch.astro of website-astro
  import { page } from '$app/state';
  import ReisetagebuchSeite from '../../../../../../web/src/components/reisetagebuch/ReisetagebuchSeite.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The page reads ?id= once when it opens; another query opens it anew, as on the website -->
{#key page.url.search}
  <ClientOnly><ReisetagebuchSeite /></ClientOnly>
{/key}
