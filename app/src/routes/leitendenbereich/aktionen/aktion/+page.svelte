<script lang="ts">
  import { page } from '$app/state';
  import CampflowEventDetail from '../../../../../../web/src/components/CampflowEventDetail.svelte';
</script>

<!-- The page reads ?id= once when it opens; another query opens it anew, as on the website -->
{#key page.url.search}
  <CampflowEventDetail search={page.url.search} />
{/key}
