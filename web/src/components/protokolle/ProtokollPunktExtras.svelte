<script lang="ts">
  import { tick } from 'svelte';
  import PersonenAuswahl from './PersonenAuswahl.svelte';
  import ProtokollPunktProjekt from './ProtokollPunktProjekt.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { MehrAktion } from '../ui/MehrAktionen.svelte';
  import {
    MAX_AUFGABEN,
    MAX_TERMINE,
    MAX_UNTERPUNKTE,
    MAX_ZUSTAENDIG,
    newElementId,
  } from '../../lib/protokollEditor';
  import { protokollAufgaben } from '../../lib/protokollAufgabenStore.svelte';
  import type {
    OffeneAufgabe,
    PersonOption,
    ProtokollAktion,
    ProtokollAufgabe,
    ProtokollProjekt,
    ProtokollZeitraum,
    PunktTermin,
  } from '../../../../api/lib/protokoll-editor-model';

  /**
   * The date (range), tasks and dates of an agenda item with the buttons to add them (and a
   * sub-item), and its project with its open tasks. Shown below the text, in the Markdown fields
   * (`ProtokollPunktEditor`) as well as in the document (`ProtokollDokument`).
   */
  interface Props {
    aufgaben: ProtokollAufgabe[];
    termine: PunktTermin[];
    projekt: ProtokollProjekt | null;
    offeneAufgaben: OffeneAufgabe[];
    /** The day or days the item is about; an item from an Aktion has the Aktion's dates. */
    zeitraum: ProtokollZeitraum | null;
    /** The Aktion of the item; its project is suggested. */
    aktion: ProtokollAktion | null;
    /** „1.“, „1a.“ */
    nummer: string;
    personen: PersonOption[];
    /** Sub-items have no sub-items of their own, so no button for one. */
    isSub?: boolean;
    /** How many sub-items the item has; the button stops at the limit. */
    unterpunkte?: number;
    onAddUnterpunkt?: () => void;
  }
  let {
    aufgaben = $bindable(),
    termine = $bindable(),
    projekt = $bindable(),
    offeneAufgaben = $bindable(),
    zeitraum = $bindable(),
    aktion,
    nummer,
    personen,
    isSub = false,
    unterpunkte = 0,
    onAddUnterpunkt,
  }: Props = $props();

  const uid = $props.id();
  let projektWahl = $state(false);
  let hinzufuegen = $state(false);
  const canLink = $derived(
    !projekt && !aktion && !projektWahl && (protokollAufgaben.state.data?.projekte.length ?? 0) > 0
  );

  /** What the item can still get; one button opens the choice instead of four. */
  const wahl = $derived<MehrAktion[]>([
    { label: 'Aufgabe', onclick: addAufgabe, disabled: aufgaben.length >= MAX_AUFGABEN },
    { label: 'Termin', onclick: addTermin, disabled: termine.length >= MAX_TERMINE },
    ...(!zeitraum && !aktion ? [{ label: 'Datum', onclick: addZeitraum }] : []),
    ...(!isSub && onAddUnterpunkt
      ? [
          {
            label: 'Unterpunkt',
            onclick: onAddUnterpunkt,
            disabled: unterpunkte >= MAX_UNTERPUNKTE,
          },
        ]
      : []),
    ...(canLink ? [{ label: 'Projekt verknüpfen', onclick: () => (projektWahl = true) }] : []),
  ]);

  /** Closes the choice first, so the field that appears can take the focus. */
  async function waehle(eintrag: MehrAktion): Promise<void> {
    hinzufuegen = false;
    await tick();
    eintrag.onclick();
  }

  function addAufgabe(): void {
    aufgaben.push({ id: newElementId(), titel: '', zustaendig: [], faellig: '' });
  }

  async function addZeitraum(): Promise<void> {
    zeitraum = { start: '', ende: '' };
    await tick();
    document.getElementById(`zeitraum-start-${uid}`)?.focus();
  }

  async function addTermin(): Promise<void> {
    const id = newElementId();
    termine.push({ id, titel: '', datum: '', uhrzeit: '', ort: '', zustaendig: [] });
    await tick();
    document.getElementById(`termin-${id}`)?.focus();
  }
</script>

{#if zeitraum}
  <div
    class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 border-l-2 border-neutral-400 pl-3"
    role="group"
    aria-label="Datum von Punkt {nummer}"
  >
    <div>
      <label for="zeitraum-start-{uid}" class="text-sm font-semibold">Datum</label>
      <input
        id="zeitraum-start-{uid}"
        type="date"
        class="form-input py-1"
        bind:value={zeitraum.start}
      />
    </div>
    <div>
      <label for="zeitraum-ende-{uid}" class="text-sm text-neutral-700">
        Bis (falls mehrtägig)
      </label>
      <input
        id="zeitraum-ende-{uid}"
        type="date"
        class="form-input py-1"
        min={zeitraum.start || undefined}
        bind:value={zeitraum.ende}
      />
    </div>
    <button
      type="button"
      class="icon-button"
      aria-label="Datum von Punkt {nummer} entfernen"
      onclick={() => (zeitraum = null)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  </div>
{/if}

<ProtokollPunktProjekt
  bind:projekt
  bind:offeneAufgaben
  bind:choosing={projektWahl}
  {aktion}
  {nummer}
  {isSub}
/>

{#if aufgaben.length > 0}
  <ul class="space-y-3" aria-label="Aufgaben zu Punkt {nummer}">
    {#each aufgaben as aufgabe, aufgabeIndex (aufgabe.id)}
      <li class="aufgabe space-y-2 border-l-2 border-accent-500 pl-3">
        <div class="flex items-center gap-2">
          <label for="aufgabe-{aufgabe.id}" class="w-16 shrink-0 text-sm font-semibold">
            Aufgabe
          </label>
          <input
            id="aufgabe-{aufgabe.id}"
            type="text"
            class="form-input"
            maxlength="500"
            placeholder="Was ist zu tun?"
            bind:value={aufgabe.titel}
          />
          <button
            type="button"
            class="icon-button"
            aria-label="Aufgabe {aufgabe.titel || aufgabeIndex + 1} entfernen"
            onclick={() => aufgaben.splice(aufgabeIndex, 1)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div class="grid gap-2 sm:grid-cols-[1fr_auto]">
          <div>
            <label for="zustaendig-{aufgabe.id}" class="text-sm text-neutral-700">Zuständig</label>
            <PersonenAuswahl
              id="zustaendig-{aufgabe.id}"
              bind:selected={aufgabe.zustaendig}
              {personen}
              max={MAX_ZUSTAENDIG}
              listLabel="Zuständig für die Aufgabe {aufgabe.titel || aufgabeIndex + 1}"
            />
          </div>
          <div>
            <label for="faellig-{aufgabe.id}" class="text-sm text-neutral-700">Fällig</label>
            <input
              id="faellig-{aufgabe.id}"
              type="date"
              class="form-input py-1"
              bind:value={aufgabe.faellig}
            />
          </div>
        </div>
      </li>
    {/each}
  </ul>
{/if}

{#if termine.length > 0}
  <ul class="space-y-3" aria-label="Termine zu Punkt {nummer}">
    {#each termine as termin, terminIndex (termin.id)}
      <li class="termin space-y-2 border-l-2 border-brand-400 pl-3">
        <div class="flex items-center gap-2">
          <label for="termin-{termin.id}" class="w-16 shrink-0 text-sm font-semibold">Termin</label>
          <input
            id="termin-{termin.id}"
            type="text"
            class="form-input"
            maxlength="500"
            placeholder="Was findet statt?"
            bind:value={termin.titel}
          />
          <button
            type="button"
            class="icon-button"
            aria-label="Termin {termin.titel || terminIndex + 1} entfernen"
            onclick={() => termine.splice(terminIndex, 1)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div class="grid gap-2 sm:grid-cols-[auto_auto_1fr]">
          <div>
            <label for="termin-datum-{termin.id}" class="text-sm text-neutral-700">Datum</label>
            <input
              id="termin-datum-{termin.id}"
              type="date"
              class="form-input py-1"
              bind:value={termin.datum}
            />
          </div>
          <div>
            <label for="termin-uhrzeit-{termin.id}" class="text-sm text-neutral-700">Uhrzeit</label>
            <input
              id="termin-uhrzeit-{termin.id}"
              type="time"
              class="form-input py-1"
              bind:value={termin.uhrzeit}
            />
          </div>
          <div>
            <label for="termin-ort-{termin.id}" class="text-sm text-neutral-700">Ort</label>
            <input
              id="termin-ort-{termin.id}"
              type="text"
              class="form-input py-1"
              maxlength="200"
              bind:value={termin.ort}
            />
          </div>
        </div>
        <div>
          <label for="termin-zustaendig-{termin.id}" class="text-sm text-neutral-700">
            Zuständig
          </label>
          <PersonenAuswahl
            id="termin-zustaendig-{termin.id}"
            bind:selected={termin.zustaendig}
            {personen}
            max={MAX_ZUSTAENDIG}
            listLabel="Zuständig für den Termin {termin.titel || terminIndex + 1}"
          />
        </div>
      </li>
    {/each}
  </ul>
{/if}

<div>
  <ActionButton aria-haspopup="dialog" onclick={() => (hinzufuegen = true)}>
    + Hinzufügen
  </ActionButton>
</div>
<ActionSheet
  open={hinzufuegen}
  title="Zu Punkt {nummer} hinzufügen"
  onclose={() => (hinzufuegen = false)}
>
  <div class="grid gap-3">
    {#each wahl as eintrag (eintrag.label)}
      <ActionButton disabled={eintrag.disabled} onclick={() => void waehle(eintrag)}>
        {eintrag.label}
      </ActionButton>
    {/each}
  </div>
</ActionSheet>

<style>
  .icon-button {
    display: grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: var(--radius-md);
    color: var(--color-neutral-700);
  }
  .icon-button:hover:not(:disabled) {
    background: var(--color-neutral-100);
  }
  .icon-button svg {
    width: 1.1rem;
    height: 1.1rem;
  }
</style>
