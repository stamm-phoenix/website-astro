<script lang="ts">
  import AufgabenProjekte from '../../../../../../web/src/components/aufgaben/AufgabenProjekte.svelte';
</script>

<div class="task-page mt-1 min-h-[70dvh]">
  <AufgabenProjekte />
</div>

<style>
  .task-page:has(:global([data-toast] > div)) {
    padding-bottom: 8rem;
  }
</style>
