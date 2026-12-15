<script lang="ts">
  import { untrack } from 'svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import BeitragFotos, { type Bild } from './BeitragFotos.svelte';
  import OrtFelder from './OrtFelder.svelte';
  import UnterwegsFelder from './UnterwegsFelder.svelte';
  import BeitragArtWahl from './BeitragArtWahl.svelte';
  import BeitragTagFelder from './BeitragTagFelder.svelte';
  import { fetchApi, sendApi } from '../../lib/api';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { todayIso } from '../../lib/format';
  import {
    tagAbweichung,
    vorschlagDatum,
    vorschlagPosition,
    vorschlagTag,
  } from '../../lib/reisetagebuch';
  import {
    LEERER_BEITRAG as LEER,
    entwurfStrecke,
    letzterAmTag,
    mitEntwurf,
    reihenfolgeOptionen,
    teiltStrecke,
    vorgaengerAmTag,
  } from '../../lib/reiseUnterwegs';
  import { reiseTagebuch } from '../../lib/reisetagebuchStore.svelte';
  import {
    reiseFotoUrl,
    type ReiseBeitrag,
    type ReiseBeitragArt,
    type ReiseOrt,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';
  import {
    beitragPosition,
    type ReiseKategorie,
    type ReiseVerkehrsmittel,
    type ReiseWegpunkt,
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
  let art = $state<ReiseBeitragArt>('ort');
  let datum = $state('');
  /** The post this one follows on its day; `null` for the first. */
  let nach = $state<number | null>(null);
  /** Chosen by the person; otherwise the place stays (or a new post comes last). */
  let nachGewaehlt = $state(false);
  let wegpunkte = $state<ReiseWegpunkt[]>([]);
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
      art,
      datum,
      nachGewaehlt ? nach : 'bleibt',
      wegpunkte,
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
  const eigeneId = $derived(basis?.id ?? -1);
  const optionen = $derived(reihenfolgeOptionen(tagebuch.beitraege, datum, eigeneId));
  /** The post as it would be saved, for its line and the place on the map before it. */
  const entwurf = $derived<ReiseBeitrag>({
    ...(basis ?? LEER),
    id: eigeneId,
    art,
    datum,
    lat: art === 'ort' ? lat : null,
    lon: art === 'ort' ? lon : null,
    verkehrsmittel: art === 'unterwegs' ? verkehrsmittel || null : null,
    wegpunkte,
    fotos: [],
  });
  const strecke = $derived(
    art === 'unterwegs' ? entwurfStrecke(tagebuch.beitraege, entwurf, nach) : null
  );
  /** The last place before this post, where the map of the place starts. */
  const naehe = $derived.by(() => {
    const liste = mitEntwurf(tagebuch.beitraege, entwurf, nach);
    const index = liste.findIndex((b) => b.id === eigeneId);
    for (let i = index - 1; i >= 0; i--) {
      const position = beitragPosition(liste[i]);
      if (position) return position;
    }
    return null;
  });

  $effect(() => {
    if (!open) return;
    const b = beitrag ?? null;
    untrack(() => beginne(b));
  });

  /** A new post starts inside the trip, not on a today long after it. */
  function standardTag(): string {
    return vorschlagTag(tagebuch.beitraege, todayIso());
  }

  function beginne(b: ReiseBeitrag | null): void {
    basis = b;
    bilder = (b?.fotos ?? []).map((foto) => ({
      key: `f${foto.id}`,
      status: 'fertig',
      vorschau: reiseFotoUrl(tagebuch.id, foto.id, 'klein'),
      foto,
      neu: false,
    }));
    art = b?.art ?? 'ort';
    datum = b?.datum ?? standardTag();
    nach = b ? vorgaengerAmTag(tagebuch.beitraege, b.id) : letzterAmTag(tagebuch.beitraege, datum);
    nachGewaehlt = false;
    wegpunkte = b ? [...b.wegpunkte] : [];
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
    if (!datumGewaehlt) setzeDatum(vorschlagDatum(angaben, standardTag()));
    const position = vorschlagPosition(angaben);
    // Photos on the way were taken somewhere along the line, not at a place
    if (art === 'unterwegs' || ortGewaehlt || !position || lat !== null) return;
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

  /** Another day puts the post last on that day, until the person chooses its place. */
  function setzeDatum(neu: string): void {
    if (neu === datum) return;
    datum = neu;
    // Back on its own day the post keeps its place, as the server does without a choice
    nach =
      basis && basis.datum === neu
        ? vorgaengerAmTag(tagebuch.beitraege, basis.id)
        : letzterAmTag(tagebuch.beitraege, neu, eigeneId);
    nachGewaehlt = false;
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
    if (art === 'ort' && !titel.trim() && !text.trim() && fotos.length === 0) {
      dialog.invalid({ text: 'Bitte schreib einen Text oder füge Fotos hinzu.' });
      return;
    }
    if (art === 'unterwegs' && !verkehrsmittel) {
      dialog.invalid({ verkehrsmittel: 'Bitte wähle, wie ihr unterwegs wart.' });
      return;
    }
    const unterwegs = art === 'unterwegs';
    const body = {
      art,
      datum,
      ...(nachGewaehlt ? { nach } : {}),
      titel,
      text,
      ort: unterwegs ? '' : ort,
      lat: unterwegs ? null : lat,
      lon: unterwegs ? null : lon,
      land: unterwegs ? null : land,
      kategorie: unterwegs ? null : kategorie || null,
      verkehrsmittel: unterwegs ? verkehrsmittel || null : null,
      wegpunkte: unterwegs ? wegpunkte : [],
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
  <BeitragArtWahl bind:art onchange={() => dialog.clearField('text')} />

  <BeitragFotos
    bind:this={fotoListe}
    tagebuchId={tagebuch.id}
    bind:bilder
    error={dialog.state.fields.fotos}
    onangaben={() => void uebernimmVorschlaege()}
  />

  <BeitragTagFelder
    {datum}
    {nach}
    {optionen}
    hinweis={tagAbweichung(tagebuch.beitraege, datum, eigeneId)}
    errorDatum={dialog.state.fields.datum}
    errorNach={dialog.state.fields.nach}
    ondatum={(value) => {
      setzeDatum(value);
      datumGewaehlt = true;
      dialog.clearField('datum');
    }}
    onnach={(wert) => {
      nach = wert;
      nachGewaehlt = true;
    }}
  />

  {#if art === 'unterwegs'}
    <UnterwegsFelder
      bind:verkehrsmittel
      bind:wegpunkte
      {strecke}
      geteilt={!!strecke && teiltStrecke(tagebuch.beitraege, entwurf, nach)}
      fields={dialog.state.fields}
      onchange={() => dialog.clearField('verkehrsmittel')}
    />
  {:else}
    <OrtFelder
      bind:ort
      bind:lat
      bind:lon
      bind:land
      bind:kategorie
      {naehe}
      fields={dialog.state.fields}
      onedit={() => (ortGewaehlt = true)}
    />
  {/if}

  <FormField id="reise-beitrag-titel" label="Titel" optional error={dialog.state.fields.titel}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength="200"
        placeholder={art === 'unterwegs'
          ? 'z. B. Fähre Kiel – Göteborg'
          : 'z. B. Angekommen am Zeltplatz'}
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
        placeholder={art === 'unterwegs' ? 'Wie war die Fahrt?' : 'Was habt ihr heute erlebt?'}
        bind:value={text}
        oninput={() => dialog.clearField('text')}></textarea>
    {/snippet}
  </FormField>
</EditDialog>
