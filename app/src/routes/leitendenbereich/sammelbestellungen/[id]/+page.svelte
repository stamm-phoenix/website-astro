<script lang="ts">
  import { page } from '$app/state';
  import SammelStaff from '../../../../../../web/src/components/sammelbestellungen/SammelStaff.svelte';
</script>

<!-- The page reads the Sammelbestellung from the path once when it opens -->
{#key page.url.pathname}
  <SammelStaff id={page.params.id} />
{/key}
