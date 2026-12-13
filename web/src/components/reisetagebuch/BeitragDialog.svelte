<script lang="ts">
  import { untrack } from 'svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import GermanDateInput from '../ui/GermanDateInput.svelte';
  import BeitragFotos, { type Bild } from './BeitragFotos.svelte';
  import OrtFeld from './OrtFeld.svelte';
  import { fetchApi, sendApi } from '../../lib/api';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { todayIso } from '../../lib/format';
  import { vorschlagDatum, vorschlagPosition } from '../../lib/reisetagebuch';
  import { reiseTagebuch } from '../../lib/reisetagebuchStore.svelte';
  import {
    reiseFotoUrl,
    type ReiseBeitrag,
    type ReiseOrt,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';
  import {
    REISE_KATEGORIEN,
    REISE_VERKEHRSMITTEL,
    type ReiseKategorie,
    type ReiseVerkehrsmittel,
  } from '../../../../api/lib/reisetagebuch-karte';

  interface Props {
    tagebuch: ReiseTagebuch;
    /** The post to change, `null` for a new one; `undefined` keeps the dialog closed. */
    beitrag: ReiseBeitrag | null | undefined;
    onclose: () => void;
    onsaved: (tagebuch: ReiseTagebuch, text: string) => void;
  }
  let { tagebuch, beitrag, onclose, onsaved }: Props = $props();

  const dialog = createDialogForm();
  const open = $derived(beitrag !== undefined);
  /** The version of the post being changed; a reload after a conflict replaces it. */
  let basis = $state<ReiseBeitrag | null>(null);
  let fotoListe = $state<BeitragFotos | null>(null);
  let bilder = $state<Bild[]>([]);
  let datum = $state('');
  let titel = $state('');
  let text = $state('');
  let ort = $state('');
  let lat = $state<number | null>(null);
  let lon = $state<number | null>(null);
  let land = $state<string | null>(null);
  let kategorie = $state<ReiseKategorie | ''>('');
  let verkehrsmittel = $state<ReiseVerkehrsmittel | ''>('');
  /** Changed by the person: the photos no longer suggest a day or a place. */
  let datumGewaehlt = $state(false);
  let ortGewaehlt = $state(false);
  let anfang = $state('');

  const stand = $derived(
    JSON.stringify([
      datum,
      titel,
      text,
      ort,
      lat,
      lon,
      kategorie,
      verkehrsmittel,
      bilder.map((b) => b.foto?.id ?? b.key),
    ])
  );
  const laedt = $derived(bilder.some((b) => b.status === 'lesen' || b.status === 'hochladen'));
  const fehlgeschlagen = $derived(bilder.some((b) => b.status === 'fehler'));

  $effect(() => {
    if (!open) return;
    const b = beitrag ?? null;
    untrack(() => beginne(b));
  });

  function beginne(b: ReiseBeitrag | null): void {
    basis = b;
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
    land = b?.land ?? null;
    kategorie = b?.kategorie ?? '';
    verkehrsmittel = b?.verkehrsmittel ?? '';
    datumGewaehlt = !!b;
    ortGewaehlt = !!b;
    dialog.reset();
    anfang = stand;
  }

  /**
   * After a conflict: shows the current version of the post. Photos uploaded in this dialog stay,
   * so nobody has to upload them again.
   */
  async function neuLaden(): Promise<boolean> {
    const id = basis?.id;
    if (id === undefined) return false;
    const hochgeladen = bilder.filter((b) => b.neu);
    await reiseTagebuch.load({ param: tagebuch.id, force: true });
    const aktuell = reiseTagebuch.state.data?.beitraege.find((b) => b.id === id);
    if (!aktuell) {
      dialog.fail(
        null,
        'Der Beitrag wurde inzwischen gelöscht. Kopiere deinen Text, bevor du das Fenster schließt.'
      );
      return false;
    }
    beginne(aktuell);
    bilder = [...bilder, ...hochgeladen];
    return true;
  }

  /** Fills day and place from the camera data while the person has not chosen them. */
  async function uebernimmVorschlaege(): Promise<void> {
    const angaben = bilder.flatMap((b) => (b.angaben ? [b.angaben] : []));
    if (!datumGewaehlt) datum = vorschlagDatum(angaben, todayIso());
    const position = vorschlagPosition(angaben);
    if (ortGewaehlt || !position || lat !== null) return;
    lat = position.lat;
    lon = position.lon;
    land = null;
    try {
      const { ort: gefunden } = await fetchApi<{ ort: ReiseOrt | null }>(
        `/intern/reisetagebuch/orte?lat=${position.lat}&lon=${position.lon}`
      );
      if (!ortGewaehlt && gefunden && lat === position.lat && lon === position.lon) {
        ort = gefunden.name;
        land = gefunden.land;
      }
    } catch {
      // Without a name the point stays on the map; the person may still type one
    }
  }

  function fertig(neu: ReiseTagebuch, meldung: string): void {
    fotoListe?.schliessen(true);
    bilder = [];
    onsaved(neu, meldung);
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
    const body = {
      datum,
      titel,
      text,
      ort,
      lat,
      lon,
      land,
      kategorie: kategorie || null,
      verkehrsmittel: verkehrsmittel || null,
      fotos,
    };
    const bisher = basis;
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
        fertig(neu, bisher ? 'Beitrag gespeichert.' : 'Beitrag veröffentlicht.');
      },
      bisher
        ? 'Der Beitrag wurde nicht gespeichert. Deine Eingaben und Fotos bleiben stehen; versuche es noch einmal.'
        : 'Der Beitrag wurde nicht veröffentlicht. Deine Eingaben und Fotos bleiben stehen; versuche es noch einmal.'
    );
  }

  async function remove(): Promise<void> {
    const bisher = basis;
    if (!bisher) return;
    await dialog.run(async () => {
      const neu = await sendApi<ReiseTagebuch>(
        'DELETE',
        `/intern/reisetagebuch/${tagebuch.id}/beitraege/${bisher.id}`,
        undefined,
        { etag: bisher.etag }
      );
      fertig(neu, 'Beitrag gelöscht.');
    }, 'Der Beitrag wurde nicht gelöscht. Lade die Seite neu und versuche es noch einmal.');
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
  rescueVersion={basis?.etag}
  onreload={dialog.state.conflict ? neuLaden : undefined}
  ondelete={beitrag ? remove : undefined}
  deleteLabel="Beitrag löschen"
  deleteTitle={beitrag ? `Beitrag „${beitrag.titel || 'ohne Titel'}“ löschen?` : undefined}
  deleteQuestion="Der Beitrag und seine Fotos werden für alle gelöscht."
  onsubmit={save}
  onclose={() => {
    fotoListe?.schliessen(false);
    bilder = [];
    onclose();
  }}
>
  <BeitragFotos
    bind:this={fotoListe}
    tagebuchId={tagebuch.id}
    bind:bilder
    error={dialog.state.fields.fotos}
    onangaben={() => void uebernimmVorschlaege()}
  />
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
    bind:land
    error={dialog.state.fields.ort || dialog.state.fields.lat || dialog.state.fields.lon}
    onedit={() => (ortGewaehlt = true)}
  />

  <div class="grid gap-4 sm:grid-cols-2">
    <FormField
      id="reise-kategorie"
      label="Art des Ortes"
      optional
      info="Das Symbol steht auf der Karte im Pin des Beitrags."
      error={dialog.state.fields.kategorie}
    >
      {#snippet children(attrs)}
        <select {...attrs} class="form-input" bind:value={kategorie}>
          <option value="">Keine Angabe</option>
          {#each REISE_KATEGORIEN as k (k.id)}
            <option value={k.id}>{k.icon} {k.name}</option>
          {/each}
        </select>
      {/snippet}
    </FormField>

    <FormField
      id="reise-anreise"
      label="Anreise"
      optional
      info="Zeichnet auf der Karte eine Linie vom Ort des Beitrags davor bis hierher. Mit Auto, Bus, Fahrrad oder zu Fuß folgt sie den Straßen und Wegen, mit dem Flugzeug dem Flugbogen."
      error={dialog.state.fields.verkehrsmittel}
    >
      {#snippet children(attrs)}
        <select {...attrs} class="form-input" bind:value={verkehrsmittel}>
          <option value="">Ohne Linie auf der Karte</option>
          {#each REISE_VERKEHRSMITTEL as v (v.id)}
            <option value={v.id}>{v.icon} {v.name}</option>
          {/each}
        </select>
      {/snippet}
    </FormField>
  </div>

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
