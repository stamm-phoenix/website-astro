<script lang="ts">
  import { onMount } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import Panel from '../ui/Panel.svelte';
  import FormField from '../pflege/FormField.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import QrCodePdf from './QrCodePdf.svelte';
  import { saveFile } from '../../lib/api';
  import {
    QR_ECKEN,
    QR_FARBEN,
    QR_FORMEN,
    QR_GROESSEN,
    QR_LOGOS,
    QrZuLangError,
    drawQrCode,
    farbHinweis,
    fehltProtokoll,
    qrDateiname,
    qrMatrix,
    qrMindestPixel,
  } from '../../lib/qrCode';
  import type { QrLogo, QrLogoBild, QrMatrix, QrOptionen } from '../../lib/qrCode';

  const HEADING_CLASS = 'font-serif text-lg font-semibold text-brand-900';
  /** Resolution of the preview; the download is drawn again in the chosen size. */
  const PREVIEW_PIXELS = 640;

  let optionen = $state<QrOptionen>({
    text: '',
    vordergrund: '#003056',
    hintergrund: '#ffffff',
    transparent: false,
    form: 'quadrate',
    ecken: 'eckig',
    logo: 'ohne',
  });
  let groesse = $state<(typeof QR_GROESSEN)[number]>(1024);
  let canvas = $state<HTMLCanvasElement | null>(null);
  /** The logos once loaded; a logo can only be chosen then, so preview and PNG never miss it. */
  let logos = $state.raw<Partial<Record<QrLogo, QrLogoBild>>>({});
  let logoErrors = $state.raw<Partial<Record<QrLogo, true>>>({});
  let busy = $state(false);
  let error = $state<string | null>(null);

  const text = $derived(optionen.text.trim());
  const logo = $derived(logos[optionen.logo] ?? null);
  const result = $derived.by((): { matrix: QrMatrix | null; error: string | null } => {
    if (!text) return { matrix: null, error: null };
    try {
      return { matrix: qrMatrix(text, optionen.logo !== 'ohne'), error: null };
    } catch (e: unknown) {
      return {
        matrix: null,
        error: e instanceof QrZuLangError ? e.message : 'Der QR-Code konnte nicht erstellt werden.',
      };
    }
  });
  /** Why the downloads are grey; only while there is no code. */
  const sperrgrund = $derived(
    result.matrix
      ? null
      : result.error
        ? 'Ändere zuerst den Inhalt, dann geht der Download.'
        : 'Gib zuerst einen Link oder Text ein.'
  );
  const hinweis = $derived(farbHinweis(optionen));
  const ohneProtokoll = $derived(fehltProtokoll(text));
  /** Smaller PNGs would make a module less than 6 pixels, too small to scan reliably. */
  const minPixels = $derived(result.matrix ? qrMindestPixel(result.matrix.size) : 0);

  $effect(() => {
    if (groesse < minPixels) groesse = QR_GROESSEN.find((p) => p >= minPixels) ?? 2048;
  });

  onMount(() => {
    for (const { value, src, aspect } of QR_LOGOS) {
      const image = new Image();
      image.onload = () => (logos = { ...logos, [value]: { image, aspect } });
      image.onerror = () => (logoErrors = { ...logoErrors, [value]: true });
      image.src = src;
    }
  });

  // Redraw the preview whenever the text or an option changes
  $effect(() => {
    if (!canvas || !result.matrix) return;
    drawQrCode(canvas, result.matrix, { ...optionen }, PREVIEW_PIXELS, logo);
  });

  function addProtokoll(): void {
    optionen.text = `https://${text}`;
  }

  async function download(): Promise<void> {
    // PNG and file name from the same text, even if it is changed while the PNG is created
    const { matrix } = result;
    const fileName = qrDateiname(text);
    if (!matrix) return;
    busy = true;
    error = null;
    try {
      const target = document.createElement('canvas');
      drawQrCode(target, matrix, optionen, groesse, logo);
      const blob = await new Promise<Blob | null>((resolve) => target.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG not created');
      saveFile(blob, fileName);
    } catch {
      error = 'Das Bild konnte nicht erstellt werden. Bitte versuche es noch einmal.';
    } finally {
      busy = false;
    }
  }
</script>

<!-- On a phone the columns dissolve (`contents`): input, preview, colour and shape, PDF -->
<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
  <div class="contents lg:block lg:space-y-6">
    <Panel class="order-1" aria-labelledby="qr-inhalt-titel">
      <h2 id="qr-inhalt-titel" class="sr-only">Inhalt</h2>
      <FormField id="qr-text" label="Link oder Text" error={result.error ?? undefined}>
        {#snippet children(attrs)}
          <textarea
            {...attrs}
            class="form-input"
            rows="2"
            maxlength="2000"
            spellcheck="false"
            autocomplete="off"
            placeholder="https://www.stamm-phoenix.de/"
            bind:value={optionen.text}></textarea>
        {/snippet}
      </FormField>
      {#if ohneProtokoll}
        <p class="mt-2 text-sm text-neutral-700">
          Ohne „https://“ öffnen manche Handys den Link nicht.
          <button
            type="button"
            class="inline-flex min-h-11 items-center font-semibold text-link underline"
            onclick={addProtokoll}
          >
            https:// ergänzen
          </button>
        </p>
      {/if}
    </Panel>

    <details class="order-3 space-y-4">
      <summary class="min-h-11 cursor-pointer py-3 font-semibold text-link">
        Farbe, Form und Logo anpassen
      </summary>
      <Panel aria-labelledby="qr-farbe-titel">
        <h2 id="qr-farbe-titel" class={HEADING_CLASS}>Farbe</h2>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label for="qr-vordergrund" class="form-label">Farbe des Codes</label>
            <div class="mt-1 flex items-center gap-3">
              <input
                id="qr-vordergrund"
                type="color"
                class="h-11 w-16 cursor-pointer rounded-md border border-neutral-300 bg-surface p-1"
                bind:value={optionen.vordergrund}
              />
              <span class="text-sm text-neutral-700">Farbe auswählen</span>
            </div>
          </div>
          <div>
            <label for="qr-hintergrund" class="form-label">Hintergrund</label>
            <div class="mt-1 flex items-center gap-3">
              <input
                id="qr-hintergrund"
                type="color"
                class="h-11 w-16 cursor-pointer rounded-md border border-neutral-300 bg-surface p-1 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={optionen.transparent}
                bind:value={optionen.hintergrund}
              />
              <label class="flex items-center gap-2 text-sm">
                <input type="checkbox" bind:checked={optionen.transparent} />
                Transparent
              </label>
            </div>
          </div>
        </div>
        <div class="mt-4">
          <p id="qr-vorlagen" class="form-label">Stammesfarben</p>
          <div role="group" aria-labelledby="qr-vorlagen" class="mt-1 flex flex-wrap gap-2">
            {#each QR_FARBEN as farbe (farbe.value)}
              <button
                type="button"
                class="size-11 rounded-full border-2 {optionen.vordergrund === farbe.value
                  ? 'border-brand-900 ring-2 ring-brand-900 ring-offset-2 ring-offset-[var(--color-surface)]'
                  : 'border-neutral-300'}"
                style:background-color={farbe.value}
                aria-label={farbe.label}
                aria-pressed={optionen.vordergrund === farbe.value}
                title={farbe.label}
                onclick={() => (optionen.vordergrund = farbe.value)}
              ></button>
            {/each}
          </div>
        </div>
      </Panel>

      <Panel aria-labelledby="qr-form-titel">
        <h2 id="qr-form-titel" class={HEADING_CLASS}>Form</h2>
        <div class="mt-3 space-y-3">
          <div>
            <p class="form-label">Punkte</p>
            <FilterTabs
              label="Form der Punkte"
              variant="segmented"
              options={QR_FORMEN}
              value={optionen.form}
              onselect={(value) => (optionen.form = value)}
            />
          </div>
          <div>
            <p class="form-label">Ecken</p>
            <FilterTabs
              label="Form der Ecken"
              variant="segmented"
              options={QR_ECKEN}
              value={optionen.ecken}
              onselect={(value) => (optionen.ecken = value)}
            />
          </div>
          <fieldset>
            <legend class="form-label">Logo in der Mitte</legend>
            <div class="mt-1 flex flex-wrap gap-x-6 gap-y-2">
              <label class="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="qr-logo" value="ohne" bind:group={optionen.logo} />
                Ohne
              </label>
              {#each QR_LOGOS as option (option.value)}
                <label class="flex min-h-11 items-center gap-2 text-sm">
                  <!-- Only once loaded, so preview and PNG never miss the logo -->
                  <input
                    type="radio"
                    name="qr-logo"
                    value={option.value}
                    disabled={!logos[option.value]}
                    bind:group={optionen.logo}
                  />
                  <img
                    src={option.src}
                    alt=""
                    aria-hidden="true"
                    width={Math.round(32 * option.aspect)}
                    height="32"
                    class="h-8 w-auto"
                  />
                  {option.label}
                  {#if logoErrors[option.value]}
                    <span class="text-xs text-danger">(nicht geladen)</span>
                  {/if}
                </label>
              {/each}
            </div>
          </fieldset>
        </div>
      </Panel>
    </details>
  </div>

  <div class="contents lg:sticky lg:top-24 lg:block lg:space-y-6">
    <Panel aria-labelledby="qr-vorschau-titel" class="order-2">
      <h2 id="qr-vorschau-titel" class={HEADING_CLASS}>Vorschau</h2>
      <div
        class="mx-auto mt-4 aspect-square w-40 sm:w-56 lg:w-full overflow-hidden rounded-md border border-neutral-200 {optionen.transparent
          ? 'checkerboard'
          : ''}"
      >
        {#if result.matrix}
          <div
            role="img"
            aria-label="QR-Code für {text}"
            class="size-full"
            data-testid="qr-vorschau"
          >
            <canvas bind:this={canvas} class="block size-full" aria-hidden="true"></canvas>
          </div>
        {:else}
          <p
            class="flex size-full items-center justify-center p-6 text-center text-sm text-neutral-700"
          >
            {result.error ? 'Kein QR-Code möglich.' : 'Hier erscheint dein QR-Code.'}
          </p>
        {/if}
      </div>

      <FormField id="qr-groesse" label="Größe" class="mt-4">
        {#snippet children(attrs)}
          <select {...attrs} class="form-input" bind:value={groesse}>
            {#each QR_GROESSEN as pixels (pixels)}
              <option value={pixels} disabled={pixels < minPixels}>
                {pixels} × {pixels} Pixel
              </option>
            {/each}
          </select>
        {/snippet}
      </FormField>
      <StatusNotice class="mt-4" kind="warning" message={hinweis} />
      <StatusNotice class="mt-4" kind="error" message={error} />
      <ActionButton
        variant="primary"
        type="button"
        class="mt-4 w-full justify-center"
        disabled={!result.matrix || busy}
        aria-busy={busy}
        aria-describedby={sperrgrund ? 'qr-sperrgrund' : undefined}
        onclick={download}
      >
        {busy ? 'Bild wird erstellt …' : 'Als Bild herunterladen'}
      </ActionButton>
      {#if sperrgrund}
        <p id="qr-sperrgrund" class="mt-2 text-sm text-neutral-700">{sperrgrund}</p>
      {/if}
    </Panel>

    <Panel class="order-4" aria-labelledby="qr-pdf-titel">
      <QrCodePdf matrix={result.matrix} {optionen} {logo} {sperrgrund} />
      <p class="mt-3 text-xs text-neutral-700">Vor dem Drucken mit dem Handy testen.</p>
    </Panel>
  </div>
</div>

<style>
  .checkerboard {
    background-color: #ffffff;
    background-image: conic-gradient(#d4d4d4 25%, transparent 0 50%, #d4d4d4 0 75%, transparent 0);
    background-size: 16px 16px;
  }
</style>
