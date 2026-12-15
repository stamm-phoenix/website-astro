<script lang="ts">
  import { onDestroy } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import FotoAnsicht from './FotoAnsicht.svelte';
  import { dauerText } from '../../lib/reiseVideoUpload';
  import ReaktionsLeiste from './ReaktionsLeiste.svelte';
  import KommentarBereich from './KommentarBereich.svelte';
  import type { ResonanzAktionen } from '../../lib/reisetagebuchResonanz';
  import { sendApi } from '../../lib/api';
  import { formatDateTime } from '../../lib/format';
  import { gesehenText, gruppiereNachTag, tagText } from '../../lib/reisetagebuch';
  import { beitragAutorenText } from '../../lib/reiseUebersicht';
  import {
    darfBeitragAendern,
    istBeitragAutor,
    reiseFotoUrl,
    siehtGesehen,
    type ReiseFotoGroesse,
    type ReiseBeitrag,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';
  import { reiseKategorie, reiseVerkehrsmittel } from '../../../../api/lib/reisetagebuch-karte';

  interface Props {
    tagebuch: ReiseTagebuch;
    onedit?: (beitrag: ReiseBeitrag) => void;
    /** URL of a photo; guests pass their own, with their key. */
    fotoUrl?: (fotoId: number, groesse: ReiseFotoGroesse) => string;
    /** Reports the posts seen on the screen; guests send their personal link with it. */
    meldeGesehen?: (beitraege: number[]) => Promise<unknown>;
    /** The large view offers the originals; not for guests. */
    originale?: boolean;
    /** Reacting and commenting; without it the timeline only shows. */
    resonanz?: ResonanzAktionen;
  }
  let {
    tagebuch,
    onedit,
    originale = true,
    resonanz,
    fotoUrl = (fotoId, groesse) => reiseFotoUrl(tagebuch.id, fotoId, groesse),
    meldeGesehen = (beitraege) =>
      sendApi('POST', `/intern/reisetagebuch/${tagebuch.id}/gesehen`, { beitraege }),
  }: Props = $props();

  const tage = $derived(gruppiereNachTag(tagebuch.beitraege));
  let ansicht = $state<{ beitragId: number; index: number } | null>(null);
  // The post is read anew from the diary, so reactions show at once
  const ansichtBeitrag = $derived(
    ansicht ? tagebuch.beitraege.find((b) => b.id === ansicht?.beitragId) : undefined
  );
  let offenGesehen = $state<number | null>(null);

  // Posts on the screen are reported once, together, after a short pause
  const gemeldet = new SvelteSet<number>();
  const warten = new SvelteSet<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observer: IntersectionObserver | undefined;

  function melde(): void {
    const beitraege = [...warten];
    warten.clear();
    if (beitraege.length === 0) return;
    for (const id of beitraege) gemeldet.add(id);
    meldeGesehen(beitraege).catch(() => {
      // Only an information for the authors; try again when the post is shown next time
      for (const id of beitraege) gemeldet.delete(id);
    });
  }

  function beobachte(element: HTMLElement, beitrag: ReiseBeitrag) {
    if (istBeitragAutor(beitrag, tagebuch.login) || typeof IntersectionObserver === 'undefined') {
      return;
    }
    observer ??= new IntersectionObserver(
      (eintraege) => {
        for (const eintrag of eintraege) {
          const id = Number((eintrag.target as HTMLElement).dataset.beitrag);
          if (eintrag.isIntersecting && !gemeldet.has(id)) warten.add(id);
        }
        clearTimeout(timer);
        if (warten.size > 0) timer = setTimeout(melde, 1500);
      },
      { threshold: 0.4 }
    );
    observer.observe(element);
    return {
      destroy: () => observer?.unobserve(element),
    };
  }

  onDestroy(() => {
    observer?.disconnect();
    clearTimeout(timer);
    melde();
  });

  function autorText(beitrag: ReiseBeitrag): string {
    return beitragAutorenText(beitrag, tagebuch.login);
  }
</script>

<ol class="space-y-10">
  {#each tage as tag (tag.datum)}
    <li aria-labelledby={`tag-${tag.datum}`}>
      <h3
        id={`tag-${tag.datum}`}
        class="mb-4 flex items-baseline gap-3 font-serif text-lg font-semibold text-brand-900"
      >
        <span class="rounded-full bg-[var(--color-dpsg-blue)] px-3 py-0.5 text-sm text-white">
          Tag {tag.nummer}
        </span>
        <span>{tagText(tag.datum)}</span>
      </h3>
      <ol class="space-y-6 border-l-2 border-neutral-300 pl-4 sm:pl-6">
        {#each tag.beitraege as beitrag (beitrag.id)}
          {@const unterwegs =
            beitrag.art === 'unterwegs' ? reiseVerkehrsmittel(beitrag.verkehrsmittel) : undefined}
          {@const kategorie = reiseKategorie(beitrag.kategorie)}
          <li>
            <article
              id={`beitrag-${beitrag.id}`}
              data-beitrag={beitrag.id}
              tabindex="-1"
              class="scroll-mt-24 space-y-3 rounded-lg p-4 {unterwegs
                ? 'surface-muted border border-dashed border-neutral-300'
                : 'card'}"
              aria-labelledby={`beitrag-${beitrag.id}-kopf`}
              use:beobachte={beitrag}
            >
              <header class="space-y-1" id={`beitrag-${beitrag.id}-kopf`}>
                {#if unterwegs}
                  <p
                    class="-ml-[45px] flex items-center gap-2 font-medium text-brand-900 sm:-ml-[53px]"
                  >
                    <span
                      class="inline-flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-[var(--color-dpsg-blue)] bg-surface"
                      aria-hidden="true"
                    >
                      {unterwegs.icon}
                    </span>
                    {unterwegs.text}
                  </p>
                {/if}
                {#if beitrag.titel}
                  <h4
                    class="font-serif text-lg font-semibold text-brand-900 [overflow-wrap:anywhere]"
                  >
                    {beitrag.titel}
                  </h4>
                {/if}
                <p class="flex flex-wrap gap-x-3 text-sm text-neutral-700">
                  {#if kategorie}
                    <span><span aria-hidden="true">{kategorie.icon}</span> {kategorie.name}</span>
                  {/if}
                  {#if beitrag.ort}
                    <span class="[overflow-wrap:anywhere]">
                      <svg
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        class="inline align-[-2px]"
                        aria-hidden="true"
                      >
                        <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle
                          cx="12"
                          cy="10"
                          r="2.5"
                        />
                      </svg>
                      {beitrag.ort}
                    </span>
                  {/if}
                  <span>{autorText(beitrag)}</span>
                </p>
              </header>
              {#if beitrag.text}
                <p class="whitespace-pre-line text-neutral-900 [overflow-wrap:anywhere]">
                  {beitrag.text}
                </p>
              {/if}
              {#if beitrag.fotos.length > 0}
                <ul
                  class="grid gap-1 {beitrag.fotos.length === 1
                    ? 'grid-cols-1'
                    : 'grid-cols-2 sm:grid-cols-3'}"
                  aria-label="Fotos"
                >
                  {#each beitrag.fotos as foto, index (foto.id)}
                    <li>
                      <button
                        type="button"
                        class="relative block w-full overflow-hidden rounded focus-visible:outline-2 focus-visible:outline-offset-2"
                        aria-label={`${foto.video ? 'Video' : 'Foto'} ${index + 1} von ${beitrag.fotos.length} ${foto.video ? 'abspielen' : 'groß zeigen'}`}
                        onclick={() => (ansicht = { beitragId: beitrag.id, index })}
                      >
                        <img
                          src={fotoUrl(foto.id, beitrag.fotos.length === 1 ? 'gross' : 'klein')}
                          alt=""
                          width={foto.breite}
                          height={foto.hoehe}
                          loading="lazy"
                          class="w-full object-cover {beitrag.fotos.length === 1
                            ? 'max-h-[32rem]'
                            : 'aspect-square'}"
                        />
                        {#if foto.video}
                          <span
                            class="absolute inset-0 flex items-center justify-center"
                            aria-hidden="true"
                          >
                            <span class="rounded-full bg-black/60 px-4 py-2 text-lg text-white">
                              ▶ {dauerText(foto.video.dauerMs)}
                            </span>
                          </span>
                        {/if}
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
              {#if resonanz}
                <ReaktionsLeiste
                  id={`beitrag-${beitrag.id}-reaktionen`}
                  namenZeigen={siehtGesehen(tagebuch.rolle)}
                  reaktionen={beitrag.reaktionen.filter((r) => r.fotoId === null)}
                  onreagiere={(emoji) =>
                    resonanz.reagiere({ beitragId: beitrag.id, fotoId: null, emoji })}
                />
                <KommentarBereich
                  id={`beitrag-${beitrag.id}`}
                  kommentare={beitrag.kommentare.filter((k) => k.fotoId === null)}
                  onsenden={(text) =>
                    resonanz.kommentiere({ beitragId: beitrag.id, fotoId: null, text })}
                  onloeschen={(id) => resonanz.loescheKommentar(id)}
                />
              {/if}
              {#if beitrag.gesehen || darfBeitragAendern(tagebuch.rolle, beitrag, tagebuch.login)}
                <footer
                  class="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-2 text-sm"
                >
                  {#if beitrag.gesehen}
                    <div class="min-w-0">
                      {#if beitrag.gesehen.length === 0}
                        <p class="text-neutral-700">{gesehenText([])}</p>
                      {:else}
                        <button
                          type="button"
                          class="min-h-11 text-left text-neutral-700 underline underline-offset-2"
                          aria-expanded={offenGesehen === beitrag.id}
                          aria-controls={`beitrag-${beitrag.id}-gesehen`}
                          onclick={() =>
                            (offenGesehen = offenGesehen === beitrag.id ? null : beitrag.id)}
                        >
                          {gesehenText(beitrag.gesehen.map((g) => g.name))}
                        </button>
                      {/if}
                      {#if offenGesehen === beitrag.id}
                        <ul
                          id={`beitrag-${beitrag.id}-gesehen`}
                          class="mt-1 space-y-0.5 text-neutral-700"
                        >
                          {#each beitrag.gesehen as g (g.name + g.am)}
                            <li>{g.name} · {formatDateTime(g.am)}</li>
                          {/each}
                        </ul>
                      {/if}
                    </div>
                  {/if}
                  {#if darfBeitragAendern(tagebuch.rolle, beitrag, tagebuch.login)}
                    <button
                      type="button"
                      class="text-link min-h-11 font-medium underline"
                      onclick={() => onedit?.(beitrag)}
                    >
                      Beitrag bearbeiten
                    </button>
                  {/if}
                </footer>
              {/if}
            </article>
          </li>
        {/each}
      </ol>
    </li>
  {/each}
</ol>

{#if ansicht && ansichtBeitrag}
  <FotoAnsicht
    {fotoUrl}
    {originale}
    {resonanz}
    namenZeigen={siehtGesehen(tagebuch.rolle)}
    beitrag={ansichtBeitrag}
    fotos={ansichtBeitrag.fotos}
    index={Math.min(ansicht.index, ansichtBeitrag.fotos.length - 1)}
    titel={ansichtBeitrag.titel || tagText(ansichtBeitrag.datum)}
    onclose={() => (ansicht = null)}
  />
{/if}
