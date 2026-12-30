<script lang="ts">
  import { page } from '$app/state';
  import Beitraege from '../../../../../web/src/components/beitraege/Beitraege.svelte';
</script>

<Beitraege initialSearch={page.url.search} />
