<script lang="ts">
  // Port of pages/leitendenbereich/reisetagebuch/index.astro of website-astro
  import Reisetagebuecher from '../../../../../web/src/components/reisetagebuch/Reisetagebuecher.svelte';
  import ClientOnly from '#lib/components/ClientOnly.svelte';
</script>

<ClientOnly><Reisetagebuecher /></ClientOnly>
