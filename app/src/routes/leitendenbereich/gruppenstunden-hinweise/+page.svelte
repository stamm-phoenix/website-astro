<script lang="ts">
  import { page } from '$app/state';
  import GruppenstundenHinweise from '../../../../../web/src/components/pflege/GruppenstundenHinweise.svelte';
</script>

<GruppenstundenHinweise initialStufe={page.url.searchParams.get('stufe')} />
