<script lang="ts">
  import { untrack } from 'svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import GermanDateInput from '../ui/GermanDateInput.svelte';
  import OrtFeld from './OrtFeld.svelte';
  import { errorMessage, fetchApi, sendApi } from '../../lib/api';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { todayIso } from '../../lib/format';
  import { vorschlagDatum, vorschlagPosition, type FotoAngaben } from '../../lib/reisetagebuch';
  import { ladeReiseFotoHoch, leseFotoAngaben } from '../../lib/reiseFotoUpload';
  import {
    REISE_FOTOS_PRO_BEITRAG,
    reiseFotoUrl,
    type ReiseBeitrag,
    type ReiseFoto,
    type ReiseOrt,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    tagebuch: ReiseTagebuch;
    /** The post to change, `null` for a new one; `undefined` keeps the dialog closed. */
    beitrag: ReiseBeitrag | null | undefined;
    onclose: () => void;
    onsaved: (tagebuch: ReiseTagebuch, text: string) => void;
  }
  let { tagebuch, beitrag, onclose, onsaved }: Props = $props();

  interface Bild {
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
  }

  const dialog = createDialogForm();
  const open = $derived(beitrag !== undefined);
  let bilder = $state<Bild[]>([]);
  let datum = $state('');
  let titel = $state('');
  let text = $state('');
  let ort = $state('');
  let lat = $state<number | null>(null);
  let lon = $state<number | null>(null);
  /** Changed by the person: the photos no longer suggest a day or a place. */
  let datumGewaehlt = $state(false);
  let ortGewaehlt = $state(false);
  let anfang = $state('');
  let fotoFehler = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let zaehler = 0;

  const stand = $derived(
    JSON.stringify([datum, titel, text, ort, lat, lon, bilder.map((b) => b.foto?.id ?? b.key)])
  );
  const laedt = $derived(bilder.some((b) => b.status === 'lesen' || b.status === 'hochladen'));
  const fehlgeschlagen = $derived(bilder.some((b) => b.status === 'fehler'));

  $effect(() => {
    if (!open) return;
    const b = beitrag ?? null;
    untrack(() => beginne(b));
  });

  function beginne(b: ReiseBeitrag | null): void {
    bilder = (b?.fotos ?? []).map((foto) => ({
      key: `f${foto.id}`,
      status: 'fertig',
      vorschau: reiseFotoUrl(tagebuch.id, foto.id, 'klein'),
      foto,
      neu: false,
    }));
    datum = b?.datum ?? todayIso();
    titel = b?.titel ?? '';
    text = b?.text ?? '';
    ort = b?.ort ?? '';
    lat = b?.lat ?? null;
    lon = b?.lon ?? null;
    datumGewaehlt = !!b;
    ortGewaehlt = !!b;
    fotoFehler = null;
    dialog.reset();
    anfang = JSON.stringify([
      datum,
      titel,
      text,
      ort,
      lat,
      lon,
      bilder.map((x) => x.foto?.id ?? x.key),
    ]);
  }

  /** Fills day and place from the camera data while the person has not chosen them. */
  async function uebernimmVorschlaege(): Promise<void> {
    const angaben = bilder.flatMap((b) => (b.angaben ? [b.angaben] : []));
    if (!datumGewaehlt) datum = vorschlagDatum(angaben, todayIso());
    const position = vorschlagPosition(angaben);
    if (ortGewaehlt || !position || lat !== null) return;
    lat = position.lat;
    lon = position.lon;
    try {
      const { ort: gefunden } = await fetchApi<{ ort: ReiseOrt | null }>(
        `/intern/reisetagebuch/orte?lat=${position.lat}&lon=${position.lon}`
      );
      if (!ortGewaehlt && gefunden && lat === position.lat && lon === position.lon) {
        ort = gefunden.name;
      }
    } catch {
      // Without a name the point stays on the map; the person may still type one
    }
  }

  async function ladeHoch(bild: Bild): Promise<void> {
    if (!bild.file || !bild.angaben) return;
    bild.status = 'hochladen';
    bild.fehler = undefined;
    bild.abbruch = new AbortController();
    try {
      bild.foto = await ladeReiseFotoHoch(
        tagebuch.id,
        bild.file,
        bild.angaben,
        bild.abbruch.signal
      );
      bild.status = 'fertig';
    } catch (e) {
      if (bild.abbruch?.signal.aborted) return;
      bild.status = 'fehler';
      bild.fehler = errorMessage(e, 'Hochladen fehlgeschlagen. Versuche es noch einmal.');
    }
  }

  async function waehleFotos(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    fotoFehler = null;
    const frei = REISE_FOTOS_PRO_BEITRAG - bilder.length;
    const liste = [...files].slice(0, Math.max(0, frei));
    if (files.length > liste.length) {
      fotoFehler = `Ein Beitrag hat höchstens ${REISE_FOTOS_PRO_BEITRAG} Fotos. Die übrigen wurden nicht übernommen.`;
    }
    const neue: Bild[] = liste.map((file) => ({
      key: `n${++zaehler}`,
      status: 'lesen',
      vorschau: URL.createObjectURL(file),
      file,
      neu: true,
    }));
    bilder = [...bilder, ...neue];
    // Proxies of the state, so the uploads update what is shown
    const eintraege = bilder.slice(-neue.length);
    await Promise.all(
      eintraege.map(async (bild) => {
        bild.angaben = await leseFotoAngaben(bild.file!);
      })
    );
    void uebernimmVorschlaege();
    // Two at a time: fast on Wi-Fi, without choking a weak mobile connection
    const warteschlange = [...eintraege];
    const arbeiter = async () => {
      for (let bild = warteschlange.shift(); bild; bild = warteschlange.shift()) {
        if (bilder.includes(bild)) await ladeHoch(bild);
      }
    };
    await Promise.all([arbeiter(), arbeiter()]);
  }

  function verwerfe(bild: Bild): void {
    bild.abbruch?.abort();
    if (bild.neu && bild.foto) {
      void sendApi('DELETE', `/intern/reisetagebuch/${tagebuch.id}/fotos/${bild.foto.id}`).catch(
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

  function schliessen(gespeichert: boolean): void {
    for (const bild of bilder) {
      if (gespeichert) {
        if (bild.file) URL.revokeObjectURL(bild.vorschau);
      } else {
        verwerfe(bild);
      }
    }
    bilder = [];
  }

  async function save(): Promise<void> {
    if (laedt) return;
    if (fehlgeschlagen) {
      dialog.invalid({
        fotos: 'Ein Foto ist nicht hochgeladen. Versuch es noch einmal oder entferne es.',
      });
      return;
    }
    const fotos = bilder.flatMap((b) => (b.foto ? [b.foto.id] : []));
    if (!titel.trim() && !text.trim() && fotos.length === 0) {
      dialog.invalid({ text: 'Bitte schreib einen Text oder füge Fotos hinzu.' });
      return;
    }
    const body = { datum, titel, text, ort, lat, lon, fotos };
    const bisher = beitrag ?? null;
    await dialog.run(
      async () => {
        const neu = bisher
          ? await sendApi<ReiseTagebuch>(
              'PATCH',
              `/intern/reisetagebuch/${tagebuch.id}/beitraege/${bisher.id}`,
              { ...body, etag: bisher.etag }
            )
          : (
              await sendApi<{ id: number; tagebuch: ReiseTagebuch }>(
                'POST',
                `/intern/reisetagebuch/${tagebuch.id}/beitraege`,
                body
              )
            ).tagebuch;
        schliessen(true);
        onsaved(neu, bisher ? 'Beitrag gespeichert.' : 'Beitrag veröffentlicht.');
      },
      bisher
        ? 'Der Beitrag wurde nicht gespeichert. Deine Eingaben und Fotos bleiben stehen; versuche es noch einmal.'
        : 'Der Beitrag wurde nicht veröffentlicht. Deine Eingaben und Fotos bleiben stehen; versuche es noch einmal.'
    );
  }

  async function remove(): Promise<void> {
    const bisher = beitrag;
    if (!bisher) return;
    await dialog.run(async () => {
      const neu = await sendApi<ReiseTagebuch>(
        'DELETE',
        `/intern/reisetagebuch/${tagebuch.id}/beitraege/${bisher.id}`,
        undefined,
        { etag: bisher.etag }
      );
      schliessen(true);
      onsaved(neu, 'Beitrag gelöscht.');
    }, 'Der Beitrag wurde nicht gelöscht. Lade die Seite neu und versuche es noch einmal.');
  }

  function statusText(bild: Bild): string {
    if (bild.status === 'lesen') return 'Wird vorbereitet …';
    if (bild.status === 'hochladen') return 'Wird hochgeladen …';
    return bild.fehler ?? '';
  }
</script>

<EditDialog
  {open}
  title={beitrag ? 'Beitrag bearbeiten' : 'Beitrag schreiben'}
  submitLabel={beitrag ? 'Änderungen speichern' : 'Beitrag veröffentlichen'}
  busyLabel={beitrag ? 'Wird gespeichert …' : 'Wird veröffentlicht …'}
  busy={dialog.state.busy}
  submitDisabled={laedt}
  error={dialog.state.fields.form || dialog.state.error}
  dirty={stand !== anfang}
  rescueKey={`reise-beitrag:${beitrag?.id ?? 'neu'}`}
  rescueVersion={beitrag?.etag}
  ondelete={beitrag ? remove : undefined}
  deleteLabel="Beitrag löschen"
  deleteTitle={beitrag ? `Beitrag „${beitrag.titel || 'ohne Titel'}“ löschen?` : undefined}
  deleteQuestion="Der Beitrag und seine Fotos werden für alle gelöscht."
  onsubmit={save}
  onclose={() => {
    schliessen(false);
    onclose();
  }}
>
  <fieldset class="space-y-2">
    <legend class="form-label">
      Fotos <span class="font-normal text-neutral-700">(optional)</span>
    </legend>
    {#if bilder.length > 0}
      <ul class="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Fotos des Beitrags">
        {#each bilder as bild, index (bild.key)}
          <li class="space-y-1">
            <div class="relative">
              <img
                src={bild.vorschau}
                alt={`Foto ${index + 1}`}
                width="160"
                height="160"
                class="aspect-square w-full rounded object-cover {bild.status === 'fertig'
                  ? ''
                  : 'opacity-60'}"
              />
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
              {#if bild.status === 'fehler'}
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
      accept="image/*"
      multiple
      class="sr-only"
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
      {bilder.length === 0 ? 'Fotos hinzufügen' : 'Weitere Fotos hinzufügen'}
    </button>
    {#if fotoFehler}<p class="text-sm text-neutral-800" role="status">{fotoFehler}</p>{/if}
    {#if dialog.state.fields.fotos}
      <p class="text-sm text-danger">{dialog.state.fields.fotos}</p>
    {/if}
  </fieldset>

  <FormField id="reise-datum" label="Tag" error={dialog.state.fields.datum}>
    {#snippet children(attrs)}
      <GermanDateInput
        id={attrs.id}
        aria-invalid={attrs['aria-invalid']}
        aria-describedby={attrs['aria-describedby']}
        value={datum}
        required
        onchange={(value) => {
          datum = value;
          datumGewaehlt = true;
          dialog.clearField('datum');
        }}
      />
    {/snippet}
  </FormField>

  <OrtFeld
    id="reise-ort"
    bind:ort
    bind:lat
    bind:lon
    error={dialog.state.fields.ort || dialog.state.fields.lat || dialog.state.fields.lon}
    onedit={() => (ortGewaehlt = true)}
  />

  <FormField id="reise-beitrag-titel" label="Titel" optional error={dialog.state.fields.titel}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength="200"
        placeholder="z. B. Angekommen am Zeltplatz"
        bind:value={titel}
      />
    {/snippet}
  </FormField>

  <FormField id="reise-text" label="Text" optional error={dialog.state.fields.text}>
    {#snippet children(attrs)}
      <textarea
        {...attrs}
        class="form-input min-h-32"
        maxlength="10000"
        placeholder="Was habt ihr heute erlebt?"
        bind:value={text}
        oninput={() => dialog.clearField('text')}></textarea>
    {/snippet}
  </FormField>
</EditDialog>
