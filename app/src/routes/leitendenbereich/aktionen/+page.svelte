<script lang="ts">
  import { page } from '$app/state';
  // The line about the calendars is AktionenKalender.svelte, shown by the layout
  import CampflowEvents from '../../../../../web/src/components/CampflowEvents.svelte';
</script>

<CampflowEvents initialSearch={page.url.search} />
