<script lang="ts">
  import { page } from '$app/state';
  import LeitendePflege from '../../../../../web/src/components/pflege/LeitendePflege.svelte';
</script>

<LeitendePflege initialTeam={page.url.searchParams.get('team')} />
