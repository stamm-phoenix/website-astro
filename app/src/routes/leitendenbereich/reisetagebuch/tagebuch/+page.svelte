<script lang="ts">
  import { page } from '$app/state';
  import ReisetagebuchSeite from '../../../../../../web/src/components/reisetagebuch/ReisetagebuchSeite.svelte';
</script>

<!-- The page reads ?id= once when it opens; another query opens it anew, as on the website -->
{#key page.url.search}
  <ReisetagebuchSeite search={page.url.search} />
{/key}
