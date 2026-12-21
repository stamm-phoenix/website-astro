<script lang="ts">
  import InfoHint from '../ui/InfoHint.svelte';

  const link =
    'inline-flex min-h-11 items-center text-sm underline text-link hover:text-brand-900 font-semibold';
</script>

<details class="text-sm">
  <summary class="min-h-11 cursor-pointer py-3 font-semibold text-link">
    Kalender herunterladen
  </summary>
  <div class="flex flex-wrap items-center gap-x-6">
    <span class="inline-flex items-center gap-2">
      <a href="/api/leitende.ics" class={link} data-astro-reload data-sveltekit-reload>
        Leitenden-Kalender
      </a>
      <InfoHint label="Leitenden-Kalender" text="Enthält nur Aktionen mit der Stufe „Leitende“." />
    </span>
    <a href="/api/aktionen.ics" class={link} data-astro-reload data-sveltekit-reload>
      Öffentlicher Kalender
    </a>
  </div>
</details>
