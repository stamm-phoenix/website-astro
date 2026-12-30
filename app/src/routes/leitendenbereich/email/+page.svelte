<script lang="ts">
  import { page } from '$app/state';
  import Postfaecher from '../../../../../web/src/components/postfach/Postfaecher.svelte';
</script>

<!-- The page reads ?postfach= once when it opens; another mailbox opens it anew -->
{#key page.url.search}
  <Postfaecher search={page.url.search} />
{/key}
