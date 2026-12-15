<script lang="ts">
  import { mahlzeitOrt } from '../../lib/essensplanungOrt';
  import { untrack } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import { ApiError } from '../../lib/api';
  import AufklappPfeil from '../ui/AufklappPfeil.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { guardUnsavedChanges } from '../../lib/unsavedChanges';
  import { leseMenge, mengeFeld } from '../../lib/essensplanungGerichte';
  import { geplanterVerbrauch } from '../../lib/essensplanungLager';
  import type { esserRechner } from '../../lib/essensplanungRechnung';
  import { einheitText } from '../../../../api/lib/essen-gerichte-model';
  import type { EinplanungStatus, Verbrauch } from '../../../../api/lib/essen-kochen-model';
  import type { Einplanung, PlanungMahlzeit } from '../../../../api/lib/essen-planung-model';
  import {
    abhakenEmpfaenger as empfaenger,
    abhakenUebergabe as uebergabe,
    meldeVerloren,
  } from './planKontext';
  import type { AbhakenEntwurf } from './planKontext';
  import type { PlanKontext } from './planKontext';

  /**
   * Ticks off a planned dish with what it really used (as planned unless changed, unticked for
   * not used), or looks at what a cooked one used. The quick tick „gekocht“ with the planned
   * amounts is the checkbox of the planned dish (`EinplanungKarte.svelte`).
   */

  interface Props {
    kontext: PlanKontext;
    mahlzeit: PlanungMahlzeit;
    einplanung: Einplanung;
    /** Name of the dish, for the labels. */
    name: string;
    esser: ReturnType<typeof esserRechner>;
    bearbeiten: boolean;
    /** Typed amounts came over from where the dish was before; the part around opens. */
    onuebernommen?: () => void;
  }
  let { kontext, mahlzeit, einplanung, name, esser, bearbeiten, onuebernommen }: Props = $props();
  const ansicht = $derived(kontext.ansicht);
  const kennung = $derived(`${mahlzeit.kennung}_${einplanung.position}`);
  const ort = $derived(mahlzeitOrt(mahlzeit));

  interface Zeile {
    planungZutatId: number;
    name: string;
    einheit: Verbrauch['einheit'];
    menge: string;
    verwendet: boolean;
  }

  const STATUS_TEXT: Record<EinplanungStatus, string> = {
    offen: 'offen',
    gekocht: 'gekocht',
    ausgelassen: 'ausgelassen',
  };

  let offen = $state(false);
  let zeilen = $state<Zeile[]>([]);
  let fehler = $state<string | null>(null);
  let geaendert = $state(false);
  let speichert = $state(false);
  /** Only looking at what a cooked dish used, e.g. through the read link. */
  const ansehen = $derived(!bearbeiten && !geaendert);
  const gespeichert = $derived.by(() => {
    const namen = new Map(ansicht.zutaten.map((z) => [z.id, z.name]));
    return einplanung.verbrauch.map((v) => ({
      ...v,
      name: namen.get(v.planungZutatId) ?? 'Zutat',
    }));
  });
  /** The version the rows were filled from; saving on it finds changes of others meanwhile. */
  let etag = '';
  $effect(() => guardUnsavedChanges(() => geaendert));

  // A part that goes with typed amounts hands them on: moved to another meal, the part there takes
  // them; removed by someone else, they are shown to copy
  function uebernehmen(entwurf: AbhakenEntwurf): void {
    zeilen = entwurf.zeilen as Zeile[];
    etag = entwurf.etag;
    geaendert = true;
    offen = true;
    onuebernommen?.();
  }
  $effect(() => {
    const id = untrack(() => einplanung.id);
    const da = uebergabe.get(id);
    if (da) {
      uebergabe.delete(id);
      uebernehmen(da);
    }
    empfaenger.set(id, uebernehmen);
    return () => {
      if (empfaenger.get(id) === uebernehmen) empfaenger.delete(id);
      if (!geaendert) return;
      const entwurf = { zeilen: $state.snapshot(zeilen), etag };
      const neu = empfaenger.get(id);
      if (neu) neu(entwurf);
      else uebergabe.set(id, entwurf);
      const eingabe = zeilen
        .map((z) =>
          z.verwendet
            ? `${z.name} ${z.menge.trim()} ${einheitText(z.einheit)}`
            : `${z.name} nicht verwendet`
        )
        .join(', ');
      const text = `„${name}“ bei ${ort} wurde gerade entfernt (dein Verbrauch: ${eingabe}).`;
      // Checked after the update: the part also goes when the page closes
      setTimeout(() => {
        const bleibt = kontext.ansicht.tage.some((t) =>
          t.mahlzeiten.some((m) => m.einplanungen.some((e) => e.id === id))
        );
        // Not taken in the same update: the page was left (the draft was given up) or the dish
        // went (it is shown to copy); a later visit starts from what is saved
        if (!uebergabe.delete(id) || bleibt) return;
        meldeVerloren(kontext, text);
      });
    };
  });

  /** The rows as saved when cooked, else as planned at this meal. */
  function fuelle(): void {
    const gericht = ansicht.gerichte.find((g) => g.id === einplanung.gerichtId);
    const quelle =
      einplanung.status === 'gekocht'
        ? einplanung.verbrauch
        : geplanterVerbrauch(gericht, mahlzeit, einplanung.faktor, esser);
    const namen = new Map(ansicht.zutaten.map((z) => [z.id, z.name]));
    zeilen = quelle.map((v) => ({
      planungZutatId: v.planungZutatId,
      name: namen.get(v.planungZutatId) ?? 'Zutat',
      einheit: v.einheit,
      menge: mengeFeld(v.menge),
      verwendet: v.menge > 0 || einplanung.status !== 'gekocht',
    }));
    etag = einplanung.etag;
    fehler = null;
    geaendert = false;
  }

  function umschalten(event: Event): void {
    offen = (event.currentTarget as HTMLDetailsElement).open;
    // Typed amounts stay when folded away and opened again
    if (offen && !geaendert) fuelle();
  }

  async function setzen(status: EinplanungStatus): Promise<void> {
    if (speichert) return;
    fehler = null;
    const verbrauch: Verbrauch[] = [];
    if (status === 'gekocht') {
      for (const zeile of zeilen) {
        const zahl = zeile.verwendet ? leseMenge(zeile.menge) : 0;
        if (zahl === null || Number.isNaN(zahl) || zahl < 0) {
          fehler = `Bitte für ${zeile.name} eine Menge wie 1,5 eintragen oder „verwendet“ abwählen.`;
          return;
        }
        verbrauch.push({
          planungZutatId: zeile.planungZutatId,
          menge: zahl,
          einheit: zeile.einheit,
        });
      }
    }
    speichert = true;
    let konflikt = false;
    let felder: string | null = null;
    const ok = await kontext.aendern(
      async () => {
        try {
          return await kontext.api.senden('PUT', `/einplanungen/${einplanung.id}/status`, {
            etag,
            status,
            verbrauch,
          });
        } catch (error: unknown) {
          konflikt = error instanceof ApiError && error.status === 409;
          // What exactly was refused, e.g. an amount too big or an ingredient gone meanwhile
          if (error instanceof ApiError && error.fields)
            felder = Object.values(error.fields).join(' ');
          throw error;
        }
      },
      status === 'gekocht'
        ? `${name} ist als gekocht abgehakt.`
        : status === 'ausgelassen'
          ? `${name} ist als ausgelassen abgehakt.`
          : `${name} ist wieder offen.`
    );
    speichert = false;
    if (!ok) {
      fehler = felder ?? kontext.fehler;
      // The input stays; saving again takes it over the state named here, loaded meanwhile
      if (konflikt) {
        etag = einplanung.etag;
        fehler =
          `${fehler ?? ''} Jetzt gespeichert: ${STATUS_TEXT[einplanung.status]}. Nochmal speichern übernimmt deine Eingaben.`.trim();
      }
      return;
    }
    geaendert = false;
    offen = false;
  }
</script>

<!-- Typed amounts stay through a read-only phase, e.g. maintenance, locked until it ends; what a
     cooked dish used can always be looked at -->
{#if bearbeiten || geaendert || einplanung.status === 'gekocht'}
  <details
    class="basis-full print:hidden"
    data-abhaken={einplanung.id}
    open={offen}
    ontoggle={umschalten}
  >
    <summary
      class="flex cursor-pointer list-none items-center gap-1 py-1 any-pointer-coarse:min-h-11 text-sm font-semibold text-link [&::-webkit-details-marker]:hidden"
      aria-label={ansehen
        ? `Verbrauch von ${name} bei ${kennung} ansehen`
        : `Verbrauch von ${name} bei ${kennung} eintragen`}
    >
      {ansehen
        ? 'Verbrauch ansehen'
        : einplanung.status === 'gekocht'
          ? 'Verbrauch ändern'
          : 'Verbrauch eintragen'}<AufklappPfeil class="text-link" />
    </summary>
    {#if offen && ansehen}
      <ul class="space-y-1 pb-2 text-sm" aria-label="Verbrauch von {name} bei {kennung}">
        {#each gespeichert as v (`${v.planungZutatId}:${v.einheit}`)}
          <li class="flex flex-wrap gap-2">
            <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{v.name}</span>
            <span class="tabular-nums">
              {v.menge > 0 ? `${mengeFeld(v.menge)} ${einheitText(v.einheit)}` : 'nicht verwendet'}
            </span>
          </li>
        {:else}
          <li class="text-neutral-700">Das Gericht hat keine Zutaten mit Menge.</li>
        {/each}
      </ul>
    {:else if offen}
      <div class="space-y-2 pb-2">
        {#if zeilen.length}
          <div class="flex items-center gap-1 text-sm font-semibold">
            Verbrauch
            <InfoHint
              label="Verbrauch von {name}"
              text="Vorgeschlagen ist die geplante Menge, bis du etwas änderst."
            />
          </div>
          <ul class="space-y-1" aria-label="Verbrauch von {name} bei {kennung}">
            {#each zeilen as zeile, index (`${zeile.planungZutatId}:${zeile.einheit}`)}
              <li class="flex flex-wrap items-center gap-2">
                <label class="flex min-h-11 min-w-11 items-center justify-center gap-2">
                  <input
                    type="checkbox"
                    class="h-5 w-5"
                    disabled={speichert || !bearbeiten}
                    bind:checked={zeilen[index].verwendet}
                    onchange={() => (geaendert = true)}
                  />
                  <span class="sr-only">{zeile.name} bei {kennung} verwendet</span>
                </label>
                <span class="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">{zeile.name}</span>
                <span class="flex items-center gap-2">
                  <input
                    class="form-input w-24 tabular-nums"
                    inputmode="decimal"
                    autocomplete="off"
                    aria-label="Verbrauch von {zeile.name} bei {kennung}"
                    disabled={!zeile.verwendet || speichert || !bearbeiten}
                    bind:value={zeilen[index].menge}
                    oninput={() => (geaendert = true)}
                  />
                  <span class="text-sm">{einheitText(zeile.einheit)}</span>
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="text-sm text-neutral-700">Das Gericht hat keine Zutaten mit Menge.</p>
        {/if}
        <Aktionsraster>
          <ActionButton
            type="button"
            variant="primary"
            class="col-span-2"
            disabled={speichert || kontext.busy || !bearbeiten}
            onclick={() => void setzen('gekocht')}
          >
            {einplanung.status === 'gekocht' ? 'Verbrauch speichern' : 'Gekocht'}
          </ActionButton>
          {#if einplanung.status !== 'ausgelassen'}
            <ActionButton
              type="button"
              disabled={speichert || kontext.busy || !bearbeiten}
              onclick={() => void setzen('ausgelassen')}
            >
              Ausgelassen
            </ActionButton>
          {/if}
          {#if einplanung.status !== 'offen'}
            <ActionButton
              type="button"
              disabled={speichert || kontext.busy || !bearbeiten}
              onclick={() => void setzen('offen')}
            >
              Wieder offen
            </ActionButton>
          {/if}
          {#if geaendert}
            <ActionButton type="button" class="col-span-2" disabled={speichert} onclick={fuelle}>
              Eingaben verwerfen
            </ActionButton>
          {/if}
        </Aktionsraster>
        {#if fehler}<p class="text-sm text-danger" role="alert">{fehler}</p>{/if}
      </div>
    {/if}
  </details>
{/if}
