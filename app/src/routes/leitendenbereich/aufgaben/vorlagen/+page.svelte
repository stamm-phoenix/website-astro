<script lang="ts">
  import AufgabenVorlagen from '../../../../../../web/src/components/aufgaben/AufgabenVorlagen.svelte';
</script>

<div class="task-page mt-1 min-h-[70dvh]">
  <AufgabenVorlagen />
</div>

<style>
  .task-page:has(:global([data-toast] > div)) {
    padding-bottom: 8rem;
  }
</style>
