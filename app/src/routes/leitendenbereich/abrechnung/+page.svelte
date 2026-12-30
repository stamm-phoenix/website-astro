<script lang="ts">
  import { page } from '$app/state';
  import AbrechnungList from '../../../../../web/src/components/abrechnung/AbrechnungList.svelte';
</script>

<AbrechnungList initialArchive={page.url.searchParams.get('archiv') === '1'} />
