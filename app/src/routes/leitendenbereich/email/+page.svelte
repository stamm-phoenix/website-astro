<script lang="ts">
  import { page } from '$app/state';
  import Postfaecher from '../../../../../web/src/components/postfach/Postfaecher.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The page reads ?postfach= once when it opens; another mailbox opens it anew -->
{#key page.url.search}
  <ClientOnly><Postfaecher /></ClientOnly>
{/key}
