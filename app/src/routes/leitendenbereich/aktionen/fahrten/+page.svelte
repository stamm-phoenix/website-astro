<script lang="ts">
  import { page } from '$app/state';
  import FahrtenPlaner from '../../../../../../web/src/components/FahrtenPlaner.svelte';
</script>

<!-- The planner reads the query once when it opens and then keeps it up to date itself; a link
     to another Aktion (?id=) opens it anew, as on the website -->
{#key page.url.search}
  <FahrtenPlaner search={page.url.search} />
{/key}
