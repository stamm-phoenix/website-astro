<script lang="ts">
  import { page } from '$app/state';
  import BelegePflege from '../../../../../web/src/components/pflege/BelegePflege.svelte';
</script>

<BelegePflege initialGallery={page.url.searchParams.get('ansicht') === 'galerie'} />
