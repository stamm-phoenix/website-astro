<script lang="ts">
  import Aufgaben from '../../../../../web/src/components/aufgaben/Aufgaben.svelte';
</script>

<div class="task-page mt-1 min-h-[70dvh]">
  <Aufgaben />
</div>

<style>
  .task-page:has(:global([data-toast] > div)) {
    padding-bottom: 8rem;
  }
</style>
