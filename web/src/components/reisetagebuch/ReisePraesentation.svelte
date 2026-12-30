<script lang="ts">
  import { reiseVerkehrsmittel } from '../../../../api/lib/reisetagebuch-karte';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { pageId } from '../../lib/pageSearch';
  import Schalter from '../ui/Schalter.svelte';
  import { reiseTagebuch } from '../../lib/reisetagebuchStore.svelte';
  import { folienDauer, praesentationsFolien, type Folie } from '../../lib/reisePraesentation';
  import { tagText } from '../../lib/reisetagebuch';
  import { autorenNamen } from '../../lib/reiseUebersicht';
  import { reiseFotoUrl } from '../../../../api/lib/reisetagebuch-model';

  /**
   * The diary as a slide show for evenings and assemblies: big text and photos on a dark
   * background, arrows, swipes or „Automatisch weiter“, in full screen if the device allows it.
   */

  interface Props {
    /** The query of the address the server renders for (`pageSearch.ts`). */
    search?: string;
  }
  let { search: rendered }: Props = $props();

  const store = reiseTagebuch.state;
  const id = untrack(() => pageId(rendered));
  let nummer = $state(0);
  let automatisch = $state(false);
  let vollbild = $state(false);
  let buehne = $state<HTMLElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;

  const tagebuch = $derived(store.data && store.data.id === id ? store.data : null);
  const folien = $derived<Folie[]>(tagebuch ? praesentationsFolien(tagebuch) : []);
  const folie = $derived(folien[Math.min(nummer, folien.length - 1)]);
  const zurueck = $derived(
    id ? `/leitendenbereich/reisetagebuch/tagebuch?id=${id}` : '/leitendenbereich/reisetagebuch'
  );

  onMount(() => {
    if (id !== null) void reiseTagebuch.load({ param: id });
    const vollbildGeaendert = () => (vollbild = document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', vollbildGeaendert);
    return () => document.removeEventListener('fullscreenchange', vollbildGeaendert);
  });

  onDestroy(() => clearTimeout(timer));

  function gehe(schritt: number): void {
    if (folien.length === 0) return;
    nummer = Math.max(0, Math.min(folien.length - 1, nummer + schritt));
  }

  // Automatically on after the time of the slide; it stops at the end
  $effect(() => {
    clearTimeout(timer);
    if (!automatisch || !folie || nummer >= folien.length - 1) return;
    timer = setTimeout(() => gehe(1), folienDauer(folie) * 1000);
  });

  function onkeydown(event: KeyboardEvent): void {
    const ziel = event.target instanceof HTMLElement ? event.target : null;
    // Fields keep all their keys; buttons, links and the switch keep Space and Enter
    // A focused video keeps its keys too (Space pauses, arrows seek)
    if (ziel?.closest('input, textarea, select, video')) return;
    if ((event.key === ' ' || event.key === 'Enter') && ziel?.closest('button, a, [role=switch]')) {
      return;
    }
    if (['ArrowRight', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      gehe(1);
    } else if (['ArrowLeft', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      gehe(-1);
    } else if (event.key === 'Home') {
      nummer = 0;
    } else if (event.key === 'End') {
      nummer = folien.length - 1;
    }
  }

  async function vollbildUmschalten(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await buehne?.requestFullscreen();
    } catch {
      // Some phones (iPhone) have no full screen for pages; the view still works
    }
  }

  function ontouchstart(event: TouchEvent): void {
    // Seeking in a video moves the finger sideways too; that is no swipe
    if (event.target instanceof HTMLVideoElement) {
      start = null;
      return;
    }
    const touch = event.touches[0];
    start = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function ontouchend(event: TouchEvent): void {
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) gehe(dx < 0 ? 1 : -1);
  }
</script>

<svelte:window {onkeydown} />

{#if id === null}
  <p class="p-6">
    Dieses Reisetagebuch gibt es nicht.
    <a class="text-link underline" href="/leitendenbereich/reisetagebuch">
      Zu deinen Reisetagebüchern
    </a>
  </p>
{:else if store.error && !tagebuch}
  <p class="p-6 text-danger" role="alert">
    {store.error}
    <a class="text-link underline" href={zurueck}>Zurück</a>
  </p>
{:else if !tagebuch || !folie}
  <p class="p-6" role="status">Präsentation wird geladen …</p>
{:else}
  <section
    bind:this={buehne}
    class="flex h-dvh flex-col bg-black text-white"
    aria-label={`Präsentation: ${tagebuch.titel}`}
  >
    <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-1 text-sm">
      <a href={zurueck} class="inline-flex min-h-11 items-center underline">Zurück</a>
      <div class="flex flex-wrap items-center gap-3">
        <div class="[&_*]:text-white">
          <Schalter label="Automatisch weiter" bind:checked={automatisch} />
        </div>
        <button type="button" class="min-h-11 underline" onclick={() => void vollbildUmschalten()}>
          {vollbild ? 'Vollbild beenden' : 'Vollbild'}
        </button>
      </div>
    </div>

    <div
      class="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4"
      role="group"
      aria-roledescription="Folie"
      aria-label={`Folie ${nummer + 1} von ${folien.length}`}
      {ontouchstart}
      {ontouchend}
    >
      {#if folie.art === 'titel'}
        <div class="max-w-4xl text-center">
          <h1 class="font-serif text-4xl font-semibold md:text-7xl [overflow-wrap:anywhere]">
            {folie.titel}
          </h1>
          {#if folie.zeitraum}<p class="mt-4 text-xl md:text-3xl">{folie.zeitraum}</p>{/if}
          {#if folie.beschreibung}
            <p class="mt-6 text-lg whitespace-pre-line text-white/80 md:text-2xl">
              {folie.beschreibung}
            </p>
          {/if}
        </div>
      {:else if folie.art === 'tag'}
        <div class="text-center">
          <p class="font-serif text-6xl font-semibold md:text-9xl">Tag {folie.nummer}</p>
          <p class="mt-4 text-xl md:text-4xl">{folie.text}</p>
        </div>
      {:else if folie.art === 'beitrag'}
        {@const unterwegs =
          folie.beitrag.art === 'unterwegs'
            ? reiseVerkehrsmittel(folie.beitrag.verkehrsmittel)
            : undefined}
        <div class="max-w-4xl">
          {#if unterwegs}
            <p class="mb-4 text-2xl md:text-4xl">
              <span aria-hidden="true">{unterwegs.icon}</span>
              {unterwegs.text}
            </p>
          {/if}
          {#if folie.beitrag.titel}
            <h2 class="font-serif text-3xl font-semibold md:text-6xl [overflow-wrap:anywhere]">
              {folie.beitrag.titel}
            </h2>
          {/if}
          <p class="mt-2 text-lg text-white/70 md:text-2xl">
            {[folie.beitrag.ort, autorenNamen(folie.beitrag)].filter(Boolean).join(' · ')}
          </p>
          {#if folie.beitrag.text}
            <p class="mt-6 text-xl whitespace-pre-line md:text-3xl [overflow-wrap:anywhere]">
              {folie.beitrag.text}
            </p>
          {/if}
        </div>
      {:else if folie.art === 'foto'}
        <figure class="flex h-full w-full flex-col items-center justify-center gap-2">
          {#key folie.foto.id}
            {#if folie.foto.video}
              <!-- svelte-ignore a11y_media_has_caption -->
              <video
                src={reiseFotoUrl(tagebuch.id, folie.foto.id, 'video')}
                poster={reiseFotoUrl(tagebuch.id, folie.foto.id, 'gross')}
                controls
                playsinline
                autoplay={automatisch}
                preload="metadata"
                width={folie.foto.breite}
                height={folie.foto.hoehe}
                class="min-h-0 max-w-full flex-1"
                aria-label={folie.beitrag.titel || `Video ${folie.nummer}`}
              ></video>
            {:else}
              <img
                src={reiseFotoUrl(tagebuch.id, folie.foto.id, 'gross')}
                alt={folie.beitrag.titel || `Foto ${folie.nummer}`}
                width={folie.foto.breite}
                height={folie.foto.hoehe}
                class="min-h-0 max-w-full flex-1 object-contain"
              />
            {/if}
          {/key}
          <figcaption class="text-center text-base text-white/80 md:text-xl">
            {[folie.beitrag.titel, folie.beitrag.ort, tagText(folie.beitrag.datum)]
              .filter(Boolean)
              .join(' · ')}
          </figcaption>
        </figure>
      {:else}
        <div class="text-center">
          <p class="font-serif text-5xl font-semibold md:text-8xl">Ende</p>
          <p class="mt-4 text-xl md:text-3xl">{folie.titel}</p>
        </div>
      {/if}

      <button
        type="button"
        class="absolute top-1/2 left-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-3xl disabled:opacity-30"
        aria-label="Vorherige Folie"
        disabled={nummer === 0}
        onclick={() => gehe(-1)}
      >
        ‹
      </button>
      <button
        type="button"
        class="absolute top-1/2 right-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-3xl disabled:opacity-30"
        aria-label="Nächste Folie"
        disabled={nummer >= folien.length - 1}
        onclick={() => gehe(1)}
      >
        ›
      </button>
    </div>
    <p class="px-3 pb-2 text-center text-sm text-white/70" aria-live="polite">
      {nummer + 1} / {folien.length}
    </p>
  </section>
{/if}
