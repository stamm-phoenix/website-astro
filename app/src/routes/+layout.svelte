<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { initTheme } from '../../../web/src/lib/theme';
  import { watchStaffStorage } from '../../../web/src/lib/watchStaffStorage';
  import { bridgeAstroEvents } from '#lib/astroEvents';

  let { children }: { children: Snippet } = $props();

  bridgeAstroEvents();
  onMount(watchStaffStorage);
  onMount(() => initTheme());
</script>

{@render children()}
