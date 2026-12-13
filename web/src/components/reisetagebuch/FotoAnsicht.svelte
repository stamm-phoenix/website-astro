<script lang="ts">
  import { onMount } from 'svelte';
  import ReaktionsLeiste from './ReaktionsLeiste.svelte';
  import KommentarBereich from './KommentarBereich.svelte';
  import type { ResonanzAktionen } from '../../lib/reisetagebuchResonanz';
  import type {
    ReiseBeitrag,
    ReiseFoto,
    ReiseFotoGroesse,
  } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** URL of a photo in one size. */
    fotoUrl: (fotoId: number, groesse: ReiseFotoGroesse) => string;
    /** Offers the original with its camera data; not for guests. */
    originale?: boolean;
    fotos: ReiseFoto[];
    index: number;
    /** The post of the photos, with its reactions and comments. */
    beitrag?: ReiseBeitrag;
    /** Reacting and commenting on each photo; without it the view only shows. */
    resonanz?: ResonanzAktionen;
    /** Shows who reacted with which emoji; for the people who write. */
    namenZeigen?: boolean;
    /** What the photos belong to, e.g. the title of the post. */
    titel: string;
    onclose: () => void;
  }
  let {
    fotoUrl,
    originale = true,
    fotos,
    index,
    beitrag,
    resonanz,
    namenZeigen = false,
    titel,
    onclose,
  }: Props = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  // svelte-ignore state_referenced_locally
  let aktuell = $state(index);
  let start: { x: number; y: number } | null = null;
  // A photo removed meanwhile (the post came back with fewer) shows the last one
  const foto = $derived(fotos[Math.min(aktuell, fotos.length - 1)]);

  $effect(() => {
    if (fotos.length === 0) dialog?.close();
    else if (aktuell > fotos.length - 1) aktuell = fotos.length - 1;
  });

  onMount(() => {
    dialog?.showModal();
  });

  function blaettern(schritt: number): void {
    aktuell = (aktuell + schritt + fotos.length) % fotos.length;
  }

  function onkeydown(event: KeyboardEvent): void {
    // Arrows in the comment field move the cursor, not the photo
    const ziel = event.target;
    if (
      ziel instanceof HTMLTextAreaElement ||
      ziel instanceof HTMLInputElement ||
      ziel instanceof HTMLVideoElement
    ) {
      return;
    }
    if (event.key === 'ArrowRight') blaettern(1);
    else if (event.key === 'ArrowLeft') blaettern(-1);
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
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) blaettern(dx < 0 ? 1 : -1);
  }
</script>

<dialog
  bind:this={dialog}
  class="m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0 text-white backdrop:bg-black"
  aria-label={`Fotos: ${titel}`}
  {onkeydown}
  onclose={() => onclose()}
>
  {#if foto}
    <div class="flex h-full flex-col">
      <div class="flex items-center justify-between gap-2 p-2">
        <p class="px-2 text-sm" aria-live="polite">
          {foto.video ? 'Video' : 'Foto'}
          {aktuell + 1} von {fotos.length}
        </p>
        <div class="flex items-center gap-1">
          {#if originale}
            <a
              class="inline-flex min-h-11 items-center rounded px-3 text-sm underline"
              href={`${fotoUrl(foto.id, 'original')}&download=1`}
              download
            >
              Original laden
            </a>
          {/if}
          <button
            type="button"
            class="inline-flex min-h-11 min-w-11 items-center justify-center rounded text-2xl"
            aria-label="Schließen"
            onclick={() => dialog?.close()}
          >
            ×
          </button>
        </div>
      </div>
      <div
        class="relative flex min-h-0 flex-1 items-center justify-center"
        role="group"
        aria-label="Foto, zum Blättern wischen"
        {ontouchstart}
        {ontouchend}
      >
        {#key foto.id}
          {#if foto.video}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video
              src={fotoUrl(foto.id, 'video')}
              poster={fotoUrl(foto.id, 'gross')}
              controls
              playsinline
              preload="metadata"
              width={foto.breite}
              height={foto.hoehe}
              class="max-h-full max-w-full"
              aria-label={`Video ${aktuell + 1} von ${fotos.length}`}
            ></video>
          {:else}
            <img
              src={fotoUrl(foto.id, 'gross')}
              alt={`Foto ${aktuell + 1} von ${fotos.length}`}
              width={foto.breite}
              height={foto.hoehe}
              class="max-h-full max-w-full object-contain"
            />
          {/if}
        {/key}
        {#if fotos.length > 1}
          <button
            type="button"
            class="absolute top-1/2 left-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-2xl"
            aria-label="Vorheriges Foto"
            onclick={() => blaettern(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            class="absolute top-1/2 right-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-2xl"
            aria-label="Nächstes Foto"
            onclick={() => blaettern(1)}
          >
            ›
          </button>
        {/if}
      </div>
      {#if beitrag && resonanz}
        {@const bildFoto = foto}
        <div class="max-h-[45dvh] space-y-2 overflow-y-auto border-t border-white/20 p-3">
          <ReaktionsLeiste
            dunkel
            id={`foto-${bildFoto.id}-reaktionen`}
            {namenZeigen}
            reaktionen={beitrag.reaktionen.filter((r) => r.fotoId === bildFoto.id)}
            onreagiere={(emoji) =>
              resonanz.reagiere({ beitragId: beitrag.id, fotoId: bildFoto.id, emoji })}
          />
          {#key bildFoto.id}
            <KommentarBereich
              dunkel
              id={`foto-${bildFoto.id}`}
              kommentare={beitrag.kommentare.filter((k) => k.fotoId === bildFoto.id)}
              onsenden={(text) =>
                resonanz.kommentiere({ beitragId: beitrag.id, fotoId: bildFoto.id, text })}
              onloeschen={(id) => resonanz.loescheKommentar(id)}
            />
          {/key}
        </div>
      {/if}
    </div>
  {/if}
</dialog>
