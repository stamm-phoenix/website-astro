<script lang="ts">
  import { page } from '$app/state';
  import SammelStaff from '../../../../../../web/src/components/sammelbestellungen/SammelStaff.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<!-- The page reads the Sammelbestellung from the path once when it opens -->
{#key page.url.pathname}
  <ClientOnly><SammelStaff /></ClientOnly>
{/key}
