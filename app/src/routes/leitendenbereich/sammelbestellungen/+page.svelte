<script lang="ts">
  import { page } from '$app/state';
  import SammelCampaignList from '../../../../../web/src/components/sammelbestellungen/SammelCampaignList.svelte';

  const archiv = $derived(page.url.searchParams.get('archiv') === '1');
</script>

{#key archiv}
  <SammelCampaignList initialArchive={archiv} />
{/key}
