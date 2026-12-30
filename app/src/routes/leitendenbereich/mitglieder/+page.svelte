<script lang="ts">
  import { page } from '$app/state';
  import Mitglieder from '../../../../../web/src/components/mitglieder/Mitglieder.svelte';

  const gruppe = $derived(page.url.searchParams.get('gruppe'));
</script>

{#key gruppe}
  <Mitglieder initialGruppe={gruppe} />
{/key}
