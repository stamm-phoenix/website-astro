<script lang="ts">
  import { page } from '$app/state';
  import ProtokollEditor from '../../../../../../web/src/components/protokolle/ProtokollEditor.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The editor reads ?id= and ?bearbeiten= once when it opens; another query opens it anew, as on the website -->
{#key page.url.search}
  <ClientOnly><ProtokollEditor /></ClientOnly>
{/key}
