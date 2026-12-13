<script lang="ts" module>
  import type { FotoAngaben } from '../../lib/reisetagebuch';
  import type { ReiseFoto } from '../../../../api/lib/reisetagebuch-model';

  /** A photo of the post being written: on the post already, or chosen and uploaded now. */
  export interface Bild {
    key: string;
    status: 'lesen' | 'hochladen' | 'fertig' | 'fehler';
    vorschau: string;
    /** Set once uploaded, or for a photo already on the post. */
    foto?: ReiseFoto;
    file?: File;
    angaben?: FotoAngaben;
    fehler?: string;
    /** Uploaded in this dialog, so closing without saving deletes it again. */
    neu: boolean;
    abbruch?: AbortController;
    /** Set for a video: its still image and length, read in the browser. */
    video?: VideoInfo;
    /** Share of a video already sent, 0 to 1. */
    fortschritt?: number;
    /** The file can never be uploaded (too large, wrong format); no retry. */
    endgueltig?: boolean;
  }
</script>

<script lang="ts">
  import { errorMessage, sendApi } from '../../lib/api';
  import { FotoZuGross, ladeReiseFotoHoch, leseFotoAngaben } from '../../lib/reiseFotoUpload';
  import {
    KeinVideoFormat,
    VideoZuGross,
    dauerText,
    istVideo,
    ladeReiseVideoHoch,
    videoAngaben,
    videoInfo,
    type VideoInfo,
  } from '../../lib/reiseVideoUpload';
  import { REISE_FOTOS_PRO_BEITRAG } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    tagebuchId: number;
    bilder: Bild[];
    /** Message of the form for the photos, e.g. a failed upload when saving. */
    error?: string;
    /** The camera data of newly chosen photos is read. */
    onangaben: () => void;
  }
  let { tagebuchId, bilder = $bindable(), error, onangaben }: Props = $props();

  let input = $state<HTMLInputElement | null>(null);
  let hinweis = $state<string | null>(null);
  let zaehler = 0;
  /** A chosen video whose picture the browser cannot show, so it took no still image. */
  const ohneStandbild = $derived(bilder.some((bild) => bild.video?.keinBild));

  // Two uploads at a time: fast on Wi-Fi, without choking a weak mobile connection
  let freieUploads = 2;
  const wartendeUploads: (() => void)[] = [];

  async function imTakt(arbeit: () => Promise<void>): Promise<void> {
    if (freieUploads > 0) freieUploads--;
    else await new Promise<void>((resolve) => wartendeUploads.push(resolve));
    try {
      await arbeit();
    } finally {
      const naechster = wartendeUploads.shift();
      if (naechster) naechster();
      else freieUploads++;
    }
  }

  async function ladeHoch(bild: Bild): Promise<void> {
    if (!bild.file || !bild.angaben) return;
    bild.status = 'hochladen';
    bild.fehler = undefined;
    bild.abbruch = new AbortController();
    try {
      bild.foto = bild.video
        ? await ladeReiseVideoHoch(
            tagebuchId,
            bild.file,
            bild.angaben,
            bild.video,
            (anteil) => (bild.fortschritt = anteil),
            bild.abbruch.signal
          )
        : await ladeReiseFotoHoch(tagebuchId, bild.file, bild.angaben, bild.abbruch.signal);
      bild.status = 'fertig';
    } catch (e) {
      if (bild.abbruch?.signal.aborted) return;
      bild.status = 'fehler';
      // Too large or a format the site takes not: retrying cannot help
      bild.endgueltig =
        e instanceof FotoZuGross || e instanceof VideoZuGross || e instanceof KeinVideoFormat;
      bild.fehler = bild.endgueltig
        ? `${(e as Error).message} Entferne die Datei.`
        : errorMessage(e, 'Hochladen fehlgeschlagen. Versuche es noch einmal.');
    }
  }

  async function waehleFotos(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    hinweis = null;
    const frei = REISE_FOTOS_PRO_BEITRAG - bilder.length;
    const liste = [...files].slice(0, Math.max(0, frei));
    if (files.length > liste.length) {
      hinweis = `Ein Beitrag hat höchstens ${REISE_FOTOS_PRO_BEITRAG} Fotos und Videos. Die übrigen wurden nicht übernommen.`;
    }
    if (liste.length === 0) return;
    const neue: Bild[] = liste.map((file) => ({
      key: `n${++zaehler}`,
      status: 'lesen',
      // A video shows its still image once the browser has taken it
      vorschau: istVideo(file) ? '' : URL.createObjectURL(file),
      file,
      neu: true,
    }));
    bilder = [...bilder, ...neue];
    // Proxies of the state, so the uploads update what is shown
    const eintraege = bilder.slice(bilder.length - neue.length);
    // Camera data first: day and place are suggested without waiting for the videos' stills
    const angaben = eintraege.map(async (bild) => {
      const file = bild.file!;
      bild.angaben = istVideo(file) ? videoAngaben(file) : await leseFotoAngaben(file);
    });
    void Promise.all(angaben).then(() => onangaben());
    const bereit = eintraege.map(async (bild, index) => {
      await angaben[index];
      const file = bild.file!;
      if (!istVideo(file)) return;
      bild.video = await videoInfo(file, () => bilder.includes(bild));
      if (bild.video.standbild) bild.vorschau = URL.createObjectURL(bild.video.standbild);
    });
    // Each file goes up as soon as it is ready; photos need not wait for the videos
    await Promise.all(
      eintraege.map(async (bild, index) => {
        await bereit[index];
        await imTakt(async () => {
          if (bilder.includes(bild)) await ladeHoch(bild);
        });
      })
    );
  }

  function verwerfe(bild: Bild): void {
    bild.abbruch?.abort();
    if (bild.neu && bild.foto) {
      void sendApi('DELETE', `/intern/reisetagebuch/${tagebuchId}/fotos/${bild.foto.id}`).catch(
        () => undefined
      );
    }
    if (bild.file) URL.revokeObjectURL(bild.vorschau);
  }

  function entferne(index: number): void {
    const [bild] = bilder.splice(index, 1);
    if (bild) verwerfe(bild);
  }

  function nachVorn(index: number): void {
    if (index <= 0) return;
    const [bild] = bilder.splice(index, 1);
    if (bild) bilder.splice(index - 1, 0, bild);
  }

  /**
   * Ends the dialog: after saving only the previews are released; without saving the photos
   * uploaded now are deleted again, except those in `behalten`.
   */
  export function schliessen(gespeichert: boolean, behalten: Bild[] = []): void {
    for (const bild of bilder) {
      if (behalten.includes(bild)) continue;
      if (gespeichert) {
        if (bild.file) URL.revokeObjectURL(bild.vorschau);
      } else {
        verwerfe(bild);
      }
    }
    hinweis = null;
  }

  function statusText(bild: Bild): string {
    if (bild.status === 'lesen') return 'Wird vorbereitet …';
    if (bild.status === 'hochladen') {
      return bild.fortschritt === undefined
        ? 'Wird hochgeladen …'
        : `Wird hochgeladen … ${Math.round(bild.fortschritt * 100)} %`;
    }
    return bild.fehler ?? '';
  }
</script>

<fieldset class="space-y-2">
  <legend class="form-label">
    Fotos und Videos <span class="font-normal text-neutral-700">(optional)</span>
  </legend>
  {#if bilder.length > 0}
    <ul class="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Fotos des Beitrags">
      {#each bilder as bild, index (bild.key)}
        <li class="space-y-1">
          <div class="relative">
            {#if bild.vorschau}
              <img
                src={bild.vorschau}
                alt={`${bild.video || bild.foto?.video ? 'Video' : 'Foto'} ${index + 1}`}
                width="160"
                height="160"
                class="aspect-square w-full rounded object-cover {bild.status === 'fertig'
                  ? ''
                  : 'opacity-60'}"
              />
            {:else}
              <div
                class="flex aspect-square w-full items-center justify-center rounded bg-neutral-800 text-sm text-white"
              >
                {bild.video?.keinBild ? 'Kein Standbild' : `Video ${index + 1}`}
              </div>
            {/if}
            {#if bild.video || bild.foto?.video}
              <span
                class="absolute right-1 bottom-1 rounded bg-black/60 px-1.5 text-xs text-white"
                aria-hidden="true"
              >
                ▶ {dauerText(bild.foto?.video?.dauerMs ?? bild.video?.dauerMs ?? null)}
              </span>
            {/if}
            {#if index === 0}
              <span class="absolute top-1 left-1 rounded bg-black/60 px-1.5 text-xs text-white">
                Titelbild
              </span>
            {/if}
          </div>
          {#if bild.status !== 'fertig'}
            <p
              class="text-xs {bild.status === 'fehler' ? 'text-danger' : 'text-neutral-700'}"
              role="status"
            >
              {statusText(bild)}
            </p>
          {/if}
          <div class="flex flex-wrap gap-x-2 text-sm">
            {#if bild.status === 'fehler' && !bild.endgueltig}
              <button
                type="button"
                class="text-link min-h-11 underline"
                onclick={() => void ladeHoch(bild)}
              >
                Nochmal
              </button>
            {/if}
            {#if index > 0}
              <button
                type="button"
                class="text-link min-h-11 underline"
                aria-label={`Foto ${index + 1} nach vorn`}
                onclick={() => nachVorn(index)}
              >
                Nach vorn
              </button>
            {/if}
            <button
              type="button"
              class="min-h-11 text-danger underline"
              aria-label={`Foto ${index + 1} entfernen`}
              onclick={() => entferne(index)}
            >
              Entfernen
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  <input
    bind:this={input}
    id="reise-fotos"
    type="file"
    accept="image/*,video/*"
    multiple
    class="sr-only"
    disabled={bilder.length >= REISE_FOTOS_PRO_BEITRAG}
    onchange={(event) => {
      const target = event.currentTarget;
      void waehleFotos(target.files);
      target.value = '';
    }}
  />
  <button
    type="button"
    class="surface-muted flex min-h-16 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-neutral-300 px-4 font-medium text-brand-900"
    disabled={bilder.length >= REISE_FOTOS_PRO_BEITRAG}
    onclick={() => input?.click()}
  >
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
    {bilder.length === 0 ? 'Fotos oder Videos hinzufügen' : 'Weitere hinzufügen'}
  </button>
  {#if hinweis}<p class="text-sm text-neutral-800" role="status">{hinweis}</p>{/if}
  {#if ohneStandbild}
    <p class="text-sm text-neutral-800" role="status">
      Ein Video mit „Kein Standbild“ kann dieser Browser nicht zeigen. Es wird trotzdem gespeichert.
      Lädst du es in einem anderen Browser oder vom Handy hoch, bekommt es ein Standbild.
    </p>
  {/if}
  {#if error}<p class="text-sm text-danger">{error}</p>{/if}
</fieldset>
