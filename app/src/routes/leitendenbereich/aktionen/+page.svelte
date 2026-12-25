<script lang="ts">
  // The line about the calendars is AktionenKalender.svelte, shown by the layout
  import CampflowEvents from '../../../../../web/src/components/CampflowEvents.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<ClientOnly><CampflowEvents /></ClientOnly>
