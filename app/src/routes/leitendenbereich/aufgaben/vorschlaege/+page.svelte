<script lang="ts">
  import AufgabenVorschlaege from '../../../../../../web/src/components/aufgaben/AufgabenVorschlaege.svelte';
</script>

<div class="task-page mt-1 min-h-[70dvh]">
  <AufgabenVorschlaege />
</div>

<style>
  .task-page:has(:global([data-toast] > div)) {
    padding-bottom: 8rem;
  }
</style>
